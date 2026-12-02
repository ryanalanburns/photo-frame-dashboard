"""Minimal Android boot image (v0, 'ANDROID!') and newc cpio helpers."""
import gzip
import hashlib
import struct

HDR_FMT = "<8s10I16s512s32s"  # magic, k_size,k_addr, r_size,r_addr, s_size,s_addr, tags,page, hdr_ver/unused, os_ver, name, cmdline, id


def pad(n, page):
    return (n + page - 1) // page * page


def parse_boot(buf):
    f = struct.unpack_from(HDR_FMT, buf, 0)
    magic, ksz, kaddr, rsz, raddr, ssz, saddr, tags, page, hver, osver, name, cmdline, idb = f
    assert magic == b"ANDROID!", magic
    off = page
    kernel = buf[off:off + ksz]; off += pad(ksz, page)
    ramdisk = buf[off:off + rsz]; off += pad(rsz, page)
    second = buf[off:off + ssz]; off += pad(ssz, page)
    return {"fields": list(f), "page": page, "kernel": kernel, "ramdisk": ramdisk, "second": second,
            "end": off, "name": name.rstrip(b"\0"), "cmdline": cmdline.rstrip(b"\0"), "id": idb}


def aosp_id(kernel, ramdisk, second):
    h = hashlib.sha1()
    for blob in (kernel, ramdisk, second):
        h.update(blob)
        h.update(struct.pack("<I", len(blob)))
    return h.digest()


def build_boot(parsed, ramdisk, fix_id):
    f = list(parsed["fields"])
    page = parsed["page"]
    f[3] = len(ramdisk)
    if fix_id:
        f[13] = aosp_id(parsed["kernel"], ramdisk, parsed["second"]).ljust(32, b"\0")
    hdr = struct.pack(HDR_FMT, *f)
    out = bytearray(hdr.ljust(page, b"\0"))
    for blob in (parsed["kernel"], ramdisk, parsed["second"]):
        out += blob + b"\0" * (pad(len(blob), page) - len(blob))
    return bytes(out)


def cpio_parse(data):
    entries, off = [], 0
    while True:
        assert data[off:off + 6] == b"070701", f"bad cpio magic at {off}"
        fields = [int(data[off + 6 + i * 8: off + 14 + i * 8], 16) for i in range(13)]
        namesize, filesize = fields[11], fields[6]
        name_start = off + 110
        name = data[name_start:name_start + namesize - 1].decode()
        doff = (name_start + namesize + 3) & ~3
        body = data[doff:doff + filesize]
        off = (doff + filesize + 3) & ~3
        if name == "TRAILER!!!":
            return entries
        entries.append({"name": name, "fields": fields, "data": body})


def cpio_build(entries):
    out = bytearray()

    def emit(name, fields, body):
        nb = name.encode() + b"\0"
        fields = list(fields)
        fields[6] = len(body)
        fields[11] = len(nb)
        out.extend(b"070701" + b"".join(b"%08X" % v for v in fields) + nb)
        out.extend(b"\0" * ((-len(out)) % 4))
        out.extend(body)
        out.extend(b"\0" * ((-len(out)) % 4))

    for e in entries:
        emit(e["name"], e["fields"], e["data"])
    emit("TRAILER!!!", [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0], b"")
    return bytes(out)


def ramdisk_unpack(blob):
    if blob[:2] == b"\x1f\x8b":
        return "gzip", gzip.decompress(blob)
    return "raw", blob
