# Built and held, not merged (John, 2026-12-21 15:58 CT: "hold the merge and report when they are done in batches of 10")

One line per task, in the order built. See BUILD-LEAN.md.

**Migration numbers at the merge:** main holds 0831 already, and `migrate` refuses a new file that sorts before one already applied (`out_of_order`). If any database that is kept (the live site's above all) was updated since, a held task with a lower number must be renumbered above main's highest as it is merged. Never renumber one that is on main.

## Held tasks (counted in batches of 10)

**Being merged now (chat with John, 2026-12-23 09:50 CT: "merge what you can and continue"):** S-519, S-520, S-521, T-076b3, S-129, S-122, S-525, S-442, S-443, S-444, S-445, S-496, S-495, S-497, S-599, S-540, S-550, T-127. Another chat needn't test or merge these.

- T-167c · an "Oculus Collection" widget in Blueprint: search, newest records, one collection or one item · **in the Blueprint repository**, branch feature/oculus-collection-widget · 5cadc76 · built on Blueprint main 221cc3e, so it isn't part of an Oculus batch test (no migration or decision) · tests passed 974, Blueprint's own; needs its review before the merge
- S-634 · the smaller Spectrum gaps · autopilot/S-634 · af4cbfac4 · built on autopilot/S-474 (migration 0703, D-694) · tests passed 6508 · **clashes with main (needs John):** its 0703 rule (a treatment's proposer never approves it) refuses the finished treatment a care task writes (S-555, on main), so care-api.test.ts fails
- S-519 · removing an installed pack, pages keeping what they copied from it · autopilot/S-519 · d95a139e7 · built on main deedbb80c (migration 0741, no decision; run npm run db:fingerprints after merging) · tests passed 332
- T-076b3 · extending a loan out, and renewing it as a new loan, with the new due date in the move log · autopilot/T-076b3 · 46b3167e0 · built on autopilot/T-076b2b (no migration, D-830) · tests passed 709
- S-520 · each site chooses which packs its page builder offers, and a ready-made section goes in from the Library · autopilot/S-520 · 3a87c24f7 · built on autopilot/S-519 (migration 0742, D-731; run npm run db:fingerprints after merging) · tests passed 648
- S-122 · finding aids of up to 60,000 units, each unit made about ten times faster in a large file · autopilot/S-122 · 9d9d70e80 · built on autopilot/S-121 (migration 0850, D-841; run npm run db:fingerprints after merging) · tests passed 2134
- S-521 · signing the directory of themes and packs, so servers can open it · autopilot/S-521 · c5037e902 · built on main 57a3a96e9 (no migration or decision; after merging, John runs the signing command once with his own key: docs/RELEASING.md, step 6) · tests passed 146
- S-525 · Omeka S import from an uploaded offline export · autopilot/S-525 · e8c7b3091 · built on main 639e3cfce (no migration, D-842) · tests passed 76
- S-442 · confirming it's you with the organization's own account, always with Oculus's own code · autopilot/S-442 · 29fb63371 · built on main 1169a6142 (migration 0750, D-740; run npm run db:fingerprints after merging) · tests passed 799

**Batches tested (check run 2026-12-23 6 CT, one full gate on all 20 together from main 46164889b; T-167c and the T-200 parts are the Blueprint chat's, not in these):**

- Batch 2: S-618, T-176c, S-440c, S-626, S-635, S-634, S-629, S-127d, S-426, S-121. Ready except S-634 (clash above).
- Batch 3: S-630, T-202a, T-202b, T-202c, T-202d, S-523, S-631, S-614, S-484, S-554. Ready.
- Merging them by hand: almost every branch clashes with today's main in DECISIONS.md, the catalogs, service.ts, staff-api.ts and the fingerprints (keep both sides; run npm run db:fingerprints after). Watch: pages.ts (T-176c's `posting` before main's `forms`), service.ts (T-176c's reply operations inside the report-share block; S-121's job start with T-202d's notice), migrate-upgrade.test.ts COVERED kept in file order (0692, 0701, 0711, 0712, 0811), and SidebarNav.test.tsx's "Loans and visitors" now 6 pages.
- S-443 · a sign-in provider's addresses and keys kept an hour, public addresses only, a limit on starts · autopilot/S-443 · 91920af4c · built on autopilot/S-442 (migration 0751, D-741; run npm run db:fingerprints after merging) · tests passed 219
- S-495 · screens for sync keys and sync links, under People and access · autopilot/S-495 · 53f9085c5 · built on main 27f63198c (no migration or decision) · tests passed 102 · **use this commit:** main 86f57ab5d merged in, 2026-12-23 10 CT
- S-444 · a person's account at a sign-in provider shown on their page, and untied there · autopilot/S-444 · 42cfb30d8 · built on autopilot/S-443 (migration 0752, D-742; run npm run db:fingerprints after merging) · tests passed 297
- S-445 · changing the secret key also re-seals the sign-in providers' secrets, staff's and visitors' · autopilot/S-445 · 751451f9d · built on autopilot/S-444 (no migration, D-743) · tests passed 58
- S-497 · a sync copy the other install reviews waits in its review queue instead of failing · autopilot/S-497 · e16a560c3 · built on autopilot/S-495 (migration 0760, D-750; run npm run db:fingerprints after merging) · tests passed 228 · **use this commit:** main 86f57ab5d merged in, 2026-12-23 10 CT (its upgrade test for 0760 was missing before)
- S-129 · every loan screen checked for accessibility in a real browser, with what it found put right · autopilot/S-129 · dd9a8711d · built on autopilot/T-076b3, so this branch holds all three (no migration or decision) · tests passed 12,484 (the whole suite, once, on the three together) and 21 in the browser
- T-127 · the stopped update job: a warning above every screen for system managers, and its daily email, which never went on shared hosting · autopilot/T-127 · c24767e92 · built on main 6af912f85 (no migration or decision) · tests passed 170 · **use this commit:** main 86f57ab5d merged in, 2026-12-23 10 CT (its warning above every screen is gone: the bell has one; the email fix stays)
- S-496 · changing the secret key also re-seals the sync links' keys and Archivematica's · autopilot/S-496 · 95f9279fc · built on autopilot/S-445, so this branch holds all five of S-442 to S-445 and S-496 (no migration, D-743) · tests passed 631 (553 of them once on the five together)
- S-599 · the change log says who saved, used or forgot the database owner's saved sign-in · autopilot/S-599 · bdd216f95 · built on main cf46e8943 (migration 0761, D-751; run npm run db:fingerprints after merging) · tests passed 526 · **use this commit:** main 86f57ab5d merged in, 2026-12-23 10 CT
- S-550 · the start-up limit is now how long the one-file server takes to load, against a yardstick on the same machine, plus its size · autopilot/S-550 · 98f97145d · built on main 3fa7833e1 (no migration, D-760) · tests passed 18 · **use this commit:** fd32aeb06, main 69078733c merged in, 2026-12-23 11 CT
- S-540 · each organization's own transfer folder for Archivematica, and a question before a bag is sent again (not checked against a real Archivematica: needs John) · autopilot/S-540 · 4b44343af · built on main 3fa7833e1 (migration 0762, D-752; run npm run db:fingerprints after merging) · tests passed 257 · **use this commit:** main 86f57ab5d merged in, 2026-12-23 10 CT
- S-551 · public pages trust a published page by a mark of its exact contents, and are checked in full only without one · autopilot/S-551 · b929ca0be · built on autopilot/S-550 (migration 0770, D-761; after merging run npm run db:fingerprints, and npm run site-checks:version if a test asks) · tests passed 1360 · **for whoever merges it:** names only the full checks need left `@oculus/core` for `@oculus/core/site-checks`, and the start-up budget is 332 modules, not 340 · **use this commit:** 978490d3e, main 69078733c merged in, 2026-12-23 11 CT; tests passed 1784
- S-590 · each file format's risk class with its reason, the archive's own marks over Oculus's list, and every file at risk with its record (on screen or as a CSV) · autopilot/S-590 · 5d993dd4d · built on main bf311094d (migration 0780, D-770; run npm run db:fingerprints after merging) · tests passed 158

**A merged task counts as held for any chat waiting for it.** These have a line here for that reason only, and aren't counted in a batch:

- T-116 (the rest) · autopilot/T-116-rest · finished and merged to main on 2026-12-22, so T-186 can build now, from main
- T-172c · autopilot/T-172c · finished and merged to main on 2026-12-22, so T-172e can build now, from main
- T-200d3 · a record's recordings (captions, transcript) and its files to download, on a site's own page; and a scan's recording plays on its item's page again · autopilot/T-200 · 53c939222 · built on main 430fb2d62 (no migration or decision) · tests passed 5435

## Merged

- 2026-12-21 (John: "merge those 3"): S-636, S-611, S-610, gated together on main.
- 2026-12-22 (John: "merge what is done"): T-175b, S-268 part b, T-171c2, gated together on main.
- 2026-12-22 (John: "Merge"): T-166, rebased on main and fast-forwarded; its code is the same tree gated on main with T-175b, S-268 and T-171c2; baseline 11,782 to 11,791.
- 2026-12-22 (John: "go ahead and merge"): S-476, T-171d1, T-116's .xlsx and same-file guard parts (up to f1e9e590c), gated together on main. Build T-116's other parts from main.
- 2026-12-22 (John: "When you finish, merge everything"): T-199a to T-199h, the page builder (Phase 9), rebased on main and gated together there; baseline 11,816 to 11,932.
- 2026-12-22 (John: "Merge"): T-171d2, S-493 part a, T-116's term, place and record-link columns, gated together on main; baseline 11,932 to 11,952. Build the rest from main.
- 2026-12-22 (John: "merge"): S-493b parts 1 and 3, S-494, gated together on main.
- 2026-12-22 (John: "look at all the chats for what is complete and merge them in order"): S-493b part 2, S-489, S-475, S-616, the rest of T-116, T-171e, T-174, T-172c, gated together on main; baseline 11,977 to 12,164. Their branches are ancestors of main, so work built on them needs only main merged in.
- 2026-12-23 (John: "If anything is waiting to merge, do so now"): T-172e, T-186, gated together on main; baseline 12,164 to 12,195. T-186's browser test got its own file names in the merge.
- 2026-12-23 (John: "Begin merge"): S-555, S-632 (with T-076b4), S-627, S-628, S-624 (inventory checks on a phone), chat L1's five, gated together on main; baseline 12,195 to 12,289.
- 2026-12-23 (John: "If anything can merge, merge it"): S-658, S-655, S-633, S-557, S-472, S-474, S-617, T-176b2, S-473, S-625, gated together on main; baseline 12,289 to 12,448. Work built on their branches needs only main merged in. **Main's highest migration is now 0811, and the runner refuses a new file that sorts before one already applied:** before merging a held task whose migration is lower (0692, 0693, 0703, 0710, 0711, 0720 …), renumber it above main's highest if the live server has been updated since this merge.
- 2026-12-23 (John: "Merge what you safely can of the chats in this project folder and continue"): T-200a, T-200b1, T-200b2, T-200c1, T-200c2, T-200c3, T-200c4, T-200b3, T-200d1, S-618, T-176c, S-440c, S-626, S-635, S-629, S-127d, S-426, S-121, S-630, T-202a, T-202b, T-202c, T-202d, S-523, S-631, S-614, S-484, S-554, S-619, S-602, S-539, S-501, T-201, T-076b2b, T-200d2, gated together on main; baseline 12,448 to 12,899. S-634 left out (needs John). Built migrations 0692 to 0740 were renumbered 0812, 0813 and 0815 to 0824 (their order kept), so **main's highest migration is now 0831**: a held or new task with a lower number is renumbered above it as it merges. A branch built on one of these needs only main merged in; git follows the renames. What finished during the tests (from S-519 on) waits for the next merge.
