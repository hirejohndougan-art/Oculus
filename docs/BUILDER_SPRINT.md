# Page builder sprint (John, 2026-12-04)

John's instructions (2026-12-04 01:02 CT): build the Blueprint-style page builder (roadmap section "Page builder", T-131) **in several parallel chats, starting Monday 2026-12-07 at 4:00 AM Central, and just get it built.** Scheduled workers B1 to B5 start at 4:10, 4:12, 4:14, 4:16 and 4:18 AM (moved by John, 2026-12-04 07:37 CT) and run again every six hours (10 AM, 4 PM, 10 PM) until the builder is done.

**S-186 goes first (John, 2026-12-04 07:37 CT).** On Monday 2026-12-07 the S-186 run (always-running app on SiteGround) starts alone at 3:08 AM CT and has full priority. Every other builder starts an hour later (L2 4:06, L1 4:07, page builder workers B1 to B5 4:10 to 4:18, then every six hours). Until S-186's first merge is on main, or until 6:08 AM CT if it hasn't merged by then, no other builder takes the merge lock or pushes to main except its claim commit; build and push your own branch meanwhile. If the S-186 run holds the lock, wait for it as the lock rules say.

While this file says IN FORCE, its rules override AUTOPILOT.md and SPRINT.md where they differ, for T-131 tasks only. AUTOPILOT.md's "Rules that never change" still apply: never force-push or rewrite `main`, never weaken the gate, no secrets or private data (the repo is public), no copyleft code, never touch a live site or server, never deploy, never decide a `(needs John)` item.

**Status: IN FORCE.**

## John's decisions (2026-12-04)

1. **Reuse Blueprint.** Blueprint (github.com/hirejohndougan-art/blueprint) is MIT-licensed since its D-005 (2026-12-04), so its editor may be reused. Attach it with add_repo (read access). Useful first: `src/editor/tree.js`, `tree-moves.js`, `nested.js`, `history.js`, `device-changes.js`, `units.js`, `color-math.js`, `shorthand.js`, `version-diff.js`, `clipboard*.js`, then the editor screens (`App.jsx`, `panels.jsx`, `navigator.jsx`, `context-menu.jsx`, `palette.jsx`, `library.jsx`, `device-preview.jsx`). Port to TypeScript; replace every `wp.*` call with Oculus's API; follow `design/DESIGN.md` and React Aria. Note "ported from Blueprint (MIT, commit <sha>)" in each file that reuses code. Blueprint's PHP widgets and page drawing are not reused: Oculus draws pages in TypeScript.
2. **Locked to ADA compliance by default.** Out of the box, every style choice comes from the theme (its colours, fonts, sizes and spacing steps), and the accessibility check blocks publishing anything that fails WCAG 2.2 AA.
3. **An "Advanced design" section in the settings unlocks more** (custom colours, sizes, spacing, backgrounds and the like) for a site, turned on by a system manager. With it on, the builder **warns clearly whenever a choice steps out of ADA compliance** (which rule, on which element, how to fix it), at the moment it's made and again at publish. Turning it on and off is in the change log. Even unlocked, there is **no free HTML, no custom CSS and no scripts** on public pages (D-132, D-161): every value is checked data, and styles are produced into a stylesheet, never inline.
4. **Edit from both places.** The builder opens from Site Design (Pages) and from the public site's edit bar ("Edit this page").
5. **Keep the simple editor until the builder is completely ready.** The switch-over (T-131u) is the last task: only after every other T-131 part is merged and the full review (T-131t) has passed. Until then both exist; the builder edits only pages switched to it.
6. **Widgets now:** today's blocks, plus buttons, spacers and dividers, an image gallery, video embeds, accordions and tabs, an icon list, and a hero banner with a background image. The rest of Blueprint's widgets come later.

## How the workers work

1. `git pull` main. Read this file, the "Page builder" section of `docs/ROADMAP.md` and D-247 when it exists.
2. **Pick** the first `[ ]` T-131 part whose deps are all merged on main (or built on a pushed branch: then start from that branch and write the base in the claim).
3. **Claim** it on main: change its line to `[~] … Building (B<n>, <date time CT>): branch autopilot/<id>.` and reserve any migration (above `packages/db/migrations`' highest and every reservation in SPRINT.md's "Reserved numbers") or decision number in SPRINT.md's table **in the same commit**. Commit "Claim <id> (B<n>)", push. If the push is rejected, pull and pick again.
4. **Build** on `autopilot/<id>` with tests (every feature with tests; follow `design/DESIGN.md` for anything a person sees). Push after every meaningful step.
5. **Check:** typecheck, ESLint and Prettier on changed files, and the test files of every package you touched. Run the full gate (`npm run gate`) on parts marked (risky).
6. **Merge now, review later:** fetch main, rebase onto it (re-run your tests), `git merge --ff-only` into main and push. Mark the line `[x] … MERGED, NOT REVIEWED (B<n>, <date time CT>)`, add one line to `docs/REVIEW-LATER.md` and one entry at the top of `docs/PROGRESS.md`, in the same push. Never force.
7. Take the next part. Keep going until the session ends or nothing is ready. If a part can't be finished, push the branch and set the line back to `[ ]` with what's left and the branch name.
8. **Stale claims:** a `Building (…)` claim older than 6 hours whose branch has had no push for 6 hours may be taken over.
9. **When nothing is left:** if every T-131 part is `[x]` and T-131u is done, change Status above to DONE, push, and turn off your own scheduled task (update_trigger, enabled false). If parts are only waiting on others' claims, stop for this run.
