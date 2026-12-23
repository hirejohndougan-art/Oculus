# Built and held, not merged (John, 2026-12-21 15:58 CT: "hold the merge and report when they are done in batches of 10")

One line per task, in the order built. See BUILD-LEAN.md.

## Held tasks (counted in batches of 10)

- S-658 · signed-in group members see community records under their own protocol · autopilot/S-658 · 368fcdc1f · built on main 4afe1dadf (migration 0810, D-800) · tests passed 343
- S-655 · visitors can also sign in with a Google or Microsoft account · autopilot/S-655 · b332c60a5 · built on main 4afe1dadf (migration 0811, D-801; with S-658, run npm run db:fingerprints after merging) · tests passed 501
- S-633 · documentation plans, collections reviews and audits · autopilot/S-633 · bff0cc45a · built on main 59ff20d08 (migration 0690, D-680) · tests passed 254
- S-557 · records printed as sheets, catalogue cards or a summary list · autopilot/S-557 · 896dd7727 · built on main 112e77c89 (no migration or decision) · tests passed 340
- S-472 · lend an item, the rest: agreement, sending out, reminders, return · autopilot/S-472 · 9ade02bd7 · built on main ddafca188 (migration 0700, D-690) · tests passed 519
- S-474 · borrow an item, the rest: arrival with intake, lender's numbers, values and policy, return · autopilot/S-474 · e380e793d · built on autopilot/S-472 (no migration, D-691) · tests passed 298
- S-617 · deed wizard leftovers: links tied to their accession, when opened, list changed in the wizard · autopilot/S-617 · 3771c83fe · built on main b032d1cc6 (migration 0701, D-692) · tests passed 266
- T-176b2 · links that show one report outside Oculus · autopilot/T-176b2 · b1fe9b1aa · built on main ac9be8a04 (migration 0691, D-681) · tests passed 774
- S-473 · add a team member: the role goes with the invitation · autopilot/S-473 · 3fa34b845 · built on main 3fdcd128f (migration 0702, D-693) · tests passed 335
- S-625 · item page in five tabs, APA and MLA citations, larger picture overlay · autopilot/S-625 · b1911ec1b · built on main 3fdcd128f (no migration or decision) · tests passed 739
- T-167c · an "Oculus Collection" widget in Blueprint: search, newest records, one collection or one item · **in the Blueprint repository**, branch feature/oculus-collection-widget · 5cadc76 · built on Blueprint main 221cc3e, so it isn't part of an Oculus batch test (no migration or decision) · tests passed 974, Blueprint's own; needs its review before the merge
- T-200a · Blueprint's widgets, group 1: icon, icon box, image box, blockquote, testimonial, team member, process steps, price list · autopilot/T-200 · 8252b8fec · built on main b81abd797 (no migration or decision) · tests passed 5006
- T-200b1 · Blueprint's widgets, group 2: dual heading, rating, social icons, price table, call to action, hover card · autopilot/T-200 · 8252b8fec · built on T-200a, the same branch (no migration or decision) · tests passed 5020
- T-200b2 · Blueprint's widgets, group 3: review box, comparison table, how-to, copyright line, image swap · autopilot/T-200 · 8252b8fec · built on T-200b1, the same branch (no migration or decision) · tests passed 5032
- T-200c1 · Blueprint's widgets, group 4, with no script: accordion, toggle, alert, progress bar, progress ring, counter, stats grid · autopilot/T-200 · 8252b8fec · built on T-200b2, the same branch (no migration or decision) · tests passed 5049
- S-618 · words found on every picture of an item, not only its first files · autopilot/S-618 · e4f6efb29 · built on main 76c562a1b (migration 0710; run npm run db:fingerprints after merging) · tests passed 198
- T-176c · a conservator's reply to a shared report · autopilot/T-176c · 7a1b4984a · built on autopilot/T-176b2 (migration 0692, D-682) · tests passed 478
- S-440c · sitemap past 50,000 addresses as an index of parts · autopilot/S-440c · e3b946c74 · built on main 9af6b0114 (no migration, D-700) · tests passed 197
- S-626 · home page, browse and the site's own pages in the usage statistics · autopilot/S-626 · 76aead707 · built on main e154a7195 (migration 0711; run npm run db:fingerprints after merging) · tests passed 294
- S-635 · functions in EAC-CPF files · autopilot/S-635 · 0abd15b2d · built on main bb6f5dc30 (migration 0693, D-683) · tests passed 306
- S-634 · the smaller Spectrum gaps · autopilot/S-634 · af4cbfac4 · built on autopilot/S-474 (migration 0703, D-694) · tests passed 6508
- S-629 · rights records: rights others hold, permissions received, licenses granted, searches for a holder, reminders before one ends · autopilot/S-629 · b4ca8c6e1 · built on main a81214cce (migration 0720, D-710) · tests passed 900

**A merged task counts as held for any chat waiting for it.** These have a line here for that reason only, and aren't counted in a batch:

- T-116 (the rest) · autopilot/T-116-rest · finished and merged to main on 2026-12-22, so T-186 can build now, from main
- T-172c · autopilot/T-172c · finished and merged to main on 2026-12-22, so T-172e can build now, from main

## Merged

- 2026-12-21 (John: "merge those 3"): S-636, S-611, S-610, gated together on main.
- 2026-12-22 (John: "merge what is done"): T-175b, S-268 part b, T-171c2, gated together on main.
- 2026-12-22 (John: "Merge"): T-166, rebased on main and fast-forwarded; its code is the same tree gated on main with T-175b, S-268 and T-171c2; baseline 11,782 to 11,791.
- 2026-12-22 (John: "go ahead and merge"): S-476, T-171d1, T-116's .xlsx and same-file guard parts (up to f1e9e590c), gated together on main. Build T-116's other parts from main.
- 2026-12-22 (John: "When you finish, merge everything"): T-199a to T-199h, the page builder (Phase 9), rebased on main and gated together there; baseline 11,816 to 11,932.
- 2026-12-22 (John: "Merge"): T-171d2, S-493 part a, T-116's term, place and record-link columns, gated together on main; baseline 11,932 to 11,952. Build the rest from main.
- 2026-12-22 (John: "merge"): S-493b parts 1 and 3, S-494, gated together on main.
- 2026-12-22 (John: "look at all the chats for what is complete and merge them in order"): S-493b part 2, S-489, S-475, S-616, the rest of T-116, T-171e, T-174, T-172c, gated together on main; baseline 11,977 to 12,164. Their branches are ancestors of main, so work built on them needs only main merged in.
- 2026-12-23 (John: "If anything is waiting to merge, do so now"): T-172e, T-186, gated together on main; baseline 12,164 to 12,195. T-186's browser test got its own file names in the merge.
- 2026-12-23 (John: "Begin merge"): S-555, S-632 (with T-076b4), S-627, S-628, S-624 (inventory checks on a phone), chat L1's five, gated together on main; baseline 12,195 to 12,289.
