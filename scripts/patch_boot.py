"""Build a patched WF133 boot image that trusts this PC's ADB key and gives a root adbd.

Changes to the ramdisk, nothing else:
  * add /adb_keys (root:root 0644) containing the PC's adbkey.pub
  * default.prop: ro.secure=1 -> 0, ro.debuggable=0 -> 1
ADB authorization stays ON (ro.adb.secure is not touched), so only keys in
/adb_keys (or ones approved on screen) are accepted.
Kernel, second stage, page size and the header id are left as stock. The
output is the full partition size; bytes after the image are copied from stock.

Usage: patch_boot.py boot-stock.img adbkey.pub boot-patched.img
"""
import gzip
import hashlib
import os
import sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from bootimg import parse_boot, build_boot, ramdisk_unpack, cpio_parse, cpio_build

EXPECT_STOCK = "9716e6a2c1b7629a42eb95dd86499cd9c294b58cad510dde90cbf3c161b20fd2"

stock_path, key_path, out_path = sys.argv[1:4]
stock = open(stock_path, "rb").read()
if hashlib.sha256(stock).hexdigest() != EXPECT_STOCK:
    sys.exit("stock boot image hash does not match the backup; refusing")

key = open(key_path, "rb").read().strip() + b"\n"
assert key.startswith(b"QAAAA"), "adbkey.pub does not look like an adb public key"

p = parse_boot(stock)
kind, cpio = ramdisk_unpack(p["ramdisk"])
assert kind == "gzip"
entries = cpio_parse(cpio)
names = [e["name"] for e in entries]
assert "adb_keys" not in names

prop = next(e for e in entries if e["name"] == "default.prop")
text = prop["data"].decode()
assert "ro.secure=1\n" in text and "ro.debuggable=0\n" in text
prop["data"] = text.replace("ro.secure=1\n", "ro.secure=0\n").replace("ro.debuggable=0\n", "ro.debuggable=1\n").encode()

tmpl = prop["fields"]
fields = list(tmpl)
fields[0] = max(e["fields"][0] for e in entries) + 1  # new inode
fields[1] = 0o100644
fields[2] = fields[3] = 0
fields[4] = 1
entries.append({"name": "adb_keys", "fields": fields, "data": key})
entries.sort(key=lambda e: e["name"])

new_cpio = cpio_build(entries)
new_ramdisk = gzip.compress(new_cpio, compresslevel=9, mtime=0)
img = build_boot(p, new_ramdisk, fix_id=False)
if len(img) > len(stock):
    sys.exit(f"patched image ({len(img)}) larger than partition ({len(stock)})")
img = img + stock[len(img):]
open(out_path, "wb").write(img)
print(f"ramdisk {len(p['ramdisk'])} -> {len(new_ramdisk)} bytes")
print(f"wrote {out_path} ({len(img)} bytes) sha256={hashlib.sha256(img).hexdigest()}")
