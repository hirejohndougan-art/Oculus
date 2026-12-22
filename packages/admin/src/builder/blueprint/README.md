# Blueprint's editor

Copied from Blueprint (`hirejohndougan-art/blueprint`, commit `45598c0`, MIT: see `LICENSE` here), `src/editor/`, `src/canvas.js`, `src/a11y-audit.js`, `src/css/editor.css` and `src/css/canvas.css`. The design is `design/blueprint-port.md` (D-634).

**Keep these files as close to Blueprint's as possible**, in its own code style (Prettier and the type checker leave them alone), so a fix there can be carried here by a diff. To see what differs: `diff -r <blueprint>/src/editor packages/admin/src/builder/blueprint`.

Ours: `wp.ts` (what stands in for WordPress), `open.ts`, `oculus.css`, `App.d.ts`, the tests and this file.

Changed in the copied files:

- `import { wp } from './wp'` where the `wp` global was used.
- Left out, with their buttons: AI (`ai.jsx`), paste from a website (`html-import.jsx`), the performance report (`perf.jsx`), design variables, classes, backups and design sets (`design-system.jsx`), edit locks and share links (`post-tools.jsx`: a draft's version tag stops two people overwriting each other), the WordPress screens, dark mode and extra breakpoints.
- `App.jsx`: the Site tab holds Header, Footer and the pages. `ribbon.jsx`: "Oculus" for "Blueprint". `controls.jsx`: `openMedia` asks Oculus's picker. `palette.jsx`: a found page opens at its own builder address.
- `editor.css`: the button reset has no weight, so a button's own class sets its colour (a Blueprint bug, reported to its chat).
- `canvas/` runs inside the page's frame, not here; T-199c serves it.

The drawing engine is `packages/core/src/blueprint/` (T-199e). To take in a newer Blueprint: run `tools/blueprint-export/settings.mjs`, build core, run `golden.mjs`, then the tests. `golden.test.ts` compares every setting with what Blueprint's own PHP draws.
