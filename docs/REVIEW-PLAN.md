# The after-build review, run by run

John, 2026-12-26 4:46 PM CT: "Pick up code review"; 5:36 PM CT: "Yes" to chats that carry it on one after another. It follows "How the review is run" in [REVIEW-LATER.md](REVIEW-LATER.md). Read this file whole and that section; grep everything else.

| Run | Area | Follow-ups | Migrations and decisions | Starts (CT) |
| --- | --- | --- | --- | --- |
| R1 | Exhibit previews, one-exhibit editors, shared items, publish dates, visitor statistics, Browse's filters | S-1400 | none | done Dec 26 |
| R2 | The Claude connector (its tools, keys, levels, uploads) and sign-in: passwords, second step, sessions, providers, visitor accounts | S-1410 to S-1419 | 1160 to 1164, D-1160 to D-1164 | done Dec 26 |
| R3 | The simulated shared host and its baseline numbers first; then public pages, sites under one address, saved copies, index.php and .htaccess, public forms | S-1420 to S-1429 | 1165 to 1169, D-1165 to D-1169 | done Dec 27 |
| R4 | Search, Browse and lists; saving, publishing, withdrawing and deleting records; bulk changes; who may see and do what | S-1430 to S-1439 | 1170 to 1174, D-1170 to D-1174 | done Dec 27 |
| R5 | Uploads, files, images and downloads; backups and restores; updates; the background job | S-1440 to S-1449 | 1175 to 1179, D-1175 to D-1179 | done Dec 27 |
| R6 | The page builder, headers and menus, standard pages, copies and versions, touch screens, lessons, Home and Settings in the admin | S-1450 to S-1459 | 1180 to 1184, D-1180 to D-1184 | done Dec 27 |
| R7 | What is still "MERGED, NOT REVIEWED": the riskiest first; then all review branches joined and the full gate | S-1460 to S-1469 | 1185 to 1189, D-1185 to D-1189 | done Dec 27 |

## After R7: the runs still needed

863 tasks in ROADMAP.md and ROADMAP-DONE.md (and 86 in ROADMAP-LATER.md) still say "MERGED, NOT REVIEWED". Runs 1 to 7 took the riskiest. No more runs by risk are needed: what is left is covered by the full review's **56 runs, F01 to F56** in [REVIEW-FULL.md](REVIEW-FULL.md), which read every code file, and which already have their own schedule (from Dec 28). Each marks the tasks whose code it finishes.

What the riskiest of it is, and the run that has it:

- how a record's own page is drawn, and the public addresses behind it: F07 to F10;
- the older sign-in screens, their database changes, and backup.ts: F04, F11 to F14, F36;
- updates by release (update-manager.ts and what it uses): F37;
- how pictures are decoded, scans read and copies sent elsewhere: F23, F38, F39;
- NAGPRA's own registers, gifts of money and donors' details: F27, F29, F30, F46;
- the Omeka, PastPerfect and newspaper imports from their files to the records: F32 to F34;
- the page builder's canvas and controls: F40 to F42.

## Rules for every run

- **One at a time.** If the run before is still pushing to its branch (a commit in the last 40 minutes and no "done" note), wait 20 minutes and look again, up to 3 hours.
- **Work on `autopilot/review-<n>`,** made from main. Merge no code to main: fixes are held until John says so. If a fix needs an earlier run's, start from that branch and say so in HELD.md.
- **Read the code, not the story of it.** Follow each way in (route, tool, form, file, address) to the database. Look for bugs; for anyone reaching what isn't theirs or isn't public; for what costs a shared host (queries for each item, whole files in memory, loops or tables without a limit, work in a request that belongs in the job, packages loaded at start-up). Limits: about 2 GB of memory, 120 seconds of processor time a process, 80 processes, 4,096 files.
- **A finding is real once a test fails for it.** Write that test, fix it, run the tests for what changed, typecheck, eslint a package at a time, prettier, and `i18n-literals` when words change. A larger problem gets a roadmap line, not a rushed fix. Never lower a baseline, skip a test or loosen a setting.
- **Mark only what was read.** A task whose code you read becomes `MERGED, REVIEWED (review run <n>, <date>: what was read; …)` in ROADMAP.md or ROADMAP-DONE.md. Leave the rest as they are and say what is left.
- **Tick files read whole.** The full review ([REVIEW-FULL.md](REVIEW-FULL.md)) comes after R7 and goes file by file. For a file you read from its first line to its last, run `python3 docs/review/check.py read <its run> <path>` and push `docs/review/files.tsv` with your docs, so it isn't read twice. Don't read extra for this.
- **John's review page:** add each problem you fix to `docs/review/problems.tsv`, write "done <date>" in your row's last column when you finish, and publish the page's numbers as "John's review page" in [REVIEW-FULL.md](REVIEW-FULL.md) says.
- **When done,** docs only on main: one HELD.md line and one roadmap line for the fixes, one PROGRESS.md note that starts "Review run <n> done", and numbers in SHARED-HOSTING.md if any were measured. Pull and try again if the push is refused.
- **Full gate:** an empty last commit with "[gate]" in its message runs it on GitHub (about an hour). Look at it before reporting; rerun alone a test that failed only for time, and fix one that depends on the clock. Lint and the admin's type check need more memory than Node takes by itself: `export NODE_OPTIONS=--max-old-space-size=5500`. To time a page or a staff task on the simulated shared host: `npm run build && node scripts/shared-host-pages.mjs` (on autopilot/review-3 until S-1420 is merged).
- **Never** touch the live server or live sites, use the Oculus connector, force-push, use git stash, delete what you didn't create, handle real passwords or keys, or use reviewer subagents.
