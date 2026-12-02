"""Checks whether the frame's network ADB demands a key.

Opens a raw ADB connection and sends CONNECT without any key.
  AUTH reply  -> the frame requires an approved key (safe).
  CNXN reply  -> the frame let us in with no key (NOT safe on a shared network).

Usage: adb_auth_probe.py 192.168.1.50 [5555]
"""
import socket
import struct
import sys

CNXN, AUTH = 0x4E584E43, 0x48545541


def msg(cmd, a0, a1, data):
    return struct.pack('<6I', cmd, a0, a1, len(data), sum(data) & 0xFFFFFFFF, cmd ^ 0xFFFFFFFF) + data


host = sys.argv[1]
port = int(sys.argv[2]) if len(sys.argv) > 2 else 5555
s = socket.create_connection((host, port), timeout=30)
s.sendall(msg(CNXN, 0x01000000, 4096, b'host::probe\0'))
hdr = b''
while len(hdr) < 24:
    chunk = s.recv(24 - len(hdr))
    if not chunk:
        break
    hdr += chunk
s.close()
if len(hdr) < 24:
    print('NO REPLY (connection closed)')
    sys.exit(2)
cmd = struct.unpack('<I', hdr[:4])[0]
if cmd == AUTH:
    print('AUTH: key required (safe)')
elif cmd == CNXN:
    print('CNXN: connected WITHOUT a key (not safe)')
    sys.exit(1)
else:
    print('other reply 0x%08x' % cmd)
