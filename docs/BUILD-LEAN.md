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
| B22 | S-3100 and S-3110, the largest file and playable recordings said on the upload screens, and large files sent in pieces up to 2 GB (John, 2026-12-29, about 2 PM CT: "Yes, merge both") | chat with John. **Merged 2026-12-29** | main | none | none | none |
| B23 | S-3120, a full map under Explore, and public maps that zoom and drag (John, 2026-12-29: "yes, because people will want to zoom in and see items on a map and interact with them. the map needs a full page under explore") | chat with John. **Merged 2026-12-29** (John, 4:38 PM CT: "Yes, merge it") | main | none | D-1490, no migration | S-3121 |
| B24 | S-3130, the Updates page redrawn (John, 2026-12-29, 4:06 PM CT: "go ahead and build and merge when safe") | chat with John. **Merged 2026-12-29** | main | none | none | none |
| B25 | S-3140 and S-3150, a drawing for a place with no photo, and one Health tab with the checks as a list (John, 2026-12-29, 4:06 PM CT: "go ahead and build and merge when safe") | chat with John. **Merged 2026-12-29** | main | none | none | none |
| B26 | S-3160, the templates organizations need (John, 2026-12-29: "go through and ensure that all the templates that organizations will need are built and ready") | chat with John. **Merged 2026-12-30** (John, 4:56 PM CT: "yes") | main | none | none | none |
| B27 | S-3170, a profile with a photo for everyone who signs in, and a People page (John, 2026-12-29: "start building and merge when safe") | chat with John. **Merged 2026-12-30** | main | none | 1500 | none |
| B28 | S-3121, records maps and tours that zoom and drag (John, 2026-12-29, 4:48 PM CT: "start building and merge when safe") | chat with John. **Merged 2026-12-30** | `list-b23` | none | none | none |
| B29 | S-3180, Copy beside a page's move buttons, and deleting or removing a page asks first (John, 2026-12-29, 5:08 PM CT: "yes", to adding it to the merge) | chat with John. **Merged 2026-12-30** | main | none | none | none |
| B30 | S-3200, the Storage page redrawn: one place at a time beside a list in batches of twenty, one search, moving several at once, and box sizes on their own page (John, 2026-12-29, 5:05 PM CT: "go ahead and build and merge when ready") | chat with John. **Merged 2026-12-30** | main | none | none | none |
| B31 | S-3210 and S-3220, an item marked missing or found from its own page, loss reports setting the same flag, and a list of missing items to print (John, 2026-12-29, 5:08 PM CT: "yes and build now", then "merge when done") | chat with John. **Merged 2026-12-30** | main | none | 1510, renumbered if B27 or B32 needs it | none |
| B32 | S-3190, a backup shows how far it is, and can be paused, resumed and stopped (John, 2026-12-29, 5:09 PM CT: "build and merge when safe") | chat with John. **Merged 2026-12-30** | main | none | 1485, renumbered above B27's 1500 if that is merged first | none |
| B33 | S-3300, messages between the people who sign in (John, 2026-12-29: "start building and merge when safe") | chat with John. **Merged 2026-12-30** | `list-b27` | none | 1501, with or after B27 | none |
| B34 | S-3230, several exhibits at once in the Exhibits list, and Empty the Trash (John, 2026-12-29, 5:43 PM CT: "Yes", to handing it to the next merge run) | chat with John. **Merged 2026-12-30** | main | none | none | none |
| B35 | S-3240, one simpler builder for exhibits and the site's pages: one bar, and Elements, Pages, Look and Details on the left (John, 2026-12-29, ~6:20 PM CT: "Build it, merge when safe") | chat with John. **Merged 2026-12-30** | `list-b34` | none | none | none |
| B36 | S-3310, tickets: report a problem or suggest something, and system managers answer (John, 2026-12-29: "start building and merge when safe") | chat with John. **Merged 2026-12-30** | `list-b33` | none | 1502, with or after B27 and B33 | none |
| B37 | S-3320, Help inside Oculus: this page's topic beside it, or the full guides with contents, index and search (John, 2026-12-29, 6:50 PM CT: "Yes", to building it and handing it to the merge run) | chat with John. **Merged 2026-12-30** | `list-b30`, with `list-b36` merged in | none | none | none |
| B38 | S-3360 (its claim says S-3320, which B37 has: use S-3360 from here on), visitors' messages in Messages, junk, email replies, and a code for web links (John, 2026-12-29: "start building and merge when safe") | "Oculus build: people and sites". **Merged 2026-12-30** | `list-b36` | none; the approved mockup and the choices are in the project doc `claude/oculus-profiles-messages-tickets.md` | 1503 | none |
| B39 | S-3330, managing people from the People page, and site managers inviting people to their own site (same approval) | "Oculus build: people and sites". **Merged 2026-12-30** | `list-b38` | same doc | 1504 | none |
| B40 | S-3340, site managers create and manage sites; S-3350, deleting a site with a system manager's approval and 30 days in the trash (same approval) | "Oculus build: people and sites". **Merged 2026-12-30** | `list-b39` | same doc | 1505, 1506 | none |
| B41 | S-1938, a design draft's version is never used twice; S-1947, Pages, News, Events, Theme settings and Google ask before typing is lost. Left open by F44 and F45, whose READY commits describe them (John, 2026-12-29, 8:24 PM CT: "Make sure everything is assigned") | "Oculus build: last fixes". **Merged 2026-12-30** | `full-45`, with `full-44` and `list-b35` merged in | none | 1507 | none |
| B42 | S-3370 to S-3374, fixes for what the live error log showed: password checks and background runs that ran out of memory, requests lost as an update switches, log noise, and the shared files folder warning cleared by Oculus itself (John, 2026-12-29, 9:40 PM CT: "Those other issues can you resolve them") | chat with John. **Merged 2026-12-30** (John, 10:17 PM CT: "Merge immediately when you finish building") | main | none | none | none |
| B43 | S-3380, a moving map opens where most of its pins are, not on the whole world for one far-off place (John, 2026-12-30, 4:18 AM CT: "Yes", to building it and merging it once the full test passes) | chat with John. **Merged 2026-12-30** | main | none | none | none |
| B44 | S-3390, Publish in the Exhibits Drafts list, for one or several (John, 2026-12-30: "No option to publish drafts from the drafts screen", then "merge as soon as possible") | chat with John. **Merged 2026-12-30** | main | none | none | none |
| B45 | S-3400, any notification can be dismissed, urgent ones too, and Clear is called Dismiss; the bell pulses in place of the box over every page (John, 2026-12-30: "clear sounds like uncheck, and when i select notifications no matter what they are i should be able to clear them", "notifications are showing up in the body of the site right below search, this is unnecessary since we have the bell icon") | chat with John. **Merged 2026-12-30** | `list-b44` | none | none | none |
| B46 | S-3410, the Claude desktop app works in the desktop version and adds files to it, and the connector reaches everything the admin does (John, 2026-12-30) | chat with John. **Merged 2026-12-30** | main | none | D-1507 | none |
| B47 | S-3500 to S-3530, the Items list (kinds, column order, page numbers, several at once), the facts under a photo in full, and one-press hiding of photos (John, 2026-12-30: "build") | chat with John. **Merged 2026-12-30.** **John's yes to merge, 2026-12-30, 9:03 PM CT** | main | none | none | none |
| B48 | S-3420, the import folders are made by Oculus itself, beside the files folder (John, 2026-12-30) | chat with John. **Merged 2026-12-30** | main | none | none | none |
| B49 | S-3540, each site keeps its own storage (John, 2026-12-31, 1:43 AM CT: "Yes", to building it and merging it once the full tests pass, with the stored boxes given to their sites) | chat with John. **Merged 2026-12-31** | main | none | 1508, D-1508 | none |
| B50 | S-3610, the review of the ten tasks merged after the final check (John, 2026-12-31: "Put it on the list") | not started, no chat yet | main | none | none | none |
| B51 | S-3620, clicking a picture opens the photo viewer, admin and public (John, 2026-12-31: "I have new items but don't build yet") | not started; wait for John's word to build | main | none | none | none |
| B52 | S-3630, the map by year changes in place, no page reload (John, 2026-12-31: "I have new items but don't build yet") | not started; wait for John's word to build | main | none | none | none |
| B53 | S-3640, Updates on Settings' main list, saying what an update brings first (John, 2026-12-31) | not started; wait for John's word to build | main | none | none | none |
| B54 | Back end look-over, round 1: S-3650 (phone), S-3660 (Settings pages), S-3670 (wizards); build S-3620, S-3630 and S-3640 (B51 to B53) with it, one full test (John, 2026-12-31: "Add to the build list") | chat with John ("Start building"). **Merged 2026-12-31** | main | none | none | none |
| B55 | Back end look-over, round 2: S-3680 (out of line), S-3690 (buttons), S-3700 (finding your way), S-3710 (wording), after B54 (John, 2026-12-31: "Add to the build list") | chat with John ("build part 2"). **Merged 2026-12-31** | B54 | none | none | none |
| B56 | What a new site starts with: S-3720 (home page), S-3730 (a look picked when it is made), S-3740 (a warning about blanks) (John, 2027-01-01: "Go ahead and add that to GitHubs build"); with S-3770 (the menu) and S-3780 (the desktop keeps up), John, 2:25 PM | chat with John ("build them and the menu"). Built, held on `autopilot/list-b56` | main | none | none | none |
| B57 | S-3800, Cards: an exhibit shown one item and story at a time, as one of the exhibit building options (John, 2027-01-01: "this looks good, it becomes of of the exhibit building options") | not started; wait for John's word to build | main | `design/2027-01-01-card-exhibit` | none | none |

- Branches are `autopilot/list-b<n>`. "Starts from" another group's branch means that branch's newest commit, whether or not it is merged; if it is on main by then, start from main. If what you need isn't pushed yet, do your chat's other work first, then look every 10 minutes for up to 2 hours.
- **Read first:** this section, each task's roadmap line (grep the ID, never read the file whole), and `design/2026-12-27-mockups/README.md` with that group's screens. The mockups are the brief for layout and words; follow Oculus's own components, colors and fonts. John's own words and decisions are in the project doc `claude/oculus-build-when-john-says.md`.
- **Nothing lost:** everything a changed screen can do today stays reachable, old addresses keep working, and permission and public rules stay exactly as strict, with tests. A fault gets a test that fails without the fix. Take pictures of new screens, computer and phone, and compare them with the mockup.
- **Side by side:** Design, Menus, Exhibits, Pictures and Small fixes all touch the admin's site screens. Put new code in files of its own and keep changes to shared files (the catalogs, `service.ts`, `staff-api.ts`, the Design frame) small.
- **B14 to B16 (Time Machine part 2; John, 2026-12-28 2:59 AM CT: "Please include it"):** John approved building them. Read their roadmap lines and the project doc `claude/oculus-time-machine-plan.md`. Build everything that doesn't need what only John can supply, test it with invented data, and leave the feature switched off, unseen by visitors, until staff set it up. Phone, keyboard and screen reader as in the Time Machine's goal. The READY body says what John must do to use each.
  - **T-215:** one page with a script map (a decision entry, since D-179 has none), a fade control, a text alternative, and a place in the admin to paste or upload a map's Georeference Annotation, stored in Oculus. Packages with a permissive license only, loaded on that page only, no account or key; the tiles come from D-179's setting. Mend the item page's IIIF manifest link too. Measure many image requests on the simulated shared host. No scan is lined up by you: that needs John's maps.
  - **T-216:** a partner is off until a manager records its written permission (who, when, the document) and turns it on. Collected in small batches in the background job, kept apart from the Society's records, credited, linked back, removals followed. Guard its outgoing requests as the other outside fetches are guarded. Contact no real partner: test against a local stand-in.
  - **T-217:** Oculus's side (sending pages out, taking text back as a draft, comparing it with the scan, approving, the error rate) and a small script with a guide for running Kraken on another computer. No model or Kraken code in the repository. Nothing is public or searchable before a person approves it.
- **T-218:** Claude chose yes for John. Oculus's own database only, public output only, nothing hidden ever named.

## The full review, F01 to F56, by four chats at once

The rules in REVIEW-FULL.md hold, except: a run is claimed by its branch `autopilot/full-<nn>` as above, not on main; no full test of its own; no row, roadmap, HELD.md, PROGRESS.md or problems.tsv change (the merge run does those); no publishing of John's review page (the merge run does it). Each run's marks in `docs/review/files.tsv` are on its branch. Its problems go in a new file `docs/review/new/F<nn>.tsv`, same columns, `held`. A run with no problems still marks its files and says READY.

- **First, any order from the top:** F02 to F06, F08, F11 to F19, F21 to F23, F25 to F33, F35, F37 to F39, F46, F48, F49, F51 to F54.
- **Only once these build groups are on main,** since they change the same files: F07, F09, F10 after B10 and B12, F07 after B20 and F10 after B21 too; F20, F24 after B8, B7 and B19; F34, F36, F50 after B11; F40 to F45 after B1 to B7; F47 after B9.
- **F55** after all of those, B14 to B26, B28 to B31, B32, B34, B35, B27, B33, B36, B37 and B38 to B43, whose new files it adds to a run and reads. **F56** last, when F01 to F55 are merged: the checker says nothing is left, everything changed since it was read is read again, `npm audit`, and anything found fixed.
- Take the first run in that order that has no branch, or one that stopped early.

## The merge run

1. **One at a time.** If `autopilot/merge-run` has a commit under 100 minutes old, or its test is running on GitHub, and it isn't on main, stop; if that run died after its test passed, finish its merge.
2. **Collect** every `autopilot/list-b*` and `autopilot/full-*` branch not on main whose newest commit starts `READY:` (and `autopilot/full-01`, once its own full test passed). Nothing ready: stop with one line. A group that starts from another merges only with or after it.
3. **Join** them on `autopilot/merge-run`, made new from main (delete nothing; if the branch exists from an earlier merge, fast-forward it to main first). Keep both sides of every clash. A migration must sort above main's highest: renumber the new ones in order (never one on main), then `npm run db:fingerprints`. Run typecheck, lint, build and budgets here, and look for two branches changing the same screen.
4. **Full test:** last commit with `[gate]`; wait for it in the foreground (about 80 minutes). It must pass on both PostgreSQL versions. A failure you can fix quickly: fix it with a test. Otherwise take the branch at fault out, push `FIX: <what failed>` to it, and test the rest again. Never merge without a pass.
5. **Merge** fast-forward only. In the same push: `gate-baseline.json` raised, never lowered; each task `[x] <ID> MERGED, NOT REVIEWED (John's list, <date>): <under 30 words>`; review runs' rows Done with the date and problems fixed; `docs/review/new/*` moved into problems.tsv as `merged`; a short PROGRESS.md note; MERGE-LOCK.md "MERGED WITH JOHN'S LEAVE: ..." then his hold line again. Then John's review page, as REVIEW-FULL.md says.
6. **Then look again** (step 2) and carry on while something is ready and you have room. When B1 to B12 and B14 to B16 are merged, do B13. When B17 to B26, B28 to B31, B32, B34, B35, B27, B33, B36, B37, B38 to B49 and F56 are merged too, turn off every scheduled task of this section whose name starts "Oculus build:", "Oculus review:" or "Oculus: merge run".

**John's live site installs a merge by itself unless it has a database change.** So main must never be broken, a half-built screen is never merged, and the report says which of the two it is. **Never,** in any of these chats: deploy, use the Oculus connector, change a live site, menu, page or record, force-push, use git stash, delete what you didn't create, handle real passwords or keys, or weaken a test.

# ONE CHAT PER TASK: C1 to C9 (John, 2026-12-26 1:11 PM CT: "Open a chat for each remaining item and start building immediately. Hold the merging. When they all finish I'll ask you to merge them 1 at a time in order")

**This section wins over everything below it for these nine tasks.** It replaces "one scheduled builder at a time" and groups G13, G14 and G15, which are turned off so nothing is built twice. **Build and hold: no chat merges code to main or takes the merge turn.** Only the chat John asks merges them, one at a time, in the order below (small and safe first, public pages last).

| Merge order | Chat | Task | Migration | Decision | Follow-ups |
|---|---|---|---|---|---|
| 1 | C1 | S-1061, a thumbnail test with its own clock | 1141 | D-1141 | S-1210 to S-1219 |
| 2 | C2 | S-1151, a download test that doesn't depend on speed | 1142 | D-1142 | S-1220 to S-1229 |
| 3 | C3 | S-1150, backups pick PostgreSQL tools that fit the server | 1143 | D-1143 | S-1230 to S-1239 |
| 4 | C4 | S-1110, QR codes on labels for a site under the admin's address | 1144 | D-1144 | S-1240 to S-1249 |
| 5 | C5 | S-1100, no "changed since" mark from an update alone | 1145 | D-1145 | S-1250 to S-1259 |
| 6 | C6 | S-1090, one-exhibit editors get the newer features | 1146 | D-1146 | S-1260 to S-1269 |
| 7 | C7 | S-1060, filters on Browse | 1147 | D-1147 | S-1270 to S-1279 |
| 8 | C8 | S-1120, pictures beside the parts of an arranged page | 1148 | D-1148 | S-1280 to S-1289 |
| 9 | C9 | S-996, the home page's pictures kept, after a second check of S-1004 (saved copies of public pages) | 1149 | D-1149 | S-1290 to S-1299 |
| 10 | C10 | S-1300, an exhibit's Previous and Next links drawn as buttons (added by John, 2026-12-26 1:58 PM CT: "Schedule a chat to build it now"; the rules here for the nine are its rules too) | 1150 | D-1150 | S-1301 to S-1309 |
| 11 | C11 | S-1270, S-1290 and S-1260, in that order, one branch each (John, 2026-12-26 3:08 PM CT: "Yes" to building the three small ones once the merge of C1 to C9 finishes, and holding them) | 1151 to 1153 | D-1151 to D-1153 | S-1310 to S-1319 |

- **Each chat builds only its own task,** on `autopilot/<task>` made from main, and leaves the other branches alone. Use a migration only if one is truly needed. A new problem you find gets a follow-up line on the roadmap, not a fix here, unless your task caused it.
- **Shared files:** C1 and C2 change the same test file (`staff-api.file-reads.test.ts`), so each touches only its own test. C5 and C6 both work on exhibits; C7, C8 and C9 on public pages. Keep changes to shared files small and put new code in files of its own.
- **Checks per task:** code and tests (a bug fix needs a test that fails without it), typecheck, eslint on changed files, prettier, `i18n-literals` and Spanish when words change, the tests for what changed, and build and budgets when start-up code or the admin bundle changes. Merge main in before the last check if code there moved. The full gate runs once on all nine joined, by John's redesign chat, not by each chat.
- **When done,** push docs only to main: one HELD.md line (task, plain name, branch, last commit, numbers used, database update or not, tests passed), the roadmap line starting `BUILT, NOT MERGED (held; chat C<n>, <date>)` with the branch, and one short PROGRESS.md note. If the push is refused, pull and try again; never force it.
- A task that fails twice: `[!]` with one sentence on why, push the branch, stop.

# BUILD AND MERGE IN TURN: groups G1 to G14 (John, 2026-12-25 05:52 CT: "Check for anything not scheduled to be built and schedule them in groups among a fair share of chats. Schedule them to merge where they don't interrupt each other")

**HOLD AGAIN (John, 2026-12-25 2:53 PM CT: "can you start them all now and hold their merge"). This paragraph wins over everything below it in this section.** G4 to G14 build and hold: none of them merges code to main, takes the merge turn or uses the five merging steps, until John says so.

- **Hold instead of merging:** build each task on `autopilot/<task>` and push it. Merge main into the group's last branch, run the full gate there and fix what fails. Then, docs only, push to main: one HELD.md line per task (ID, plain name, branch, last commit, what it was built on, migration and decision numbers, tests passed), the roadmap line starting `BUILT, NOT MERGED (held; group G<n>, <date>)` with the branch, and one short PROGRESS.md note.
- **Read "Starts from G<n> merged" as "starts from that group's branch":** G5 carries on from `autopilot/T-208c`; G6 starts from `autopilot/T-208c`; G7 from G6's last branch; G8, G9 and G11 from G7's last branch; G10 from G8's last branch; G12 builds T-205f and T-205g from main and T-209c from `autopilot/T-208c`, and leaves T-209d to G14 unless `autopilot/T-207a` is there.
- **If the branch you need isn't there yet,** do your other tasks first, then look every 10 minutes for up to 3 hours. If that group has pushed nothing for 90 minutes, finish the missing task on its own branch, then yours.
- **Numbers:** use only your row's ranges, and check main, HELD.md and every autopilot branch before taking one.
- **Starts now:** G5, G6, G12, and G14's three small fixes (as run G14a, migrations 1130 to 1134, decisions D-1120 to D-1124, follow-ups S-1140 to S-1144). G7 Dec 25, 6:20 PM; G8 11:20 PM; G9 11:50 PM; G11 Dec 26, 12:20 AM; G10 4:20 AM; G13 Dec 26, 6:20 PM; G14 Dec 27, 12:20 AM. These replace the times in the table.
- **G14** finishes what is left of G5 to G12, builds S-1120 (pictures beside the parts of an arranged page; John, 2026-12-25 8:56 PM CT: "Add it to G14") on `autopilot/S-1120` from the branch that holds T-205e, f and g, with G14's numbers, and holds it like the rest; then joins every held branch of G5 to G12 and G14a in a local throwaway branch (never pushed), runs the full gate on it, fixes the branch at fault, and reports the batch ready. It merges nothing.
- **Merged on 2026-12-26 (John: "Begin merging what's ready"):** all of G5, G6 and G7, and T-205f, T-205g and S-1031. They are on main: merge main into your branch before your full gate. S-1010, S-1030 and S-1020 followed the same morning. The hold stays on everything else.
- **Merged on 2026-12-26 (John: "Merge everything safe to merge"):** T-207e to k, n, q and r, and T-209a to d (G8, G9, G11 and G12). They are on main: merge main into your branch before your full gate. The hold is back on everything else.
- **G10:** use migrations 1115 to 1119, not 1090 to 1099, since 1110 and 1111 are on main. Start from main, which has G8's work.
- **G15 (John, 2026-12-26 7:23 AM CT: "Schedule the 5 small"; offered as held until he says merge):** S-1061, S-1110, S-1150, S-1090 and S-1060, each on its own branch from main, starting Dec 26, 7:20 PM. G14 also joins G15's held branches in its full gate and its "ready to merge" report; if G15 is still working then, G14 leaves its unfinished tasks to it.
- **Merged on 2026-12-26 (John: "merge any branches not merged into main"):** G10's T-207l, m, o and p, and S-1004. They are on main: G10 marks nothing held, and any later fix of G10's goes on a branch of its own, held. G13 makes its second check of S-1004 from main, on `autopilot/S-1004-check`. The hold is back on everything else.
- **Merged on 2026-12-26 (John: "Go ahead and merge"):** C1 to C9's nine tasks, so C11 can start from main. The hold is back on everything else.
- **Still held:** S-1300, S-139 and S-140, and whatever C11 builds.
- **G4's T-204f, g and h (Home, one search, Settings) are merged** (John, 2026-12-25 5:34 PM CT: "Merge"). The hold stays on everything else. Merge main into your branch before your full gate: signing in now leads to Home (`/sites/:id/home`), Find a page is gone, and Settings is a list, not tabs.

**For the tasks in this table only, John had lifted the merge hold.** Each chat builds its group, then merges it to main when it has the merge turn. This replaces "HOLD THE MERGE", "one scheduled builder at a time" and the words BUILD LATER for these tasks. Everything else stays held (S-139 and S-140 above all). **Exception: G13 builds and holds; it is not merged** until John says so, because a mistake there could show a private page.

| Group | Theme | Tasks, in order | Starts from | Migrations | Decisions | Follow-ups | Starts (CT) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| G1 | Small fixes and quick speed gains | S-997, S-1003, S-973, S-953, S-1005, S-1006 | main | 1000 to 1009 | D-990 to D-999 | S-1010 to S-1019 | Dec 25, 6:55 AM |
| G2 | Record pages, staff and public | T-204d, T-204i, T-204j | main | 1010 to 1019 | D-1000 to D-1009 | S-1020 to S-1029 | Dec 25, 7:10 AM |
| G3 | Standard public pages and the main menu | T-205a, T-205b, T-205c, T-205d | main | 1020 to 1029 | D-1010 to D-1019 | S-1030 to S-1039 | Dec 25, 7:25 AM |
| G4 | Home, search and settings in the admin | T-204f, T-204g, T-204h | main | 1030 to 1039 | D-1020 to D-1029 | S-1040 to S-1049 | Dec 25, 11:50 AM |
| G5 | As many pages as wanted | T-208a, T-208b, T-208c, T-208d | G3 merged | 1040 to 1049 | D-1030 to D-1039 | S-1050 to S-1059 | Dec 25, 12:20 PM |
| G6 | Headers, extra menus, list pages rearranged | T-206a, T-206b, T-206c, T-205e | G5 merged | 1050 to 1059 | D-1040 to D-1049 | S-1060 to S-1069 | Dec 25, 5:20 PM |
| G7 | Exhibits: the core | T-207a, T-207b, T-207c, T-207d | G6 merged | 1060 to 1069 | D-1050 to D-1059 | S-1070 to S-1079 | Dec 25, 10:20 PM |
| G8 | Exhibits page, who may edit, past ones, own look | T-207e, T-207f, T-207g, T-207h | G7 merged | 1070 to 1079 | D-1060 to D-1069 | S-1080 to S-1089 | Dec 26, 3:20 AM |
| G9 | Items in exhibits, and copying | T-207i, T-207j, T-207k, T-207n | G7 merged | 1080 to 1089 | D-1070 to D-1079 | S-1090 to S-1099 | Dec 26, 3:50 AM |
| G10 | Previews, set dates, credits, starter layouts | T-207l, T-207m, T-207o, T-207p | G8 merged | 1115 to 1119 | D-1080 to D-1089 | S-1100 to S-1109 | Dec 26, 8:20 AM |
| G11 | Touch screens, QR codes, Home header, menu versions | T-207q, T-207r, T-209a, T-209b | G7 merged | 1100 to 1109 | D-1090 to D-1099 | S-1110 to S-1119 | Dec 26, 8:50 AM |
| G12 | Record and system pages rearranged, broken links, lessons | T-205f, T-205g, T-209c, T-209d | G2, G7 merged | 1110 to 1114 | D-1100 to D-1109 | S-1120 to S-1129 | Dec 26, 1:20 PM |
| G13 | Saved copies of public pages: the home page's pictures, and a second look at S-1004 | S-996, S-1004 | G1, G12 merged | 1120 to 1129 | D-1110 to D-1119 | S-1130 to S-1139 | Dec 26, 6:20 PM |
| G14 | Catch-up: whatever is unfinished or unmerged above, and three small fixes | S-1010, S-1030, S-1031 (done by G14a), S-1120 | main | 1130 to 1139 | D-1120 to D-1129 | S-1140 to S-1149 | Dec 27, 12:20 AM |
| G15 | Five small jobs (build and hold) | S-1061, S-1110, S-1150, S-1090, S-1060 | main | 1140 to 1144, only if one is needed | D-1130 to D-1134 | S-1155 to S-1159 | Dec 26, 7:20 PM |

**Building**

- **One branch per task,** `autopilot/<task>`, each from the group's previous task. Push at least hourly.
- **Look before each task:** fetch, then check main, HELD.md, the roadmap line and `autopilot/<task>`. Already merged: skip it. Its branch has a commit under 90 minutes old that isn't yours: another chat (John's own included) is on it, so do your other tasks first and come back. An older unfinished branch: carry on from it, don't start over.
- **"Starts from G<n> merged":** if that group isn't on main yet and its branches are still moving, wait, looking every 10 minutes for up to 3 hours. If they have had no commit for 90 minutes, finish and merge that group first, then your own.
- **John's own chats are building too** (seen 2026-12-25, 6:03 AM: T-204d, T-205a and S-1004). What they finish is yours to use: if a task of your group is built on its branch, by anyone, check it, don't rebuild it, and include it in your group's merge. If everything you have left waits on a branch that is still moving, wait as for a group.
- A task that fails twice: `[!]` with one sentence, and go on with those that don't depend on it.

**Merging: one chat at a time, whole group at once**

1. Merge main into the group's last branch and run the full gate there (lint a package at a time if memory runs out). Fix what fails. Do this before taking the turn.
2. Take the turn: pull main. If the last line of `docs/MERGE-LOCK.md` is `LOCKED` and under 3 hours old, wait and look again every 10 minutes; build something else meanwhile if you can. If it is `FREE` (or an older `LOCKED`), add the line `LOCKED: G<n> · autopilot/<branch> · <time> CT`, commit and push it to main. If the push is refused, pull and start this step again: another chat took the turn.
3. If code on main moved since your gate, merge it in, keep both sides, and run typecheck, lint, build, budgets and the tests for every file either side touched; run the full gate again if the two sides changed the same files or there is a migration on either.
4. A migration must sort above main's highest, or `migrate` refuses it: renumber yours if needed (never one already on main), then `npm run db:fingerprints`.
5. Push to main fast-forward only. Raise `gate-baseline.json`; never lower it. Mark each line `[x] <ID> MERGED, NOT REVIEWED (group G<n>, <date>): <under 30 words>`, add one short PROGRESS.md note, and add `FREE` to MERGE-LOCK.md, all in the same push where possible. **Always give the turn back,** also when the merge fails: then nothing goes to main, and the group's tasks get HELD.md lines instead.

**Notes**

- John's live site installs a merge by itself unless it has a database change, so main must never be broken, and a merge with a migration says so in the report.
- **G1:** S-973 is the "Advanced search" name. S-1003 only adds the code that asks for the scans again; run nothing on the live site. Leave `deploy/siteground/index.php` and `static-cache.ts` alone (S-1004 changes them). S-1005 must not run any import.
- **G2 and G4** split T-204: G2 stays in the record and public item screens, G4 in the frame, home, search and settings. Mockup: the project doc `oculus-admin-redesign.md`. G2 also makes subjects and places small tags, as the mockup shows. G4's search (T-204g) covers staff screens, items, people and boxes; public pages are in it too (John: yes, 2026-12-25), built on `autopilot/T-204g`.
- **G3:** `autopilot/T-205a` (f66ba3472, 5:36 AM) is John's front end pages chat's work: use it.
- **G3 and G5 to G12:** the project docs `oculus-permanent-pages.md` and `oculus-online-exhibits.md`, and the mockup linked there. Public output stays exactly as strict: anything unpublished, hidden or not public answers as page not found and is never named (menus, "Seen in", previews, sitemap, search, errors), with tests that try to leak it. Permission checks go in the service. Existing sites look the same until someone changes something.
- **G5:** T-208a's migration loses nothing, can be run again after stopping partway, and is tested with old block pages, page builder pages and an interrupted run.
- **G8 and G9, G10 and G11** run side by side: keep changes to shared files (`public-pages.ts`, `site-pages.ts`, the catalogs, the Design screens) small, and put new code in files of its own.
- **G13:** S-1004 is built by John's chat "Oculus system requirements prompt" on `autopilot/S-1004`. Don't rebuild it. If it isn't on main, merge main into it and test it against everything G1 to G12 added; build S-996 on top of it; hold both. If John has merged it, test it on main, and hold S-996 and any fix.
- **G14:** finish and merge what is left of G1 to G12, never G13; then build and merge its own S-1010, S-1030 and S-1031 (John, 2026-12-25 12:48 CT: yes to adding them); run the full gate on main; report.

**Merged on 2026-12-22 (John):** S-493b, S-489, S-475, S-616, T-116, T-171e, T-174 and T-172c are finished and on main. Treat them as held in both tables below, don't build or test them again, and build anything that says to use one of their branches from main instead. New work is still held.

# FIVE TASKS PER CHAT: the build-later and future list (John, 2026-12-22 17:45 CT: "Schedule them all to be worked on by chats that take 5 items until the list is equally divided by chats and they all hold merging")

The 65 tasks below are **build-now by John's request**, even though their roadmap lines say BUILD LATER or OPTIONAL and most are in `ROADMAP-LATER.md`. This overrides "never built by a run", "Skip BUILD LATER / OPTIONAL" and "one scheduled builder at a time" for these tasks only. DEFERRED and PAUSED tasks stay out, except the eight in L17 and L18, whose holds John lifted on 2026-12-23 00:36 CT ("schedule everything to build"). AFTER THE BUILD tasks stay out. Each chat starts once on December 23 (Central time). **The merge stays on hold.**

| Chat | Theme | Tasks, in order | Migrations | Decisions | Follow-ups | Starts |
| --- | --- | --- | --- | --- | --- | --- |
| L1 | Conditions, care and emergencies | S-555, S-632, S-627, S-628, S-624 | 0680 to 0689 | D-670 to D-679 | S-667 to S-676 | 12:20 AM |
| L2 | Reviews, printing and shared reports | S-633, S-557, T-176b2, T-176c, S-635 | 0690 to 0699 | D-680 to D-689 | S-677 to S-686 | 1:20 AM |
| L3 | Loans, deeds and team wizards | S-472, S-474, S-617, S-473, S-634 | 0700 to 0709 | D-690 to D-699 | S-687 to S-696 | 2:20 AM |
| L4 | Public item pages and statistics | S-625, S-618, S-440c, S-626, S-523 | 0710 to 0719 | D-700 to D-709 | S-697 to S-706 | 3:20 AM |
| L5 | Rights, copies and signatures | S-629, S-630, S-631, S-614, S-484 | 0720 to 0729 | D-710 to D-719 | S-707 to S-716 | 4:20 AM |
| L6 | Imports, page text and bags | S-554, S-619, S-602, S-539, S-501 | 0730 to 0739 | D-720 to D-729 | S-717 to S-726 | 5:20 AM |
| L7 | Profiles and packs (T-200 taken off, 2026-12-23 03:26 CT) | T-201, S-519, S-520, S-521 | 0740 to 0749 | D-730 to D-739 | S-727 to S-736 | 6:20 AM |
| L8 | Single sign-on and key changes | S-442, S-443, S-444, S-445, S-496 | 0750 to 0759 | D-740 to D-749 | S-737 to S-746 | 7:20 AM |
| L9 | Sync, warnings and Archivematica | S-495, S-497, T-127, S-599, S-540 | 0760 to 0769 | D-750 to D-759 | S-747 to S-756 | 8:20 AM |
| L10 | Speed | S-550, S-551, S-552, S-553, S-421b | 0770 to 0779 | D-760 to D-769 | S-757 to S-766 | 9:20 AM |
| L11 | Preservation: formats and bags | S-590, S-591, S-592, S-593, S-538 | 0780 to 0789 | D-770 to D-779 | S-767 to S-776 | 10:20 AM |
| L12 | Preservation: storage and alerts | S-537, S-594, S-595, S-596, S-597 | 0790 to 0799 | D-780 to D-789 | S-777 to S-786 | 11:20 AM |
| L13 | Languages | S-465, S-466, S-467, S-468, S-469 | 0800 to 0809 | D-790 to D-799 | S-787 to S-796 | 12:20 PM |
| L14 | Visitor sign-in (added 2026-12-23 00:14 CT; John: "Yes, tonight"; two tasks) | S-658, S-655 | 0810 to 0819 | D-800 to D-809 | S-797 to S-806 | 12:50 AM |
| L15 | Library of Congress style (added 2026-12-23 00:19 CT; John: "Schedule s-426"; one task) | S-426 | 0820 to 0829 | D-810 to D-819 | S-807 to S-816 | 3:50 AM |
| L16 | Notification bell (added 2026-12-23 00:37 CT; John: "add that to the build now"; one task in four parts) | T-202a, T-202b, T-202c, T-202d | 0830 to 0839 | D-820 to D-829 | S-817 to S-826 | 2:50 AM |
| L17 | Loans: the remaining screens (added 2026-12-23 00:39 CT) | T-076b4, T-076b2b, T-076b3, S-129 | 0840 to 0849 | D-830 to D-839 | S-827 to S-836 | 6:50 AM |
| L18 | Finding aids, Omeka file and printing (added 2026-12-23 00:39 CT) | S-127d, S-121, S-122, S-525 | 0850 to 0859 | D-840 to D-849 | S-837 to S-846 | 4:50 AM |
| L19 | Follow-ups: forms, sign-in secrets, reading room, notifications, printing (added 2026-12-23 13:18 CT; John: "Schedule these all to build by dividing them into chats. Remember to build and hold") | S-677, S-797, S-747, S-817, S-837 | 0860 to 0869 | D-850 to D-859 | S-847 to S-856 | 1:50 PM |
| L20 | Follow-ups: PDFs, deleted records, packs, the one-file server (added 2026-12-23 13:18 CT, as L19) | S-667, S-717, S-727, S-757 | 0870 to 0879 | D-860 to D-869 | S-857 to S-866 | 2:20 PM |
| L21 | Password hashing (added 2026-12-23 19:10 CT; John: "everything else that we have left needs to be scheduled to be built. But don't merge those things") | S-139, S-140 | 0890 to 0899 | D-870 to D-879 | S-867 to S-876 | Dec 23, 8:20 PM |
| L22 | Local Contexts Hub and the Omeka dry run (added as L21) | S-612, T-100 | 0900 to 0909 | D-880 to D-889 | S-877 to S-886 | Dec 23, 11:20 PM |
| L23 | Windows 11 check and server setup check (added as L21) | S-034f, S-176, T-051 | 0910 to 0919 | D-890 to D-899 | S-887 to S-896 | Dec 24, 2:20 AM |
| L24 | Live record changes, prepared for John's yes (added as L21) | S-192, S-437e, S-426 | none | none | S-897 to S-906 | Dec 24, 5:20 AM |
| L25 | Edit an item from its public page, and view it from the admin (added 2026-12-23; John, 19:13 CT) | S-907a, S-907b, S-907c | 0920 to 0929 | D-900 to D-909 | S-908 to S-917 | Dec 24, 8:20 AM |
| L26 | Storage alerts in the bell, and the SiteGround memory fix (added 2026-12-23; John, 20:29 CT: "Schedule them") | S-847 | 0930 to 0939 | D-910 to D-919 | S-918 to S-927 | Dec 24, 11:20 AM |
| L27 | Wizards on the screens for their own areas (added 2026-12-23; John, 22:32 CT: "Start building now") | S-931a, S-931d, S-931b, S-931c | 0940 to 0949 | D-920 to D-929 | S-932 to S-941 | Dec 23, 10:45 PM |
| L28 | Deleting an item asks about its files, and printing at the top of the record (added as L27) | S-930, S-929a, S-929b | 0950 to 0959 | D-930 to D-939 | S-942 to S-951 | Dec 23, 10:50 PM |
| L29 | Follow-ups: file order, newspaper import, deletion and the remembered site (added 2026-12-24 12:50 CT; John: "Schedule them") | S-878, S-879, S-942, S-932 | 0960 to 0969 | D-950 to D-959 | S-953 to S-962 | Dec 24, 1:20 PM |
| L30 | Follow-ups: Hub key, Node check on update, restore on a shared host (added as L29) | S-877, S-867, S-887 | 0970 to 0979 | D-960 to D-969 | S-963 to S-972 | Dec 24, 1:50 PM |

Notes for each chat:

- **L1:** S-624 here is "Inventory checks on a phone" in ROADMAP-LATER.md (the finished S-624 in ROADMAP-DONE.md is another task): branch `autopilot/S-624-phone`.
- **L2:** T-176c builds on T-176b2. Use your own migration numbers, not 0582.
- **L3:** S-634 last, on S-472 and S-474 where it touches loans. S-475 (wizard leftovers) is another chat's; build on `autopilot/S-475` if S-617 needs it.
- **L4:** S-440c: skip its check of the live sitemaps; that comes after a deploy.
- **L5:** S-614 builds on `autopilot/S-616` and S-630. S-484: keep the HTTPS-only rule; if there is no HTTPS address, mark it (needs John).
- **L6:** S-554 builds on `autopilot/T-116-rest`; made-up fixtures only, never real donor data. S-501 here is "Store the record's kind on `oai_datestamps`" (the finished S-501 is another task): branch `autopilot/S-501-kind`. John asked for it now, so its "only if needed" is met.
- **L7:** S-521: test keys only; the real signing key is John's. **T-200 and T-167c are not yours or the check run's:** John gave everything that needs the Blueprint repository to his Blueprint chat (2026-12-23 03:26 CT); branch `autopilot/T-200`. Skip both, whatever your own instructions list.
- **L8:** S-496 builds on S-445 (both change `reseal-secrets`).
- **L9:** S-540: build the transfer folder and resend warning; the check against a real Archivematica needs a test install, so leave that part (needs John).
- **L10:** S-553 builds on S-552. Never raise a budget. S-421b: measure on a local stand-in for the shared host and say so.
- **L11:** S-538: test with a stand-in for JHOVE if it can't be installed.
- **L12:** S-594: test against a local stand-in; no real storage account or keys. S-597 last, on the others it gathers.
- **L13:** S-467 builds on S-465 and S-466. S-469: proposals are exported as a file, not kept in the database.
- **L14:** S-655 reuses T-156's provider code; chat L8 changes that code later the same day, so keep shared changes small. Made-up provider and keys only.
- **L15:** two halves. Code: the "How to read our records" page as a default for every site, on `autopilot/S-426`, held. Records: read only, and write proposals for John to approve one collection at a time; no live record changes. S-426 stays `[~]` until he has approved them, so for the check run it counts as finished once the code half is held.
- **L16:** all four parts on one branch, `autopilot/T-202`, one held line per part. Build from main; other chats' held features (care schedules, storage alerts) join the registry after the merge: list them as one follow-up. Keep changes to `Frame.tsx` small.
- **L17:** T-076b4 may overlap `autopilot/S-632` (L1), and T-076b2b and T-076b3 may overlap `autopilot/S-472` and `autopilot/S-474` (L3): look there first, and build on them where they share code. S-129 last, over all the loan screens.
- **L18:** S-127d was built once (commit 2251ef3a) and then reverted on main: bring it back from that commit, fit it to today's main and test it. Fonts stay an optional download, never in the repository. S-122: all or nothing stays; measure before raising the cap. S-525: made-up snapshots only.
- **L19:** S-797 builds on S-655 and S-445 (both on main). S-747: fix the lock so the plain writer role can forget old names; prove it with the writer role in the test, not the owner. S-837: fonts stay an optional download, never in the repo.
- **L20:** S-727 builds on `autopilot/T-200` (T-200e is held there) and S-520. S-757: measure on a local stand-in for the shared host and say so; never raise a budget. S-717 and S-757 are marked BUILD LATER / OPTIONAL on their lines; John asked for them now.
- **L21 to L24 (John, 2026-12-23 19:10 CT): "Regardless of where they are, if they are on the to-do list, they need to be scheduled and they need to be built."** This lifts "AFTER THE BUILD", "OPTIONAL" and "Also never T-051, S-034f, S-176, S-139 or S-140" for these tasks, for building only. It lifts none of the rules under Never: no live server or live site is changed, and nothing is merged.
- **L21:** S-139: build the end of scrypt hashes (migration, forced reset for people who still have one, an email to them first), held until John's date, six months after the Omeka cutover. S-140: `crypto.argon2` in place of argon2-pool.ts, tested under Node 24.7 or newer, held until SiteGround offers it. Each says on its HELD.md line what it must wait for: **neither goes into a "merge what you can".**
- **L22:** S-612: build from the Hub's published guide against a stand-in, with one command John can run with his own key; the check with a real sandbox account stays (needs John). T-100: rehearse the dry run on made-up data on a throwaway install, fix what fails, and write the report it will make; the Society's real data and key stay (needs John).
- **L23:** S-034f: an automated check of the Edge app window on GitHub's Windows machine, if the branch may add a workflow; the check on a real PC stays (needs John). S-176 and T-051: one read-only command that checks the server's remaining setup (PostgreSQL version, `pg_dump` in cron, the OAI-PMH line, the always-running app) and prints no secrets; running it stays (needs John).
- **L24:** no code. Read the live records and files only, and write the exact changes for John to approve. It changes no live record.
- **L25:** all three parts on one branch, `autopilot/S-907`, one held line per part. Extend the edit bar (editor-bar.ts, OpenSite.tsx, ViewPublicSite.tsx); don't make a second bar. Keep changes to `Frame.tsx` small.
- **L26:** nothing left to build: S-847 and the memory fix are both on main (John, 2026-12-23). Stop and say so.
- **L27:** all four parts on one branch, `autopilot/S-931`, one held line per part. L28 and L25 also change the record screen (`RecordEditor.tsx`), and S-928 (held) changes `Frame.tsx`: keep changes to both small.
- **L28:** S-930 on `autopilot/S-930`; S-929a and S-929b on `autopilot/S-929`, from main. S-929b must not let the clean-up of removed files take a file that a restore could still need. L25 also adds a button at the top of the record screen: leave room for it.
- **L29 and L30 (John, 2026-12-24 12:50 CT: "Schedule them"):** build all seven now, even where a line says BUILD LATER or OPTIONAL.
- **L29:** S-878 and S-879 build on T-100 (on main). S-932 builds on S-928 and S-931 (both on main): keep S-928's `frame/workingSite.ts`, remove `frame/lastSite.ts`. S-907 (held) also changes `Frame.tsx` and `RecordEditor.tsx`: keep changes there small. S-942: a restore brings back the NAGPRA mark, with a test that fails without the fix.
- **L30:** S-877 builds on S-612 (on main); never put a real key in the repo. S-867 builds from main, not from S-140 (held); write it so S-140 can keep both sides. S-887: test on a local stand-in for SiteGround's database rights; never touch the live server.

Rules for these chats, with "ONE CHAT PER TASK" and "HOLD THE MERGE" below:

- **One task at a time, each on its own branch** `autopilot/<task>` from main, or from the branch it builds on (said in HELD.md). Finish and record one before starting the next. If the branch already has work, continue from it.
- **If a branch you build on isn't there or isn't held yet,** do your other tasks first; if it still isn't, mark the line "waiting for <task>" and leave it to the check run.
- **Recording:** one HELD.md line per task, and `BUILT, NOT MERGED (held; chat L<n>, <date>)` at the start of its roadmap line, in whichever roadmap file it is in.
- **Can't be built** (needs a decision, an account or a server): build the part that can be, mark the rest `(needs John)` with one plain question, and go on.
- **The check run covers this table too.** Wherever its instructions say "the table" or "every task in the table", that means both tables, so it doesn't turn itself off until these are all held, `[!]` or `(needs John)`. A chat here is stopped only when its start time is over 3 hours ago and **none** of its five branches has a commit in the last 3 hours; then its unfinished tasks may be taken over. A task whose chat is still on an earlier one is waiting, not stopped.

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

1. Branch `autopilot/<task>` from main. Write the code and its tests (a bug fix gets a test that fails without the fix). A new admin screen goes in with `lazyScreen()`, never an ordinary import in `App.tsx` (S-552; `routes.test.ts` checks).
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
