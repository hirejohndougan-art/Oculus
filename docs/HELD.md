# Built and held, not merged (John, 2026-12-21 15:58 CT: "hold the merge and report when they are done in batches of 10")

One line per task, in the order built. See BUILD-LEAN.md.

## Held tasks (counted in batches of 10)

- T-171d2 · NAGPRA consultation letters and files (staff only, through every file job) · autopilot/T-171d2 · f43f6ffd8 · built on main a830818 · tests passed: its service, HTTP, admin, stored-content-kinds, migration, fingerprint and file tests; types, lint, formatting, i18n, build, size limits · migration 0627, uses D-635
- S-493 part a · a record's own position on a map (exact, blurred or hidden; public points) · autopilot/S-493 · 355df3d8a · built on main 2cc76d3d4 · tests passed: its service, HTTP, admin panel, record editor, migration and fingerprint tests; types, lint, formatting, i18n, build, size limits · migration 0628, D-637

## Merged

- 2026-12-21 (John: "merge those 3"): S-636, S-611, S-610, gated together on main.
- 2026-12-22 (John: "merge what is done"): T-175b, S-268 part b, T-171c2, gated together on main.
- 2026-12-22 (John: "Merge"): T-166, rebased on main and fast-forwarded; its code is the same tree gated on main with T-175b, S-268 and T-171c2; baseline 11,782 to 11,791.
- 2026-12-22 (John: "go ahead and merge"): S-476, T-171d1, T-116's .xlsx and same-file guard parts (up to f1e9e590c), gated together on main. Build T-116's other parts from main.
- 2026-12-22 (John: "When you finish, merge everything"): T-199a to T-199h, the page builder (Phase 9), rebased on main and gated together there; baseline 11,816 to 11,932.
