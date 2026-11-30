"""Makes S-093's fixtures: small invented JPEGs with real AC data, and
libjpeg's own 1/8 decode of each (Pillow's draft mode, libjpeg-turbo's
reduced IDCT). Every sample is generated here. Run once; the output is
checked in as bytes (base64) in jpeg-dc.fixtures.ts (python3 make-jpeg-dc-fixtures.py prints them as TSV)."""
import base64, io, math, sys
from PIL import Image, features

W, H = 75, 53


def rng(seed):
    s = seed
    while True:
        s = (s * 1103515245 + 12345) & 0x7FFFFFFF
        yield s


def planes(detailed_chroma):
    r = rng(93)
    y = Image.new("L", (W, H))
    cb = Image.new("L", (W, H))
    cr = Image.new("L", (W, H))
    for j in range(H):
        for i in range(W):
            v = 128 + 60 * math.sin(i / 3.1) * math.cos(j / 4.7) + 30 * (((i // 5) + (j // 3)) % 2) - 15
            v += (next(r) % 21) - 10
            y.putpixel((i, j), max(0, min(255, round(v))))
            if detailed_chroma:
                a = 128 + 50 * math.sin((i + 2 * j) / 5.3) + (next(r) % 11) - 5
                b = 128 + 45 * math.cos((2 * i - j) / 6.1) + (next(r) % 11) - 5
            else:
                # Flat over each 16 x 16 square (whole chroma blocks at 4:2:0
                # and 4:2:2): libjpeg scales such a block exactly as its DC.
                a = 128 + 55 * math.sin((i // 16) * 1.7 + (j // 16) * 0.9)
                b = 128 + 50 * math.cos((i // 16) * 1.1 - (j // 16) * 1.3)
            cb.putpixel((i, j), max(0, min(255, round(a))))
            cr.putpixel((i, j), max(0, min(255, round(b))))
    return y, cb, cr


def scans(data):
    """Each SOS's (components, Ss, Se, Ah, Al) and whether a DRI is set."""
    out, dri, i = [], 0, 2
    while i < len(data):
        m = data[i + 1]
        if m == 0xD9:
            break
        n = int.from_bytes(data[i + 2 : i + 4], "big")
        if m == 0xDD:
            dri = int.from_bytes(data[i + 4 : i + 6], "big")
        if m == 0xDA:
            c = data[i + 4]
            p = i + 5 + 2 * c
            out.append((c, data[p], data[p + 1], data[p + 2] >> 4, data[p + 2] & 15))
            j = i + 2 + n
            while not (data[j] == 0xFF and data[j + 1] not in (0,) and not 0xD0 <= data[j + 1] <= 0xD7):
                j += 1
            i = j
            continue
        i += 2 + n
    return out, dri


VARIANTS = [
    # name, subsampling, progressive, restart blocks, grey, detailed chroma
    ("baseline 4:2:0, optimised tables", "4:2:0", False, 0, False, False),
    ("baseline 4:2:2, restarts", "4:2:2", False, 3, False, False),
    ("baseline 4:4:4, detailed colour, restarts", "4:4:4", False, 2, False, True),
    ("progressive 4:2:0, optimised tables", "4:2:0", True, 0, False, False),
    ("progressive 4:2:2, restarts", "4:2:2", True, 4, False, False),
    ("progressive 4:4:4, detailed colour, restarts", "4:4:4", True, 5, False, True),
    ("progressive grey, restarts", None, True, 3, True, False),
]


def make(name, sub, progressive, restart, grey, detailed):
    y, cb, cr = planes(detailed)
    img = y if grey else Image.merge("YCbCr", (y, cb, cr))
    opts = {"quality": 88, "optimize": True, "progressive": progressive}
    if sub is not None:
        opts["subsampling"] = sub
    if restart:
        opts["restart_marker_blocks"] = restart
    buf = io.BytesIO()
    img.save(buf, "JPEG", **opts)
    data = buf.getvalue()
    sc, dri = scans(data)
    assert (dri > 0) == (restart > 0), (name, dri)
    if progressive:
        # AC first scans and AC refinements (Ah > 0, Ss > 0), DC with Al > 0.
        assert any(s[1] > 0 and s[3] == 0 for s in sc), name
        assert any(s[1] > 0 and s[3] > 0 for s in sc), name
        assert any(s[1] == 0 and s[3] > 0 for s in sc), name
    small = Image.open(io.BytesIO(data))
    small.draft("RGB", (W // 8, H // 8))  # Pillow picks the scale by floor division
    small = small.convert("RGB")
    assert small.size == ((W + 7) // 8, (H + 7) // 8), (name, small.size)
    return data, small.tobytes(), sc, dri


def main():
    print("// libjpeg", features.version("jpg"), "Pillow", Image.__version__, file=sys.stderr)
    for v in VARIANTS:
        data, rgb, sc, dri = make(*v)
        print(v[0], len(data), "bytes", len(sc), "scans", "DRI", dri, file=sys.stderr)
        print(f"{v[0]}\t{base64.b64encode(data).decode()}\t{base64.b64encode(rgb).decode()}")


main()
