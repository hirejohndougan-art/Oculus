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
