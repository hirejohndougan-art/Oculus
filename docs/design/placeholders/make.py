"""Draws Oculus's generic image placeholders (no organization's name: they work for any site) (Timeline theme colors) as SVG and PNG.

Colors are the Timeline starter theme's own tokens (packages/core/src/starter-themes.ts):
placeholderBackground #cfc9b8, placeholderText #333a45, heading #1b2a4a, accent #e6c15a.
Type is Work Sans, the theme's heading and body font.
"""
import subprocess, html, sys, os

BG, FG, NAVY, GOLD = "#cfc9b8", "#333a45", "#1b2a4a", "#e6c15a"
W, H = 1600, 1200
OUT = sys.argv[1] if len(sys.argv) > 1 else "out"
os.makedirs(OUT, exist_ok=True)

def frame(cx, cy):
    # a photo-frame outline: the "picture" every variant starts from
    return (f'<g fill="none" stroke="{NAVY}" stroke-width="10" stroke-linejoin="round">'
            f'<rect x="{cx-110}" y="{cy-85}" width="220" height="170" rx="6"/>'
            f'<path d="M{cx-90} {cy+60} L{cx-30} {cy-5} L{cx+10} {cy+30} L{cx+40} {cy+5} L{cx+90} {cy+60}"/>'
            f'<circle cx="{cx+45}" cy="{cy-40}" r="16"/></g>')

def badge(cx, cy, kind):
    # a round navy badge on the frame's lower right corner, with a white mark
    bx, by = cx + 110, cy + 85
    g = f'<circle cx="{bx}" cy="{by}" r="58" fill="{NAVY}" stroke="{BG}" stroke-width="10"/>'
    s = 'fill="none" stroke="#ffffff" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"'
    if kind == "lock":
        g += f'<rect x="{bx-26}" y="{by-6}" width="52" height="40" rx="5" fill="#ffffff"/>'
        g += f'<path d="M{bx-16} {by-6} V{by-20} a16 16 0 0 1 32 0 V{by-6}" {s}/>'
    elif kind == "clock":
        g += f'<circle cx="{bx}" cy="{by}" r="30" {s}/><path d="M{bx} {by-17} V{by} L{bx+14} {by+10}" {s}/>'
    elif kind == "copyright":
        g += f'<circle cx="{bx}" cy="{by}" r="30" {s}/><path d="M{bx+13} {by-10} a16 16 0 1 0 0 20" {s}/>'
    elif kind == "eye":
        g += f'<path d="M{bx-32} {by} q32 -34 64 0 q-32 34 -64 0z" {s}/><circle cx="{bx}" cy="{by}" r="9" fill="#ffffff"/>'
        g += f'<path d="M{bx-30} {by+30} L{bx+30} {by-30}" {s}/>'
    return g

def wrap(text, n):
    words, lines, cur = text.split(), [], ""
    for w in words:
        if len(cur) + len(w) + 1 > n and cur:
            lines.append(cur); cur = w
        else:
            cur = (cur + " " + w).strip()
    return lines + [cur]

def svg(kind, title, body):
    cx, cy = W // 2, 420
    t = html.escape(title)
    lines = wrap(body, 58)
    body_svg = "".join(
        f'<text x="{W//2}" y="{750 + i*58}" text-anchor="middle" font-family="Work Sans" font-weight="400" font-size="40" fill="{FG}">{html.escape(l)}</text>'
        for i, l in enumerate(lines))
    return f'''<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}" role="img" aria-label="{t}. {html.escape(body)}">
<rect width="{W}" height="{H}" fill="{BG}"/>
<rect x="40" y="40" width="{W-80}" height="{H-80}" fill="none" stroke="{FG}" stroke-opacity="0.35" stroke-width="3"/>
{frame(cx, cy)}{badge(cx, cy, kind)}
<text x="{W//2}" y="670" text-anchor="middle" font-family="Work Sans" font-weight="700" font-size="76" fill="{NAVY}">{t}</text>
{body_svg}
<rect x="{W//2-60}" y="{H-200}" width="120" height="8" fill="{GOLD}"/>
</svg>'''

VARIANTS = {
  "in-person": ("lock", "Available to view in person",
                "This image is kept in the archive and is not shown online. It can be seen in person."),
  "not-digitized": ("clock", "Not yet digitized",
                "This item has not been scanned yet. The original is kept in the archive."),
  "copyright": ("copyright", "Held back for copyright",
                "This image can't be shown online because of copyright. The original can be seen in person."),
  "sensitive": ("eye", "Image hidden",
                "This image may be upsetting or private, so it is not shown online. Staff can help if you need to see it."),
}

for key, (kind, title, body) in VARIANTS.items():
    p = os.path.join(OUT, f"placeholder-{key}")
    open(p + ".svg", "w").write(svg(kind, title, body))
    subprocess.run(["rsvg-convert", "-w", str(W), "-o", p + ".png", p + ".svg"], check=True)
    print(p)
