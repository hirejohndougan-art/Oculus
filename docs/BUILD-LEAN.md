# ONE CHAT PER TASK (John, 2026-12-22 17:01 CT: "schedule all the build now items, each gets it's own chat. Hold the merge")

Each task below is built by its own scheduled chat, started once on December 22 (Central time). This replaces "one scheduled run at a time", and picking a task from the list. **The merge stays on hold:** everything under "HOLD THE MERGE" still applies, except as said here.

| Task | What to build | Branch | Build on | Migrations | Decisions | Follow-ups | Starts |
| --- | --- | --- | --- | --- | --- | --- | --- |
| S-493b | the map picker only (part 2) | `autopilot/S-493b2` | autopilot/S-493b1 | 0630 to 0634 | D-640 to D-642 | S-637 to S-639 | 5:25 PM |
| S-489 | reports in profiles | `autopilot/S-489` | main | 0635 to 0639 | D-643 to D-645 | S-640 to S-642 | 5:32 PM |
| T-116 | the rest of spreadsheet import | `autopilot/T-116-rest` | autopilot/S-493b3 | 0640 to 0644 | D-646 to D-648 | S-643 to S-645 | 5:39 PM |
| S-616 | use of collections, parts b and c | `autopilot/S-616` | main | 0645 to 0649 | D-649 to D-651 | S-646 to S-648 | 5:46 PM |
| S-475 | wizard leftovers | `autopilot/S-475` | main | 0650 to 0654 | D-652 to D-654 | S-649 to S-651 | 5:53 PM |
| T-171e | NAGPRA requests and repatriation | `autopilot/T-171e` | main | 0655 to 0659 | D-655 to D-657 | S-652 to S-654 | 6:07 PM |
| T-172c | visitor accounts and group membership | `autopilot/T-172c` | main | 0660 to 0664 | D-658 to D-660 | S-655 to S-657 | 6:14 PM |
| T-174 | community records | `autopilot/T-174` | main | 0665 to 0669 | D-661 to D-663 | S-658 to S-660 | 6:21 PM |
| T-186 | the spreadsheet import wizard | `autopilot/T-186` | autopilot/T-116-rest, once T-116 is held | 0670 to 0674 | D-664 to D-666 | S-661 to S-663 | 11:10 PM |
| T-172e | visitors' favourites and saved lists | `autopilot/T-172e` | autopilot/T-172c, once T-172c is held | 0675 to 0679 | D-667 to D-669 | S-664 to S-666 | 11:40 PM |

- **Build only your own task.** If your branch, or an older branch for the task, already has work, continue from it.
- **Use only your own numbers,** lowest first; don't look for the next free one. Unused numbers stay unused.
- **Push your branch at least once an hour,** finished or not, so work isn't lost and the check run can see you are working.
- **Tests:** the checks for what you touched. Don't run the full gate; the check run does that for all the branches together.
- **Several chats push to main.** Only `docs/HELD.md`, your own roadmap line and your one PROGRESS.md line go there. If a push is refused, fetch, rebase and push again; keep every other chat's lines.
- **Done:** the HELD.md line, and `BUILT, NOT MERGED (held; <task> chat, <date>)` at the start of the roadmap line. Then stop.
- **The check run** ("Oculus: build and hold", every 3 hours) takes over a task whose chat has stopped, tests the held branches together, reports each batch, and turns itself off at the end. A task is stopped when it isn't held, its start time is over 3 hours ago and its branch has no commit in the last 3 hours.

# HOLD THE MERGE (John, 2026-12-21 15:58 CT): build, don't merge

Until John says otherwise, **nothing is merged to main.** Each task is built on its own branch `autopilot/<task>` and pushed; main is not touched except to record the hold list below. This replaces "Merge to main" and "Mark the line done" under Building, and the end-of-run gate on main.

- **Build** each task on `autopilot/<task>` from main. When a task needs another held task, branch from that task's branch and say so in the hold list.
- **Check** each task as under Building (typecheck, lint, prettier, i18n, the touched tests). Once at the end of each run, merge all the branches this run built into one local throwaway branch from main (never pushed) and run the full `npm run gate` there; if it fails, fix the branch at fault. A task that fails twice is marked `[!]` with one sentence, its branch pushed.
- **Record** it in `docs/HELD.md` (one line: `<ID> · <plain name> · autopilot/<task> · <last commit> · built on main <sha> or on autopilot/<other> · tests passed <n>`), and change the roadmap line's start to `BUILT, NOT MERGED (held; <run name>, <date>): branch autopilot/<task>.` Commit and push only those two docs to main.
- **Decision and migration numbers:** main alone doesn't show the held tasks' numbers. Before taking one, find the highest on main **and** on every branch in `docs/HELD.md` (fetch them; also this run's own branches), take the next one above all of them, and add it to the task's HELD.md line. This replaces "the highest on main" further down.
- **Test each batch together:** before reporting a batch ready (the last, smaller one too), merge all of its branches, plus any held branches they build on, into one local throwaway branch from main (never pushed) and run the full `npm run gate` there. If this covers every branch the run built, it replaces the end-of-run gate. If it fails, fix the branch at fault first; if it still fails, say so in the report instead of "ready to merge".
- **Phase 9 (T-199 and its parts) belongs to John's page builder chat** (John, 2026-12-21 16:28 CT: "start building"). Scheduled runs never take it, any line saying `In progress (John's page builder chat`, or change `packages/admin/src/builder/blueprint/`. Its held parts are listed in HELD.md under their own heading, not counted in the batches of 10, and merge back to back when all are done.
- **Batches of 10:** count the lines in HELD.md. Each time the count reaches 10, 20, 30… the run's report starts with "Batch N ready to merge" and lists those 10 (ID, plain name, branch). Otherwise the report is short.
- When the build-now list has nothing left to build, report the last (smaller) batch and turn the schedule off as below.

# Lean build runs (John, 2026-12-21: "do whatever gets it done")

**These rules override AUTOPILOT.md and SPRINT.md wherever they differ.** The old process spent most of each run reading very large documents, running the whole gate several times, getting per-task reviews and writing long notes. A run now spends its effort on code.

## What a run reads

- This file. Nothing else up front.
- To pick and understand a task: `grep -n` for its ID in `docs/ROADMAP.md` and read only that line and its sub-items. Never read ROADMAP.md, DECISIONS.md, SPRINT.md, REVIEW-LATER.md, PROGRESS.md or ROADMAP-DONE.md whole.
- When the code you're changing names a decision (D-NNN), grep DECISIONS.md for that one entry.
- `docs/ROADMAP.md` now holds only open, build-now work. Finished tasks are in `ROADMAP-DONE.md`; build-later, deferred and paused tasks are in `ROADMAP-LATER.md` (never built by a run).

## Picking work

Build-now = an open line (`[ ]`, `[~]`) in ROADMAP.md whose `deps:` are done and whose first 300 characters say none of: `BUILD LATER`, `OPTIONAL`, `DEFERRED`, `PAUSED`, `DROPPED`, `NEXT PHASE`, `AFTER THE BUILD`, `needs John`, `Waiting on John`, `John's chat`, `Waiting on a chat with John`, `John runs`. Also never T-051, S-034f, S-176, S-139 or S-140. A summary line whose sub-items are listed under it is done when its build-now sub-items are; build the sub-items, not the summary.

**Old claims are free.** Lines that say "In progress (N…)", "MOVED to N18" or "Other runs: skip this task" come from the round 3 builders (N1 to N18) and merge train (M3), which have all stopped. Treat them as free. Look at the builder's branch (`autopilot/N7`, `autopilot/N12` …) for finished commits you can reuse, and say so on the line.

Order:
1. **Already built, waiting to merge:** S-621, S-622 and S-623 (the three update bugs) are built on `autopilot/N18` (commits b9e39b3, b11d493, a2ca9ac, 2026-12-21). Merge that branch first if its tests pass. Then any other line saying `BUILT, NOT MERGED` for its unmerged part (S-268, T-116, T-166, T-191, T-197, S-542), if the builder's branch still applies cleanly; if it doesn't, rebuild just that part.
2. S-570 (page editor at phone width), then the rest, small and unblocking first.
## Building

1. Branch `autopilot/<task>` from main. Write the code and its tests (a bug fix gets a test that fails without the fix).
2. Check the parts you touched: `npm run -s typecheck`, `npx eslint <changed files>`, `npx prettier --check <changed files>`, `node scripts/i18n-literals.mjs` when you added words, and `npx vitest run <the test files for what you changed>`. Run `npm run -s build && npm run -s budgets` when you changed start-up code or the admin bundle.
3. Merge to main with `--ff-only` (rebase first if main moved), push.
4. Mark the line done in one short sentence: `- [x] <ID> MERGED, NOT REVIEWED (<run name>, <date>): <what it does, in under 30 words>.` Delete the line's old history text; git keeps it.

## Once per run, at the end

- Run the full `npm run gate` once on main. If it fails, fixing main is the next thing you do, before ending.
- Raise `gate-baseline.json` to the new test count (never lower it).
- Add **one** short entry at the top of `docs/PROGRESS.md` for the whole run: the tasks merged, the gate result, the test count.

## What a run no longer does

- No independent reviewer subagents. Everything merged is reviewed once, after the build (John's plan); the `NOT REVIEWED` mark on the roadmap line is the record. No REVIEW-LATER.md entries.
- No claim commits, number reservations or merge lock while only one scheduled run builds at a time. Take the next free decision or migration number by grepping for the highest on main when you need one.
- Decision entries only for real design choices that are hard to change (a schema, a public format, a security model, a new dependency), at most five lines.
- Don't re-word or tidy roadmap lines you aren't working on.

## Never

Deploy; touch the live server or live sites; run the connector's check_for_updates; force-push main; delete what you didn't create; use `git stash`; put secrets in the repo; weaken the gate (lower the baseline, skip or delete tests, loosen lint, type or audit settings).

## When something needs John

Mark the line `(needs John)` with one plain-English question and move on. A task that fails twice: mark it `[!]` with one sentence on where it broke, push its branch, move on.
