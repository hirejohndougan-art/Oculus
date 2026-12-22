# Built and held, not merged (John, 2026-12-21 15:58 CT: "hold the merge and report when they are done in batches of 10")

One line per task, in the order built. See BUILD-LEAN.md.

## Held tasks (counted in batches of 10)

- S-636 · Design right under the site selector in the sidebar · autopilot/S-636 · 10646c9 · built on main 47991e1 · tests passed 135 (frame, SiteDesign)
- S-611 · TK and BC Labels in the staff EAD export · autopilot/S-611 · 7138504 · built on main 47991e1 · tests passed 48 (cultural labels, EAD API, finding aid PDF)
- S-610 · Local Contexts' Collections Care Notices · autopilot/S-610 · 4ade7b71 · built on main 47991e1 · migration 0623 · tests passed 86 (labels in core, Hub, service, API, admin panel; fingerprints; migrations)
- T-175b · The public dictionary · autopilot/T-175b · d014cf55 · built on main 47991e1 · tests passed 227 (dictionary page, books, public output, catalogs, public pages, i18n)

## Phase 9: Blueprint's editor (John's page builder chat)

Not counted in the batches of 10. Merge back to back, in this order, when all are done and John says so.

- T-199a · Design, approved by John · autopilot/T-199a · 05de512 · built on main 50081f5 · docs only, no tests · uses D-634
- T-199b · Blueprint's editor and canvas copied in · autopilot/T-199b · 57e9dc8 · built on autopilot/T-199a · tests passed 11,824 (84 new; every gate step passed, lint run one package at a time for memory) · no decision or migration number
- T-199e part 1 · the page builder's drawing engine (page format, checks, styles, markup) · autopilot/T-199e1 · a8ff551 · built on autopilot/T-199b · its 36 tests, core types, lint and formatting passed; 1,935 settings match what Blueprint itself draws; the full run comes with the last part · no decision or migration number
