# Placeholder fixes: items to come back to when T-132 is built

**Done, 2026-12-25 (S-192):** every item listed here is handled on the live site, and nothing is left to copy. The details are in the project doc claude/oculus-live-changes-ready.md. What follows is the old list.

T-132 (hidden images with a placeholder) is not built yet. Until it is, an item whose image must not be public is copied like this:

- a **stand-in placeholder asset**, published: `available-in-person.png` (design A, still) from [design/placeholders/](design/placeholders/), with "STAND-IN PLACEHOLDER" in its staff notes;
- the **hidden images**, left unpublished (staff-only), with "HIDDEN: do not publish" in their staff notes.

When T-132 is built, S-192 works through this list: mark each hidden image hidden, publish it, delete the stand-in asset, check the public page and tick the line. Every item copied with a stand-in **must be added here** when it is copied.

Site: DHS Archives (`5d0676cf-32bf-4b5c-afa4-7b9da0da7794`).

## Copied with a stand-in (fix these)

- [ ] **Assorted Tour of Homes Images- 1966, 1970, 1971, 1972, 1975** (Omeka #979). Record `ca12f4c8-20e9-4e68-8312-b0cfe0d38e55`, published 2026-12-04.
  - Stand-in: `49a46b62-8fb1-4ce6-a88c-cdd3eb37129b`. Its file is the first, retired design (placeholder-in-person.png at c448290); replaced 2026-12-04 with available-in-person.png (design A).
  - Hidden: `7ced7798-996f-4023-b24b-8dcbcd380184`, Omeka media #1541, which is Omeka's own "Available in Person.png" graphic, not a scan. The color transparencies are not digitized; when they are scanned, add the scans as hidden images and delete #1541's copy.
- [ ] **November Meeting 1973 Weed 'N Wish Garden Club** (Omeka #1392). Record `8b71d970-12d0-459d-a7f4-6626a4e06b5f`, published 2026-12-04 with its two public slides.
  - Stand-in: `1cf3340b-aedd-455f-b9f0-84d658e03bc5`, retitled "Available to view in person" (only wording now, John 2026-12-04 02:39 CT). Its file is the retired copyright design (placeholder-copyright.png at c448290); replaced 2026-12-04 with available-in-person.png (design A). Omeka's note: kept on file due to copyright.
  - Hidden: `867e1c84-4a92-4cf7-a551-f84153fc66e9`, Omeka media #2119 ("restricted to in person.jpg"), Omeka's placeholder graphic, not a scan. The third image itself is not online; when it is scanned, add it hidden and delete #2119's copy.

## In Omeka with a placeholder, not copied yet

Found 2026-12-04 by scanning every Omeka media for "in person", "restricted" or "available" in its title or file name (full data: `placeholder-items.json` in John's `omeka-api/export` folder). Copy these with hidden images once T-132 is built, or with stand-ins (and add them above) if they are needed sooner. The 340 Dickinson Public Library items with an `available-in-person.jpg` belong to the library's site and are left for its own import.

| Omeka # | Title | Media (placeholders) | Omeka rights |
|---|---|---|---|
| 252 | Galveston Daily News June 18, 1972 "Capola Crowns Station" | 1 (1) | Restricted, not available online |
| 255 | Galveston County Times Weiner's Ad August 19, 1971 | 1 (1) | Restricted, view in person |
| 256 | Galveston County Times "Dickinson School Board Approves 1971-1972 Budget" | 1 (1) | Restricted, view in person |
| 1489 | News-Sun TODAY March 14, 1967 "Local News- Jacked Up and Ready to Go" | 2 (1) | Restricted use |
| 1539 | Manuscript of "Dickinson: Taller than the Pines" | 2 (1) | Restricted use |
| 1573 | News-Sun TODAY March 19, 1967 "A Special Event" | 2 (1) | Restricted use |
| 1578 | The Houston Post November 21, 1968 "The Signs Tell the Story" | 2 (1) | Restricted use |
| 1580 | "Old Railroad Station to be Restored" Newspaper Clipping | 3 (2) | Restricted use |
| 1587 | Houston Chronicle October 23, 1968 "Dickinson's Railroad Station Museum" | 3 (2) | Restricted use |
| 1596 | Galveston Daily News December 5, 1969 "Mrs. J.B. McDonald and Mrs. Jack Owens Prepare Railroad Museum for Tour Patrons" | 3 (1) | Restricted use |
| 1599 | "The Prettiest Spot in Texas" Nicholstone Article | 3 (1) | Restricted use |
| 1621 | Galveston County Times November 20, 1969 "Caboose #1237" | 3 (1) | Restricted, free to view in person |
| 1624 | East and West Railroad Image File | 10 (1) | Restricted use |
| 1833 | Introduction- Six Pioneer Families of Texas City | 6 (1) | Restricted use |
| 1872 | Dickinson Re-Dedicates Gazebo | 2 (1) | Restricted use |
| 1877 | The Daily News April 20, 1996 "Special Report: Gripped by Fear" | 2 (1) | Restricted use |
| 1921 | Gazebo Going Up Newspaper Clipping | 2 (1) | Restricted use |
| 1931 | Dickinson: The Halfway Point Between Houston, isle | 2 (1) | Restricted, view in person only |
| 1935 | Image of Couple by Ford Realty "For Sale" Sign | 3 (1) | Free Use |
| 2127 | NAPKO Paints Building | 3 (1) | Restricted use |
| 2144 | Image of Schelling Chevrolet | 3 (1) | Restricted use |
| 2282 | Bob Browning Scenic Photography File | 12 (1) | Restricted use |
| 2634 | Dickinson Historical Society Depot Restoration Images | 2 (1) | Dickinson Historical Society |

An Omeka media that is a placeholder graphic is never copied as a public image: it is copied hidden, or left out.
