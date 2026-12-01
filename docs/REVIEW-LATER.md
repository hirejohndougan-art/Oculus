# Review later (Stage 3)

Merged by the merge trains without a per-task review (John, 2026-11-30 17:16 CT; see "Stage 2b" in [SPRINT.md](SPRINT.md)). The later review works through this list, risky and security-sensitive items first. Tick each line (`- [x]`) with the date and what the review found.

Format: `- [ ] <id> · <title> · branch · risky or not · merged by, batch · unfixed findings, if any`

## Waiting for review
- [ ] S-063 · Cleanup and alert notices on the desktop; time limits for staff work · integrate-S-063 · risky · MT1, train-MT1-1 · none noted (its own review was finished)
- [ ] S-066 · Indexes for the audit trail's newer kinds · integrate-S-066 · not risky · MT1, train-MT1-1 · share steps and site-scoped or actor-filtered readers of the audit trail still read past other rows (no follow-up number taken)
- [ ] T-066c · Deed signed: date and who in the change log · integrate-T-066c · risky · MT1, train-MT1-1 · none; low items left for S-095 (a deed status set to none by direct SQL isn't logged; no unique key on (accession, version) in the log)
- [ ] T-073a · Accessions and donors: staff API routes · integrate-T-073a · risky · MT1, train-MT1-1 · GET /api/accessions hands back another site's accession ID as `next`, and `?before=` tells a real out-of-sight ID from a missing one (S-083); reading saved details of an out-of-sight agent takes longer than the 404 for none saved (timing only)
- [ ] T-041a · Custom roles · integrate-T-041a · risky · MT1, train-MT1-1 · none; smaller notes are on T-041g's line
- [ ] S-103a · Template editor: the form stays as sent and focus follows each question; a public ID number type's rename asks nothing · integrate-S-103a · risky · MT1, train-MT1-1 · none; the rest is noted for S-103b (field cards not shown as locked during a save)
- [ ] T-071 · Public sites on the desktop version (John, 2026-11-25) · integrate-T-071 · risky · MT1, train-MT1-1 · none; six smaller notes filed as S-116; its own full gate had not run before this batch's
- [ ] T-073b · Accessions and donors: the screens · autopilot/T-073b · risky · MT1, train-MT1-1 · never reviewed; deed file upload has no test; merged as its own change only (see PROGRESS)
- [ ] T-073c1 · Accessions and donors: a donor list route, a donor/agent search and a record picker · autopilot/T-073c1 · risky · MT1, train-MT1-1 · never reviewed; `listDonors` reads up to 20,000 accessions and may be slow for a site-limited person; merged as its own change only
- [ ] T-073c2 · Accessions and donors: a leave-without-saving guard and list filters · autopilot/T-073c2 · risky · MT1, train-MT1-1 · never reviewed; list filters work only on the accessions loaded so far; merged as its own change only
- [ ] S-104 · A long JS step in one public read must not end other reads' connections · integrate-S-104 · risky · MT1, train-MT1-2 · none; the limits accepted are in D-100's amendment
- [ ] S-105 · OAI-PMH: don't drop records from a harvest when the whole database is slow · integrate-S-104 · risky · MT1, train-MT1-2 · none; the limits accepted are in D-100's amendment
- [ ] S-094a · Restore: no window with the backup's sign-ins · integrate-S-094a · risky · MT1, train-MT1-2 · recorded in D-183: the server checks for the mark at start only
- [ ] S-086a · Pending changes: the proposer's rights checked again at approval · integrate-S-094a · risky · MT1, train-MT1-2 · recorded under D-140: the proposer's user row is held for the approval's transaction, and a scoped proposer makes the approval take the arrangement lock; its own full gate had not run
- [ ] S-082 · Files added to a published asset: hold them with D-140's approval step · integrate-S-082 · risky · MT1, train-MT1-2 · none
- [ ] S-083 · Donor register by site: the list's paging and cost, and numbers across sites · integrate-P2b · not risky · MT1, train-MT1-2 · none noted
- [ ] S-094b · S-060's smaller notes: stalled uploads and cut downloads when a session ends, switching organization, the rate limiter's timing test, recovery codes after a restore · integrate-P2b · risky · MT1, train-MT1-2 · the accession deed upload has no session watch at all (as on main)
- [ ] S-109 · Access-holds pass: what it still can't see · autopilot/S-109 · risky · MT1, train-MT1-2 · its rewrite after the first independent review has had no second review
- [ ] S-092 · The database refuses an identifier change without a version · autopilot/S-092 · risky · MT1, train-MT1-2 · never reviewed (a deferred constraint trigger, migration 0141)
- [ ] S-079a · Thumbnails: none left behind by one finished after its copy was trashed · integrate-S-079a · risky · MT1, train-MT1-2 · none; F1's one gate run on it failed at a desktop-database test that passed in this batch's gate
- [ ] T-080a · Public pages: the decision, the page reply, the site's look and the 404 page · integrate-T-080a · risky · MT2, train-MT2-1 · review was finished on the branch (W23). Train: main had gained 0142's released mark after the branch's last merge of main, so public_site_look now returns it (migration moved 0140 to 0150), the reader fails closed and a test covers a released logo; check that fix. S-113 filed by the review is still open
- [ ] T-080b · Public pages: the item page · autopilot/T-080b · risky · MT2, train-MT2-1 · never reviewed. Train merged it over the reviewed T-058e/T-058f code (the branch held older copies): check pageOr404 around the reviewed download route in public-api.ts
- [ ] T-080c · Public pages: collection and finding aid · autopilot/T-080c · risky · MT2, train-MT2-1 · never reviewed; migration 0091 is now 0151
- [ ] T-080d1 · Public pages: browse · autopilot/T-080d · not risky · MT2, train-MT2-1 · never reviewed
- [ ] T-080d2 · Public pages: search · autopilot/T-080d2 · not risky · MT2, train-MT2-1 · never reviewed; migration 0094 is now 0154
- [ ] T-080d3 · Public pages: search facets · autopilot/T-080d3 · not risky · MT2, train-MT2-1 · never reviewed; migration 0096 is now 0155; train added the upgrade test for its new columns
- [ ] T-080e · Public pages: person, group and place · autopilot/T-080e · risky · MT2, train-MT2-1 · never reviewed; migration 0093 is now 0153
- [ ] T-080f1 · Locked and restricted sites: the decision and the two pages · autopilot/T-080f1 · risky · MT2, train-MT2-1 · never reviewed; D-152's model is John's to check (visitors share the staff site password)
- [ ] T-080f2 · Locked and restricted sites: the public access setting and visitor unlocks, stored through the service · autopilot/T-080f2 · risky · MT2, train-MT2-1 · never reviewed; migration 0092 is now 0152. Train fixed a real fault its gate found: the visitor unlock read the clock twice and now and then failed the table's seven-day check (test added)
- [ ] T-080f3 · Locked and restricted sites: the gate on every public-host request, and the unlock form · autopilot/T-080f3 · risky · MT2, train-MT2-1 · never reviewed; the gate on every public path. Train folded its host check together with the review's (a Host with a path is no site's)
- [ ] T-080f4 · Locked and restricted sites: the setting in the admin · autopilot/T-080f4 · risky · MT2, train-MT2-2 · never reviewed; the public access setting in the admin and its audit lines. Train fitted its audit lines into main's paged audit query (people.ts, after S-072): check the paging and the whole-organization-only rule
- [ ] T-084a · Site Design: the screen, and its Themes and Theme settings tabs · integrate-T-084a · risky · MT2, train-MT2-2 · W19's review was finished on the branch (its claim note); its follow-ups T-084a2a and T-084a2b1 are built separately
- [ ] T-084b · Site Design: drafts and publishing · autopilot/T-084b · risky · MT2, train-MT2-2 · never reviewed; drafts and publishing; migration 0087 is now 0156. Train combined it by hand with the reviewed Design screen (SiteDesign.tsx): saves go to the draft, a refused save reloads the draft too, and T-084a's conflict test now uses the draft route; check that screen's save, reload and saved-note paths
- [ ] T-084e · Site Design: Page templates · autopilot/T-084e · not risky · MT2, train-MT2-2 · never reviewed; page layouts. Train kept the review's save path and added the layouts to it
- [ ] T-084c · Site Design: Menus · autopilot/T-084c · risky · MT2, train-MT2-2 · never reviewed; menus; migration 0098 is now 0157
- [ ] T-084d1 · Site pages: the page document, its first blocks, storage and the service · autopilot/T-084d1 · risky · MT2, train-MT2-2 · never reviewed; migration 0100 is now 0158
- [ ] T-084d2 · Site pages: the routes and the admin's Pages tab · autopilot/T-084d2 · risky · MT2, train-MT2-2 · never reviewed
- [ ] T-084d3 · Site pages: drawn on the public host at their address · autopilot/T-084d3 · risky · MT2, train-MT2-2 · never reviewed; migration 0101 is now 0159 and redefines public_site_look: the train kept 0142's released mark in it. Its note asks that the locked-site gate covers the site's own pages: a test for that comes with train-MT2-6
- [ ] T-084d4 · Site pages: image blocks on the public host · autopilot/T-084d4 · risky · MT2, train-MT2-2 · never reviewed; /site/images, covered by the same gate test in train-MT2-6
- [ ] T-081a · Starter themes: the five as theme data in core · autopilot/T-081a · not risky · MT2, train-MT2-2 · never reviewed; theme data only
