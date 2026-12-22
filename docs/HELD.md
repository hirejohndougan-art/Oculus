# Built and held, not merged (John, 2026-12-21 15:58 CT: "hold the merge and report when they are done in batches of 10")

One line per task, in the order built. See BUILD-LEAN.md.

## Held tasks (counted in batches of 10)

- T-171d2 · NAGPRA consultation letters and files (staff only, through every file job) · autopilot/T-171d2 · cd026a2c0 · built on main 01dcc6eae (rebased after the page builder merge) · tests passed 11,942 with S-493 (full gate: lint one folder at a time for memory, e2e 16/16) · migration 0627, uses D-635
- S-493 part a · a record's own position on a map (exact, blurred or hidden; public points) · autopilot/S-493 · 7b9817041 · built on autopilot/T-171d2 (for migration order) · tests passed 11,942 with T-171d2 (full gate) · migration 0628, D-637
- T-116 part · spreadsheet term, place and record-link columns matched by name on the site · autopilot/T-116-columns · 57dbed29a · built on main df78cd3e3 · tests passed 11,944 (full gate on a throwaway branch: lint one folder at a time for memory, e2e 16/16); no migration, no decision

## Merged

- 2026-12-21 (John: "merge those 3"): S-636, S-611, S-610, gated together on main.
- 2026-12-22 (John: "merge what is done"): T-175b, S-268 part b, T-171c2, gated together on main.
- 2026-12-22 (John: "Merge"): T-166, rebased on main and fast-forwarded; its code is the same tree gated on main with T-175b, S-268 and T-171c2; baseline 11,782 to 11,791.
- 2026-12-22 (John: "go ahead and merge"): S-476, T-171d1, T-116's .xlsx and same-file guard parts (up to f1e9e590c), gated together on main. Build T-116's other parts from main.
- 2026-12-22 (John: "When you finish, merge everything"): T-199a to T-199h, the page builder (Phase 9), rebased on main and gated together there; baseline 11,816 to 11,932.
