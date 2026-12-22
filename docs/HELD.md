# Built and held, not merged (John, 2026-12-21 15:58 CT: "hold the merge and report when they are done in batches of 10")

One line per task, in the order built. See BUILD-LEAN.md.

## Held tasks (counted in batches of 10)

- S-493b part 1 · a linked place as a record's fallback on public maps · autopilot/S-493b1 · ac7d6499b · built on main 81cb3eb · tests passed 63 (record positions, migrate, fingerprints); D-638, migration 0629
- S-493b part 3 · records' positions filled from a spreadsheet's latitude and longitude columns · autopilot/S-493b3 · 12bcd16f8 · built on main 81cb3eb · tests passed 46 (spreadsheet import core, API, screen); no migration
- S-494 · the records map: a page block clustering every public record with a position, with type and decade filters · autopilot/S-494 · 6bf278590 · built on autopilot/S-493b1 (linked-place points, D-638) · tests passed 250 (records map, site pages, map points, Pages tab, site pages on the public host, positions, themes); D-639, no migration
- S-493b part 2 · picking a record's position on a map, on staff screens · autopilot/S-493b2 · 44b8e6fc0 · built on autopilot/S-493b1 · tests passed 1,020 (picker, positions, map, admin server and its policy, record screens, settings, scripts) and 1 in a real browser; D-640, no migration

## Merged

- 2026-12-21 (John: "merge those 3"): S-636, S-611, S-610, gated together on main.
- 2026-12-22 (John: "merge what is done"): T-175b, S-268 part b, T-171c2, gated together on main.
- 2026-12-22 (John: "Merge"): T-166, rebased on main and fast-forwarded; its code is the same tree gated on main with T-175b, S-268 and T-171c2; baseline 11,782 to 11,791.
- 2026-12-22 (John: "go ahead and merge"): S-476, T-171d1, T-116's .xlsx and same-file guard parts (up to f1e9e590c), gated together on main. Build T-116's other parts from main.
- 2026-12-22 (John: "When you finish, merge everything"): T-199a to T-199h, the page builder (Phase 9), rebased on main and gated together there; baseline 11,816 to 11,932.
- 2026-12-22 (John: "Merge"): T-171d2, S-493 part a, T-116's term, place and record-link columns, gated together on main; baseline 11,932 to 11,952. Build the rest from main.
