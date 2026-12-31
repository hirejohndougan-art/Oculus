# Moving from PastPerfect

For a system manager. Oculus can read a PastPerfect 5 database and bring it into a site: the catalogs, contacts, accessions, temporary custody receipts, memberships, gifts, locations, values and condition notes. Everything comes in as staff-only drafts. Nothing is published, and your PastPerfect copy isn't changed.

Open **Move from PastPerfect** in the site's menu, under **Add and import**.

## Getting the files

Either of these works. The second is the better one, because its dates have four-digit years.

- **Export them.** In PastPerfect choose **Utilities**, then **Export**, and export one file for each catalog: Objects, Photos, Archives, Library, Contacts, Accessions, Temporary Custody and so on. Tab-delimited text and CSV files work. An old Excel file (`.xls`) must be saved again as `.xlsx` or CSV first.
- **Copy the tables.** PastPerfect keeps its data in a folder of files ending in `.dbf`. Copy the ones you need, with the file of the same name ending in `.fpt` beside each: that one holds the long descriptions and notes.

Choose all the files at once. They are read each time and never kept on the server. Together they can be up to 32 MB.

## Check first

Choose **Check the files**. Nothing is saved. You see:

- **What each file holds.** Oculus tells by its name or its headings. If it can't, say what the file is, or leave it out.
- **What would be made**, and the template each catalog's records use. Choose another template if a better one fits.
- **People already here**, found by email or by name. Each is linked to the person already here. If they are two different people, check the box to make a separate person.
- **What won't come in, and why.** An accession with no date, for example. Put it right in PastPerfect and export again, or add it by hand afterwards.
- **Where the other columns go.** A column Oculus has no field for is kept word for word in the record's staff notes, under its PastPerfect name. You can send one to a field instead.

An object whose number is already on a record here is left alone.

## Bring it in, in two steps

1. **People and records.** Makes the people, their contact details and the catalog records. Look at some of them. If something is wrong, undo it all, change your choices and start again.
2. **The rest.** Accessions, receipts, memberships, gifts, pledges, locations, values, condition checks, exhibitions and loans.

The steps are apart because Oculus keeps those registers for good. After the first step, an undo takes everything back. After the second, it cancels or empties what it can, and a record that has a location, a value or a condition check stays, as does an accession's number. The screen names everything that stayed.

If the page closes or the connection drops, choose the same files and press the same button. Nothing is made twice.

**Pictures** come last. Once the records are in, choose PastPerfect's `Images` folder under **Files named in the spreadsheet**, and each picture goes to its record.

## How the fields map

| PastPerfect | Oculus |
| --- | --- |
| Object ID | The record's ID number. PastPerfect's own number is kept as a "PastPerfect number". |
| Object name | The object name, as a Nomenclature 4.0 term when it is the same name and the terms are loaded. |
| Date | The date. One Oculus can't read, such as "when the depot burned", is kept in the staff notes. |
| Home location, Location history | Storage places and the object's moves. |
| Condition | A condition check: excellent and good become good; poor and damaged become needs conservation. The PastPerfect words are in its note. |
| Appraisal | A valuation, seen only by people with the Finances permission. |
| Accessions | Accessions, linked to their donor and their records. |
| Temporary Custody | Object entry receipts. |
| Contacts | People and organizations. The address, email, phone and other details are seen only by people who work with donors. |
| Membership, Donations, Pledges, In-kind | Memberships, gifts and pledges. |
| Outgoing loans | Loan requests, with PastPerfect's dates in the note. Move each on once you have checked it. |

A few things to know:

- **Deeds.** An accession with no day the deed was signed comes in as "deed missing", which keeps its records from being published until you say otherwise.
- **Left out on purpose.** Card, bank and social security numbers are never read. Money columns with no amount to file them under are listed, not brought in.
- **Empty values.** PastPerfect fills unused columns with 0, "false" or a blank date. Those are skipped.
- **Dates with two-digit years** are never guessed. Use the `.dbf` tables if your export has them.
