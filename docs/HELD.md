# Built and held, not merged (John, 2026-12-21 15:58 CT: "hold the merge and report when they are done in batches of 10")

One line per task, in the order built. See BUILD-LEAN.md.

**Migration numbers at the merge:** main holds 0811 already, and `migrate` refuses a new file that sorts before one already applied (`out_of_order`). If any database that is kept (the live site's above all) was updated with 0811, a held task with a lower number must be renumbered above main's highest as it is merged. Never renumber one that is on main.

## Held tasks (counted in batches of 10)

- T-167c · an "Oculus Collection" widget in Blueprint: search, newest records, one collection or one item · **in the Blueprint repository**, branch feature/oculus-collection-widget · 5cadc76 · built on Blueprint main 221cc3e, so it isn't part of an Oculus batch test (no migration or decision) · tests passed 974, Blueprint's own; needs its review before the merge
- T-200a · Blueprint's widgets, group 1: icon, icon box, image box, blockquote, testimonial, team member, process steps, price list · autopilot/T-200 · 7a95c0bd6 · built on main b81abd797 (no migration or decision) · tests passed 5006
- T-200b1 · Blueprint's widgets, group 2: dual heading, rating, social icons, price table, call to action, hover card · autopilot/T-200 · 7a95c0bd6 · built on T-200a, the same branch (no migration or decision) · tests passed 5020
- T-200b2 · Blueprint's widgets, group 3: review box, comparison table, how-to, copyright line, image swap · autopilot/T-200 · 7a95c0bd6 · built on T-200b1, the same branch (no migration or decision) · tests passed 5032
- T-200c1 · Blueprint's widgets, group 4, with no script: accordion, toggle, alert, progress bar, progress ring, counter, stats grid · autopilot/T-200 · 7a95c0bd6 · built on T-200b2, the same branch (no migration or decision) · tests passed 5049
- T-200c2 · Blueprint's widgets, group 5, with no script: tabs, flip box, tooltip, business hours, data table, progress tracker, notification bar · autopilot/T-200 · 7a95c0bd6 · built on T-200c1, the same branch (no migration or decision) · tests passed 5066
- T-200c3 · Blueprint's widgets, group 6, with no script: timeline, content toggle, content reveal, image accordion, before and after, hotspot · autopilot/T-200 · 7a95c0bd6 · built on T-200c2, the same branch (no migration or decision) · tests passed 5083
- T-200c4 · Blueprint's widgets, group 7, with no script: gallery, image carousel, testimonial carousel, logos, slides, table of contents · autopilot/T-200 · 7a95c0bd6 · built on T-200c3, the same branch (no migration or decision) · tests passed 5098
- T-200b3 · Blueprint's widgets, group 8: share links, device mockup, scrolling image, menu anchor and links to it · autopilot/T-200 · 7a95c0bd6 · built on T-200c4, the same branch (no migration or decision) · tests passed 5111
- T-200d1 · eleven of Oculus's own widgets in the page builder: maps, a collection's items or outline, film strip, random items, featured record, postcard, browse the collection, arrivals board, visiting details · autopilot/T-200 · 7a95c0bd6 · built on T-200b3, the same branch (no migration or decision) · tests passed 5125
- S-618 · words found on every picture of an item, not only its first files · autopilot/S-618 · e4f6efb29 · built on main 76c562a1b (migration 0710; run npm run db:fingerprints after merging) · tests passed 198
- T-176c · a conservator's reply to a shared report · autopilot/T-176c · 7a1b4984a · built on autopilot/T-176b2 (migration 0692, D-682) · tests passed 478
- S-440c · sitemap past 50,000 addresses as an index of parts · autopilot/S-440c · e3b946c74 · built on main 9af6b0114 (no migration, D-700) · tests passed 197
- S-626 · home page, browse and the site's own pages in the usage statistics · autopilot/S-626 · 76aead707 · built on main e154a7195 (migration 0711; run npm run db:fingerprints after merging) · tests passed 294
- S-635 · functions in EAC-CPF files · autopilot/S-635 · 0abd15b2d · built on main bb6f5dc30 (migration 0693, D-683) · tests passed 306
- S-634 · the smaller Spectrum gaps · autopilot/S-634 · af4cbfac4 · built on autopilot/S-474 (migration 0703, D-694) · tests passed 6508 · **clashes with main (needs John):** its 0703 rule (a treatment's proposer never approves it) refuses the finished treatment a care task writes (S-555, on main), so care-api.test.ts fails
- S-629 · rights records: rights others hold, permissions received, licenses granted, searches for a holder, reminders before one ends · autopilot/S-629 · b4ca8c6e1 · built on main a81214cce (migration 0720, D-710) · tests passed 900
- S-127d · Chinese, Japanese and Korean on the printed forms, the fonts as an optional download · autopilot/S-127d · 42b6b2c3d · built on main 1c7f5f101 (no migration, D-840) · tests passed 211; check run reserved the printed-fonts path name, 193577f26
- S-426 · code half only: a "How to read our records" page on every new site, added from the Pages tab on others, linked from the footer and each item · autopilot/S-426 · 339416b98 · built on main 99a6ee42d (no migration or decision; the record proposals are not code and wait for John) · tests passed 1,082
- S-121 · the screen for importing large finding aids in the background · autopilot/S-121 · 735f78ba3 · built on main 461a37797 (no migration or decision) · tests passed 62
- S-630 · requests for pictures and copies (asked, approved, fee, delivered), and how each copy was made · autopilot/S-630 · 7960b7193 · built on autopilot/S-629 (migration 0721, D-711) · tests passed 279; check run put its copy.* catalog keys in lower case, 7960b7193
- T-202a · the notification bell: its store, rules and staff routes · autopilot/T-202 · 2fd305c4e · built on main a81214cce (migration 0830, D-820; run npm run db:fingerprints after merging) · tests passed 12,350 (the whole suite, once, on the four together)
- T-202b · the bell beside the settings cog, and its panel · autopilot/T-202 · 38c1dfe3c · built on T-202a, the same branch · tests passed 12,350 (the whole suite, once, on the four together)
- T-202c · the page of every notification, and each person's choices · autopilot/T-202 · 30d6c5443 · built on T-202b, the same branch · tests passed 12,350 (the whole suite, once, on the four together)
- T-202d · everything that told staff something, moved into the bell · autopilot/T-202 · d7d6a4655 · built on T-202c, the same branch · tests passed 12,350 (the whole suite, once, on the four together)
- S-523 · caption changes on a published recording wait for approval · autopilot/S-523 · 428aa245a · built on main 67e88e14e (migration 0712, D-701; run npm run db:fingerprints after merging) · tests passed 306; check run fixed its trigger-list test, 428aa245a
- S-631 · terms and signatures when things come in and go out, exits authorised first, reminders of what is due back · autopilot/S-631 · ba4f6bfbb · built on autopilot/S-629, with autopilot/S-614 and S-630 merged in, so this branch holds all four (migration 0722, D-712) · tests passed 331, and 285 with the four together; check run: the same copy.* key fix, ba4f6bfbb
- S-614 · NAGPRA consent asked for in requests for copies and the use-of-collections log · autopilot/S-614 · 729fb4dab · built on autopilot/S-630 (no migration, D-713) · tests passed 68; check run: the same copy.* key fix, 729fb4dab
- S-484 · look a book up at the Library of Congress as well as Open Library · autopilot/S-484 · 71e6a6cac · built on main 9cf0a7732 (no migration, D-714) · tests passed 64
- S-554 · moving a PastPerfect 5 database in: check first, people and records, then the registers, with an undo · autopilot/S-554 · 371bfde1b · built on main 13252c26e (migration 0730, D-720; run npm run db:fingerprints after merging) · tests passed 386; check run sorted pastperfect_imports in stored-content-kinds.test.ts, 371bfde1b
- S-619 · a button to read the text of every page image and PDF not read yet, with counts, time and why some stopped · autopilot/S-619 · a777a0d18 · built on main 9124588d3 (migration 0731, D-721; run npm run db:fingerprints after merging) · tests passed 636
- S-602 · the import folders kept out of the files folder, and one Omeka or newspaper import at a time across servers · autopilot/S-602 · 8e6ae219d · built on main 4237682f8 (no migration, D-722) · tests passed 126
- S-539 · make a bag from a record's or collection's screen, with its finding aid, and shared records in a site's bag · autopilot/S-539 · c1fd030a3 · built on main 6b33c5bfd (no migration, D-723) · tests passed 127
- S-501 (the oai_datestamps one) · each shown record's kind stored, for faster people and places pages · autopilot/S-501-kind · 00324822a · built on main 7d618639e (migration 0732, no decision) · tests passed 263
- T-201 · archivists, volunteers, staff and board on the public site, each detail shown only when turned on · autopilot/T-201 · c7bdc6938 · built on main 4237682f8 (migration 0740, D-730; run npm run db:fingerprints after merging) · tests passed 2228
- T-076b2b · an item's next move from the loan's page, "kept by accession", and renewing a loan in · autopilot/T-076b2b · f311f7522 · built on main 45a04577b (no migration or decision) · tests passed 691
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
- S-495 · screens for sync keys and sync links, under People and access · autopilot/S-495 · 97547ca6a · built on main 27f63198c (no migration or decision) · tests passed 102
- S-444 · a person's account at a sign-in provider shown on their page, and untied there · autopilot/S-444 · 42cfb30d8 · built on autopilot/S-443 (migration 0752, D-742; run npm run db:fingerprints after merging) · tests passed 297
- S-445 · changing the secret key also re-seals the sign-in providers' secrets, staff's and visitors' · autopilot/S-445 · 751451f9d · built on autopilot/S-444 (no migration, D-743) · tests passed 58
- S-497 · a sync copy the other install reviews waits in its review queue instead of failing · autopilot/S-497 · 6a8672d15 · built on autopilot/S-495 (migration 0760, D-750; run npm run db:fingerprints after merging) · tests passed 197
- S-129 · every loan screen checked for accessibility in a real browser, with what it found put right · autopilot/S-129 · dd9a8711d · built on autopilot/T-076b3, so this branch holds all three (no migration or decision) · tests passed 12,484 (the whole suite, once, on the three together) and 21 in the browser
- T-127 · the stopped update job: a warning above every screen for system managers, and its daily email, which never went on shared hosting · autopilot/T-127 · c54a6ff85 · built on main 6af912f85 (no migration or decision) · tests passed 170
- S-496 · changing the secret key also re-seals the sync links' keys and Archivematica's · autopilot/S-496 · 95f9279fc · built on autopilot/S-445, so this branch holds all five of S-442 to S-445 and S-496 (no migration, D-743) · tests passed 631 (553 of them once on the five together)
- S-599 · the change log says who saved, used or forgot the database owner's saved sign-in · autopilot/S-599 · 4752633f9 · built on main cf46e8943 (migration 0761, D-751; run npm run db:fingerprints after merging) · tests passed 526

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
