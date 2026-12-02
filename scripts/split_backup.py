"""Check the pre-userdata backup and save small partitions as separate files."""
import hashlib
import os
import sys

img = sys.argv[1]
outdir = os.path.dirname(img)
parts = {
    "uboot": (0x2000, 0x2000), "misc": (0x4000, 0x2000), "resource": (0x6000, 0x8000),
    "kernel": (0xE000, 0x6000), "boot": (0x14000, 0x7000), "recovery": (0x1B000, 0x10000),
    "backup": (0x2B000, 0x20000), "cache": (0x4B000, 0x40000), "metadata": (0x8B000, 0x8000),
    "kpanic": (0x93000, 0x2000), "system": (0x95000, 0x200000), "radical_update": (0x295000, 0x20000),
}
save = {"uboot", "misc", "resource", "kernel", "boot", "recovery"}
with open(img, "rb") as f:
    for name, (off, size) in parts.items():
        f.seek(off * 512)
        data = f.read(size * 512)
        ext4 = data[0x438:0x43A] == b"\x53\xef"
        empty = data.count(0) == len(data)
        digest = hashlib.sha256(data).hexdigest()
        print(f"{name:15} {data[:8]!r:24} ext4={ext4!s:5} empty={empty!s:5} sha256={digest}")
        if name in save:
            with open(os.path.join(outdir, f"{name}-stock.img"), "wb") as o:
                o.write(data)
