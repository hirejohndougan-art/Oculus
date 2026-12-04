# "Available to view in person" placeholder (T-132)

One placeholder, one line of words: **Available to view in person** (John, 2026-12-04 02:39 CT). No other reasons, no sentence under it, no organization's name, so any site can use it.

It follows the sign-in screen's artwork (T-124): the falling artifact icons on #f3f5f9, a white card with 16px corners and a soft shadow, Roboto 700, and the icons' own colours: midnight #1d3461, mid blue #3b5a8f, cream #f3ead8, orange #f28c28. It animates the way the sign-in icons do and stands still with "reduce motion" on.

Four designs to choose from (`in-person-designs.html` is the animated preview; the PNGs are stills):

- **A. Sign-in card:** the sign-in screen itself, icons falling behind a white card with the padlock.
- **B. Locked object:** the item's own type icon, large, with a padlock badge.
- **C. Midnight:** the icons on cream tiles, as on the dark sidebar.
- **D. Archive shelf:** a shelf of objects, one locked.

`make.py` draws the stills (needs `rsvg-convert`, Roboto, and `icons.json` from `artifactIconSvg` in @oculus/core). `make_html.py` writes the animated preview. Until T-132 is built, the chosen still is used as a stand-in image on live items (see ../../PLACEHOLDER-FIXES.md).
