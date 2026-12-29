# Blueprint's editor

Copied from Blueprint (`hirejohndougan-art/blueprint`, commit `45598c0`, MIT: see `LICENSE` here), `src/editor/`, `src/canvas.js`, `src/a11y-audit.js`, `src/css/editor.css` and `src/css/canvas.css`. The design is `design/blueprint-port.md` (D-634).

**Keep these files as close to Blueprint's as possible**, in its own code style (Prettier and the type checker leave them alone), so a fix there can be carried here by a diff. To see what differs: `diff -r <blueprint>/src/editor packages/admin/src/builder/blueprint`.

Ours: `wp.ts` (what stands in for WordPress), `open.ts`, `sheets.js`, `oculus.css`, `keep-as.jsx` (marking what a standard page always keeps, S-1030; `panels.jsx` shows it), `route.jsx` (a tour's route line, T-214; `controls.jsx` shows it), `adapter/` (Oculus's answers to the editor: its settings, drawing, saving, pictures and library, T-199c), the `.d.ts` files, the tests and this file.

Changed in the copied files:

- `import { wp } from './wp'` where the `wp` global was used.
- Left out, with their buttons: AI (`ai.jsx`), paste from a website (`html-import.jsx`), the performance report (`perf.jsx`), design variables, classes, backups and design sets (`design-system.jsx`), edit locks and share links (`post-tools.jsx`: a draft's version tag stops two people overwriting each other), the WordPress screens, dark mode and extra breakpoints.
- `App.jsx`: the Site tab holds Header, Footer and the pages. `ribbon.jsx`: "Oculus" for "Blueprint". `controls.jsx`: `openMedia` asks Oculus's picker. `palette.jsx`: a found page opens at its own builder address.
- `editor.css`: the button reset has no weight, so a button's own class sets its colour (a Blueprint bug, reported to its chat).
- Styles written while it runs go through `sheets.js` (stylesheets the document makes), never a `<style>` tag or attribute, which the admin's security policy blocks: `canvas/canvas.js`, `editor-hidden.js`, `force-state.js`, `kit-live.js`, `note-pins.js`, `compare.jsx`, `template-preview.jsx`.
- `App.jsx`: the canvas is a `srcDoc` frame, so it has the admin's own policy; "Publish anyway" when the server only warned; View page opens the live page with the edit bar; no Duplicate, Notes, Style book, components or presets. The Page tab opens the header and footer in place.
- `save-safety.jsx`: no autosave on the server, so none is claimed; the browser's own copy says when it couldn't be kept, and unsaved work offered stays offered until it is answered.
- Mended here, and wrong in Blueprint too (F42): `version-diff.js` (the order of a setting's parts; neighbours that changed places), `shorthand.js` (a group repeats whole), `panels.jsx` (`isOf`), `ribbon.jsx` (a click on a tab the mouse opened), `navigator.jsx` (a finger scrolls) and `library.jsx` (what couldn't be loaded is said).
- `App.jsx`, `save-safety.jsx`: with `savesItself`, a page saves its draft by itself two seconds after the last change and says when (S-2950).
- `controls.jsx`: formatted text has bold, italic, links and lists only, and a link no `nofollow` or attributes: that is all a page keeps. `panels.jsx`, `palette.jsx`: only the widgets that go in what is open (`fitsHere`). `library.jsx`: the site's own saved sections and pages, and the presets of the packs the site offers in the "blocks" tab, called Packs, each with a note (S-520).
- Bugs found in the full review (F41), which Blueprint's own copy has too: several elements duplicated at once (`App.jsx` `duplicateMany`, `context-menu.jsx`); one message's timer taking away the next, and Delete reaching the page under an open window (`App.jsx`); widths shared out again when a column is moved or pasted (`tree.js` `evenColumns`); names on the fields of groups and list entries, links chosen by keyboard, a click into a text box that counted as a change (`controls.jsx`); "opens in a new tab" typed into a heading (`canvas/canvas.js`); `linked` counted as a device's own value (`device-changes.js`).
- Ours only, from the same review: six columns at most, as the server takes (`tree.js` `MAX_COLUMNS`); Back to the page, since the canvas shows only the header or footer that is open (`App.jsx`); from an exhibit's page, its own header and never the site's; a visitor's view can't be changed; `compare.jsx` reads version IDs as words; a table of contents waits until typing on the canvas ends (`live-preview.js`).
- `canvas/` runs inside the page's frame, not here: `adapter/config.ts` makes its document.

The drawing engine is `packages/core/src/blueprint/` (T-199e). To take in a newer Blueprint: run `tools/blueprint-export/settings.mjs`, build core, run `golden.mjs`, then the tests. `golden.test.ts` compares every setting with what Blueprint's own PHP draws.
