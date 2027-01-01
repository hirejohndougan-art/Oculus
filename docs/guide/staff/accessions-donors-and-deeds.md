# Accessions, donors and deeds of gift

<!-- Written 2026-12-01 (U-011c) from main and the built branches. On main: accessions, donors, the deeds list, deed scans and a deed's history. NOT on main when this was written, so described only as "coming": the online deed form and its signature, deed templates and the builder, the signed PDF and the donor's emailed copy (T-067b to T-067f4b, T-069c to T-069f, T-089), the thank-you letter and printed register (T-073c3a), the scan audit trail (S-095b) and the merge of the two sets of accession screens (S-076). Loans (T-076a, T-076b1, T-076b2) are on branches only. Update those sections when they merge. "Generate a deed" and "Mark the deed" (T-073c3b) added 2026-12-01 by O4 from its branch. -->

This part is for staff who work in **Donor relations**: logging what arrives, keeping the donor's details, and keeping the legal record that the material was given. Read [part 1](signing-in-and-cataloging.md) and [part 2](publishing-review-and-history.md) first.

## Who sees this

**Gifts and donors** in the sidebar has a tab for each of its pages, among them **Accessions**, **Deeds** and **Donors**. You see them only if your role includes Donor relations. System managers have it. A site manager has it for their own site only (see "Which donors you see" below). Everyone else sees no tabs for them, and a person who types the address sees: "Only people with the Donor relations role can see accessions and donors."

Everything here is **staff only**. None of it ever appears on a public site, in a feed, or in a share.

## Accessions

An **accession** is one arrival of donated material as a whole, for example one box. Log it first, before you catalog the items inside. That keeps the chain of custody: where something came from, when, and on what terms.

### The list

**Accessions** shows the newest first, 100 at a time. Press **Show more accessions** for older ones. Each row has the accession number (a link to its form), the donor or source, the date received, the materials, and a colored **Deed of gift** label:

| Label | Meaning |
|---|---|
| **Deed missing** (amber) | No signed deed yet. |
| **Sent for signature** (blue) | Sent, not back yet. |
| **Signed** (green) | The deed is signed. |
| **Not needed** (gray) | For material that needs no deed (not for a gift). |

The filters ("Number, donor or materials", "Deed of gift", "How it was acquired") look **only through the accessions already loaded** on the page. To search older accessions, press **Show more accessions** first.

### Logging an accession

On **Accessions**, **+ Log a donation** opens a wizard that asks one question at a time. For anything that isn't a gift, or to see every field at once, choose **Use the full form** at its top. The button then opens the form for you until you choose **Use the wizard**. The full form:

1. Choose **Accessions**, then **+ Log a donation** and, if the wizard opens, **Use the full form**.
2. **Donor.** Either pick "Someone who has given before", or type a name under "Find the donor in the catalog" and press **Search** (or Enter; Enter never saves the form), then choose the match. Only people and organizations are offered. "Donor's name" is filled in for you, and the gift is kept with that person's record.
3. **When and how.** "Accession number", "Number type" (your organization's staff-only number types), "Date received" (write it as 2026-11-30), and "How it was acquired" (Gift, Purchase, Bequest, Transfer, Field collection, Found in the collection, Other).
4. **Authority and funding** (optional). "Authorized by" is the person or committee who agreed to take it in, with the day. "Funding" is where the money came from, such as a fund or a grant; leave out amounts. Then **Materials**: describe the whole group as it arrived.
5. **Restrictions.** "Access restriction" is **None**, **Closed until a date** (then fill in "Closed until") or **Staff and researchers only** (no end date; it holds until someone changes it to None). "Notes about restrictions" is for what the donor asked for, in their words. **The notes hold nothing back**: only the Access restriction setting does.
6. **Deed of gift.** "Deed status": Deed missing, Sent for signature, Signed or Not needed. If Signed, you may add "Signed on". Oculus refuses to mark a gift "Not needed", because a gift passes ownership by a signed deed.
7. **Records cataloged from it.** Search for a record and choose **Add <title>**, or **Add a record by its ID**. **Remove record N** takes one off. A record can't be listed twice on one accession.
8. Add a **Note** if you want, then press **Save accession**. You land on the accession with "The accession is logged."

An existing accession shows its number, the donor, "Version N" and the deed label, and its button reads **Save changes**. A link, **Deed of gift and files**, goes to its deed page.

If you leave with unsaved changes Oculus asks "Leave without saving?". If someone else saved first you see "Someone else changed this accession since you opened it. Nothing was overwritten, and your changes here are not saved." Choose **Reload the latest version** (your edits are discarded) or **Keep my changes on screen** (so you can copy them out first).

### How an accession holds records back

A record cataloged from an accession is **held back from every public site** while:

- the accession's deed is **Deed missing** or **Sent for signature**, or
- an **access restriction** is in force.

"Not needed" holds nothing back. Cataloging a held record is fine; **publishing** it is refused, with a message that says why (for example, "This record came from an accession whose deed of gift isn't signed yet, so it is held back from the public site. Mark the deed as signed in Deeds once the signed copy is on file."). The message does not name the donor or the accession, so a cataloger sees no donor details.

The public sites stop showing a held record **at once**, whatever its status. If saving an accession holds back records that were already published, a panel says "N published records are held back now". They are still marked Published. Press **Withdraw <record>** (or **Withdraw all N**) to unpublish them too; nothing is withdrawn unless you press. If you may not unpublish, ask someone who may.

**When a restriction ends.** The public sites follow the date by themselves. The records' *status* is tidied by a daily pass: it publishes again the records it withdrew itself, once nothing holds them, and never touches a record a person has edited, withdrawn or sent for review since. On the desktop version it runs each time Oculus starts. On a server, whoever runs your install sets it up to run once a day. There is no button for it. If a record stays withdrawn after its restriction ended, someone who may publish should look at it.

## Donors

**Donors** lists everyone who has given, with their number of accessions and last gift. There is no "add donor" button: a donor appears once an accession names them.

Open a donor to see their accessions and their **Contact details**: Email, Phone, Address and Note, all optional. Press **Save contact details**; **Remove contact details** forgets them (the donor and their accessions stay). Contact details are kept apart from the donor's catalog record and are visible only to staff with Donor relations. If someone else saved first you see "Someone else changed these contact details since you opened them. Nothing was overwritten. Reload the page to see theirs."

### Which donors you see

System managers see every donor. **A site manager sees only the donors, accessions and deed scans connected to their own site.** Anything else looks as if it doesn't exist ("There is no such accession you can see here."), so one site's staff can't tell that another site's donors exist. Moving a record that an accession names to another site needs the donor-editing right on both sites.

## Deeds of gift

A **deed of gift** is the legal record that the donor gave the material.

- **Deeds** lists every accession's deed, those still waiting first. An amber note says how many lack a signed deed, and that their items can be cataloged but stay held back.
- Open an accession's deed page for its status, its signed date, **Change the deed status** (this takes you to the accession form), the scans, and a **History of the deed** (who changed the status, and when).
- On an item's own page, people with donor access see a **Deed of gift** panel with the label, a link **Open the accession's deed** and the scans (download only). People without donor access see nothing, not even that a deed exists.

### Scans and other papers

Under "Signed deed and other papers" you keep the scanned deed, extra pages and letters. A scan is optional: a deed can be marked Signed without one, and scans can be added at any time, to old gifts too. Adding or removing a scan does not change the deed status.

- **Add files** (several at once). Each shows "Uploading <name>…", then "N added." **Cancel upload** stops it.
- The table shows Name, Size, Type (found from the file's contents, not its name), Added and **Virus scan**: Scanning…, Clean, Infected (quarantined), Scan failed, Not scanned, Too large to scan. A file can be downloaded once it is Clean (or when the install has no scanner). An infected file can't be downloaded. If the server has no virus scanner, a note tells you to open files only if you trust where they came from.
- Per file: **Download**, **View** (plain pictures only, opens in a new tab) and **Remove**.
- **Remove** asks "Remove <name>?". The file is taken off the accession; its copy on the server is deleted later, once nothing uses it. **A manager of either site an accession belongs to may remove its scans**, and each addition and removal is logged.
- Refusals read like "Not added: <file>: It is larger than this server takes." Others: the file is empty, your organization has used all its space, the accession already has the most files it can keep (200), or your role doesn't include adding files.

### Starting the deed from the accession

On an accession's deed page (**Deeds of gift**, then the accession's number), while the deed is still **Deed missing** or **Sent for signature**:

- **Generate a deed.** Choose one of your organization's **approved** deed templates (drafts aren't offered). Then either:
  - **Download the paper form (PDF)** to print or hand over. The donor's name, the day the materials arrived and what arrived are filled in from the accession; the donor's email, phone and address never are, and nothing staff-only is printed. Other blanks are left to write on, including the date. If the form's font can't print some letters (in a name or the template's wording), an amber note names them before you download: they come out as "?", so write them in by hand or send a link instead.
  - **Make a donor link**: choose the site the form opens on and how many days it stays open, and optionally the donor's email to send it to. The link's note for staff is the accession's number. Its address is shown **once**: copy it, or use **Open on this tablet** for a donor who is with you.
- **Mark the deed.** **Mark as sent** once the donor has the form. **Mark as signed** records the day the donor signed (today unless you change it; leave it empty if you don't know; it can't be after today). Marking it signed lets the accession's records go public again; if a mark holds published records back, Oculus offers to withdraw them. Every mark is kept in the deed's history.

## Things that come in and go out

**Intakes** is for anything that arrives before it is accessioned, or never will be: something left for identification, a possible gift, a deposit. **Exits** is for anything that leaves other than on a loan. You need Donor relations, or to manage the site.

### Terms and signatures

1. Below the list of intakes, choose **Write the terms**: what you are liable for, what stays at the owner's risk, and what happens at the return day. Oculus offers words to start from. They are not legal advice, so have your adviser read them.
2. Enter the intake and save it. Then choose **Sign for what was left** and hand over the screen. The person reads the terms, and signs in the box with a finger, a pen or the mouse, or types their name.
3. For an exit, choose **Sign for what was received** when it is handed over.

The signature, the day and the terms they accepted are kept for good, and print on the receipt. If you later change what was left, its condition or the return day, Oculus says so and asks for a new signature.

### Before something goes out

Fill in **Authorized by** before you mark an exit as having left, for a while or for good. Oculus won't let it leave without it.

### When something is due back

Give the return day on an intake, or on an exit for a while. Two weeks before, and until it is settled, it is listed under **Due back** at the top of the list and noted on the site's first page. **Email reminders** tells the staff who may change it. The owner isn't emailed: ring or write to them yourself.

## Coming, not in Oculus yet

These are built or being built, and described in your install's notes, but **not available yet**. Don't promise them to donors.

- **An online deed form** that a donor fills in on a tablet or from a one-time link, signing with a finger, a stylus or a typed name. Oculus keeps the answers, the signature, the time and a fixed PDF, and files the PDF on the accession. Deed wording comes from approved **templates**, and nothing a donor sees goes live until the Society approves the wording (and its attorney has reviewed it). A Spanish version is a draft.
- A **thank-you letter** and a **printed accession register**. The register's last column says what was deaccessioned from each accession, and when.
- A fuller **audit trail** of deed scans.
- The two sets of accession screens (Accessions, and "Intake" with Donor links and Signed forms) will be joined.

## Treatments and valuations due a second look

- A **conservation treatment** can say when to look at the object again ("Look at it again on"), and a **valuation** can say when to value it again. **Due a second look**, under **Storage and care**, lists the ones near or past their day. A newer treatment or valuation takes the object off the list. Valuations are listed only for people with the Finances permission, without amounts.
- **The person who proposes a treatment can't approve it.** Someone else who may publish the record does.

## Loans

A **loan** is one agreement with one lender (a loan in) or one borrower (a loan out), for a fixed period with a required end date. The records it names move under it, and where an item is stays in its move log. Loans are staff only.

**A loan out, start to finish** (each step is on the loan's own page, under **Next steps**):

1. **Lend an item**, on the **Loan book** or as **Lend** under **More** on the item's own page, records the request.
   **Venue and assessment** (optional) is where you say which place it will be shown at, and what you found out about the borrower, the venue and its facilities before saying yes. People who may only view the loan don't see it.
2. **Print the loan agreement** fills in your own wording. Change that wording at **See the wording**; the starter is a place to begin, not legal advice.
3. **Record the signed agreement** marks the loan as agreed. Nothing can leave before that.
4. **Send the items out** records each item's condition, where it goes and the day, then offers the receipt.
5. **Due back soon** (under **Loans and visitors**, in **Loans**) lists loans ending soon and can email the staff who look after them. Nothing is sent to the borrower.
6. **Record items going back** shows what was found before each item left beside what you find now. Items can come back in more than one trip.
7. **Close the loan** once everything is settled.

**A loan in** works the same way. **Borrow an item** asks for the lender's own number and the value of each thing, and which policy covers it if you insure it (values and policies take the Finances permission). **Record the items arriving** checks each one, says where you put it, and makes an intake with a receipt for the lender. **Record items going back** also marks that intake returned.

**When a borrower asks for more time:**

- **Extend this loan** gives the same loan a later end date. Every item still away is due back on it.
- **Renew this loan** makes a new loan to the same borrower with its own number, dates and terms. The items stay with them and are settled on the old loan.

**One item at a time.** Each row of the loan's items has its own next move (**Send out**, **Record … arriving** or **Record … going back**), which opens the same steps for that item alone.

**Keeping or renewing something you borrowed:**

- **Keep … for good** settles an item that was given or sold to you. Log its accession first, listing the item; then choose that accession here. It takes Donor relations.
- **Renew this loan** makes a new agreed loan from the same lender for the items still here. They are settled on the old loan and due back on the new one.

- **Who sees what.** You need to view records on the site to see loans. People who may edit every record a loan names see everything on it. Everyone else sees a **restricted** loan: number, direction, dates, status, purpose, items and where it stands, but not who lent or borrowed, the valuation, the insurance, the terms or the notes. Donor relations staff do not read valuations because of that role alone.
- **A loan is over only when every item on it is settled** (back home, gone back to the lender, marked never sent or never received, kept by an accession, or continued by a later loan).
- **Already booked on these days** appears wherever you choose objects for certain days (a loan out, an exhibition, a use of the collection, a reading-room request) when one of them is already booked for something else. It is a warning: you can still save. If you may not open the other booking, you see its kind and days only.
- A canceled loan stays canceled, and a loan in can't become a loan out: record a new loan.
