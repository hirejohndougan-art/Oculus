# Oculus icon

Pointed rays around a solid circle: light coming through the opening. Sky-blue rays `#85b7eb` on midnight blue `#042c53`, with the center in Oculus orange `#f0792d` (chosen by John, 2026-12-01: option 20, "Midnight and sky").

| File | Use |
|---|---|
| `oculus-icon.svg` | The master icon (rounded square). Scales to any size. |
| `oculus-icon-light.svg`, `oculus-icon-light-512.png` | A pale version, for places where the dark tile looks too heavy. |
| `oculus-icon-round.svg` | On a circle, for badges and stamps. |
| `oculus-mark.svg` | The mark alone, no background, for light paper: letterhead, labels, signs. |
| `oculus-mark-one-color.svg` | One color, for printing in one ink or engraving. |
| `favicon.ico`, `favicon-16/32/48.png` | Browser tabs. |
| `apple-touch-icon.png` (180) | iPhone and iPad home screens. |
| `icon-192.png`, `icon-512.png`, `icon-maskable-512.png` | Android and installed web apps (the maskable one keeps the mark inside the safe area). |
| `oculus-icon-1024.png` | Large uses: app stores, social posts, slides. |

In a web page's `<head>`:

```html
<link rel="icon" href="/favicon.ico" sizes="any">
<link rel="icon" href="/oculus-icon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
```
