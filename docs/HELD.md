# Built and held, not merged (John, 2026-12-21 15:58 CT: "hold the merge and report when they are done in batches of 10")

One line per task, in the order built. See BUILD-LEAN.md.

## Held tasks (counted in batches of 10)

- T-171d1 · NAGPRA consulting parties and the record of consultation · autopilot/T-171d · 8f1946951 · built on main 29dd5ce73 (rebased after T-171c2 and T-166 merged) · tests passed 181 (core consultation, NAGPRA service, API, admin screen, migrations, catalog fingerprints regenerated); build and budgets passed (admin 548 of 570 KB) · migration 0625, D-635
- S-476 · Sorting records through a saved set or a collection; a new person from a typed name · autopilot/S-476 · e7f1e2ed6 · built on main da096faba · tests passed 16 (reconcile wizard, link typed names, catalogs); build and budgets passed (admin 548 of 570 KB) · no decision or migration number
- T-116 parts .xlsx and same-file guard · Spreadsheet import reads Excel workbooks and refuses the same file twice unless meant · autopilot/T-116 · f1e9e590c · built on autopilot/T-171d (migration order: 0625 then 0626) · tests passed 110 (workbook reader, import routes, import screen, migrations, catalog fingerprints regenerated, catalogs); build and budgets passed (admin 548 of 570 KB; start-up 339 of 340) · D-636, migration 0626

## Phase 9: Blueprint's editor (John's page builder chat)

Not counted in the batches of 10. Merge back to back, in this order, when all are done and John says so.

- T-199a · Design, approved by John · autopilot/T-199a · 05de512 · built on main 50081f5 · docs only, no tests · uses D-634
- T-199b · Blueprint's editor and canvas copied in · autopilot/T-199b · 57e9dc8 · built on autopilot/T-199a · tests passed 11,824 (84 new; every gate step passed, lint run one package at a time for memory) · no decision or migration number
- T-199e part 1 · the page builder's drawing engine (page format, checks, styles, markup) · autopilot/T-199e1 · a8ff551 · built on autopilot/T-199b · its 36 tests, core types, lint and formatting passed; 1,935 settings match what Blueprint itself draws; the full run comes with the last part · no decision or migration number
- T-199d · pages, headers, footers, revisions and saved templates can hold Blueprint's format, and a whole site moves to it at once (nothing runs it yet: T-199g) · autopilot/T-199d · 38ffb82 · built on autopilot/T-199e1 · 5,128 core, page and admin tests, build, size limits, types, lint and formatting passed; the full run comes with the last part · no decision or migration number
- T-199c · Blueprint's editor opens, edits, saves and publishes Oculus's pages, headers and footers (at an address of its own until the switch-over) · autopilot/T-199c · 47bd9a6 · built on autopilot/T-199d · 6,062 core, page and admin tests, a real-browser walkthrough with no security refusals, build, size limits, types, lint and formatting passed; the full run comes with the last part · no decision or migration number
- T-199e part 2 · the public site draws the new pages, headers and footers, and the editor's canvas shows Oculus's own widgets and the site's real look · autopilot/T-199e2 · 40788da · built on autopilot/T-199c · its server and browser tests, types, lint, size limits and formatting passed; the full run comes with the last part · no decision or migration number
- T-199f · the ADA lock (theme colours, size steps, faint words stop a publish) and Advanced design · autopilot/T-199f · af4cde2 · built on autopilot/T-199e2 · its tests, the browser walkthrough by keyboard with the accessibility rules, types, lint and size limits passed; the full run comes with the last part · no decision or migration number

## Merged

- 2026-12-21 (John: "merge those 3"): S-636, S-611, S-610, gated together on main.
- 2026-12-22 (John: "merge what is done"): T-175b, S-268 part b, T-171c2, gated together on main.
- 2026-12-22 (John: "Merge"): T-166, rebased on main and fast-forwarded; its code is the same tree gated on main with T-175b, S-268 and T-171c2; baseline 11,782 to 11,791.
