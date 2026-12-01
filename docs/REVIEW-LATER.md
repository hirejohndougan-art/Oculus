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
