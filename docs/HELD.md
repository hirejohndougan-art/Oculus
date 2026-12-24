# Built and held, not merged (John, 2026-12-21 15:58 CT: "hold the merge and report when they are done in batches of 10")

One line per task, in the order built. See BUILD-LEAN.md.

**Migration numbers at the merge:** main holds 0831 already, and `migrate` refuses a new file that sorts before one already applied (`out_of_order`). If any database that is kept (the live site's above all) was updated since, a held task with a lower number must be renumbered above main's highest as it is merged. Never renumber one that is on main.

## Held tasks (counted in batches of 10)

S-139 and S-140 stay held: each waits for its own date or condition below.

**Being merged now (chat with John, 2026-12-24 12:45 CT; John: "Begin the merge"):** S-907a, S-907b and S-907c, full gate running on the merged tree. Other chats: don't merge these.

- S-139 · the end of old-style (scrypt) passwords: an email first, then whoever still has one chooses a new password · autopilot/S-139-email (step 1, 2126a0434), then autopilot/S-139 (step 2, 5cb0c26f1, which holds step 1) · built on main 789b0fe0b · migrations 0890 (step 1) and 0891 (step 2), D-870 · full gate passed on each step: 13,374 tests on step 1, 13,386 on step 2, 0 failed (lint run a package at a time) · **not for a general merge: waits for six months after the Society's Omeka cutover (the date in CUTOVER.md).** Then two updates: merge step 1 alone and update the live site, so the email goes out; at least 30 days later merge step 2. A system manager signs in once before step 2, or it refuses to install. Renumber both migrations above main's highest then, and run db:fingerprints
- S-140 · password hashing by Node itself, with no added package · autopilot/S-140 · 2caa46525 · built on main 789b0fe0b, apart from S-139 (passwords.test.ts will need both sides kept) · no migration, D-871 · full gate passed under Node 24.24: 13,372 tests, 0 failed (lint run a package at a time) · **not for a general merge: waits for SiteGround to offer Node.js 24.7 or newer.** Check `node -v` on the server first: on an older one nobody could sign in with a password. S-867 first makes the update script refuse that by itself
- S-907a · Edit item in the edit bar on a record's public page · autopilot/S-907 · 9b320358b · built on main eda00cc5; merges with main 6d5adc5d without a clash (checked, not tested together) · no migration, D-900 · full gate passed on the branch, each step run on its own because lint needs more memory than this machine has: 13,562 tests, 26 browser tests, 0 failed
- S-907b · the edit bar for people who edit records, with only the links they may use, from every way to the public site · autopilot/S-907 (same branch and commit) · needs S-907a · also fixes the bar's button on sites at a path (/archives/), whose pass link the admin refused
- S-907c · View on public site at the top of every record · autopilot/S-907 (same branch and commit) · needs S-907b
- S-942 · a restore brings back a deleted record's NAGPRA mark · autopilot/S-942 · f0f8eab44 · built on main 143a02b70 · no migration, no decision · tests passed 42 (deletion-files, deleted-records, deleted-records-api; the new test fails without the fix) · the rest of S-942's line is follow-up S-953

**Batches tested (check run 2026-12-23 6 CT, one full gate on all 20 together from main 46164889b; T-167c and the T-200 parts are the Blueprint chat's, not in these):**

- Batch 2: S-618, T-176c, S-440c, S-626, S-635, S-634, S-629, S-127d, S-426, S-121. Ready; S-634's clash fixed 2026-12-23.
- Batch 3: S-630, T-202a, T-202b, T-202c, T-202d, S-523, S-631, S-614, S-484, S-554. Ready.
- Merging them by hand: almost every branch clashes with today's main in DECISIONS.md, the catalogs, service.ts, staff-api.ts and the fingerprints (keep both sides; run npm run db:fingerprints after). Watch: pages.ts (T-176c's `posting` before main's `forms`), service.ts (T-176c's reply operations inside the report-share block; S-121's job start with T-202d's notice), migrate-upgrade.test.ts COVERED kept in file order (0692, 0701, 0711, 0712, 0811), and SidebarNav.test.tsx's "Loans and visitors" now 6 pages.

**A merged task counts as held for any chat waiting for it.** These have a line here for that reason only, and aren't counted in a batch:

- T-116 (the rest) · autopilot/T-116-rest · finished and merged to main on 2026-12-22, so T-186 can build now, from main
- T-172c · autopilot/T-172c · finished and merged to main on 2026-12-22, so T-172e can build now, from main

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
- 2026-12-23 (John: "Yes merge what you can and continue"): S-519, S-520, S-521, T-076b3, S-129, S-122, S-525, S-442, S-443, S-444, S-445, S-496, S-495, S-497, S-599, S-540, S-550, T-127, gated together on main; baseline 12,899 to 13,033. Migrations 0741, 0742, 0750 to 0752 and 0760 to 0762 were renumbered 0832 to 0839 (their order kept), and S-122's stays 0850, so **main's highest migration is now 0850**: a held or new task with a lower number is renumbered above it as it merges. S-634 left out (needs John).
- 2026-12-23 (John: "Merge if safe"): S-551, S-552, S-553, S-590, S-591, S-592, S-593, S-538, S-537, S-594, T-200d3, T-200e, gated together on main; baseline 13,033 to 13,205. Migrations 0770, 0780 to 0784, 0790 and 0791 were renumbered 0851 to 0858 (their order kept), so **main's highest migration is now 0858**: a held or new task with a lower number is renumbered above it as it merges. Work built on their branches needs only main merged in; git follows the renames.
- 2026-12-23 (John: "Check for what is finished and merge if you can"): S-421b, S-465, S-466, S-467, S-468, S-469, S-595, S-596, S-597, S-667, S-677, S-717, S-727, S-747, S-757, S-817, S-837, gated together on main; baseline 13,205 to 13,305. Migrations 0792 and 0793 were renumbered 0859 and 0860, so **main's highest migration is now 0860**: a held or new task with a lower number is renumbered above it as it merges. The Spanish check now asks for Spanish for every admin word, so a task that adds English words adds a Spanish draft too (es-admin.ts, or es-late.ts for the builder's).
- 2026-12-23 (John: "Check for what is finished and merge if you can"): S-634, gated on main with the 17 above; baseline to 13,367. Its migration is 0880, so **main's highest migration is now 0880**.
- 2026-12-23 (John: "if you can merge and do it"): S-847, gated on main; baseline 13,367 to 13,370.
- 2026-12-24 (John: "Merge"): S-952, Claude reads the server's logs; its code is the tree gated on the branch, since main had only docs since; baseline 13,370 to 13,382. Its migration is 0881, so **main's highest migration is now 0881**.
- 2026-12-24 (John: "get the rest ready to merge and merge them"): S-928, S-930, S-929a, S-929b, S-612, T-100, S-931a, S-931b, S-931c, S-931d, gated together on the merged tree (autopilot/merge-dec24); baseline 13,382 to 13,534. S-929's migration is 0950, so **main's highest migration is now 0950**: a held or new task with a lower number is renumbered above it as it merges. S-907 builds on this main: Frame.tsx and RecordEditor.tsx both changed.
- 2026-12-24 (same words from John): T-167c, on Blueprint's main after Blueprint's own full gate (991 tests). Not in a Blueprint release yet.
- 2026-12-24 (John: "Check for things you can safely merge and merge"): S-034f, S-176 and T-051 (one branch with S-176), gated together on the merged tree; baseline 13,534 to 13,565. No migration, so main's highest stays 0950. S-139 and S-140 left out (each waits for its own condition), and S-907 (still being built).
