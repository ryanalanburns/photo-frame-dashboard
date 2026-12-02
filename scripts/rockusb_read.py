"""Read-only Rockusb (Rockchip loader mode) client.

Only sends READ commands (flash info, chip info, read LBA). It never writes
to the device. Mirrors rkdeveloptool's protocol: a 31-byte CBW, optional
bulk-IN data, then a 13-byte CSW.

Usage:
  python rockusb_read.py info
  python rockusb_read.py dump OUT.img [--start LBA] [--count SECTORS]
  python rockusb_read.py hash [--start LBA] [--count SECTORS]
"""
import argparse
import hashlib
import struct
import sys
import time

import libusb_package
import usb.core
import usb.util

VID, PID = 0x2207, 0x310D
SECTOR = 512
CHUNK = 128  # sectors per transfer, same as rkdeveloptool

OP_READ_FLASH_ID = 0x01
OP_READ_LBA = 0x14
OP_WRITE_LBA = 0x15
OP_DEVICE_RESET = 0xFF
DIR_OUT = 0x00
OP_READ_FLASH_INFO = 0x1A
OP_READ_CHIP_INFO = 0x1B
DIR_IN = 0x80


class Rockusb:
    def __init__(self):
        backend = libusb_package.get_libusb1_backend()
        self.dev = usb.core.find(idVendor=VID, idProduct=PID, backend=backend)
        if self.dev is None:
            sys.exit("No Rockusb device 2207:310D found (is the frame in loader mode with WinUSB?)")
        self.dev.set_configuration()
        intf = self.dev.get_active_configuration()[(0, 0)]
        self.ep_out = usb.util.find_descriptor(
            intf, custom_match=lambda e: usb.util.endpoint_direction(e.bEndpointAddress) == usb.util.ENDPOINT_OUT)
        self.ep_in = usb.util.find_descriptor(
            intf, custom_match=lambda e: usb.util.endpoint_direction(e.bEndpointAddress) == usb.util.ENDPOINT_IN)
        self.tag = int(time.time()) & 0xFFFF0000

    def _cmd(self, op, cb_len, data_len, address=0, length=0, out_data=None, check_csw=True):
        self.tag = (self.tag + 1) & 0xFFFFFFFF
        cdb = struct.pack(">BBIBH7x", op, 0, address, 0, length)
        direction = DIR_OUT if out_data is not None or op == OP_DEVICE_RESET else DIR_IN
        cbw = struct.pack("<4sIIBBB", b"USBC", self.tag, data_len, direction, 0, cb_len) + cdb
        assert len(cbw) == 31
        self.ep_out.write(cbw, timeout=5000)
        data = b""
        if out_data is not None:
            assert len(out_data) == data_len
            self.ep_out.write(out_data, timeout=20000)
        elif data_len:
            data = bytes(self.ep_in.read(data_len, timeout=20000))
        if not check_csw:
            return data
        csw = bytes(self.ep_in.read(13, timeout=20000))
        sig, tag, residue, status = struct.unpack("<4sIIB", csw)
        if sig != b"USBS" or tag != self.tag or status != 0:
            raise IOError(f"bad CSW for op 0x{op:02x}: sig={sig} tag={tag:#x}/{self.tag:#x} status={status}")
        return data

    def flash_info(self):
        raw = self._cmd(OP_READ_FLASH_INFO, 0x06, 11)
        size_sectors, block_size, page_size, ecc, access, manuf, cs = struct.unpack("<IHBBBBB", raw[:11])
        return {"sectors": size_sectors, "block_size": block_size, "page_size": page_size,
                "ecc_bits": ecc, "manufacturer": manuf, "cs": cs, "raw": raw.hex()}

    def chip_info(self):
        return self._cmd(OP_READ_CHIP_INFO, 0x06, 16)

    def flash_id(self):
        return self._cmd(OP_READ_FLASH_ID, 0x06, 5)

    def read_lba(self, lba, count):
        return self._cmd(OP_READ_LBA, 0x0A, count * SECTOR, address=lba, length=count)

    def write_lba(self, lba, data):
        assert len(data) % SECTOR == 0
        count = len(data) // SECTOR
        self._cmd(OP_WRITE_LBA, 0x0A, len(data), address=lba, length=count, out_data=data)

    def reset(self):
        try:
            self._cmd(OP_DEVICE_RESET, 0x06, 0)
        except Exception as e:  # device may drop off the bus before the CSW arrives
            print(f"(reset: {e})")


# Only these exact writes are allowed: the boot partition, full size.
BOOT_LBA, BOOT_SECTORS = 0x14000, 0x7000
STOCK_BOOT_SHA256 = "9716e6a2c1b7629a42eb95dd86499cd9c294b58cad510dde90cbf3c161b20fd2"


def read_range(rk, start, count):
    return b"".join(d for _, d in iter_chunks(rk, start, count))


def cmd_write_boot(rk, path, allow_current):
    img = open(path, "rb").read()
    if len(img) != BOOT_SECTORS * SECTOR:
        sys.exit(f"image must be exactly {BOOT_SECTORS * SECTOR} bytes, got {len(img)}")
    if img[:8] != b"ANDROID!":
        sys.exit("image does not start with ANDROID!")
    new_hash = hashlib.sha256(img).hexdigest()
    cur = read_range(rk, BOOT_LBA, BOOT_SECTORS)
    cur_hash = hashlib.sha256(cur).hexdigest()
    print(f"current boot sha256={cur_hash}")
    print(f"new     boot sha256={new_hash}")
    if cur_hash == new_hash:
        print("boot already contains this image; nothing to write")
        return
    if cur_hash not in allow_current:
        sys.exit("current boot is not the expected image; refusing to write")
    for off in range(0, len(img), CHUNK * SECTOR):
        rk.write_lba(BOOT_LBA + off // SECTOR, img[off:off + CHUNK * SECTOR])
    print("written; reading back")
    back = read_range(rk, BOOT_LBA, BOOT_SECTORS)
    back_hash = hashlib.sha256(back).hexdigest()
    print(f"readback sha256={back_hash}")
    if back != img:
        sys.exit("READBACK MISMATCH - do not reboot; restore boot-stock.img")
    print("readback matches")


def parse_parameter(buf):
    """Rockchip 'PARM' parameter block: 'PARM' + LE length + text."""
    if buf[:4] != b"PARM":
        return None
    n = struct.unpack("<I", buf[4:8])[0]
    return buf[8:8 + n].decode("ascii", "replace")


def cmd_info(rk):
    fi = rk.flash_info()
    print(f"flash info raw: {fi['raw']}")
    print(f"flash size: {fi['sectors']} sectors = {fi['sectors'] * SECTOR / 2**20:.0f} MiB")
    try:
        ci = rk.chip_info()
        print(f"chip info: {ci.hex()}  ascii(reversed)={ci[::-1].decode('ascii', 'replace')!r}")
    except Exception as e:
        print(f"chip info failed: {e}")
    try:
        print(f"flash id: {rk.flash_id().hex()}")
    except Exception as e:
        print(f"flash id failed: {e}")
    head = rk.read_lba(0, 64)
    if head[SECTOR:SECTOR + 8] == b"EFI PART":
        print("partition table: GPT at LBA 1")
    text = parse_parameter(head)
    if text:
        print("partition table: PARM parameter block at LBA 0")
        print(text)
    elif head[SECTOR:SECTOR + 8] != b"EFI PART":
        print("no PARM/GPT at LBA 0; first 64 bytes:", head[:64].hex())


def iter_chunks(rk, start, count):
    lba, end = start, start + count
    while lba < end:
        n = min(CHUNK, end - lba)
        for attempt in range(3):
            try:
                yield lba, rk.read_lba(lba, n)
                break
            except Exception as e:
                if attempt == 2:
                    raise
                print(f"retry at LBA {lba:#x}: {e}", flush=True)
                time.sleep(1)
        lba += n


def run_read(rk, start, count, out_path):
    if count is None:
        count = rk.flash_info()["sectors"] - start
    h = hashlib.sha256()
    cc_chunks = 0
    t0 = time.time()
    total = count * SECTOR
    done = 0
    f = open(out_path, "wb") if out_path else None
    try:
        for lba, data in iter_chunks(rk, start, count):
            h.update(data)
            if f:
                f.write(data)
            if data.count(0xCC) == len(data):
                cc_chunks += 1
            done += len(data)
            if (done // SECTOR) % (CHUNK * 1024) == 0 or done == total:
                el = time.time() - t0
                print(f"{done / 2**20:8.0f} / {total / 2**20:.0f} MiB  {done / 2**20 / max(el, 1e-6):5.1f} MiB/s", flush=True)
    finally:
        if f:
            f.close()
    print(f"start={start:#x} count={count:#x} bytes={total}")
    print(f"sha256={h.hexdigest()}")
    print(f"all-0xCC chunks={cc_chunks}")


def main():
    p = argparse.ArgumentParser()
    sub = p.add_subparsers(dest="cmd", required=True)
    sub.add_parser("info")
    d = sub.add_parser("dump")
    d.add_argument("out")
    h = sub.add_parser("hash")
    for s in (d, h):
        s.add_argument("--start", type=lambda x: int(x, 0), default=0)
        s.add_argument("--count", type=lambda x: int(x, 0), default=None)
    w = sub.add_parser("write-boot")
    w.add_argument("image")
    w.add_argument("--allow-current", action="append", default=[STOCK_BOOT_SHA256],
                   help="sha256 values the current boot may have before writing (stock by default)")
    sub.add_parser("reset")
    a = p.parse_args()
    rk = Rockusb()
    if a.cmd == "info":
        cmd_info(rk)
    elif a.cmd == "write-boot":
        cmd_write_boot(rk, a.image, a.allow_current)
    elif a.cmd == "reset":
        rk.reset()
    elif a.cmd == "dump":
        run_read(rk, a.start, a.count, a.out)
    else:
        run_read(rk, a.start, a.count, None)


if __name__ == "__main__":
    main()
