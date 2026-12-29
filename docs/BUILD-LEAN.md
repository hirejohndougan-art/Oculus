# JOHN'S LIST: everything left, in parallel chats, merged as soon as it passes (John, 2026-12-28 2:56 AM CT, with Time Machine part 2 added at 2:59 AM: "Reassess everything left to do ... Reschedule and plan everything in multiple chats to complete it all and merge as soon as possible")

**This section wins over everything below it, over REVIEW-FULL.md and over the project's "hold the merge" and "one builder at a time" rules, for the work listed here.** It replaces the one-group-at-a-time plan of December 27. **Still held, never merged:** S-139 (waits six months after the Omeka cutover) and S-140 (waits for Node 24.7 on the server). **Only John can do, so no chat takes them:** T-210g, T-210h, S-426, S-612, S-176, T-051, S-034f, T-100. Every other open `[ ]` or `[~]` line on the roadmap is a parent entry whose parts are all done (checked 2026-12-28); B13 closes them.

## How it works

- **Build chats and review chats never merge and never push to main,** not even documents. All their work, documents included, is on their own branch. **One merge run** (scheduled task "Oculus: merge run", every 2 hours) joins every finished branch, tests them together once, merges, and does all the bookkeeping on main.
- **A claim is a branch.** To take a group or review run: fetch; if `origin/autopilot/<branch>` doesn't exist, make it from main with one empty commit `CLAIM <id> <your chat's name> <time CT>` and push it without force. If the push is refused, another chat took it: take the next one.
- **Is someone on it?** A branch whose newest commit is under 60 minutes old, and doesn't start with `READY:`, is being worked on. Push at least every 30 minutes, an empty commit if need be. After 60 minutes without one, it stopped early: push `TAKEOVER <id> <chat> <time>` and carry on from it, never start over.
- **Finished:** the newest commit's subject starts `READY: <ids>`. Its body holds, in plain words: what is new and where, each task's roadmap line (under 30 words each), choices made for John, migrations added (or none), tests run, anything left out and why. Nothing may be pushed to that branch after it except by the merge run, which writes to the branch only to ask for a fix: `FIX: <what failed>` as the newest commit. The branch's own chat does that first at its next start, then marks it READY again.
- **Before READY:** merge main in; typecheck, eslint and prettier on changed files, i18n-literals and Spanish, the tests for what changed, build and budgets, and the browser tests for screens touched. **No full test per branch:** the merge run does it. Never use `[gate]`.
- A task that fails twice: leave it out of the branch, say so in the READY body, finish the rest.

## Build groups

| Group | Tasks, in order | Chat | Starts from | Mockup folder | Migrations and decisions | Follow-ups |
| --- | --- | --- | --- | --- | --- | --- |
| B0 | S-1450, S-1460 | done, Dec 28, 2:32 AM CT | | | | |
| B1 | S-2800, S-2890, S-2840, S-2850, S-2860 | Design. **Merged 2026-12-28** | main | design-area | 1400 to 1404 | S-3000 to S-3004 |
| B2 | S-2820, S-2830 | Small fixes (after B11). **Merged 2026-12-28** | `list-b1`, once S-2800 is on it | design-area, and exhibit-builder's Menu screens | 1405 to 1409 | S-3005 to S-3009 |
| B3 | S-2940, S-2960 | Exhibits. **Merged 2026-12-28** | main | exhibit-builder | 1410 to 1414 | S-3010 to S-3014 |
| B4 | S-2950 | Exhibits. **Merged 2026-12-28** | `list-b3` | exhibit-builder | 1415 to 1419 | S-3015 to S-3019 |
| B5 | S-2970 | Exhibits. **Merged 2026-12-28** | `list-b4` | exhibit-builder | 1420 to 1424 | S-3020 to S-3024 |
| B6 | S-2750, S-2760, S-2770 | Pictures. **Merged 2026-12-28** | main | exhibit-builder's Pick screens | 1425 to 1429 | S-3025 to S-3029 |
| B7 | S-2810 | Pictures. **Merged 2026-12-28** | `list-b6`, with `list-b1` merged in | design-area | 1430 to 1434 | S-3030 to S-3034 |
| B8 | S-2780, S-2790 | Names and photos. **Merged 2026-12-28** | main | exhibit-builder's ItemA, photo-viewer's Turn screens | 1435 to 1439 | S-3035 to S-3039 |
| B9 | S-2870, S-2880 | Names and photos. **Merged 2026-12-28** | main | names-and-places | 1440 to 1444 | S-3040 to S-3044 |
| B10 | S-2900, S-2930, S-2920 (with S-2890 from `list-b1`), S-2910 (with S-2880 from `list-b9`) | Public pages. **Merged 2026-12-28** | main | public-people-places-subjects | 1445 to 1449 | S-3045 to S-3049 |
| B11 | S-1448, S-1459a, S-1463, S-1468, S-1469, S-1459b (last: it touches the Design screens, so on top of `list-b1`) | Small fixes. **Merged 2026-12-28** | main | none | 1450 to 1454 | S-3050 to S-3054 |
| B12 | T-218, one public search for people, places, dates and events | Public pages. **Merged 2026-12-28** | `list-b10` | public-people-places-subjects, for the look | 1455 to 1459 | S-3055 to S-3059 |
| B13 | Final check: anything unfinished above, each new screen beside its mockup, finished parent entries closed | the merge run. **Merged 2026-12-28** | main | all | 1460 to 1464 | S-3060 to S-3064 |
| B14 | T-215, old maps over today's | Old maps. **Merged 2026-12-28** | main | none | 1465 to 1469 | S-3065 to S-3069 |
| B15 | T-216, partner collections | Partners and handwriting. **Merged 2026-12-28** | main | none | 1470 to 1474 | S-3070 to S-3074 |
| B16 | T-217, handwriting checked by a person | Partners and handwriting. **Merged 2026-12-28** | main | none | 1475 to 1479 | S-3075 to S-3079 |
| B17 | S-3080, settings as a cog with tabs, and Help beside the account (John, 2026-12-28 7:01 PM CT: "merge") | chat with John. **Merged 2026-12-28** | main | none | none | none |
| B18 | S-3090, a new item's next ID number filled in (John, 2026-12-28: "Sure", to building it and handing it to the merge run) | chat with John. **Merged 2026-12-28** | main | none | none | none |
| B19 | T-210i, pick a place's point on a map (John, 2026-12-28: "Use mine, and merge it", choosing his chat's copy of the two built) | chat with John. **Merged 2026-12-28**. Last tasks adds nothing to it and goes on to B20 | main, with `list-b18` merged in while it isn't on main (both change the record editor) | none | 1480 to 1484 | S-3081 to S-3084 |
| B20 | S-1559, harvesting's record names for a site at a path (John, same message; the chat chooses the names and writes the decision) | Last tasks. **Merged 2026-12-28** | main | none | 1485 to 1489 | S-3085 to S-3089 |
| B21 | T-210j, "Located in" at the top of a place's page (John, 2026-12-29 1:58 AM CT: "Whatever is built and not merged please list and merge") | chat with John. **Merged 2026-12-29** | main | none | none | none |
| B22 | S-3100 and S-3110, the largest file and playable recordings said on the upload screens, and large files sent in pieces up to 2 GB (John, 2026-12-29, about 2 PM CT: "Yes, merge both") | chat with John. **READY, for the next merge run** | main | none | none | none |
