import sys
import os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from bootimg import parse_boot, aosp_id, ramdisk_unpack, cpio_parse

buf = open(sys.argv[1], "rb").read()
p = parse_boot(buf)
f = p["fields"]
print(f"page={p['page']} kernel={len(p['kernel'])} ramdisk={len(p['ramdisk'])} second={len(p['second'])} end={p['end']} part={len(buf)}")
print(f"name={p['name']!r} cmdline={p['cmdline']!r} hdr_ver={f[9]} os_ver={f[10]:#x}")
print(f"id      ={p['id'].hex()}")
print(f"aosp sha={aosp_id(p['kernel'], p['ramdisk'], p['second']).hex()}")
kind, cpio = ramdisk_unpack(p["ramdisk"])
print(f"ramdisk compression={kind} cpio bytes={len(cpio)}")
ents = cpio_parse(cpio)
print(f"entries={len(ents)}")
for e in ents:
    mode = e["fields"][1]
    print(f"  {mode:06o} {e['fields'][2]}:{e['fields'][3]} {len(e['data']):8} {e['name']}")
for name in ("default.prop", "adb_keys"):
    for e in ents:
        if e["name"] == name:
            print(f"--- {name} ---")
            print(e["data"].decode(errors="replace"))
for e in ents:
    if e["name"].endswith(".rc") and b"adbd" in e["data"]:
        print(f"--- adbd lines in {e['name']} ---")
        for line in e["data"].decode(errors="replace").splitlines():
            if "adb" in line:
                print("   ", line)
