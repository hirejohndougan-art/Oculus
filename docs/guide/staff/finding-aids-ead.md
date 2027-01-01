# Finding aids: importing and exporting EAD

<!-- Written 2026-12-01 (U-011c) from main. On main: the EAD import screen (T-059c1 to c4), the virus scan of the kept original (S-074, S-075), the staff-only mark and its confirmation (S-096a, S-096b) and the EAD export (T-059b). NOT on main when this was written: the staff-only mark in item lists (S-096b2), big imports as a background job (S-097b), removing a kept original (S-097c) and the agency and country codes TARO asks for (S-071). Update when they merge. -->

A **finding aid** describes an archival collection: its fonds, series, files and items. Many archives keep theirs as **EAD** files, a standard format. Oculus can read an EAD file into archival units, and write a unit and everything below it back out as EAD.

## Importing a finding aid

You need the right to create archival units on the site. **Add**, at the top of the page, then offers **Import a finding aid**.

1. Choose **Import a finding aid**, then **Choose an EAD file**. It takes `.xml` files in EAD 2002 or EAD3 (EAD 1.0 is read as 2002, with a warning), up to **50 MB** and **5,000 units**. For a bigger collection, split the file, for example one file per series.
2. Choose the **Template for the units** (required). Every unit follows it. Values it has no field for go to the unit's notes or are listed in the report.
3. Optionally choose an **Identifier type** for the file's unit IDs (for example a legacy code type). Otherwise they aren't imported and new records still get your own numbers.
4. Optionally check **Fill missing required text and dates** with "Not given in the imported finding aid." (dates become the unknown year XXXX).
5. Press **Check the file**. This **saves nothing**. A large file can take a minute.
6. Read the report: how many units of which level, and the sections described below.
7. Press **Import N units as drafts**. You get "Imported N units as drafts." with a link, **Open the top unit**.

### What the report tells you

- **Units missing required values.** These block the import. Fill required text and dates, or choose a template that doesn't require them.
- **Levels changed.** Oculus orders levels fonds, series, collection, file, item, so some units are raised or lowered to fit. The top unit becomes a fonds.
- **Names in the file.** Names are only listed. No person or organization records are made.
- **Warnings**, and **Not imported from the file** (everything is kept in the original file, see below).
- A blue note when the file marks units **staff-only**.

### What an import does

- Every unit is made as a **draft**. Nothing is published, and **existing records are never overwritten**. Importing is all or nothing: one refusal undoes everything. Each unit's history says "EAD import".
- Importing the same file again makes a second copy of every unit. Oculus warns you and asks you to check **Import it again as a new copy**.
- **There is no undo button.** The units are ordinary drafts: edit or delete them one by one. Check with whoever looks after your install before you plan to remove a big import.
- The original file is kept with the import, staff only, and virus-scanned first. You can't download or remove it from the admin yet.

### Units the file marks staff-only

A note or unit marked internal in the file puts its notes into a **staff-only** field (or leaves them out, and says so, if the template has none). **But its title, dates, names, identifiers and links go into ordinary fields that the public site shows once the unit is published.** So read each such unit before publishing it. On its edit screen you'll see: "The finding aid this unit was imported from marked it staff-only…". When you publish it, Oculus asks "Publish a unit that was marked staff-only?" and you answer **I have read it. Publish**. Your name goes in the record's history. A unit below an unconfirmed staff-only unit can't be published until that one has been.

### If it is refused

| Message | What to do |
|---|---|
| "The file is too large to import (at most 50 MB)." | Split it. |
| "This file describes N units; one import can make at most 5,000…" | Split it, for example one file per series. |
| "This file was imported before…" | Check "Import it again as a new copy" only if you want a second copy. |
| "The virus scanner found a virus in this file, so nothing was imported…" | Don't use the file. |
| "The file couldn't be scanned for viruses just now…" | Try again in a minute. |
| "Too many files checked in the last minute…" | Wait a minute. |
| "Another finding aid is still being checked or imported…" | Wait for it to finish. |
| "You can't add archival units on this site." | Ask for the right, or ask someone who has it. |

## Exporting a finding aid

Open an **archival unit** and choose its **Finding aid** tab. Two links: **Download EAD 2002 (for TARO)** and **Download EAD3**. You get an XML file of that unit and every unit below it on the same site that you may see (a unit you can't see is left out together with everything below it). Drafts are included.

**This is the staff copy.** It contains staff-only values, each marked internal, and drafts, and its header says so. **Don't publish it as it is.** The files are also **not yet ready to submit to TARO**: the agency and country codes it asks for aren't filled in. A public export for visitors exists on the server but nothing links to it yet.

A very large export may be refused (at most 2,000 units), and you can download six a minute.

## People and organizations as EAC-CPF, with what they did

A person's, family's or organization's record downloads as EAC-CPF, the authority-record companion to EAD. The file also tells the functions they carried out: every **Function (ISDF)** record that names them under **Carried out by** goes out with its name, dates and description. The public file tells only published functions, and only their public details.

To bring a file in, open **Names and places** and choose **Import an EAC-CPF file**, then **Check the file**. If it describes functions, they are listed. Check **Also make a draft record for each function** to keep their dates and descriptions as records of their own, linked to the new one. Left unchecked, only their names are kept. A function that is already here by that name is never made twice or changed.
