# The directory of themes and packs

Checked themes and data-only packs that any Oculus can install from its admin
(Site Design › Themes › Packs, "Open the directory"; T-123c, D-283, D-519).

- `packs/<key>.json`: a pack file (D-283, D-518): ready-made sections and
  widgets made only of the page builder's own widgets and the theme's tokens.
- `themes/<key>.json`: a theme file (D-132).
- `index.json`: every file, with its kind, key, name, version, size and
  SHA-256. `index.sig`: the index signed with the publisher's update keys,
  made at release (S-521), never by hand.

To add one, open a pull request with the file and its line in `index.json`.
The gate checks every file as a server does before installing it
(`packages/api/src/directory-folder.test.ts`). The guide for making themes
and packs is docs/guide (T-123d).
