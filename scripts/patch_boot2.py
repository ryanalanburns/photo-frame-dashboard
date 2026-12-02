"""Build the WF133 boot image, version 2.

Starts from the stock backup and applies:
  * /adb_keys with this PC's ADB key (root:root 0644)
  * default.prop: ro.secure=1 -> 0, ro.debuggable=0 -> 1
  * /homedash.sh (root:root 0750): opens the dashboard app after boot
  * init.rc: a one-shot "homedash" service started when boot completes
Kernel, second stage, page size and header id stay stock.

Usage: patch_boot2.py boot-stock.img adbkey.pub boot-patched-v2.img
"""
import gzip
import hashlib
import os
import sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from bootimg import parse_boot, build_boot, ramdisk_unpack, cpio_parse, cpio_build

EXPECT_STOCK = "9716e6a2c1b7629a42eb95dd86499cd9c294b58cad510dde90cbf3c161b20fd2"

HOMEDASH_SH = b"""#!/system/bin/sh
# Opens the home dashboard after boot (added by the dashboard boot patch).
# The frame's software blocks other apps from starting themselves at boot,
# so init starts it here. Repeats for a few minutes in case the photo app
# comes to the front later.
sleep 20
i=0
while [ $i -lt 6 ]; do
  am start -n com.homeframe.dashboard/.MainActivity >/dev/null 2>&1
  sleep 30
  i=$((i+1))
done
"""

INIT_RC_ADD = b"""
# Home dashboard: open the dashboard app once boot completes.
service homedash /system/bin/sh /homedash.sh
    class late_start
    user root
    group root
    oneshot
    disabled
    seclabel u:r:shell:s0

on property:sys.boot_completed=1
    start homedash
"""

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
by_name = {e["name"]: e for e in entries}
assert "adb_keys" not in by_name and "homedash.sh" not in by_name

prop = by_name["default.prop"]
text = prop["data"].decode()
assert "ro.secure=1\n" in text and "ro.debuggable=0\n" in text
prop["data"] = text.replace("ro.secure=1\n", "ro.secure=0\n").replace("ro.debuggable=0\n", "ro.debuggable=1\n").encode()

rc = by_name["init.rc"]
assert b"homedash" not in rc["data"]
rc["data"] = rc["data"].rstrip(b"\n") + b"\n" + INIT_RC_ADD

next_inode = max(e["fields"][0] for e in entries) + 1


def new_file(name, data, mode):
    global next_inode
    f = list(prop["fields"])
    f[0] = next_inode
    next_inode += 1
    f[1] = mode
    f[2] = f[3] = 0
    f[4] = 1
    entries.append({"name": name, "fields": f, "data": data})


new_file("adb_keys", key, 0o100644)
new_file("homedash.sh", HOMEDASH_SH, 0o100750)
entries.sort(key=lambda e: e["name"])

new_ramdisk = gzip.compress(cpio_build(entries), compresslevel=9, mtime=0)
img = build_boot(p, new_ramdisk, fix_id=False)
if len(img) > len(stock):
    sys.exit("patched image larger than partition")
img = img + stock[len(img):]
open(out_path, "wb").write(img)
print(f"wrote {out_path} ({len(img)} bytes) sha256={hashlib.sha256(img).hexdigest()}")
