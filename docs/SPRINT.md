> **2026-12-21: build runs follow [BUILD-LEAN.md](BUILD-LEAN.md), which overrides this file where they differ.**

# Build sprint, then review (John, 2026-11-25)

John's instructions (2026-11-25 18:01 CT): from Monday 2026-11-30, 2:00 AM Central, several chats divide up the remaining tasks and build them at the same time. **Stage 1 is building and pushing only.** Review, merging, bug checks and security checks are **Stage 2**, which starts only once everything is built.

While this file says the sprint is in force, its rules **override** AUTOPILOT.md where they differ (one task per run, deps all `[x]`, merging after each task). All of AUTOPILOT.md's "Rules that never change" still apply: never force-push or rewrite `main`, never weaken the gate, no secrets or private data (the repo is public), no copyleft code, no code from John's private repos, never touch a live site or server, never deploy, never decide a `(needs John)` item.

**Status: Stage 3 (review later), started 2026-12-01 05:02 CT (MT1).** Stage 2b's merge trains are done: no built branch was left unmerged and no Building claim was live (MT1 merged 120 items in 14 batches, MT2 76; S-090 was claimed by S5 but never marked built and its branch had no push for over six hours, so it is a stale claim and was not merged). Work through [REVIEW-LATER.md](REVIEW-LATER.md) as "Stage 3" below says, risky and security-sensitive items first. Stage 2b's text below is kept for the record.

**S-186 goes first (John, 2026-12-04 07:37 CT).** On Monday 2026-12-07 the S-186 run (always-running app on SiteGround) starts alone at 3:08 AM CT and has full priority. Every other builder starts an hour later (L2 4:06, L1 4:07, page builder workers B1 to B5 4:10 to 4:18, then every six hours). Until S-186's first merge is on main, or until 6:08 AM CT if it hasn't merged by then, no other builder takes the merge lock or pushes to main except its claim commit; build and push your own branch meanwhile. If the S-186 run holds the lock, wait for it as the lock rules say.

**New words go in the catalog (T-139a, D-387; O4, 2026-12-08).** Admin screens (`.tsx`) and public-page modules (`packages/api/src/public-*.ts`) may not gain literal words: put them in the English catalog (`packages/core/src/catalogs/en.ts`) and show them with `t()` (admin: `packages/admin/src/i18n.ts`). `npm run i18n:check` says which file is over its allowance (`i18n-literals.json`); the test `scripts/i18n-literals.test.mjs` is part of the gate. A branch built before this rule that fails only this check after merging main may record its own files' counts with `node scripts/i18n-literals.mjs --write` in its merge commit, saying so, and file a small task to move those words; never for new work.

## Round 3: assigned batches, one merge train (John, 2026-12-14 02:09 CT)

John: "schedule as many as can run without blocking each other from pushing to github." **This section is in force for round 3 and overrides the claiming and merging steps above.**

- **No claiming.** Every task below was claimed in one commit on main by the chat that set this up. A builder works only on its own list, in order, and skips a task whose deps aren't `[x]` on main (it notes why on the task's line and goes on).
- **Builders push only their own branch** `autopilot/<builder>`. They never push to main, never touch docs/MERGE-LOCK.md, docs/SPRINT.md, docs/PROGRESS.md or docs/REVIEW-LATER.md, and edit docs/ROADMAP.md only inside their own tasks' lines. Nothing they do can block another builder's push.
- **Commit and push only finished tasks** (built, tests added and passing, typecheck clean). Each finished task's roadmap line becomes `[~] {id} BUILT, NOT MERGED ({builder}, {time}): …what was built, what's left…`. No half-finished work on the branch, so the train can merge the branch tip at any time.
- **Each run starts by merging main into its branch** (keep both sides), so conflicts stay small. If its branch got a push in the last 50 minutes, another run of the same builder is still working: stop at once.
- **Finished tasks moved (John, 2026-12-14 02:35 CT):** `[x]` tasks are now in docs/ROADMAP-DONE.md, and PROGRESS entries before 2026-12-07 in docs/archive/. A dep that isn't in ROADMAP.md but is in ROADMAP-DONE.md is done. Grep both.
- **Held tasks and budgets (John, 2026-12-14 13:48 CT):** a task line on main marked `HELD from train-M3-…` belongs to the builder named in it and is that builder's first job on its next run: fix the reason written on the line on its own branch, then push. Before every push, every builder runs `npm run build` and `npm run budgets` as well as its tests: the one-request start-up stays within its module budget and the admin bundle within 570 KB (S-419). Never raise a budget; keep new code out of start-up instead (a dynamic `import()` where it's used, not exported from a package's index or imported by anything the server loads at start; for the admin, a lazily loaded chunk). A builder turns itself off only when none of its tasks is In progress or HELD.
- **Numbers:** use only the ranges in the table. Given by John's chat, 2026-12-15 18:25 CT: migrations 0600 to 0610, D-600 to D-610 and S-610 to S-615 (N12 and N8, see their rows); hand out new numbers above these. **Clash to fix in the train (John's chat, 2026-12-15 22:10 CT):** N2 (T-139a4b) and N8 (T-194) both wrote a decision numbered D-611; when merging, keep N2's as D-611 and renumber N8's to D-612 (its entry and every reference on N8's branch). N18 used D-564 and migration 0615. Next free after these: D-613, migration 0616. Next free after round 3: D-558 (round 3 builders also used D-560 to D-563 (N18), D-578 and D-579 (N14) and D-586 to D-588 (N15), merged by train-M3-17: skip them; D-557: S-598, John's chat, 2026-12-15; D-556: given to N12 for T-175 by train-M3-15), S-563 (S-560 to S-562 filed by John on 2026-12-15; S-590 to S-597 John's optional preservation items; S-598 and S-599 John's chat, 2026-12-15: use S-600 and up next; S-601: N18's sitemap follow-up, renumbered from a second S-563 by train-M3-18, so S-602 is next) (S-550 to S-559 filed by John on 2026-12-14; S-543 beginner wizards, S-544 phone review, S-545 failing tests), migration 0597 (0592 to 0596: train-M3-18's, for N2's T-139a4b, N8's T-196c2a, N12's T-173b and T-171b1 and N18's S-440d; 0586 to 0591: train-M3-17's, for N15's S-556a and S-558a and N18's S-447, S-441, S-507 and S-418; 0584 and 0585: train-M3-16's, for N3's T-157a and N11's T-148a; with these on main, 0582 and 0583 (and any other given number below main's highest) are renumbered by the train when their tasks land; 0582: given to N7 for T-176b2 by train-M3-15; 0583: given to N12 for T-175 by train-M3-15; 0581: train-M3-14's, for N17's T-144b6; 0580: the OAI sets migration renumbered from 0551 on main, 2026-12-15; 0579: train-M3-12's, for N17's T-144b5; 0575 to 0577: train-M3-11's, for N8 and N10; 0578: given to N8 for T-196c2 by train-M3-11; 0573 and 0574: train-M3-10's, for N14 and N17; 0544: T-144b2 renumbered by train-M3-4; 0545 never used, as main passed it; 0546 to 0552: train-M3-6's renumbering; 0551 and 0553 to 0557: train-M3-7's, for N9 and N12; 0558 was given to N7 but can no longer land; 0559 to 0562: N13 (John's chat); 0563 to 0565: train-M3-8's, for N14 and N17; 0566: N7 for T-170c2b; 0566 to 0572: train-M3-9's renumbering, for N7, N1, N8, N10 and N12; next free 0573), T-201 (T-199 and T-200 given to Phases 9 and 10 by John's chat, 2026-12-15), U-014.
- **Fewer builders (John, 2026-12-16 01:25 CT: "how can we reduce usage"):** from now only four builders run: N6 (wizards: T-183, T-186 and N6's other open lines), N12 (communities and NAGPRA), N15 (record tools, with S-582 to S-585) and N18 (leftovers: T-178, T-192d, S-483, T-151, S-501, S-453, S-454, S-563, S-576, S-577, S-541, S-542, T-118b2 (newspapers batch import, on autopilot/N4) and T-190b (site setup, the rest, on autopilot/N16), and any `HELD from train-M3` line whose builder is off). Every other builder's scheduled task is off; their BUILT work is still merged by M3 from their branches. A builder that finds nothing it can build turns itself off at once; M3 turns a builder back on when it merges a task that builder is waiting on. **Follow-ups:** a new follow-up filed from now on is marked `BUILD LATER (John, 2026-12-16 triage rule)` unless it fixes a bug in round 3 work, and is not built in this round. S-192 (real placeholders) and T-167c (Blueprint widget) wait on John.
- **Reviewer R1 (John, 2026-12-16 01:35 CT: "Set one up"):** a scheduled reviewer works through docs/REVIEW-LATER.md's unchecked items in its own order (risky and security-sensitive first, the busiest paths first), one pass for bugs, security and shared-hosting cost as that file's "How the review is run" says, on branch `autopilot/R1`. It fixes what it finds with tests on its branch, ticks each item `[x] … reviewed by R1 (<date>)` with its findings, and files anything too big to fix as a roadmap line marked `BUILD LATER (John, 2026-12-16 triage rule)` with a note for John (security problems are never left for later: fix them or mark them for John at the top of REVIEW-LATER). It never pushes to main, never touches the live server or connectors, and skips the hosted-install and simulated-host steps (those wait for John). M3 merges `autopilot/R1` after the builders, like a builder branch. Numbers: the next above the highest on main and any branch, as the builders do.
- **S-544 (admin on phones, N13) to merge (John's chat, 2026-12-16 02:35 CT):** N13 is off and its branch still carries N16's paused S-127d commit; N16's branch now reverts it. The train merges N16 first and N13 right after in the same batch, so the revert cancels S-127d and only S-544 lands (check that no CJK font files or S-127d code reach main). If that fails, write `HELD from train-M3-<n>` on S-544's line so N18 fixes it.
- **N12 PAUSED (John, 2026-12-16 18:52 CT: "n12 needs to pause"):** the merge train's wake-ups must not turn N12 back on, whatever its lines wait on; only John restarts it. N12's BUILT work already on autopilot/N12 (T-171c1) is still merged as usual.
- **One merge train (M3)** is the only writer to main. Every 3 hours it takes the builders' branches with new BUILT tasks, reviews Sonnet branches' diffs (fix small things, send big ones back as a note on the task's line), renumbers a migration that would land below main's highest, runs `npm ci` and the full `npm run gate` on the combined batch, then takes the lock, marks the tasks `[x] MERGED, NOT REVIEWED (M3, …)`, adds REVIEW-LATER and PROGRESS lines and fast-forwards main. A branch that breaks the gate is left out of that batch with a note on its tasks' lines.
- **Added (John, 2026-12-14 03:54 CT: "schedule all this to get done except for the future features"):** the page builder (T-131) and everything waiting on it, the Omeka S importer (Phase 6, archive only as John scoped it on 2026-12-07; the importer is code, John's own migration run comes after), the setup wizards (T-189: S-419 was settled at 570 KB on 2026-12-08, so its held branch `autopilot/T-189` is the starting point; T-190), S-380 once John answers it, and S-127. Builders N13 to N16 below. N14 builds on top of `autopilot/N13` until the page builder parts it needs are on main.
- **John's answers (2026-12-14 03:58 to 04:01 CT):** S-380 needs publish rights (N16 builds it); Q-29 is A (a rights note, not CC0); S-140 waits (Node 22 stays); T-144a's design approved with his eight answers on T-144b's line, built by N17 below.
- **Still not in round 3:** future features (the DEFERRED loan and EAD items), S-139 (a date), S-140 (John: wait), S-426 (data work), T-051, S-034f.

| Builder | Model | Area | Branch | Tasks, in order | Numbers it may use |
|---|---|---|---|---|---|
| N1 | Opus | Sign-in and accounts | `autopilot/N1` | S-422, S-410, S-420, S-421, T-156 | D-414 to D-421; S-441 to S-446; migrations 0438 to 0443 |
| N2 | Opus | Public pages and shared items | `autopilot/N2` | S-438, S-413, S-271, S-270, S-412, S-416, S-433, S-440, T-139a4b | D-422 to D-429; S-447 to S-452; migrations 0444 to 0449 |
| N3 | Opus | Pictures, images and updates | `autopilot/N3` | S-437, T-125, S-192, T-158, T-157, S-352 | D-430 to D-437; S-453 to S-458; migrations 0450 to 0455 |
| N4 | Opus | OCR and newspapers | `autopilot/N4` | T-117c, S-414, S-394, T-117d, T-117f, S-415, T-118 | D-438 to D-445; S-459 to S-464; migrations 0456 to 0461 |
| N5 | Sonnet | Languages | `autopilot/N5` | T-139a2, T-139a3, S-397, T-139b, T-139c, T-139d | D-446 to D-453; S-465 to S-470; migrations 0462 to 0467 |
| N6 | Sonnet | Wizards | `autopilot/N6` | T-180, T-184, T-187, T-181, T-182, T-185, T-186, T-188, T-183, T-191 | D-454 to D-461; S-471 to S-476; migrations 0468 to 0473 |
| N7 | Opus | Finances, field kinds and conservation | `autopilot/N7` | S-296, S-302, S-311, T-192d, T-143d, T-170, T-176 | D-462 to D-469; S-477 to S-482; migrations 0474 to 0479 |
| N8 | Opus | Workflow, smart forms, photo tagging, books | `autopilot/N8` | T-193, T-194, T-195, T-196, T-149 | D-470 to D-477; S-483 to S-488; migrations 0480 to 0485; more (John's chat, 2026-12-15 18:25 CT): D-610, migration 0610 (T-196c2) |
| N9 | Sonnet | Standards, research tools and guides | `autopilot/N9` | S-298, S-323, S-238, S-353, T-160, T-163, T-169, T-177, U-012b, T-178, T-197 | D-478 to D-485; S-489 to S-494; migrations 0486 to 0491 |
| N10 | Opus | Multi-site and sync | `autopilot/N10` | S-230, S-231, S-232, T-162c3, T-162c4, T-162d, T-161, T-167 | D-486 to D-493; S-495 to S-500; migrations 0492 to 0497 |
| N11 | Sonnet | Hosting and operations | `autopilot/N11` | S-268, S-220, S-425, S-396, T-116, T-166, S-161, T-151, T-148 | D-494 to D-501; S-501 to S-506; migrations 0498 to 0503 |
| N12 | Opus | Communities and public contributions | `autopilot/N12` | T-172, T-173, T-174, T-171, T-175, T-140, T-165 | D-502 to D-509; S-507 to S-512; migrations 0504 to 0509; more (John's chat, 2026-12-15 18:25 CT): D-600 to D-609, S-610 to S-615, migrations 0600 to 0609 |
| N13 | Opus | Page builder | `autopilot/N13` | T-131a, T-131b, T-131c, T-131d, T-131e, T-131f, T-131o, T-131g, T-131h, T-131i, T-131j, T-131k, T-131l, T-131m, T-131n, T-131p, T-131q, T-131r, T-131v, T-131s, T-131t, T-131u | D-510 to D-517; S-513 to S-518; migrations 0510 to 0515 |
| N14 | Opus | What waits on the page builder | `autopilot/N14` | T-123b, T-123c, T-123d, S-189b, S-237, T-141e, T-152d, S-274, T-155b3b, T-198f | D-518 to D-525; S-519 to S-524; migrations 0516 to 0521 |
| N15 | Opus | Omeka S importer (Phase 6) | `autopilot/N15` | T-090, T-091, T-092, T-093, T-094, T-095, T-098, T-099, T-121, T-101, T-100 | D-526 to D-533; S-525 to S-530; migrations 0522 to 0527 |
| N16 | Opus | Setup wizards and leftovers | `autopilot/N16` | T-189, T-190, S-380, S-127 | D-534 to D-541; S-531 to S-536; migrations 0528 to 0533 |
| N17 | Opus | Digital preservation | `autopilot/N17` | T-144b (split into run-sized parts first) | D-542 to D-549; S-537 to S-542; migrations 0534 to 0539 |
| N18 | Opus | The 9 tests failing on main | `autopilot/N18` | S-545 | D-550 to D-555; S-546 to S-549; migrations 0540 to 0543 |

## Stage 2b: merge now, review later (John, 2026-11-30 17:16 CT)

John's decision (17:16 CT): **stop reviewing task by task. Merge every built branch into main now, in batches, as long as the gate passes. One chat reviews the whole list later.** Nothing is deployed, so unreviewed code on main reaches no live site. The gate is the one check that is **not** skipped: every batch passes the full `npm run gate` before it reaches main.

**Every worker except MT1 and MT2 (the merge trains):**
1. **If you hold a `Reviewing (…)` claim:** stop the review now. Commit and push your `integrate-<id>` branch with whatever fixes you've made (it doesn't have to pass the gate). Change the claim to `BUILT, NOT REVIEWED (review stopped by Stage 2b, <you>, <time>): merge from integrate-<id>` and add one line listing any findings you hadn't fixed yet. Push to main. The trains merge your integrate branch, fixes included.
2. **Don't start new reviews, and don't merge into main yourself.** The merge lock belongs to the trains now. (If your review is already done, every finding fixed and your full gate has passed, you may finish that one merge under the lock as before; then follow this section.)
3. **Then build.** Take not-started `[ ]` tasks as Stage 1 says: claim, build with tests on `autopilot/<id>` (base: main), push, mark `BUILT, NOT REVIEWED`. Don't review it; the trains merge it. Most serious first (security and data loss, then Phase 2, Phase 3 fixes, Phase 3b, Phase 4). **When none of those is left, take the Documentation tasks (U-011 to U-013, split into parts)** (John, 2026-11-30 17:43 CT). **Don't take Phase 6:** John runs the Omeka S migration himself with Claude in a separate chat (17:48 CT). Skip T-051 (deploy), `(needs John)` items, and T-009a unless its sources can be read.
4. When nothing is left to build, stop.

**The merge trains (MT1, MT2):**
1. **Pick a batch** of up to 10 ready built branches. Ready means: marked `BUILT, NOT REVIEWED`, no live `Building` claim, and every base branch is already `[x]` on main or earlier in the same batch. Merge from `integrate-<id>` when one exists (it may hold review fixes), otherwise `autopilot/<id>`. Bottom of each chain first; MT1 starts with Phases 2, 3 and 3b, MT2 with Phase 4 and its chains, and both then take whatever is left. Write `Merging (MTn, train-<n>, <time>)` on each item in the batch on main first, so the other train skips them.
2. **Build the batch** on a branch `train-<MTn>-<k>` from current main: merge each branch in order. Conflicts: keep both sides (docs: both entries; code: the combination that keeps both features' tests passing). Raise `gate-baseline.json` to what the batch measures (never lower it below main's).
3. **Run `npm ci` and the full gate on the batch branch before taking the lock.** If it fails, find the branch that broke it (drop half and rerun, or read the failure). Fix it if the fix is small and covered by a test; otherwise take that branch out of the batch, mark it `[!] HELD from train-<MTn>-<k>: <one-line reason>` on main, and rerun. Never weaken a test or the gate to make a batch pass.
4. **Take the lock** (docs/MERGE-LOCK.md, last line `LOCKED: MTn · train-<MTn>-<k> · <time>`). Merge current main into the batch. If main gained only docs since your gate, or nothing, go on. If code changed, run `npm run typecheck` and `npm run format:check` (minutes, not the full gate); if they pass, go on. If they fail, release the lock and go back to step 3.
5. **Merge and release:** mark every item in the batch `[x] MERGED, NOT REVIEWED (MTn, <date time CT>, train-<MTn>-<k>)`, add one line per item to docs/REVIEW-LATER.md (id, title, branch, risky or not, any unfixed findings noted in its claim), add one PROGRESS entry for the batch, set the lock back to `FREE`, and `git merge --ff-only` into main in that one push. Never force.
6. Repeat until no built branch is ready. Then wait for the builders' new branches, checking main every 10 minutes for up to 90 minutes. When nothing is left built and no `Building` claim is live, the train that finds this changes the Status line above to "Stage 3 (review later), started <time>" and stops.
7. A train that stops in the middle (session ends) leaves its `Merging` marks; the other train takes them over after 60 minutes with no push to `train-<MTn>-<k>`.

**Note for the trains (F5, 2026-11-30 17:50 CT): once S-080 (integrate-S-080) is in a batch or on main, every batch that adds or renumbers a migration runs `npm run db:fingerprints` after its merges and commits `packages/db/src/catalog-fingerprints.ts`** (D-190: what the catalog is after each migration, which first-time setup compares a migrated database with). Until then the gate fails in `catalog-fingerprint.test.ts`, which names the command. A conflict in that file is settled by running the command again, never by hand.

**Stage 3 (review later):** one chat at a time, which is the 2-hour build run, works through docs/REVIEW-LATER.md from the top, **risky and security-sensitive items first** (logins, roles and permissions, donor data, file uploads and downloads, public pages, anything marked risky), then the rest. For each item: read its diff on main, do Stage 2's bug and security checks, fix what it finds (test, gate, merge), and tick the line in REVIEW-LATER.md with the date and what it found. Its open-ended bug and security checks follow when the list is done. How the review is run (bug, security and efficiency checks together; a simulated shared host; the hosted install used for testing, with its rules) is in REVIEW-LATER.md's "How the review is run" (John, 2026-12-07).

**Progress counts:** `[x] MERGED, NOT REVIEWED` counts as merged for the progress chart; REVIEW-LATER.md shows how many still wait for the later review.

## John's answers (2026-12-03, chat)

- **New: T-124, artifact icons** (D-237): 1,100 icons (321 drawn, 779 colour variations), the falling icons as the sign-in artwork, icons in menus, empty screens, item lists and the public home page's tiles. Built and merged in the chat. **T-124a to T-124h** (draw about 100 a night to replace the variations) are for the nightly builds; T-124i to T-124k follow.
- **New: T-125 to T-127** (updates): Check now and Update now for servers that follow `main`; installing a waiting database update from the admin with the owner's password typed once and never stored (amends D-092 and D-227); a louder warning when the update job stops. Reserved: T-124 to T-127, D-237.

## John's answers (2026-12-01 00:10 CT)

- **Two-step sign-in methods (new task T-104):** the organization chooses which methods its people use; an emailed code is one of them; nobody is forced to use an authenticator app. This replaces D-052's "TOTP for every staff account". Details and best guesses are on T-104's roadmap line (Phase 2); the builder records them in a decision entry.
- **Desktop version (new task T-105):** when Oculus is installed as a desktop app, two-step sign-in isn't required. Details on T-105's line.
- Both touch sign-in, so they count as "most serious first" for builders and as risky in docs/REVIEW-LATER.md. Reserved: T-104, T-105 (the builder reserves its migration and decision numbers at the claim).

## John's answers (2026-12-01 02:09 CT)

- **New: T-107, the Claude connection** (risky): an on/off switch, Claude uploading files, changing data, setting up sites and building the public sites, levels of access a system manager gives (whole system or chosen sites), and Oculus reporting its own errors and bugs for Claude to diagnose and fix. Built by its own Opus chat (CL1). Reserved: T-107a to T-107f, D-210 to D-212, migrations 0260 to 0262. John's exception to D-004, recorded in D-210.

## John's answers (2026-12-01 19:29 CT)

- **Q-29 to Q-33 (T-111's hosting questions): "figure out how to solve them yourself."** Decided and written on each question's roadmap line: no single-database-role mode (setup makes the roles, or walks the person to an outside PostgreSQL); a method-override ladder for firewalls that block PUT, PATCH and DELETE; S3-compatible bucket storage built now for hosts with no lasting disk; email over HTTPS built now for hosts that block SMTP; outside PostgreSQL providers named as examples. All part of T-111; the storage, email and method-override parts are risky and each needs a decision entry.

## John's answers (2026-12-01 19:17 CT)

- **New: T-111, the host check with automatic fallbacks** (risky): Oculus tests what its host can do and picks a working option for each feature (serving, background jobs, rate limits in one-request mode, PostgreSQL tools, image work, scanning, email, files, restarts, outgoing connections), never weakening security, with a System health screen. Builds on SH-1. Details and best guesses on T-111's roadmap line. Reserved: T-111 (the builder reserves its parts, migration and decision numbers at the claim).

## John's answers (2026-12-01 14:15 CT)

- **S-154: A, as built.** System managers aren't required to use an authenticator app; one on emailed codes still can't reset someone else's authenticator. New S-163: warn them at set-up (and when the role is granted) that emailed codes are less secure. Reserved: S-163.

## John's answers (2026-12-01 11:01 CT)

- **All twenty designed themes go into Oculus (T-110):** Reading Room is always installed and the default; the other nineteen (the four other starters and the fifteen from design/public-site-themes) are offered in the Themes tab, one by one or all at once. This overturns the design notes' "five starters". Built by O8 (Opus).

## John's answers (2026-12-01 04:05 CT)

- **Q-26: B.** Ship the publisher's public update keys in the repository so new installs trust John's releases out of the box; `OCULUS_UPDATE_KEYS` still overrides, and forks replace the file. Built as S-150 (reserved).

## John's answers (2026-12-01 03:06 CT)

- **EAD follow-ups deferred:** S-121 (the admin screen for a background import) and S-122 (files past 25,000 units) wait for a later build. Nobody takes them until John says so.

## John's answers (2026-12-01 01:43 CT)

- **New: T-106, updates from GitHub** (risky): the project's GitHub Releases as the update source, a notice for system managers when a newer signed release exists, and automatic updates they can turn on (code-only releases install automatically; database-changing ones are downloaded and checked, then wait for the command on the server). Built by its own Opus chat (O6). Reserved: T-106, D-207 to D-209.

## John's answers (2026-12-01 01:18 CT)

- **Loans deferred:** T-076b2b, T-076b3, T-076b4 and S-129 (the loan screens' remaining actions, extension and renewal, condition checks, the loans accessibility pass) wait for a later build, maybe in a few weeks. Nobody takes them until John says so. T-076b1 and T-076b2, already built, merge as usual.

## John's answers (2026-12-01 00:08 CT)

- **Q-25 / S-138:** A, the desktop settings folder keeps requiring the computer's administrator, as built. Both `[x]`.
- **S-128:** A, translate "Accepted for the organization" with the rest of the deed wording (T-089's list). Now an ordinary task.
- **S-139:** stop accepting scrypt hashes six months after the Society's cutover. Waits for that date; no worker takes it before.

## John's answers (2026-11-30 22:50 CT)

All recommended answers: **Q-15** keep logging every unlock; **Q-16** B, restricted, as narrowed by **S-124** A: only people who may edit every record a loan names read its valuation, insurance, lender or borrower and terms (Donor relations doesn't); **S-125** A, a closed loan follows its record's site; **S-126** A, "kept", "renewed", "returned"; **Q-17** A, only records and their files wait for approval; **Q-18** A, as built; **Q-19** as built; **Q-20** A, every file removal waits. All marked `[x]` in ROADMAP.md; nothing to rebuild.

## John's answers (2026-11-30 22:15 CT)

- **The attorney approved, as written:** the nine starter deed templates including S-087's seven points (S-087 marked `[x]`), the legal pages draft (docs/LEGAL_PAGES.md, T-088d2), and the online deed form's e-signature wording (T-067). No wording changes. Starters still ship as draft for other organizations; the Society approves its own copies in its install. New task T-102: offer the approved legal-page wording in the Pages tab. Reserved: T-102.

## John's answers (2026-11-30 17:43 CT)

- **Q-14: A.** Keep OAI-PMH's "deleted" listing for once-public records (as built). Q-14 marked `[x]`.
- **S-095c:** a manager of **either** site an accession belongs to may remove its deed scan; logged, file kept for recovery. S-095c is now an ordinary task.
- **S-034f:** John runs the Windows 11 check himself after the build. No worker takes it.
- **Phase 6 planned** (T-090 to T-101 in ROADMAP.md): the Omeka S import and the Society's cutover. **Update 17:48: John does Phase 6 himself with Claude in a separate chat; sprint workers don't take it.**
- **Documentation now:** staff guide (U-011), admin and install guide (U-012), developer handbook (U-013).
- Reserved: T-090 to T-101, U-011 to U-013, D-192 (T-090's decision).

## John's answers (2026-11-30 04:14 CT)

John said "go with your recommendations". Build and review with these:

1. **Q-13 donor register:** A. Site managers see only donors connected to their own site; deed scans (T-066) follow the same rule. S-059 is now a normal task.
2. **Site passwords (D-128):** keep it: system managers aren't stopped by site passwords.
3. **Published file names (D-131):** keep it: public files are named by ID, not their uploaded names.
4. **No virus scanner (S-040b):** warn and keep running; never refuse to start. S-040b is now a normal task.
5. **EAD original file (D-142):** it must be virus-scanned like other uploads: new task S-074.
6. **Approval step (D-140):** keep it: only changes to published records are held; drafts are not.
7. **EAD import placeholders (D-141):** keep it.
8. **pdf-lib (MIT):** approved for the deed PDFs.
9. **Visitors and the site password (D-152, asked by T-080f1; answered 2026-11-30 10:37 CT in W2's chat, "go with your recommendations"):** keep it as built: on a site whose public access is `password`, visitors enter the same site password as staff (D-128's one password per site); no separate visitor password. The reviewer of T-080f1 drops D-152's "*For John*" note and records the answer there.

9. **Deed form wording in Spanish (W1, 2026-11-30):** filed as T-089, **on hold until John says** (marked needs John, so no worker builds it).

Still for John, not the workers: the attorney's review of the starter deed wording and the Texas unclaimed-property wording for the temporary receipt (no deed template goes public until he approves one), T-051 (deploy), and T-088g2 (W9: may the public sites set a small functional cookie so a popup shows once per visitor?).

## John's answers (2026-11-30 12:40 CT)

1. **Map with pins (T-086b):** use an outside map service (details on the roadmap line). Now a normal task.
2. **Popups shown once (T-088g2):** a small functional cookie is allowed, with a short notice to visitors. Now a normal task.
3. **Legal pages (T-088d2):** draft the starter wording now, marked as needing an attorney's review; nothing ships until John approves. Now a normal task.
4. **Deed form in other languages (T-089):** build it now; translations need John's approval before use. Now a normal task.

These four are built during Stage 2 like any filed task, then reviewed.

## Who works

- **Build workers W1 to W5**: five scheduled chats that start Monday 2:00–2:16 AM and keep going, task after task, until no work is left or their session ends.
- **The every-2-hours build run** ("build run" below): one unit of work per run, picking up whatever the workers left.
- **Manual chats** John opens (Chat AC and later letters) follow the same rules and name themselves in claims.

Each worker uses its own name (W1 … W5, "build run", or the chat letter) in every claim and note.

## Stage 1: build and push

**Which tasks count.** Every `[ ]` task in ROADMAP.md, and every `[~]` task with no live claim, except:
- `(needs John)` items, and anything waiting on John's answer (S-059 until Q-13 is answered; S-040b);
- T-051 (deploy) and U-009 (a gate run on main, done in Stage 2);
- tasks waiting on outside releases (U-004, T-001b): check once; build only if their condition is now met;
- **T-067's public use**: build it, but no deed template goes public until John approves one.

Lines already marked "BUILT, NOT MERGED", "BUILT, NOT REVIEWED" or "BUILT, NOT PUSHED" on main or on the project's work board count as built. Their branches are listed at the end of this file.

**Dependencies.** A task is ready when each of its deps is either `[x]` on main **or built on a pushed `autopilot/` branch**. If a dep is only on a branch, start your branch from that branch (merge the dep branches together first if there are several) and write the base in your claim, e.g. "base: autopilot/T-066".

**Claim it on main** (as the work board describes):
1. `git pull` main. Check the line is still `[ ]` (or a stale `[~]`, see below).
2. Change the line to: `- [~] … Building (W2, 2026-11-30 02:10 CT): branch autopilot/<id>; base: <main or branch>. Sprint: build only.`
3. Reserve any migration, decision (D-), task (T-/S-/U-) or server-rule numbers you will need in "Reserved numbers" below, in the **same commit**: always above main's highest and above every reservation listed.
4. Commit "Claim <id> (W2)" and push. If the push is rejected, pull, re-check, and pick another task if it was taken.

**Big tasks.** Split a task too big for a few hours (T-080, T-084, T-088, T-058, T-069 and others) into `a`, `b`, `c` parts in ROADMAP.md in the claim commit, claim the first part, and leave the rest `[ ]` for other workers.

**Build.**
- Work on `autopilot/<id>`. Small commits. Every feature ships with tests; every fix with a test that fails without it; follow `design/DESIGN.md` for anything a person sees. Log hard-to-change choices as DECISIONS entries on your branch.
- **Push your branch after every meaningful step**, so nothing is lost if the session ends.
- Before calling it built, run the tests for the packages you changed, `npm run typecheck`, and lint and Prettier on the changed files. The full gate is optional in Stage 1.
- **Do not merge code into main. Do not run the independent review.** Don't mark `[x]`, and don't change `PROGRESS.md`'s past entries or `gate-baseline.json`.
- Use your own `TMPDIR` and `OCULUS_E2E_PORT`; never point a test at a real `OCULUS_FILES_DIR`; stop only processes you started. A `TMPDIR` made so that PostgreSQL's own account can reach it gets mode 1777 (as `/tmp`), never 777 without the sticky bit: Oculus refuses settings folders below a folder others can rename things in (S-034c). Since S-100 the desktop tests no longer depend on it (they fall back to `.gate/tmp`), but other tools may.

**When it's built**, change the line on main to:
`- [~] … BUILT, NOT REVIEWED (W2, <date time>): branch autopilot/<id>, last commit <sha>; base: <…>; tests run: <…>. For the reviewer: <what is risky and what to check>.`
Add a short PROGRESS.md entry at the top (session = your name, Result: built, not reviewed), commit "Built <id> (W2)", push main, and take the next task.

**Stale claims.** A `Building (…)` claim older than 6 hours whose branch has had no push for 6 hours is abandoned. Take it over from its branch (or fresh if there's none) by changing the name and time in the claim.

**Questions.** Nobody is watching. Make the best guess, record it in a decision entry, and list anything John must look at in your PROGRESS entry.

**Stage 1 is finished** when no task above is `[ ]` and ready, and no `Building (…)` claim is live. The run that sees this changes the status line at the top to Stage 2 and pushes. A worker that finds no ready task while others are still building may wait for them only if its session allows; otherwise it stops.

## Stage 2: review, bug check, security check, merge

Take built branches **one at a time**, in dependency order (a branch before anything built on top of it). For each:

**Two levels of review (John, 2026-11-30 12:29 CT, to save usage).** Re-read this section before each review claim. Decide the level from the branch's diff and task line, and write it in the claim ("Reviewing (W3, …, full)" or "…, light"):

- **Full review: steps 1–8 below, unchanged,** if the task is marked `(risky)` or the diff touches any of: sign-in, sessions, roles, permissions or invitations; passwords, tokens, keys or crypto; anything that decides what reaches public output, the public host or OAI/IIIF/EAD exports (the published/private boundary); uploads, stored files, file paths, virus scanning or the purge; outbound requests; database migrations, triggers, grants or SECURITY DEFINER functions; deleting, moving or overwriting records; concurrency, locks or time limits; the update and restore tools. **When in doubt, full.**
- **Light review for everything else** (admin screens that only call existing checked routes, themes and theme data, docs, tests, starter content, layout and styling): do steps 1, 2, 4, 6, 7 and 8, and skip steps 3 and 5 (no independent subagent, no separate security pass). The bug check in step 4 still covers wrong results, crashes, edge cases and accessibility. If the bug check turns up anything in the full-review list, switch to a full review.


1. **Claim the review** on its ROADMAP line: `Reviewing (W3, <date time>)`. Commit "Review claim <id> (W3)" and push main; on rejection pull and pick another.
2. Pull main and merge it into `integrate-<id>`. **Renumber** the branch's migrations and decision entries above main's highest if needed, and fix every reference. Since S-065 merged (W17, 2026-11-30): a migration that changes an existing table (`ALTER TABLE … ADD/DROP/ALTER/RENAME`, `UPDATE`, `DELETE FROM`) must also be named in `COVERED` in `packages/db/src/migrate-upgrade.test.ts`, with rows in that test's seed for what it changes, or the gate fails there (D-122). Since S-080 merged (F5, 2026-11-30): **every branch with a migration runs `npm run db:fingerprints` after the merge and renumbering, and commits `packages/db/src/catalog-fingerprints.ts`** (what the catalog is after each migration, which first-time setup compares a migrated database with, D-190); a conflict in that file is settled by running the command again, never by hand, and the gate fails in `catalog-fingerprint.test.ts`, naming the command, until it is done.
3. **Independent review:** start a separate subagent that has not seen the work, give it only `git diff main...integrate-<id>`, the task line and AUTOPILOT.md step i's instruction. For branches whose notes say they had reviews before, still review what changed since.
4. **Bug check:** read the change and its least-tested paths for wrong results, crashes, broken edge cases, data loss, concurrency problems and accessibility failures in anything a person sees. Write a test that fails for each real bug, then fix it.
5. **Security check:** check the change against OWASP ASVS and the plan's Security risk: auth and permission checks, input handling, escaping, file paths, outbound requests, tokens, and above all private data reaching public output. Each real hole gets a test that tries the attack, then the fix.
6. Fix every real finding. Re-run the review once if the fixes were substantial. File anything you can't fix as a roadmap task (it is built in Stage 2 like any other, then reviewed).
7. Run `npm ci` and the **full gate** while you hold the **merge lock** (below). It must pass.
8. Mark the task `[x]` with a "Done" note, add a PROGRESS entry, raise `gate-baseline.json` (never lower it), `git merge --ff-only` into main, push, and release the lock in the same push. Never force.

**The merge lock (John, 2026-11-30 16:54 CT): one merge at a time, so a passing gate isn't thrown away.** Re-read this before every merge. Only one worker runs its final gate and merges at a time; everyone else keeps reviewing, fixing and testing their own branches meanwhile and waits only for this last step.

- The lock is the file `docs/MERGE-LOCK.md` on main. Its last line is either `FREE` or `LOCKED: <name> · <task id> · <date time CT>`.
- **Take it** when your branch is reviewed, every finding is fixed and your own tests pass: pull main; if the last line is `FREE` (or a stale lock, below), change it to `LOCKED: …`, commit "Merge lock: <id> (<name>)" and push. If the push is rejected, pull and look again. If someone else holds it, keep working on something else and check again every few minutes. Don't run the full gate while someone else holds the lock.
- **While you hold it:** pull main, merge it into `integrate-<id>` (step 2), run `npm ci` and the full gate, then do step 8 with `FREE` as the lock file's last line in the same push. Other workers may still push claims and notes to main while you hold the lock: if the only commits on main since your gate started touch `docs/*.md` files, merge them in, run `npm run format:check`, and merge without re-running the whole gate. If anything else changed on main, merge it in and re-run the full gate.
- **If your gate fails,** set the lock back to `FREE` (commit "Merge lock released: <id> failed (<name>)", push), fix the branch, and queue again.
- **Stale lock:** a lock older than 45 minutes is abandoned. Take it over by replacing the line, and say so in the commit message.
- Never hold the lock while reviewing, building or waiting on anything else; take it only for the final gate and merge.
- **What GitHub Actions gates (S-345, D-355):** every push to main and every pull request; a builder branch only on its merge-lock push (a head commit saying `(lock)`, `Merge lock` or `lockbr`, or `[gate]` to ask for it); every push to `batch-**` and `train-**`. Your local `npm run gate` before merging is the gate for everything else, so run it.

**When every built branch is merged:**
- Run U-009 (the full gate on main).
- A whole-project **bug sweep** and **security sweep**: `npm audit`, a secret scan of the tree and the sprint's commits, GitHub's Dependabot and code-scanning alerts (if reachable), and a review of everything merged in the sprint, especially the public pages. Fix the findings the same way (one branch each, reviewed, gated, merged).
- Write `docs/reports/<date>-sprint.md`: it starts with the progress summary (AUTOPILOT.md), then what merged, what was fixed, what's left, and every item that needs John (Q-13, S-040b, T-051, approving a deed template).
- Change the status line at the top to "ENDED <date>". After that, the normal AUTOPILOT.md rules apply again.

## Reserved numbers

Add yours in your claim commit; release unused ones when you finish. Before the sprint (from the work board, 2026-11-25): main ends at **migration 0058** and **D-117**; reserved on branches: migrations 0054 (Chat AC, T-073; must move above 0058), 0057 (T-041a), 0059 (S-054d), 0065 (S-066), 0066 (S-065), 0067 (T-059b), 0068 (S-061), 0070 (T-018b); decisions D-109 (T-070/T-071), D-110 (T-059a), D-116 (S-061), D-118 (T-018b), D-119 (Chat AC, if needed), D-120 (T-059b), D-121 (T-041a), D-122 (S-065), D-123 (T-034f); tasks up to T-088 (Phase 4), S-071, U-009, Q-13 used. **Next free: migration 0071, D-124, T-089, S-072, U-010, Q-14.**

| Number | Reserved by | For |
|---|---|---|
| S-315, S-379, S-396, S-394 | batch S5 (Sonnet) (2026-12-08); reserved D-393, S-400 to S-401 | Round 2 of the lighter process (John, 2026-12-08 12:08 CT) |
| T-116, T-192c, T-198e, T-168c | batch S6 (Sonnet) (2026-12-08); reserved D-394, S-402 to S-403 | Round 2 of the lighter process (John, 2026-12-08 12:08 CT) |
| T-180, T-184, T-187, T-124j | batch S7 (Sonnet) (2026-12-08); reserved D-395, S-404 to S-405 | Round 2 of the lighter process (John, 2026-12-08 12:08 CT) |
| T-145d, T-166, T-124i, S-392 | batch S8 (Sonnet) (2026-12-08); reserved D-396, S-406 to S-407 | Round 2 of the lighter process (John, 2026-12-08 12:08 CT) |
| T-139a2, T-139a3, T-139c, T-139b, T-139d | batch S9 (Sonnet) (2026-12-08); reserved D-397, S-408 to S-409 | Round 2 of the lighter process (John, 2026-12-08 12:08 CT) |
| S-423 | batch O11 (Opus) (2026-12-09); reserved D-410, S-424 to S-425, migration 0440 (not used); merged, not reviewed 2026-12-09 | Faster bulk changes (John, 2026-12-09 01:26 CT) |
| S-368, S-369, S-390 | batch O6 (Opus) (2026-12-08); reserved D-398 to D-399, S-410 to S-411, migration 0429 | Round 2 of the lighter process (John, 2026-12-08 12:08 CT) |
| migrations 0436 to 0437, D-409, S-420 to S-421 (0431 released: main reached 0434 first) | batch O9 (Opus) (2026-12-08, more) | T-132c (0436: the public read of a hidden asset), T-124k (0437, D-409: an organization's sign-in pictures) |
| migration 0434 (D-408 released, unused) | batch O7 (Opus) (2026-12-08, more) | S-399 (0434: spent form seals kept in the database) |
| migration 0435 (0430 released, unused) | batch O8 (Opus) (2026-12-08, more) | T-117b, T-117e (0435: OCR; main reached 0434 before 0430 merged) |
| S-398, S-399 | batch O7 (Opus) (2026-12-08); reserved D-400, S-412 to S-413 | Round 2 of the lighter process (John, 2026-12-08 12:08 CT) |
| T-117b, T-117e | batch O8 (Opus) (2026-12-08); reserved D-401 to D-402, S-414 to S-415, migration 0430 | Round 2 of the lighter process (John, 2026-12-08 12:08 CT) |
| T-132b, T-132c, T-124k | batch O9 (Opus) (2026-12-08); reserved D-403 to D-404, S-416 to S-417, migration 0431 | Round 2 of the lighter process (John, 2026-12-08 12:08 CT) |
| T-134, T-189, T-139a4 | batch O10 (Opus) (2026-12-08); reserved D-405 to D-407, S-418 to S-419, migrations 0432 to 0433 | Round 2 of the lighter process (John, 2026-12-08 12:08 CT) |
| S-347, T-127b, S-220 | batch S1 (Sonnet) (2026-12-08); reserved D-375, S-382 to S-383 | Batch of 30 with the lighter process (John, 2026-12-08 03:11 CT) |
| T-120, T-124i, T-124k, T-198e, T-168c | batch S2 (Sonnet) (2026-12-08); reserved D-376, S-384 to S-385 | Batch of 30 with the lighter process (John, 2026-12-08 03:11 CT) |
| S-243, S-268, T-192c, S-127 | batch S3 (Sonnet) (2026-12-08); reserved D-377, S-386 to S-387 | Batch of 30 with the lighter process (John, 2026-12-08 03:11 CT) |
| S-250, T-116, T-144a | batch S4 (Sonnet) (2026-12-08); reserved D-378, S-388 to S-389 | Batch of 30 with the lighter process (John, 2026-12-08 03:11 CT) |
| migrations 0422 and 0428, D-388 (0417 to 0418 released: main reached 0419 first; 0423 and 0426 released: main reached 0425, then 0427, first) | batch O1 (Opus) (2026-12-08, more) | 0412 went to S-317; 0422 for S-318 (setting up a code from a signed-in account), 0428 and D-388 for S-290 (making a system manager asked and confirmed) |
| S-317, S-318, S-290 | batch O1 (Opus) (2026-12-08); reserved D-379 to D-380, S-390 to S-391, migration 0412 | Batch of 30 with the lighter process (John, 2026-12-08 03:11 CT) |
| migration 0425 (0421 released: main reached 0422 first) | batch O2 (Opus) (2026-12-08, more) | T-132a (0425: hidden assets) |
| D-390 to D-392, migration 0421 (0413 released: main reached 0420 first, so a new migration must sort after it) | batch O2 (Opus) (2026-12-08, more) | S-258 (D-390), T-132 (D-391 and 0421: hidden images), D-392 spare |
| S-226, S-228, S-227, S-258, T-132 | batch O2 (Opus) (2026-12-08); reserved D-381 to D-382, S-392 to S-393, migration 0413 | Batch of 30 with the lighter process (John, 2026-12-08 03:11 CT) |
| migration 0427 (0424 released: 0425 merged first and 0426 is O1's; 0420, 0414 and 0415 released earlier) | batch O3 (Opus) (2026-12-08, more) | T-117a (0427: page text of a file) |
| T-133, T-133d, T-117 | batch O3 (Opus) (2026-12-08); reserved D-383 to D-384, S-394 to S-395, migrations 0414 to 0415 | Batch of 30 with the lighter process (John, 2026-12-08 03:11 CT) |
| T-179, T-138g, T-139a | batch O4 (Opus) (2026-12-08); reserved D-385 to D-387, S-396 to S-397, migration 0416 | Batch of 30 with the lighter process (John, 2026-12-08 03:11 CT) |
| S-177 | batch O5 (Opus) (2026-12-08); reserved S-398 to S-399 (used), D-389 (used) | Batch of 30 with the lighter process (John, 2026-12-08 03:11 CT) |
| S-350, S-375, S-376, S-263, T-124j | J1 batch (2026-12-08; Sonnet builder, Opus review; merged, T-124j in part) | Five quick tasks built in one run to try the lighter process (John, 2026-12-08 02:43 CT) |
| D-373, S-379, S-380, migration 0419 (used, merged; 0411, D-374 and S-381 released, unused) | K2 (2026-12-08) | S-373a to S-373d (D-373: how an object belongs to one collection; D-374 if the public lists or exports need their own decision; 0411 only if the model needs a migration; S-379 to S-381 follow-ups or questions for John) |
| D-370 to D-372, S-375, S-376 (used; S-377, S-378 and migration 0410 released, unused) | K1 (2026-12-08; merged) | S-371a to S-371d (D-370 the place preset and installing presets through the connector; D-371 the starter item template's link fields and their upgrade step; D-372 containers through the connector; S-375 to S-378 follow-ups or questions for John; 0410 only if a part needs one, released if unused) |
| S-370 | J1 chat (2026-12-08) | A Collections block: the site's collections as cards (picture, description, View link) for the public Collections page (John, 2026-12-08 00:10 CT) |
| D-365, S-368 to S-369 | E2 (2026-12-08) | T-162c2b2 (D-365: applying a copied version from another install: where a created record goes, how a deletion arrives, what the approval step does); S-368 to S-369 follow-ups or questions for John |
| S-367 | E2 (2026-12-07; filed) | The audit trail's cursor refuses sync key and footer-credit keys (from S-361's review) |
| migration 0404 (0402 released: main reached 0403 first) | E2 (2026-12-07) | S-361 (0404: a recording's track changes, kept for the change log; D-363 amended, no new decision) |
| S-366, migration 0403 | J1 chat (2026-12-07) | Password only lets in people whose code method is no longer allowed (built by J1) |
| S-365 | J1 chat (2026-12-07) | The Updates tab redesign and the backup question at Install (filed, not claimed) |
| migration 0400 (built as 0398: E4 merged 0398 first and 0399 is reserved), D-364 (S-363 to S-364 released, unused) | E1 (2026-12-07; used, merged) | T-198d (0400: how long names stay in the reading room's history; D-364: retention and statistics without names); S-363 to S-364 follow-ups or questions for John |
| migration 0401 (0399 released: main reached 0400 first), D-363, S-361 to S-362 | E2 (2026-12-07) | T-141c (D-363: WebVTT captions, transcripts and chapters, how they are kept, checked and served); S-361 to S-362 follow-ups or questions for John |
| D-360, S-358 to S-359 | E2 (2026-12-07) | T-141b (D-360: what is read from audio and video files, where, and into which fields); S-358 to S-359 follow-ups or questions for John |
| D-357, S-355, S-356 (used; migration 0394 released, unused), S-357 | E4 (2026-12-07) | T-147c2 (0394 if needed; D-357: batch add to or take from a collection, box, subject or exhibit); S-355 to S-357 follow-ups or questions for John (S-355 filed; S-356 to S-357 for S-355 and T-147c2c) |
| migration 0398 (built as 0396: main reached 0397 first), D-362 | E4 (2026-12-07; used, merged) | T-198c (0398: copies made in the reading room; D-362: what a copy record holds, who sees it) |
| S-365 | E3 (2026-12-07; used, merged) | T-162c2b1's follow-up: sync reads in one query a page, and a batch content route |
| migration 0395, D-361, S-360 | E3 (2026-12-07; used, merged) | T-162c2a (0395: sync keys; D-361: sync keys and who they act as) |
| D-359 | E3 (2026-12-07; used, merged) | T-162c1 (D-359: the sync plan, if D-346 needs more than an amendment) |
| D-358 | E3 (2026-12-07; used, merged) | T-152a to T-152c (D-358: the printable finding aid) |
| S-353 (S-354 released, unused) | E3 (2026-12-07; used, merged) | T-168b2 (D-354 amended, no new decision, no migration); S-353 filed by T-152b |
| D-356, S-351 to S-352 | E2 (2026-12-07) | T-141a (D-356: byte ranges for recordings, and the play read); S-351 to S-352 follow-ups or questions for John |
| migration 0397 (built as 0393: main reached 0395 and 0396 is reserved) | E1 (2026-12-07; used, merged) | S-312 (0397: a deaccessioned record's parts and scans; D-339 amended, no new decision) |
| S-350 | U2 (2026-12-07; filed) | CI's gate on main fails: ESLint out of memory (found by S-345) |
| S-349 | J1 chat (2026-12-07) | The settings button goes straight to settings |
| S-348 | J1 chat (2026-12-07) | An old failed install's notice stays after later updates |
| S-346 | J1 chat (2026-12-07) | Images killed on SiteGround: implausible memory readings (no /proc) |
| S-345, S-347, D-355 | U2 (2026-12-07; used, merged) | S-345 (D-355: what GitHub Actions still gates, and the server build's queue); S-347 its follow-up (filed) |
| S-344 | J1 chat (2026-12-07) | Several pictures in one viewer on the item page (John, 2026-12-07 19:19 CT) |
| migration 0390 (0370, 0371, 0380 and 0382 released: others merged past each first), D-353 | E1 (2026-12-07) | T-147a (0390: record sets; D-353: saved sets and batch editing, who sees and changes a set) |
| S-338 | E1 (2026-12-07) | the admin bundle over its budget on main (filed) |
| migration 0381 (built as 0368: main reached 0370, and 0371 to 0380 were reserved), D-352, S-339 to S-340 | E4 (2026-12-07) | T-198b (0381: reading-room requests and checkouts; D-352: what a request and a checkout are, who sees them, and the reading room as a storage place); S-339 to S-340 follow-ups or questions for John |
| migration 0369 (0362, 0364 and 0368 released: main moved past or others reserved each) | E1 (2026-12-07) | S-303 (0369: the renewal reminders sent, by whom and when) |
| S-335 | J1 chat (2026-12-07) | The home page banner of falling icons (John, 2026-12-07 16:34 CT) |
| migration 0352, D-347 to D-349, S-327 to S-334 | U1 (2026-12-07) | S-327 (D-347: backups' row counts and hashes without XML), S-328 (D-348: a person's update run and the published build), S-329, S-330 (D-349: the Updates tab's courier, progress and versions); migration 0352 and S-331 to S-334 released, unused |
| migration 0351 | E1 (2026-12-07) | T-142e (0351: volunteers and their hours; D-338 amended, no new decision) |
| migration 0347 | E1 (2026-12-07) | T-142d (0347: pledges; D-338 amended, no new decision) |
| migration 0346 | E1 (2026-12-07) | T-142c (0346: gifts, funds and campaigns; D-338 amended, no new decision) |
| migration 0364 (built as 0345; 0356 and 0362 released: main moved past each first), D-345, S-323 to S-324 | E4 (2026-12-07) | S-299 (0364: each stored OAI datestamp row's collection; D-345: `setSpec` in every header and a set's deleted headers); S-323 to S-324 follow-ups or questions for John |
| migrations 0354 and 0355 (built as 0341 and 0343; then 0349 and 0350, but main reached 0351 and 0352 to 0353 are reserved), D-344, S-321 (S-322 released, unused) | E2 (2026-12-07; used, merged) | T-198a (0354: the researcher permissions in custom roles and the built-in roles; 0355: researchers and visits; D-344: the researcher register, who sees it and what it may hold); S-321 to S-322 follow-ups or questions for John |
| D-343 (S-319 to S-320 released, unused) | E2 (2026-12-07; used, merged) | T-192e (D-343: measurement conversion, which units convert and how the words are written); S-319 to S-320 follow-ups or questions for John |
| migration 0363 (0337, 0347 and 0357 released: main moved past each meanwhile), D-342, S-317 to S-318 | S1 (2026-12-07) | S-309 (0363; the sign-in rule's allowed methods and the database's password-only check; D-342: password only, emailed code and authenticator app as the sign-in rule, amending D-052 and D-215); S-317 to S-318 follow-ups or questions for John |
| migration 0360 (built as 0336; 0336 released: main reached 0355 and 0356 to 0359 were reserved), D-341, S-315 (S-316 released, unused) | S2 (2026-12-07; used, on main) | S-310 (0360: the partial index `records_top_units`; D-341: the Collections screen's reads and moves); S-315 its follow-ups |
| migration 0342 (0340 given to T-142a: main reached 0339 first) | E1 (2026-12-07) | T-142b (0342: membership levels and memberships; D-338 amended, no new decision) |
| (D-340, S-313 to S-314 released, unused: T-192b amended D-335) | E2 (2026-12-07) | T-192b (D-340 if needed: the new kinds' inputs); S-313 to S-314 follow-ups or questions for John |
| S-304 to S-310 | J1 chat (2026-12-07) | John's requests from the live site (themes Apply and pictures, centred menu and footer, item tabs, admin hover and settings button, live-site errors, sign-in rules, Collections screen) |
| migration 0340 (built as 0332, then 0335), D-338, S-302 (S-303 released, unused) | E1 (2026-12-07; used, on main) | T-142a (0340: the Finances permission in custom roles; D-338: members, donations and fundraising, what is stored and who sees it); S-302 to S-303 follow-ups or questions for John |
| D-337 (S-300 to S-301 released, unused) | E2 (2026-12-07; used, merged) | T-145c (D-337: the offline queue, what the browser keeps, for how long, and when it is cleared); S-300 to S-301 follow-ups or questions for John |
| migration 0370 (0333, 0344, 0348, 0358 and 0365 released: main moved past each first), D-339, S-311 to S-312 | E3 (2026-12-07) | T-146a (0370: deaccessions; D-339: deaccessioning, its steps, who may take each, and what the record becomes); S-311 to S-312 follow-ups or questions for John |
| D-346, S-325 to S-326 | E3 (2026-12-07) | T-162a (D-346: the public API's reference and the sync model); S-325 to S-326 follow-ups or questions for John |
| migration 0382 (0353, 0359, 0366 and 0371 released: main reached 0381 first), D-350, S-327 to S-328 | E3 (2026-12-07) | T-162b1 (0382: API keys; D-350: what a key is, who makes one, what it changes on the public routes); S-327 to S-328 follow-ups or questions for John |
| migration 0391 (0361, 0367, 0372 and 0383 released: main reached 0390 first), D-351, S-336 to S-337 | E3 (2026-12-07) | T-168a (0391: intake records; D-351: what an intake holds and who sees it); S-336 to S-337 follow-ups or questions for John |
| migration 0392, D-354, S-342 to S-343 | E3 (2026-12-07) | T-168b (0392: object exit records; D-354: what an exit holds, who may record and authorise one, and how it moves storage); S-342 to S-343 follow-ups or questions for John |
| S-341 | E1 (2026-12-07) | (S-338 was taken by another E1 run's filing) S-275's follow-up: other tables that name an agent by ID (loans, memberships, gifts, pledges, volunteer hours, collection events) and an authority merge |
| D-336, S-298 to S-299 | E3 (2026-12-07) | S-281 (D-336: OAI-PMH sets, which sets and what they reveal); S-298 to S-299 follow-ups or questions for John |
| D-335, S-296 to S-297 | E2 (2026-12-07) | T-192a (D-335: the new field kinds, their values and checks); S-296 to S-297 follow-ups or questions for John |
| migration 0334 (built as 0330: main reached 0331, and 0332 and 0333 were reserved), D-331 (used, on main; S-292 to S-293 released, unused) | E4 (2026-12-07) | T-159a (0330: collection management events; D-331: what an event is, who adds and reads one); S-292 to S-293 follow-ups or questions for John |
| D-328, S-284 to S-285 | E2 (2026-12-07) | T-136c2 (D-328: the public EAC-CPF file, what it may hold); S-284 to S-285 follow-ups or questions for John |
| migration 0339 (built as 0329; E4 merged 0334 first and 0335 to 0338 are reserved), D-330, S-290 to S-291 | E3 (2026-12-07; used, on main) | T-150b (0339: removals of system managers, asked by one and confirmed by another; D-330: who may ask, who may confirm, and what the database checks); S-290 to S-291 follow-ups or questions for John |
| D-329 (S-286 to S-287 released, unused) | E3 (2026-12-07; used, on main) | T-145b (D-329: the quick capture screen, which fields are quick and how photos reach a record); S-286 to S-287 follow-ups or questions for John |
| D-327 (S-288 to S-289 released, unused) | E3 (2026-12-07; used, on main) | T-143e (D-327: a report as a printable PDF, its layout and limits); S-288 to S-289 follow-ups or questions for John |
| migration 0327 (0322 released: G5 merged 0322 first), D-326 (S-282 to S-283 released, unused) | E3 (2026-12-07; used, on main) | T-143b (0327: saved reports; D-326: who sees and changes a saved report); S-282 to S-283 follow-ups or questions for John |
| D-325, S-280 to S-281 | E2 (2026-12-07) | T-135b (D-325: MARC import through the EAD import); S-280 to S-281 follow-ups or questions for John |
| migration 0331 (0320 and 0325 released: main reached 0321, then 0327, first) | E1 (2026-12-07) | T-155b1 (relationship types) |
| D-318 | E1 (2026-12-07) | T-155a (the flexible data model's shapes) |
| D-317 | E1 (2026-12-07) | T-153a (duplicate a record: what is copied) |
| migration 0328 (built as 0312: main reached 0322, and 0325 to 0327 were reserved), D-316, S-274 to S-275 (all used, on main) | E4 (2026-12-07) | T-154a (0328: exhibitions and the objects shown; D-316: physical exhibitions, from Spectrum 5.1 and CollectionSpace); S-274 to S-275 follow-ups or questions for John |
| migration 0326 (built as 0311; main reached 0322 first), D-315 (S-272 to S-273 released, unused) | E3 (2026-12-07; used, on main) | T-138d1 (0326: authority merges kept for undo; D-315: merging authorities, what moves, who may, and undo); S-272 to S-273 follow-ups or questions for John |
| migration 0322 (built as 0310; moved above E2's 0321 at the merge), D-314, S-270 to S-271 | G5 (2026-12-07) | S-190 (0322: `shared_scan_home`, where a scan of an item shared into a public site lives; D-314: a shared item's scans on the receiving site); S-270 (follow-ups) and S-271 (needs John: locked home sites' shared items); all used, on main |
| D-310, S-265 to S-266 | G2 (2026-12-07) | S-233 and S-234 (D-310: fixed-file copies keyed by the site the answer names, cleared when a name changes hands; the always-running app re-reads the stored names); S-265 to S-266 follow-ups or questions for John |
| D-312, D-313, S-268 (S-269 released, unused) | G3 (2026-12-07) | S-224 (D-312: file answers streamed from the route to the body folder, never whole in Node) and S-188e (D-313: nodemailer and the command-line tools loaded when used); S-268 the one-file bundle and saxes when used (all used, merged) |
| D-308, D-309, S-262, S-263 (S-264 released, unused) | G1 (2026-12-07) | T-126 (D-308) and S-188c (D-309), both used, on main; S-262 (the start-up budget, done by E2) and S-263 (needs John: keep the owner's user name for the tab?) |
| D-306 | G6 (2026-12-07) | S-222 (D-306: the admin screen for S-183's Omeka move; used, on main). First reserved D-303 and S-258, which E4 and G4 hold: moved; S-261 released, unused |
| D-319, S-276 (used, on main) | E4 (2026-12-07) | T-138e2 (D-319: reconciling free-text names, read on the server and saved through the record routes; first reserved as D-303 and S-258, which G4 had taken); S-276 its follow-up |
| migration 0309, D-303 to D-305, S-258 (S-259 and S-260 released, unused) | G4 (2026-12-07; all used, on main) | S-195 (D-303: the starter page set a new site gets), S-214 (migration 0309 and D-304: sortable template fields in the public index), S-213 (D-305: the item page's tab labels); S-258 filed from S-188d (card pictures from the web server's copies) |
| D-302, S-256 to S-257 | E3 (2026-12-07) | T-136a (D-302: EAC-CPF import and export, the mapping to the agent preset and what a public file may hold); S-256 to S-257 follow-ups or questions for John |
| migration 0321 (built as 0308: main reached 0309 and 0320 was reserved), D-301, S-254 to S-255 | E2 (2026-12-07) | T-150a (0321: more than one system manager; D-301: who may make one and what guards the last); S-254 to S-255 follow-ups or questions for John |
| D-300, S-252 to S-253 | E2 (2026-12-07) | T-145a (D-300: the installable admin, what its service worker may keep); S-252 to S-253 follow-ups or questions for John |
| D-299, S-250 to S-251 | E3 (2026-12-07; all used, on main) | T-138f (D-299: look-ups in outside authority files: which hosts, what is sent, limits and the shared-hosting fallback); S-250 to S-251 follow-ups or questions for John |
| D-298 (S-248 to S-249 released, unused) | E4 (2026-12-07) | T-138e1 (D-298: the Data Cleaning screen; used, on main) |
| D-296, S-246 to S-247 | E2 (2026-12-07) | T-143a (D-296: report definitions, what a report may read and its limits); S-246 to S-247 follow-ups or questions for John |
| D-295, D-297 (S-244 to S-245 released, unused) | E3 (2026-12-07; used, on main) | T-138b1 (D-295: the ISAAR(CPF) agent preset and the name composer), T-138c1 (D-297: relationships between authorities as link fields, both sides in core); S-244 to S-245 follow-ups or questions for John |
| D-294, S-243 | I1 (2026-12-07) | T-124a to T-124h (D-294: drawn icons replace colour variations, old ids kept as aliases; S-243: public sites load the drawings only for the icon route; both used, merged) |
| D-293, S-241 to S-242 (migration 0307 released, unused) | E4 (2026-12-07) | T-138a (D-293: the Authorities screen; used, on main); S-241 and S-242 filed from its review (used, on main) |
| D-292 (S-239 to S-240 released, unused) | E3 (2026-12-07) | T-137a (D-292: the ISAD(G) and RAD presets share DACS's field keys where the element is the same; used, on main) |
| D-291, S-237 to S-238 | E2 (2026-12-07) | T-135a (D-291: MARC export, the DACS-to-MARC mapping and what the public file may hold); S-237 to S-238 follow-ups or questions for John |
| migration 0306, D-290, S-235 to S-236 | E1 (2026-12-07) | T-133a (0306: container profiles and the barcode index; D-290: containers, profiles and positions); S-235 to S-236 follow-ups or questions for John |
| migration 0298, D-288, S-230 to S-232 | L2 (2026-12-07) | T-122 (0298: the (record, site) showing rows; D-288: show a published record on more than one of its organization's sites); S-230 to S-232 follow-ups (all used, on main) |
| migrations 0301 and 0302 (0295 to 0297 released, unused: main reached 0298 first), D-284 to D-287, S-226 to S-228 (S-229 released, unused) | L1 (2026-12-07) | T-130a to T-130d (scheduled backups, the download link, the full system backup, restoring one); S-226 to S-228 follow-ups filed (used, on main) |
| D-283 | L2 (2026-12-07) | T-123a (D-283: data-only widget and section packs, what they may hold and how they are checked; used, on main) |
| D-282, S-224 | C4 (2026-12-07) | S-199 (D-282: request and answer bodies over 256 KiB through a private folder, in one-request mode and the always-running app; used, on main); S-224 its follow-up (answers without a whole copy in Node). S-225 released, unused |
| D-281, S-222 to S-223 | D3 (2026-12-07) | S-183 (D-281, used, on main; S-222 filed: an admin button for the move; S-223 released, unused) |
| D-280, S-220 | D1 (2026-12-07) | S-169 to S-171 (D-280: "a real sender" decided in one place by the mail transport; the cleanup's deletes in batches; hashing an existing copy before the file lock); S-220 the cleanup batches' follow-ups (used; S-221 released) |
| migrations 0293 to 0294, D-271 to D-273 | J1 chat (2026-12-07) | S-175 (D-271, used, on main), S-174 (D-272, used, on main), S-188 (D-273, used, on main); migrations 0293 to 0294 released, unused |
| migration 0292, D-289, S-233 to S-234 | C3 (2026-12-07) | S-197 (migration 0292: each site's public path name in the database; D-289: path sites from the database as well as `OCULUS_PATH_SITES`, amends D-230) and S-198; S-233 (index.php's fixed-file copies for stored names) and S-234 (the always-running app re-reads stored names), its follow-ups. C3 first reserved D-270 and S-215 to S-216, which D2 also reserved: released to D2 |
| D-250, D-251, D-270 | D2 (2026-12-07) | S-191 (D-250), S-172 (D-251) and S-194 (D-270, card-size pictures made in the background job); D-250 and D-251 taken over from H1's stale reservation (all used, on main); S-215 and S-216 released, unused |
| migration 0305 (0291 and 0300 released: main reached 0292, then 0302, first), D-268, D-269, S-212 to S-214 | F1 (2026-12-07; all used, on main) | S-203 (migration 0305: the public search index's place, collection, picture, sort and per-field columns; D-268: public search views, fine-tuning after the search, chip counts) and S-204 (D-269: the public item page's facts and tabs); S-212 to S-214 for follow-ups or questions for John |
| D-254 | S-186 run (2026-12-07) | S-186: static files served by Apache, and the always-running Node.js app on SiteGround with one-request mode as the fallback (used, on main) |
| T-197 to T-198 | Claude chat with John (2026-12-04) | Track record and support (T-197), reading-room researchers and checkouts (T-198) (used, on main) |
| T-196 | Claude chat with John (2026-12-04) | Messages from the public: more information and problem reports (used, on main) |
| T-195 | Claude chat with John (2026-12-04) | Tag people in a photo (used, on main) |
| T-192 to T-194 | Claude chat with John (2026-12-04) | More field kinds (T-192), custom workflow stages (T-193), smart forms (T-194) (used, on main) |
| S-204 | Claude chat with John (2026-12-04) | The public item page: who, when, where and what first; technical details in a tab (used, on main) |
| T-179 to T-191 | Claude chat with John (2026-12-04) | Wizards: the framework (T-179) and the twelve wizards (used, on main) |
| T-166 to T-178 | Claude chat with John (2026-12-04) | Gaps from CatalogIt, CollectionSpace and Mukurtu: QR labels to the Spectrum check (used, on main) |
| T-146 to T-165 | Claude chat with John (2026-12-04) | Gaps from the comparison report: deaccessioning to public submissions as drafts (T-146 to T-163, T-165; T-164 unused, released) (used, on main) |
| T-140 to T-145 | Claude chat with John (2026-12-04) | Volunteer transcription (T-140), audio and video player (T-141), members and fundraising (T-142), custom reports (T-143), digital preservation (T-144, Phase 8), phone web app (T-145) (used, on main) |
| T-138 (T-138a to T-138g), T-139 (T-139a to T-139d) | Claude chat with John (2026-12-04) | Authorities screen (T-138) and other languages, Spanish first (T-139) (used, on main) |
| T-133 to T-137 | Claude chat with John (2026-12-04) | Archival standards: container management (T-133), collection assessments (T-134), MARC export (T-135), EAC-CPF (T-136), ISAD(G) and RAD presets (T-137) (used, on main) |
| S-203 | Claude chat with John (2026-12-04) | Public search: Browse and Research views, narrowing after the search, "?" help buttons (used, on main) |
| D-252, D-253, S-200 to S-202 | H2 (2026-12-04) | S-174 (D-252 EAD read on the calling thread in one-request mode, and the worker's own heap limit) and S-175 (D-253 backups when pg_dump is missing or too old); S-200 to S-202 follow-ups or (needs John) questions, released if unused |
| D-248 to D-251, S-197 to S-199, Q-34 | H1 (2026-12-04) | S-188 (D-248 prebuilt updates for servers that follow main, D-249 the gate's size and start-up budget), S-191 (D-250 if needed), S-172 (D-251 if needed); S-197 to S-199 follow-ups, Q-34 a question for John (released if unused) |
| T-124 (T-124a to T-124k), T-125, T-126, T-127, D-237 | Claude chat with John (2026-12-03) | Artifact icons and sign-in artwork (T-124 and its parts, D-237); Check now and Update now (T-125); database updates from the admin (T-126); the louder update-job warning (T-127) |
| D-206 | S3 | S-116 (decision on the desktop's IIIF cross-origin answers and shared localhost cookies) |
| Q-16 | W24 | Who reads a loan's valuation, insurance and lender (for John; used, on main) |
| D-191, T-076a and T-076b | W24 | T-076a (the loans routes; D-191 used, on autopilot/T-076a; T-076b the screens) |
| S-074 | John's answers (2026-11-30) | EAD original file virus-scanned |
| migration 0127 | W15 | T-059c2 (used: its migration 0077 renumbered in review) |
| S-096, S-097 | W15 | T-059c2's review: S-096 the staff-only mark of imported units shown in the admin and checked at publish; S-097 large EAD imports as a background job |
| T-089 | John's answers (2026-11-30, W1) | Deed form's own wording in the template's language |
| migration 0097, D-158, T-067c2c1 and T-067c2c2 | W1 | T-067c2c |
| migration 0099, D-160, T-067d1 and T-067d2 | W1 | T-067d |
| migration 0071, D-124, S-072 | W1 | S-040a (0071 and D-124 used, on autopilot/S-040a; S-072 its follow-up task) |
| D-125 | W5 | S-057 (used, on autopilot/S-057) |
| D-126 | W4 | S-034c |
| D-127 | W4 | S-034d |
| migration 0072, D-128 | W2 | T-019d1 |
| migration 0117 (was 0073), D-129 | W3; W19 for the review | S-034g: main reached 0074 (S-014) before S-034g merged, so its migration moves above main's highest and every reservation (step 2). **Any branch whose migration number is below main's highest when it merges must do the same**: a database already at a higher number refuses a lower new one (`out_of_order`, migrate.ts) |
| migration 0074 | W5 | S-014 (used, on autopilot/S-014) |
| migration 0075, D-130, T-066a to T-066c | W4 | T-066 |
| migration 0076, D-131, T-058a to T-058f | W1 | T-058 (0076 and D-131 used, on autopilot/T-058a) |
| migration 0077, D-141, D-142, T-059c1 to T-059c4 | W3 | T-059c (all used, on autopilot/T-059c1 to c4. W3 first used D-132 and D-133, which W5 had reserved; renumbered to D-141 and D-142 on those branches, 2026-11-30) |
| migration 0078, D-134 | W4 | T-066c |
| D-136, T-058c1 to T-058c3 | W4 | T-058c |
| D-132 | W5 | T-077 (used, on autopilot/T-077; reserved first, in 75fe5f5. W3's T-059c used it too by mistake and has been renumbered to D-141) |
| D-133 | W5 | T-078 (used, on autopilot/T-078) |
| migration 0095, D-154 | W5 | T-067e (D-154 used; migration 0095 released, unused) |
| migration 0094, D-153 | W4 | T-080d2 |
| migration 0096, D-155 | W4 | T-080d3 |
| D-156, T-073a to T-073c | W4 | T-073 (T-073c filed as follow-up) |
| migration 0089, D-151 | W5 | T-067b (used, on autopilot/T-067b) |
| D-150, T-067a to T-067e | W5 | T-067 (D-150 used, on autopilot/T-067a) |
| D-148, S-059a and S-059b | W4 | S-059 |
| migration 0085, D-146 | W5 | T-069f (used, on autopilot/T-069f) |
| migration 0084, D-145 | W5 | T-069c (used, on autopilot/T-069c) |
| migration 0079, D-135, T-079a to T-079c, S-073 | W5 | T-079 (0079 and D-135 used, on autopilot/T-079a; S-073 its follow-up task) |
| migration 0080, D-137, T-035a and T-035b | W4 | T-035 (D-137 merged to main with T-035a, 2026-11-30; its migration is **0120** on main, renumbered at the merge, see below) |
| migration 0081, D-138 | W1 | T-079c (both used, on autopilot/T-079c) |
| D-139, T-069a to T-069g | W5 | T-069 (D-139 used, on autopilot/T-069a) |
| migration 0082, D-140, T-035b1 and T-035b2 | W4 | T-035b (D-140 merged to main with T-035b1, 2026-11-30; its migration is **0121** on main, renumbered at the merge, see below) |
| D-143 | W3 | T-069g (used, on autopilot/T-069g) |
| migration 0083, D-144 | W3 | S-073 (used, on autopilot/S-073) |
| migration 0088, S-075 | W3 | S-074 (0088 used, on autopilot/S-074; S-075 its follow-up task) |
| migration 0090 | W3 | S-075 (used, on autopilot/S-075) |
| D-157, T-067f4 | W3 | T-067f1 (D-157); T-067f4 the donor's emailed copy, split off |
| migration 0086, D-147, T-080a to T-080f | W1 | T-080 (0086 and D-147 used, on autopilot/T-080a) |
| migration 0087, D-149 | W2 | T-084b |
| migration 0091 | W1 | T-080c (used, on autopilot/T-080c) |
| migration 0093 | W1 | T-080e (used, on autopilot/T-080e) |
| migration 0092, D-152, T-080f1 to T-080f4 | build run | T-080f (D-152 used, on autopilot/T-080f1; migration 0092 kept for T-080f2) |
| T-073c1 to T-073c3 | W6 | T-073c |
| T-086a to T-086c | W6 | T-086 |
| migration 0116, D-179, T-086b1, T-086b2 | W6 | T-086b (the map with pins) |
| S-079 | W6 | T-058c2's review: the rendered-image cache's follow-ups |
| S-080 | W20 | S-055's review: what the migrated-and-empty check doesn't compare (constraints, defaults, grants, owners) |
| S-081, S-082 | W14 | T-058a's review: the staff downloads' cap counted from the check (S-081); files added to a published asset under D-140's approval step (S-082) |
| migration 0111, D-175, T-088i1, T-088i2 | W6 | T-088i (0111 redefines `public_site_page` for exhibits, as 0108 does for global blocks: whichever merges later must keep both) |
| S-076, T-085a to T-085c | W6 | the two accession screen sets (S-076); T-085 |
| T-081a to T-081c | build run | T-081 (no migration or decision number needed: a T-081a note under D-132) |
| D-162 | build run | T-083 |
| D-163 | W7 | T-058d |
| migration 0103, D-164, T-082a to T-082c | W8 | T-082 (0103 and D-164 used, on autopilot/T-082) |
| D-165, T-073c3a and T-073c3b | W9 | T-073c3 (D-165 used, on autopilot/T-073c3a) |
| D-166, T-087a and T-087b | W10 | T-087 |
| migration 0104, D-167, T-088a to T-088j | W9 | T-088 (0104 and D-167 used, on autopilot/T-088a) |
| D-168 | W8 | T-088b (used, on autopilot/T-088b; migration 0105 released, unused) |
| migration 0106, D-169, T-088c1 to T-088c4, T-088c4a and T-088c4b | W7 | T-088c (0106 and D-169 used, on autopilot/T-088c1; T-088c4 filed from T-088c2) |
| D-170, T-088d2 | W10 | T-088d (T-088d2 the starter wording, needs John) |
| migration 0108, D-172, T-088f1 and T-088f2 | W9 | T-088f (0108 and D-172 used, on autopilot/T-088f) |
| migration 0109, D-173, T-088h1 to T-088h3 | W10 | T-088h |
| migration 0115, D-177, T-088g2 | W9 | T-088g (0115 and D-177 used, on autopilot/T-088g; T-088g2 filed: popups once per visitor, needs John) |
| S-085a, S-085b | W17 | S-085's split |
| migration 0126 | W17 | S-065's renumbering (was 0066; used, merged) |
| migration 0122 | W17 | S-054d's renumbering (was 0059; used, merged) |
| D-178, S-078 | W7 | T-088j3 (S-078: leave locked sites' events out once T-080f2 merges) |
| S-092 | W10 | the database refuses an identifier change without a version (from S-061's review; first reserved as S-081, which W14 merged first, then S-087, which W11 holds) |
| S-083 | W16 | S-059a's review: the accession list's paging and cost for someone on some sites, and `duplicate_number` across sites (S-081 was listed twice above, by W14 and by W10; W10's is now S-092: whichever merges second renumbers) |
| ~~migration 0130~~ (released) | build run | T-059b: its review removed the migration (no public reader listing function), so 0130 is unused |
| S-111 | build run | S-040a's merge: quarantined deed scans (accession files) can't yet be listed or released |
| migration 0142 (was 0135) | build run | S-040a's merge: main reached 0137 before it merged, so its migration moves above main's highest and every reservation |
| T-041g1 to T-041g3 | build run | T-041g |
| S-093 | build run | T-074a's review: tests that decode real AC data in subsampled and progressive JPEGs |
| S-091 | W12 | T-019d1's review: the whole site's wait after right passwords; rehashing the site's hash |
| S-109 | W12 | T-034f's review: what the access-holds pass still can't see |
| S-099 | W12 | T-019d3's review: a site locked while someone works in it; the unlock page in the end-to-end run |
| S-100 | W14 | T-070's gate run: the desktop settings-folder tests and a world-writable temporary folder |
| migration 0123, S-092 | W10 | S-061's renumbering (was 0068; main passed it); S-092 the database refusing an identifier change without a version (from S-061's review) |
| migration 0135 (was 0125, 0118 and 0071; 0125 and 0118 released, unused), S-084 | W14 (second session) | S-040a's review (renumbered each time main passed it: at 0120, then at 0128): main reached 0076 before S-040a merged, so its migration moves above main's highest and every reservation (step 2), and it now also redefines `public_record_files` (0076) to carry the released mark; S-084: follow-ups for released files |
| migration 0146 (was 0136, was 0078; 0136 released, unused) | W12 | T-066c: main reached 0142 before it merged, so its migration moves above main's highest and every reservation again; used on integrate-T-066c (the train renumbers once more if main passes 0146 first) |
| S-095 | W12 | T-066a and S-059b's review: deed scans' follow-ups (filed) |
| migration 0133 (was 0124, was 0075; 0124 released, unused) | W12 | T-066a's review: main reached 0126 before T-066a merged, so its deed-scan migration moves above main's highest and every reservation again. Used: on main as `0133_accession_files.sql`; branches built on autopilot/T-066a still name `0075_accession_files.sql` |
| migration 0119 (was 0070) | W12 | T-018b's review: main reached 0117 before T-018b merged, so its loans migration moves above main's highest and every reservation. Used: on main as `0119_loans.sql`. Branches built on autopilot/T-018b (T-066a and what follows it) still name `0070_loans.sql`: merging main renames it |
| S-085, S-086 | W13 (second session) | T-035a's review: the approval step in the admin (S-085, filed on integrate-T-035a); T-035b1's review's follow-ups (S-086) |
| S-089 | W19 | T-058c3's review: the IIIF routes' follow-ups (cancelling decodes, remembering failures, tiles' own rate bucket and caching) |
| Q-19, S-120 | W19 | Q-19: who sees a site's theme-settings lines in the audit trail (S-073's review); S-120: the lost-key reset checks that Oculus isn't running (S-034g's review) |
| migration 0128 (was 0083) | W19 | S-073's review: main has passed 0083, so its migration moves above main's highest and every reservation |
| S-090 | W16 | T-069g's review: the paper deed form's follow-ups (the organization's signature on paper, a tagged PDF, fonts for other scripts) |
| S-087 | W11 | T-069b's review: points in the starter deed wording for the attorney's review (needs John) |
| Q-14 | W13 | T-078's review: OAI-PMH's deleted headers and D-133 (for John) |
| S-104, S-105 | W13 | S-043b's review: one read's long JS ending other reads' connections; OAI-PMH skips while the whole database is slow |
| S-088 | W18 | S-034c's review: the settings check's limits and per-database pruning (filed) |
| migration 0120 (was 0080), migration 0121 (was 0082) | W13 (second session) | T-035a's and T-035b1's reviews: main reached 0117 before T-035a merged, so both move above main's highest and every reservation (step 2); T-035b2 and T-049, built on them, follow |
| S-094 | W18 | S-060's review: the restore's sign-out window, and the smaller notes |
| S-098 | W13 (second session) | T-049's review: show what a proposed change changes before it is approved |
| migration 0143 (was 0057, then 0129: main reached 0137 before T-041a merged; 0129 released, unused) | W18 | T-041a: custom roles |
| D-180 | F1 | S-077 (D-180 used, on autopilot/S-077; migration 0131 released, unused) |
| migration 0139, D-188 | F1 | S-096a (both used, on autopilot/S-096a) |
| migration 0144 (was 0138, was 0132; both released, unused), D-181, S-112 | F3 | S-082 (0144 and D-181 used, on integrate-S-082): files added to or removed from a published asset held by the approval step (S-112 its follow-up task). S-040a's 0142 merged first and redefines `public_record_files`, so S-082's migration moves above it and defines the function again with 0142's released mark **and** its own condition (a file whose attach is held and not approved is left out). **A later migration that redefines that function must keep both**; packages/api's public-api.file-holds test fails if the condition is dropped |
| D-182, S-101 | F4 | S-081 (both used: D-182 on main with S-081; S-101 filed as its follow-up) |
| D-183 | F2 | S-094a: the restore's window with the backup's sign-ins (D-183 used, on autopilot/S-094a; migration 0134 released, unused) |
| D-190 (was D-183, which F2 also took for S-094a), S-102 | F5 | S-080: the setup check compares a migrated, empty database with a catalog fingerprint (D-190 used, on integrate-S-080; S-102 filed there) |
| migration 0141 | F5 | S-092: the deferred check on the identifier tables (0141 used, on autopilot/S-092; S-115 released, unused; D-063 amended, no new decision number) |
| D-184 | W25 | S-068: the validator the tests check EAD3 exports with (released if unused) |
| migration 0137 (was 0081), S-108 | W23 | T-079c's review: main passed 0081, so the logo's migration moves above main's highest and every reservation (step 2). Used: on main as `0137_site_logos.sql`; branches built on autopilot/T-079c (T-080a, T-084a and what follows them) still name `0081_site_logos.sql`: merging main renames it. S-108 filed: its follow-ups (a description change's trail, animated WebP) |
| migration 0140 (was 0086), S-113 | W23 | T-080a's review: main passed 0086, so `public_site_look`'s migration moves above main's highest and every reservation (step 2); S-113 its follow-up task, if one is needed |
| migration 0147 | W23 | S-108: a log of a site logo's descriptions (used, on autopilot/S-108; a note under D-138, no new decision number) |
| S-103 | W20 | T-047a's review: the ID number and template screens' follow-ups |
| ~~S-106, D-185~~ (released) | P2a | S-104 and S-105: both unused (D-100 amended on the branch; no follow-up filed) |
| D-186 | P2b | S-094b (D-186 used, on integrate-P2b). D-187 and S-107 released, unused: S-083 amends D-148 |
| S-114 (was S-108, which W23 also used) | W21 | S-091's follow-ups: the second step's address counter after right codes; right site passwords that end unrecorded (filed) |
| ~~D-189, S-110~~ (released) | P2b | T-034g and S-109 used neither: T-034g amends D-103, S-109 amends D-123 |
| S-116 | W18 | T-071's review: the desktop's public sites, smaller notes (filed) |
| S-069a, S-069b | W14b | S-069 split (no migration or decision number) |
| migration 0145 | W14b | S-084 (`file_scans_stamp` clears the released mark on INSERT) |
| migration 0150, D-194 | W8 | S-067: custom roles that manage people (the grant guard widened) |
| migration 0149 | W8 | S-097c: an EAD import's original removed by a system manager (the row stays) |
| D-193 | W8 | S-086b2c: which other writes the approval step holds (John to confirm) |
| migration 0148 | W18 | S-086b2b (used, on autopilot/S-086b2b) |
| migrations 0200 to 0229 | MT1 | Stage 2b: new numbers for old branches' migrations that must move above main's highest as MT1 merges them (0200: S-074's 0088; 0201: S-075's 0090; 0202: S-067's 0150, which MT2's train had used). MT2's renumbering counts up from 0150 |
| migrations 0203 to 0209 | MT1 (from its 0200 to 0229 block) | The deed template and deed form chains as MT1 carries them over: T-069c's 0084, T-069f's 0085, T-067b's 0089, T-067c2c1/c2c2's 0097, T-067d1/d2's 0099, in that order |
| S-119 | W22 | U-012a: a command that reseals two-step secrets under a new secret key (filed) |
| D-195 | S1 | T-001b: the recheck of TypeScript 7 and Vite 8 (a short decision note) |
| D-196, S-123 to S-130, Q-21 to Q-23 | S5 | T-076b (D-196 the loans screens; S-123 to S-130 follow-ups and (needs John) questions filed from it; S-090 uses no new number: it amends D-143) |
| migration 0250, D-196, D-197, S-121, S-122 | S7 | S-069b2 and S-097b (D-196: the EAD import job's all-or-nothing rule; 0250: its job table; D-197, S-121, S-122 spare, released if unused) |
| D-198, D-199, S-131 to S-136, T-103, Q-24 | S4 | S-076 (D-198: which accession screens are kept) and T-073c3b (D-199); S-131 to S-136 follow-ups, T-103 and Q-24 only if a question for John comes up (released if unused) |
| migration 0251, D-200, S-138, Q-25 (D-201, S-137 released, unused) | O2 | S-112 (0251 and D-200 used, on autopilot/S-112: held file changes in the audit trail, holds closed with their record) and S-088b (D-126 amended, no new decision; S-138 and Q-25 used, on main: the settings check's group and file-system question for John) |
| migration 0252, D-202, S-139, S-140 | O1 | U-004 (all used, on autopilot/U-004: 0252 widens the CHECKs on `users` and `site_passwords` for Argon2id; D-202 the decision; S-139 (needs John) when to stop accepting scrypt; S-140 `crypto.argon2` once the floor is Node 24.7) |
| D-205, S-141 | O1 | S-102 (both used: D-205 on autopilot/S-102; S-141 its follow-up task. S-142 released, unused) |
| T-104, T-105 | manual chat (John, 2026-12-01 00:10 CT) | Two-step methods chosen by the organization, with emailed codes (T-104); no two-step on the desktop version (T-105) |
| migration 0253, D-207 to D-209, T-106a to T-106c, S-143, Q-26 | O6 | T-106: updates from GitHub (D-207 the source, check and notice; D-208 automatic updates and 0253 their change-log kinds; D-209 the admin and desktop, released if unused; S-143 T-106's follow-ups; Q-26 a question for John about update keys) |
| migrations 0260 to 0262, D-210 to D-212, T-107a to T-107f, S-142, S-145 to S-147 | CL1 | T-107: the Claude connection (0260 levels and settings, 0261 conversations, 0262 problems; S-142 reseal the Claude key, S-145 job failures as problems, S-146 more site tools) |
| migration 0263 | MT1 | T-106b's 0253 as merged: main had reached 0262 (T-107) before it, so it moves above (step 2's rule) |
| D-213 (S-151 released, unused) | O5 | T-102: offering the approved legal-page wording (D-213 updates D-170, used) |
| D-214, S-152, S-153 | O4 | T-073c3b (D-214: Generate deed and Mark as signed from an accession, the staff blank-PDF route; all used: S-152 S-090's paper heading from T-089's list, from S-128; S-153 the paper form's failed download, from S-123's read) |
| migrations 0264 and 0265, D-215, D-216, S-154 to S-156, T-104a to T-104d | O3 | T-104 (0264 and D-215: emailed codes and the methods setting; T-104a to T-104d its parts) and T-105 (0265 and D-216: the desktop mark); S-154 to S-156 follow-ups or questions for John (released if unused) |
| migration 0266, D-217, T-110a to T-110c, S-157, S-158 | O8 | T-110: all twenty designed themes (D-217 and 0266 used, merged; S-157 and S-158 released, unused) |
| Q-27, Q-28, S-159 (S-160 released, unused) | O7 | S-143: questions for John (Q-27, Q-28) and S-159 (all used, on main); S-150 needs no new number (D-209 amended) |
| migration 0267, D-218, D-219, S-161 (S-162 released, unused) | O7 | T-108 (0267 the per-site setting, D-218 the footer line) and T-109 (D-219 the icon, S-161 a site's own favicon); all used |
| S-164, S-165 | O9 | S-090's merge: S-164 its follow-ups (tag the signed form too; the countersignature when the organization's donor-side signature is conditional); S-165 spare for a question for John (released if unused) |
| migration 0268, D-220, S-166, S-167 | O9 | T-104d: moving from an emailed code to an authenticator (0268 and D-220 used, on autopilot/T-104d); S-165 (needs John: email-origin system managers resetting authenticators), S-166 (T-104d's follow-ups) and S-167 (needs John: the server enforcing the move) filed |
| T-119 to T-123 | chat with John (2026-12-03 05:00 CT) | Filed: T-119 public item pages show their files, T-120 choose existing files, T-121 files from Omeka S, T-122 Phase 5 show on several sites, T-123 Phase 7 plugin decision |
| migration 0272, D-236, T-111b | chat with John (2026-12-03 05:15 CT) | T-111b: one-request mode's sign-in and deed form limits in the database (used, on main) |
| migration 0273, D-239, T-111d | chat with John (2026-12-03 12:57 CT) | T-111d: remember the host check's results (used, on main) |
| D-238, T-111c | chat with John (2026-12-03 12:12 CT) | T-111c: the system health screen (used, on main) |
| D-234, T-111a | chat with John (2026-12-03 04:00 CT) | T-111a: the host check's probes (used, on main) |
| migration 0271, D-232 | chat with John (2026-12-02 22:15 CT) | S-166: T-104d's follow-ups (used, on main) |
| migration 0270, D-223, T-112 | chat with John (2026-12-01 20:40 CT) | T-112: rights choices per site (a site manager hides the ones the site doesn't use) and "What do these mean?" in the record editor |
| T-113 | chat with John (2026-12-01 21:05 CT) | T-113: the default public home page laid out like the mockup (search hero, types, picture cards, decades; a default header menu) |
| S-168 | chat with John (2026-12-02 20:50 CT) | S-168: roll back a crashed automatic update and email system managers (Q-27, option C) |
| D-233, T-114 to T-118 | chat with John (2026-12-03 04:10 CT) | Adding items in bulk: T-114 batch upload (D-233), T-115 photo metadata, T-116 spreadsheet import, T-117 OCR, T-118 newspapers |
| D-235 | chat with John (2026-12-03 05:00 CT) | T-115: a photo's own details into a batch upload's new drafts |
| S-169 to S-171 | R1 (2026-12-03 13:20 CT) | Follow-ups from the Stage 3 review of S-063: alert notices with email over HTTPS, batched cleanup deletes, hashing outside the file lock |
| migration 0274, D-240, T-128 (parts a to d) | chat with John (2026-12-03 20:05 CT) | T-128: the Claude connector, Oculus as an MCP server with "Sign in with Oculus" (OAuth), no key in any address and no Anthropic API key |
| D-241 | chat with John (2026-12-03 20:40 CT) | One-request mode computes password hashes on the main thread (the live server's worker threads were refused memory) |
| migration 0275, D-242 | O10 (2026-12-04) | T-111e: each cron run recorded; the health screen and Problems list warn when cron hasn't run |
| D-243, S-172 | O10 (2026-12-04) | T-111f: thumbnails and zoom images made in Oculus's own process, with smaller limits, when the host refuses child processes; S-172 its follow-ups |
| D-245 | O10 (2026-12-04) | T-111g: PHP's upload and time limits found by index.php and shown to staff as the real limit |
| D-246 | chat with John (2026-12-03 21:35 CT) | T-128d: connector downloads in the background, site images and the logo, update status and checks over the connector (used, on main) |
| T-129 | chat with John (2026-12-03 20:40 CT) | "Check for updates now" on shared hosting's Updates tab |
| T-131 (parts a to u), D-247 | chat with John (2026-12-04 01:15 CT) | Page builder based on Blueprint (BUILDER_SPRINT.md); migrations reserved at each claim |
| T-130 | chat with John (2026-12-03 23:21 CT) | Phase 8 (data security, backups and preservation): scheduled backups with a download link |
| S-180 | chat with John (2026-12-03 23:20 CT) | The update's admin build within SiteGround's address-space limit (used, on main) |
| S-179 | chat with John (2026-12-03 22:35 CT) | Node started with `--disable-wasm-trap-handler` on SiteGround (the update's build ran out of memory loading WebAssembly) (used, on main) |
| S-178 | chat with John (2026-12-03 21:50 CT) | The public browse list and search index filled on shared hosting and with OAI-PMH off (used, on main) |
| D-244 | chat with John (2026-12-03 21:10 CT) | T-128d: the connector uploads files with nothing done in a browser (`upload_from_url`, `make_upload_address`; used, on main) |

## Branches already built before the sprint (waiting for Stage 2)

From the project's work board, 2026-11-25 evening (check each line's notes on main or the board for what the reviewer should look at):

| Task | Branch | Last commit | State |
|---|---|---|---|
| S-061 | autopilot/S-061 | c8441d9 | built, not merged (migration 0068) |
| S-063 | autopilot/S-063 (integrate-S-063) | c3d2ca7 | reviewed twice, gate passed before the rule |
| S-060a, b, c | autopilot/S-060a, -b, -c | 04add48 / 70eed1a, 7d6d6b7, e483e36 | reviewed before the rule; merge all three together |
| S-065 | autopilot/S-065 | 253f7b8 | one review before the rule |
| T-034f | autopilot/T-034f | ad7dc87 | built, not merged (D-123) |
| S-043b | autopilot/S-043b | f9010cb | two reviews before the rule |
| S-056 | autopilot/S-056 | 3e98adf | built, not merged |
| S-054d | autopilot/S-054d | af8717d | built, not reviewed (risky) |
| S-066 | autopilot/S-066 | cdc5b59 | built, not merged |
| S-070 | autopilot/S-070 | 6230ec3 | built, not reviewed (risky) |
| T-070 | autopilot/T-070 | 9a9e075 | reviewed before the rule |
| T-071 | autopilot/T-071 | 63cda9c | on top of T-070; reviewed before the rule |
| T-047a | autopilot/T-047 | 1d966e4 | reviewed before the rule |
| T-041a | autopilot/T-041a | 5eec9d4 | reviewed before the rule; renumber migration 0057 |
| T-059a | autopilot/T-059a | d975fdf | built, not reviewed since last fixes |
| T-059b | autopilot/T-059b | c88745a | on top of T-059a; last fix not reviewed |
| T-018b + T-018a + S-013 | autopilot/T-018b | 394a71a | merged 2026-11-30 (W12, Stage 2); migration 0119 |
| T-074a | autopilot/T-074 | aa7d49e | two reviews before the rule |
| T-073 | autopilot/T-073 | (Chat AC; pushed only if it was told to) | in progress on 2026-11-25 |
| D-132 | W5 | T-077 (used, on autopilot/T-077) |
| D-133 | W5 | T-078 (used, on autopilot/T-078) |
| migration 0098, D-159 | W2 | T-084c |
| migration 0100, D-161, T-084d1 to T-084d3 | W2 | T-084d |
| migration 0101 | W2 | T-084d3 (the public reads of a site's pages and menus) |
| migration 0102, T-084f1 and T-084f2 | W2 | T-084f |
| migration 0107, D-171, T-088e1 to T-088e3, S-077 | W8 | T-088e (0107 and D-171 used, on autopilot/T-088e1; S-077 the file views' follow-up) |
| migration 0110 | W8 | T-088e2 (0110 used, on autopilot/T-088e2; D-174 released, D-171 extended instead) |
| migration 0112, D-176, T-088j1 to T-088j4 | W8 | T-088j (0112 and D-176 used, on autopilot/T-088j1) |
| migration 0114 | W8 | T-088j2 (used, on autopilot/T-088j2) |
| migration 0195 (0151 released, unused: MT2 counts up from 0150) | W18 | S-071b: an organization's EAD settings and their change log (used, on autopilot/S-071b) |
| migrations 0150 to 0189 | MT2 | The Phase 4 chain as the train merges it: each branch's migration is renumbered above main's highest when its batch is built (0150 to 0155 used by train-MT2-1, 0156 to 0159 by train-MT2-2; from train-MT2-3 on MT2 counts up from 0230, see the next row; the branches' old numbers 0086 to 0116 are free). Unused ones are released when MT2 stops. |
| migrations 0230 to 0249 | MT2 | The rest of the Phase 4 chain, above MT1's block: site media's migration rewrites the file jobs' views and must run after S-075's 0201, and the chain's later files build on it (0230 to 0232 used by train-MT2-3: built as 0102, 0103, 0107; 0233 to 0235 by train-MT2-4; 0236 to 0238 by train-MT2-5; 0239 to 0242 by train-MT2-6; 0243 by train-MT2-7; 0244 to 0249 released, unused, when MT2 stopped at 07:10 UTC). 0160 to 0189 are released, unused. |
| S-118 | W18 | S-103c's follow-up: a public ID number type more published records carry than can be listed, confirmed by count (used, on autopilot/S-118) |
| S-117 | W18 | S-113's follow-up: the header styles `plain` and `sidebar` (S2 builds it, no number needed) |
| S-112, Q-20 | F3 | S-082's follow-ups (S-112, filed again 2026-12-01: its line was lost when the train merged integrate-S-082) and its question for John (Q-20) |
| D-203 | S2 | T-088g2: the popup's cookie (used, on autopilot/T-088g2) |
| S-426 | J1 chat (2026-12-09) | LoC-style conversion of the copied records and the signs page (John, 2026-12-09 01:46 CT) |
| S-427 | batch S10 (Sonnet, J1 chat) (2026-12-09); reserved D-411 | Collection contents in LoC style (John, 2026-12-09 01:51 CT) |
| S-428 | J1 chat (2026-12-09) | Descriptions as paragraphs and facts; contents without bullets |
| S-429 | batch S11 (Sonnet, J1 chat) (2026-12-09); reserved D-412 | Item page pictures: option A, never empty (John, 2026-12-09 02:52 CT) |
| S-430 | J1 chat (2026-12-09) | Item page: rights in details, no download or share, Shows last |
| S-431 | J1 chat (2026-12-09) | Item page: Where and Topics in the About tab |
| S-432 | J1 chat (2026-12-09) | Finding aid folded by series; picture toolbar under the picture; description and unit facts across the page |
| S-433 | J1 chat (2026-12-09) | Search within one collection (search index learns each item's collection) |
| S-434 | J1 chat (2026-12-09) | Bulk downloads for the connector; Omeka web copies for oversized masters |
| S-436 | J1 chat (2026-12-10) | Item page shows up to 100 pictures (was 12) |

### Admin size check counts the first load only (John, 2026-12-14 15:45 CT, S-546)

`npm run budgets` now holds the admin to 570 KB gzipped for what downloads at sign-in: index.html's scripts and everything they import statically. A screen loaded with `import()` is fetched when it opens and no longer counts; the total of every chunk is still printed. On main: first load 547 KB, every chunk 567 KB. Builders held for the admin size (N1, N5, N6 and others) should load new screens with `import()` and push again; N1's and N6's saved fixes (project docs `claude/n1-held-fix-2026-12-14.md`, `claude/n6-held-fix.patch.md`) can now be pushed. Never raise the budget.

### Start-up budget 340 for the page builder (John, 2026-12-14 17:59 CT)

John allowed one exception to "never raise a budget": the one-request start-up budget goes from 330 to 340 modules with the page builder (autopilot/N13, T-131). Core's page check needs eight of the builder's modules (builder-layout, builder-blocks, rich-text and their browser-safe helpers) on every page read, so they can't wait for `import()`; 338 measured. The raise is in N13's branch (scripts/check-budgets.mjs, with the reason), not a train's to question. The same commit counts admin CSS at first load like JavaScript (S-546) and makes Site Design a lazy route (admin first load 543 KB of 570). Every other budget rule stands.
