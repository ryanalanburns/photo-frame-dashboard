"""Compare two boot images: header, kernel, second, and every ramdisk entry."""
import difflib
import os
import sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from bootimg import parse_boot, ramdisk_unpack, cpio_parse

a_buf, b_buf = (open(x, "rb").read() for x in sys.argv[1:3])
a, b = parse_boot(a_buf), parse_boot(b_buf)
labels = ["magic", "kernel_size", "kernel_addr", "ramdisk_size", "ramdisk_addr", "second_size",
          "second_addr", "tags_addr", "page_size", "header_version", "os_version", "name", "cmdline", "id"]
for lab, x, y in zip(labels, a["fields"], b["fields"]):
    print(f"{'  same' if x == y else 'CHANGED'} header.{lab}" + ("" if x == y else f": {x} -> {y}"))
print(f"{'  same' if a['kernel'] == b['kernel'] else 'CHANGED'} kernel")
print(f"{'  same' if a['second'] == b['second'] else 'CHANGED'} second")
print(f"{'  same' if len(a_buf) == len(b_buf) else 'CHANGED'} total size {len(a_buf)} / {len(b_buf)}")
print(f"{'  same' if a_buf[b['end']:] == b_buf[b['end']:] else 'CHANGED'} bytes after image")
ea = {e["name"]: e for e in cpio_parse(ramdisk_unpack(a["ramdisk"])[1])}
eb = {e["name"]: e for e in cpio_parse(ramdisk_unpack(b["ramdisk"])[1])}
for n in sorted(set(ea) | set(eb)):
    if n not in ea:
        e = eb[n]
        print(f"ADDED   ramdisk/{n} mode={e['fields'][1]:06o} uid={e['fields'][2]} gid={e['fields'][3]} size={len(e['data'])}")
    elif n not in eb:
        print(f"REMOVED ramdisk/{n}")
    else:
        x, y = ea[n], eb[n]
        same_meta = x["fields"][1:4] == y["fields"][1:4]
        if x["data"] != y["data"] or not same_meta:
            print(f"CHANGED ramdisk/{n} (meta same={same_meta})")
            if n.endswith(".prop") or n.endswith(".rc"):
                for line in difflib.unified_diff(x["data"].decode().splitlines(), y["data"].decode().splitlines(), lineterm="", n=0):
                    print("    " + line)
print(f"ramdisk entries: {len(ea)} -> {len(eb)}")
