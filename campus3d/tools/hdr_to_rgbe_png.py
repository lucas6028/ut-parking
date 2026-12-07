"""Repack a Radiance .hdr (RGBE, RLE) as an RGBA PNG (R,G,B mantissa + exponent in A).

The artifact host serves standard web media types only, so the sky HDRI ships as PNG and is decoded
back to float in the browser (see engine.js loadRgbePng).
Usage: python tools/hdr_to_rgbe_png.py public/tex/sky_1k.hdr public/tex/sky_rgbe.png
"""
import sys
from PIL import Image


def read_hdr(path):
    data = open(path, 'rb').read()
    pos = 0
    # header lines until an empty line, then the resolution line
    while True:
        end = data.index(b'\n', pos)
        line = data[pos:end]
        pos = end + 1
        if line.strip() == b'':
            break
    end = data.index(b'\n', pos)
    res = data[pos:end].split()
    pos = end + 1
    h, w = int(res[1]), int(res[3])
    out = bytearray(w * h * 4)
    for y in range(h):
        if data[pos] == 2 and data[pos + 1] == 2 and (data[pos + 2] << 8 | data[pos + 3]) == w:
            pos += 4
            scan = [bytearray(w) for _ in range(4)]
            for c in range(4):
                x = 0
                while x < w:
                    count = data[pos]; pos += 1
                    if count > 128:
                        count -= 128
                        v = data[pos]; pos += 1
                        scan[c][x:x + count] = bytes([v]) * count
                    else:
                        scan[c][x:x + count] = data[pos:pos + count]; pos += count
                    x += count
            row = y * w * 4
            for x in range(w):
                out[row + x * 4:row + x * 4 + 4] = bytes((scan[0][x], scan[1][x], scan[2][x], scan[3][x]))
        else:  # flat scanline
            out[y * w * 4:(y + 1) * w * 4] = data[pos:pos + w * 4]
            pos += w * 4
    return w, h, bytes(out)


if __name__ == '__main__':
    w, h, px = read_hdr(sys.argv[1])
    Image.frombytes('RGBA', (w, h), px).save(sys.argv[2], optimize=True)
    print('wrote', sys.argv[2], w, h)
