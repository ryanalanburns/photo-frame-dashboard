"""Find which hash formula produces the stock boot image's 'id' field."""
import hashlib
import itertools
import struct
import sys
import os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from bootimg import parse_boot, pad

buf = open(sys.argv[1], "rb").read()
p = parse_boot(buf)
target = p["id"]
page = p["page"]
k, r, s = p["kernel"], p["ramdisk"], p["second"]
padded = lambda b: b + b"\0" * (pad(len(b), page) - len(b))
L = lambda b: struct.pack("<I", len(b))
B = lambda b: struct.pack(">I", len(b))

blobs = {"k": k, "r": r, "s": s, "K": padded(k), "R": padded(r), "S": padded(s)}
found = False
for algo in ("sha1", "sha256", "md5"):
    for names in ("krs", "KRS", "kr", "KR", "rks", "k", "r"):
        for sizes in ("none", "after", "end", "after_be", "end_be"):
            h = hashlib.new(algo)
            parts = [blobs[n] for n in names]
            if sizes == "none":
                seq = parts
            elif sizes == "after":
                seq = [x for b in parts for x in (b, L(b))]
            elif sizes == "after_be":
                seq = [x for b in parts for x in (b, B(b))]
            elif sizes == "end":
                seq = parts + [L(b) for b in parts]
            else:
                seq = parts + [B(b) for b in parts]
            for x in seq:
                h.update(x)
            d = h.digest()
            if target[:len(d)] == d[:len(target)] or target[:20] == d[:20]:
                print("MATCH", algo, names, sizes)
                found = True
# whole regions
for algo in ("sha1", "sha256"):
    for end in (p["end"], len(buf), page + pad(len(k), page) + pad(len(r), page)):
        d = hashlib.new(algo, buf[page:end]).digest()
        if target[:20] == d[:20]:
            print("MATCH region", algo, hex(end))
            found = True
print("found" if found else "no match", "target:", target.hex())
