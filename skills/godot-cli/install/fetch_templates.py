#!/usr/bin/env python3
"""Pull only the needed files out of Godot's export templates archive.

The full archive is about 1.3 GB and holds templates for every platform. It is
a zip, so HTTP range requests let us read its index and download just the
members we want (about 250 MB for web plus Android).

usage: fetch_templates.py URL DEST_DIR MEMBER [MEMBER...]
Exits non-zero on any failure so the caller can fall back to a full download.
"""
import io
import os
import sys
import urllib.request
import zipfile


class HttpFile(io.RawIOBase):
    def __init__(self, url):
        req = urllib.request.Request(url, headers={"Range": "bytes=0-0"})
        with urllib.request.urlopen(req, timeout=60) as r:
            if r.status != 206:
                raise IOError("server does not support range requests")
            self.url = r.geturl()  # follow the redirect once, reuse the final URL
            self.size = int(r.headers["Content-Range"].split("/")[1])
        self.pos = 0

    def readable(self):
        return True

    def seekable(self):
        return True

    def tell(self):
        return self.pos

    def seek(self, off, whence=0):
        self.pos = off if whence == 0 else self.pos + off if whence == 1 else self.size + off
        return self.pos

    def readinto(self, b):
        if self.pos >= self.size:
            return 0
        end = min(self.pos + len(b), self.size) - 1
        req = urllib.request.Request(self.url, headers={"Range": "bytes=%d-%d" % (self.pos, end)})
        with urllib.request.urlopen(req, timeout=300) as r:
            data = r.read()
        b[: len(data)] = data
        self.pos += len(data)
        return len(data)


def main():
    url, dest, members = sys.argv[1], sys.argv[2], sys.argv[3:]
    os.makedirs(dest, exist_ok=True)
    f = io.BufferedReader(HttpFile(url), buffer_size=16 * 1024 * 1024)
    with zipfile.ZipFile(f) as z:
        names = {os.path.basename(n): n for n in z.namelist()}
        for m in members:
            if m not in names:
                raise SystemExit("not in archive: %s" % m)
            tmp = os.path.join(dest, m + ".part")
            with z.open(names[m]) as src, open(tmp, "wb") as out:
                while True:
                    chunk = src.read(4 * 1024 * 1024)
                    if not chunk:
                        break
                    out.write(chunk)
            os.replace(tmp, os.path.join(dest, m))
            print("  fetched %s (%.0f MB)" % (m, os.path.getsize(os.path.join(dest, m)) / 1e6), flush=True)


if __name__ == "__main__":
    main()
