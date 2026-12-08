"""Build geometric app icons with the Python standard library; no downloaded assets."""
from pathlib import Path
import struct
import zlib

def chunk(kind, data):
    return struct.pack('>I', len(data)) + kind + data + struct.pack('>I', zlib.crc32(kind + data) & 0xffffffff)

def inside(x, y, x0, y0, width, radius):
    if not (x0 <= x < x0 + width and y0 <= y < y0 + width):
        return False
    cx = max(x0 + radius, min(x, x0 + width - radius))
    cy = max(y0 + radius, min(y, y0 + width - radius))
    return (x - cx) ** 2 + (y - cy) ** 2 <= radius ** 2

root = Path(__file__).resolve().parents[1] / 'public/icons'
for size, name in [(180, 'apple-touch-icon.png'), (192, 'icon-192.png'), (512, 'icon-512.png')]:
    raw = bytearray()
    for y in range(size):
        raw.append(0)
        for x in range(size):
            rgb = (45, 73, 55)
            for j, (xx, yy) in enumerate([(132, 132), (268, 132), (132, 268), (268, 268)]):
                if inside(x * 512 / size, y * 512 / size, xx, yy, 112, 22):
                    rgb = (237, 150, 116) if j == 3 else (231, 239, 201)
            raw.extend(rgb)
    png = b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', size, size, 8, 2, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(raw)) + chunk(b'IEND', b'')
    (root / name).write_bytes(png)
