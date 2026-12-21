# Lean build runs (John, 2026-12-21: "do whatever gets it done")

**These rules override AUTOPILOT.md and SPRINT.md wherever they differ.** The old process spent most of each run reading very large documents, running the whole gate several times, getting per-task reviews and writing long notes. A run now spends its effort on code.

## What a run reads

- This file. Nothing else up front.
- To pick and understand a task: `grep -n` for its ID in `docs/ROADMAP.md` and read only that line and its sub-items. Never read ROADMAP.md, DECISIONS.md, SPRINT.md, REVIEW-LATER.md, PROGRESS.md or ROADMAP-DONE.md whole.
- When the code you're changing names a decision (D-NNN), grep DECISIONS.md for that one entry.
- `docs/ROADMAP.md` now holds only open, build-now work. Finished tasks are in `ROADMAP-DONE.md`; build-later, deferred and paused tasks are in `ROADMAP-LATER.md` (never built by a run).

## Picking work

Build-now = an open (`[ ]`, `[~]`, `[!]` with a new idea) line in ROADMAP.md, not marked `(needs John)`, not T-051, S-034f, S-176, S-139 or S-140, whose `deps:` are done. Order:
1. Tasks already BUILT on a branch: merge them if they still pass; otherwise note why and move on.
2. Bugs and the shared-hosting work (S-621, S-622, S-623, S-268).
3. The rest, small and unblocking first.

A `[~]` line naming an old builder (N-, M-, O-, G- …) whose branch has had no commit for 2 days is free: reuse its branch if it helps.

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
