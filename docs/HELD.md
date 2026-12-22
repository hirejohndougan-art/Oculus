# Built and held, not merged (John, 2026-12-21 15:58 CT: "hold the merge and report when they are done in batches of 10")

One line per task, in the order built. See BUILD-LEAN.md.

## Held tasks (counted in batches of 10)

- T-175b · The public dictionary · autopilot/T-175b · d014cf55 · built on main 47991e1 · tests passed 227 (dictionary page, books, public output, catalogs, public pages, i18n)
- S-268 part b · The always-running app in one file · autopilot/S-268 · ce8a238 · built on main 80e4c67 · tests passed 33 (bundles, always-running app, the front's bundle choice) · no decision or migration number
- T-171c2 · NAGPRA reminders, drafted notices and the screens · autopilot/T-171c2 · 3ba3771 · built on main e84684e · tests passed 48 (NAGPRA core, service, API, admin screens, settings); build and budgets passed (admin 547 of 570 KB) · no decision or migration number
- T-166 · Label leftovers: labels for a saved set, exhibit labels by the template's mapping, label scans in the statistics · autopilot/T-166 · c5d4cd5b5 · built on main 0c8f27d · tests passed 176 + 26 + 69 (catalog fingerprints regenerated for 0624) (storage, statistics, usage counter, public pages, migrations, sets) · migration 0624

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
