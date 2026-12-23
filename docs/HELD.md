# Built and held, not merged (John, 2026-12-21 15:58 CT: "hold the merge and report when they are done in batches of 10")

One line per task, in the order built. See BUILD-LEAN.md.

## Held tasks (counted in batches of 10)

- S-555 · recurring care schedules · autopilot/S-555 · 136d39fa5 · built on main 30aba3e1b (migration 0680, D-670) · tests passed 639
- S-632 · condition checks with schedules and requirements (holds T-076b4, the record page's condition checks and fit-to-move answer) · autopilot/S-632 · 0baa3fe9c · built on autopilot/S-555 (migration 0681, D-671) · tests passed 585
- S-627 · emergency planning for collections · autopilot/S-627 · 1fd87874c · built on autopilot/S-632 (migration 0682, D-672) · tests passed 577
- S-658 · signed-in group members see community records under their own protocol · autopilot/S-658 · 368fcdc1f · built on main 4afe1dadf (migration 0810, D-800) · tests passed 343
- S-628 · damage and loss incidents · autopilot/S-628 · 92b4bf837 · built on autopilot/S-627 (migration 0683, D-673) · tests passed 595
- S-624 · inventory checks on a phone · autopilot/S-624-phone · f668dab17 · built on main a72fefda8 (no decision or migration) · tests passed 79
- S-655 · visitors can also sign in with a Google or Microsoft account · autopilot/S-655 · b332c60a5 · built on main 4afe1dadf (migration 0811, D-801; with S-658, run npm run db:fingerprints after merging) · tests passed 501
- S-633 · documentation plans, collections reviews and audits · autopilot/S-633 · bff0cc45a · built on main 59ff20d08 (migration 0690, D-680) · tests passed 254
- S-557 · records printed as sheets, catalogue cards or a summary list · autopilot/S-557 · 896dd7727 · built on main 112e77c89 (no migration or decision) · tests passed 340
- S-472 · lend an item, the rest: agreement, sending out, reminders, return · autopilot/S-472 · 1323c60f4 · built on main ddafca188 (migration 0700, D-690) · tests passed 519
- S-474 · borrow an item, the rest: arrival with intake, lender's numbers, values and policy, return · autopilot/S-474 · 8f1dd1fd0 · built on autopilot/S-472 (no migration, D-691) · tests passed 298
- S-617 · deed wizard leftovers: links tied to their accession, when opened, list changed in the wizard · autopilot/S-617 · 3771c83fe · built on main b032d1cc6 (migration 0701, D-692) · tests passed 266
- T-176b2 · links that show one report outside Oculus · autopilot/T-176b2 · b1fe9b1aa · built on main ac9be8a04 (migration 0691, D-681) · tests passed 774
- S-473 · add a team member: the role goes with the invitation · autopilot/S-473 · 3fa34b845 · built on main 3fdcd128f (migration 0702, D-693) · tests passed 335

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
