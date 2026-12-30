# The full review, file by file

John, 2026-12-26 6:52 PM CT: "Built a review table and plan it out for the full review". It comes after runs R1 to R7 of [REVIEW-PLAN.md](REVIEW-PLAN.md), which go by risk. This one goes by file: every code file belongs to exactly one run, so none can be skipped.

**Scheduled** (John, 2026-12-27 11:21 AM CT: "Sure"). One repeating scheduled task, "Oculus full code review: next run", starts five runs a day at 1:40 AM, 6:40 AM, 11:40 AM, 4:40 PM and 9:40 PM CT, from Dec 28 at 1:40 AM. Each takes the first run below that isn't done. The times below are the plan; a run that takes longer moves the rest back.

- **Read line by line:** 1,860 files, 641,875 lines (F01 to F54).
- **Light check:** 392 files, 72,140 lines (F55): mockups, design files, translations, icon drawings and generated lists. Checked for how they are made, unsafe markup, secrets and licenses, not read line by line.
- **Tests:** 1,254 files, 408,604 lines. Each run looks at its own area's tests for what they miss, for skipped or empty tests, and for tests that can't fail. They are not read line by line.
- **Not code, so not listed:** documents, fonts, pictures and data files.

Counted on main 63fa332. The list of files is [review/files.tsv](review/files.tsv).

| Run | Area | Files | Lines | Test files | Follow-ups | Migrations and decisions (D-) | Planned start (CT) | Status |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| F01 | Claude connector and assistant | 19 | 9,362 | 17 | S-1500 to S-1509 | 1200 to 1202 | Dec 28, 1:40 AM | Done, 2026-12-28: 15 problems fixed |
| F02 | Accounts, passwords and roles | 26 | 10,527 | 22 | S-1510 to S-1519 | 1203 to 1205 | Dec 28, 6:40 AM | Done, 2026-12-28: 7 problems fixed |
| F03 | Two-step codes, sessions and visitor sign-in | 18 | 11,488 | 11 | S-1520 to S-1529 | 1206 to 1208 | Dec 28, 11:40 AM | Done, 2026-12-28: 6 problems fixed |
| F04 | Sign-in screens and setup steps | 31 | 9,598 | 29 | S-1530 to S-1539 | 1209 to 1211 | Dec 28, 4:40 PM | Done, 2026-12-28: 15 problems fixed |
| F05 | Web server: requests, limits and database connections | 39 | 14,739 | 34 | S-1540 to S-1549 | 1212 to 1214 | Dec 28, 9:40 PM | Done, 2026-12-28: 7 problems fixed |
| F06 | Web server: start-up, hosting files and address rules | 27 | 10,891 | 24 | S-1550 to S-1559 | 1215 to 1217 | Dec 29, 1:40 AM | Done, 2026-12-28: 12 problems fixed |
| F07 | Public data: what visitors may see, search and feeds | 35 | 13,645 | 42 | S-1560 to S-1569 | 1218 to 1220 | Dec 29, 6:40 AM | Done, 2026-12-29: 7 problems fixed |
| F08 | Public data: addresses other sites and pages call | 37 | 13,816 | 57 | S-1570 to S-1579 | 1221 to 1223 | Dec 29, 11:40 AM | Done, 2026-12-28: 7 problems fixed |
| F09 | Public search page, item parts and touch screens | 20 | 7,289 | 12 | S-1580 to S-1589 | 1224 to 1226 | Dec 29, 4:40 PM | Done, 2026-12-29: 11 problems fixed |
| F10 | Public pages (one very large file) | 1 | 13,926 | 12 | S-1590 to S-1599 | 1227 to 1229 | Dec 29, 9:40 PM | Done, 2026-12-29: 10 problems fixed |
| F11 | Database changes 1 of 4 | 74 | 10,151 |  | S-1600 to S-1609 | 1230 to 1232 | Dec 30, 1:40 AM | Done, 2026-12-28: 5 problems fixed |
| F12 | Database changes 2 of 4 | 84 | 9,693 |  | S-1610 to S-1619 | 1233 to 1235 | Dec 30, 6:40 AM | Done, 2026-12-28: 3 problems fixed |
| F13 | Database changes 3 of 4 | 95 | 10,336 |  | S-1620 to S-1629 | 1236 to 1238 | Dec 30, 11:40 AM | Done, 2026-12-28: 3 problems fixed |
| F14 | Database changes 4 of 4 | 63 | 6,088 |  | S-1630 to S-1639 | 1239 to 1241 | Dec 30, 4:40 PM | Done, 2026-12-28: 2 problems fixed |
| F15 | Record rules: identifiers, dates and record types | 30 | 16,556 | 47 | S-1640 to S-1649 | 1242 to 1244 | Dec 30, 9:40 PM | Done, 2026-12-28: 7 problems fixed |
| F16 | Record rules: templates, terms, deleting and versions | 22 | 14,597 | 30 | S-1650 to S-1659 | 1245 to 1247 | Dec 31, 1:40 AM | Done, 2026-12-28: 3 problems fixed |
| F17 | Approval steps, definitions and data cleaning | 9 | 6,448 |  | S-1660 to S-1669 | 1248 to 1250 | Dec 31, 6:40 AM | Done, 2026-12-28: 6 problems fixed |
| F18 | Saving and publishing records, bulk changes | 2 | 10,596 | 7 | S-1670 to S-1679 | 1251 to 1253 | Dec 31, 11:40 AM | Done, 2026-12-28: 6 problems fixed |
| F19 | Staff requests, collections and record lists | 27 | 13,124 | 45 | S-1680 to S-1689 | 1254 to 1256 | Dec 31, 4:40 PM | Done, 2026-12-28: 11 problems fixed |
| F20 | The record editing screen | 20 | 7,979 | 9 | S-1690 to S-1699 | 1257 to 1259 | Dec 31, 9:40 PM | Done, 2026-12-29: 13 problems fixed |
| F21 | File rules: storage, formats, text and scans | 27 | 14,997 | 29 | S-1700 to S-1709 | 1260 to 1262 | Jan 1, 1:40 AM | Done, 2026-12-28: 8 problems fixed |
| F22 | File handling: saving, purging, PDFs and labels | 22 | 14,899 | 18 | S-1710 to S-1719 | 1263 to 1265 | Jan 1, 6:40 AM | Done, 2026-12-28: 8 problems fixed |
| F23 | Pictures, thumbnails, reading text and cloud copies | 32 | 14,827 | 22 | S-1720 to S-1729 | 1266 to 1268 | Jan 1, 11:40 AM | Done, 2026-12-28: 13 problems fixed |
| F24 | File, upload and scanning screens | 35 | 9,867 | 19 | S-1730 to S-1739 | 1269 to 1271 | Jan 1, 4:40 PM | Done, 2026-12-29: 25 problems fixed |
| F25 | Public forms: gifts, messages and transcriptions (data) | 26 | 11,310 | 16 | S-1740 to S-1749 | 1272 to 1274 | Jan 1, 9:40 PM | Done, 2026-12-28: 6 problems fixed |
| F26 | Public forms: gifts, messages and transcriptions (screens) | 44 | 10,501 | 12 | S-1750 to S-1759 | 1275 to 1277 | Jan 2, 1:40 AM | Done, 2026-12-28: 10 problems fixed |
| F27 | NAGPRA, cultural rules and holds (data) | 21 | 9,272 | 19 | S-1760 to S-1769 | 1278 to 1280 | Jan 2, 6:40 AM | Done, 2026-12-28: 4 problems fixed |
| F28 | NAGPRA, cultural rules and holds (screens) | 34 | 8,488 | 12 | S-1770 to S-1779 | 1281 to 1283 | Jan 2, 11:40 AM | Done, 2026-12-28: 10 problems fixed |
| F29 | Accessions, deeds, loans and removals (rules) | 19 | 12,520 | 27 | S-1780 to S-1789 | 1284 to 1286 | Jan 2, 4:40 PM | Done, 2026-12-28: 8 problems fixed |
| F30 | Accessions, deeds, loans and removals (saving, forms) | 34 | 12,821 | 10 | S-1790 to S-1799 | 1287 to 1289 | Jan 2, 9:40 PM | Done, 2026-12-29: 10 problems fixed |
| F31 | Accessions, deeds, loans and removals (guided steps) | 28 | 10,344 | 10 | S-1800 to S-1809 | 1290 to 1292 | Jan 3, 1:40 AM | Done, 2026-12-29: 18 problems fixed |
| F32 | Imports and exports: finding aids, library, Omeka rules | 24 | 13,736 | 35 | S-1810 to S-1819 | 1293 to 1295 | Jan 3, 6:40 AM | Done, 2026-12-29: 14 problems fixed |
| F33 | Imports and exports: spreadsheets, PastPerfect, sync rules | 33 | 13,451 | 20 | S-1820 to S-1829 | 1296 to 1298 | Jan 3, 11:40 AM | Done, 2026-12-29: 12 problems fixed |
| F34 | Imports and exports: the jobs that run them | 33 | 13,576 | 20 | S-1830 to S-1839 | 1299 to 1301 | Jan 3, 4:40 PM | Done, 2026-12-29: 17 problems fixed |
| F35 | Import and sync screens | 24 | 8,596 | 12 | S-1840 to S-1849 | 1302 to 1304 | Jan 3, 9:40 PM | Done, 2026-12-29: 10 problems fixed |
| F36 | Backups, restores and database upkeep | 27 | 14,929 | 21 | S-1850 to S-1859 | 1305 to 1307 | Jan 4, 1:40 AM | Done, 2026-12-29: 16 problems fixed |
| F37 | Desktop version and updates | 30 | 15,180 | 28 | S-1860 to S-1869 | 1308 to 1310 | Jan 4, 6:40 AM | Done, 2026-12-29: 17 problems fixed |
| F38 | Preservation: bags, exits and copies elsewhere (data) | 24 | 11,914 | 19 | S-1870 to S-1879 | 1311 to 1313 | Jan 4, 11:40 AM | Done, 2026-12-29: 9 problems fixed |
| F39 | Preservation: file checks, copies and screens | 41 | 10,286 | 18 | S-1880 to S-1889 | 1314 to 1316 | Jan 4, 4:40 PM | Done, 2026-12-29: 10 problems fixed |
| F40 | Page builder: rules and drawing | 41 | 13,513 | 30 | S-1890 to S-1899 | 1317 to 1319 | Jan 4, 9:40 PM | Done, 2026-12-29: 13 problems fixed |
| F41 | Page builder: editing canvas and controls | 29 | 15,440 | 9 | S-1900 to S-1909 | 1320 to 1322 | Jan 5, 1:40 AM | Done, 2026-12-29: 24 problems fixed |
| F42 | Page builder: panels, saving and styles | 45 | 14,435 | 12 | S-1910 to S-1919 | 1323 to 1325 | Jan 5, 6:40 AM | Done, 2026-12-29: 16 problems fixed |
| F43 | Site pages, menus, themes (rules) | 52 | 15,702 | 38 | S-1920 to S-1929 | 1326 to 1328 | Jan 5, 11:40 AM | Done, 2026-12-29: 10 problems fixed |
| F44 | Site pages, menus, themes and exhibits (saving, screens) | 48 | 15,904 | 17 | S-1930 to S-1939 | 1329 to 1331 | Jan 5, 4:40 PM | Done, 2026-12-29: 8 problems fixed |
| F45 | Site design screens | 43 | 11,719 | 12 | S-1940 to S-1949 | 1332 to 1334 | Jan 5, 9:40 PM | Done, 2026-12-30: 13 problems fixed |
| F46 | People, researchers and members (data) | 27 | 14,456 | 20 | S-1950 to S-1959 | 1335 to 1337 | Jan 6, 1:40 AM | Done, 2026-12-29: 5 problems fixed |
| F47 | People, researchers and members (screens) | 57 | 13,424 | 22 | S-1960 to S-1969 | 1338 to 1340 | Jan 6, 6:40 AM | Done, 2026-12-30: 22 problems fixed |
| F48 | Care, conservation and inventories (data) | 43 | 16,592 | 27 | S-1970 to S-1979 | 1341 to 1343 | Jan 6, 11:40 AM | Done, 2026-12-29: 12 problems fixed |
| F49 | Care, storage moves and exhibitions (screens) | 59 | 15,267 | 11 | S-1980 to S-1989 | 1344 to 1346 | Jan 6, 4:40 PM | Done, 2026-12-29: 18 problems fixed |
| F50 | Reports, sharing and notices (data) | 27 | 9,561 | 18 | S-1990 to S-1999 | 1347 to 1349 | Jan 6, 9:40 PM | Done, 2026-12-29: 10 problems fixed |
| F51 | Email, reports and notice screens | 31 | 8,461 | 20 | S-2000 to S-2009 | 1350 to 1352 | Jan 7, 1:40 AM | Done, 2026-12-29: 10 problems fixed |
| F52 | Admin frame, home and set-up screens | 52 | 10,829 | 23 | S-2010 to S-2019 | 1353 to 1355 | Jan 7, 6:40 AM | Done, 2026-12-29: 10 problems fixed |
| F53 | Settings, templates and guided steps | 32 | 8,346 | 9 | S-2020 to S-2029 | 1356 to 1358 | Jan 7, 11:40 AM | Done, 2026-12-29: 11 problems fixed |
| F54 | WordPress plugin, scripts and build set-up | 37 | 5,863 | 209 | S-2030 to S-2039 | 1359 to 1361 | Jan 7, 4:40 PM | Done, 2026-12-29: 11 problems fixed |
| F55 | Light check: mockups, translations, icons and lists | 392 | 72,140 | 12 | S-2040 to S-2049 | 1362 to 1364 | Jan 7, 9:40 PM | Done, 2026-12-30: 10 problems fixed |
| F56 | Final check: anything changed or missed, all fixes joined, full test |  |  |  | S-2050 to S-2059 | 1365 to 1367 | Jan 8, 1:40 AM | Done, 2026-12-30: 3 problems fixed |

**Changed December 28, 2026 (John: "complete it all and merge as soon as possible"):** four chats now take these runs side by side, and one merge run tests and merges their fixes. The section JOHN'S LIST at the top of BUILD-LEAN.md says how, and wins over what is below. The planned times in the table no longer hold.

## The list and its checker

`python3 docs/review/check.py` says how much is read, what each run has left, which files changed after they were read, and which are new and belong to no run. It changes nothing.

- `python3 docs/review/check.py list F07` lists what F07 has left.
- `python3 docs/review/check.py read F07 <path> ...` marks files as read, with today's date and the version read.
- `python3 docs/review/check.py add F07 <path> ...` gives new files to a run. Give a new file to the run that has its neighbors.

## Rules for every run

The rules in [REVIEW-PLAN.md](REVIEW-PLAN.md) hold here too: one run at a time, a failing test for each finding, the hold, the marks, the full gate and what is never done. These are added:

- **Branch** `autopilot/full-<nn>`, made from main. Hold the fixes as before; the scheduled task "Oculus: build John's list" merges them once their full test has passed (John, 2026-12-27 10:42 PM CT; see JOHN'S LIST in BUILD-LEAN.md). A review run itself merges no code.
- **Read every line of every "code" file in the run's list.** Mark a file as read only when all of it was, never from a search or a summary. If the run can't finish, stop at a file's end, push, and say what is left: the next run does that first.
- **For each file ask:** does it do what it says; who can call it and is that checked; what if the input is missing, huge, wrong or sent twice; can something private get out; what does it cost a shared host; is it still used at all.
- **Follow a finding out of the run's files** as far as it goes, and fix it there too. Marks stay with each file's own run.
- **Database changes (F11 to F14):** an old migration is never edited. Judge what the database ends up with; a fix is a new migration.
- **Copied code** (Blueprint's editor, F41 and F42): a bug that Blueprint has too gets a roadmap line that says so.
- **When done,** also: push the marks in review/files.tsv and the run's row here ("Done", the date, problems fixed) with the other docs.
- **Problems found** go in `docs/review/problems.tsv`, one line each in plain words with no code terms: the run, the date, `held` (`merged` once the fix is on main), the problem, and what it could have caused.
- **Your row's Status** here is "Running" from the start of your run (push it first), then "Done, <date>" or "Part done, <date>".
- **John's review page** (https://claude.ai/artifact/RaPYc2MGmo7jHm98d19q9F): when you finish, after your docs are pushed, fetch main and run `python3 docs/review/page.py data.json` outside the repository's tracked files. Then publish only that file: the claude-artifacts `publish_files` tool, slug `c704c41a-d2c2-49eb-b241-d5ccdf48781e`, the live `base_version` from `get_artifact`, mode `patch`. Never replace index.html. If the tool isn't there, say so and go on.
- **F56** runs the checker, reads what changed since it was read and what belongs to no run, runs `npm audit`, joins every held review branch with main on `autopilot/full-all`, and runs the full gate there. The review is done when the checker says nothing is left.
