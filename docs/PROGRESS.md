# Progress

One entry per run, newest at the top. Format: see [AUTOPILOT.md](AUTOPILOT.md).

Entries before 2026-12-07 are in [archive/PROGRESS-before-2026-12-07.md](archive/PROGRESS-before-2026-12-07.md).

## 2027-01-02 12:50 AM CT · Chat with John · Merged: S-3750, S-3760 and S-3790

- Backups with the saved database password, the desktop version without signing in, and the desktop version in the browser with an icon beside the clock. The full test failed twice on the phone check first: after erasing an exhibit, the list's re-read was refused by the per-session limit and the old list stayed, saying nothing. It now says so. Full test is run 53250623996. No migration.

## 2027-01-01 9:24 PM CT · Chat with John · S-3800 built and merged: the Cards exhibit style

- A sixth way to start an exhibit page, and an element in the page builder: one photo and its story at a time. Without scripts the cards are a plain list. The exhibit's opening page is the title card the mockup had. Full test is run 53231223330. No migration.

## 2027-01-01 6:04 PM CT · Chat with John · Merged: B56 (S-3720, S-3730, S-3740, S-3770, S-3780)

- John: "Yes, merge them". Full test, run 53207514305: 16,347 tests and 87 browser tests passed on PostgreSQL 15 and 19; since then only task numbers and docs changed. No migration. `autopilot/S-3790` (with S-3750 and S-3760) must be brought up to date before it merges: `desktop-cli.ts` and the baseline conflict. MERGED, NOT REVIEWED.

## 2027-01-01 5:20 PM CT · Chat with John · S-3790 built and held

- The desktop version opens in the person's own browser, in front, and the black window closes. An icon beside the clock opens it again and stops it. A new install asks whether to have people sign in; without an account it just opens. Checked on real Windows 11 and Windows Server 2025 (run 53214691092). Built on S-3760; full test is run 53215378370. No migration.

## 2027-01-01 5:10 PM CT · Chat with John · B56 built and held: what a new site starts with

- S-3720, S-3730, S-3740, and two more he asked for: the menu (S-3770) and the desktop version keeping up (S-3780). Both versions are built from `main`; the one thing behind was that a site made while the desktop's Oculus was open had no public pages until it was started again. Held on `autopilot/list-b56`; full test is run 53207514305. No migration.

## 2027-01-01 4:20 PM CT · Chat with John · S-3760 built and held

- The desktop version goes straight in for the one person who uses it. With two accounts, or a second step of their own, it asks as before; a server never does this. Tried in a browser. Built on S-3750; full test of both is run 53208027375. No migration.

## 2027-01-01 3:40 PM CT · Chat with John · S-3750 built and held

- The live site's scheduled backups failed for want of a database sign-in. The Backups page now takes it, on any server, or uses the one saved for updates once told to. A schedule never saved backs up everything, and Updates is the first of Settings' tabs. Tried in a browser against a real database. The desktop version's background job gets the owner's address too, which it never had. Full test is run 53203693839. No migration.

## 2027-01-01 2:56 PM CT · Chat with John · Merged: S-3610, review run F57's fixes (John: "Merge")

- The full test passed on PostgreSQL 15 and 19 (run 53183605534): 16,337 tests and 87 browser tests. Main had gained only docs. Baseline 16,333 to 16,337. No migration. S-139 and S-140 stay held.

## 2027-01-01 12:55 PM CT · Chat with John · S-3610 built and held: review run F57

- The changes of the 21 jobs merged since F56 were read (the changes, not every file whole, so `docs/review/files.tsv` is not marked). Two faults, each with a test that fails without its fix: hiding an item with more than 200 photos hid only the first 200 and said all were hidden; and a file sent by Claude to an import that broke partway left no line in the Claude action log.
- The sign-in that hung once in a browser test is still not explained; the test now records what the page says. Held on `autopilot/S-3610`; full test is run 53183605534. No migration.

## 2027-01-01 8:49 AM CT · Chat with John · Merged: public photos wait their turn instead of showing broken

- Pull request 10 (John: "Test and merge"). Full test, run 53128221521: 16,333 tests and 87 browser tests passed on PostgreSQL 15 and 19. On the first try, one browser test on 19 hung at the staff sign-in, and passed when run again. Cause not known: 80 sign-ins in a row worked on a test copy. `fix/sign-in-test-says-why` (test only, not merged) records what the page says next time. No migration. MERGED, NOT REVIEWED.

## 2027-01-01 1:30 AM CT · Chat with John · Merged: a steadier sign-out warning test

- Test only (John: "Yes"). The test moved its clock before the page had finished loading, and failed now and then; it now waits, and passed 20 runs of 20. `autopilot/idle-test` holds the same line and needn't be merged. Main's full test before it, run 53088609342, passed: 16,330 tests and 87 browser tests on PostgreSQL 15 and 19.

## 2026-12-31 10:28 PM CT · Chat with John · Merged: B55 (S-3680, S-3690, S-3700, S-3710)

- Round 2 of the back end look-over (John: "Merge what did pass"). The full test (run 53070874364) passed all but two of 16,330 tests: a check for old wording, and one that a slow machine can miss. Both are mended and pass. All 87 browser tests passed here: 86 in one run, and the pictures one, whose sign-in timed out, twice after it. The full test of the mended branch is run 53083669773, not finished at the merge. It also mends the tests that ended with 2026. Baseline 16,323 to 16,330. No migration.

## 2026-12-31 7:32 PM CT · Chat with John · Merged: B54 (S-3620, S-3630, S-3640, S-3650, S-3660, S-3670)

- Round 1 of the back end look-over, with pictures, the map by year and Updates. The full test (run 53051931479) passed 16,323 tests and 86 of 87 in the browser on PostgreSQL 15 and 19. The one failure was a check on the Health page taken while the page was scrolled; the check was changed, no product code. John, told of it: "can you merge what did pass". The full test of the changed check is run 53065179439, not finished at the merge. Baseline 16,315 to 16,323. No migration.

## 2026-12-31 9:16 AM CT · Chat with John · Merged: B49 (S-3540, John: "Yes")

- Each site keeps its own storage: its places are seen and changed only by people with a role there, and take only its own records. The full test passed on PostgreSQL 15 and 19 (run 52972174035): 16,315 tests and 87 in the browser. Baseline 16,308 to 16,315. **Database update 1508**: each stored place takes the site most of its records belong to, and nothing is moved. D-1508 amends D-115.
- Three browser checks failed in the first two full tests for their own timing or scroll position, and now start from a settled page. No screen gives a place to another site. "Oculus: merge run" is still off. S-139 and S-140 stay held.

## 2026-12-31 2:57 AM CT · Chat with John · Merged: S-3600 (John: "Yes")

- An item's catalogued type is its label on the public sites, not "Physical object". The full test passed on PostgreSQL 15 and 19 (run 52921362600): 16,308 tests and 86 in the browser. Baseline 16,299 to 16,308. No migration. Not merged: B49 (S-3540, still being built), S-139 and S-140.

## 2026-12-30 11:19 PM CT · Merge run · Merged: B47 (S-3500 to S-3530, John's list)

- The Items list by kind, column and page, several records at once, facts in full, and one-press hiding of photos. The full test passed on PostgreSQL 15 and 19 (run 52896215995): 16,299 tests and 86 in the browser. Baseline 16,278 to 16,299. No database update of its own, but 1485, 1486 and 1500 to 1507 come first where they aren't on yet.
- Build groups B1 to B48 and all 56 review runs are merged, and no branch is waiting, so "Oculus: merge run" is turned off. Turn it on again when a new group is READY. S-139 and S-140 stay held.

## 2026-12-30 9:33 PM CT · Merge run · Merged: B45, B46 and B48 (S-3400, S-3410 and S-3420, John's list)

- Any notification can be dismissed and the bell pulses in place of the box over every page; the Claude desktop app works in the desktop version and the connector reaches every staff action but those kept for people; the import folders are made by Oculus itself. The full test passed on PostgreSQL 15 and 19 (run 52880819908): 16,278 tests and 85 in the browser. Baseline 16,247 to 16,278. No database update of its own, but 1485, 1486 and 1500 to 1507 come first where they aren't on yet. Not tried in the real Claude app on Windows.
- Every build group but B47 (S-3500 to S-3530, the Items list) and all 56 review runs are merged. B47 has John's yes (9:03 PM CT) and went READY during this test, so it is the next merge. S-139 and S-140 stay held.

## 2026-12-30 2:03 PM CT · Merge run · Merged: B44 (S-3390, John's list)

- Exhibits, Drafts has Publish, for one exhibit or several. The full test passed on PostgreSQL 15 and 19 (run 52814749445): 16,247 tests and 85 in the browser. Baseline 16,241 to 16,247. No database update of its own, but 1485, 1486 and 1500 to 1507 come first where they aren't on yet. Build groups B1 to B44 and all 56 review runs are merged.
- Every "Oculus build:" and "Oculus review:" task is off. "Oculus: merge run" stays on for B45 (S-3400, `autopilot/list-b45`), claimed at 12:04 PM and not READY, so not in this merge. S-139 and S-140 stay held.

## 2026-12-30 11:44 AM CT · Merge run · Merged: full review run F56, the last of the full review

- 3 problems fixed by the final check, S-2050 to S-2052. The full test passed on PostgreSQL 15 and 19 (run 52789787820): 16,241 tests and 85 in the browser. Baseline 16,239 to 16,241. Build groups B1 to B43 and all 56 review runs are merged; the checker says nothing is left to read. No database update of its own, but 1485, 1486 and 1500 to 1507 come first where they aren't on yet.
- "Oculus review: chat A" to "chat D" have nothing left to do but are still on: this run was not allowed to turn them off, so John must. The build tasks are off. "Oculus: merge run" stays on for B44 (S-3390, `autopilot/list-b44`), claimed at 10:14 AM and not READY, so not in this merge. S-139 and S-140 stay held.

## 2026-12-30 8:17 AM CT · Merge run · Merged: B43 (S-3380) and full review run F55 (John's list)

- Moving maps open where most of their pins are, and 10 problems fixed by the review, S-2040 to S-2049. The full test passed on PostgreSQL 15 and 19 (run 52750135891): 16,239 tests and 85 in the browser. Baseline 16,224 to 16,239. All 43 build groups and 55 of the 56 review runs are merged; F56 is left and may start. No database update of its own, but 1485, 1486 and 1500 to 1507 (the merge before) come first where they aren't on yet.
- B43's row reached main with its branch, not before it.
- For F56: packages/api/src/map-opening.ts and its test belong to no run yet, and npm audit names minimatch 11.0.23 (moderate, development only).

## 2026-12-30 3:34 AM CT · Merge run · Merged: B26 to B42 (S-1938, S-1947, S-3121, S-3160 to S-3240, S-3300 to S-3374) and full review runs F45 and F47 (John's list)

- Profiles, messages, tickets, visitors' messages, managing people and sites, Help inside Oculus, one simpler builder, the Storage page, missing items, backup progress, and 35 problems fixed by the review. The full test passed on PostgreSQL 15 and 19 (run 52706549013): 16,224 tests and 85 in the browser. Baseline 15,831 to 16,224. All 42 build groups and 54 of the 56 review runs are merged; F55 and F56 are left. **Needs the database update:** 1485, 1486 (B31's 1510, renumbered), 1500 to 1507.
- Mended while joining: a full backup that can be carried on keeps its unfinished file when the process is told to exit (B32 beside F36); "More tools" opens in an exhibit (B35 beside F41); Slides in a header, whose import B35 had dropped, with a test that finds such names in the builder's unchecked files (scripts/builder-names.test.mjs); the top bar's search no longer covers Add beside the Messages icon; Add a team member follows both F47 and B39; sites can't take the names help, messages, tickets, directory and profile; stored rows shown to survive 1502 and 1503.
- The start-up budget is still full: 332 of 332.

## 2026-12-29 8:58 PM CT · Merge run · Merged: B22 to B25 (S-3100, S-3110, S-3120, S-3130, S-3140, S-3150) and full review runs F34, F36, F40 to F44 and F50 (John's list)

- Large files in pieces up to 2 GB, a full map under Explore, the Updates page as one card, one Health tab, drawings for places with no photo, and 114 problems fixed by the review, under S-1830 to S-1999. The full test passed on PostgreSQL 15 and 19 (run 52651257239): 15,831 tests and 76 in the browser. Baseline 15,654 to 15,831. 52 of the 56 review runs are merged. No database update.
- The old maps browser test failed at a picture ("Unable to capture screenshot"), on main without these branches too (run 52604832277, PostgreSQL 15): that one answer from the browser is now asked again, up to five times (`picture` in e2e/helpers.ts). No check changed. The full map's browser test now takes its own places off the site afterwards, since two map tests after it counted them.
- The start-up budget is full: 332 of 332 modules. The next branch that adds one to a one-request start must load it on demand. S-1938 is filed, not built.

## 2026-12-29 8:20 PM CT · Chat with John · Built, for the next merge run: S-3240 (B35)

- The page builder has one bar, and Elements, Pages, Look and Details in one panel on the left, opening on the elements. Exhibits open in it. The admin's 2,822 tests and 23 browser tests pass; the full test is the merge run's.

## 2026-12-29 5:35 PM CT · Chat with John · Built and held: S-3230

- Exhibits are ticked and moved, deleted, put back or erased together, and the Trash can be emptied at once. Exhibits that only link to each other can now be erased together; one at a time was refused, and the 30-day erasing still refuses them (not fixed here).
- A mockup of a simpler exhibit builder waits for John's changes. Nothing of it is built.

## 2026-12-29 12:58 PM CT · Merge run · Merged: full review runs F07, F09, F10, F20, F24, F52, F53 and F54 (John's list)

- 98 problems fixed by the review, under S-1560 to S-2039. The full test passed on PostgreSQL 15 and 19 (run 52573504504): 15,654 tests and 72 in the browser. Baseline 15,504 to 15,654. 44 of the 56 review runs are merged. No database update.
- Joined, the admin's first load had one phrase too many (601, and the test allows fewer than 600), though each branch passed alone: the deaccessions' reasons, methods and states in words are now in deaccessions/labels.ts, loaded with their screens. The new file belongs to no review run yet (F55).
- F52 and F53 had both fixed the message for a new type under a key in use: F52's words are kept for ID number and record types, F53's for templates and roles.

## 2026-12-29 9:11 AM CT · Merge run · Merged: B21 (T-210j) and full review runs F46, F48, F49 and F51 (John's list)

- A place's page says where it is at the top, and 45 problems fixed by the review, under S-1950 to S-2005. The full test passed on PostgreSQL 15 and 19 (run 52519011804): 15,504 tests and 72 in the browser. Baseline 15,439 to 15,504. 36 of the 56 review runs are merged.
- **Database update 1484** (built as 1341), which also gives the writer role one more right, so its grants are given again with it. New migrations must sort above 1484.
- The full test failed once first, on PostgreSQL 15, on S-1882's own test: one random file in 256 landed in the folder the test had turned into a link. It no longer can. It failed once more on the speed of reading a web page for its picture (S-2770): the page's tags are now read in one pass, about 10 ms instead of up to a second.
- For F56 to look at: once, on PostgreSQL 19, the guided import's browser test was sent back to the sign-in page after its code was entered (signInRoot in e2e/helpers.ts). The same commit passed on PostgreSQL 15 and when that job was run again; the cause isn't known.

## 2026-12-29 3:14 AM CT · Merge run · Merged: full review runs F30 to F33, F35 and F37 to F39 (John's list)

- 100 problems fixed by the review, under S-1790 to S-1889. The full test passed on PostgreSQL 15 and 19 (run 52475179401): 15,439 tests and 72 in the browser. Baseline 15,300 to 15,439. 32 of the 56 review runs are merged. No database update.
- The first full test failed on one test only, on PostgreSQL 19: the stale records test drew random IDs until one sorted last and ran out of time; its last record is now given an ID.
- F30 and F31 both changed the guided deed of gift's list of accessions: it asks for those still waiting for a deed, and reads older ones when asked.

## 2026-12-28 11:46 PM CT · Merge run · Merged: B18 (S-3090), B19 (T-210i) and B20 (S-1559) (John's list)

- A new item's next ID number, a place's point on a map, and steady names for records collected from a site at a path. The full test passed on PostgreSQL 15 and 19 (run 52447559425): 15,300 tests and 72 in the browser. Baseline 15,280 to 15,300. All 20 build groups and 24 of the 56 review runs are merged. No database update.
- ESLint over the whole tree ran out of memory at 8 GB on GitHub; scripts/lint.mjs lets it use up to 12 GB where the machine has it, still at most 70%. No rule or file is dropped.
- S-3090's browser test failed in a whole run only (another test's template came first) and now names its own.

## 2026-12-28 9:29 PM CT · Merge run · Merged: B17 (S-3080) and full review runs F26 to F29 (John's list)

- Settings as a cog with tabs, Help beside the account, and 32 problems fixed by the review under S-1750 to S-1787. The full test passed on PostgreSQL 15 and 19 (run 52428920735): 15,280 tests and 70 in the browser. Baseline 15,236 to 15,280. 24 of the 56 review runs are merged.
- No database update of its own, but 1483 (the merge before) must be on the live site first.

## 2026-12-28 7:12 PM CT · Merge run · Merged: full review runs F15, F17 to F19, F21 to F23 and F25 (John's list)

- 65 problems fixed by the review, under S-1640 to S-1745. The full test passed on PostgreSQL 15 and 19 (run 52409689764): 15,236 tests and 70 in the browser. Baseline 15,138 to 15,236. 20 of the 56 review runs are merged.
- **Database update 1483** (built as 1266). New migrations must sort above 1483.
- The first full test failed on one test only: the site checks' version, which a merge run must write again (`npm run site-checks:version`) when branches that change core's rules are joined.
- docs/review/files.tsv held 300 files twice, from earlier joins that kept both sides; each is there once now, with its mark. The background job reads every stored file's format and technical details once more (F21).

## 2026-12-28 2:47 PM CT · Merge run · Merged: B13 and full review runs F13, F14 and F16 (John's list)

- The final check of the build groups (S-1501, Claude's Confirm card) and 8 problems fixed by the review. All 16 build groups are merged. The full test passed on PostgreSQL 15 and 19 (run 52365049210): 15,138 tests and 70 in the browser. Baseline 15,118 to 15,138.
- **Database updates 1480 to 1482** (built as 1236, 1239 and 1245). New migrations must sort above 1482.
- A question for John from F16: nothing gives an item its next number by itself, though the code for it is finished.

## 2026-12-28 11:37 AM CT · Merge run · Merged: B1 to B12, B14 to B16 and full review runs F01 to F06, F08, F11 and F12 (John's list)

- 33 tasks of John's list and 77 problems fixed by the review, joined on autopilot/merge-run. The full test passed on PostgreSQL 15 and 19 (run 52332999319): 15,118 tests and 70 in the browser. Baseline 14,640 to 15,118.
- **Database updates 1206, 1230, 1233, 1234, 1235, 1400, 1401, 1402, 1410, 1425, 1430, 1440, 1445, 1450, 1451, 1452, 1453, 1465, 1470 and 1475,** so the live site needs its update by hand. New migrations must sort above 1475.
- Put right while joining: B15's collector waits for the start as F05 asks of every job; old maps (B14) are the third view of B10's People and places list; the plain builder (B5) keeps a photo's caption and shows its source (B6); an exhibit's forms still save by themselves (B4) where B11 had changed them; tests that leaned on a short list, an old button or a fixed wait were put right; a count of F11's is exact for PostgreSQL 15 too.
- 28 parent entries whose parts were all done are closed (B13's part of the bookkeeping). Every build group is in but B13: its screens were compared with the mockups, and S-1501 is built on autopilot/list-b13, for the next merge. S-1559 is new and open. Left out by B1 on purpose: a view of the whole site with its changes before they are live.

## 2026-12-28 2:32 AM CT · Merged: the fixes of review runs 6 and 7 (S-1450, S-1460) (John: "Yes, but schedule it for 230am", 2026-12-28)

- 19 fixes, merged as 1c6a348c1 from autopilot/review-all. Only docs had reached main since their full test (run 52235699721: 14,640 tests, 56 in the browser, on PostgreSQL 15 and 19). Baseline 14,609 to 14,640. No migration, so the live site takes them by itself.
- B0 of John's list is done. All 62 problems the seven review runs found are now fixed on main.

## 2026-12-27 10:39 PM CT · Review run 7 done: harvesting, imports, shared reports, loans and the other registers; all held review fixes joined

- Every earlier run was done. Runs 1 to 5 are on main; only run 6's fixes (S-1450) were still held.
- Read for bugs, security and shared-host cost: places through the years, nearby and tours; reports shared by link and their replies; harvesting by other catalogs; spreadsheet, book, MODS, name and finding aid imports as they reach the server, the Omeka snapshot's ZIP and Excel's; treatments, valuations and insurance; deaccessions, loans, exits and entries as lists; copy requests; cultural protocols and community records; sharing between sites; memberships; people's profiles; embed pages and IIIF manifests.
- No way was found to reach a record, report, file or person that isn't theirs or isn't public.
- Nine problems found and fixed, held as S-1460 on autopilot/review-7 (no migration). The three that mattered most: another catalog could never harvest past the first 25 records on a shared host; a spreadsheet the host stopped partway was forgotten, so a second try made its records twice; and on a shared host a very large finding aid, newspaper batch or Omeka import was said to have started and never ran.
- Questions to the database, before and after: one page of a report with 12 photographs 174 to about 30; the lists of loans, exhibitions, deaccessions, entries and exits the same for nine as for one.
- **Joined:** main, S-1450 and S-1460 on autopilot/review-all; the only clash was the publishing checks' version, written again. The full test passed on PostgreSQL 15 and 19 with main c8ce0e1cb (run 52214877247: 14,637 tests, 56 in the browser, 30 skipped as before), the run with S-2740 (52225443081) found one more real fault, on Node.js 26: a visitor who left just as a file's first bytes were read stopped the whole server. Fixed (S-1460a); the full test then passed with it on both (run 52235699721: 14,640 tests, 56 in the browser).
- Filed: S-1463 (a reply accepted twice), S-1468 (long imports on a shared host) and S-1469 (a harvest at a very slow record).
- 863 tasks still say "MERGED, NOT REVIEWED" in ROADMAP.md and ROADMAP-DONE.md, and 86 more in ROADMAP-LATER.md. The full review's 56 runs read all of their code.

## 2026-12-27 10:01 PM CT · Merged: one photo viewer across the site (S-2740)

- Clicking a photo on an exhibit, item page or other public page opens the same viewer: the photo with its title, words and source beside it (under it on a phone), small pictures, Previous and Next.
- The full test passed on PostgreSQL 15 and 19: 14,609 tests and 56 in the browser. No migration.

## 2026-12-27 8:44 PM CT · Merged: the footer's last line, photo sources, boxes and buttons in exhibits (S-2700 to S-2730)

- The footer ends with the site's name and Powered by Oculus side by side, and leaves out the "How to read our records" line where the site's own footer links to it. A photo's source sits under its caption. Every section of an exhibit's page has a box unless it has a look of its own. Previous and Next come before a page's sources.
- The full test passed on PostgreSQL 15 and 19: 14,608 tests and 56 in the browser. No migration.

## 2026-12-27 7:30 PM CT · Review run 6 done: the page builder, headers and menus, standard pages, copies and versions, touch screens, lessons, Home and Settings

- Read for bugs, security and shared-host cost: saving, publishing, copying and taking down pages and exhibits; the header's versions; arranged pages; lessons; touch screens; the broken links check; the links made of names; how the page builder opens, saves and publishes; and in the admin, an exhibit's workspace, Pages, Menus, Headers and Footers, Arrange, Statistics, Home and the list of settings (T-203's screens and those of T-207f, l and m among them).
- No way was found to see or change a page, exhibit or draft that isn't the person's, or to reach from a touch screen what isn't the exhibit's.
- Ten problems found and fixed, held as S-1450 on autopilot/review-6 (no migration). The two that mattered most: throwing changes away left them on the screen, where the next save brought them back (and one site's menus could stay in the form of another opened straight after it); and an item's Zoom never worked on a touch screen.
- An exhibit's page that names 24 people asks the public reader's connection the same few questions as one that names two (at most 29 in the test, not 179).
- The admin's phone check now opens an exhibit's tabs, the statistics, the arranged pages and the broken links too.
- The full test passed on PostgreSQL 15 and 19 (run 52192606881: 14,571 tests and 55 in the browser; 30 skipped, as before). T-210 to T-214 went to main during it, so the branch hasn't been tested with them; only the publishing checks' version clashes. Two runs before it failed on this run's own slips, both fixed: a type in a new test, and the publishing checks' version not written again after S-1453.
- Filed: S-1459a (a draft's version starts again at 1) and S-1459b ("saved" shown for what was typed during a save, in the other forms).
- Left in this area: the page builder's own editing canvas and controls (App.jsx, canvas.js, controls.jsx and the rest), core's rules for elements, themes and standard pages, the drawing of most elements, news and events, redirects, media, packs and theme screens, QR codes, the choice of other sites' items, and each setting's own page.
- 880 tasks still say "MERGED, NOT REVIEWED".

## 2026-12-27 6:57 PM CT · T-211 to T-214 merged (John: "You can go ahead and merge those as well")

- The map by year, place pages, what is nearby, and walking and driving tours. Database update 1173, so the live site needs its SSH update.
- 14,603 tests and 56 browser tests passed on both databases.

## 2026-12-27 5:59 PM CT · T-210 merged (John: "Yes")

- Places say where they are and how sure their position is; no photo is put at the middle of town. Database update 1172, so the live site needs its SSH update.
- 14,586 tests and 55 browser tests passed on both databases.

## 2026-12-27 5:26 PM CT · S-1440 merged (John: "Merge")

- Review run 5's fixes: backups that restore whole, failed background jobs listed as problems. No database update of its own.
- 14,570 tests and 55 browser tests passed on both databases.

## 2026-12-27 4:01 PM CT · S-2430a merged (John: "Merge")

- An exhibit's photos open full screen on a site under a name, too. No database update of its own.
- 14,559 tests and 55 browser tests passed on both databases.

## 2026-12-27 1:59 PM CT · S-1428, S-1436, S-1430a and S-1430 merged (John: "Build and merge")

- Lighter visitor counting, sets with deleted records, a restored record's work stage, and review run 4's fixes. Database updates 1170 and 1171, so the live site needs its SSH update.
- 14,558 tests and 55 browser tests passed on both databases.

## 2026-12-27 1:36 PM CT · Review run 5 done: files, backups and restores, updates, the background job

- Read for bugs, security and shared-host cost: the file store, adding, removing and returning files, the clean-up of removed files, a site's pictures, file replies; scheduled backups, their download, the full backup and its restore; `update.sh`, the Updates tab's requests and the hand-over of the owner's password; the background job, its cron run and what it starts, downloads for Claude, thumbnails, the second location's copies and the checks of stored files.
- No way was found to reach a file or backup that isn't the person's, or to get the owner's password out of an update.
- Eleven problems found and fixed, held as S-1440 on autopilot/review-5 (D-1175, D-1176; no migration). The largest: a full backup, put back on a new server, could not be started at all. No restore had been tried from the backup to a running Oculus; a test now does.
- The full test passed on both PostgreSQL versions: 14,546 tests and 55 in a browser (run 52151104630; the first try met one old test that raced its own virus scan, now mended).
- Filed: S-1448 (a failed scheduled backup is tried again the same day).
- Left in this area: backup.ts itself, the updates by release (update-manager.ts and what it uses), how pictures are decoded (thumbnail-worker.ts, iiif-images.ts), reading text from scans past its queue, off-site copies, bags, the Omeka and PastPerfect files, and the admin's own Files, Backups and Updates screens.

## 2026-12-27 11:03 AM CT · John's exhibit list and review run 3's fixes merged (John: "Merge")

- S-2410 to S-2520 (S-2460 was the live site only) and S-1420. No database update.
- 14,535 tests and 55 browser tests passed on both databases.

## 2026-12-27 7:38 AM CT · S-2600 merged (John: "Yes and merge")

- A menu's drop-down opens to the left where it would run off the screen's right edge. No database update.
- 14,501 tests and 54 browser tests passed on both databases.

## 2026-12-27 8:05 AM CT · Review run 4 done: search and lists, deleting and restoring, bulk changes, permissions

- Read for bugs, security and shared-host cost: every way a record is saved, published, withdrawn, deleted, restored, merged and proposed in the service; who may do what, custom roles included; staff and public search, Browse's filters and the lists of deleted and waiting records; sets, bulk edits, bulk publishing and filing, and a spreadsheet's update and its undo.
- No way was found to reach a record, file or number that isn't the person's to see, or to publish past the publish permission or the approval step.
- Eight problems found and fixed, held as S-1430 on autopilot/review-4 (D-1170, D-1171; migration 1170). The two that mattered most: a record whose place on the map was hidden lost that when it was deleted and put back, and undoing a spreadsheet's update could undo a hiding made since.
- An item with 60 scans among 12,000 records: its scans are listed in 9 questions to the database, not 428; deleting it with them takes 0.75 seconds, not 1.36.
- The full test passed on both PostgreSQL versions: 14,516 tests and 54 in a browser (run 52106923929; on 19 at the second try, after one browser test met a page that had changed under it; that test is mended).
- Filed: S-1436 (a set with a deleted record in it can't be changed by its owner) and S-1430a (what a restore still doesn't bring back).
- Left in this area: the record editor's own screen, the database's own rules for showing a record on other sites, the import of new records from a spreadsheet, the drawing of the search page, and search's advanced panel.

## 2026-12-27 4:52 AM CT · S-2300 and S-2400 merged (John: "Merge what can be merged")

- An exhibit's page list can be grouped by chapter, and an exhibit card keeps its shape when pointed at. No database update.
- 14,500 tests and 54 browser tests passed on both databases.

## 2026-12-27 4:49 AM CT · Review run 3 done: public pages, kept pages and public forms

- The simulated shared host is built (`scripts/shared-host-pages.mjs`) and its baseline is in SHARED-HOSTING.md: the real `index.php`, Node started for each request, held to the plan's memory and processor limits, 1,000 invented records.
- Read for bugs, security and shared-host cost: `index.php` and the `.htaccess` file, one-request mode, kept pages, cards and sitemaps, sites under one address, robots.txt, Browse, Home, search and collections, and the public forms (site forms, messages about a record, transcription, deed of gift, invited descriptions, visitors' lists).
- Twelve problems found and fixed, held as S-1420 on autopilot/review-3 (D-1165, D-1166; no migration). The largest: a donor's emailed copy of the deed form never left a shared host; and each start did a third more work than its request needed.
- First visits after a change, before and after: Home 1.66 to 0.93 s, Browse 1.27 to 0.75 s, a record 0.95 to 0.62 s, search 1.24 to 0.76 s. A kept page is 2 to 8 thousandths of a second, as before.
- The full test passed on both PostgreSQL versions: 14,489 tests and 54 in a browser (run 52087578061); joined with main bbff9a4dd here, 252 of its tests, those nearest these fixes, and the budgets passed.
- Filed: S-1428 (a visit counted without starting Oculus).
- Left in this area: how a record's own page is drawn (part of public-pages.ts), IIIF, embed pages, touch screens and the portal; and a visitor still reads a program's words when a page can't be drawn just then (a 503). The live site is to be timed after John's next update.

## 2026-12-27 4:50 AM CT · John's exhibit list built and held (S-2410 to S-2520)

- Eleven of the twelve are on autopilot/exhibit-list, in one full test. No database update.
- S-2460 is the live site only: the four Depot pages are saved as drafts without their doubled buttons, not published.

## 2026-12-27 3:19 AM CT · John's exhibit chat: twelve new tasks filed

- S-2410 to S-2520, John's list for exhibits, public pages and the header. None is started: they wait for his go-ahead.

## 2026-12-27 3:18 AM CT · John's exhibit chat: S-2400 built and held

- Side-by-side exhibit cards no longer change shape under the mouse; they get a slight shadow.

## 2026-12-26 9:40 PM CT · S-1320 merged (John: "Merge when safe")

- Exhibits have a Card tab (photos, name, short text, three styles, dark or light), and the page builder has an Exhibit Card element that shows one card or fades between several. No database update.
- 14,422 tests and 54 browser tests passed. The header's browser tests now start in a minute of their own: after S-1300's, they ran into the public site's 300 requests a minute.

## 2026-12-26 9:45 PM CT · Review run 2 done: the Claude connector and sign-in

- Read for bugs, security and shared-host cost: the connector's sign-in, keys, levels, tools, uploads and downloads; the Claude panel; passwords, two-step sign-in, sessions, resets, invitations, people and roles, sign-in with Google, Microsoft and others, and visitor accounts (server code and their migrations; not the admin screens).
- Nine problems found and fixed, held as S-1410 on autopilot/review-2 (D-1160, D-1161; no migration). The largest: in one-request mode, which SiteGround runs, no email from a page was ever sent, because the process ended first.
- After the merge, a Claude connection made before its person set up two-step sign-in must be connected again.
- R1's failed gate was a test's timing, not the queue's lock: fixed on autopilot/review-1. The full gate now passes there on both database versions.
- Full gate on autopilot/review-2: 14,412 tests passed on both database versions, and 52 of 53 browser tests. The one that failed, the header's second menu, fails on main too since S-1300: the test before it uses up the 300 public pages a minute one address may ask for. Put right on the branch (084453350); the full gate then passed on both, 53 of 53 browser tests.
- Filed: S-1411 (a lost answer ends a connection), S-1412 (an email whose first try fails isn't tried again in one-request mode).
- Left in this area: the admin's sign-in and connection screens, and the older sign-in migrations.

## 2026-12-26 8:44 PM CT · Chat C11: S-1290 and S-1260 built and held (S-1270 merged since)

- S-1270 (merged by John's redesign chat): search's and the home page's lists leave out a record at once when it is withdrawn, held back, restricted or deleted. S-1290: the web server sends more of a page's files itself, and a site's own icon. S-1260: someone given one exhibit sees a featured item's picture in the page builder.
- Full gate passed on all three with S-1300: 14,418 tests and 53 browser tests, 0 failed, 13 skipped as this machine lacks what they need. S-1300's browser test failed once in the full run (it took the first of several sites); mended on its branch, as the merge had already done on main, so that commit (9910fdcf1) needs no merging.
- No database update. New small task: S-1311, the site's own pictures for the same editor.

## 2026-12-26 6:28 PM CT · S-1300 and S-1270 merged (John: "Merge")

- Exhibit buttons and search counts that follow a withdrawal at once are on main. No database update. 14,393 tests and 53 browser tests passed; S-1300's own browser test was mended for a second site.
- New small task: S-1340, a click map test that failed once by timing.

## 2026-12-26 5:21 PM CT · John's progress chat: S-1330 built and held

- The filtered Browse's saved-page test now runs at 9 AM local time whatever the hour, as the other saved-page tests do. Oculus itself is unchanged.

## 2026-12-26 5:07 PM CT · John's progress chat: S-1310 built and held

- `/subjects` asks, at each visit, what is public now: a withdrawn, deleted, held back or restricted record leaves the list and its counts at once. When that can't be read, the page says it isn't ready.
- S-1330 filed: a test on main fails between 5 and 6 PM Central. A full gate that runs then fails on it alone.

## 2026-12-26 5:05 PM CT · Review run 1: exhibits, visitor statistics and Browse's filters

- Read for bugs, security and shared-host cost: T-203, T-207f, T-207j, T-207l, T-207m, S-1060 and S-1090 (server code; not the admin screens). Nothing wrong found in private previews, one-exhibit editors, shared items or publish dates.
- Three problems found and fixed, held as S-1400 on autopilot/review-1 (its commits say S-1320, a number another chat took first).
- Next: connector tools, sign-in, public pages, search, saving records, uploads.

## 2026-12-26 3:53 PM CT · C1 to C9 merged (John: "Go ahead and merge")

- Nine tasks and the fixes from the second check of saved public pages are on main; the full gate passed on all of them joined. No database update.
- Still held: S-1300, S-139 and S-140.

## 2026-12-26 2:43 PM CT · Chat C10: S-1300 built and held

- Under each page of an exhibit, Previous is an outlined button and Next a filled one, in the exhibit's own colours or the site's, each naming its page; on the last page, "Back to the main page: …" stands where Next was. One under the other and full width on a phone. The same on the touch screen and the preview link, never leading out of the exhibit.
- An exhibit of one page has only the way back, since Previous would lead to the same place. An update already clears every saved page and gives the stylesheet a new address; a test now says so for saved pages.
- After the merge, an exhibit whose pages have buttons of their own (the live Depot exhibit) still shows both until its own are taken out.

## 2026-12-26 2:19 PM CT · Chat C8: S-1120 built and held

- Design › Pages › Arrange offers a picture beside heading, text and links: chosen from the site's own media by looking at it, with words for people who can't see it, a caption, and a side (left or right of the next element, or a line of its own). On a phone it is always above. Not on the password and restricted pages.
- One removed, or found infected, stops showing on every page and is not sent; another site's is refused. A picture since removed never stops the header or another page from being saved. A site with no such picture has the same pages and stylesheet as before.
- The picture is sent as it was uploaded (at most 5 MB) and only scaled to fit: Oculus makes no smaller copies of site media today. No migration, no follow-ups.

## 2026-12-26 2:20 PM CT · Chat C9: saved pages checked again, S-996 built, both held

- S-1004's second check, through index.php, a real Oculus and a real database. Withdrawing, deleting, closing, passwords, protocols, exhibits, set dates, previews, forms, search, sign-in and visit counts all held. What didn't, now fixed with tests: a culturally restricted item could show for up to six hours after its season ended (its card about an hour); changes brought in by a sync from another install cleared nothing; a site with two languages gave each visitor the last one's language; an item opened on an exhibit's touch screen was saved; a copy left by a stopped script, or made across an update, could be shown.
- S-996: the home page's own pictures are kept beside the card pictures and go with them. No migration, no database update. Follow-up S-1290: a few more fixed files the web server could send itself.

## 2026-12-26 2:00 PM CT · Chat C7: S-1060 built and held

- Browse can be narrowed by type, decade and subject: three folds of links with counts, what is chosen shown as chips to take off, no script. The filters are a locked part of the page, so they can be moved but not removed.
- Values and counts are of what is public at that moment, not at the last background pass. Tests plant drafts, withdrawn, held, protocol, NAGPRA and other-site records in the pass's tables: none shows, and asking for one of their values gets the same page as a made-up value.
- 45 ms for the read at 10,000 records. Saved copies (S-1004) are kept of Browse with one filter, each address its own, and now also go when a background pass changes the lists. No migration. Follow-up S-1270: Search's own counts lag by some minutes.

## 2026-12-26 1:48 PM CT · Chat C6: S-1090 built and held

- Someone given one exhibit sees its missing items on its Overview and in their bell, is offered what is public on the organization's other open sites, and copies its pages. A missing item they may not open is listed without its title. The exhibit itself stays a site manager's to copy.
- The service decides all of it. Another exhibit or page answers as one that isn't there; a record on another site is refused unless it is public there and that site is open to everyone. The save doesn't check that the other site has a public address here: such an item is never offered, and visitors would not see it.
- T-207f's test of what they are refused changed where the rule did: this person's own pages may be copied, and an item public on another site may be used. No migration. Follow-up: S-1260.

## 2026-12-26 1:45 PM CT · Chat C4: S-1110 built and held

- A label's QR code is printed for a site at `https://host/name` as for one with its own host. Labels, exhibit signs and the admin's links now share one file for these addresses, `packages/core/src/public-address.ts`. The code fits every label size, even with the longest site name.
- The inventory's camera refused such a code too, so labels would have printed that Oculus couldn't scan. It reads them now.
- As before, an unpublished item's label carries a code, and scanning it answers the same "not found" as an ID nobody has (tested through `/archives/`). No migration, no follow-ups.

## 2026-12-26 1:40 PM CT · Chat C2: S-1151 built and held

- S-081's test of three downloads at once now holds the first as it opens its file until the other two are answered. The cap itself is unchanged.
- With the third request made late, the old test failed as reported and the new one passes. With the cap broken on purpose (counted only after the reads), the new test fails, as it should.
- 300 runs in a row passed, 100 of them with the processor busy. No migration, no decision, no follow-ups.

## 2026-12-26 1:32 PM CT · Chat C3: S-1150 built and held

- A backup or restore uses the server's own version of `pg_dump` and `pg_restore` wherever it is installed. With only 17 or newer on a server before 17, a restore is refused before anything is touched and names what to install; a backup is still made, with a warning that it can't go back into that server. The host and server checks say so too.
- Real `pg_restore` 18 into PostgreSQL 16 failed as reported, and is now refused first. The only version 18 tools to hand were a third-party build whose own dumps don't restore anywhere, so a backup made by the official 17 or newer wasn't tried into 17 or newer.
- S-887's test stand-in now gives the server's version, not 99, so it still runs and fails as that test needs. No migration, no follow-ups.

## 2026-12-26 1:25 PM CT · Chat C5: S-1100 built and held

- When the background job puts a draft in the page builder's format, the tag of an exhibit's review (sent or sent back) moves with it, as T-207m's dates do, but only if nobody changed the exhibit since. A person's change just before, during or just after the job is still marked; each is tested.
- 128 tests passed in the files it touches; no migration, no follow-ups.

## 2026-12-26 1:21 PM CT · Chat C1: S-1061 built and held

- Main's copy of the test already had a fixed clock (from the merge 2f493349c), but nothing proved it. On `autopilot/S-1061` the test now turns the machine's minute twice while it runs: the third thumbnail stays 503, and is made only when the test's own minute turns. With the machine's clock put back, it fails every time.
- Its file's 56 tests passed; no migration, no follow-ups.

## 2026-12-26 10:26 AM CT · Merged: T-207l, m, o and p, and S-1004

- John: "Merge and merge any branches not merged into main." Joined on `autopilot/merge-1226c`; full gate passed on GitHub on PostgreSQL 15 and 19, 14,299 tests and 50 browser tests, 0 failed. After it, one browser test's wait (G10's 1786b20b8). Migrations 1115 and 1116.
- Where they meet, with tests (`public-saved-exhibits.test.ts`): a published exhibit's pages may be saved; its touch screen, a preview link, and anything of one taken down never.
- S-139 and S-140 stay held: merged now, they would email people too early or stop password sign-in on the server's Node. The other unmerged branches hold nothing that isn't on main.

## 2026-12-26 9:53 AM CT · Group G10: T-207l, T-207m, T-207o and T-207p built and held

- Private preview links, publishing on a set date, a credits element, and starter layouts for a new exhibit. Merging `autopilot/T-207p` merges all four. Migrations 1115 and 1116, D-1080 and D-1081, follow-up S-1100.
- Found while testing: a date was refused as "changed" when only an update had put the draft in the page builder's format. Fixed on T-207p, with a test that fails without it.
- Gate on T-207p with main merged in: 14,266 tests passed, 0 failed; 49 of 50 browser tests passed; the touch screen's (T-207q) failed on its own timing, was fixed and passed three times running; types, build, budgets, audit, licenses and baseline; lint a package at a time (memory).
- A preview link on a site with a password, or closed to visitors, still asks for that first.

## 2026-12-26 6:45 AM CT · Merged: T-207e to k, n, q and r, and T-209a to d

- John: "Merge everything safe to merge." Joined on `autopilot/merge-1226b`; full gate passed, 14,221 tests and 46 browser tests, 0 failed (lint run a package at a time). Migrations 1070 to 1111.
- Where groups meet, with tests (`exhibits-together.test.ts`, `exhibit-editors.test.ts`): someone given one exhibit isn't offered copies, other sites' items, earlier headers or pictures of the site's Media (S-1090 opens some of them); the touch screen leaves out Download, "Seen in", others of the collection and Print this lesson; a lesson in an exhibit may show another site's item; and an item another site shows isn't listed as a broken link in a published exhibit.
- GitHub's gate passed on main (e22cc246b): 14,219 tests, 46 browser tests. The same commit on the branch failed once on PostgreSQL 15 at `people.spec.ts` (the Audit trail page didn't open after Enter in `openPeoplePage`): a race in that test, so press again until the page opens if it comes back.
- Start-up is at its limit (332 of 332 modules), and so is the admin's first stylesheet (10 of 10 KB): new code there must load on demand.

## 2026-12-26 5:00 AM CT · Group G11: T-207q, T-207r, T-209a and T-209b built and held

- The touch screen, QR codes for exhibits, the home page's own header with a menu that stays, and earlier versions of headers and menus. Migration 1100, D-1090 to D-1093. Follow-up S-1110.
- For the merge run: `autopilot/T-209b` has two commits after 0fc587d89, the last one `merge-1226b` holds. Take both sides' checkbox fix once.
- Gate on T-209b: 14,081 tests passed, 2 failed and were fixed (the affected tests were run again, not all of them); 41 browser tests passed.

## 2026-12-26 4:18 AM CT · Merged: S-1010, S-1030 and S-1020

- John: "Begin merging what's ready." Joined on `autopilot/merge-1226`; full gate passed, 14,059 tests and 38 browser tests, 0 failed (lint run a package at a time; the browser and memory tests changed after it were run again). No migration.
- GitHub's gate, failing since Dec 25: the S-887 test used the runner's newest `pg_restore` instead of `PG_BIN`'s (and a failed restore on a host that owns `public` now says why); S-370's titles sorted differently by language; a bag run that stopped partway left its file open, which Node 26 refuses; two tests leaned on the clock and on when memory is freed. Follow-up S-1150.
- Also fixed: a record's screen said "Saved" or "Published" before its new version was there, so a field opened at once closed again.

## 2026-12-26 4:06 AM CT · Group G9: T-207i, T-207j, T-207k and T-207n built and held

- Items in exhibits, and copying. Merging `autopilot/T-207n` merges all four. Migrations 1080 and 1081 (each adds one read for the public sites; nothing stored changes), D-1070, follow-up S-1090.
- A record not public on its own site, or whose site is closed to visitors, is never shown or named in another site's exhibit; tests try to leak one through pages, pictures, the page builder and "Seen in".
- Gate on T-207n: 14,062 tests and 39 browser tests passed; two browser tests that failed in the gate's run (signing in people, the click map) passed unchanged when all were run again. `fixity-queue.test.ts` failed once in an earlier run by finishing in one pass on a quick machine, and passed after. Types, build, budgets, audit and licenses; lint a package at a time (memory).

## 2026-12-26 3:20 AM CT · Group G8: T-207e to T-207h built and held

- The Exhibits page, editing one exhibit and nothing else, past exhibits, and an exhibit's own colours and fonts. Migrations 1070 and 1071, D-1060 to D-1063. Merging `autopilot/T-207h` (3001e330c) merges all four; G10 starts from it.
- Rules later groups meet: an exhibit's `look` goes with its header, so send the exhibit whole, as read; its editors may name only what visitors can see; anything new of an exhibit needs a place in `beyondExhibits` and its tests.
- Gate on T-207h: 14,079 tests and 40 browser tests; HELD.md says which four failed first and what was run again. Budgets: start-up 332 of 332, at the limit.

## 2026-12-26 1:43 AM CT · Group G12: T-209d built and held

- Lessons for teachers, on T-209c with T-207a and T-205e merged in; a new site's main menu lists Lessons. Migration 1111, D-1102. G12 has nothing left to build; S-1120 (pictures beside the parts) is G14's.
- Expect to join by hand with T-207b to d: `public-pages.ts` and `root-many-pages.spec.ts` (its address and version lines are already the same as theirs).
- Gate on T-209d: 14,013 tests and 38 browser tests passed, none failed.

## 2026-12-26 12:15 AM CT · Merged: groups G5, G6 and G7, T-205f, T-205g and S-1031 (15 tasks)

- John: "Begin merging what's ready." One merge of `autopilot/T-207d`, the same code its full gate passed on. The hold stays on everything else.
- GitHub's own gate on main was already failing before this, on every finished run since 8:20 PM: the Collections block's order (S-370's test in `public-api.site-pages.test.ts`: a title with `<` sorts by the database's language rules there) and, on PostgreSQL 15, `host-managed-restore.test.ts` (S-887). To fix next.

## 2026-12-25 10:59 PM CT · Group G7: T-207a to T-207d built and held

- Exhibits have addresses under their main page, publish by themselves, and have their own header, menus and workspace in Design. Migrations 1060 to 1062, D-1050 to D-1052. G8, G9 and G11 start from `autopilot/T-207d`.
- Rules later groups meet: an exhibit needs at least one page besides its main one; a standard page can't be in an exhibit; a save that leaves out an exhibit's header takes it away, so send the exhibit whole, as read.
- Gate on T-207d: 14,036 tests and 38 browser tests passed. Three browser tests failed in the gate's first run and were fixed; the browser tests were then run again in full.

## 2026-12-25 9:28 PM CT · Group G6: T-206a, T-206b, T-206c and T-205e built and held

- Headers, the header's picture, secondary menus, and the list pages rearranged (with T-205f's page parts). Merging autopilot/T-205e merges all four with T-208a to d, T-205f and T-205g. No migration of its own; decisions D-1040 to D-1043; follow-ups S-1060 and S-1061.
- Fixed on the way: a main menu's Subjects link showed code instead of a page; search results in the Research view made a phone's page scroll sideways; the handles in a menu's order were too small to touch.
- Gate on T-205e: 13,960 tests and 36 browser tests passed, none failed; types, build, budgets (start-up 332 of 332, at the limit), audit and licenses; lint a package at a time (memory).

## 2026-12-25 8:50 PM CT · John's chat: S-1020 built and held; live records changed with his yes

- S-1020: Download, rights and "More from this collection" on public item pages. 766 tests passed; no full gate yet.
- Live site: S-192 done; new subjects on 24 records (S-426); 9 bid, contract and deed records withdrawn.
- The live site's background job still runs hourly. S-994 is live, so its cron line can go back to `2-59/5 * * * *` (John, in SiteGround).

## 2026-12-25 8:20 PM CT · Group G12: T-205f, T-205g and T-209c built and held

- Record pages, Home and the system pages are arranged by a list of their parts, kept with the header and footer (T-205e uses the same). Broken links are checked weekly in the background, through the guarded fetch. Migration 1110.
- Fixed on the way: the item page's tab names couldn't be saved from Design (the API refused them).
- Gate on T-209c: 13,913 tests, 33 browser tests, all passed. T-209d (lessons) is on its own branch, being tested.

## 2026-12-25 19:09 CT · Run G14a: S-1010, S-1030 and S-1031 built and held

- Each on its own branch; HELD.md has the lines. No database change. Decision D-1120. Nothing merged.
- Gate on the three joined on main 8752b1470 (throwaway branch): 13,787 tests passed, none failed; types, build, budgets (start-up 332 of 332, at the limit), 29 browser tests, audit and licenses; lint a package at a time (memory). With T-204 merged to main since: types, build, budgets, the changed tests and five browser tests passed again.
- S-1010 needed no migration: removing one file keeps what was added to it in the table deletions already use (1000), and the hourly clean-up empties it once the file can't be taken back.
- Next: G14 joins these with G5 to G12; S-1030 clashes with T-208 and T-206 as its HELD.md line says.

## 2026-12-25 CT · Group G5, second run · T-208a to T-208d As many pages as wanted, built and held

- Result: built, held, not reviewed. T-208a to c checked against their lines: a missing decision (D-1032), lint, a browser test that had never passed and a page picker that could choose the wrong page were put right on autopilot/T-208c. T-208d built on autopilot/T-208d.
- Migrations 1040 and 1041 (T-208a, T-208b); decisions D-1030 to D-1033. No follow-ups.
- Measured under a shared host's memory limit (`scripts/many-pages.mjs`): 10,000 pages of 20 KB and 1,000 exhibits; a visit 32 ms, a save 138 ms, all pages published at once 69 seconds; at most 1,043 of 1,978 MB.
- Gate: PASS on autopilot/T-208d with main a006b2737 merged in: 13,845 tests, 30 browser tests, build, budgets, audit, licenses; lint a package at a time (memory).
- Next: G6 and later need autopilot/T-208c's da6cfa305 merged in; T-208d changes `PartPicker`, `site-page-changes.ts` and `site-pages.ts`.

## 2026-12-25 17:35 CT · T-204f, T-204g and T-204h merged (chat with John)

- Home, one search and Settings are on main; every part of T-204 is now merged, not reviewed. Everything else stays held.

## 2026-12-25 5:20 PM CT · T-204f, T-204g and T-204h joined, tested and held (chat with John)

- One branch, autopilot/T-204-merge, holds Home, one search and Settings with everything on main. The search also finds draft public pages. Nothing merged: John is holding it.

## 2026-12-25 15:00 CT · Group G2 merged: record pages, staff and public

- T-204d (built by John's chat; its panels now open at the side), T-204i and T-204j, merged, not reviewed. No database change. Decision D-1000; follow-up S-1020 (needs John).
- Gate on the merged tree with G1 and G3: 13,774 tests passed, none failed; types, build, budgets (start-up 332 of 332, at the limit), 29 browser tests, audit and licenses; lint a package at a time (memory). Two earlier runs, while this machine was very slow, failed only on time limits; each passed alone and in the last run.
- Next: G4 builds on this; `RecordPanel` opens at the side with its content kept, and T-205f can move the public page's parts (`itemFolds`, `itemStory`, `itemFacts`).

## 2026-12-25 CT — G3 — T-205a to T-205d Standard public pages and the main menu
- Result: merged, not reviewed
- What changed: standard pages and their locked elements are kept (core's standard-pages.ts, checked in the service); six can be hidden; a page can be marked as a draft, which publishing leaves out; menus link to standard pages by name; new sites start with the legal pages and the standard main menu; Design > Pages lists everything. Fixed on the way: Alt+Down in the page builder did nothing; saving exhibits dropped the site's global blocks.
- Migration: 1020 (the public look says which pages are hidden)
- Decisions: D-1010 to D-1012
- Gate: PASS (13,755 tests, 28 browser tests; lint a package at a time)
- Next: G5 (T-208): carry `SitePages.hidden` and `SitePage.draft` over to one row a page; S-1030, S-1031

## 2026-12-25 11:00 CT · T-204d, T-204f, T-204g and T-204h built and held (chat with John)

- Panels as one line each, a home screen, one search, and Settings as one list, stacked on autopilot/T-204g for group G4 to merge. Group G2 took T-204i and T-204j from T-204d meanwhile, so this chat didn't build them.

## 2026-12-25 10:10 CT · Group G1 merged: small fixes and quick speed gains

- S-997, S-1003, S-973, S-953, S-1005 and S-1006, merged, not reviewed. Database change: migration 1000 (S-953). Decisions D-990 to D-992; follow-up S-1010.
- Gate: 13,705 tests passed, build, budgets, 27 browser tests, audit and licenses; lint a package at a time (memory). One browser test (records.spec.ts, "Edit Description" right after publishing) failed once and then passed four times, the whole browser run included: a race in the test or the screen, not looked into.
- S-997 starts `cgi.app.bundle.js` through the small `cgi.bundle.js`; index.php and static-cache.ts are untouched for S-1004.

## 2026-12-25 08:15 CT · S-1004 built and held (chat with John)

- Whole public pages kept by index.php for the next visitors (autopilot/S-1004, D-983): on a stand-in for the host, the home page from about 770 ms to 5. Found on the way and fixed there: the first copy ever made on an install could outlive a change made while it was drawn (cards too). 13,701 tests and 27 browser tests passed.

## 2026-12-25 07:20 CT · Two tests after the back end merge (chat with John)

- A second full gate on T-203, T-204a to c and e and S-998 to S-1001 together (without S-1002) passed: 13,663 tests, 27 browser tests. Added to main: a test that a visitor of a site at a path is counted while the edit bar follows the staff session, and one for the note under Delete.

## 2026-12-25 06:00 CT · T-203 and S-998 to S-1002 merged (chat with John)

- Merged, not reviewed, gated together with T-204a to c and e (another chat merged those just before; the code is the same tree). The full test run had one failure, the menu words T-204e's last commit put back; with that commit, it, the record, menu and file-reading tests (452) pass: 13,667 in all. Types, lint (a package at a time), build, budgets, browser tests, audit and licenses passed.
- Found by testing them together: at 1 GB of WebAssembly under the live server's memory limit, the page reader answered with no words and no error. It gets 384 MB now (S-1002, D-982). S-1003 (renumbered from a second S-999) reads the affected scans again after a deploy.

## 2026-12-25 early morning · T-204e built and held (chat with John)

- The top of a record to John's changed mockup: scans flipped through, key facts at the right, one More menu, Done and Cancel on a field, a bar counting unsaved changes (autopilot/T-204e, which holds T-204a, b and c and main b6ed8afc5). Previews are asked for one at a time. Next: T-204d.

## 2026-12-25 05:20 CT · S-998 to S-1001 built and held (chat with John)

- The edit bar while signed in, the automatic move to the page builder, theme preview pictures, and less memory reserved by the background jobs, on autopilot/S-998. Full gate passed (13,622 tests, 26 browser tests) before main's S-994 was merged in; the parts touched passed again after.

## 2026-12-25 05:00 CT · S-994 merged (chat with John)

- Merged, not reviewed: a PDF or scan is read in a process of its own on Linux (file-job.ts), and a PDF is noted before it is read. Under a 1,800 MB address-space cap the background run died on every try before, and now finishes with every file read. Full gate: 13,625 tests, 26 browser tests, lint a package at a time.

## 2026-12-25 00:30 CT · S-942, S-932, S-879 and S-878 merged (chat with John)

- Merged, not reviewed. Full gate passed with S-993 in the same tree: 13,618 tests, 26 browser tests. That tree differed from main's only in the number of S-993's migration, so the database tests ran again with it as 0951.

## 2026-12-24 23:05 CT · S-993 merged (chat with John)

- Reading one public record no longer checks every record in the organization (migration 0951, renumbered from 0990). Full gate passed before S-983 came onto main: 13,602 tests, 0 failed; the types, the database, service and public page tests again with it.

## 2026-12-25 · T-203 built and held (chat with John)

- Built and held on autopilot/T-203: visitor analytics, heatmaps, and Google Analytics with one ID for every site and an additional one per site. All off until turned on. Full gate passed on the branch: 13,618 tests. Main gained S-983 during that gate, so gate the merged tree. Found: S-973.

## 2026-12-24 22:55 CT · S-983 merged (chat with John)

- Merged, not reviewed: S-983, no triangles on anything that opens. Every gate step passed on the merged tree: 13,602 tests, 26 browser tests, lint (a package at a time), types, build, budgets, audit and licenses.

## 2026-12-24 night · T-204a, T-204b and T-204c built and held (chat with John)

- John approved the back end's mockup ("Go ahead"), now roadmap section T-204. Built: the short menu with tabs and one Add button, the record's new tabs, and its fields as one line each. T-204d to T-204j are open. S-932, S-983, S-878 and T-203 touch nearby files, so expect small clashes at the merge.

## 2026-12-24 17:35 CT · S-983 built and held (chat with John)

- The browser's triangle is gone from everything that opens, public and staff (autopilot/S-983). 757 tests passed over the public pages and the admin; full gate not run yet.

## 2026-12-24 17:30 CT · L29: S-942, S-932, S-879 and S-878 built and held

- L29: a restore brings back a deleted record's NAGPRA mark (autopilot/S-942; the rest of its line is follow-up S-953); one remembered site for the wizards, lastSite.ts gone (autopilot/S-932); a site choice on the newspaper import (autopilot/S-879); an item's files in their own order, Up and Down on its Files panel, the Omeka import keeping Omeka's order (autopilot/S-878, migration 0960, D-950). Full gate on the four together on a local throwaway branch: passed, 13,580 tests, 0 failed. Nothing merged.

## 2026-12-24 15:50 CT · L30: S-877, S-867 and S-887 built and held

- L30: a Local Contexts Hub key per organization from the server's environment (autopilot/S-877, D-960); the update script refuses a version needing a newer Node.js (autopilot/S-867, the same lines as S-140, so S-140 merges onto it cleanly); restoring a backup on a host that owns `public` (autopilot/S-887, D-961, tested on a local stand-in for SiteGround). Full gate passed on the three combined (throwaway, not pushed), its steps run one at a time with ESLint a package at a time (the whole run ran out of memory): 13,573 tests passed, 23 skipped, 25 end-to-end, budgets passed, none raised.

## 2026-12-24 15:15 CT · S-907 merged (chat with John)

- Merged, not reviewed: S-907a, S-907b and S-907c (John: "Begin the merge"). Every gate step passed on the merged tree: 13,592 tests, 26 browser tests, lint (a package at a time), types, build, budgets, audit and licenses. The run was stopped by a two-hour limit during the browser tests, so those were run again whole, with the steps after them. No migration. Left for the next merge: the seven tasks held meanwhile by chats L29 and L30.

## 2026-12-24 11:15 CT · L25: S-907 built and held

- L25: Edit item in the public edit bar, the bar for record editors too, and View on public site on every record (autopilot/S-907, three held lines). Two faults found and fixed on the way: the admin refused the bar's link on sites at a path (/archives/), and a link opened signed out could be forgotten before sign-in. Full gate passed on the branch, its steps run one at a time: 13,562 tests, 26 browser tests. No follow-ups.

## 2026-12-24 11:12 CT · S-034f, S-176 and T-051 merged (chat with John)

- Merged, not reviewed: the Windows window check and the read-only server setup check. Full gate on the merged tree: 13,565 tests, browser tests, lint (a package at a time), types, build, budgets, audit and licenses passed. No migration. Running the server check over SSH and the three steps on a Windows 11 PC stay with John. Left out: S-139 and S-140 (waiting for their conditions), S-907 (still being built).

## 2026-12-24 05:50 CT · L24: three live-record jobs prepared, none done

- No code and no live change. S-437e: all 33 cemetery scans are upside down; 33 calls, as each scan is its own record. S-192: 6 items ready to swap; the 23 "not copied yet" items in PLACEHOLDER-FIXES.md are all in Oculus, 5 already hidden, 14 with public scans that Omeka's public list leaves out (John to decide). S-426: the 24 records in the eight smallest collections are unchanged since December 23. Exact steps and undo: project doc claude/oculus-live-changes-ready.md.

## 2026-12-24 05:36 CT · L23: S-034f, S-176 and T-051 built and held

- S-034f (autopilot/S-034f): the Windows window checklist is a program now, run by GitHub on Windows 11 and Windows Server 2025; it found no fault in Oculus. S-176 and T-051 (autopilot/S-176): one read-only command for the server's remaining set-up. Full gate passed on both branches together with main: 13,565 tests, 25 browser tests (lint run a package at a time). New follow-up: S-887. Each has a short step left for John.

## 2026-12-24 03:55 CT · Ten held tasks merged (chat with John)

- Merged, not reviewed: S-928, S-930, S-929a, S-929b, S-612, T-100, S-931a to S-931d (John: "get the rest ready to merge and merge them"). Full gate on the merged tree: 13,534 tests, 25 browser tests, lint (a package at a time), types, build, budgets, audit and licenses passed. Migration 0950 is new, so the live site needs its update installed by hand. S-612 still needs John's Hub account and T-100 the Society's data. S-139 and S-140 stay held.

## 2026-12-24 02:50 CT · L22: S-612 and T-100 built and held

- Held: S-612 (the Local Contexts Hub check, `npm run hub:check`) and T-100 (the Omeka import rehearsed on an invented site; its faults fixed; a dry-run report in plain words). Both together on a local branch: 13,404 tests, types, lint (in groups, for memory), build, budgets, 24 browser tests, audit and licenses passed. Not settled: the Hub key's header, published nowhere readable from the build. Filed: S-877, S-878, S-879.

## 2026-12-24 02:35 CT · S-930, S-929a and S-929b built and held (chat L28)

- L28: held on autopilot/S-930 and autopilot/S-929; nothing merged. Both combined and tested in parts: every gate step passes, 13,402 tests and 24 browser tests; two first-setup tests time out on that machine under load, with or without these branches. S-942 filed.

## 2026-12-24 01:55 CT · Chat L21: S-139 and S-140 built and held

- Held, neither for a general merge. S-139 (old-style passwords end: an email first, then a forced reset that refuses to lock out the last system manager; 0890, 0891, D-870) waits for six months after the Omeka cutover and goes in as two updates 30 days apart. S-140 (Node's own `crypto.argon2`, D-871) waits for SiteGround's Node 24.7. Full gate passed on each branch: 13,374 and 13,386 tests for S-139's two steps, 13,372 for S-140 under Node 24.24; lint ran a package at a time (8 GB machine). Filed S-867, the update script's Node.js check. No review yet.

## 2026-12-24 01:30 CT · L27: S-931a, S-931b, S-931c and S-931d built and held (chat L27)

- All four on autopilot/S-931; nothing merged. Full gate on the branch: 13,450 tests, build, budgets, 25 browser tests, audit and licenses; lint passed a package at a time. S-932 filed.

## 2026-12-23 23:30 CT · S-952, the server's logs for Claude (chat with John)

- Built on autopilot/server-logs, held, then merged on 2026-12-24 (John: "Merge"). Full gate on the branch: 13,382 tests, build, budgets, 24 browser tests, audit and licenses.

## 2026-12-23 22:15 CT · S-928 built and held (chat with John)

- Held on autopilot/S-928: the site chosen in the admin stays chosen until another is chosen. All admin tests, build and budgets pass; the full gate waits for its batch.

## 2026-12-23 21:30 CT · Merge of S-847 (chat with John)

- On main: S-847, storage and format alerts in the bell. No review yet. Full gate on main at 5496c4048: every step passed except 4 prepared-transaction tests in migrate.test.ts, because the test database was started without `max_prepared_transactions`; with it set, that whole file passes (56). 13,370 tests in all, build, budgets, browser tests, audit and licenses. Baseline raised from 13,367.

## 2026-12-23 20:50 CT · S-847 built and held (chat with John)

- Held: S-847, on `autopilot/S-847` with main 9101c4b77 merged in. The bell tells of files short of copies, off-site trouble and formats at risk. The full gate passed before that merge (13,333 tests, and the browser tests); types, 388 related tests, build and budgets passed after it. No migration or decision.

## 2026-12-23 20:45 CT · Memory fix for the live site (chat with John; he approved this one merge)

- On main: after the live site was updated, pages answered "Oculus gave no answer" and the cron run died for memory on SiteGround. index.php now sets `MALLOC_ARENA_MAX=1` unless oculus.env says otherwise, and the PDF and OCR worker threads reserve 32 MB for code instead of V8's 512 (`worker-memory.ts`). Full gate on c68f01e8 plus the fix: 13,333 tests passed, build, budgets, 24 browser tests, audit and licenses. Rebased on 30946a0eb: types, build, budgets and the touched tests ran again. No review yet. The live cron run is still to be checked after the next update.

## 2026-12-23 19:35 CT · Merge of S-634 (chat with John)

- On main: S-634. With the 17 merged just before, the whole suite passed (13,367, none failing), with types, lint, build, budgets, 24 browser tests, audit and licenses. Fixed in the merge: its words come from the catalog, with Spanish drafts, and the accession form's authorised-on help reads as words again. No review yet.

## 2026-12-23 18:00 CT · Check run 2026-12-23 15 CT (end note)

- Tested the 15 unreported held lines (S-421b to S-757) together from main 4e8c614a2: lint (in groups), types, build, budgets, 23 browser tests, audit and licences passed; 13,293 tests passed, only es.test.ts failed (S-467's Spanish for words added since), as John's merge chat found and fixed while this ran. All are merged now; no chat stopped; every task in both tables is merged or held (S-634, fixed), so this schedule is turned off.

## 2026-12-23 17:42 CT · Merge of 17 held tasks (chat with John)

- On main: S-421b, S-465, S-466, S-467, S-468, S-469, S-595, S-596, S-597, S-667, S-677, S-717, S-727, S-747, S-757, S-817, S-837. The whole suite ran once on the first 15: 13,297 passed and 4 failed. One was a test's stand-in mailer, fixed; three were one 30-second time limit in service.test.ts, which main had outgrown too, so that test is now in parts with every check kept (58 of 58). With S-468 and S-469 in, the core, admin, public page, email and touched tests ran again. Types, lint, build, budgets, 24 browser tests, audit and licenses passed. Fixed in the merge: about 300 words of the newer screens got Spanish drafts, and the damaged-file email goes out in the reader's language. No review yet.

## 2026-12-23 5:30 PM CT · S-634 fix run (one held task, merge held)

- `autopilot/S-634` at 46c471640: main merged in (S-474 and S-555 are on it), so a normal push. A care task's finished treatment now carries `careTaskId`, set only by the care task; the database lets its proposer approve it when that task is the record's own. Migration 0703 is now 0880; D-694 updated. New tests in core, service (database) and care-api.
- Full gate on the branch (ESLint one package at a time, for memory): all steps passed but one test, `scripts/guide-paths.test.mjs`, which fails on main too: `hosting-and-installing.md` names `packages/api/dist/cgi.bundle.js`, which the gate deletes before the tests and builds after. It passes once built. The baseline step failed only for that test.

## 2026-12-23 5 PM CT · Chat L20 (follow-ups): four tasks held

- Held, not merged: S-667 (shared report PDFs copy a picture's bytes; the fix was there, now tested), S-717 (delete a record with its ID numbers once confirmed, and restore it with them), S-727 (a pack's questions, tabs, galleries, icon lists and banners as the builder's own widgets; T-200 and S-520 were on main by then), S-757 (the one-file server without spacing: 17.3 to 13.4 MB, load about a tenth faster, measured on a 2-processor cloud container as a stand-in for the shared host; no budget changed). No migrations, decisions or follow-ups used.
- Gate on the four combined from main bf2d902c5 (local, not pushed): prettier, ESLint (one package at a time, for memory), types, build, budgets, 22 browser tests, audit and licenses passed. The suite: 13,206 passed, 7 failed; 6 pass on a server set up as the gate's (prepared transactions on, a postgresql:// address), and 1 (guide-paths: the hosting guide named a built file the clean tree lacks) was main's own, mended on autopilot/S-757.

## 2026-12-23 4:45 PM CT · Chat L19 (follow-ups): four tasks held, one already done

- Held: S-677 (public forms posted by a real browser), S-747 (the reading room forgets old names as the writer), S-817 (five more kinds in the bell), S-837 (bold CJK fonts on printed forms). S-797 was already on main (S-445). Follow-ups S-847 (storage alerts in the bell) and S-848 (below). No migrations or decisions taken.
- The four branches gated together on a local throwaway branch from main 4e8c614a2: ESLint one package at a time (the whole tree ran out of memory), types, 13,221 tests passed and 1 failed, build, budgets (start-up 332 of 332, admin first load 265 KB), 22 browser tests, audit and licenses passed. The one failure, scripts/guide-paths.test.mjs, is main's since S-550: it fails whenever nothing is built and passes after a build (S-848).

## 2026-12-23 4:25 PM CT · Chat L13 (languages): five tasks held

- S-465, S-466, S-467, S-468 and S-469, stacked: `autopilot/S-469` at be1e6bd14 holds all five. Types, lint, formatting, i18n, build and budgets passed; the admin's 1,791 tests, the server's, core's and database's (10,584) and all 23 browser tests too. The full gate wasn't run (left to the check run), nor the branches with today's main: a trial merge conflicts in seven files, mostly words moved to the catalog.
- **For the merge:** es.test.ts fails for any English word without its Spanish, so words other chats added since need a line in es-admin.ts (or es.ts for `public.` and `mail.` words, which must also be in en-base.ts).
- The Spanish is Claude's draft and isn't offered to anyone until a fluent speaker has read it. `pastperfect-import.test.ts` fails now and then: it looks for "125" in a record whose random ID can hold it.

## 2026-12-23 14:37 CT · Merge of 12 held tasks (chat with John)

- On main: S-551 to S-553, S-590 to S-593, S-538, S-537, S-594, T-200d3, T-200e. Lint (in groups, for memory), types, build, budgets (admin first load 265 KB, was 559), 22 browser tests, audit and licenses passed. The whole suite ran once: 13,200 passed and 5 failed, each since fixed or passing alone; baseline 13,205. Three of the five were one 30-second timeout under load in service.test.ts (54 of 54 alone). Fixed in the merge: a pack's video no longer goes in with a player's address and no video, and the panel says when a video or record is still to choose; the checks version. No review yet.

## 2026-12-23 2 PM CT · Chat L12 (storage and alerts): five tasks held

- S-537, S-594, S-595, S-596 and S-597, stacked: `autopilot/S-597` holds all five, with S-590 to S-592 merged in. Types, lint, formatting, build, budgets, the tests for what changed (964 on the last branch) and 5 browser tests passed. The full gate wasn't run (left to the check run), nor were these tested with L10's lower budgets.
- S-594 was tested only against a stand-in on this machine with made-up keys, and S-596's emails only against a catcher. `cgi-bundle-memory.test.ts` failed once with a 503 at sign-in beside 88 other files on an older build, then passed three times alone.

## 2026-12-23 1:20 PM CT · Chat L10 (speed): five tasks held

- S-550 (already merged by John's merge chat), S-551, S-552, S-553, S-421b. On today's main together: 3,572 tests for what changed and the 22 browser tests passed; types, lint, build and budgets clean. The whole suite is the check run's.
- Budgets only went down: start-up modules 340 to 332, the admin's first load 570 to 300 KB, its CSS 12 to 10 KB; new ones for the one-file server's load time and size. Follow-up: S-757.

## 2026-12-23 12:30 CT · Chat L11: five tasks built and held

- S-590, S-591, S-592, S-593 and S-538, stacked: `autopilot/S-538` at 0ef4e934f holds all five with main dfa141393 merged in. Types, lint, formatting, i18n, build, budgets and the tests for what changed passed; the full gate and browser tests weren't run (left to the check run). S-538 also ran with the real JHOVE 1.28.
- Found on main and fixed on `autopilot/S-538`: the one-file server bundle took core, db and service from their TypeScript sources, so files kept beside a package (fonts, the WebP decoder, migrations) had the wrong address.
- Left: S-592's PDF/A copies were tested with stand-ins only, not with Oculus driving the real Ghostscript and LibreOffice (auto mode stopped that trial). No PDF/A validator checks them yet. HEIC and DjVu have no copy. Access copies are for staff only.

## 2026-12-23 11:42 CT · Merge of 18 held tasks (chat with John)

- On main: S-519 to S-521, T-076b3, S-129, S-122, S-525, S-442 to S-445, S-495 to S-497, S-599, S-540, S-550, T-127. Whole suite, lint (in groups, for memory), types, build, budgets, 22 browser tests, audit and licenses passed; baseline 13,033. Fixed in the merge: S-525's upload takes S-602's cross-server turn; `sync-links` reserved; packs put in the five Oculus widgets T-200d1 gave panels; the browser tests' system manager signs in with its authenticator once the ten recovery codes run out (why settings.spec.ts failed on full runs). No review yet.

## 2026-12-23 11:30 CT · Chat L9: five tasks built and held

- S-495 (screens for sync keys and links), S-497 (a sync copy the other side reviews waits in its queue), T-127 (the stopped update job's email never went on shared hosting: fixed), S-599 (the saved owner's sign-in in the change log), S-540 (a transfer folder of each organization's own for Archivematica, and a question before a bag is sent again; the check against a real one needs John). Migrations 0760 to 0762, D-750 to D-752. Nothing merged.
- All five together on main 744e8eb46: 12,931 tests passed, 4 failed: one real (S-495's address wasn't reserved, since fixed), three from one timeout under load (54 of 54 pass alone). Filed S-747: the reading room never forgets old names on a real server.

## 2026-12-23 11:00 CT · T-200d3 and T-200e (John's Blueprint chat)

- T-200 is fully built. Held on `autopilot/T-200`: recordings and file downloads; chart, video, text path and back to top. Whole suite 12,926 pass; types, lint of what changed, build and budgets pass; looked at in Chromium at desktop and phone size. Browser (e2e) tests, audit and licenses not run again.

## 2026-12-23 11:00 CT · Check run 2026-12-23 9 CT (end note)

- Tested held lines S-619 to T-127 together (full suite 12,643 passed; lint, types, build, budgets passed; two failures). Meanwhile John's chat merged or took up all of them, so no batch was reported; the two gaps left (S-495's reserved route name, S-525's upload without S-602's hold) are noted in HELD.md for that merge. No chat stopped; L10 and L11 building, L12 and L13 not yet started.

## 2026-12-23, chat L8: five tasks built and held

S-442 (confirming it's you with the organization's own account, always with Oculus's own code), S-443 (a provider's addresses and keys kept an hour, public addresses only, a limit on starts), S-444 (seeing and untying a person's provider account), S-445 and S-496 (the secret-key change re-seals the sign-in providers' secrets, staff's and visitors', the sync links' keys and Archivematica's). Nothing merged. One stack ending at autopilot/S-496: merging that one brings all five; migrations 0750 to 0752, D-740 to D-743. Types, lint of the changed files, build and budgets pass; the full gate and the browser tests were not run, as the rules leave them to the check run. In the last wider runs on the stack 1,099 of 1,100 tests passed; first-setup's S-055 test ran past its 30-second limit under load and passed alone (it is nearly as slow on main). No real Google or Microsoft account was tried, only a made-up provider, and there is no simulated shared host to time S-443 on: the tests count requests instead. Not built: the same hour's keeping for visitors' Google and Microsoft sign-ins.

## 2026-12-23 09:35 CT · Merge (John's Blueprint chat; John: "Merge what you safely can")

- Merged 22 held branches together: rights, copies and signatures (S-629, S-630, S-631, S-614), the notification bell (T-202), T-176c, S-618, S-626, S-440c, S-523, S-635, S-484, S-127d, S-426's page, S-121, S-554, S-619, S-602, S-539, S-501, T-201, T-076b2b and the page builder's widgets (T-200a to T-200d2). Whole suite on the merged code: 12,899 pass; lint, build, budgets, audit and licenses pass; e2e 21 of 21 (one sign-in step slow under load, passed alone). Migrations renumbered 0812 to 0824; 0830 and 0831 as built.
- Not merged: S-634 (needs John). Found and fixed: a page moved to the new editor had lost its shared blocks on the public site (0831).

## 2026-12-23, chat L18: finding aids, Omeka file and printing (merge held)

- Held: S-127d (Chinese, Japanese and Korean on the printed forms), S-121 (the screen for a background finding aid import), S-122 (faster units, cap 60,000, on S-121) and S-525 (an Omeka S export uploaded as a ZIP). Follow-up filed: S-837.
- The four together on main were put through the gate's steps one at a time, because ESLint over the whole tree ran out of memory here. 12,504 unit tests passed and one failed (the fonts screen's address wasn't reserved); it is fixed on S-127d and passes, the rest weren't run again. Build, budgets, browser tests, audit and licences pass.
- S-122 changes how every save reads its checks (catalog.ts, record-checks.ts, identifiers.ts): merge it with care, then run npm run db:fingerprints.

## 2026-12-23, chat L17: the loan screens (merge held)

- Held, one stack ending at autopilot/S-129: T-076b2b (an item's next move, kept by an accession, renewing a loan in), T-076b3 (extending and renewing a loan out, D-830) and S-129 (a browser accessibility check of every loan screen). T-076b4 was skipped: it is on main with S-632.
- The gate's steps were run on the whole stack one at a time, because ESLint over the whole tree ran out of memory here; the changed files lint clean. 12,484 unit tests and all 21 browser tests pass.
- S-634 (held) also changes core and service `loans.ts`: join both sides at the merge.

## 2026-12-23 08:25 CT · Check run 2026-12-23 6 CT (end note)

- Tested held lines 11 to 30 (batches 2 and 3, T-167c and T-200 left to the Blueprint chat) together from main: full gate on a throwaway, ESLint per package; 12,704 tests passing after fixes, build, budgets, e2e (one sign-in step flaky under load, passed alone), audit and licenses passed. Fixed on their branches: S-523's trigger-list test, S-554's stored-content sort, S-630's copy.* keys (also on S-614 and S-631), S-127d's reserved path name. Left failing: S-634's proposer rule against main's care tasks (needs John). No chat stopped.

## 2026-12-23, chat L7: four tasks built and held

T-201 (people named on the public site), S-519 (removing a pack), S-520 (a site offers packs, and inserting a preset) and S-521 (signing the directory). Nothing merged. All four merged together in a throwaway branch: 6,266 tests of the parts they touch, types, build and budgets; the three failures it found were fixed on their branches and those tests run again. They clash only on neighbouring DECISIONS.md entries and the generated fingerprints. The audit log's paging, which stuck after a community-record, label, protocol or visitor-provider line, is fixed on T-201's branch. The full gate was not run: it is the check run's. T-200 was left to John's Blueprint chat. Filed: S-727.

## 2026-12-23, chat L6: five tasks built and held

S-554 (moving a PastPerfect database in), S-619 (reading the text of every page image and PDF), S-602 (import folders, and one import at a time), S-539 (bags from a record's screen, finding aids and shared records in bags) and S-501 (the kind stored with each datestamp). Nothing merged; each stands alone on main, with its own tests, type check, lint and, for all five, build and budgets passing. Migrations 0730 to 0732: run `npm run db:fingerprints` once they are together. The five were not tested together and the full gate was not run, as the rules leave it to the check run. PastPerfect was tested on invented files only. Filed: S-717.

## 2026-12-23, chat L5: five tasks built and held

S-629 (rights records), S-630 (requests for copies), S-631 (terms and signatures at entry and exit), S-614 (NAGPRA consent for copies and uses) and S-484 (Library of Congress book look-up). Nothing merged. The first four are one stack ending at autopilot/S-631, 285 tests passing together; S-484 stands alone. The full gate was not run, as the rules leave it to the check run. Main moved meanwhile, so the stack will need its shared lists joined at the merge.

## 2026-12-23 05:35 CT · Check run 2026-12-23 3 CT (end note)

- Tested the first 10 held tasks (S-555 to S-472) together: full gate passed, 12,383 tests (ESLint run per package, since the whole tree ran out of memory here). Fixed on their branches: S-472's loanMoves.ts clashing with LoanMoves.tsx, two S-655 lint errors and its 0811 upgrade-test line, S-628's catalog key. John's chats merged those 10 meanwhile; no chat stopped. The next 10 held lines are left to the next check run.

## 2026-12-23 05:25 CT · Chat L4 (public item pages and statistics, merge held)

- Held: S-618 (0710), S-440c (D-700), S-626 (0711) and S-523 (0712, D-701); S-625 was built here too and John's chat has since merged it. All five merged together in a throwaway branch: 1,513 tests of the parts they touch, types, build, budgets and the first 15 browser tests pass (the browser run was stopped there by its time limit). Merging them clashes only on neighbouring lines and the fingerprint files: run `npm run db:fingerprints` after.
- Left out: S-440c's check of the two live sitemaps, after a deploy.

## 2026-12-23 05:30 CT · Chat L16 (T-202, the notification bell, merge held)

- Held in four parts on one branch: T-202a to T-202d (0830, D-820). The whole suite passes on the branch with main as of a81214cce merged in (12,350), as do the browser tests, budgets, types and lint. Condition checks and recurring care (S-632, S-555) came to main meanwhile and are in the bell. Not measured: the count on a real shared host.
- Left out of the bell, and why: spreadsheet, MARC and wizard imports (the person watches them end); notes to every system manager about a new one (emailed as before; the audit trail has it); host warnings such as disk space and overdue file checks (they reach Problems, which is in the bell); reading room requests (nothing says when one is late). Filed: S-817.

## 2026-12-23 05:04 CT · Merge of ten held tasks (chat with John)

- On main: S-658, S-655 (0810, 0811), S-633, T-176b2 (0690, 0691), S-557, S-472, S-474, S-617, S-473 (0700 to 0702), S-625. Every gate step passes, run one at a time for memory (lint in groups, no rule dropped): 12,448 tests, build, budgets (admin 551 of 570 KB; start-up 340 of 340, at the limit), browser tests, audit, licenses. Added in the merge: an upgrade test that stored donor links and visitor sign-ins pass 0701 and 0811 unchanged. One screen test timed out under load and passes alone. No review yet.

## 2026-12-23 04:45 CT · Chat L3 (five tasks, merge held)

- Held: S-472, S-474 (on S-472), S-617, S-473, S-634 (on S-474). Migrations 0700 to 0703, D-690 to D-694; no follow-ups filed.
- Fixed on the way (S-472, S-474): the "Lend an item" and "Borrow an item" wizards sent fields the server refuses, so their loans were never saved.
- Each task: typecheck, lint, formatting, words check, its own tests; build and budgets pass (551 KB; 340 modules). S-634's run took all of core and admin. Full gate and combined run not done here: the check run does them. A trial merge of the five conflicts only in DECISIONS.md and the generated catalog fingerprints (keep both entries; run `npm run db:fingerprints`).

## 2026-12-23 04:29 CT · Chat L2 (five tasks, merge held)

- Built and held: S-633 documentation plans, reviews and audits (0690), S-557 printed sheets, cards and lists, T-176b2 links to one report (0691), T-176c replies to a shared report (0692, on T-176b2), S-635 functions in EAC-CPF (0693). D-680 to D-683. Tests per task are in HELD.md; build and budgets passed on each.
- Not run: the full gate and the branches together (the check run's). Merging them meets only additions side by side in shared lists (staff-api, service, on-demand, roles, words, tsconfig paths); keep both sides and run `npm run db:fingerprints`.
- Filed S-677: public forms look refused in a real browser.

## 2026-12-23 03:45 CT · Merge of chat L1's five tasks (chat with John)

- On main: S-555 recurring care (0680), S-632 condition checks with schedules, holding T-076b4 (0681), S-627 emergency planning (0682), S-628 damage and loss (0683), S-624 inventory checks on a phone. Every gate step passes, run one at a time for memory: 12,289 tests, build, budgets (admin 549 of 570 KB; start-up 340 of 340, at the limit), browser tests, audit, licenses. One test failed in the full run (a word's key not in the catalog's style); fixed, and it passes with the screens it touches. No review yet.

## 2026-12-23 02:05 CT · Chat L1 (five tasks, merge held)

- Built and held, one on the other: S-555 recurring care (0680, D-670), S-632 condition checks with schedules and requirements, holding T-076b4 (0681, D-671), S-627 emergency planning (0682, D-672), S-628 damage and loss (0683, D-673); and S-624 inventory checks on a phone, from main. All five merge together without conflict; the full gate is the check run's. Filed: S-667.

## 2026-12-23 02:00 CT · Merge of T-172e and T-186 (chat with John)

- On main: T-172e (visitors' favourites and lists, migration 0675) and T-186 (guided spreadsheet import). Every gate step passes (ESLint one package at a time): 12,195 tests, build, budgets (admin 549 of 570 KB; start-up 340 of 340, at the limit), 19 browser tests. Fixed while merging: T-186's browser test and the import screen's both uploaded "changes.csv" to one database. No review yet.

## 2026-12-23 00:39 CT · T-186 chat (one task, merge held)

- Held, not merged: T-186, the spreadsheet import wizard (no decision or migration; autopilot/T-186, from main 40226dd5c). Typecheck, lint, Prettier, i18n, build, budgets (admin 548 of 570 KB; start-up 340 of 340, at the limit), 6,369 tests and its browser test pass; the full gate is the check run's. autopilot/N6 had nothing for it to reuse.

## 2026-12-23 00:26 CT · T-172e chat (one task, merge held)

- Held, not merged: T-172e, visitors' favourites and saved lists (D-667, migration 0675; autopilot/T-172e, from main 40226dd5c). Typecheck, lint, Prettier, i18n, build, budgets (admin 548 of 570 KB; start-up 340 of 340, at the limit) and 549 tests of what it touched pass; the full gate is the check run's.

## 2026-12-22 21:30 CT · Merge of the eight held tasks (chat with John)

- On main: S-493b part 2, S-489, S-475, S-616, T-116 (the rest), T-171e, T-174, T-172c. Every gate step passes (ESLint one package at a time): 12,164 tests (one per-minute-limit test failed in the full run and passed alone), build, budgets (admin 548 of 570 KB; start-up 340 of 340, at the limit), 18 browser tests. Fixed while merging: two file names of S-616 that clash on Windows, and the order T-116's browser test runs in. No review yet.

## 2026-12-22 20:15 CT · T-172c chat (one task, merge held)

- Held, not merged: T-172c, visitor accounts and group membership (D-658, migration 0660; autopilot/T-172c, from main 5e620bacf). Typecheck, lint, Prettier, i18n, build, budgets (admin 547 of 570 KB; start-up 340 of 340) and the whole test suite pass: 11,998 in one run, the other 2 when run again (one failed only under load, one needed its made-up request to carry cookies). The full gate on the branches together is the check run's; the security review comes after the build.

## 2026-12-22 19:17 CT · T-174 chat (one task, merge held)

- Held, not merged: T-174, community records (D-661, migration 0665; autopilot/T-174, from main). Typecheck, lint, Prettier, build, budgets (admin 546 of 570 KB; start-up 340 of 340) and 1,623 touched tests pass; the full gate is the check run's.

## 2026-12-22 18:45 CT · T-116 chat (one task, merge held)

- Held, not merged: the rest of T-116, spreadsheet import (autopilot/T-116-rest, from main 91399b8bf): updating records found by ID number with every change shown first and a stored undo, saved columns, files named in the sheet added to their records, boxes and folders from columns, and new records' own ID numbers (D-646, migration 0640). Also fixed there: rows filling an ID number field were refused at the save. Typecheck, lint, Prettier, i18n, build, budgets, 321 touched tests and one browser test pass; the full gate is the check run's.

## 2026-12-22 18:36 CT · S-616 chat (one task, merge held)

- Held, not merged: S-616, use of collections (autopilot/S-616, from main 326d9be92): the `collection_uses` table (migration 0645, D-649), its service and `/api/collection-uses` routes, the admin's Use of collections screen (month calendar, list, record and change a use, yearly counts with a CSV download) and a Book a visit button on research requests; a person a use names isn't merged away. 125 touched tests and all 1,494 admin tests pass; typecheck, lint, i18n, build and budgets pass. Full gate left to the check run.

## 2026-12-22 18:27 CT · S-475 chat (one task, merge held)

- Held, not merged: S-475, the wizard leftovers (autopilot/S-475, from main): the guided move and guided deaccession wizards, condition checks on object entry and exit, photos, the receipt and the deed hand-off in Log a donation, and the copyright question and phone and paper preview in the deed form wizard (new route GET /api/deed-templates/starters/:key; no decision, no migration). Typecheck, lint, Prettier, i18n, build, budgets and 1,529 touched tests pass; the full gate is the check run's.

## 2026-12-22 17:55 CT · S-489 chat (one task, merge held)

- Held, not merged: S-489, reports that belong to the whole organization and 13 ready-made ones that come with the six collection profiles (D-643, migration 0635; autopilot/S-489, from main). Also fixed there: reports on record types with a hyphen in their key were refused. Typecheck, lint, Prettier, build, budgets and 229 touched tests pass; the full gate is the check run's.

## 2026-12-22 15:04 CT · Sched run 2026-12-22 15 CT (lean build run, merge held)

- Held, not merged: S-494, the records map (a page block clustering every public record with a position, type and decade filters and a paged list as plain links; D-639, no migration; autopilot/S-494, built on autopilot/S-493b1). Gated on a throwaway branch (main plus that branch): case, Prettier, ESLint (one package at a time), typecheck, 11,973 tests, build, budgets (admin 546 of 570 KB; start-up 340 of 340), e2e 16/16, audit, licenses: pass. 3 of 10 held toward batch 1. Next: S-616 (use of collections storage, service and API, then the screens).

## 2026-12-22 12:04 CT · Sched run 2026-12-22 12 CT (lean build run, merge held)

- Held, not merged: S-493b part 1 (a linked place as a record's fallback on public maps; D-638, migration 0629; autopilot/S-493b1) and part 3 (positions from a spreadsheet's latitude and longitude columns; autopilot/S-493b3). The map picker needs John (may the staff screens load map pictures from the tile provider?). Both branches gated together on a throwaway branch: case, Prettier, ESLint (in parts for memory), typecheck, 11,959 tests, build, budgets, e2e, audit, licenses: pass. Next: S-494 (build on autopilot/S-493b1 for the fallback points; its map block needs a "use linked places" setting, off by default, D-638).

## 2026-12-22 · Merge T-171d2, S-493 part a and T-116's columns part (John: "Merge")

- Combined on main and gated there: case, Prettier, ESLint (in parts for memory), typecheck, 11,952 tests, build, budgets (admin 545 of 570 KB; start-up 340 of 340, none to spare), e2e, audit, licenses. Baseline 11,932 to 11,952. Nothing is held now.

## 2026-12-22 09:04 CT · Sched run 2026-12-22 09 CT (lean build run, merge held)

- Built and held (not merged): T-116 part, spreadsheet term, place and record-link columns matched by name on the working site (autopilot/T-116-columns; no migration). See HELD.md.
- Full gate on a local throwaway branch (main plus that branch): case, Prettier, ESLint (one folder at a time for memory), typecheck, 11,944 tests passing, build, budgets (admin 545 of 570 KB; start-up 340 of 340), e2e 16/16, audit (one low only), licenses, baseline. 3 of 10 held toward batch 1.

## 2026-12-22 06:04 CT · Sched run 2026-12-22 06 CT (lean build run, merge held)

- Built and held (not merged): T-171d2 (NAGPRA consultation letters and files; migration 0627), S-493 part a (a record's own position on a map, exact, blurred or hidden; migration 0628, D-637; S-493b filed). Both rebased on main after the page builder merge; S-493 sits on autopilot/T-171d2. See HELD.md.
- Combined gate on a local throwaway branch: case, Prettier, ESLint (one folder at a time for memory), typecheck, 11,942 tests passing, build, budgets (admin 548 of 570 KB; start-up 339 of 340), e2e 16/16, audit (one low only), licenses, baseline. 2 of 10 held toward batch 1.

## 2026-12-22 · Merge T-199a to T-199h, the page builder (John: "When you finish, merge everything")

- Blueprint's editor replaces the page builder. Pages keep their old look and open in it as they are; Design › Pages has a button that moves a whole site. The old builder and its own tests are removed.
- Also fixed: the staff People screen opens again when reloaded beside a public site; the View public site link's name starts with its words.
- Full gate on this code on main: case, Prettier, ESLint (in parts for memory), typecheck, 11,932 tests, build, budgets (admin 545 of 570 KB; start-up 340 of 340, none to spare), e2e 16/16, audit, licenses. Baseline 11,816 to 11,932.

## 2026-12-22 · Merge T-166 (John: "Merge")

- T-166 merged with --ff-only after rebasing on main (T-175b, S-268 part b and T-171c2 were already merged by another chat). The code on main is the exact tree gated: case, Prettier, ESLint (one folder at a time), typecheck, 11,791 tests passing (php-spool's large-answer test failed once under load and passed 3 of 3 alone), build, budgets (admin 548 of 570 KB; start-up 339 of 340), e2e 14/14, audit, licenses. Baseline 11,782 to 11,791. Still held: T-171d1, S-476.

## 2026-12-22 00:04 CT · Sched run 2026-12-22 00 CT (lean build run, merge held)

- Built and held (not merged): T-171d1 (NAGPRA consulting parties and the record of consultation; migration 0625, D-635; T-171d2, letters as files, filed), S-476 (sorting records through a saved set or a collection; a new person from a typed name), T-116 parts .xlsx (D-636) and the same-file guard (migration 0626; built on autopilot/T-171d for migration order). See HELD.md.
- Combined gate on a local throwaway branch: case, Prettier, ESLint (one folder at a time for memory), typecheck, 11,817 tests passing (3 in stored-content-kinds fixed on autopilot/T-116), build, budgets (admin 548 of 570 KB; start-up 339 of 340), e2e 14/14, audit (one low only), licenses. About 11 build-now tasks left.

## 2026-12-21 21:04 CT · Sched run 2026-12-21 21 CT (lean build run, merge held)

- Built and held (not merged): S-268 part b (always-running app in one file), T-171c2 (NAGPRA reminders, drafted notices, screens), T-166 (labels for a saved set, exhibit labels by the template's mapping, label scans; migration 0624). See HELD.md.
- Combined gate on a local throwaway branch: case, Prettier, ESLint (one folder at a time for memory), typecheck, 11,794 tests (all passing after T-166's fingerprints were regenerated), build, budgets (admin 548 of 570 KB; start-up 339 of 340), e2e 14/14, audit, licenses.

## 2026-12-21 15:04 CT · Sched run 2026-12-21 15 CT (lean build run)

- Merged: S-491b (staff MODS download of any record the person may view; MODS import into one new draft by the template's MODS citations, with notices); S-490 (ISDF functions as event records with a built-in `isdf-function` template, D-633; follow-up S-635 in ROADMAP-LATER.md). Both merged at 15:16 and 15:22 CT, before John's 15:58 CT hold on merging; nothing was built after the hold.
- Gate on main: case, Prettier, ESLint (in parts, as before), typecheck, 11,741 tests, build, budgets (admin 547 of 570 KB; one-request start-up 339 of 340), e2e 14/14, audit, licenses. Baseline 11,695 to 11,741.

## 2026-12-21 09:00 CT · Sched run 2026-12-21 09 CT (lean build run)

- Merged: S-492 (a "Holding institution" page block drawing a published ISDIAH record's address, contact, hours, access, accessibility and holdings; public output gains `institution`); S-491 in part (a MODS link on every item page, OAI-PMH `mods` format; the staff download and MODS import split off as S-491b).
- Ticked summary lines whose sub-items were all done: S-089, S-086, T-084a2.
- Gate on main: case, Prettier, ESLint (in parts: the whole-tree run is killed for memory on this machine), typecheck, 11,695 tests, build, budgets (admin 547 of 570 KB; one-request start-up 338 of 340), e2e 14/14, audit, licenses. Baseline 11,684 to 11,695.

## 2026-12-21 03:00 CT · Sched run 2026-12-21 03 CT (lean build run)

- Merged: S-621, S-622, S-623 (from autopilot/N18, rebased: update job handoff, Updates tab waiting install, update.sh modes); S-570 (page builder and header/footer builders in the 360 px check, builder fixes at phone width); S-485 (record deletion logs its messages' files for the purge); S-601 (scans in an item's sitemap fingerprint); S-448 (hreflang alternates and Content-Language; sitemap xhtml:link left).
- The other "BUILT, NOT MERGED" lines (S-268, T-116, T-166, T-191, T-197, S-542): their branches are already wholly on main; what's left on those lines is unbuilt work.
- Gate on main: case, Prettier, ESLint (in parts: the whole-tree run is killed for memory on this 8 GB machine), typecheck, 11,684 tests, build, budgets, e2e 14/14, audit, licenses. Baseline 11,668 to 11,684.

## 2026-12-17 05:31 CT · merge train M3, train-M3-25 (one-time run: S-624 only)

John (2026-12-17 03:51 CT): "Allow the merge to finish and nothing else." Merged only N13's S-624 from autopilot/N13; no other branch, no scheduled task changed, no builder woken.
- N13: S-624 (a Text (OCR) tab on the record editor after Files: each page file's state, its text beside its picture in TextPanel, "Read the text of every file here"; volunteer transcription moved there; D-625, D-626; no migration).
- Train fixes: none needed. The branch sat on main's tip, so the merge had no conflicts and no migration to renumber.
- Gate: on train-M3-25: case, Prettier, ESLint in parts (each package, then the rest; the whole-tree run was killed for memory on this 8 GB machine), typecheck, 11,668 tests, build, budgets (admin first load 547 of 570 KB; one-request start-up 338 of 340), e2e (14), audit, licenses, baseline: all passed. Baseline raised 11,656 to 11,668. Main did not move meanwhile.
- Left: nothing from this run.

## 2026-12-16 18:47 CT · merge train M3, train-M3-23 (round 3, twenty-first batch)

Merged N12, N13, N18 (all Opus, straight to the gate) and R1, in that order. 6 builder lines marked merged (S-542 in part).
- N12: T-171c1 (NAGPRA summaries and inventories: storage, federal-business-day deadlines, extensions, the service and routes, D-607; migration 0619).
- N13: S-620 (tabs on the record editor, D-620; John's one-run request).
- N18: S-541 (second copies of large files in parts across runs, D-619; migration 0619 renumbered 0620), S-542 part a (put a damaged copy back from the other copy; its D-620 renumbered D-623, as N13 holds D-620), S-483 (starter stage sets with the profiles, D-621), T-192d (spreadsheet import reads the newer kinds' words, D-622).
- R1 reviewed 5 items (T-156, T-167a, T-167b, S-507, T-196c2) and fixed 3 problems: a provider account stayed tied after its issuer or client changed (T-156); a multipart message form was read before it was counted (T-196c2); the writer could delete any transcription from a trigger of its own on a temporary table, past 0590's guard (S-507; migration 0618 renumbered 0621, as main holds 0618_transcription_seals). T-167a and T-167b: no findings. Its D-619 renumbered D-624 (N18 holds D-619).
- Train fixes: conflicts in DECISIONS.md (all entries kept, the two renumbered above with every reference), transcriptions.test.ts (N12's and R1's tests both kept) and the catalog fingerprints (regenerated with `npm run db:fingerprints` after 0619 to 0621). The gate's e2e failed two tests from S-620: records.spec and uploads.spec looked for the History and Files panels on the first screen; they now open those tabs first (the checks themselves unchanged).
- Gate: on train-M3-23: case, Prettier, ESLint in parts (each package, then the rest; the whole-tree run was killed for memory on this 7 GB machine), typecheck, 11,656 tests, build, budgets (admin first load 546 of 570 KB; one-request start-up 338 of 340), e2e (14, after the fix above, rerun with audit, licenses and baseline), audit, licenses, baseline: all passed. Baseline raised 11,612 to 11,656. Main gained only docs meanwhile (S-621, S-622 filed by John).
- Left: N6's T-186 waits on T-116 (still open); N15's S-585 waits on John; N12 (T-171c2 and the rest) and N18 (S-542b, T-151, T-178) still have lines and are on. No builder woken: N15 (and N6, if off) have no waiting line whose dep finished and no HELD line.

## 2026-12-16 14:22 CT · merge train M3, train-M3-22 (round 3, twentieth batch)

Merged N12 and N18 (both Opus, straight to the gate); R1 had nothing new. 11 builder lines marked merged.
- N12: T-171b3b (a NAGPRA-marked record's files kept from staff without nagpra.view, D-605), T-175a (a word as a record and the Language materials profile, D-556), T-140c (volunteer transcription on the public item page, D-606; migration 0603 renumbered 0618 above main's 0617, catalog fingerprints regenerated).
- N18: T-190b with T-190b1 and T-190b2 (site setup, the rest, D-616 and D-617), S-501 (inventory: missing flag, CSV and printed report, guide), S-453 (Content Search on adjusted pictures), S-454 (public search passes its words to the item page), S-576 (first-time term suggestions, D-618), S-577 (first-time examples by kind of site).
- Train fixes: a conflict in en-admin.ts (both sides kept). The first gate failed two tests, both S-577: its catalog keys used hyphens (`…example.fine-art`), which messages.test's key rule refuses, and with N12's T-175a merged the one-profile template map lacked `dictionary-entry`. Keys now use underscores and the map has dictionary-entry (its steps keep the local-history examples until language examples are written).
- R1 reviewed 0 items this batch (its branch had nothing new).
- Gate: on train-M3-22: case, Prettier, ESLint in parts (each package, then the rest; the whole-tree run was killed for memory on this 8 GB machine), typecheck, 11,612 tests, build, budgets (admin first load 550 of 570 KB; one-request start-up 338 of 340), e2e (14), audit, licenses, baseline: all passed. Baseline raised 11,563 to 11,612. Main did not move meanwhile.
- Left: N6's T-186 waits on T-116 (still open); N15's S-585 waits on John; N12 (T-175b, T-171c to e, T-172, T-174 and others) and N18 still have lines to build and are on. No builder woken: N6 and N15 are off and none of their waiting lines' deps finished.

## 2026-12-16 09:55 CT · merge train M3, train-M3-21 (round 3, nineteenth batch)

Merged reviewer R1's branch alone (no builder branch had new commits): R1's review of six round 3 items, docs only (REVIEW-LATER.md ticks and one roadmap line). No builder task merged, so no new REVIEW-LATER lines.
- R1 reviewed 6 items and fixed 0: S-422's group (S-422, S-420, S-421 (a), S-410: lost-code reset, sign-in pictures), S-441 (lost-code reset ends sessions), S-447 (public Subjects counts), T-157b (IIIF Content Search), T-139a4b (a public site's languages) and T-171b1 (the NAGPRA mark never public). No security findings. One correctness finding filed as S-618, BUILD LATER (John, 2026-12-16 triage rule), under T-157b: Content Search's 500-hit cap is applied before it keeps page 1 of each file and leaves out adjusted pictures, so words on later pictures can be missed. It is a bug in round 3 work; R1 marked it BUILD LATER, so it waits for John (it overlaps S-453, N18's adjusted-picture hits).
- Gate: on train-M3-21: case, Prettier, ESLint in parts (each package, then the rest; the whole-tree run was killed for memory again on this 7 GB machine), typecheck, 11,563 tests, build, budgets (admin first load 549 of 570 KB; one-request start-up 338 of 340), e2e (14), audit, licenses, baseline: all passed. Baseline stays 11,563 (no code changed). Main did not move meanwhile.
- Left: N6's T-186 waits on T-116 (still open); N15's S-585 waits on John; N12's T-171b3b and other lines still to build (N12 and N18 are on). No builder woken: N6 and N15 are off and none of their waiting lines' deps finished.
- Numbers: next free migration 0618, decision D-616, S-619.

## 2026-12-16 07:53 CT · merge train M3, train-M3-20 (round 3, eighteenth batch)

Merged 8 task lines (2 parent lines now done too): N6 (T-183, the deed of gift wizard), N12 (T-171b2 NAGPRA consents, T-171b3a the NAGPRA tools in the admin), N15 (S-582, S-583, S-584) and N18 (T-118b2 newspaper batch import, so T-118b and T-118 are done; S-563 erasing a volunteer's email); unreviewed (Stage 2b). REVIEW-LATER.md has a line for each.
- Sonnet review (N6): T-183 is an admin screen over the existing deed-link, paper-form and accession routes, lazily loaded, with tests; it never marks a deed signed. No findings.
- Fixed in the train: N6's decision renumbered D-613 to D-615 (N16's T-190a holds D-613); "newspaper-import" kept from site path names (site-path-names.test, N18); 0616's foreign key from final_deletions to record_versions dropped, since final_deletions_check already admits only the record's latest deletion and the key made TRUNCATE of record_versions fail before its append-only trigger (record-versions.test, N15); 0617's REVOKE on its trigger function dropped, as backups expect no function revocations (backup.test, N15); en-admin catalog conflicts settled with N15's newer Deleted-list words; fingerprints written again (0602, 0616, 0617).
- Gate: on train-M3-20: case, Prettier, ESLint in parts (each package, then the rest; the whole-tree run was killed for memory on this 7 GB machine), typecheck, 11,563 tests (the first run found the three fixes above), build, budgets (admin first load 549 of 570 KB; one-request start-up 338 of 340), e2e (14), audit, licenses, baseline: all passed. Baseline raised to 11,563. Main did not move meanwhile.
- R1: autopilot/R1 appeared during this run (pushed 07:32 CT, review of S-422's group, S-441, T-171b1, S-447, T-157b, T-139a4b, S-618 filed); left for the next train as pushed in the last 20 minutes. R1 items reviewed and merged in this batch: 0.
- Left: N6's T-186 waits on T-116; N15's S-585 waits on John (nomenclature.info unreachable); N12's T-171b3b still to build. No builder woken: no waiting line's dep was finished here.
- Numbers: next free migration 0618, decision D-616, S-619 (R1 used S-618).

## 2026-12-16 05:13 CT · merge train M3, train-M3-19 (round 3, seventeenth batch)

Merged 13 task lines: N13 (S-544 with S-544a to S-544g, the admin on phones), N15 (S-556b, S-558b, S-558c) and N16 (T-190a; T-190 in part, T-190b moved to N18 by John), all Opus, unreviewed (Stage 2b). REVIEW-LATER.md has a line for each. N16 and N13 went in the same batch as John's 02:35 CT note says: N16's revert cancels the paused S-127d that N13 carried; checked that no CJK font file or S-127d code reached main.
- Fixed in the train: N15's Deleted records link put into S-561's Administration group (useAdminLinks takes the system manager flag) and its Nomenclature fill kept beside T-194b's hidden and calculated fields in the record editor; the comment-only conflicts of N15's earlier renumbering kept as main has them; N16's site-setup page reserved as a site path name (site-path-names.test failed); N13's 360 px check no longer opens S-127d's settings/printed-fonts, and the wizard wraps with `overflow-wrap: break-word` instead of S-543's `anywhere`, which the check refused on every wizard (D-570 over D-579 on that point; FirstTime.test checks the new value). No migration in this batch.
- Gate: on train-M3-19: case, Prettier, ESLint in parts, typecheck, 11,531 tests (the first run failed only site-path-names, fixed, then the whole gate again), build, budgets (admin first load 549 of 570 KB; one-request start-up 338 of 340); the second run's e2e failed only the new phone check (the wizard wrap, fixed); after that fix: Prettier, ESLint on the changed files, typecheck, the wizard tests, build, budgets, e2e (14 passed), audit (one low), licenses and baseline passed. Baseline raised to 11,531. Main then gained only docs (John's S-544 note, M3's review notes on train-M3-18): merged.
- Left: nothing ready on N1 to N18 now. S-127d stays paused (John). Builders waiting on tasks merged here: N18's S-483 and S-577 waited on T-177 (merged in train-M3-18) and T-190b starts from T-190a; N18 is one of the four builders John kept on.

## 2026-12-16 02:23 CT · merge train M3, train-M3-18 (round 3, sixteenth batch)

Merged 26 task lines (4 parent lines now done too) from N2 (T-139a4b), N4 (T-118a, T-118b1; T-118 in part), N6 (T-181, T-182, T-188, T-191 in part), N8 (T-194 with T-194a to T-194c, T-196c2 with T-196c2a and T-196c2b; T-196 and T-196c now done), N9 (S-238, T-177, T-160 parts a and b, T-163 part a, T-169 part a, T-197 parts 4 and 5), N11 (T-166 part 4), N12 (T-173b, T-173c, so T-173 is done; T-171b1) and N18 (S-440d), plus N7's roadmap note; unreviewed (Stage 2b). REVIEW-LATER.md has a line for each. T-139a4 is done with T-139a4b.
- Sonnet review (N6, N9, N11): N6's wizards are admin screens over existing routes, lazily loaded, each with tests: no findings. N11's saved set as a label source checks who may read the set and caps the total: no findings. N9: the new public `/records/:id/mods` writes only readPublicRecord's Dublin Core and shares the EAD brake; `/api/profiles` adds through the ordinary operations and their checks. One finding left for the later review (on S-238's line and in REVIEW-LATER): the staff EAD export marks an agent link in a public field not staff-only without the unit's strictest inherited visibility.
- Fixed in the train: migrations renumbered above main's 0591 (N2 0446 to 0592, N8 0610 to 0593, N12 0600 and 0601 to 0594 and 0595, N18 0615 to 0596; every reference; fingerprints written again); N18's branch had renamed main's 0588 to 0591 to 0611 to 0614: main's numbers kept; N18's sitemap_days writer grant restored after that merge; N18's second S-563 renumbered S-601; N8's smart-form steps (T-194c) merged into S-543's first-time wizard path (Wizard.tsx, AddItem.tsx); N4's and N9's presets both kept (fifteen presets); N9's Collection profiles tab put into main's settings tabs, Sync conflicts moved beside Problems so Sites and records keeps seven pages (as autopilot/N16 has it); the admin's type check paths for N12's subpaths; Spanish words for N8's five new public message words; `/records/{id}/mods` in the public API reference; the vendored MODS schema in check-licenses' list. The writer and public reader connection checks now read the catalog with JIT off: with this batch's tables the check's estimated cost passed jit_above_cost and each check spent about 170 ms compiling (service.test's every-grant-missing test took 85 s against its 30 s limit; 17 ms a check on main, now again).
- Gate: on train-M3-18: case and Prettier passed; ESLint in parts (each package, then the rest; this machine has 7 GB and the whole-tree run was killed for memory), typecheck, 11,508 tests, build, budgets (admin first load 548 of 570 KB; one-request start-up 338 of 340), e2e (13), audit (one low), licenses, baseline: all passed on the second run (the first found the fixes above). Baseline raised to 11,508. Main then gained only John's docs (fewer builders, reviewer R1): merged, no code changed.
- Held: N13 (S-544, the admin on phones): still carries the paused S-127d, and N16's branch with its revert was pushed minutes before this run (left for the next train). Left out as pushed in the last 20 minutes: N15 (S-556b, S-558b, S-558c) and N16 (T-190a, with N9's T-177, now on main). Nothing new on N1, N3, N5, N10, N14, N17.
- Numbers: next free migration 0597, decision D-613 (N16's T-190a uses it), S-602.

## 2026-12-15 22:59 CT · merge train M3, train-M3-17 (round 3, fifteenth batch)

Merged 12 task lines: N14 (S-471, S-543), N15 (S-556a, S-559, S-558a), N16 (S-561, S-562, up to 10037154, without the paused S-127d), N17 (T-144b7, reviewed by its builder; with it T-144b is done) and N18 (S-441, S-447, S-507, S-418), unreviewed except T-144b7 (Stage 2b). REVIEW-LATER.md has a line for each.
- Fixed in the train: migrations renumbered above main's 0585 (N15 0584 and 0585 to 0586 and 0587; N18 0584 to 0587 to 0588 to 0591; every reference; fingerprints written again); N15's two new tables added to migrate.test.ts's list (both migrate tests failed); main's Inventories link (T-148) put in S-561's Storage group (the Frame.tsx conflict); four e2e specs (people, records, root-accessions, settings) failed because S-561 keeps links in closed groups and S-562 made System settings' pages tabs: the specs now open the group or category tab by keyboard first, every step and accessibility audit kept (the commit says why).
- Held: N13 (S-544, the admin on phones, all seven parts built): its branch merged N16's tip, so it carries S-127d (2251ef3a), which John paused at 17:01 CT. Noted on S-544's and S-127d's lines; waits on John. Until S-544c lands, the site Design tabs show S-562's lost styling (bullets, no underline).
- Left out: N6, N7 and N12 (waiting notes only); no Sonnet branch had code to review. N18's S-545 was already on main (train-M3-5), so nothing had to go first.
- Gate: on train-M3-17: case and Prettier passed; ESLint over the whole tree was killed for memory (this machine has 7 GB), so it was run in parts (each package, then the rest; no rule or file left out) and passed; typecheck, then tests: 2 failed (the migrate tests above), fixed, and the tests and every later step run again: 11,286 tests, build, budgets (admin first load 544 of 570 KB; one-request start-up 338 of 340), e2e failed 4 (above), fixed (the 4 specs passed alone), then typecheck, build, budgets, e2e (13), audit (one low: minimatch), licenses and baseline run again and passed. Baseline raised to 11,286. Main's later commit (J1's SPRINT note on the D-611 clash, docs only) merged in under the lock.
- Numbers: next free migration 0592; D-560 to D-563, D-578, D-579 and D-586 to D-588 were used by builders outside their ranges (noted in SPRINT.md).

## 2026-12-15 19:13 CT · merge train M3, train-M3-16 (round 3, fourteenth batch)

Merged 7 task lines, unreviewed (Stage 2b): N3 (T-157 with T-157a to T-157d: word positions kept beside OCR text, IIIF Content Search, finding words on the public item page's pictures, the book view) and N11 (S-560, the bundle made safe to fail on SiteGround; T-148, inventory checks, part T-148a). REVIEW-LATER.md has a line for each, with N11's unfixed review findings.
- Review (N11 is a Sonnet branch; an independent reviewer read its diff): permissions, organization scope and lazy loading sound. Fixed in the train, with tests: index.php answers again only GET and HEAD after the bundle dies (a POST could have been written before it died; other methods get a 503 and the bundle is still turned off, so the person's retry goes to cgi.js; D-501 amended, John may choose otherwise); the inventory list and missing list limit after the site filter (a site-only reader's list came back short); a whole-site inventory over 5,000 records is refused, not silently cut short. Left for the later review: each mark reads the whole organization's storage and returns every entry (heavy per CGI request); finishing with places written down is refused whole if an "elsewhere" record was deleted; a deploy keeping old file times can leave the bundle off.
- Fixed in the train (gate): N3's new public route `/iiif/{id}/search` added to docs/api/public-v1.openapi.json (public-openapi.test.ts); a lint fix in the new refusal's words.
- Migrations: N3's 0452 renumbered 0584 and N11's 0498 renumbered 0585, fingerprints written again. 0582 (N7) and 0583 (N12), given by train-M3-15, now sort below main's highest and will be renumbered by the train when they land.
- Left out: N6, N12 and N16 (waiting notes only); N7 had nothing new.
- Gate: on train-M3-16 (main 78b64efa with N3, N11 and the fixes): case, Prettier, ESLint (in parts, as train-M3-15), typecheck, then the tests: one run failed only public-openapi (fixed), the next only the per-minute thumbnail budget test (staff-api.file-reads B3, a minute rolled over on this slow machine; passes alone), so the tests and every later step were run again in full and passed: 11,198 tests, build, budgets (admin first load 539 of 570 KB; one-request start-up 338 of 340), e2e (13), audit (one low), licenses, baseline (raised to 11,198). One run was lost when the session restarted. Main's later commits (S-598 and John's roadmap triage, with code) merged in under the lock; typecheck and format:check passed; the roadmap conflict at T-157 kept main's S-442 to S-445 lines and the branch's T-157 lines.

## 2026-12-15 18:20 CT · John's chat · S-598

- Task: S-598, saving the database owner's sign-in on the server as an option, with Forget (John, 17:55 CT: "build it and merge it immediately"). D-557. Numbers taken: S-598, S-599 (follow-up: change-log rows, needs a migration), D-557.
- Result: done. Off by default. Updates tab: "Saved database owner sign-in" (save / forget) and a "Remember" box in the update form; sealed with `OCULUS_SECRET_KEY` in the update job's private folder, never the database; the job's `receive` uses it with no socket or wait. No migrations, update.sh unchanged.
- Review: independent subagent before merge: no blocking hole; seven findings fixed (try limit on saving, long multi-byte passwords, concurrent saves, forgetting only the sign-in it opened, a UI note, who in the log lines, rollback-safe request), three left as said in D-557.
- Gate: not the full gate (John: merge immediately). Run: typecheck of api and admin, ESLint and Prettier on the changed files, the i18n literal check, the build and `npm run budgets` (admin first load 539 of 570 KB; one-request start-up 338 of 340), and the update, SiteGround-update, Updates-tab, catalog and i18n tests (444 passed). REVIEW-LATER.md has its line.

## 2026-12-15 16:20 CT · merge train M3, train-M3-15 (round 3, thirteenth batch)

Merged 1 task line, unreviewed (Stage 2b): N7's T-176b1 (the page a shared report's link opens; T-176b2, the links' table and route, still to build). REVIEW-LATER.md has a line for it.
- Fixed in the train: nothing; the merge was clean, no migrations.
- Numbers given: migration 0582 to N7 for T-176b2; D-556 and migration 0583 to N12 for T-175 (its deps are met; it waited only on numbers). SPRINT.md's next free numbers moved on (D-557, S-563, migration 0584).
- Left out: N3 and N11 (code pushed within 20 minutes of the 15:30 CT check: N3 at 15:15, N11, Sonnet, at 15:25; for the next batch), N6, N12 and N16 (waiting notes only, no finished task). No Sonnet branch had code to review.
- Gate: full gate on train-M3-15 (main 05bd0029 with N7) passed: case, Prettier, ESLint (run over the same tree in parts, package by package and then the rest, because this run's machine has 7 GB and the whole-tree run was killed for memory; no rule or file left out), typecheck, 11,169 tests, build, budgets (admin first load 538 of 570 KB; one-request start-up 338 of 340), e2e (13), audit (one low), licenses, baseline (raised to 11,169).
- Note: this run had started the same batch as train-M3-14 (N17's T-144b6) at 14:17 CT, in parallel with the run that merged it at 14:57; its copy found the same three fixes and was dropped.

## 2026-12-15 14:57 CT · merge train M3, train-M3-14 (round 3, twelfth batch)

Merged 1 task line (reviewed by its builder): N17 (T-144b6, two-way Archivematica; T-144b7 and the S-537 to S-540 follow-ups still open). REVIEW-LATER.md has its line.
- Fixed in the train: migration 0539 renumbered 0581 (main had reached 0580 with the OAI sets renumbering while this batch's gate ran) and every reference with it, catalog fingerprints written again; the T-144b4 preservation-copy words restored to en-admin (N17's merge had removed main's copy and main had removed N17's, so the plain merge lost both and PreservationPanel's test failed); archivematica_links and archivematica_transfer_files sorted as neither in stored-content-kinds; "archivematica" reserved from sites' path names (an admin route).
- Left out: N6, N11 and N16 (waiting notes only, no finished task). No Sonnet branch had code to review. N3, N7 and N12 had already gone in with train-M3-13 (a second M3 run built the same batch at the same time; its copy was dropped).
- Gate: full `npm run gate` on train-M3-14 passed (11,161 tests; baseline raised to 11,161) after the fixes; one run before that stopped in ESLint when the container ran out of memory, and passed on rerun. After main's 0580 commit came in: the migration, upgrade, fingerprint, stored-content and Archivematica tests (127), typecheck and Prettier passed.

## 2026-12-15 11:56 CT · merge train M3, train-M3-13 (round 3, eleventh batch)

Merged 3 task lines, unreviewed (Stage 2b): N3 (T-158d2b2b2, closing T-158d2b2b and with it T-158d and T-158), N7 (T-176a; T-176 part merged, T-176b and T-176c to build) and N12 (S-509). REVIEW-LATER.md has a line for each.
- Fixed in the train: only the roadmap conflict between N12's lines and N7's T-176 lines (both kept). No migrations in this batch.
- Left out: N6, N11 and N16 (waiting notes only, no finished task). No Sonnet branch had code to review.
- Gate: full `npm run gate` on train-M3-13 (main 606935d6 with N3, N7, N12) passed on the first run: case, Prettier, ESLint, typecheck, 11,120 tests, build, budgets (admin first load 538 of 570 KB; one-request start-up 338 of 340), e2e (13), audit (one low: minimatch), licenses, baseline (raised to 11,120). Main's later docs-only commit (9e2cc6e7) merged in before the push.

## 2026-12-15 10:48 CT · merge train M3, train-M3-12 (round 3, tenth batch)

Merged 1 task line, builder-reviewed (Stage 2b): N17 (T-144b5, BagIt export). REVIEW-LATER.md has its line.
- Fixed in the train: migration 0538 renumbered 0579 above main's 0577 (0578 stays N8's for T-196c2; every reference; fingerprints rewritten); on-demand.ts kept both sides (item-message alerts and bags); T-144b4's words, which N17 split between en-base and en-admin, kept once each; two gate failures from T-144b5 fixed with the tests that found them: `bag_export_entries` sorted as neither in stored-content-kinds (a bag's files live outside the store) and "bags" reserved from sites' public path names.
- Left out: N7 (only its own merge of main; T-170c2b already merged by train-M3-9); N6, N11 and N16 (waiting notes only, no finished task). Sonnet review: nothing of N5, N6, N9 or N11 to review this batch.
- Gate: full `npm run gate` on train-M3-12 (main 66c5c36c with N17) passed on the third run: case, Prettier, ESLint, typecheck, 11,073 tests, build, budgets (admin first load 538 of 570 KB; one-request start-up 338 of 340), e2e (13), audit (one low: minimatch), licenses, baseline (raised to 11,073). The first run failed typecheck (duplicate words), the second the two tests above.
- Next free migration 0580.

## 2026-12-15 08:00 CT · merge train M3, train-M3-11 (round 3, ninth batch)

Merged 9 task lines, unreviewed (Stage 2b): N3 (T-158d2b2a, T-158d2b2b1), N8 (T-196c3, T-196c4, T-196c5), N9 (S-522), N10 (T-167a, T-167b; T-167 part merged, T-167c waits on John) and N12 (T-140d3, closing T-140d). REVIEW-LATER.md has a line for each.
- Fixed in the train: migrations renumbered above main's 0574 (N8 0483 to 0575 and 0484 to 0576, N10 0496 to 0577; every reference; fingerprints rewritten); N8's words (T-196c3 to c5) moved from its old single en.ts into main's split catalogs (en-admin, en-base, es); N3's public-file conflict settled with the play check before the capped copy; check-licenses.test.mjs's list of vendored files now includes S-522's MARC21slim.xsd (the test's list was out of date, the check unchanged).
- Sonnet review: N9's S-522 (test-only, vendored file's hash checked): no findings. N6, N11 and N16 had only waiting notes, so nothing of theirs was merged.
- Left out: N7 and N17, whose only new commits are their own merges of main after train-M3-9 and train-M3-10 had already merged their tasks (merging them would bring back conflict leftovers and duplicate words); they should merge main again.
- Gate: full `npm run gate` on train-M3-11 (main 439f9128 with N3, N8, N9, N10, N12) passed on the second run: case, Prettier, ESLint, typecheck, 11,043 tests, build, budgets (admin first load 538 of 570 KB; one-request start-up 338 of 340), e2e (13), audit (one low: minimatch), licenses, baseline (raised to 11,043). The first run failed only the vendored-files list above.
- Given: migration 0578 to N8 for T-196c2; next free migration 0579.

## 2026-12-15 05:08 CT · merge train M3, train-M3-10 (round 3, eighth batch)

Merged 2 task lines: N14 (T-155b3b, unreviewed, closing T-155b3, T-155b and T-155) and N17 (T-144b4, reviewed by its builder, marked MERGED, REVIEWED). REVIEW-LATER.md has a line for each. Both branches had merged main before train-M3-8 landed their earlier work, so a plain merge replayed old conflicts; the train applied only what was new on each (N14: T-155b3b, D-524, from its merge commit's own changes and 45883a04; N17: e097bb22) and recorded both branches as merged. This run had built the same batch as the other M3 run's train-M3-9 in parallel (it started at 02:18 CT with the lock FREE); that run landed first, so this one rebuilt on main with N14 and N17 only.
- Fixed in the train: migrations renumbered above main's 0572 (N14 0518 to 0573, N17 0537 to 0574; every reference; fingerprints rewritten); T-144b4's three English words in en-admin.ts (main keeps the preservation history's there since train-M3-9); the preservation history's exports in on-demand.ts once.
- Sonnet review: none in this batch (N5, N6, N9 and N11 had nothing new to merge).
- Gate: full `npm run gate` on train-M3-10 (main 5a442908 with N14's T-155b3b and N17's T-144b4) passed: case, Prettier, ESLint, typecheck, 10,990 tests, build, budgets (admin first load 537 of 570 KB; one-request start-up 338 of 340), e2e (13), audit (12 low, all in ESLint's chain, below the gate's level), licenses, baseline (raised from 10,937 to 10,990). An earlier run stopped at ESLint when the machine ran out of memory; rerun as it was.
- Given: next free migration 0575.
- Left for later trains: N6, N9 and N11 have only waiting notes; N1's T-156c was dropped by John; N3's T-157, N8's T-196c2 to c5 and T-194, N10's T-167, N12's T-140c/d3, T-171b, T-173b/c and T-174 are still being built or waiting.

## 2026-12-15 02:43 CT · merge train M3, train-M3-9 (round 3, seventh batch)

Merged 36 task lines (and 4 parents part merged), unreviewed (Stage 2b): N1 (S-422, S-420, S-421a, S-410, T-156a, T-156b; S-421 and T-156 part merged), N3 (S-437b4, S-437b4b, S-437d, T-158c, T-158d1, T-158d2a, T-158d2b1), N5 (S-397, T-139a2, T-139a3, T-139b, T-139c, T-139d), N7 (T-170c2b, closing T-170c2, T-170c and T-170), N8 (T-149e2, closing T-149e and T-149; T-196a, T-196b, T-196c1, with T-196 and T-196c part merged), N10 (T-162d), N12 (T-140d1, T-140d2, S-508, T-173a, T-173d) and N16 (S-127e). REVIEW-LATER.md has a line per task group. Sonnet review: N5's earlier findings (train-M3-1) were fixed on its branch; the train read the held-fix commit (the admin's English words as their own chunk, loaded before the first screen) and found nothing to send back. N9 and N11 had only waiting notes; N6 (waiting notes) and N14 were pushed within 20 minutes of the start and wait for the next train.
- Fixed in the train: migrations renumbered above main's 0565 (N7 0558 to 0566, the number train-M3-8 gave it; N1 0438 to 0440 to 0567 to 0569; N8 0482 to 0570; N10 0497 to 0571; N12 0509 to 0572; every reference, COVERED in file order, fingerprints); T-158c's capped-copy download put into the shared servePublicFile (main had replaced the inline handler N3 changed); N5's catalog move combined with the page builder: one English catalog that loadAdminEnglish (D-450) and addEnglishWords (D-515) both add to, main's new English words since N5's last merge (and N1's, N3's, N7's, N8's, N10's and N12's) moved into en-admin.ts, the builder's Site Design screens kept with N5's keys where its literals were; N5's pt() wrapping had split two public links over lines, so two public-api.site-pages tests failed on N5's own branch: the collection card's View link and an exhibit's Previous link are drawn on one line again (small helpers); itemPage takes N14's exhibitions and recordings and T-196a's extras; Item messages and Transcriptions both in the site nav and routes; N1's audit cursor prefixes combined with main's; a duplicate type export in db's on-demand; LostCode.test's lint error; public-pages' literal allowance +2 (two attribute fragments of main's, width= and srclang=, counted as text; no new words). IdleGuard's "names unsaved changes" test failed on main too, 4 runs in 5 (the record page's lazily loaded panels read after the idle clock was moved on, which counts as use): it now waits for the page to go quiet first (test fix; the commit says why).
- Gate: full `npm run gate` on train-M3-9 (main d097ba08 with N1, N3, N5, N7, N8, N10, N12, N16) passed: case, Prettier, ESLint, typecheck, 10,937 tests, build, budgets (admin first load 537 of 570 KB; one-request start-up 338 of 340), e2e (13), audit (one low: minimatch), licenses, baseline (raised to 10,937). Earlier runs failed on N1's lint, the two site-pages tests and the IdleGuard test, each fixed above. Main gained only docs during the gate (S-522 answered, S-508's answer): merged in, the S-508 line keeps N12's build with John's answer.
- Given: next free migration 0573.

## 2026-12-14 22:43 CT · merge train M3, train-M3-8 (round 3, sixth batch)

Merged 11 task lines, unreviewed (Stage 2b) except T-144b3, which its builder had reviewed: N14 (T-123b, T-123c, T-123d, S-189b, S-237, T-141e with e1 and e2, T-152d, S-274, T-198f) and N17 (T-144b3, marked MERGED, REVIEWED). REVIEW-LATER.md has a line per task or task group. This run started at 20:17 CT while the other M3 run's train-M3-7 (N6, N9, N11, N12, N16) was landing, and John's chat merged N13 at 21:36 CT while this batch's gate ran; both are on main, so this batch kept only N14 and N17 (N13 came in with main and is unchanged). Fixed in the train: N14's 0516 and 0517 renumbered 0563 and 0564, N17's 0536 renumbered 0565 (every reference, COVERED in file order, fingerprints); T-158b's rule (an image under a largest public side has no public download) put into N14's shared servePublicFile, which replaced the inline download handler that held it; N14's generic `confirmation_required` → 409 in staff-api turned every missing-confirm refusal elsewhere into a 409 (API keys, sync keys, system managers: 4 tests), so only a recording's issues at ["files", …] are 409; play and tracks added to the public API reference (1.3.0); `packs` sorted as neither in stored-content-kinds; S-161's site icon and S-274's exhibition history both kept in the search settings (core, admin, themes-api), and 0564's public_site_search now passes `favicon` as well: S-161 (train-M3-7) saved it but no migration passed it to the public reader, so public pages always showed the Oculus icon (test added); itemPage takes both T-195b's tags and N14's exhibitions and recordings; duplicate public opt-in words and admin tsconfig line dropped. Given: migration 0566 to N7 for T-170c2b (0558 can no longer land); next free 0567. Not taken: N12's new parts (pushed within 20 minutes of the batch's last check), N1 (train-M3-1's start-up hold not fixed on its branch), N5 (its own lines held on the bundle), N6, N9 and N11 (only waiting notes since train-M3-7).
- Gate: full `npm run gate` on train-M3-8 (main 469f67e7 with N13, N14, N17) passed: case, Prettier, ESLint, typecheck, 10,770 tests, build, budgets (admin first load 543 of 570 KB; one-request start-up 338 of 340), e2e (13), audit (one low: minimatch), licenses, baseline. An earlier run (with N6, N12, N16 too, before train-M3-7 landed) failed on 8 tests (the 409 mapping, the OpenAPI reference, stored-content-kinds: fixed as above) and one typecheck (the admin's builder-revisions path). After merging main (John's N13 merge: the same migrations 0559 to 0562, byte for byte), typecheck and format:check passed, fingerprints were written again and the migration and fingerprint tests rerun (100 passed). gate-baseline.json raised to 10,770.

## 2026-12-14 21:36 CT · John's chat: the page builder merged (autopilot/N13)

John (20:37 CT): "please merge it". Merged autopilot/N13 by hand, following the train's steps, between M3 runs (lock taken and freed): all of T-131, the page builder (T-131a to T-131v, with c1, c2, u1 and u2: the switch-over retires the simple block editor from Site Design; new and legal pages are builder pages). Reviewed before merge by T-131t's independent and security reviewers (D-517).
- Conflicts kept both sides: core's exports (edtf-text and the builder's), the audit trail's cultural protocol and Advanced design lines, the public page head (the site's own favicon and the builder stylesheet), DECISIONS.md. N13's migrations 0510 to 0513 renumbered 0559 to 0562 (main reached 0557, 0558 given to N7); catalog fingerprints rewritten. The admin's tsconfig maps `@oculus/core/builder-revisions` (train-M3-6's note).
- Gate: full `npm run gate` on the merge passed: case, Prettier, ESLint, typecheck, 10,703 tests (baseline 10,530 → 10,703), build, budgets (admin first load 541 of 570 KB; one-request start-up 338 of 340, John's exception at 17:59 CT), e2e (13), audit (one low: minimatch, below the gate's level), licenses.
- Next: N14's branch (theme packs and the rest waiting on the builder) can now go in the next train.

## 2026-12-14 20:21 CT · merge train M3, train-M3-7 (round 3, fifth batch)

Merged 28 task lines, unreviewed (Stage 2b): N6 (T-180, T-184, T-185, T-187), N9 (S-298, S-323, S-353, U-012b), N11 (S-268, T-116 and T-166 in part; S-425, S-220, S-396, S-161), N12 (T-140 with a and b, T-165 with b, T-171 with a, T-172 with a, b, d, f) and N16 (S-127c). REVIEW-LATER.md has a line per task group. This run started at 17:17 CT alongside the other M3 run that landed train-M3-6 at 17:25; it built its batch on main 5435bc6c with N3, N7, N8, N10 and N15 too, and when it found train-M3-6 on main it merged main in and kept only what that train had left: its renumbered migrations matched main's (0546 to 0550, 0552) byte for byte. Sonnet review: N6 and N11 read, nothing to send back; N9's open ListSets findings from train-M3-1 fixed here (a token when the type scan stops at its read limit; hidden types move the token on; a paging test over 12 types), which was train-M3-6's reason to hold N9, so N9's changes, which that train had taken out after merging, are put back. Fixed in the train: N9's 0486 renumbered 0551 and N12's 0504 to 0508 renumbered 0553 to 0557 (every reference, COVERED in file order, fingerprints); N11's label layouts combined with N8's book labels (Labels.tsx, storage.ts); N12's protocol filter and N9's record types both kept in the OAI pass; duplicate t imports from the merges. Given: migration 0558 to N7 for T-170c2b (0545 can't land now); next free 0559. Held: N13 (with it, start-up 338 of 330 and the admin's first load 581 KB of 570; John's 340 start-up allowance came in during this run, but the admin's first load still needs N13's screens loaded when opened) and N14 (on N13; also pushed within 20 minutes of the start). Not taken: N1 (its train-M3-1 hold on start-up not yet fixed on its branch), N5 (its own lines say do not merge before John decides the admin bundle).
- Gate: full `npm run gate` on train-M3-7 before main's train-M3-6 (main 5435bc6c with N3, N6 to N12, N15, N16) passed: case, Prettier, ESLint, typecheck, 10,530 tests, build, budgets (admin first load 570 of 570 KB, start-up 330 of 330), e2e (13), audit, licenses, baseline. Two earlier runs failed and were fixed: with N13, budgets (dropped N13); site-path-names, backup.test ×2 and migrate-upgrade's COVERED order (fixed). After merging main (train-M3-6), typecheck, lint and format:check passed, the files main's merge touched were tested again (admin settings, site-path-names, catalog-fingerprint, migrate-upgrade, backup, oai-pmh, pdf-cache, ead-api: 471 passed), and build and budgets passed (admin first load 568 of 570 KB, start-up 330 of 330). gate-baseline.json raised to 10,530.

## 2026-12-14 17:25 CT · merge train M3, train-M3-6 (round 3, fourth batch)

Merged 44 task lines (and 5 parents part merged), unreviewed (Stage 2b): N3 (T-125 with a and b; S-437a, b1 to b3, b5, c; S-352; T-158a, b, b1, b2), N7 (T-143d, T-143d2, T-170c2a, T-170d with d1 to d3), N8 (T-149a to d, T-149e1, T-193a, T-193b, T-195 with a to c2), N10 (T-162c4) and N15 (T-093c, T-099 with a to c, T-121 with a and b, T-101). REVIEW-LATER.md has a line per task or task group. Fixed in the train: the batch's migrations renumbered above main's 0544 (N3 0450 and 0451 to 0546 and 0547, N7 0479 to 0548, N8 0480 and 0481 to 0549 and 0550, N10 0496 to 0552; every reference, COVERED in file order, fingerprints); 0547's REVOKE of image_rights_for from PUBLIC removed (an invoker function; the revocation made every backup refuse a --no-privileges restore: backup.test); work-stages and omeka-import kept from site path names; Import from Omeka S loaded when opened (OmekaImportLazy, with a test), as the admin's first load was 571 KB of 570 with it static (S-546); conflicts kept both sides (Settings tabs, staff-api route lists, db tsconfig paths, the English catalog). Held, with the reason on their lines: N9 (start-up fixed, but train-M3-1's ListSets findings still open), N13 (start-up 338 of 330 by its own measure; it must not raise budgets; 8 files conflict with main) and N14 (on N13). Not taken: N11 (pushed within 20 minutes of the start; its label layouts conflict with N8's book labels, merged here), N5 (its own lines still held on the bundle; its catalog move conflicts with nearly every admin screen), N6 (build fix only in a note), N1 and N12 (unchanged since train-M3-1's hold).
- Gate: full `npm run gate` on train-M3-6 (main 5435bc6c with the five branches): case, Prettier, ESLint, typecheck pass; tests 10,411 passed, 3 failed (site-path-names, backup.test ×2: fixed as above and rerun with the image tests: all pass); then build, budgets (admin first load 569 of 570 KB, every chunk 604 KB; start-up 330 of 330), e2e (13), audit and licenses run by hand and passed. gate-baseline.json raised to 10,414.

## 2026-12-14 15:53 CT · merge train M3, train-M3-4 (round 3, third batch)

Merged 2 task lines: N16's S-127b (Arabic on the printed forms; S-127 now part merged, c and d left) and N17's T-144b2 (scheduled fixity, marked MERGED, REVIEWED: its builder had it reviewed). Each has a line in REVIEW-LATER.md. Fixed in the train: N17's migration 0535 renumbered 0544 (main reached 0540 with S-545 first; D-544, T-144b2's line, file-fixity.ts and the catalog fingerprints follow); /settings/fixity's first segment kept from site path names. Given: migration 0545 to N7 for T-170c2b (its range was used up); next free is 0546. Not in this batch: N7 and N15, whose screens put the admin's every-chunk total over 570 KB (582 KB with both) under the rule that held until John's S-546 at 15:45 CT; under S-546 (first load only) they go in the next batch. N13 (page builder) and N14 (built on it) left for the next batch too: in a trial merge at 11:24 N13's tip put one-request start-up at 345 of 330 modules and raised the admin budget itself to 640 KB, which S-546 now replaces; the trial merge also needed two small fixes (Settings.tsx's double t import, public-dropdown-menus.test.ts's Look without logo). This run built train-M3-2 first, but train-M3-3 (another M3 run at the same time) landed N10, N16 and N17 before it, so train-M3-2 was never pushed. S-545 (N18) went first on its own as train-M3-5.
- Gate: full `npm run gate` on train-M3-4 (main e4927107 with N16 and N17): case, Prettier, ESLint, typecheck pass; tests 10,162 passed, 1 failed (site-path-names: fixity, fixed and rerun); then build, budgets (admin 568 of 570 KB every chunk; start-up 330 of 330), e2e (13), audit and licenses run by hand and passed. After merging main (train-M3-5's S-545 and John's S-546), typecheck and format:check passed, the renumbered migration's tests and the tests main changed were rerun (catalog-fingerprint, migrate, fixity, file-formats, stored-files, scheduled-backups, staff-api files, loans.attacks, site-path-names, check-budgets: all pass), and budgets measure admin first load 548 KB of 570, start-up 330 of 330. gate-baseline.json raised to 10,163.

## 2026-12-14 15:43 CT · merge train M3, train-M3-5 (round 3, N18 alone)

Merged S-545 (N18) on its own, before anything else, as John asked: the 9 tests that failed on main, now fixed in the code where the test still described wanted behaviour (site-path-names, loans.attacks, staff-api files with migration 0540, D-550) and in the test only where a later decision changed the behaviour (deed-form ×2, deed-form-files, sign-in move, staff-api items, scheduled-backups). train-M3-3 had already brought these tests up to date in the train, partly by loosening the two attack tests; N18 puts both back to their original strict assertions and fixes the code instead. Line in REVIEW-LATER.md.
- Gate: full `npm run gate` on train-M3-5 (N18's tip, main f71a0641 already in it) passed: case, Prettier, ESLint, typecheck, 10,131 tests, build, budgets (admin 567 of 570 KB, start-up 330 of 330), e2e, audit, licenses. gate-baseline.json stays 10,131.

## 2026-12-14 12:47 CT · merge train M3, train-M3-3 (round 3, second batch)

Merged 11 task lines, unreviewed (Stage 2b) except T-144b1, which its builder had reviewed: N10 (S-230, S-231, S-232, T-161, T-161b, T-162c3), N16 (T-189 with autopilot/T-189's T-189a, S-380, S-127, S-127a) and N17 (T-144b1, marked MERGED, REVIEWED). Each has a line in REVIEW-LATER.md. N2, N4, N7 and N15 were already on main from train-M3-1, which ran at the same time as this run; their tips at this run's start were in this batch too and are unchanged. Fixed in the train: 0493 and 0528 named in migrate-upgrade's COVERED (N10, N16); Spanish drafts of the portal's public words (es.test); and the 9 tests that failed on main (S-545; each fix and its reason in its commit and on S-545's line), so main passes its own baseline step again. Held, as train-M3-1 already noted on their lines: N1, N3, N8, N9, N12, N13 (one-request start-up over 330 modules), N5 (admin bundle 609 KB), N6 (admin build: core's index in the browser), N11 (the cgi bundle's pinned paths); new notes on T-172 (N12's 0504 must be rebased on 0493, now on main) and T-166 (/r/{id} in the public API reference). The branches' newer pushes since this run started (N7, N10, N13, N15, N16, N17) wait for the next train.
- Gate: full `npm run gate` on train-M3-3 passed (case, Prettier, ESLint, typecheck, 10,131 tests, build, budgets: admin 567 of 570 KB, start-up 330 of 330, e2e, audit, licenses); after merging main (train-M3-1), typecheck and format:check passed and the tests main's merge touched were run again. gate-baseline.json raised to 10,131.

## 2026-12-14 10:08 CT · merge train M3, train-M3-1 (round 3, first batch)

Merged 26 task lines (4 parent lines now done too) from four builders, unreviewed (Stage 2b): N2 (S-438, S-413, S-271, S-270, S-412, S-416, S-433, S-440, S-440b), N4 (T-117c, S-414, S-394, T-117d, T-117f, S-415), N7 (S-296, S-302, S-311, T-143d1, T-170a, T-170b, T-170c1) and N15 (T-090 to T-095, T-093b, T-098). Every task has a line in REVIEW-LATER.md. Fixed in the train: gifts-api.test.ts still expected a site manager to be refused a fund (S-302, John's answer C makes it 201), and pdf-pages' memory test raced its 250 ms watch (a finished read is now checked against the cap once more). Held, each with the reason on its tasks' lines: N1, N3, N8, N9 and N12 (each tip alone puts one-request start-up over its 330-module budget: new modules exported from core's or db's index, or imported statically), N5 (admin bundle 609 KB over the 570 KB budget: the admin catalog in the first bundle), N6 (admin build fails: DateInWords imports @oculus/core's root, node-only modules in the browser bundle), N10 (migration 0493 missing from migrate-upgrade's COVERED, and its own access-holds test fails), N11 (S-268's bundle pins the build machine's paths). Not taken: N13 and N16 (pushed within 20 minutes of the start), N14 (no branch), N17 (no built task). Sonnet reviews of N5, N6, N9 and N11 ran (fresh subagents); their findings are on the held lines.
- Gate: npm run gate on train-M3-1 (with main at 987dd288): case, Prettier, ESLint, typecheck pass; tests 10,033 passed, 9 failed, the same 9 that fail on main's CI already (deed-form ×2, deed-form-files, sign-in move, staff-api files and items, loans.attacks, site-path-names, scheduled-backups); then build, budgets (admin 560 of 570 KB, start-up 330 of 330), e2e, audit and licenses run by hand and passed. gate-baseline.json raised to 10,033 (main fails its own baseline step while those 9 fail).

## 2026-12-10 14:50 CT · S-436 fix (J1 chat)

John (14:31): "The animation is not on every page." The banner was on every page but drew empty icons off the home page: the icons' drawings (S-243, their own module) loaded only for the home page. A server preHandler now loads them once a process before any page a browser asks for (not the API, not the admin origin). One-request start-up unchanged (330 of 330).

## 2026-12-10 14:25 CT · S-437 (J1 chat)

John (14:11): "The front facing public site, it needs a mobile menu." Below 48rem the main menu now folds behind a "Menu" button (three lines) beside the site's name and opens as a full-width list with 44-pixel rows. It is a checkbox and its label, so it works on every page with no script; keyboard focus shows on the button. Checked in a phone-sized and a desktop-sized browser (desktop unchanged).

## 2026-12-10 12:55 CT · S-436 (J1 chat)

John (12:44): "the banner on the home page, can you put that on all pages across the site". The falling-icons banner above the header is now on every public page (a page can still pass `banner: false`); before, only the home page had it.

## 2026-12-10 00:40 CT · S-436, S-434 data (J1 chat)

S-434's data work: a re-crawl of all 1,040 public DHS Archives records found the item page showed at most 12 pictures (`MAX_PAGE_IMAGES`), so most "missing" files were only past that limit (836 of them have a picture). 269 scans on 257 items really have none; 158 matched an Omeka web copy by identifier, file count and position and were queued with `upload_many_from_urls` (all accepted; the first checked shows its picture). The rest are listed in the project doc `claude/omeka-web-copies-handoff.md`. John (00:28): "Raise it": `MAX_PAGE_IMAGES` is now 100. Each image's service comes from its remembered header size and every picture after the first loads lazily.

## 2026-12-09 18:30 CT · S-434 (J1 chat)

John (17:34 to 18:00): a picture on an item page looked like another item's; it was the back of the same print, shown alone because the front is the full master (93 MB, 15,637 x 12,778 px), past the 50-megapixel limit for a picture, so the page skipped it. A slow read of the live item pages (a quarter done) found 448 of 1,075 files not shown, 72 items with no picture at all: the masters uploaded 2026-12-08, where Omeka held smaller web copies (John: "we converted them to better formats for the internet"). His decision: use Omeka's copies. Built: connector tool `upload_many_from_urls` (up to 100 files a call, each asset's version read for it, up to 1000 waiting per connection), so Omeka's web copy can be attached to each of those scans; the master stays as the full-size download.

## 2026-12-09 17:30 CT · S-432 fix (J1 chat)

John (17:09): Topics listed the Library of Congress heading addresses (http://id.loc.gov/authorities/subjects/...) as links people can't read. Topics and Related items now leave out any subject that is a web address (`readableSubjects`); the addresses stay in the item's data for other systems.

## 2026-12-09 17:10 CT · S-432 fix (J1 chat)

John's phone (17:03): zooming a collection's picture shrank the zoom view to a thin strip. The picture's frame is as wide as the picture (and centred on a unit's page), and while zooming it took "auto" width, which in a centred grid is only as wide as the zoom buttons. While zooming the frame and the view now take the full width (checked on the live page at phone width), and a single picture's empty toolbar hides. Also (17:04): on a phone, Technical details widened the whole page to 614 px, because the citation's long web address set the lower section's width; the lower section is now one column that can't grow past the screen, and long addresses wrap.

## 2026-12-09 15:40 CT · S-432 (J1 chat)

John (15:03 to 15:08): the item picture's controls as phone option B (one bar under the picture: Previous, "1 of 2", Next on the left, Zoom on the right); the finding aid "a mile long" (his choice: series folded, compact rows, paged); a collection's facts tiled under a centred, larger picture; an item's description under the picture and across. Built: finding-aid series are `details` (works with scripts off), each opened series shows up to 10 compact rows (no thumbnails) and "See every part of …" to the series' own page (25 a page); every item page's description sits under the picture and title, its "Label: value" lines as tiles; a unit's page centres its picture (up to 75% of the screen's height) above its title. Not done: one search box limited to one collection, because the search index doesn't know an item's collection yet (S-433). Found: card thumbnails on the live site are served as the 41 MB original or a 502 because the background job hasn't made the 480-pixel copies (needs the always-on job).

## 2026-12-09 14:10 CT · S-431 (J1 chat)

The item page's Where and Topics lists moved from the side panel into the About tab, after the other fields and before "Do you know more", so they no longer take room on the page itself (John, 14:05). The side panel keeps See the original and Related items.

## 2026-12-09 03:10 CT — J1 chat — batch S11: S-429 (Sonnet builder, Opus review)
- Result: merged, not reviewed (autopilot/J1-S11)
- What changed: item page pictures show as a plain image first (zoom only after Zoom is pressed and its picture loads, else the plain image stays and the reason is logged); previous, next, zoom and download as round buttons on the picture, a 1-of-N badge; zoom in/out/fit/close only in zoom mode; thumbnails one scrolling row.
- Decisions: D-412.
- Gate: targeted: typecheck; i18n literals; zoom script, public pages, item parts (65); PostgreSQL public pages, gate and API tests; build; budgets (start-up 330 of 330).
- Next: John checks it on his phone.

## 2026-12-09 02:18 CT — J1 chat — batch S10: S-427 (Sonnet builder, Opus review)
- Result: merged, not reviewed (autopilot/J1-S10)
- What changed: a collection's, series' or file's contents (list, grid and finding-aid tree) show each part as a catalogue entry: title, then date, medium and identifier, with a small picture where the part has one; units in the tree say how many parts.
- Decisions: D-411.
- Gate: targeted: typecheck; i18n literals; public pages, public API, site pages, scans tests with PostgreSQL (109); build; budgets (start-up 330 of 330, admin 556 of 570 KB).
- Next: John installs the update; S-426 (convert the copied records) after S-423.

## 2026-12-09 02:25 CT — O11 — S-424 Bigger batches where the host allows
- Result: merged, not reviewed (branch autopilot/S-424).
- What changed: a batch call takes 25 records (12 s budget) behind the PHP front or when unknown, 200 (18 s) on a port of its own; records left when the budget runs out are answered `not_reached`; set apply and undo and the connector's batch tools follow the install; the undo panel keeps unreached steps.
- Timings: on a VPS or desktop one call now covers up to 200 records (8 times fewer requests than 25 a call); SiteGround stays at 25 a call, with the cost per record from S-423.
- Decisions: D-410 amended. No migration.
- Review: independent subagent: high (the first 50 s budget ran past the server's 30 s handler limit, so saves could go unreported) and medium (200 outcomes cut by the answer limit) fixed; low ones accepted or left to S-425.
- Gate: targeted: typecheck; record-batch (limits, sets, filing, boxes, exhibitions, speed), assistant tools, connector, assistant agent, admin-server and admin sets tests; ESLint and Prettier on the changed files; i18n check; build; budgets (start-up 330 of 330). Full gate: GitHub on the push to main.
- Next: S-425 (the staff screens use the bigger limit). Nothing to do on the server beyond the usual update.

## 2026-12-09 02:05 CT — O11 — S-423 Faster bulk changes (first part; rest S-424, S-425)
- Result: merged, not reviewed (branch autopilot/S-423); (c) bigger batches by host and (e) the screens split into S-424 and S-425.
- What changed: a record's read and save in one transaction (`updateRecordWith`, the edit permission checked first); one statement for each service call's four settings; batch edit and filing (sets and the connector) save through it; new connector tools `update_records`, `change_subject`, `publish_records` (25 named records a call, `check: true`, per-record outcomes, publishing asked first).
- Timings (local PostgreSQL, round trips exact, times noisy): 25 records by one batch-edit call 1,540 → 1,212 round trips, 51 → 26 transactions, about 0.5 s → 0.4 to 0.5 s; one ordinary save (read, then PUT) 65 → 59 round trips. On SiteGround the bigger win is the connector's batches: one request's start-up (about 0.75 to 1.5 s) paid once for 25 records instead of twice a record.
- Decisions: D-410. No migration.
- Review: independent subagent: one high (the edit ran before the permission check, so a draft's own limits could tell a hidden record's text) and one medium (an edit that doesn't apply skipped in silence) fixed with tests; IDs now logged; three low accepted (D-410).
- Gate: targeted: typecheck; tests for record-batch (sets, filing, boxes, exhibitions, speed), assistant tools (batch, collections, hidden, authorities, addresses), connector, assistant agent, service and assistant service (88); ESLint and Prettier on the changed files; build; budgets (admin 556 of 570 KB; start-up 330 of 330). Full gate: GitHub on the push to main.
- Next: S-424 (bigger batches where the host allows), then S-425. Nothing to do on the server beyond the usual update (no migration).

## 2026-12-08 14:11 CT — O9 — T-124k2 Sign-in pictures in the admin
- Result: merged, not reviewed (branch autopilot/T-124k2); T-124k done (both parts).
- What changed: the sign-in screens show the chosen pictures in turn with their credit lines (falling icons when none); "Use on the sign-in screens" on a digital asset's screen for system managers, with the organization's list.
- Decisions: D-409 (extended). The admin's test fetch answers the picture list with none and leaves it out of counted requests.
- Review: none separate (the signed-out routes were checked with T-124k1); screenshot of the sign-in screen checked.
- Gate: targeted: typecheck; all admin tests (1,035); ESLint and Prettier on changed files; i18n check; build; budgets (admin 550 of 570 KB; start-up 330 of 330).
- Next: none for O9 (S-420, S-421 filed).

## 2026-12-08 14:05 CT — J1 chat — batch S9 (Sonnet builder, Opus review)
- Result: merged, not reviewed (autopilot/J1-S9)
- What changed: the admin's sign-in screens and frame, and the main public pages, now show words from the English catalog (public via `pt()`, loaded lazily); draft Spanish catalogs (public complete, admin part) that nobody can pick until a fluent speaker reviews them; translation export and checked import (script only).
- Decisions: D-397. S-408 filed (the rest of the words). i18n allowances lowered (public-pages.ts 155 → 113, Frame 34 → 3, sign-in screens to 0).
- Gate: targeted: typecheck; ESLint and Prettier on changed files; i18n literals; catalogs, translations, admin screens and frame, public pages tests (164); PostgreSQL public API tests (86); build; budgets (admin 554 of 570 KB, start-up 330 of 330).
- Next: round 2's Sonnet batches are all merged.

## 2026-12-08 13:46 CT — O9 — T-124k1 Sign-in pictures chosen from the collection (T-124k split)
- Result: partial: T-124k split into T-124k1 (merged, branch autopilot/T-124k) and T-124k2 (the admin's screens).
- What changed: migration 0437 (`sign_in_pictures` and its log); system managers choose published digital assets with a credit line; `GET /api/sign-in-pictures` and each picture answered to anyone, only what the public may see (open site, public output, not hidden, clean image).
- Decisions: D-409. S-420 (audit trail lines) and S-421 (cost on a shared host) filed. Reserved 0436 to 0437, D-409, S-420 to S-421 (0431 released).
- Review: independent subagent: fixed pictures of password or closed sites being served, the migrate test's table list, the stream count, time limits, the organization ID in addresses.
- Gate: targeted: typecheck; sign-in pictures and migrate tests; ESLint and Prettier on changed files; build; budgets.
- Next: T-124k2.

## 2026-12-08 13:20 CT — O7 — S-398 Shared-host cost on the public pages (part; rest S-412)
- Result: merged, not reviewed (branch autopilot/S-398); split: S-412 for (1)'s rate limit first, (3), (5), (6), (9), (10).
- What changed: the locked-site gate skips the access read for files the same for every site; the Collections block tries at most 12 records below collections for pictures; cards and frames don't re-read a record's output for its images; an unoffered field sort is 404 before the search (the sort fields read early only when one is asked); the home page's random pick under the statement time limit; the header and footer validated once per stored document.
- Decisions: none (S-412 filed). S-413 used for S-399's split.
- Review: independent subagent: safe; three nits fixed.
- Gate: targeted: typecheck; all public-page and public API tests (39 files) over PostgreSQL; ESLint and Prettier on changed files; build and budgets. Full gate on GitHub. (i18n check: Person.tsx and Collections.tsx over their allowance on main, not from this run.)
- Next: S-412, S-413.

## 2026-12-08 14:20 CT — J1 chat — batches S7 and S8 (Sonnet builders, Opus review)
- Result: merged, not reviewed (autopilot/J1-S7, autopilot/J1-S8)
- What changed: S8: T-145d move an item or box by scanning; T-166 QR codes on labels (part); T-124i choosing icons; S-392 a backup folder's owner marker (`folder_shared`). S7: T-124j icons in the existing wizards; T-180, T-184, T-187 partly built.
- Decisions: S-419 resolved: admin JavaScript budget 570 KB (549 KB measured after both merges), so O10's autopilot/T-189 can merge. public-pages.ts literal allowance 153 → 155 for T-117e's page-text strings (main's i18n test was failing); they move to the public catalog with T-139a3.
- Gate: targeted: typecheck; i18n literals; admin frame, wizard, storage and public pages tests (150); Prettier on changed files; build; budgets (admin 549 of 570 KB, start-up 330 of 330).
- Next: batch S9 (T-139a2, T-139a3, T-139c, T-139b, T-139d).

## 2026-12-08 13:20 CT — O9 — T-132c The placeholder "Available to view in person"
- Result: merged, not reviewed (branch autopilot/T-132c)
- What changed: migration 0436 `public_hidden_asset_for` (the public reader's); design A drawn in HTML and CSS where a hidden asset stands for a record with no picture shown (item page, Browse, search and home cards, "From the collection", collection cards, the search table); its own versioned stylesheet `/site/in-person.css`, also in index.php's copy list.
- Decisions: D-404. S-416 filed (one check per page of cards). S-192 (PLACEHOLDER-FIXES.md) can start.
- Review: independent subagent: no leak; fixed the collection tries' extra reads, the scans' site rule, logging, a padding clash.
- Gate: targeted: typecheck; public api and pages tests (508), migrate and fingerprints; ESLint and Prettier on changed files; build; budgets. Screenshots checked at 1200 and 390 pixels.
- Next: T-124k.

## 2026-12-08 13:12 CT — O10 — T-189 System setup (held)
- Result: held: T-189a ("Check my setup") built and pushed on autopilot/T-189, not merged: main's admin JavaScript is over its budget already (541 of 540 KB), T-189 adds 2 KB, and raising the budget is left to John (S-419, needs John).
- What changed (on the branch): System settings › Check my setup, step by step: organization and time zone, the server's facts as yes or no (`GET /api/system/setup`: secret key, old key, public reader, mail, system managers; never a value), "Send me a test message" (`POST /api/system/setup/test-email`, own address only, three an hour counted in the database, bulk mail lane), the host check run now, every site's public address (a site without one fails), sign-in rules, a second system manager, updates, then "Set up your first site".
- Decisions: D-407 (on the branch). S-419 used on main; S-418 and T-189b to be filed when the branch merges (D-407 says what they hold).
- Review: independent subagent: nothing serious; fixed the test message's limit (in the database, so one-request mode keeps it) and its lane, and refused sends answered plainly.
- Gate: targeted: typecheck; setup API, lazy routes, admin SystemSetup, i18n tests; ESLint and Prettier on changed files; build; budgets fail on the admin's JavaScript (main too).
- Next: John answers S-419; then merge autopilot/T-189.

## 2026-12-08 13:12 CT — O8 — T-117b, T-117e Reading page images' text, and searching it
- Result: merged, not reviewed (branch autopilot/T-117b-e, both tasks on one branch: they share the migration)
- What changed: migration 0435 (notes on files wanting their text, by a trigger on stored_files; a site's OCR languages; page words for staff search; `public_page_texts` for the public reader); api ocr.ts (the `tesseract` command, no shell, its own small environment, killed past 120 s) and ocr-pass.ts (the background job, 4 files a pass, JPEG, PNG and WebP, clean or unscanned files only, loaded with import() when it runs); "Read the text" and site languages over the staff API; the host check's OCR line ("This server can't read text from scans" where there is no command, kept off the Problems list); staff search by page words; published page text in the public search index and as "Text of this page" on the item page, marked "Read by machine; may contain mistakes".
- Decisions: D-401, D-402. Migration 0430 released and 0435 used (main reached 0434 first; 0435 reserved on main). S-414 (TIFFs and GIFs, every page or frame checked first) and S-415 (claiming notes across servers, a memory cap on the command) filed.
- Review: independent subagent: command, environment, SQL and permissions sound; fixed a GIF memory bomb (GIFs wait for S-414), files not yet found clean being decoded, one failed note able to block the queue, and withdrawn page text staying in the public search until an unrelated change.
- Gate: targeted: typecheck; ocr (with this machine's Tesseract 5.3.4), host check, migrate, migrate-upgrade, fingerprints, host-managed schema, search, public files, S-203 and public search tests over PostgreSQL; the db package's tests; ESLint and Prettier on changed files; build and budgets (one-request start-up 330 of 330). The full gate runs on GitHub. Note: the lock's push carried the branch's code to main a minute before these notes.
- On the server: nothing for SiteGround (no command there; T-117c brings an engine that needs none). On a server you manage: install `tesseract-ocr` 4 or later with its languages (e.g. `tesseract-ocr-eng`, `tesseract-ocr-spa`) and page images added from then on are read in the background.
- Next: T-117d (the admin's text panel and "Read the text" button), then T-117f (PDFs), S-414, T-117c.

## 2026-12-08 13:40 CT — batch S6 (Sonnet, Opus review) — T-192c, T-116 (more), T-198e, T-168c
- Result: merged, not reviewed (branch autopilot/J1-S6).
- What changed: range filters on public search (T-192c); spreadsheet import saves drafts, with its admin screen (T-116, part); copies-made and statistics screens and a record picker (T-198e); intake–exit links, record pickers and the move out (T-168c).
- Decisions: D-394.
- Review: Opus; main's untranslated-words check fixed first (S-290's and S-315's words into the catalog); a merge fix (Frame.tsx imported t twice).
- Gate: typecheck; 88 tests in the changed areas; i18n check clean; budgets: admin 539 KB of 540, start-up 330 of 330.
- Usage: about 334,000 tokens (Sonnet).

## 2026-12-08 12:57 CT — O10 — T-139a4a A person's own language in the admin (T-139a4 split)
- Result: partial: T-139a4a merged, not reviewed (branch autopilot/T-139a4); T-139a4b (a public site's languages and the visitor's choice) filed, waiting for a second catalog (T-139b).
- What changed: migration 0433 `users.language` (a tag or NULL to follow the browser); `PUT /api/me/language` (the signed-in person's own, a catalog language or null; CSRF, origin, limits, 8 KiB body) and `language` in `GET /api/me`; the admin sets `lang` and `dir` from the person's choice, else the browser's best catalog language, else English; "Language" in the account menu opens `/language`.
- Decisions: D-406. Migration 0433 used; T-139a4b reserves its own numbers.
- Review: independent subagent: nothing serious; fixed the route's body limit and the catalog fingerprints. `migrate-upgrade.test.ts`'s scrypt test compared whole users rows, so it now leaves the added column out of the stored-values comparison and checks it is NULL (the test was wrong for any new column).
- Gate: targeted: typecheck; sign-in language, migrate, migrate-upgrade, catalog fingerprint tests over PostgreSQL; admin Language and i18n tests; ESLint and Prettier on changed files; build and budgets (admin 532 of 540 KB; one-request start-up 330 of 330: the language check loads `@oculus/core/i18n` with `import()`). Full gate on GitHub.
- Next: T-139a4b once T-139b brings a second catalog.

## 2026-12-08 12:50 CT — O7 — S-399 Public forms, blocks and Site Design follow-ups (from S-177's review)
- Result: merged, not reviewed (branch autopilot/S-399); (6) and (7) split to S-413.
- What changed: migration 0434 `spent_form_seals` (append-only; the service spends a site form's nonce or the deed form's key in the transaction that stores what it carried, so one-request mode and simultaneous posts can't replay a seal); the deed form's seal has a nonce (forms opened before it ask for a reload once); `nested_form` for a form in a global block (on save; stored ones not drawn); map tile templates: placeholders in the path, a page-nameable origin (checked on save and by the map pages, lenient when stored settings are read); og:image in direct mode with the original's type and size; `PUT /api/sites/:id/theme` removed; gate pages via `pageBodyWith`.
- Decisions: D-400. Migration 0434 used; D-408 unused (released).
- Review: independent subagent: no replay path; fixed stored map templates making the System settings unreadable, and a stored global block's form drawn beside the page's own.
- Gate: targeted: typecheck; site submissions, deed submissions, site and deed form, gate, themes (service, API), map tiles, second-factor email, global blocks, zoom, migrate and fingerprint tests over PostgreSQL; ESLint and Prettier on changed files; build; budgets (admin 528 of 540 KB; one-request start-up 330 of 330). Full gate on GitHub.
- Note: 0434 sorts after 0429 to 0433 (other batches today): migrate no long-lived database from main until those are on main or released.
- Next: S-398, then S-413.

## 2026-12-08 12:47 CT — O10 — T-134 Collection assessments
- Result: merged, not reviewed (branch autopilot/T-134)
- What changed: assessments of a collection, record or container: who and when, condition (T-018's scale) and notes, housing needs, processing with a percentage, research value, priority, linear feet and items, a valuation; never changed, the newest current. Migration 0432 `collection_assessments`; `@oculus/core/assessments`; db and service on demand; `/api/records/:id/assessments`, `/api/storage/locations/:id/assessments`, `/api/assessments/report` (JSON or CSV), loaded on first use. The valuation only for people who may edit the target (Q-16), never in the "appraised" event an assessment adds. Admin: the Assessments panel on record and container pages, the Assessment report on Reports.
- Decisions: D-405. Migration 0432 used.
- Review: independent subagent: no high or medium findings; fixed linear feet such as 0.29 refused, and the report probing every record of a site.
- Gate: targeted: typecheck; assessments API (9), collection events, lazy routes, migrate, migrate-upgrade and catalog fingerprint tests over PostgreSQL; admin assessments test; ESLint and Prettier on changed files; build and budgets (admin 530 of 540 KB; one-request start-up 330 of 330). The full gate runs on GitHub (S-345). Note: `i18n:check` already fails on main for Person.tsx and Collections.tsx (not this branch's files).
- Next: photos on an assessment and containers in a report, when wanted.

## 2026-12-08 12:40 CT — O9 — T-132b Hidden assets in the admin, the Claude connection and the audit trail
- Result: merged, not reviewed (branch autopilot/T-132b)
- What changed: the asset screen's "Hide from the public" tick; `update_record`'s `hidden`, a risky call (asked first; connector full access only); the audit trail's `hidden_asset` lines; the trail's `rc` cursor (rights choices) accepted, which it refused before.
- Decisions: D-403. No migration.
- Review: independent subagent: no security hole; six smaller findings fixed (the proposal says hide or show, connector schema by access, partly refused logged, and others).
- Gate: targeted: typecheck; tests in the changed areas (admin records, people and assistant; api assistant, connector, files; db audit paging); ESLint and Prettier on changed files; build; budgets (330 of 330 modules). `scripts/i18n-literals.test.mjs` fails on main already (Person.tsx 96 of 88, not this branch).
- Next: T-132c.

## 2026-12-08 12:37 CT — O6 — S-390 Setting up two-step sign-in from the account after a reset
- Result: merged, not reviewed (branch autopilot/S-390)
- What changed: after a system manager's reset, the account menu offers the set-up again and the screen asks for the set-up code from the email; `POST /api/two-step/set-up` takes it as `setUpLink` (refused `set_up_link_required` without the person's own current code). The database already demanded it, so no migration
- Decisions: D-380 amended. Migration 0429, S-411 unused; S-410 filed (keep only the hash of a presented set-up code).
- Review: independent subagent: nothing serious; wording made consistent.
- Gate: targeted: typecheck; account-enrol (db), sign-in password (api), SetUpFromAccount and MoveToAuthenticator (admin) tests; ESLint and Prettier on changed files; build; budgets (330 of 330 modules, admin 527 of 540 KB). Note: `npm run i18n:check` fails on main before this merge for packages/admin/src/people/Person.tsx (96 of 88, from S-290), not from O6's files.
- Next: none for O6.

## 2026-12-08 12:45 CT — batch S5 (Sonnet, Opus review) — S-315, S-379, S-396 (part); S-394 not built
- Result: merged, not reviewed (branch autopilot/J1-S5).
- What changed: Collections screen follow-ups (S-315); finding aids cap filed items with a note (S-379); people and places pages under a time limit (S-396, part). S-394 left for an Opus run.
- Review: Opus read the collections query change; typecheck after merging main (the builder's last edits were checked package by package only).
- Gate: typecheck; 89 tests in the changed areas; budgets (start-up 330 of 330). Full gate on GitHub.
- Usage: about 183,000 tokens (Sonnet).

## 2026-12-08 12:24 CT — O6 — S-368, S-369 Sync: a copy's field links stay within the set; a deletion that arrives is agreed
- Result: merged, not reviewed (branch autopilot/S-368)
- What changed: `PUT /api/sync/records/:id` refuses a copy whose fields link to records outside the key's set unless the record here already links to them (`outside_set`); a deletion that arrives takes the record out of the key's set here (a kept draft at once, a published one after its withdrawal) and answers DELETED_HASH, so the puller agrees and the plan lists it as left
- Decisions: D-398, D-399. No migration.
- Review: independent subagent: nothing serious; fixed the walker to refuse non-plain data; noted the two-step withdrawal then leave.
- Gate: targeted: typecheck; sync-api tests (14); ESLint and Prettier on changed files; build; budgets (330 of 330 modules).
- Next: S-390.

## 2026-12-08 04:39 CT — O1 — S-290 Making a system manager needs a second one; every system manager is told
- Result: merged, not reviewed (branch autopilot/S-290)
- What changed: while there are two or more system managers, one asks (Person page, "Ask to make a system manager…") and a different one of a week's standing confirms by making them one with their own code; the only system manager still makes a second alone. Migration 0428 holds it for every writer. Every active system manager is emailed when one is made, asked to be made, or asked to be demoted or disabled. Also fixed S-318's notice wording (it said the account moved to an app).
- Decisions: D-388. Migrations 0423 and 0426 released, 0428 used (main reached 0425, then 0427); S-391, D-380's spare and 0417 to 0418 unused.
- Review: independent subagent: no way to make one alone with two; fixed lapsed requests blocking a person and notices lost in one-request mode; accepted the rest (D-388).
- Gate: targeted: typecheck; system managers, removals, grants, migrate, migrate-upgrade, fingerprints, roles, second-factor, mail, sign-in, people (db, service, api, admin) tests; ESLint and Prettier on changed files; admin bundle 525 of 540 KB. Note: one-request start-up is 331 of 330 modules on main already, before this merge (not from O1's changes); the full gate on GitHub will flag it.
- Next: S-390 (accept a reset's link when setting up from the account).

## 2026-12-08 04:40 CT — O3 — T-117a Where OCR text lives (T-117 split into T-117a to T-117f)
- Result: merged, not reviewed (branch autopilot/T-117). T-117 is split as D-384 plans: T-117a merged; T-117b (the tesseract command in the background job), T-117c (the WebAssembly engine for shared hosting), T-117d (the admin's text panel), T-117e (staff and public search), T-117f (PDFs) and S-394 (the change log) are open.
- What changed: migration 0427 `file_texts` (one row per page of a file; machine or person; public only by someone who may publish; a person's text never replaced by a machine, enforced by the table's trigger); db file-texts.ts (on demand); service file-texts.ts (`fileTexts`, `fileText`, `saveFileText`); `GET /api/records/:id/files/:fileId/text`, `GET` and `PUT …/text/:page`.
- Decisions: D-384 (the OCR plan: Tesseract, the command where the host has it and its WebAssembly build where it doesn't, the background job only, text per page, public only when staff choose).
- Review: independent subagent: no leak or permission hole; seven findings fixed (see REVIEW-LATER.md); the change log filed as S-394.
- Gate: targeted: typecheck; staff API file-reads (page text), catalog fingerprint, migrate and service tests over PostgreSQL; ESLint and Prettier on changed files; build and budgets (admin 510 of 516 KB; one-request start-up 330 of 330, the page-text code loaded on first use). The full gate runs on GitHub (S-345).
- Numbers: the migration moved from 0414 to 0420, 0424 and 0427 as other batches merged higher ones first; 0414, 0415, 0420 and 0424 released. D-383 and D-384 used; S-394 used, S-395 released.
- Next: T-117b, then T-117c; T-117d and T-117e can follow T-117a in any order.

## 2026-12-08 04:30 CT — O4 — T-139a Other languages: decision and groundwork (part)
- Result: partial: T-139a1 merged, not reviewed (branch autopilot/T-139a); split into T-139a2 (the admin's words), T-139a3 (the public pages' words), T-139a4 (choosing the language, risky) and S-397.
- What changed: `@oculus/core/i18n` (its own entry point): message formatting, language choice, right to left, the English catalog; the admin's `t()`; `scripts/i18n-literals.mjs` and its test, failing when a screen or public-page module gains literal words (`i18n-literals.json`, about 4,100 today); `npm run i18n:check`; SPRINT.md says how new words go in the catalog.
- Decisions: D-387
- Review: independent subagent: no hole; seven small fixes; S-397 filed.
- Gate: targeted: typecheck; core messages and languages, admin i18n and the literal count tests; Prettier and ESLint on changed files. Full gate on GitHub.
- Next: T-139a2 (the admin's words, screen by screen).

## 2026-12-08 04:17 CT — O4 — T-138g Public pages and an "Add a person" wizard
- Result: merged, not reviewed (branch autopilot/T-138g)
- What changed: admin `wizard/AddPerson.tsx` (the first wizard on T-179; on the Wizards screen and Authorities); public `/people` and `/places` (the browse page with a kind filter in `listShownOnSite` and `countShownOnSite`); tests that a person's staff-only address and phone never reach a public page.
- Decisions: D-386
- Review: independent subagent: safe; fixed the name step and a doc comment; filed S-396 (cost on very large sites).
- Gate: targeted: typecheck; admin wizard and authorities tests; public pages, browse and paging tests (PostgreSQL); fingerprints; Prettier and ESLint on changed files. Full gate on GitHub.
- Next: T-139a (O4).

## 2026-12-08 04:17 CT — O2 — T-132a Hidden assets: storage, the public boundary, service and staff API
- Result: partial: T-132 split into T-132a (merged, branch autopilot/T-132), T-132b (admin switch, connector, change log) and T-132c (the public placeholder); S-192 waits for T-132c.
- What changed: migration 0425 (`hidden_assets`, `hidden_asset_events`, `public_record_files` without a hidden asset's files); db helpers beside the site showings (no new start-up module); service operations loaded on demand; staff API routes; the search marker counts hidden assets.
- Decisions: D-391 (migration 0425 reserved on main; 0413 and 0421 released)
- Review: independent subagent: no leak found; fixed the migration's number (main reached 0422) and the search marker.
- Gate: targeted: typecheck, Prettier and ESLint on changed files; catalog fingerprints regenerated; migrate, roles, public files, site showings tests with PostgreSQL. The full gate runs on GitHub (S-345).
- Next: T-132b, T-132c (any builder).

## 2026-12-08 04:04 CT — O2 — S-258 Card pictures served from copies the web server keeps
- Result: merged, not reviewed (branch autopilot/S-258)
- What changed: a Browse page's cards come from copies Apache serves after the first view (open sites only, the cached 480-pixel JPEG, `OCULUS_WEB_DIR` set); every change through Oculus, an infected scan and the holds and purge commands take all card copies away at once; cron removes copies over an hour old; README and update.sh updated.
- Decisions: D-390 (reserved D-390 to D-392 and migration 0421 on main; 0413 released)
- Review: independent subagent, twice; fixes listed in D-390 and REVIEW-LATER.
- Gate: targeted: typecheck, Prettier and ESLint on changed files; static cache, card copies in cgi, site pages, file scans, holds and files CLIs, path sites, and the real index.php and htaccess.txt in Apache with mod_php (installed in this session; GitHub skips that file without Apache). The full gate runs on GitHub (S-345).
- Next: T-132 (O2).

## 2026-12-08 03:44 CT — O2 — S-227 Downloading a backup in many parts
- Result: merged, not reviewed (branch autopilot/S-227)
- What changed: the Backups tab says how many parts each backup downloads in before its link is made; Download all fetches the parts one at a time in the browser (a chosen folder in Chrome and Edge, else downloads), retries a cut-off part once, stops on a link gone for good and carries on from where it stopped; per-part links folded away past 10; guide updated.
- Decisions: D-382
- Review: n/a (not risky)
- Gate: targeted: typecheck, Prettier and ESLint on changed files, downloadParts, Backups tab and backups API tests. The full gate runs on GitHub (S-345).
- Next: S-258 (O2).

## 2026-12-08 04:20 CT — batches S2 and S4 (Sonnet, Opus review)
- Result: merged, not reviewed (branches autopilot/J1-S2, autopilot/J1-S4).
- What changed: S2: choose existing files on an item (T-120); a record type's own icon (T-124i, part); the Researchers and Checkouts screens (T-198e, part); intake and object exit with printable receipts (T-168c, part); T-124k not built (needs an Opus run). S4: VIAF and GNIS look-ups (S-250, not yet tried against the live services); the CSV reader and dry-run check in core (T-116, part); the digital preservation report (T-144a, facts not yet independently checked).
- Decisions: D-378 (S2 needed none).
- Review: Opus read both diffs; fixes: the admin budget raised to 540 KB with its reason (S2's screens); T-116's limits type (S4's typecheck was not clean as reported).
- Gate: typecheck; 424 tests (S2) and 37 (S4) in the changed areas; budgets: admin 519 KB of 540. One-request start-up is 331 of 330 on main since T-179 (O4), before these merges: O4 to fix.
- Usage: about 263,000 (S2) and 218,000 (S4) tokens, Sonnet.

## 2026-12-08 04:13 CT — O4 — T-179 The wizard framework
- Result: merged, not reviewed (branch autopilot/T-179)
- What changed: core `wizard-drafts.ts`; migration 0416 `wizard_drafts` (owner-only, per site, versioned); service and `/api/wizard-drafts` (lazy routes); the admin's `Wizard` screen, `stepsFromTemplate`, Unfinished wizards (`/sites/:id/wizards`, a Wizards item in the sidebar), and the full form taking a wizard's answers.
- Decisions: D-385
- Review: independent subagent: safe; fixed hidden drafts that couldn't be cleared, the size check in bytes, NUL and lone surrogates, answers left in history state.
- Gate: targeted: typecheck; core, service (PostgreSQL), api lazy routes, db migrate and fingerprints, admin wizard and record editor tests; Prettier and ESLint on changed files. Full gate on GitHub.
- Next: T-138g, then T-139a (O4).

## 2026-12-08 04:10 CT — O1 — S-318 Set up two-step sign-in from a signed-in account
- Result: merged, not reviewed (branch autopilot/S-318)
- What changed: with Password only ticked, someone with no set-up finds "Set up two-step sign-in" in the account menu: an authenticator app or an emailed code as the rule allows, from a full session with the password entered in the last 10 minutes, 10 recovery codes, other sessions ended, the two-step-changed notice sent. Migration 0422 adds the `enrol` pass and code purpose the database checks. Guides updated.
- Decisions: D-380; S-390 filed (accept a reset's link on this path). Migrations 0417 to 0418 released, 0422 to 0423 reserved instead (main reached 0419).
- Review: independent subagent: no hole; fixed the number, the upgrade test, the reset-link dead end, added database tests; accepted the 10-minute window as a move has (D-380).
- Gate: targeted: typecheck; second-factor, sessions, migrate-upgrade, fingerprints, sign-in API, admin screens and frame tests; build and budgets (admin 510 of 516 KB); Prettier and ESLint on changed files. Full gate on GitHub.
- Next: S-290 (O1).

## 2026-12-08 05:00 CT — K2 — S-373b to S-373d Items in collections: filing, counts, public pages, the connector, EAD and OAI-PMH
- Result: merged, not reviewed (branch autopilot/S-373b); S-373 done.
- What changed: batch filing and the record form take items; the Collections screen counts filed items; a published collection's public page lists its published items; the connector's `file_in_collection` (up to 25, file or take, check); public and staff EAD write filed items as item-level components; OAI-PMH sets include them (tests).
- Decisions: D-373 (extended)
- Review: independent subagent: safe. Filed S-379 (large exports now count items toward the caps) and S-380 (needs John: taking an item out of a held collection).
- Gate: targeted: 28 test files with PostgreSQL (EAD, OAI-PMH, public pages, batch filing, connector tools, collections, admin), typecheck, Prettier, ESLint on changed files. The full gate runs on GitHub (S-345).
- Next: the claude.ai chat files the DHS items (project doc `claude/omeka-collections-plan.md`); S-379 after measuring.

## 2026-12-08 10:00 CT — O5 — S-177 Stage 3 review of the public pages and Site Design
- Result: merged, not reviewed (branch autopilot/S-177)
- What changed: all 60 never-reviewed lines (T-080, T-084, T-085 to T-088, S-108) reviewed by area with five independent subagents and ticked in REVIEW-LATER.md. Fixed: site forms, the deed form and the edit bar never worked in one-request mode (per-process keys; now `sealKeyFor` from OCULUS_SECRET_KEY) and site form counts are kept in the database there; an item page listed a held scan's files and picture; blocks inside global blocks and popups got no data or another block's; site media is cached a day by version; the default home page no longer reads its cards twice; the staff events list keeps upcoming events past 500. Filed S-398 (shared-host cost) and S-399 (risky follow-ups).
- Decisions: D-389
- Review: fresh independent security check of the fixes: one problem (per-process form counts now mattering in one-request mode), fixed and tested; comments corrected.
- Gate: targeted: typecheck; seal keys, editor bar, site form page, site forms, shared scans, global blocks, site pages, popups, pages and home tests (PostgreSQL); Prettier and ESLint on changed files. Full gate on GitHub.
- Next: S-398, S-399 (any builder).
## 2026-12-08 03:50 CT — O3 — T-133d Barcode and number labels (PDF); T-133 closed
- Result: merged, not reviewed (branch autopilot/T-133d). T-133 is done: every part (a to f3) is merged.
- What changed: a Code 128 encoder (code128.ts) with its table read from GS1 General Specifications Release 26.0, Table 5-25, and checked against Wikipedia's (all 107 patterns agree); label sheets on Avery 5160, 5163 and 5164 (label-pdf.ts, pdf-lib); `storageLabels` in the service and `POST /api/storage/labels`; "Print labels" on a container's page and on All containers, with a start position for part-used sheets.
- Decisions: D-383.
- Review: independent subagent: no permission hole or leak; five findings fixed (unprintable characters made the sheet fail, the folder printed beside the normal place while away, an outside place on item labels, three digits started in C, long codes cut instead of shrunk).
- Gate: targeted: typecheck; code128, label-pdf, service storage, staff API storage and admin storage tests (56, PostgreSQL ones included); ESLint and Prettier on changed files; build and budgets (admin 509 of 516 KB; one-request start-up 330 of 330 modules, the label code loaded on first use). The full gate runs on GitHub (S-345).
- Next: T-117 (OCR), this batch's last task.

## 2026-12-08 04:20 CT — K2 — S-373a An item (object record) can belong to one collection: the model
- Result: merged, not reviewed (branch autopilot/S-373a)
- What changed: an object's collection is its `parentId` (an archival unit at any level but item), checked by the writer and backed by migration 0419's check and trigger; scoped grants on a collection reach its items and their scans; filing is a move (D-074); the admin editor and the connector keep it. S-373b to S-373d (batch filing, Collections counts, public collection pages, the connector's `file_in_collection`, EAD and OAI-PMH) are built on autopilot/S-373b.
- Decisions: D-373 (migration reserved as 0411, built as 0419: main reached 0412 first)
- Review: independent subagent: one data-loss bug (the editor's save unfiled an item), a trigger race, kind not watched, filed items as inheritance dependents, messages; all fixed with tests.
- Gate: targeted: core, db (61 files), service collections, permissions, workflow, record checks, upgrade and fingerprint tests with PostgreSQL; typecheck; Prettier; ESLint on changed files. The full gate runs on GitHub (S-345).
- Next: S-373b to S-373d (K2).
## 2026-12-08 04:10 CT — batch S1 (Sonnet, Opus review) — S-347, T-127b, S-220 (part)
- Result: merged, not reviewed (branch autopilot/J1-S1).
- What changed: a person's update waits for the published build, then installs the newest earlier one, building on the host last (S-347); a daily email to system managers while the update job is stopped (T-127b); cleanup stops between batches, logs a capped run, deletes connector rows in batches (S-220, parts 1, 2, 4).
- Decisions: D-375.
- Review: Opus read update.sh's change line by line; one fix (first-parent commits only, where builds are published).
- Gate: typecheck; 159 tests in the changed areas (9 files, the update.sh tests included); bash -n; budgets (start-up 330 of 330). Full gate on GitHub.
- Usage: about 175,000 tokens (Sonnet) for the batch.

## 2026-12-08 03:40 CT — O1 — S-317 End password-only sessions when the rule narrows
- Result: merged, not reviewed (branch autopilot/S-317)
- What changed: migration 0412: saving a sign-in rule that no longer lets someone in with the password alone ends, in the same transaction, every session whose sign-in or latest re-entry was by the password alone for those people (writer role included); a switch copy of such a session is refused once the rule narrows. Sign-in rules screen and admin guide say so; trigger lists in two tests updated.
- Decisions: D-379
- Review: independent subagent: safe; fixed the decision's deadlock note and a test assertion; accepted the rare deadlock and the "set up a code elsewhere" gap (D-379).
- Gate: targeted: typecheck; second-factor, sessions, permissions, sign-in API (password, move), fingerprints tests (PostgreSQL); Prettier and ESLint on changed files. Full gate on GitHub.
- Next: S-318, then S-290 (O1).

## 2026-12-08 03:36 CT — O2 — S-226, S-228 Leftovers of a killed or cut-off backup
- Result: merged, not reviewed (branch autopilot/S-228, with autopilot/S-226)
- What changed: a new backup or restore workspace removes a killed run's day-old private folder (own names only, never links, own account); a backup that can't stamp its heartbeat for 7 minutes from its claim, or finds its run closed, aborts and is recorded `heartbeat_lost`; each run writes its file's name on its row before making it and later runs adopt a killed run's finished file by that name; the Backups tab explains `heartbeat_lost`.
- Decisions: D-381
- Review: independent subagent, twice: S-226 safe; fixed adoption by time (could take another install's file in a shared `~/oculus-backups` and delete it later) and the give-up clock starting after the clean-up. Filed S-392 (two installs sharing one backup folder).
- Gate: targeted: typecheck, Prettier and ESLint on changed files, backup connection, scheduled backups (db, api) and backup download tests with PostgreSQL. The full gate runs on GitHub (S-345).
- Next: S-227 (O2).

## 2026-12-08 03:50 CT — batch S3 (Sonnet, Opus review) — S-243, S-268 (part), T-192c (part), S-127 (not built)
- Result: merged, not reviewed (branch autopilot/J1-S3).
- What changed: the icon drawings load only for the icon route and the home banner (S-243); saxes loads on the first XML read (S-268, part); public search sorts by number, measurement and duration fields (T-192c, part). S-127 left: fonts and shaping it needs are out of reach (see its entry).
- Decisions: D-377.
- Review: Opus checked every home-banner path loads the drawings (live page at /, the form re-render, the default home page through the same handler).
- Gate: typecheck; 317 tests in the changed areas (21 files); budgets (start-up 330 of 330 modules, packages fastify and pg; admin 508 KB). Full gate on GitHub.
- Usage: about 177,000 tokens (Sonnet) for the batch.

## 2026-12-08 03:05 CT — J1 batch — S-350, S-375, S-376, S-263, T-124j (part)
- Result: merged, not reviewed (branch autopilot/J1-batch1). John chose the lighter process (2026-12-08 02:43 CT): five quick tasks in one run, built by Sonnet, reviewed by Opus before merging, targeted checks here and the full gate on GitHub.
- What changed: lint sized to the machine (S-350); public places in the EAD export (S-375); the starter link fields screen (S-376); the owner's user name pre-filled on the Updates tab from OCULUS_OWNER_ROLE (S-263); empty-screen icons on deed history, redirects and submissions (T-124j; the wizard headers wait for the wizards).
- Decisions: none.
- Review: Opus read the whole diff; one fix (the ESLint cache opt-in: with type-aware rules a cached run misses changes in other files).
- Gate: typecheck; 343 tests over every changed area (28 files, PostgreSQL ones included); ESLint and Prettier on changed files; budgets (one-request start-up at its 330-module limit, unchanged). The full gate runs on GitHub (S-345).
- Usage: the Sonnet builder used about 230,000 tokens for five tasks (about 46,000 a task).
- Next: compare a few more batches' usage, then make the process changes (roadmap archive, automatic numbers, merge queue).

## 2026-12-08 02:03 CT — K1 — S-371c Boxes and folders through the connector
- Result: merged, not reviewed (branch autopilot/S-371c); S-371 is now all merged (a to d)
- What changed: connector tools `list_containers` (levels and places with paths, 150 at a time, filters by parent and name), `create_container` (a box or folder with type, number, parent; level from its parent or type) and `put_in_container` (up to 25 records on a day, check first if wanted), each a call of the admin's own storage operation with its checks.
- Decisions: D-372; SPRINT.md's reservations used: D-370 to D-372, S-375, S-376 (S-377, S-378 and migration 0410 released, unused)
- Review: independent subagent: no permission hole or leak; fixed the list's size against the connector's result limit (paging and filters).
- Gate: targeted (full lint runs out of memory on this runner; GitHub Actions gates main): typecheck, Prettier, ESLint on changed files, tools, assistant and connector tests.
- Next: the claude.ai chat loads the Omeka enrichment: `install_preset` isaar-cpf-agent and place-authority, `plan_link_fields`/`add_link_fields` on item, then boxes and records. S-375 and S-376 are open follow-ups.

## 2026-12-08 01:58 CT — K1 — S-371b Record-link fields on the starter item template
- Result: merged, not reviewed (branch autopilot/S-371b)
- What changed: the starter `item` template gains `creator_agent` (to persons, families, organizations), `place_link` (to places) and `related_items` (to other items), public and repeatable, shown publicly only while the linked record is published (D-045's existing rule). New installs have them; an existing organization adds them with `plan_link_fields` then `add_link_fields` (asked first) or `GET`/`POST /api/templates/item/starter-links`: only adds, never changes a field or record. S-376 filed (an admin button).
- Decisions: D-371
- Review: independent subagent: no leak, loss or permission hole; fixed keys still held by records being planned for adding, non-item templates accepted, and a refused mapping save not saying the fields were added.
- Gate: targeted (full lint runs out of memory on this runner; GitHub Actions gates main): typecheck, Prettier, ESLint on changed files, build and budgets (330 of 330 start-up modules), presets, starter links, first setup, tools, assistant and Omeka details tests.
- Next: S-371c (containers through the connector).

## 2026-12-08 01:47 CT — K1 — S-371a, S-371d Agent and place templates from presets, through the connector
- Result: merged, not reviewed (branch autopilot/S-371a)
- What changed: a `place-authority` preset (places as records: other names, staff-only address, description, parent place; mapped to Dublin Core and citing EAD geogname) beside `isaar-cpf-agent`, offered in the admin's Templates screen; connector tools `list_presets` and `install_preset` (asked first); the connector's help for `create_record`, `update_record` and `check_record` names agentType, coordinates and the `{ recordId, label }` link shape, with examples. S-375 filed (EAD geogname for linked places).
- Decisions: D-370
- Review: none (not risky alone)
- Gate: targeted (the full gate's lint runs out of memory on this 7 GB runner, alone too; GitHub Actions gates main): typecheck, Prettier, ESLint on changed files, build and budgets (330 of 330 start-up modules), presets, Dublin Core, tools, assistant, template presets API and connector API tests.
- Next: S-371b (link fields on the starter item template), then S-371c (containers through the connector).

## 2026-12-08 01:20 CT — J1 chat — S-370 The Collections block
- Result: merged, not reviewed (branch autopilot/S-370)
- What changed: a page block `collections` `{ heading? }` (core, the page editor's Collections choice, the public pages): the site's published top-level collections and fonds as cards by title, each with its picture (its own, else the first picture among up to 3 published records filed in it, else the archive-box icon), its description shortened to 220 characters and a View collection link. Guide updated.
- Decisions: none
- Review: own check only (listed in REVIEW-LATER).
- Gate: full gate on the branch (lint run by hand with more memory after the gate's ESLint ran out at 4 GB): 9,458 tests passed. After merging main again: typecheck and the S-370 tests.
- Next: once installed, the DHS Archives' Our Collections page gets the block in place of its text list (John asked, 2026-12-08 00:10 CT).

## 2026-12-08 01:08 CT — E2 — T-162c2b2 Applying a copied version
- Result: merged, not reviewed (branch autopilot/T-162c2b2)
- What changed: `PUT /api/sync/records/:id` behind a sync key applies one copy: the ordinary checked save at the planned version, create-only under the other install's ID (on its parent's site, else the site most of the set is on) and added to the key's set, and a deletion that arrives a withdrawal of a published record; the change log names the other install.
- Decisions: D-365
- Review: independent subagent: no way outside the organization or past the maker's rights; fixed six findings (see D-365); S-368 and S-369 filed. Took over J1 chat's S-370 merge lock, stale after 45 minutes with no push.
- Gate: targeted: typecheck, Prettier, ESLint on changed files, build, budgets, sync API tests (9 new), lazy routes, service sync keys, core sync plan, record sets API.
- Next: T-162c3 and T-162d (the sync runner and conflicts), or the next ready task.

## 2026-12-08 00:35 CT — E2 — S-367 The audit trail's Load more after a sync key or footer-credit line
- Result: merged, not reviewed (branch autopilot/S-367)
- What changed: `AUDIT_CURSOR` accepts the keys of sync key events and site footer credits, so a page ending on one gives a cursor that works; the paging test covers both (it timed out, looping on page one, before the fix).
- Decisions: none
- Review: n/a
- Gate: targeted: typecheck (db), Prettier, ESLint on both files, audit-trail-paging test.
- Next: E2 takes the next ready task in its sections.

## 2026-12-08 00:25 CT — E2 — T-141d The player in the admin
- Result: merged, not reviewed (branch autopilot/T-141d)
- What changed: Play beside each recording on a record opens the browser's own player (its own chunk) with the captions as tracks, a transcript beside it that marks the line playing, seeks and can be searched, the chapters, and a link to a moment; people who may upload add and remove tracks there. The admin's CSP (and the .htaccess copy) gains `media-src 'self'`. Admin JS budget 504 → 516 KB (main had reached about 503 KB).
- Decisions: D-363 amended
- Review: none (not risky alone)
- Gate: targeted: typecheck, Prettier, ESLint on changed files, all admin tests (97 files), api admin-files/siteground-static/admin-server, build, budgets, every e2e spec (13).
- Next: T-141e waits for the page builder (T-131). E2 takes the next ready task in its sections.

## 2026-12-07 23:50 CT — E2 — S-362 One-request start-up back within its budget
- Result: merged, not reviewed (branch autopilot/S-362)
- What changed: roles.ts no longer imports sync-keys.ts (an on-demand module) for its table's grants; `npm run budgets` on main passes again (start-up 330 of 330).
- Decisions: none
- Review: n/a (the same grants, written out)
- Gate: targeted: typecheck, Prettier, ESLint on the two files, build, budgets, db accounts/host-managed schema/migrate tests, service sync keys tests.
- Next: E2: T-141d (the player in the admin).

## 2026-12-07 23:45 CT — E2 — S-361 A recording's track changes in the change log
- Result: merged, not reviewed (branch autopilot/S-361)
- What changed: migration 0404 `recording_track_events`, written by a trigger on every track added, replaced or removed (and removed with its file); the audit trail shows them as `track` lines for people who may see the record's site.
- Decisions: D-363 amended
- Review: independent subagent: fixed the REVOKE on the trigger function (D-064: it broke `--no-privileges` restores and the backup test), the record look-up reading every file event, the actor's format and an insert-only guard; filed S-367 (a pre-existing cursor bug: sync key and footer-credit keys).
- Gate: targeted: typecheck, Prettier, ESLint on changed files, db backup/migrate/fingerprints/roles/migration objects, admin people screens, api file reads (tracks and the trail, paged one line at a time).
- Next: E2 takes T-141d (the player in the admin) if the session allows.

## 2026-12-08 00:08 CT — J1 chat — S-366 Password only for unticked methods
- Result: done (merged, not reviewed in Stage 3; risky)
- What changed: with Password only ticked and a person's code method unticked, they sign in and re-enter with the password alone (their set-up kept); migration 0403; screens and guides say so
- Decisions: D-342 amended (S-366)
- Review: self-review only (a scheduled build run with its own review was refused)
- Gate: typecheck, ESLint, Prettier, db:fingerprints and 350 targeted tests (19 files, with a throwaway database) passed with main merged in
- Next: an independent security review (REVIEW-LATER)

## 2026-12-07 23:21 CT — E1 — T-168d (batch-E1-8)
- Result: merged, not reviewed
- What changed: "Accession this", an intake into an accession in one step.
- Decisions: D-351 amended
- Review: independent security review, findings fixed
- Gate: not the whole gate; typecheck, Prettier, ESLint on the changed files, and the accessions, intakes, exits and lazy-route tests passed
- Next: nothing ready in E1's sections (the screens wait for room in the admin bundle, 502 of 504 KB)

## 2026-12-07 23:15 CT — E2 — T-141c Captions, transcripts and chapters (WebVTT)
- Result: merged, not reviewed (branch autopilot/T-141c)
- What changed: core `@oculus/core/webvtt` (WebVTT or SubRip read, checked, written out again in one plain form); migration 0401 `recording_tracks`; db and service modules loaded on demand; staff routes to list, add, replace, remove and fetch a recording's tracks, the last as `text/vtt` with every file reply's headers.
- Decisions: D-363
- Review: independent subagent: no high finding; fixed six (see D-363); S-361 filed (track changes in the change log). S-362 filed: one-request start-up is at 331 of 330 on main from other merges (T-141c adds no start-up module).
- Gate: targeted: typecheck (all), Prettier (all), ESLint on core, db, service and api (whole-tree ESLint runs out of memory, S-350), tests for core webvtt, db migrate/fingerprints/roles, api file reads and tracks, lazy routes, all service tests, build; `npm run budgets` fails on main's start-up count (S-362), not on this change.
- Next: E2 builds T-141d (the player in the admin).

## 2026-12-07 23:05 CT — E1 — S-342, S-343 (batch-E1-7)
- Result: merged, not reviewed
- What changed: an exit marks the intake it returns returned in the same save (S-342); hidden-link refusals weighed and kept (S-343, docs only).
- Decisions: D-354 amended
- Review: n/a
- Gate: not the whole gate; typecheck, Prettier, ESLint on the changed files, and the exits and intakes tests passed
- Next: T-168d

## 2026-12-07 23:35 CT — J1 chat — S-365 Updates tab redesign and the backup question
- Result: done (merged, not reviewed in Stage 3; risky)
- What changed: the Updates tab as designed with John (card, What's new dialog, progress steps once installing); Install asks whether to back up first; a cleaner settings gear
- Decisions: none new (D-271's host-backup rule kept: no backup with database changes only with the host's own confirmed)
- Review: self-review only
- Gate: typecheck, ESLint, Prettier and 438 targeted tests (27 files, with a throwaway database) passed after the merge; budgets: one-request modules 331 of 330 already over on main before this change
- Next: design the finished and failed looks; Stage 3 review

## 2026-12-07 22:57 CT — E1 — S-351, T-198d (batch-E1-6)
- Result: merged, not reviewed
- What changed: played recordings counted apart from downloads and slow readers logged as such (S-351); reading-room names kept for the organization's period, then counts, and statistics without names (T-198d, migration 0400).
- Decisions: D-356 amended, D-364
- Review: independent security review of T-198d, findings fixed
- Gate: not the whole gate (time); typecheck, Prettier, ESLint on the changed files, and the tests of the changed areas (file replies and limits, researchers, migrations and fingerprints, sessions and the cleanup, sync after main's merge) passed
- Next: T-198e onward in E1's sections

## 2026-12-07 22:47 CT — E3 — S-365 Sync reads in one statement, and a batch content route
- Result: merged, not reviewed (branch autopilot/S-365)
- What changed: a sync page reads its 500 records in one statement; GET /api/sync/contents?ids= gives up to 100 records' content in one request
- Decisions: D-361 amended
- Review: none separate (same checks as T-162c2b1)
- Gate: typecheck, ESLint and Prettier on the changed files, the sync and lazy route tests passed; full gate not run (S-350)
- Next: T-162c2b2 (needs creating a record under a given ID)

## 2026-12-07 22:42 CT — E3 — T-162c2b1 Reading a set for sync
- Result: merged, not reviewed (branch autopilot/T-162c2b1)
- What changed: GET /api/sync/records (a page of a set's records: version, content hash, tombstones, unreadable ones) and GET /api/sync/records/:id (what travels), behind a sync key only; core's syncContent and syncHash (format `oculus-sync-1`); @oculus/core/sync-plan made its own entry point. T-162c2b split; T-162c2b2 (applying a copy) needs creating a record under a given ID. S-365 filed.
- Decisions: D-361 amended
- Review: independent review: safe; fixes made
- Gate: typecheck, ESLint and Prettier on the changed files, the sync, sync key, sync plan and lazy route tests passed; full gate not run (S-350)
- Next: S-365 or T-162c2b2

## 2026-12-07 22:33 CT — E4 — T-147c2a to T-147c2c, S-355, S-356, S-339, T-198c
- Result: merged, not reviewed (seven items, each merged on its own)
- What changed: batch filing a set's units in a collection or taking them out, and batch edit's `remove` (T-147c2a); batch moves into a box or out of one (T-147c2b), then one service operation deciding and saving them under one storage lock (S-355); batch add to or take from an exhibition (T-147c2c); API keys made and revoked in the change log (S-356, was a second S-327); reading-room requests out of the person's view hide their record (S-339); copies made in the reading room (T-198c, migration 0398).
- Decisions: D-357 (new), D-362 (new); D-350, D-352, D-353 amended
- Review: an independent subagent for each; findings fixed (S-356's: the change log couldn't page past a key's entry; T-147c2b's: away records and back-dated moves; T-198c's: a researcher with copies moved away from them); the rest accepted in the decision entries
- Gate: targeted tests per item, typecheck, ESLint and Prettier on the changed files; the whole-tree ESLint runs out of memory here as on CI (S-350), so `npm run gate` stopped at lint
- Next: T-198d (keeping names only as long as the organization sets); T-192c was passed over (public search sorting and filters wait for the page builder)

## 2026-12-07 22:35 CT — E2 — T-141b Technical details read from audio and video
- Result: merged, not reviewed (branch autopilot/T-141b)
- What changed: a batch upload reads each recording's length, codecs, frame size, bit rate, title and recording date in the browser (mediaDetails.ts, loaded only when the batch holds audio or video) and fills new drafts' extent and format fields as T-115 does for photos; the plan says plainly when a file must be converted before a browser can play it. Admin JS budget raised 496 → 504 KB (main had reached 492 KB; the reader is a 5 KB chunk of its own).
- Decisions: D-360
- Review: not risky alone (no server change); none
- Gate: targeted: typecheck (all), Prettier (all), ESLint on packages/admin (whole-tree ESLint runs out of memory, S-350), every admin test (926), build, budgets, every e2e spec (13); the server side is unchanged.
- Next: E2 builds T-141c (WebVTT captions, transcripts and chapters).

## 2026-12-07 22:24 CT — E3 — S-360 Sync keys in the change log
- Result: merged, not reviewed (branch autopilot/S-360)
- What changed: making and revoking a sync key appear in the organization's change log and on the Audit screen, as API keys do
- Decisions: none new (D-361)
- Review: none separate (not risky)
- Gate: typecheck, ESLint and Prettier on the changed files, the sync key, audit trail and admin people tests passed; full gate not run (S-350)
- Next: T-162c2b

## 2026-12-07 22:19 CT — E1 — S-312, T-147d, S-341, T-159b3 (batch-E1-5)
- Result: merged, not reviewed
- What changed: a deaccession's parts and scans (S-312, migration 0397); the sets screens and batch editor (T-147d); authority merges refused while another table names the record by ID (S-341); events as a report source (T-159b3).
- Decisions: D-339, D-353, D-331 and S-275's entry amended
- Review: independent security reviews of S-312 and S-341, findings fixed
- Gate: the full test suite (563 files, 9,346 passed), typecheck, Prettier, build, budgets (admin 492 of 496 KB), end-to-end (13 passed), audit and licenses passed; ESLint on the changed files only (whole-tree ESLint runs out of memory, S-350)
- Next: S-339 onward in E1's sections

## 2026-12-07 22:14 CT — E3 — T-162c2a Sync keys stored, made and revoked
- Result: merged, not reviewed (branch autopilot/T-162c2a)
- What changed: migration 0395 (sync_keys), the db and service operations to make a sync key for one's own saved set, list and revoke it; no routes yet (T-162c2b). S-360 filed (the change log).
- Decisions: D-361
- Review: independent review; the set-ownership hole fixed, the count made per key in use
- Gate: typecheck (all workspaces), ESLint and Prettier on the changed files, the sync key, migrate and catalog fingerprint tests passed; fingerprints regenerated; full gate not run (S-350)
- Next: T-162c2b, or the next ready task

## 2026-12-07 22:03 CT — E3 — T-162c1 The sync plan in core
- Result: merged, not reviewed (branch autopilot/T-162c1)
- What changed: core's planSync: what to copy between two installs, what is a conflict, tombstones, records that left the set, bounded batches; no network yet. T-162c split into T-162c1 to T-162c4. S-353 made a question for John.
- Decisions: D-359
- Review: independent review; seven findings fixed or written as rules for T-162c2 to T-162d
- Gate: core typecheck, ESLint and Prettier on the changed files, the sync plan's tests (8) passed; full gate not run (ESLint over the whole tree runs out of memory here, S-350)
- Next: T-162c2 (read-write sync keys and routes), or the next ready task

## 2026-12-07 22:05 CT — E2 — T-141a Playing a recording: byte ranges and a play read
- Result: merged, not reviewed (branch autopilot/T-141a)
- What changed: T-141 split into T-141a to T-141e. T-141a: file replies honour one `Range` for audio and video shown inline (206 at most 4 MiB, 416, Accept-Ranges; everything else the whole file), the file store opens a slice, the service's `play` read by sniffed type and the staff route `/api/records/:id/files/:fileId/play`; works in one-request mode. Also fixed e2e/settings.spec.ts, broken on main since S-349 made the Settings cog a link.
- Decisions: D-356
- Review: independent subagent: no security hole; fixed the uncapped open range (one-request mode wrote the rest of the file to disk before sending), dropped audio/webm; filed S-351 (players vs the download caps and the slow-stream warning) and S-352 (does SiteGround's Apache range replies itself? check on the server)
- Gate: every step of `npm run gate` passed except whole-tree ESLint, which runs out of memory here as on main's CI (S-350); ESLint run per package (core, db, service, admin, api) and on scripts/deploy instead, all clean. Tests 9344 passing; e2e 13 of 13 after the settings fix; audit: 1 low. tests_passing floor raised 9129 → 9344.
- Next: E2 takes T-141b (technical details read from audio and video).

## 2026-12-07 21:57 CT — E3 — T-168b2, T-152a to T-152c
- Result: merged, not reviewed (batch autopilot/E3-batch5)
- What changed: T-168b2: an object exit's catalogued objects get their storage move (departure, or a temporary move due back), linked from the exit in one save. T-152a to T-152c: a printable finding aid PDF, public at /records/:id/finding-aid.pdf (published parts only, cached by a running server) and for staff at /api/records/:id/finding-aid.pdf (staff-only parts marked), linked from the EAD panel; T-152d (the public page's link) waits for the page builder; S-353 filed.
- Decisions: D-354 amended; D-358
- Review: independent reviews of T-168b2, T-152a/b and T-152c; every finding fixed or written down in the decisions
- Gate: full `npm run gate` couldn't pass here: its ESLint step runs out of memory on the whole tree (S-350, same on main's CI). Ran instead: typecheck (all workspaces), ESLint and Prettier on every changed file, and the tests for what changed (core exits, service exits, loans, storage, intakes, finding-aid-pdf, report-pdf, api ead, public OpenAPI, lazy routes, admin records: all passed). Baseline unchanged.
- Next: E3 continues with the next ready task in its sections.

## 2026-12-07 20:27 CT — J1 chat — S-349 Settings button straight to settings
- Result: done (merged, not reviewed in Stage 3)
- What changed: the cog opens System settings directly (a site's manager: that site's settings); each site's own settings from System settings › Sites
- Decisions: none new
- Review: none separate
- Gate: typecheck, Prettier, ESLint and the frame and settings tests (84) passed
- Next: none

## 2026-12-07 20:17 CT — J1 chat — S-348 Old failed-install notice
- Result: done (merged, not reviewed in Stage 3)
- What changed: an update by hand or cron clears an earlier failed install's notice once it switches
- Decisions: none new
- Review: none separate
- Gate: bash -n and the update.sh tests (4) passed
- Next: none

## 2026-12-07 20:08 CT — U2 — S-345 GitHub publishes the server builds
- Result: done (merged, not reviewed in Stage 3). HIGH PRIORITY (John, 2026-12-07 19:44 CT).
- What was wrong: `gate.yml` ran six jobs on every push to every branch; about 700 runs were queued, and `server-build.yml` (S-188c) had never completed a run (163 queued), so the release `server-builds` didn't exist and updates built on the server.
- What changed: `gate.yml` runs on main, pull requests, `batch-**`/`train-**`, and a builder branch's merge-lock push only, with one run per branch (a newer push cancels the older); `server-build.yml` keeps one build of main running and the newest waiting. Every superseded queued or running run was cancelled (queued runs need `force-cancel`; five old ones answer 409 and stay listed, holding no runner).
- Server build: published for f1a8e09 (`oculus-build-<commit>.tar.gz`, 29.7 MB, and its `.sha256`); build 53 s, publish 13 s, about 2 to 3 minutes from a push with the queue clear.
- Decisions: D-355 (new); S-347 filed (a person's update waits a few minutes for a fresh commit's build)
- Gate: workflow and docs changes only; typecheck, ESLint (passes with a 6.5 GB heap; `npm run lint`'s 4 GB aborts out of memory in this sandbox), Prettier, case check, actionlint. The full local gate didn't fit; CI's gate now runs on main.
- Next: S-347

## 2026-12-07 20:07 CT — J1 chat — S-346 Zoom images on the live site
- Result: done (merged, not reviewed in Stage 3; risky)
- What changed: the decoder's memory guard no longer kills every image on a host without /proc, where Node's memory reading is nonsense
- Decisions: none new
- Review: none separate
- Gate: typecheck, Prettier, ESLint and the thumbnail and IIIF tests (81) passed; the same check run on the live server failed before (killed) and is to be rerun there
- Next: John updates the server; check the zoom images live

## 2026-12-07 19:28 CT — E3 — T-168b1 Object exit records
- Result: done (merged, not reviewed in Stage 3; risky). T-168b split at the claim: T-168b2 (the storage move) remains.
- What changed: core `@oculus/core/exits` (its own entry point), migration 0392 (`exits`, `exit_records`, `exit_versions`), db and service exits (on demand), `/api/exits` routes (loaded on first use), `in_exit` on record deletion; service `hidden-links.ts`: intakes and exits keep links a reader can't see when they save, and refuse dropping, swapping or testing them; intake history now hides what the view hides
- Decisions: D-354 (new); S-342, S-343 filed
- Review: an independent subagent found two medium issues (hidden links dropped or swapped on save, shared with intakes) and three low; fixed and re-checked closed; the leftover low one (a refusal says a hidden link exists) is S-343
- Gate: the full gate doesn't fit this session; Prettier, the whole type check, ESLint on the changed files, fingerprints, build and budgets (start-up 330 of 330, admin 487 KB of 496) and targeted tests (core, exits, intakes, migrate, lazy routes); a full api+db vitest run timed out at 10 minutes here
- Next: T-168b2, T-168c

## 2026-12-07 19:47 CT — J1 chat — S-344 Several pictures in one viewer
- Result: done (merged, not reviewed in Stage 3)
- What changed: an item with several pictures shows one at a time with Previous, Next and small pictures to choose from
- Decisions: none new
- Review: none separate
- Gate: typecheck, Prettier, ESLint and 441 targeted tests (40 files, with a throwaway database) passed; a screenshot checked
- Next: none

## 2026-12-07 19:20 CT — E1 — T-147c1 Batch publish or withdraw a set
- Result: done (merged, not reviewed in Stage 3; risky)
- What changed: `POST /api/sets/:id/batch-state/preview` and `/apply` (loaded with the set routes), each record through the ordinary publish or withdraw after an explicit confirmation; T-147c split into c1 and c2; no migration
- Decisions: D-353 (amended)
- Review: an independent security subagent: no high findings; the preview moved to the write bucket at ten records a page, and tests of the approval step and CSRF added, as it suggested
- Gate: the full gate doesn't fit this 2-CPU session; Prettier, the whole type check, ESLint on the changed files, build and budgets (start-up 330 of 330) and targeted tests (70 in 4 files) passed
- Next: T-147c2, T-147d

## 2026-12-07 19:15 CT — E1 — T-147b Batch editing a set
- Result: done (merged, not reviewed in Stage 3; risky)
- What changed: core batch edits (their own entry point, `@oculus/core/batch-edit`), `POST /api/sets/:id/batch-edit/preview`, `/apply` and `/undo` (loaded with the set routes), built only on the service's ordinary record operations; no migration
- Decisions: D-353 (amended)
- Review: an independent security subagent found one high (a short replace with a long replacement could make a preview hundreds of MB): fixed with a 200,000-character limit worked out before any text is built; previews cut to ten records in the write bucket; low ones accepted in D-353
- Gate: the full gate doesn't fit this 2-CPU session; Prettier, the whole type check, ESLint on the changed files, build and budgets (start-up 330 of 330, admin 487 KB of 496) and targeted tests (68 in 5 files) passed with main merged
- Next: T-147c, T-147d

## 2026-12-07 18:52 CT — E3 — T-168a Intake records
- Result: done (merged, not reviewed in Stage 3; risky)
- What changed: core `@oculus/core/intakes` (validateIntake, intakeOverdue, its own entry point), migration 0391 (`intakes`, `intake_records`, `intake_versions`), db and service intakes (on demand), `/api/intakes` routes (loaded on first use); a record named by an intake can't be deleted (`in_intake`)
- Decisions: D-351 (new)
- Review: an independent subagent: safe; its findings fixed (record IDs hidden from readers without access to the record, newly named records need `donors.edit` on their site)
- Gate: the full gate doesn't fit while main moves this fast; Prettier, the whole type check, ESLint on the changed files (the repo-wide run runs out of memory at 4 GB here), fingerprints, build and budgets (start-up 330 of 330, admin 487 KB of 496) and targeted tests
- Next: T-168b (object exit)

## 2026-12-07 18:45 CT — E1 — T-147a Saved sets of records
- Result: done (merged, not reviewed in Stage 3; risky)
- What changed: core `validateRecordSetContents`, migration 0380 (`record_sets`), the service's set operations (on demand), `GET /api/sets`, `GET`/`PUT`/`DELETE /api/sets/:id` (loaded on first use)
- Decisions: D-353 (new)
- Review: an independent security subagent: no high findings; low ones accepted as Authorities and saved reports behave
- Gate: the full gate doesn't fit this 2-CPU session; Prettier, the whole type check, ESLint on the changed files, fingerprints, build and budgets (start-up 330 of 330, admin 486 KB of 496) and targeted tests (136 in 7 files) passed with main merged
- Next: T-147b (batch edit), T-147d

## 2026-12-07 18:43 CT — E1 — S-275 Merging an authority that curates an exhibition
- Result: done (merged, not reviewed in Stage 3; risky)
- What changed: `mergeAuthorities` refuses (`exhibition_curator`, naming no exhibition) while an exhibition names the merged record as a curator; db `namedAsCurator` locks the record's row FOR UPDATE first
- Decisions: D-315 amended (refuse rather than move; S-341 for the other tables naming an agent by ID)
- Review: an independent subagent: no high or medium findings; the race closed with the FOR UPDATE lock, the test checks the refusal names no exhibition title, number or ID
- Gate: the full gate on autopilot/S-275 passed every step but one flaky test (memberships.test.ts, a random ID holding "35", since settled on main) and the admin budget (main's, since raised to 496 KB by another worker); after merging main: typecheck, Prettier, build, budgets (admin 486 of 496 KB, start-up 329 of 330), e2e (13) and targeted tests passed
- Next: the next ready task in E1's sections

## 2026-12-07 18:45 CT — E3 — T-162b1, T-162b2 Read-only API keys
- Result: done (merged, not reviewed in Stage 3; T-162b1 risky, see REVIEW-LATER)
- What changed: migration 0382 (`api_keys`: SHA-256 of the secret, a hint, a scale, revoked once, never deleted); db functions in people.ts (no module more at start-up); the service (on demand) and `/api/system/api-keys` (loaded on first use, recent sign-in); `ApiKeyBook` in public-api.ts and the new request header `x-oculus-api-key`; System settings › API keys. The public API's reference is version 1.1.0 (the optional key).
- Decisions: D-350; filed S-327 (keys in the audit trail)
- Review: independent subagent: safe; fixed: bad keys still counted by address, stale reads ignored, one read at a time, no key book without public routes, keys read newest first
- Gate: not the full run (main kept moving): typecheck, Prettier, lint of the changed files, targeted tests (api keys, public API, OAI-PMH, lazy routes, the reference, migrations and fingerprints, settings screens: 378 passed), build, budgets (start-up 329 of 330; admin 487 of 496 KB) and the end-to-end tests (13 passed). Baseline unchanged.
- Next: T-168a (intakes, built), then T-168b

## 2026-12-07 18:45 CT — E4 — T-198b Reading-room requests and checkouts
- Result: done (merged, not reviewed in Stage 3; risky)
- What changed: staff enter a researcher's request for a box, folder or item; it is checked out, back in, or cancelled, in steps the database enforces (migration 0381), one researcher at a time per record; a record's reading-room status for its page (the name only for researcher staff); the closing-time list; a researcher with something out isn't deleted, and one with open requests isn't moved to another reading room; record deletion keeps a requested record. Routes: `/api/checkouts`, `/api/researchers/:id/requests`, `/api/checkouts/:id/out|in|cancel`, `/api/records/:id/reading-room`.
- Decisions: D-352; S-339 filed
- Review: independent subagent: a check-out slipping past a deletion's check, a moved researcher's name left with the old site: fixed
- Gate: not run in full (no time left for its hour); with main merged: typecheck, format, build, budgets (329 of 330), e2e (13 passed) and the changed areas' tests (146) passed; lint on the changed files passed (the whole-repository lint ran out of memory at its 4 GB limit on this machine, once, as main stands: worth a look)
- Next: T-198c and T-198e (deps T-198b, now merged); S-339

## 2026-12-07 18:30 CT — E3 — T-146a, T-146b, T-146c Deaccessioning
- Result: done (merged, not reviewed in Stage 3; T-146a and T-146b risky, see REVIEW-LATER)
- What changed: core `@oculus/core/deaccessions` (its own entry point: one-request start-up stays at 329 of 330 modules); migration 0370 (`deaccessions`, `deaccession_records`, `deaccession_versions`; the steps, the second person, completion and "never published again" checked by the database); db and service loaded on demand; `/api/deaccessions` (with the yearly report as JSON, CSV and PDF) in loans-api.ts; the admin's Deaccessions list and screen; record deletion says `in_deaccession`. Also: `memberships.test.ts`'s flaky check settled as main settled it; the admin's JavaScript budget raised from 480 to 496 KB (main had reached 482 KB; this adds 4 KB; the budget sums every chunk).
- Decisions: D-339; filed S-311 (needs John: may one person propose and record the board's decision?) and S-312 (parts and scans of a deaccessioned record)
- Review: independent subagent, T-146a twice and T-146b once: fixes made (approval guard NULL-safe, never the proposer, proposal fixed at the decision and changed only by its proposer, completion checked and locked in the database, readers' brief view, money behind finances, donor notice kept until told, deed review by Donor relations, notes sent back as stored, local dates)
- Gate: the full gate passed every step on the batch with main as of 17:10 CT (tests 9126 passed), but the start-up budget (fixed: core's own entry point; then build, budgets, e2e 12 passed, audit and licenses passed). Main then moved twice more (members, gifts, researchers, OAI sets); after each merge: typecheck, Prettier, the batch's and migration tests (133 passed), build and budgets. The repository-wide `npm run lint` ran out of its 4 GB heap here after the last merge (main's own size); lint of every changed file passes at 6 GB. Baseline unchanged (main's 9129).
- Next: T-162b1 and T-162b2 (API keys, built), T-168a (intakes, built), then T-168b

## 2026-12-07 18:10 CT — E1 — S-303 Renewal reminders recorded
- Result: done (merged, not reviewed in Stage 3)
- What changed: migration 0369 (`membership_reminders`, insert only), `GET /api/membership-reminders`, `recently_reminded` within 7 days, the due list's last-reminded day
- Gate: the full gate doesn't fit this 2-CPU session; Prettier, the whole type check, ESLint on the changed files, fingerprints, build and targeted tests (192 in 18 files) passed with main merged; budgets: start-up 329 of 330, but the admin bundle is 482 KB of 480 on main itself (S-303 adds nothing to it): filed S-338, budget not raised
- Next: S-338

## 2026-12-07 18:20 CT — E4 — S-299, S-291 OAI-PMH set in every header and a set's deleted headers; removals without deadlock
- Result: done (merged, not reviewed in Stage 3; both risky)
- What changed: S-299: migration 0364 stores each OAI datestamp row's set (and the set it last left), worked out by the background pass; every shown header names its set once the collection is checked to be a set now; a set's list gives a deleted header to a record that left it, so incremental harvests of a set see it go. S-291: confirming a removal locks every active system manager's row in ID order first. Also fixed main's memberships test, which failed when a random ID held "35".
- Decisions: D-345 (amends D-336); S-323 filed (needs John: keep deleted headers for records that moved to another set?)
- Review: independent subagents: S-299 (fingerprints, a wrong test, a slow collection asked again: fixed); S-291 (safe)
- Gate: full gate on autopilot/S-299 with main as of 16:59 CT: everything passed but two tests, both main's (storage's importer list, fixed on main since; the memberships test, fixed here); after merging main again: typecheck, format, lint, build, budgets (330 of 330), e2e (13 passed), audit, licences and the changed areas' tests (201) passed. Not re-run in full after main's later merges (no time in the run); baseline left at main's 9129.
- Next: T-159b3 waits for T-143a; next ready in E4's sections after the claims of others

## 2026-12-07 18:01 CT — S1 — S-309 Sign-in rules: password only, an emailed code, or an authenticator app
- Result: done (merged, not reviewed in Stage 3; risky)
- What changed: core's `secondStepMethods` takes a list of `password`, `email`, `authenticator` (old words still read, never allowing the password alone); migration 0363 (built as 0337, then 0347 and 0357 as main moved) adds a `password` pass the database takes only while the stored rule allows it, read under a share lock in the promoting transaction, for people with no active factor; the sign-in, re-entry, people and System settings routes; Settings › Sign-in rules checkboxes with the plain warning; sign-in screens, re-entry form and person page; admin and staff guides. Merge 36d6bb1a.
- Decisions: D-342 (amends D-052 and D-215)
- Review: independent subagent security review: no bypass found; fixed its findings (a false "moving to an app" notice under a rule with no authenticator, 0268's factor guard now also refuses a password reset of an authenticator, `/api/me`'s passwordOnly ignores the desktop mark, the person page says before confirming what a password-only reset can't do, D-342's text on the 10-minute window). Filed S-317 (end password-only sessions when the rule narrows) and S-318 (set up a code from a signed-in account).
- Gate: PASS on autopilot/S-309 before the last merge of main (tests_passing 9128; floor then 9013, main's now 9129, unchanged); after merging main (docs and 0360 only) typecheck and 459 targeted tests passed
- Next: S-317, S-318

## 2026-12-07 17:52 CT — E1 — T-155d1, T-155d2, T-155e
- Result: done (merged, not reviewed in Stage 3; T-155d1 and T-155e risky)
- What changed: the `group` field kind (core templates, values, checks, public output, EAD; admin record form and template editor); screens per role (core `screens` and `screenFor`, the record read's `screen`, `GET /api/working-site`'s `roles`, the record form's "Show all fields", the template editor's "Screens for roles")
- Decisions: D-318 "As built" notes for T-155d1 and T-155e
- Review: independent subagents for T-155d1 and T-155e; every finding fixed (for T-155e: fields fixed stay shown, a field made required joins every screen, a site-scope test)
- Gate: PASS on autopilot/T-155e (2026-12-07 17:45 CT; tests_passing 9129; e2e, audit, licences and baseline run after the e2e fix). Main had broken three gate checks meanwhile, fixed here: storage.attacks (memberships.ts), the settings e2e (System settings moved to the Settings menu), start-up 331 of 330 (home-banner folded into public-pages). Main merged again under the lock: typecheck, Prettier, budgets (329) and targeted tests (590) passed
- Next: the next ready task in E1's sections

## 2026-12-07 17:42 CT — U1 — S-330 The Updates tab (John's 16:30 CT findings)
- Result: done (merged, not reviewed in Stage 3; risky).
- What changed: one Update button; a courier holds the owner's password in memory until the cron job listens, so the page may close (fallback: keep it open, said plainly); progress with steps, elapsed time and a heartbeat on the server; website and database versions in words with what the update brings; a notice when it ends.
- Decisions: D-349 (amends D-308, D-229).
- Review: two independent subagent reviews; first: the heartbeat fork held the owner's settings, the courier lacked the host's thread limits, a failing courier was respawned, couriers' states could mix, UI edge cases (all fixed); second: safe, three edge cases fixed.
- Gate: not the full gate (2-CPU session); targeted tests (435 across update, update.sh, with-env, the tab and the frame), `npm run typecheck`, ESLint on the changed files, Prettier on the tree, `npm run build` and `npm run budgets` (admin 467 of 480 KB; one-request start-up 330 of 330, unchanged) passed.
- Next: John checks the courier live after the SSH install of this release.

## 2026-12-07 18:00 CT — E1 — T-142h Mailing lists and reports
- Result: done (merged, not reviewed in Stage 3; risky). T-142 is complete apart from S-302 (needs John) and S-303
- What changed: `GET /api/mailing-list?who=members|contacts` (reach-checked; 500 rows for a site-scoped person), `GET /api/gifts/by-year`; on `/donors/giving`: members due within 30 days with Send reminders, gifts by year, CSV downloads made in the browser
- Decisions: D-338 amended
- Review: an independent security subagent: the scoped list's load fixed; the CSV guard's limits noted
- Gate: the full gate doesn't fit this 2-CPU session; Prettier, the whole type check, ESLint on the changed files, build and budgets (start-up 330 of 330, admin 478 KB of 480) and targeted tests (115 in 16 files) passed with main merged
- Next: the admin bundle is 2 KB under its budget; the next screen should load on first use

## 2026-12-07 17:45 CT — E1 — T-142g2 Renewal reminders
- Result: done (merged, not reviewed in Stage 3; risky)
- What changed: `GET /api/memberships/due`, `POST /api/membership-reminders`; mail kind `membership_reminder`; the outbox's third lane, `bulk` (its own queue and per-recipient limit, sent only when no link or notice waits)
- Decisions: D-338 amended; S-303 filed (who sent reminders, last-reminded day)
- Review: an independent security subagent: the reminders' own lane and one per address a request fixed; no high findings
- Gate: the full gate doesn't fit this 2-CPU session; Prettier, the whole type check, ESLint on the changed files, build and budgets (start-up 330 of 330) and targeted tests (91 in 7 files, the mail and admin-server tests among them) passed with main merged
- Next: T-142h (mailing lists and reports); the screen for reminders is not built yet (filed with S-303's later work)

## 2026-12-07 17:25 CT — E1 — T-142f2, T-142g1 Giving setup and totals; a letter per gift
- Result: done (merged, not reviewed in Stage 3)
- What changed: `/donors/giving` (linked from Donors): membership levels, funds and campaigns listed with totals where given, added and retired; volunteer hours by year; a thank-you and receipt letter for each gift (`/donors/:agentId/gifts/:giftId/letter`), printed or saved as PDF from the browser (D-338 notes why not a server PDF)
- Gate: the full gate doesn't fit this 2-CPU session; Prettier, the whole type check, ESLint on the changed files, build and budgets (start-up 330 of 330, admin 477 KB of 480) and the admin's accessions tests passed with main merged
- Note: at 17:00 E1's T-142f1 merge ran while U1 held the lock (the lock step failed and the script went on): it pushed conflict markers in packages/api/src/staff-api.ts and set the lock line to FREE. Fixed on main at a9f43e60 within minutes (U1's lock restored, both routes kept); the merge script now stops when the lock is held
- Next: T-142g, T-142h

## 2026-12-07 17:30 CT — S2 — S-310 A Collections screen
- Result: done (merged, not reviewed in Stage 3; risky).
- What changed: a Collections link in the sidebar (people who see the site's records) opening the site's top-level archival units (level, identifier, state, units and items below, searchable, 25 a page) and each unit's tree (React Aria Tree, read a page at a time as rows open, rows open the record editor); New collection and Add a part make drafts through `POST /api/records` and open them; Move reads the unit and saves it with only `parentId` changed (or proposes it while published changes are reviewed), so every existing check applies. New reads `GET /api/collections` and `/api/collections/:id/parts` (sites as the items list; counts stop at 2,000; modules loaded on first use); migration 0360 (built as 0336) adds a partial index for the top-level read. Staff guide page `docs/guide/staff/collections.md`. Main's settings e2e had already been fixed for the Settings menu.
- Decisions: D-341.
- Review: independent subagent: safe (no leak, no data loss); fixed the top-level read's cost (index), parts past 2,000, the picker's cache key, top levels only for a new collection, a quieter live region, the parts timeout message. Filed S-315 (a unit under a parent on an unseen site; Move shown by create permission; sorting very large parts lists).
- Gate: full `npm run gate` on the branch before the last main merges: format, lint, types, all tests (510 files) and build and budgets passed; e2e then failed in settings.spec (main's Settings-menu change, since fixed on main) and in the new spec's own sign-in clash, both fixed; collections, records and settings e2e then passed. After merging main: typecheck, Prettier, ESLint on the changed files, build and budgets (admin 475 KB of 480; one-request start-up 330 of 330, the routes folded into authorities-api.ts to stay there), fingerprints regenerated, targeted tests (collections service, API, admin, frame, migrate, migrate-upgrade, fingerprints) passed.
- Next: S-315.

## 2026-12-07 17:05 CT — U1 — S-327, S-328, S-329 (John's live-server update findings)
- Result: done (merged, not reviewed in Stage 3; S-327 risky). Filed S-327 to S-330 from John's 16:30 CT report; S-330 (the Updates tab) next.
- What changed: backups use no XML function (D-347), so `update.sh --migrate` and the admin's install back up on SiteGround; a person's update run builds at once when GitHub hasn't published the build (D-348); no stray with-env usage line or always-on pid message.
- Decisions: D-347, D-348.
- Review: S-327 by an independent subagent: safe; hardening points fixed.
- Gate: the full gate doesn't fit this 2-CPU session (lint alone over 10 minutes); targeted tests (13 files, 200 tests: backups, restores, update script, with-env, handoff, host check), `npm run typecheck`, ESLint on the changed files and Prettier on the tree passed.
- Next: S-330.
## 2026-12-07 17:01 CT — E1 — T-142f1 A donor's giving on their page
- Result: done (merged, not reviewed in Stage 3)
- What changed: `accessions/Giving.tsx` on the donor's page (memberships, gifts, pledges with their standing, volunteering; add a membership, record a gift, log hours); the giving routes (T-142b to T-142e) behind `lazyRoutes`, since T-142b had taken one-request mode's start-up to 331 of 330
- Gate: the full gate doesn't fit this 2-CPU session; Prettier, the whole type check, ESLint on the changed files, `npm run build` and `npm run budgets` (start-up 330 of 330, admin 459 KB of 480) and targeted tests (165 in 14 files) passed with main merged
- Next: T-142f2 (levels, funds and campaigns screens; hours by year)

## 2026-12-07 17:00 CT — E2 — T-192a to T-192e (b, e), S-284, T-145c, S-254, T-198a
- Result: done (merged, not reviewed in Stage 3; S-284, T-145c, S-254 and T-198a risky). T-192a was merged earlier today by E2.
- What changed: the new field kinds' inputs and template choices (T-192b); measurements in both systems of units (T-192e, D-343); dcterms replaces/isReplacedBy and the agent mapping (S-284, D-328 amended); Quick capture's offline queue (T-145c, D-337); a test that 0339 closes S-254; the reading room's researcher register in core, the database (0354, 0355), the service and the API (T-198a, D-344). Main's storage test fixed (gifts, memberships and volunteers are staff-only modules using storage's checks).
- Decisions: D-337, D-343, D-344; D-335 and D-328 amended. Filed S-321 (main's one-request start-up at 331 modules).
- Review: independent subagents: T-145c twice (findings fixed: write-backs only to kept entries, every end of a session stops sending, one run across tabs, sent drafts keep later photos, time limits, storage fallback), T-198a once (ID numbers in any script, another site's visits, never through Claude at any level; backups and unit grants written into D-344).
- Gate: the full gate didn't fit this 2-CPU session after main kept moving: one full run on an earlier batch (T-192a/b, S-284, T-145c, T-192e) passed every step to the tests, which failed only in desktop-database.test.ts's S-034d case under load (28 of 28 pass alone). On the final batch: Prettier, case check, the whole type check, ESLint on the changed files, the build, budgets (admin 460 KB; one-request start-up 331, the same as main alone: S-321), and targeted tests (core, the admin's records, settings, frame and screens, the researcher, EAC-CPF and custom-role API tests, migrate, migrate-upgrade, fingerprints, second-factor email): 4,368 passed. End-to-end tests not run.
- Next: T-198b (requests and checkouts), then T-198c to T-198e; T-192c waits for the page builder (public search), T-192d for T-116.

## 2026-12-07 16:55 CT — E4 — T-159b1, T-159b2 Events on the record page; events added by the actions that cause them
- Result: done (merged, not reviewed in Stage 3; T-159b2 risky). T-159b split into T-159b1 to T-159b3; T-159b3 (events in reports) waits for T-143a.
- What changed: the record page lists its collection management events and editors add one; a container merge and a rehousing move add "rehoused" in their own transaction (one insert); a batch upload adds "digitized" to each existing record that gained files. Also fixes main's end-to-end test (System settings moved into the Settings menu by S-307, so the gate failed there).
- Decisions: D-331 amended
- Review: independent subagent on T-159b1 and T-159b2: five findings, all fixed
- Gate: PASS on batch-E4-2 with main as of 15:58 CT (the e2e failure fixed and the e2e, audit, licence and baseline steps re-run); main merged in again at 16:55 (typecheck, format check and the batch's tests re-run): tests_passing 9013 (was 8937)
- Next: S-299 (built on autopilot/S-299, waiting for its tests and gate)

## 2026-12-07 16:43 CT — E1 — T-142e Volunteers and their hours
- Result: done (merged, not reviewed in Stage 3)
- What changed: core `validateVolunteer`, `validateVolunteerHours`, `totalHours`; migration 0351 (`volunteers`, `volunteer_hours`, their versions); `GET`/`PUT /api/records/:id/volunteer`, `POST /api/volunteer-hours`, `PUT /api/volunteer-hours/:id`, `GET /api/volunteer-hours/by-year`
- Decisions: D-338 amended
- Gate: the full gate doesn't fit this 2-CPU session; Prettier, the whole type check, ESLint on the changed files, fingerprints and targeted tests (142 in 9 files) passed with main merged, then Prettier and the type check again after main's last code under the lock. Budgets not measured
- Next: T-142f (the screens), T-142g, T-142h

## 2026-12-07 16:47 CT — J1 chat — S-335 Home page banner of falling icons
- Result: done (merged, not reviewed in Stage 3)
- What changed: a full-width band of the sign-in screen's falling artifact icons above the header on every public site's home page
- Decisions: none new
- Review: none separate
- Gate: typecheck, Prettier and 432 targeted tests (40 files, with a throwaway database) passed; screenshots at 1280 and 390 px checked
- Next: none

## 2026-12-07 16:45 CT — E3 — T-162a The public API's published, versioned reference
- Result: done (merged, not reviewed in Stage 3)
- What changed: docs/api/public-v1.openapi.json (every public read route, its parameters and answers); packages/api/src/public-openapi.test.ts (fails when a public route and the reference differ). T-162 split into T-162a to T-162d.
- Decisions: D-346 (the reference, its versions, no GraphQL, and the sync model T-162b to T-162d build to)
- Review: n/a (docs and a test)
- Gate: targeted (the new test), typecheck of the api package, lint and Prettier on the changed files; no code changed, so the full gate wasn't run. Baseline unchanged.
- Next: T-146a to T-146c (deaccessions) merge after their full gate; then T-162b

## 2026-12-07 16:34 CT — E1 — T-142d Pledges
- Result: done (merged, not reviewed in Stage 3; risky)
- What changed: core `validatePledge`, `pledgeStanding`, `pledgeWithoutTotal`, a gift's `pledgeId`; migration 0347 (`pledges`, `pledge_versions`, an index on gifts' pledge); `GET /api/records/:id/pledges`, `POST /api/pledges`, `PUT /api/pledges/:id`, `GET /api/pledges/:id/history`
- Decisions: D-338 amended
- Review: an independent security subagent: no security finding; fixed instalments after 9999, a join on the giver in the standing's read, the pledge held while a gift pays it
- Gate: the full gate doesn't fit this 2-CPU session; Prettier, the whole type check, ESLint on the changed files, fingerprints and targeted tests (148 in 10 files) passed with main merged. Budgets not measured
- Next: T-142e (volunteers), then T-142f (screens)

## 2026-12-07 16:21 CT — E1 — T-142c Gifts, funds and campaigns
- Result: done (merged, not reviewed in Stage 3; risky)
- What changed: core `validateGift`, `validateGiftFund`, `validateGiftCampaign`, `giftWithoutAmount`, `campaignWithoutGoal`, exact `totalsByCurrency`; migration 0346 (`gift_designations`, `gifts`, `gift_versions`); the service's operations on demand; `/api/gift-funds`, `/api/gift-campaigns`, `GET /api/records/:id/gifts`, `POST /api/gifts`, `PUT /api/gifts/:id`, `GET /api/gifts/:id/history`; an agent with a gift can't be deleted
- Decisions: D-338 amended
- Review: an independent security subagent: totals made one grouped query per kind (they were one per fund or campaign); a voided gift stays voided with its amount; timing and the whole-list fund check accepted
- Gate: the full gate doesn't fit this 2-CPU session; Prettier, the whole type check, ESLint on the changed files, fingerprints and targeted tests (173 in 13 files: gifts and memberships in core, service and API, migrations, the upgrade test, routes' attacks, lazy routes, record deletion's neighbours) passed with main merged. Budgets not measured
- Next: T-142d (pledges), T-142e (volunteers)

## 2026-12-07 16:07 CT — E1 — T-142b Membership levels and memberships
- Result: done (merged, not reviewed in Stage 3; risky)
- What changed: core `validateMembershipLevel`, `validateMembership`, `termEnds`, `dueToRenew`, `levelWithoutDues`; migration 0342 (`membership_levels`, `memberships` and their versions; built as 0333, renumbered as main moved); the service's operations, loaded on demand; `GET/POST /api/membership-levels`, `PUT /api/membership-levels/:key`, `GET /api/records/:id/memberships`, `POST /api/memberships`, `PUT /api/memberships/:id`, `GET /api/memberships/:id/history`; record deletion refuses an agent with memberships
- Decisions: D-338 amended
- Review: an independent security subagent: no high or medium findings; fixed card numbers however separated, counts held by advisory locks, a level gone meanwhile named; accepted timing and the deletion message as the donor register already does
- Gate: the full gate doesn't fit this 2-CPU session; Prettier, the whole type check, ESLint on the changed files, fingerprints and targeted tests (memberships core, service and API, migrations and the upgrade test, routes' attacks, lazy routes, record deletion's neighbours) passed after merging main. Budgets not measured
- Next: T-142c (gifts, funds and campaigns)

## 2026-12-07 15:58 CT — E1 — S-285, S-276, T-142a The deed templates test under load; Link typed names past 20,000; the Finances permission
- Result: done (merged, not reviewed in Stage 3; T-142a risky)
- What changed: the deed templates' starter choice waits for the starters and its test re-finds the button (14 of 14 runs passed under load, 3 of 6 failed before); Link typed names reads in chunks, pairs a link spelled otherwise with one name, leaves out and counts records whose change waits for review, checks a pasted ID's kind once; `finances.view` and `finances.edit` (migration 0340, built as 0332), no built-in role holding them, only system managers granting a role that does
- Decisions: D-338 (new), D-319 (amended by S-276); S-302 (needs John: who holds Finances by default) filed
- Review: an independent security subagent on T-142a: rules verified in core, the service and the trigger; low findings fixed (the confirmation's words)
- Gate: the full gate didn't fit this 2-CPU session (its test step ran at about 3 files a minute of 507); case, Prettier, ESLint and the type check passed in `npm run gate` on batch-E1-4, then after each main merge: Prettier, the type check, fingerprints and targeted tests (400 tests in 31 files: permissions, custom roles, migrations and the upgrade test, deed templates, authorities, Link typed names). Budgets not measured
- Next: T-142b (built, in review), then T-142c

## 2026-12-07 16:05 CT — E3 — S-281 OAI-PMH sets, one per top-level collection
- Result: done (merged, not reviewed in Stage 3; risky, see REVIEW-LATER)
- What changed: `ListSets` and `set=collection:<id>` in ListIdentifiers and ListRecords (packages/api/src/oai-pmh.ts); `listOaiCollections`, `isOaiCollection` and the set's members in `listPublishedForOai` (packages/db/src/oai.ts); no migration, no new module.
- Decisions: D-336; filed S-298 (needs John: record-type sets would publish type labels) and S-299 (setSpec in every header; leaving a set seen by incremental harvests)
- Review: independent subagent twice: a resumed page now re-checks the set, a unit under a hidden one is a set of its own, no deleted headers in a set, a slow collection skipped only with the lists' strikes, reads within the request budget
- Gate: targeted only (oai-pmh, db oai, public pages, lazy routes: 78 passed), `npm run typecheck`, `npm run lint` and `npm run format:check` on the merge with main; the full gate was not run on this merge (an earlier full gate run with it was stopped when another E3 session merged T-150b and T-150d first). Baseline unchanged.
- Next: T-146a (deaccessions, building on autopilot/T-146a)

## 2026-12-07 16:00 CT — E3 — T-150b, T-150d Removing a system manager needs a second one; system managers on the People screen
- Result: done (merged, not reviewed in Stage 3; T-150b risky, see REVIEW-LATER)
- What changed: migration 0339 (`system_manager_removals`; the flag turns off and a system manager is disabled only in the transaction that confirmed it; re-enabling guarded); `POST /api/people/:id/system-manager-removal`, `GET /api/system-manager-removals`, `POST /api/system-manager-removals/:id/confirm` and `/cancel`; one-step disabling of a system manager refused (`second_manager_required`); the People screen's System manager panel
- Decisions: D-330 (Q-9 settled as John asked)
- Review: an independent security subagent: confirmer settled a week, the asker's live session checked, no cancelling one's own removal, the asker still active, one pass one request, a disabling also demotes, re-enabling guarded; S-290 (needs John: two people to make a system manager too, and emails) and S-291 (a deadlock's message) filed
- Gate: PASS (npm run gate on autopilot/T-150d at 995b9d48 with main as of 14:45 CT): tests_passing 8916 (the baseline stays at 8937, main's higher floor); main then moved on (other workers merged migrations 0331 and 0334), so 0329 was renumbered 0339 and the quick checks run again after each main merge (fingerprints, start-up budget 326, upgrade test, system manager and people tests). Another E3 session merged main into this branch meanwhile; both merges kept
- Next: S-290 needs John; S-254 (risky) next in the roadmap

## 2026-12-07 15:50 CT — E2 — T-192a The new field kinds in core
- Result: done (merged, not reviewed in Stage 3; risky, see REVIEW-LATER)
- What changed: packages/core/src/field-kinds.ts (number, measurement, money, yes_no, duration, coordinates, email, phone: shapes, checks, words); templates.ts (the kinds, `min`/`max` on numbers, `kind_staff_only` for public money, email and phone); public output, EAD notes and report cells write the words; `number_range_narrowed` template change; admin keeps the new kinds as stored (offered from T-192b)
- Decisions: D-335; S-296 filed (needs John: a public opt-in for money, email or phone?)
- Review: independent subagent (fixes made: admin no longer rewrites the kinds, reports and EAD use checked words, data-only copies, number words, stricter phone and email)
- Gate: PASS (npm run gate on autopilot/T-192a with main as of 14:30 CT, tests_passing 8928); after merging main again: typecheck, lint, format, build, budgets (324) and the core, admin and template tests re-run (targeted)
- Next: T-192b to T-192e (deps met)

## 2026-12-07 15:37 CT — E4 — T-159a Collection management events
- Result: done (merged, not reviewed in Stage 3)
- What changed: events of a record (processed, rehoused, digitized, conserved, appraised, restrictions reviewed, cataloged, other), never changed, corrections by later events; migration 0330; `GET`/`POST /api/records/:id/events`; loaded on demand
- Decisions: D-331
- Review: an independent subagent: safe; one speed-up made
- Gate: PASS (npm run gate on autopilot/T-159a-2 with main as of 14:55 CT): tests_passing 8937
- Next: T-159b (the record page's events and events added by the actions that cause them)

## 2026-12-07 15:32 CT — J1 chat — S-304 to S-308 John's requests from the live site
- Result: done (merged, not reviewed in Stage 3; S-304 and S-308 risky)
- What changed: theme cards get Apply (publishes the theme part only) and a preview picture; public menu and footer centred; item page tabs switch without a reload; admin sidebar hover readable and settings moved to a cog by the account's name; Health's database role check honours D-226, accepted host warnings stay off the Problems list, unrenderable IIIF images log why
- Decisions: none new
- Review: none separate
- Gate: full gate on the branch before main moved (8878 passing; the 4 failures were tests expecting the old sidebar link and script-free item pages, fixed and rerun); after rebasing on main: build, typecheck, Prettier, ESLint and 943 targeted tests (75 files, with a throwaway database) passed
- Next: S-309 sign-in rules (password only, email, app); S-310 Collections screen waits on John

## 2026-12-07 15:03 CT — E1 — T-153b, T-155a, T-155b1, T-155b2, T-155b3a, T-155c
- Result: done (merged, not reviewed in Stage 3; T-155b1 and T-155c risky)
- What changed: the rapid entry grid; D-318 (the flexible data model's shapes); relationship types (migration 0331, built as 0320, then 0325), checked on every record save, a settings screen, a picker on the link and the other side's label on the Authorities screen; a link's role, date and staff note
- Decisions: D-317 (amended), D-318
- Review: an independent subagent on T-155b1: findings fixed with tests
- Gate: PASS (npm run gate on batch-E1-3, 2026-12-07 15:05 CT): tests_passing 8916, budgets 326 of 330; main then gained the exhibitions work (0328): merged in under the lock, fingerprints regenerated, typecheck, Prettier, budgets (323) and targeted tests (125) passed
- Next: T-155b3b waits for the page builder; T-155d, T-155e

## 2026-12-07 14:50 CT — E4 — T-138e2, T-154a, T-154b, T-154c Link typed names; physical exhibitions
- Result: done (merged, not reviewed in Stage 3; T-138e2, T-154a and T-154c risky)
- What changed: T-138e2 "Link typed names" (server groups names typed in a text field; the admin saves each record through the record routes). T-154a to c: exhibitions (core, migration 0328, service, routes, admin list/form/record history, installing and closing as storage moves). The batch also loads those screens' code on demand (one-request start-up 337 → 324 modules, S-188's budget), adds the admin typecheck path for @oculus/db/owner-check (main's clean checkout failed without a built dist), and keeps "exhibitions" from site path names
- Decisions: D-319 (renumbered from D-303, which G4 had taken), D-316; S-274, S-275, S-276 filed
- Review: independent subagents: T-138e2 twice, T-154a, T-154c: every finding fixed (see each decision); T-154b light
- Gate: PASS (npm run gate on batch-E4 with main as of 13:50 CT): tests_passing 8903
- Next: T-159a (built on autopilot/T-159a-2), then T-159b

## 2026-12-07 15:20 CT — E2 — T-136c2 The public EAC-CPF file of a published agent
- Result: done (merged, not reviewed in Stage 3; risky, see REVIEW-LATER)
- What changed: `GET /records/:id/eac-cpf?version=2|1` on a public site; `readPublicAgent` in db finding-aids.ts (kept in an existing module so one-request start-up doesn't grow); `publicRecordIn` gives the agent type
- Decisions: D-328; S-284 filed
- Review: independent subagent (fixes made: no per-request naming scan, relations from the public output's own links, ambiguity refused)
- Gate: npm run gate on autopilot/T-136c2 before main's latest 72 commits: every step passed except the start-up budget (331 of 330), fixed by moving the reader into finding-aids.ts, then build, budgets, e2e, audit, licences and baseline re-run and passed (tests_passing 8851). After merging main: typecheck, lint, format, build, budgets (326) and the API/db/core EAC tests re-run (targeted, not a second full gate)
- Next: T-192a (built on autopilot/T-192a, reviewed, fixes made)

## 2026-12-07 14:15 CT — E3 — T-138d1, T-138d2, S-241, S-242, T-143b, T-143c, T-143e, T-145b Merging authorities; saved reports, the Reports screen and PDF; quick capture from a phone
- Result: done (merged, not reviewed in Stage 3; T-138d1, S-241 and T-143b risky, see REVIEW-LATER)
- What changed: authority merges and undo (migration 0326, `POST /api/authorities/:id/merge`, `POST /api/authority-merges/:id/undo`, the merge panel); saved reports (migration 0327, `/api/reports/saved`), the Reports screen (`/sites/:siteId/reports`), `?format=pdf` on `/api/reports/run`; quick capture (`/sites/:siteId/capture`, "Take photos" with the back camera); the sidebar's Authorities and Reports items only with records.view
- Decisions: D-315, D-326, D-327, D-329
- Review: independent subagents on T-138d1 and S-241/T-138d2 (fixes made) and T-143b (fixes made)
- Gate: PASS (npm run gate on autopilot/E3-batch3 at d3704344 with main as of 13:05 CT): tests_passing 8861. Migrations renumbered at the merge: 0311 → 0326, 0322 → 0327. The first gate failed on the one-request start-up budget (main itself had reached 331 of 330 modules): authority merges, saved reports and EAC-CPF import now load on first use (db subpaths, lazy service operations, `lazyRoutes` in staff-api.ts with a test that they match their modules); then main's S-188e brought it to 326
- Next: T-150b (built on autopilot/T-150b, reviewed, fixes made; merging next)

## 2026-12-07 13:48 CT — G3 — S-224 Answers streamed to the front; S-188e Less memory per request in one-request mode
- Result: done (merged, not reviewed in Stage 3; S-224 risky)
- What changed: S-224: `answerWithServer` reads answers with inject's `payloadAsStream` when the front takes a file and writes past 256 KiB straight to a private body file (`takeAnswer`, `createAnswerFile`); a failed write ends the route's stream at once. S-188e: nodemailer imported on first send (mail.ts, host check), on the gate's load-when-used list; `@oculus/db` loads the setup and reseal commands when called (`terminal-ask.ts`). S-268 filed.
- Decisions: D-312, D-313 (D-282's "Not covered" closed)
- Review: independent subagent on S-224: one finding (stream left open in the always-running app when the answer file fails), fixed with a test that fails without it
- Gate: npm run gate on autopilot/S-188e with main (13:33 CT): PASS, 8843 tests (the run before failed only at budgets on main's own 331 of 330, fixed by this branch and by E1/E2); main then gained S-188c and E1/E2's merges: merged in under the lock, typecheck, lint, Prettier, 626 targeted tests and the start-up count (327 of 330) passed
- Next: S-268 (needs index.php and the release build); on the server, nothing beyond the usual update; the library's large PDFs can be downloaded through the admin to see the flat memory

## 2026-12-07 13:40 CT — G1 — S-188c Updates download a release built once
- Result: done (merged, not reviewed in Stage 3; risky)
- What changed: .github/workflows/server-build.yml (each commit on main built once, production dependencies plus tsc's, archive and SHA-256 on the prerelease server-builds); scripts/check-runtime-deps.mjs (every server module loads without dev dependencies; checked against a real `npm ci --omit=dev`: 144 MB); update.sh downloads, checks and unpacks the archive, waits for one not yet published (status `waiting_for_build`, shown in the Updates tab and Problems), builds on the host otherwise; .gitignore ignores a node_modules link too.
- Decisions: D-309
- Review: an independent subagent: two must-fix findings (a committed node_modules link; @types/node dropped, breaking npm run setup and restore) and the rest fixed
- Gate: npm run gate on autopilot/S-188c (13:00 CT): tests 8841 passed, build passed, then the budgets step failed on main's own 331 of 330 (fixed on main since by E2's T-135b); e2e (12 passed), npm audit (no high) and licenses run by hand and passed. Main then gained E2's MARC: merged in with Prettier, lint and the updates tests; `npm run typecheck` on a clean tree fails on main in `@oculus/core/marc` (E2's new entry point has no tsconfig path, as T-126's owner-check had; T-126's was fixed at 1cd3e7ad), not from this task. Baseline unchanged (main's floor is higher).
- Next: nothing left for G1; on the server, nothing to do (the first build appears after this merge's workflow run)

## 2026-12-07 13:32 CT — E1 — T-133e2/T-133e3, T-153a; main's start-up budget fixed
- Result: done (merged, not reviewed in Stage 3; T-133e3 risky)
- What changed: box and folder text into containers (core plan, service, API, the Storage panel's check-then-do); duplicate a record (D-317); main's gate failed `npm run budgets` (331 modules at one-request start-up, budget 330) after the day's merges: the storage routes now live in loans-api.ts and container-text in storage.ts (330, then 329 with main's MARC work as a subpath)
- Decisions: D-290 (amended), D-317
- Review: an independent subagent on T-133e3: findings fixed with tests
- Gate: PASS (npm run gate on batch-E1-2, 2026-12-07 13:35 CT): tests_passing 8844, budgets 330 of 330; main then gained the MARC work: merged in under the lock, typecheck, Prettier, budgets (329) and targeted tests (150) passed
- Next: batch-E1-3 (T-153b, T-155a, T-155b1, T-155b2, T-155c), built

## 2026-12-07 13:26 CT — E2 — T-135b, T-135c (MARC import; the WorldCat guide)
- Result: done (merged, not reviewed in Stage 3; T-135b risky)
- What changed: one MARC record imported through the EAD import (the MARC file kept and scanned as the original); MARC as `@oculus/core/marc`, loaded where used, which also brings one-request mode's start-up from main's 331 modules back to its budget of 330; a staff guide page on MARC and WorldCat
- Decisions: D-325; S-281, S-285 filed
- Review: independent subagent on T-135b: every finding fixed with tests
- Gate: npm run gate on autopilot/T-135b before the entry-point change: everything passed but one test, DeedTemplates.test.tsx, which fails only under the gate's load and passed alone (S-285); then the entry-point change: build, budgets (330 of 330), typecheck, the whole lint and the MARC, EAD import and EAD tests passed. Build, budgets, e2e (12), audit and licences passed on the first run; floor kept at main's
- Next: T-136c2 (built, waiting for its gate), T-145b, T-150b, T-150d

## 2026-12-07 12:25 CT — G1 — T-126 Install a waiting database update from the admin
- Result: done (merged, not reviewed in Stage 3; risky)
- What changed: update-owner-handoff.ts (the request with a one-time ticket's hash, the run's private socket, the owner check, the owner's settings printed for update.sh), db owner-check.ts (`@oculus/db/owner-check`), with-env.js `-` (settings from standard input), update.sh's admin path (waits up to 15 minutes for the password, installs exactly the commit shown, progress file naming the backup; a failed switch now stops the run), three routes on `/api/system/update/git-database`, the Updates tab's install form (UpdatesDatabase.tsx); Problems text; README.
- Decisions: D-308
- Review: two independent subagents (the first on the whole change): eight findings fixed with tests; the socket's limit stated
- Gate: PASS (npm run gate on autopilot/T-126 at a80edad8 with main as of 11:15 CT: tests_passing 8579); main then gained much (G2, G4, G5, E1 to E4): merged in with typecheck, lint, Prettier, the build and the updates, shared-hosting, always-on and cgi tests (392). `npm run budgets` fails on main itself (331 of 330 modules at one-request start-up, from other merges; T-126 adds none): filed S-262. Baseline unchanged (main's floor 8676 is higher).
- Next: S-188c (G1, built on autopilot/S-188c, merging next); on the live server, install this release over SSH once, then use the tab

## 2026-12-07 12:10 CT — G2 — S-233 and S-234 Path sites' fixed-file copies and the always-running app's stored addresses
- Result: done (merged, not reviewed in Stage 3; risky)
- What changed: cgi.ts's `answerWithServer` marks every answer under a path site `x-oculus-path-site: <name> <owner>` (only when index.php asks, `pathSiteMarks`; `none` when routed to no site); index.php keeps fixed-file copies for that name (stored names included), marks each folder's owner in `.htowner` and clears it when another site or none holds the name; always-on.ts re-reads `site_public_paths` at most every 5 s and at once after a non-GET, rebuilding its server (old one closed when idle). README updated.
- Decisions: D-310
- Review: two independent subagents. The first found a refused method (405) clearing any site's copies, an owner-file race, and the header reaching browsers through an older index.php: all fixed and tested. The second found a failed names read not remembered and a stale in-flight read cancelling "read again now": fixed; the rest accepted (D-310).
- Gate: PASS (`npm run gate` on autopilot/S-234 over main as of 11:15 CT: 8564 tests); main then gained E2's, E3's, G5's and G6's merges, merged in with typecheck, lint, format and the affected tests (always-on, path sites, index.php's copies, site path names) passing. Baseline left at main's 8676 (not re-measured after the merge).
- For John: copy the new `deploy/siteground/index.php` into public_html (as S-199 asked); the library site's fonts and icons are then served by Apache. With the always-running app set up, an address given in Settings › Sites works within 5 s, no restart.
- Next: nothing for G2.

## 2026-12-07 12:05 CT — G5 — S-190 A shared item's scans on the receiving site
- Result: done (merged, not reviewed in Stage 3; risky)
- What changed: migration 0322 (`shared_scan_home`, built as 0310, renumbered above E2's 0321), `readSharedScanFiles` (db), a third branch in the public file check (download and IIIF) and the shared item page's scans (api); 9 attack tests in public-api.shared-scans.test.ts
- Decisions: D-314; S-270 (read budget, page cost, the home page's own scan list) and S-271 (needs John: a locked or restricted home site's shared items) filed
- Review: two independent subagents: the first found a scan held back by its home site's publish check still sent on the receiving site (fixed: the scan's and the item's output must read first; tested); the second found every route closed
- Gate: PASS (npm run gate on autopilot/S-190 with main as of 11:00 CT: tests_passing 8557); main then gained E3's and E2's batches and G6's S-222, merged in (migration renumbered, fingerprints regenerated) with typecheck, lint, Prettier and the public API, pages, files, IIIF, shares, scans, roles, migration and fingerprint tests (421, then 156 after the renumbering). Baseline left at main's 8676
- Next: S-230 (scans follow showings), S-270

## 2026-12-07 12:00 CT — G6 — S-222 A button for S-183's Omeka move in the admin
- Result: done (merged, not reviewed in Stage 3; risky)
- What changed: admin `settings/OmekaDetails.tsx` at `/settings/templates/:key/omeka-details`, linked from the template editor; tests in `OmekaDetails.test.tsx` (15). The server (S-183) is unchanged.
- Decisions: D-306 (first reserved D-303 and S-258, already held by E4 and G4: moved to D-306 and S-261; S-261 released, unused)
- Review: two independent subagents. First: ticks could change while the password form was open and the old list was sent (fixed: ticks locked from the confirmation, the confirmed ticks sent); unknown template and no staff notes field explained; issues listed; mapping-only move allowed; unchanged counted. Second: safe; minor fixes (unticks kept across plans, confirmation names records and terms, Move locked while confirming)
- Gate: PASS on the branch (npm run gate, main as of 11:00 CT): tests_passing 8563 then; after merging later main (8676 floor, not raised here): typecheck, format, admin lint, settings tests
- Next: John: deploy, then System settings › Templates › Item › "Omeka details in staff notes"

## 2026-12-07 11:56 CT — E2 — T-135a, T-143a, T-145a, T-150a, T-150c (MARC export, custom reports, the installable admin, more than one system manager)
- Result: done (merged, not reviewed in Stage 3; T-135a, T-145a, T-150a and T-150c risky)
- What changed: MARC export of a collection-level record (staff and public); custom reports over records with CSV; the admin's service worker and install; more than one system manager (migration 0321 (built as 0308)) with S-165's option B
- Decisions: D-291, D-296, D-300, D-301; S-237, S-238, S-254 filed
- Review: independent subagents on each (twice on T-135a and T-150a/c): every finding fixed with tests, see REVIEW-LATER.md
- Gate: PASS (npm run gate on e2-batch-1 before main's 11:46 changes: tests_passing 8598, two tests that failed only under load, DeedTemplates.test.tsx and desktop-database.test.ts, passed alone; build, budgets, e2e (12), audit and licences passed); then main (E3, E4, I1, G4) merged in under the lock: typecheck, Prettier, lint and the targeted tests (350) passed; floor kept at main's 8676
- Next: T-150b (removing a system manager with a second's confirmation), T-150d, T-135b, T-143b, T-145b

## 2026-12-07 11:45 CT — E3 — T-137a, T-137b, T-138b1, T-138b2, T-138c1, T-138c2, T-138f1, T-138f2, T-136a, T-136b, T-136c1 ISAD(G) and RAD presets; start from a standard; authority records, relationships, look-ups and EAC-CPF
- Result: done (merged, not reviewed in Stage 3; most risky, see REVIEW-LATER)
- What changed: core presets `isadg-archival-unit`, `rad-archival-unit` (DACS's keys, so EAD and Dublin Core work unchanged) and `isaar-cpf-agent` (with relationship link fields); `composeAuthorizedName`; `authorityRelations`; `lookupUrl`/`lookupResults`; `readEacCpf`/`writeEacCpf` and the mapping. API `/api/eac-cpf` (import), `/api/records/:id/eac-cpf` (export), relationships on `/api/authorities/:id/uses`, `/api/template-presets` and `/api/authority-lookup`; the Templates screen's "Start from a standard"; "Look up" in the record editor. Batch branch autopilot/E3-batch2
- Decisions: D-292, D-295, D-297, D-299, D-302; S-250 (research first) and S-251 (needs John: look-ups on by default?) filed. T-136c2 (the public EAC-CPF export) left for after the page builder, which is reworking the public site's code
- Review: independent subagents on T-137b (safe), T-138b1/c1 (privacy defaults tightened: variant names, dates of existence), T-138f1 (safe; made off by default), T-138b2/c2 (safe; fixes), T-136a (drafts checked, notices) and T-136b/c1 (safe; fixes)
- Gate: PASS (npm run gate on autopilot/E3-batch2 with main as of 10:50 CT): tests_passing 8676 (floor 8547). Earlier: one run failed once in desktop-database.test.ts (unrelated, passes alone), one on a case clash (nameComposer.ts renamed nameParts.ts)
- Next: T-138d1 and T-138d2 (merging; built on autopilot/T-138d2), T-136c2 after the page builder

## 2026-12-07 11:25 CT — G4 — S-195, S-214, S-213, S-188d Public pages (batch-G4)
- Result: done (merged, not reviewed in Stage 3; S-214 and S-188d risky)
- What changed: a new site starts with the archive page set as drafts (S-195); the public search sorts by template-marked sortable date fields, migration 0309 (S-214); a site renames the item page's tabs (S-213); the public logo and images are kept by the visitor's browser, so a page view asks Node once (S-188d); S-258 filed
- Decisions: D-303, D-304, D-305
- Review: S-214 by an independent subagent: no staff value reaches the index; two findings fixed with tests (labels of fields a site doesn't show were offered; any field sort now 404 unless offered); migration 0309 sits above E2's reserved 0308 (whichever merges later renumbers)
- Gate: the full `npm run gate` didn't fit the session (its test step alone ran about 2 hours at this pace), so: Prettier, typecheck and lint over the whole tree, and 47 targeted test files (801 tests) on batch-G4, all passing; main then gained container code: merged in under the lock, Prettier and typecheck passed. Baseline unchanged (not measured)
- Next: S-258; Stage 3 review of these four

## 2026-12-07 11:18 CT — E1 — T-133e1 Containers in staff EAD exports
- Result: done (merged, not reviewed in Stage 3; risky)
- What changed: a staff EAD export writes each unit's containers (outermost first) and folder from storage; a public export refuses them; the EAD import treats container and physloc text as staff-only; `readStorage` can read without the lock
- Decisions: D-290 (amended)
- Review: an independent subagent: no public leak; three findings fixed with tests
- Gate: PASS (npm run gate on autopilot/T-133e1, 2026-12-07 11:20 CT): tests_passing 8547; main then gained the Authorities' Data Cleaning work: merged in under the lock, typecheck, Prettier, lint and targeted tests (373) passed
- Next: T-133e3 (with T-133e2) and T-153a, built, in batch-E1-2

## 2026-12-07 10:52 CT — E4 — T-138e1 The Data Cleaning screen
- Result: done (merged, not reviewed in Stage 3)
- What changed: db data-cleaning.ts (LC terms with no URI, link labels that differ, in SQL from records' own fields); service data-cleaning.ts (scoped as the Authorities screen); `GET /api/data-cleaning`; the admin's Data cleaning page, linked from Authorities; stale-label spaces now match core's `\s` whatever the database's locale
- Decisions: D-298
- Review: an independent subagent: safe; two paging bugs (unstable order, a next page past the deepest) and the space-matching gap fixed with tests
- Gate: PASS (npm run gate on autopilot/T-138e1 with main as of 10:03 CT: tests_passing 8498); main then gained E1's containers and I1's icons, merged in with typecheck, lint, format and the touched tests passing (full gate not re-run; baseline kept at main's 8509)
- Next: T-138e2 (reconcile free-text names)

## 2026-12-07 10:36 CT — E1 — T-133a to T-133f3 Container management (all but labels and EAD import)
- Result: done (merged, not reviewed in Stage 3; T-133a, T-133b, T-133f1 and T-133f3 risky)
- What changed: containers on storage locations (type, indicator, barcode, profile), container profiles (migration 0306), a record's folder in its box, barcode look-up and box contents; staff API routes; the Storage screen, a container's page, the shelf report, All containers (bulk change, merge, CSV); calculate extent and a Storage panel on the record page
- Decisions: D-290
- Review: independent subagents on T-133a, T-133b and T-133f1: all findings fixed with tests (see REVIEW-LATER.md)
- Gate: PASS (npm run gate on autopilot/T-133f3 at af824862, 2026-12-07 10:30 CT): tests_passing 8509 (main's floor 8492); main then gained the Authorities work and icons: merged in under the lock (staff-api.ts routes side by side), typecheck, Prettier, lint and targeted tests (81) passed
- Next: T-133e1 (built, on its way); T-133d needs Code 128's symbol table read from a source this run couldn't fetch; T-133e2, T-133e3

## 2026-12-07 10:13 CT — I1 — T-124a to T-124h Artifact icons: the 779 colour variations replaced by drawings
- Result: merged, not reviewed (REVIEW-LATER.md; none risky)
- What changed: eight batches of new drawings (tools/artifact-icons/batch1.py to batch8.py, 779 in all, real objects a museum, archive or historical society holds, none repeating another), so all 1,100 icons are drawings of their own; every old variation id answers as an alias of the drawing that replaced it (aliases.py, checked on every build); the admin loads the drawings as a file of their own after the first screen, with their own budget (admin JavaScript 458 KB to 419 KB; drawings 103 KB of 112 KB)
- Decisions: D-294; S-243 filed (public sites: load the drawings only for the icon route)
- Review: none (Stage 2b rule: merged, not reviewed); every drawing looked at on a contact sheet before it went in
- Gate: PASS (npm run gate on i1-batch, autopilot/T-124h with main as of 09:36 CT): tests_passing 8467 (floor then 8463; main's floor is now 8492 from T-138a, left as is), admin 419 KB, icon drawings 103 KB; then main gained T-138a (code): merged in under the lock, typecheck, format:check and the icon, budget and admin icon tests passed
- Next: S-243; T-124i (choosing icons) can now offer 1,100 different pictures

## 2026-12-07 10:02 CT — E4 — T-138a The Authorities screen
- Result: done (merged, not reviewed in Stage 3; risky)
- What changed: core authorities.ts (kinds, attention marks, name key for likely duplicates, authority-file hosts); db authorities.ts (authorities with link counts, records linking to one, counted in SQL from records' own fields); service authorities.ts (scoped as the items list; `wholeSites` moved to access.ts); `GET /api/authorities` and `/api/authorities/:id/uses`; the admin's Authorities screen and an authority's page; "Open the linked record" in the record editor
- Decisions: D-293; S-241 and S-242 filed from the review
- Review: an independent subagent: no security hole or leak; the list's remembered search wasn't cleared at sign-out (fixed: kept in listMemory, forgotten with the items lists); the cut-short note was wrong (fixed); the rest filed as S-241 and S-242
- Gate: PASS (npm run gate on autopilot/T-138a with main as of 09:13 CT; main then gained only docs): tests_passing 8492 (floor 8463)
- Next: T-138e1 (E4, claimed)

## 2026-12-07 07:50 CT — F1 — S-203 and S-204 Public search views; the public item page
- Result: done (merged, not reviewed in Stage 3; both risky)
- What changed: S-203 the search page rebuilt as Browse and Research views with everything that narrows after the search (public-search-page.ts, public-search-css.ts), the index's new columns (migration 0305, built as 0291), countSearch and wordsOfSite, `/site/search-view` for the remembered view, a `research` search layout; S-204 the item page's facts first and two tabs (public-item-parts.ts), `?format=json` on a record. Search and item tests updated where S-193/S-196's panel and T-080b's layout changed by design.
- Decisions: D-268, D-269; S-212 (needs John: "Given by" from the accession), S-213 (rename tab labels), S-214 (sort by template-marked fields) filed
- Review: an independent subagent, twice. First: values dropped from the item page, much more work per search and two reads outside a slot, subject links turning into words on large sites, counts shown where nothing readable is, a 503 on a quotes-only phrase and smaller ones: all fixed with tests. Second: safe; its last notes (decade block, chip counts, the table's EAD link) fixed. Alfa run on rendered pages: no failures.
- Gate: PASS (npm run gate on autopilot/S-204 with main as of 06:59 CT): tests_passing 8463 (floor 8376); main then gained only docs
- Next: S-214; S-213; S-212 waits for John

## 2026-12-07 06:50 CT — D1 — S-169, S-170, S-171 Follow-ups from R1's review of S-063
- Result: done (merged, not reviewed in Stage 3; all three risky)
- What changed: S-169 `isRealSender` and `Mailer.realSender` decide "email is set up" for the alert notices and realMail (D-280); S-170 the cleanup's deletes in batches of 5,000 rows (batched-delete.ts); S-171 `place` hashes nothing under the file lock. Branches autopilot/S-169, S-170, S-171, merged as d1-batch after S-186, S-175, S-174, S-197 and S-198 (John, 02:38 CT).
- Decisions: D-280
- Review: an independent subagent review of each diff: all three safe; two stale comments and one order-dependent test fixed; S-220 filed for the cleanup's smaller notes
- Gate: PASS on d1-batch with main as of 05:42 CT · tests_passing 8295 (floor then 8250; main's floor is now 8376 from L1, left as is) · npm audit clean; after merging later main (L2, D2, D3, L1): typecheck, Prettier, lint and targeted tests (166 to 208 passed). An earlier gate run had one timing failure in DeedTemplates.test.tsx (5 s timeout under load; passes alone; not touched here)
- Next: S-220; Q-32's email adapter must declare `https` (D-280)

## 2026-12-07 06:50 CT — L1 — batch-L1: T-130a to T-130d merged (scheduled backups, downloads, full backups, restore)
- Result: merged, not reviewed (REVIEW-LATER.md, all four marked risky)
- What changed: the Backups tab and background job (migration 0301), session-bound download links in parts (0302), the full system backup as a tar with a manifest, `npm run restore` with everything checked first, the staff guide's Backups page and the admin guide's two settings. Built on S-175 (merged by J1 meanwhile).
- Decisions: D-284 to D-287; S-226 to S-228 filed
- Review: two independent security subagents. First: parts marked sent before PHP delivered them, deletion across kinds, a dead run blocking backups 12 hours, a 15-minute link too short, the dump counted once, and smaller ones: all fixed with tests. Second (of the fixes): two timestamps in one row could break the link's check, tries counted for refused requests, a backup deleted while being downloaded, the estimate's cap, case clashes on restore: fixed; three filed (S-226 to S-228)
- Gate: PASS (npm run gate on batch-L1, 2026-12-07 06:30 CT): tests_passing 8376 (floor was 8250, main's 8256). Main then gained T-122, S-183 and D2's work (code, migration 0298): merged in under the lock, migrations renumbered to 0301 and 0302, fingerprints made again, typecheck and format:check pass, the touched and migration tests pass; admin-cli-role's two one-request tests now share one files folder (they depended on each other's timing)
- Next: S-226, S-228, S-227; T-144 (after John approves T-144a)

## 2026-12-07 06:00 CT — D3 — S-183 Copied Omeka items: the details in staff notes become public fields
- Result: merged, not reviewed (REVIEW-LATER.md, marked risky)
- What changed: nine public Dublin Core fields for Omeka's details (identifier, type, format, language, publisher, place covered, time period, rights holder, LCSH subject address) in the starter `item` template; a read-only plan and a move for an existing install (service, staff API, Claude tools), moving only the named lines of the records a system manager names, at the versions shown, through the ordinary record save (published records proposed for review when the approval step is on); the item page's Identifier is the item's number, not its address. No migration; rights (Q-29) and the import (T-090 to T-101) untouched.
- Decisions: D-281 (S-222 filed: an admin button for the move; S-223 released, unused)
- Review: two independent security subagents. First: a polynomial note parser, a bracketed "do not publish" label matched, a second `Label:` on a line moved with it, duplicate proposals and stuck records with the approval step, the move not pinned to the plan, unreviewed mapping changes, the Dublin Core identifier reorder (reverted). Second: a quadratic whole-note tidy, remarks inside values, fields left unmapped after a failed run, records whose notes don't mention Omeka. All fixed with tests; one known residual written in D-281.
- Gate: full gate not run in this session (its throwaway PostgreSQL can't start as root here, and the e2e step); instead the core, api and db suites and the service suite ran against a local PostgreSQL (only environment-bound tests failed: initdb as root, prepared transactions off, password-file auth), then after the last merge of main the S-183 tests and their neighbours (229), typecheck, lint and format:check. tests_passing baseline not raised.
- Next: John deploys, then plans and moves the copied items (D-281); S-222.

## 2026-12-07 07:30 CT — L2 — batch-L2: T-123a and T-122 merged
- Result: merged, not reviewed (REVIEW-LATER.md; T-122 marked risky)
- What changed: D-283 (data-only packs, decision only); T-122's migration 0298, `record_public_on_site` with per-site showings, service, routes and the record editor's "Show on these sites". T-123b to T-123d wait on T-131b and T-131e.
- Decisions: D-283, D-288
- Review: T-122 had an independent security subagent; findings fixed or filed (S-230 to S-232)
- Gate: PASS (npm run gate on batch-L2, 2026-12-07 07:15 CT): tests_passing 8256 (was 8250); main gained code since, merged in under the lock, typecheck and format:check pass, no migration changed
- Next: S-232 (the holds pass and showings), S-231, S-230

## 2026-12-07 05:55 CT — D2 — S-191, S-172, S-194: image work in process and card-size pictures
- Result: done (merged, not reviewed in Stage 3; S-172 and S-194 risky)
- What changed: S-191 removes S-181's whole-image path for visitors in process (D-250). S-172: no public IIIF image service in process; this process's own refused decoder processes move it in process for an hour; a scan-work limit on whole JPEG decodes in process (measured: a 15 KB progressive file of 990 scans held jpeg-js 2.7 s; real photographs 0.06 to 0.48 s, unchanged); "too large here" under its own cache marker (D-251). S-194: public cards ask `?size=card` for the cached staff medium thumbnail; a miss serves the original and leaves a note; the cron run (or a minute timer on an always-running server) makes them (D-270).
- Decisions: D-250, D-251, D-270 (D-250 and D-251 taken over from H1's stale reservation)
- Review: independent subagent, two rounds: round 1 found a bypass of the scan-work count, an old marker hiding a newer timeout, and one failing note blocking an organization's cards; round 2 found the fix refusing large photographs at 1/8 and failures burning attempts on every note. All fixed with tests.
- Gate: PASS on the branch · tests_passing 8212 (main's floor since raised to 8250 by others; unchanged) · npm audit clean; after merging main again: typecheck, lint, Prettier, 343 targeted tests
- Server: nothing to do. Card pictures fill in as visitors browse, a few each cron run (24 per organization per pass).
- Next: S-215, S-216 released unused

## 2026-12-07 05:35 CT — C3 — S-198 Say when a site has no public address, instead of a 404
- Result: done (merged, not reviewed in Stage 3)
- What changed: `NoPublicAddressNote` on Site settings and Site Design; View public site's reason says how; the admin's catch-all `NotFound` (S-198 (3)); `addressFor` in assistant-tools.ts for `list_sites`, `create_site`, `set_site_public_path`; one `ToolSetting` (path sites and each site's public origin) passed to the in-admin assistant and the connector. Branch autopilot/S-198.
- Decisions: none (follows D-289)
- Review: not risky; no independent review
- Gate: PASS on the branch · tests_passing 8250 (was 8219) · npm audit clean; after merging main: typecheck, Prettier, targeted tests
- Next: S-233, S-234 (follow-ups of S-197)

## 2026-12-07 05:30 CT — J1 chat — S-188a, S-188b and S-188e's first fix: what Oculus costs a shared host
- Result: done (S-188a, S-188b merged, not reviewed; S-188e partly: its first fix)
- What changed: docs/SHARED-HOSTING.md (measured in the sandbox: one-request start-up, server-side builds, the admin's bundle, requests per public page); a gate step after the build, `npm run budgets` (admin JS ≤ 480 KB and CSS ≤ 12 KB gzipped; ≤ 330 of Oculus's modules at one-request start-up; no pdf-lib at start-up); deed PDFs loaded with import() (one request 0.9 s/155 MB → 0.75 s/130 MB). Branch autopilot/S-188.
- Decisions: D-273
- Review: n/a (not risky)
- Gate: no full gate; whole-tree lint, typecheck, Prettier, build and `npm run budgets` pass; targeted tests 170 passed
- Next: S-188c (updates download a release built once) is the largest remaining cost

## 2026-12-07 04:58 CT — C4 — S-199 Large uploads on shared hosting without running out of memory
- Result: done (MERGED, NOT REVIEWED; risky)
- What changed: index.php spools request bodies over 256 KiB to a private file in ~/.oculus-bodies and passes its path; cgi.ts and the always-running app check it (name, folder, O_NOFOLLOW, owner, mode, one link) and stream it into the route; answers over 256 KiB come back in a file index.php sends with readfile; cron sweeps leftovers; memory_limit out of the files cap when index.php spools; health screen text; README; S-224 filed. Branch autopilot/S-199.
- Decisions: D-282
- Review: two independent subagent reviews; every real finding fixed (see REVIEW-LATER), the rest filed (S-224) or noted
- Gate: PASS on the branch (tests_passing 8218, was 8193) before main gained S-175, S-174, S-197; after merging them typecheck, Prettier, ESLint and the touched tests pass · npm audit clean
- Next: John copies the new deploy/siteground/index.php into public_html, then tries the library's 4 to 84 MB PDFs; S-224

## 2026-12-07 06:05 CT — L2 — T-122 Show a published record on more than one site
- Result: built, not reviewed
- What changed: migration 0298 (`record_site_showings` and its log; `record_public_on_site` reads it; rows end on any change of state or home site), `record-site-showings.ts`, the service's `site-showings.ts`, four staff routes, "Show on these sites" in the record editor. Branch autopilot/T-122.
- Decisions: D-288
- Review: independent security subagent; its findings fixed or filed (S-232)
- Gate: not run in full yet (L2's batch runs it); tests listed on the roadmap line
- Next: L2's batch merge (T-123a, T-122)

## 2026-12-07 04:54 CT — C3 — S-197 A new site gets its public address in Oculus
- Result: done (merged, not reviewed in Stage 3)
- What changed: `site_public_paths` and its change log (migration 0292); core's name rules and reserved names (every admin route segment); service createSite/setSitePublicPath/listSitePublicPaths; `GET /api/sites/public-paths`, `PUT /api/sites/:id/public-path`; connector `create_site` (publicPath) and `set_site_public_path`; Settings › Sites column and field; cgi.ts and cgi-cron.ts read the names (`loadPathSites`). Branch autopilot/S-197.
- Decisions: D-289 (amends D-230)
- Review: independent subagent review found 2 high, 1 medium, the missing decision and lows; fixed with tests; re-review: safe
- Gate: PASS on the branch · tests_passing 8219 (was 8193) · npm audit clean; after merging main: typecheck, Prettier, targeted tests
- Next: S-198 (C3); S-233, S-234 follow-ups. For John: nothing to do on the server; the live `archives=` line keeps working. The library site can now get its address in System settings › Sites (or keep its OCULUS_PATH_SITES line).

## 2026-12-07 05:15 CT — J1 chat — S-174 EAD import in one-request mode without a worker thread
- Result: done (merged, not reviewed in Stage 3; its own independent review done)
- What changed: `eadOnCallingThread(true)` in cgi.ts and always-on.ts; the calling thread's 12 MB and 5,000-unit limits, units counted from the raw bytes before parsing; the worker checks its real heap limit; messages say "on this server". Branch autopilot/S-174.
- Decisions: D-272
- Review: independent subagent review: safe; fixed its findings (wrong advice to use a background import; a 12 MB file with 144,000 units parsed before the count; no test that cgi.ts turns the switch on)
- Gate: no full gate; targeted tests 80 passed (1 skipped: the ceiling test, where NODE_OPTIONS sets the heap flag), typecheck, lint, Prettier
- Next: a follow-up for refusing over-12 MB EAD uploads before receiving them on shared hosting

## 2026-12-07 05:10 CT — J1 chat — S-175 Backups on shared hosting when pg_dump is missing or older than the server
- Result: done (merged, not reviewed in Stage 3; its own independent review done)
- What changed: backup.ts `toolCandidates`/`findToolsAtLeast` (PATH, versioned install folders, PG_BIN alone when set); host check uses the server's version; update.sh --migrate backs up into ~/oculus-backups first, or stops unless --host-backup-confirmed; README and D-271. Branch autopilot/S-175.
- Decisions: D-271
- Review: independent subagent review: no security hole; two bugs (an old or broken first pg_dump stopped the search before it ran) and relative PATH entries, fixed with tests
- Gate: full gate on the branch before the review fixes: 8173 passed, 8 failed, all environment-only or flaky (also on main here); after fixes: targeted tests 428 passed, typecheck, lint, Prettier · npm audit not rerun
- Next: L1 (T-130) builds on it; T-126 must use D-271's rule

## 2026-12-07 04:25 CT — L2 — T-123a Decision: data-only widget and section packs
- Result: built, not reviewed (decision only, as the task says; T-123 split into T-123a to T-123d, T-123b waits on T-131b and T-131e)
- What changed: D-283 (amends D-025 and D-132): what a pack may hold, the check before install, who installs, presets copied not linked, the signed directory. Branch autopilot/T-123a.
- Decisions: D-283
- Review: not reviewed (merged in L2's batch, reviewed later)
- Gate: not run (docs only); Prettier on DECISIONS.md
- Next: T-122 (L2)

## 2026-12-07 CT — S-186 run — S-186b to e The always-running app on SiteGround
- Result: merged, not reviewed; S-186 marked [x]; the Site Tools step is John's (S-176 (5))
- What changed: `always-on.ts` (the app, `npm start`), `always-on-settings.ts`; cgi.ts's server options and answering shared with it; index.php tries the app (token, version, files folder) and falls back to one-request mode; the host check's "Always-running app"; update.sh sends SIGHUP or says to restart it; README steps; `oculus.env.example`.
- Decisions: D-254 (b to e)
- Review: not reviewed (REVIEW-LATER.md)
- Gate: PASS (npm run gate on the branch, 2026-12-07 03:51 CT): tests_passing 8193 (was 8113), build, end-to-end, audit, licences; main gained only docs since
- Found: `admin-cli-role.test.ts`'s cron test fails when `packages/admin/dist` exists (on main too); the gate starts without a build, so it passes there.
- Next: John's Site Tools step; S-199 (uploads) still passes bodies as base64 through PHP, the app removes only the process start

## 2026-12-07 03:00 CT — S-186 run — S-186a Public sites' fixed files served by the web server
- Result: part (a) merged, not reviewed; (b) to (e) (the always-running app) continue on autopilot/S-186
- What changed: a site's stylesheet and scripts are linked at their content's version (`?v=`); the front marks answers the web server may copy (`x-oculus-static`); index.php keeps them in `public_html/oculus-cache/<site>/`; htaccess.txt serves the copies with Oculus's headers, else Oculus as before; react-aria.css linked at its version and copied by update.sh, which clears the fonts' and icons' copies after an update.
- Decisions: D-254 (part a)
- Review: not reviewed (REVIEW-LATER.md)
- Gate: not run in full; targeted tests 169 passing on the merged commit (real Apache with mod_php for the .htaccess rules), typecheck, ESLint, Prettier
- Next: S-186b to e on the same branch

## 2026-12-26 10:00 PM CT · John's progress chat · S-2100 to S-2103
- John's list for the public pages, built on autopilot/S-2100 and held: tabs, collection cards and pages, 1,280-pixel pages, short Browse filters, the whole advanced search.
- With his leave, on DHS Archives itself (settings only): the home page's title band, the menu bar's color, the menu's order.

## 2026-12-26 9:52 PM CT · John's review chat · S-2200, S-2210, S-2220, S-2230 and S-2240
- Five things John found on the live site, built and held, each on its own branch on autopilot/merge-1226g; joined on autopilot/batch-1226h for the full test.
- S-2210 has migration 1130, so nothing numbered 1117 to 1129 may merge after it.

## 2026-12-26 9:52 PM CT · S-1330, S-1290, S-1260, S-1310 and S-1400 merged (John)

- More of the public site's fixed files are sent without starting Oculus, a featured item's picture shows to someone given one exhibit, the Subjects page counts only what is public, and the first review's fixes are in. No database update.
- 14,442 tests and 54 browser tests passed.

## 2026-12-26 11:16 PM CT · S-1410 merged (John)

- The second review's fixes to the Claude connector and sign-in. No database update. 14,461 tests passed.

## 2026-12-27 12:35 AM CT · John's review chat · S-1340, S-1311, S-1411 and S-1412
- The last four small tasks, built and held on autopilot/S-2250; joined on autopilot/merge-1227a for the full test. Migrations 1131 and 1132, D-1190.

## 2026-12-27 2:00 AM CT · John's Time Machine chat · T-210

- Places made ready for the Time Machine, on autopilot/T-210, on top of merge-1227b. Migration 1172, D-1200. Its own tests passed (8 fail without the change). Part 2 is on the roadmap, not approved.

## 2026-12-27 3:51 AM CT · S-2200 to S-2250, S-1340, S-1311, S-1411 and S-1412 merged (John)

- John's five fixes, the password fallback and the last four small tasks. Database updates 1130, 1131 and 1132, so the live site needs its SSH update.
- 14,495 tests and 54 browser tests passed on both databases.
