"""Finds the photo frame on the home Wi-Fi and connects ADB to it.

Scans the local network for ADB on port 5555, connects, and keeps the
one whose model is WF133. (Handy if the frame's address ever changes.)

Usage: find_frame.py [192.168.1]
Prints the frame's address, e.g. 192.168.1.50:5555
"""
import concurrent.futures
import os
import socket
import subprocess
import sys

ADB = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'tools', 'platform-tools', 'adb.exe')
prefix = sys.argv[1] if len(sys.argv) > 1 else '192.168.1'


def open_port(ip):
    try:
        socket.create_connection((ip, 5555), timeout=0.6).close()
        return ip
    except OSError:
        return None


with concurrent.futures.ThreadPoolExecutor(64) as pool:
    hosts = [ip for ip in pool.map(open_port, ['%s.%d' % (prefix, i) for i in range(1, 255)]) if ip]

for ip in hosts:
    addr = ip + ':5555'
    subprocess.run([ADB, 'connect', addr], capture_output=True, timeout=20)
    model = subprocess.run([ADB, '-s', addr, 'shell', 'getprop ro.product.model'],
                           capture_output=True, text=True, timeout=20).stdout.strip()
    if model == 'WF133':
        print(addr)
        sys.exit(0)
print('frame not found on %s.x (is it on and on Wi-Fi?)' % prefix)
sys.exit(1)
