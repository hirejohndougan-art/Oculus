# "Available to view in person" placeholder (T-132)

**Chosen: design A, the sign-in card, not animated (John, 2026-12-04 02:50 CT).**

One placeholder, one line of words: **Available to view in person**. No other reasons, no sentence under it, no organization's name, so any site can use it.

It follows the sign-in screen (T-124): the artifact icons scattered on #f3f5f9 behind a white card (16px corners, soft shadow), the orange padlock icon, the words in Roboto 700 midnight #1d3461, and an orange #f28c28 rule under the whole sentence. **It does not move**: the icons sit still, unlike the sign-in screen's.

`available-in-person.svg` / `.png` is the still. `make.py` draws it (with the three options not chosen; only `design_card` is used; needs `rsvg-convert`, Roboto, and `icons.json` from `artifactIconSvg` in @oculus/core). Until T-132 is built, the PNG is the stand-in image on live items (see ../../PLACEHOLDER-FIXES.md).
