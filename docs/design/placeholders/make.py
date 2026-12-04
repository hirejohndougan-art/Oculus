"""Oculus "Available to view in person" placeholder designs in the sign-in screen's style.

Follows the sign-in artwork (T-124): the artifact icons on the sign-in background #f3f5f9, a white rounded
card (16px corners, soft shadow) and the icon palette: midnight #1d3461, mid blue #3b5a8f, cream #f3ead8,
orange #f28c28, sky #7cc4ef. Heading in Roboto 700, as on the sign-in card. Generic: no organization's name.
Writes four still designs (SVG and PNG) and an animated HTML preview of each.
"""
import base64, json, math, os, random, subprocess, sys, html

HERE = os.path.dirname(os.path.abspath(__file__))
ICONS = json.load(open(sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, "icons.json")))
OUT = sys.argv[2] if len(sys.argv) > 2 else os.path.join(HERE, "out2")
os.makedirs(OUT, exist_ok=True)

SKY, MID, BLUE, CREAM, ORANGE, WHITE = "#f3f5f9", "#1d3461", "#3b5a8f", "#f3ead8", "#f28c28", "#ffffff"
TITLE = "Available to view in person"
W, H = 1600, 1200
FONT = "Roboto, sans-serif"

def uri(icon_id):
    return "data:image/svg+xml;base64," + base64.b64encode(ICONS[icon_id].encode()).decode()

def icon(icon_id, x, y, size, rot=0, opacity=1.0):
    c = size / 2
    return (f'<g transform="translate({x:.1f} {y:.1f}) rotate({rot:.0f} {c:.1f} {c:.1f})" opacity="{opacity}">'
            f'<image href="{uri(icon_id)}" width="{size}" height="{size}"/></g>')

DRAWINGS = [k for k in ICONS if k not in ("padlock", "oculus-eye")]

def scatter(seed, n, w=W, h=H, sizes=(56, 72, 88, 104), opacity=1.0, avoid=None):
    """The falling icons, frozen: spread evenly across and down (golden-ratio steps, as FallingIcons.tsx)."""
    r = random.Random(seed)
    start = r.randrange(len(DRAWINGS))
    out = []
    for i in range(n):
        s = r.choice(sizes)
        x = ((i * 0.7548776662) % 1) * (w + s * 0.6) - s * 0.8
        y = ((i * 0.5698402910) % 1) * (h + s) - s * 0.5
        if avoid and avoid[0] - s < x < avoid[2] and avoid[1] - s < y < avoid[3]:
            continue
        out.append(icon(DRAWINGS[(start + i * 7) % len(DRAWINGS)], x, y, s, r.uniform(-40, 40), opacity))
    return "".join(out)

def card(cx, cy, w, h, inner):
    x, y = cx - w / 2, cy - h / 2
    return (f'<rect x="{x}" y="{y + 14}" width="{w}" height="{h}" rx="32" fill="{MID}" opacity="0.10" filter="url(#blur)"/>'
            f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="32" fill="{WHITE}" stroke="#d7dce2" stroke-width="2"/>{inner}')

def title(x, y, size, color, anchor="middle"):
    return (f'<text x="{x}" y="{y}" text-anchor="{anchor}" font-family="{FONT}" font-weight="700" '
            f'font-size="{size}" fill="{color}">{html.escape(TITLE)}</text>')

def wrap(body):
    return (f'<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="{W}" height="{H}" '
            f'viewBox="0 0 {W} {H}" role="img" aria-label="{html.escape(TITLE)}">'
            f'<defs><filter id="blur" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="22"/></filter>'
            f'<clipPath id="clip"><rect width="{W}" height="{H}"/></clipPath></defs><g clip-path="url(#clip)">{body}</g></svg>')

def design_card():
    """A. The sign-in screen itself: falling icons behind a white card with the padlock."""
    body = f'<rect width="{W}" height="{H}" fill="{SKY}"/>' + scatter(11, 70)
    inner = icon("padlock", W / 2 - 80, 430, 160) + title(W / 2, 700, 64, MID)
    # The orange rule runs under the whole sentence (John, 2026-12-04 02:52 CT): Roboto 700 at 64px measures 766px.
    tw = 768
    inner += f'<rect x="{W/2 - tw/2}" y="732" width="{tw}" height="8" rx="4" fill="{ORANGE}"/>'
    return wrap(body + card(W / 2, 600, 1000, 440, inner))

def design_object():
    """B. One object, locked: the item's own type icon large, with an orange padlock badge."""
    body = f'<rect width="{W}" height="{H}" fill="{SKY}"/>' + scatter(5, 26, opacity=0.35, avoid=(300, 180, 1300, 1000))
    body += f'<circle cx="{W/2}" cy="470" r="250" fill="{WHITE}"/>'
    body += icon("photograph", W / 2 - 170, 300, 340)
    body += f'<circle cx="{W/2 + 175}" cy="615" r="92" fill="{WHITE}"/>' + icon("padlock", W / 2 + 105, 545, 140)
    body += title(W / 2, 900, 72, MID)
    body += f'<rect x="{W/2 - 56}" y="940" width="112" height="9" rx="4.5" fill="{ORANGE}"/>'
    return wrap(body)

def design_midnight():
    """C. Midnight: the icons on cream tiles, as on the dark sidebar, and a cream heading."""
    r = random.Random(3)
    body = f'<rect width="{W}" height="{H}" fill="{MID}"/>'
    start = r.randrange(len(DRAWINGS))
    for i in range(34):
        s = r.choice((64, 80, 96))
        x = ((i * 0.7548776662) % 1) * (W + s) - s * 0.6
        y = ((i * 0.5698402910) % 1) * (H + s) - s * 0.5
        if 250 < x + s and x < 1350 and 330 < y + s and y < 900:
            continue
        body += f'<circle cx="{x + s/2:.0f}" cy="{y + s/2:.0f}" r="{s*0.62:.0f}" fill="{CREAM}" opacity="0.9"/>'
        body += icon(DRAWINGS[(start + i * 7) % len(DRAWINGS)], x, y, s, r.uniform(-25, 25))
    body += f'<circle cx="{W/2}" cy="500" r="120" fill="{CREAM}"/>' + icon("padlock", W / 2 - 80, 420, 160)
    body += title(W / 2, 760, 72, CREAM)
    body += f'<rect x="{W/2 - 56}" y="800" width="112" height="9" rx="4.5" fill="{ORANGE}"/>'
    return wrap(body)

def design_shelf():
    """D. Archive shelf: a row of objects behind glass, the middle one locked; plain words beneath."""
    body = f'<rect width="{W}" height="{H}" fill="{SKY}"/>'
    row = ["photograph", "letter", "lantern-slide", "padlock", "map", "photo-album", "newspaper"]
    s, gap = 150, 40
    x0 = (W - (len(row) * s + (len(row) - 1) * gap)) / 2
    body += f'<rect x="{x0 - 60}" y="300" width="{len(row)*s + (len(row)-1)*gap + 120}" height="300" rx="32" fill="{WHITE}" stroke="#d7dce2" stroke-width="2"/>'
    body += f'<rect x="{x0 - 60}" y="600" width="{len(row)*s + (len(row)-1)*gap + 120}" height="18" rx="9" fill="{BLUE}"/>'
    for i, k in enumerate(row):
        x = x0 + i * (s + gap)
        if k == "padlock":
            body += f'<circle cx="{x + s/2}" cy="450" r="{s*0.62}" fill="{CREAM}"/>' + icon(k, x + 10, 385, s - 20)
        else:
            body += icon(k, x, 375, s, opacity=0.45)
    body += title(W / 2, 800, 72, MID)
    body += f'<rect x="{W/2 - 56}" y="840" width="112" height="9" rx="4.5" fill="{ORANGE}"/>'
    return wrap(body)

DESIGNS = {"a-sign-in-card": design_card, "b-locked-object": design_object,
           "c-midnight": design_midnight, "d-archive-shelf": design_shelf}

for name, fn in DESIGNS.items():
    p = os.path.join(OUT, "in-person-" + name)
    open(p + ".svg", "w").write(fn())
    subprocess.run(["rsvg-convert", "-w", str(W), "-o", p + ".png", p + ".svg"], check=True)
    print(p)
