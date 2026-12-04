"""Animated preview of the four "Available to view in person" designs (sign-in style)."""
import base64, json, random, sys, html

ICONS = json.load(open(sys.argv[1]))
OUT = sys.argv[2]
uri = lambda k: "data:image/svg+xml;base64," + base64.b64encode(ICONS[k].encode()).decode()
DRAW = [k for k in ICONS if k not in ("padlock", "oculus-eye")]
T = "Available to view in person"

def falling(seed, n, sizes, tile=False):
    r = random.Random(seed); start = r.randrange(len(DRAW)); out = []
    for i in range(n):
        s = r.choice(sizes); d = 16 * (0.85 + r.random() * 0.3)
        st = (f"--across:{(i*0.7548776662)%1:.4f};--size:{s}px;--drift:{round((r.random()*2-1)*30)}px;"
              f"--turn:{round(r.random()*360)}deg;--spin:{round((1 if r.random()<.5 else -1)*(120+r.random()*240))}deg;"
              f"--rest:{round(((i*0.569840291)%1)*100)}%;animation-duration:{d:.2f}s;animation-delay:{-r.random()*d:.2f}s")
        cls = "fall tile" if tile else "fall"
        out.append(f'<span class="{cls}" style="{st}"><i style="background-image:url({uri(DRAW[(start+i*7)%len(DRAW)])})"></i></span>')
    return "".join(out)

row = ["photograph", "letter", "lantern-slide", "padlock", "map", "photo-album", "newspaper"]
shelf = "".join(f'<i class="{"lock" if k=="padlock" else "obj"}" style="background-image:url({uri(k)})"></i>' for k in row)

page = f"""<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Available to view in person: placeholder designs</title>
<style>
body{{margin:0;font-family:Roboto,system-ui,sans-serif;background:#fff;color:#1d3461}}
header{{padding:24px 28px 4px}}h1{{font-size:22px;margin:0 0 4px}}header p{{margin:0;color:#4a5056}}
.grid{{display:grid;grid-template-columns:repeat(auto-fit,minmax(420px,1fr));gap:20px;padding:20px 28px 40px}}
figure{{margin:0}}figcaption{{font-size:14px;color:#4a5056;margin-top:8px}}figcaption b{{color:#1d3461}}
.ph{{position:relative;aspect-ratio:4/3;overflow:hidden;background:#f3f5f9;border-radius:12px;container-type:inline-size}}
.ph h2{{font-size:4.2cqw;margin:0;font-weight:700;color:#1d3461;text-align:center;line-height:1.2}}
.rule{{display:block;width:7cqw;height:.55cqw;border-radius:9px;background:#f28c28;margin:1.6cqw auto 0}}
.fall{{position:absolute;top:calc(var(--size)*-1.5);left:calc(var(--across)*(100% + var(--size)*.6) - var(--size)*.8);width:var(--size);height:var(--size);animation:fall linear infinite;animation-duration:inherit}}
.fall i{{display:block;width:100%;height:100%;background-size:contain;transform:rotate(var(--turn));animation:spin linear infinite;animation-duration:inherit;animation-delay:inherit}}
.fall.tile{{background:#f3ead8;border-radius:50%}}.fall.tile i{{width:76%;height:76%;margin:12%}}
@keyframes fall{{from{{top:calc(var(--size)*-1.5);transform:translateX(0)}}to{{top:calc(100% + var(--size)*.5);transform:translateX(var(--drift))}}}}
@keyframes spin{{from{{transform:rotate(var(--turn))}}to{{transform:rotate(calc(var(--turn) + var(--spin)))}}}}
.center{{position:absolute;inset:0;z-index:1;display:flex;flex-direction:column;align-items:center;justify-content:center}}
.card{{background:#fff;border:1px solid #d7dce2;border-radius:16px;box-shadow:0 12px 40px rgb(15 23 42/.18);padding:4cqw 6cqw 3.6cqw}}
.lockicon{{display:block;width:10cqw;height:10cqw;margin:0 auto 2.4cqw;background:url({uri("padlock")}) center/contain no-repeat}}
.a .fall{{opacity:1}}
.b .fall{{opacity:.35}}
.b .disc{{position:relative;width:31cqw;height:31cqw;border-radius:50%;background:#fff;margin-bottom:4cqw;animation:bob 6s ease-in-out infinite}}
.b .disc i{{position:absolute;inset:14%;background:url({uri("photograph")}) center/contain no-repeat}}
.b .disc b{{position:absolute;right:-6%;bottom:-4%;width:11.5cqw;height:11.5cqw;border-radius:50%;background:#fff;display:grid;place-items:center}}
.b .disc b::after{{content:"";width:8.5cqw;height:8.5cqw;background:url({uri("padlock")}) center/contain no-repeat;animation:nudge 3s ease-in-out infinite}}
.c{{background:#1d3461}}.c h2{{color:#f3ead8;background:#1d3461;padding:.6cqw 2.4cqw;border-radius:999px;box-shadow:0 0 0 1.6cqw #1d3461}}
.c .badge{{width:15cqw;height:15cqw;border-radius:50%;background:#f3ead8;display:grid;place-items:center;margin-bottom:3.4cqw;position:relative;z-index:1}}
.c .badge::after{{content:"";width:10cqw;height:10cqw;background:url({uri("padlock")}) center/contain no-repeat}}
.c h2,.c .rule{{position:relative;z-index:1}}
.d .shelf{{display:flex;gap:2.4cqw;background:#fff;border:1px solid #d7dce2;border-radius:16px;padding:3cqw 3.6cqw;border-bottom:1.1cqw solid #3b5a8f;margin-bottom:5cqw}}
.d .shelf i{{width:8.4cqw;height:8.4cqw;background-size:contain;background-repeat:no-repeat}}
.d .obj{{opacity:.45}}
.d .lock{{background-color:#f3ead8;border-radius:50%;background-size:66%!important;background-position:center;animation:nudge 3s ease-in-out infinite}}
@keyframes bob{{50%{{transform:translateY(-1.2cqw)}}}}
@keyframes nudge{{0%,70%,100%{{transform:rotate(0)}}78%{{transform:rotate(-8deg)}}86%{{transform:rotate(6deg)}}93%{{transform:rotate(-3deg)}}}}
@media (prefers-reduced-motion:reduce){{.fall,.fall i,.disc,.disc b::after,.lock{{animation:none!important}}.fall{{top:var(--rest)}}}}
</style></head><body>
<header><h1>{T}: placeholder designs</h1><p>In the sign-in screen's style: its falling artifact icons, background #f3f5f9, white card, and the icons' midnight, cream and orange. Still with "reduce motion" on.</p></header>
<div class="grid">
<figure><div class="ph a" role="img" aria-label="{T}">{falling(11,60,(32,40,48,56))}<div class="center"><div class="card"><span class="lockicon"></span><h2>{T}</h2><span class="rule"></span></div></div></div><figcaption><b>A. Sign-in card.</b> The sign-in screen itself: icons falling behind a white card.</figcaption></figure>
<figure><div class="ph b" role="img" aria-label="{T}">{falling(5,18,(32,40,48))}<div class="center"><div class="disc"><i></i><b></b></div><h2>{T}</h2><span class="rule"></span></div></div><figcaption><b>B. Locked object.</b> The item's own type icon (here a photograph) with a padlock that gives a little shake.</figcaption></figure>
<figure><div class="ph c" role="img" aria-label="{T}">{falling(3,26,(40,48,56),tile=True)}<div class="center"><div class="badge"></div><h2>{T}</h2><span class="rule"></span></div></div><figcaption><b>C. Midnight.</b> The icons on cream tiles, as on the dark sidebar, falling past a cream heading.</figcaption></figure>
<figure><div class="ph d" role="img" aria-label="{T}"><div class="center"><div class="shelf">{shelf}</div><h2>{T}</h2><span class="rule"></span></div></div><figcaption><b>D. Archive shelf.</b> A shelf of objects, the one you asked for locked away.</figcaption></figure>
</div></body></html>"""
open(OUT, "w").write(page)
print(OUT, len(page))
