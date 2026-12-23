# Built and held, not merged (John, 2026-12-21 15:58 CT: "hold the merge and report when they are done in batches of 10")

One line per task, in the order built. See BUILD-LEAN.md.

## Held tasks (counted in batches of 10)

- S-493b part 2 · picking a record's position on a map, on staff screens · autopilot/S-493b2 · 44b8e6fc0 · built on autopilot/S-493b1 · tests passed 1,020 (picker, positions, map, admin server and its policy, record screens, settings, scripts) and 1 in a real browser; D-640, no migration
- S-489 · reports for the whole organization, and ready-made reports with each collection profile · autopilot/S-489 · df9665634 · built on main 9efec8388 · tests passed 229 (reports, saved reports, profiles, site setup, record types, migrations, fingerprints); D-643, migration 0635 (run db:fingerprints again when merged beside another migration)
- S-475 · wizard leftovers: guided move and guided deaccession wizards, condition checks on object entry and exit, photos, receipt and deed hand-off in Log a donation, copyright question and phone and paper preview in the deed form wizard · autopilot/S-475 · 182291f78 · built on main 9721c855a · tests passed 1,529 (all admin tests, catalogs, deed template service and API); no decision, no migration; new route GET /api/deed-templates/starters/:key
- S-616 · use of collections: the uses table, service and API, the staff screen with its calendar, a Book a visit button on research requests, and yearly counts for grant reports · autopilot/S-616 · cb442b9bc · built on main 326d9be92 · tests passed 125 (collection-use core, uses API and service, admin screen and Book a visit, sidebar, lazy routes, migrations, fingerprints, authority merges) plus all 1,494 admin tests; D-649, migration 0645 (run db:fingerprints again when merged beside another migration)
- T-116 (the rest) · spreadsheet import: updating records already here with every change shown first and an undo, saved columns, files matched by name, boxes and folders, new records' own ID numbers · autopilot/T-116-rest · e723774fe · built on main 91399b8bf · tests passed 321 (import core, API, screen, batch upload, storage, authorities, migrations, fingerprints) and 1 in a real browser; D-646, migration 0640 (run db:fingerprints again when merged beside another migration)
- T-171e · NAGPRA repatriation requests, from the written request to the transfer, with the rule's deadlines · autopilot/T-171e · 83828765b · built on main 5e620bacf · tests passed 806 (NAGPRA, exits, loans, migrations, fingerprints, roles, service, staff API, screens); D-655, migration 0655 (run db:fingerprints again when merged beside another migration)
- T-174 · community records: other people's descriptions beside a record's own, each credited, with its own review and protocol, and invitations to write one · autopilot/T-174 · 790018440 · built on main d02c6a59e · tests passed 1,623 (community records, protocols, public pages, search, record screens, mail, migrations, backups, fingerprints, scripts); D-661, migration 0665 (run db:fingerprints again when merged beside another migration; beside T-172c, see S-658 on its roadmap line)
- T-172c · visitor accounts, sign-in by emailed code, and who is in each visitor group · autopilot/T-172c · f53643d1b · built on main 5e620bacf · tests passed 12,000 (the whole suite: 11,998 in one run, the other 2 passed when run again, one after a fix to the test) with 16 new ones for the staff wall, the limits, enumeration and what groups see; D-658, migration 0660 (run db:fingerprints again when merged beside another migration); merging it with T-174 has text conflicts in public-api.ts, public-pages.ts, service.ts and the fingerprints; S-655, S-656 left

## Merged

- 2026-12-21 (John: "merge those 3"): S-636, S-611, S-610, gated together on main.
- 2026-12-22 (John: "merge what is done"): T-175b, S-268 part b, T-171c2, gated together on main.
- 2026-12-22 (John: "Merge"): T-166, rebased on main and fast-forwarded; its code is the same tree gated on main with T-175b, S-268 and T-171c2; baseline 11,782 to 11,791.
- 2026-12-22 (John: "go ahead and merge"): S-476, T-171d1, T-116's .xlsx and same-file guard parts (up to f1e9e590c), gated together on main. Build T-116's other parts from main.
- 2026-12-22 (John: "When you finish, merge everything"): T-199a to T-199h, the page builder (Phase 9), rebased on main and gated together there; baseline 11,816 to 11,932.
- 2026-12-22 (John: "Merge"): T-171d2, S-493 part a, T-116's term, place and record-link columns, gated together on main; baseline 11,932 to 11,952. Build the rest from main.
- 2026-12-22 (John: "merge"): S-493b parts 1 and 3, S-494, gated together on main.
