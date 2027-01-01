# Signing in, finding and cataloging records

<!-- Written from main on 2026-11-30 (U-011a), from the admin's screens as they were then. Site passwords and "View public site" were on main; the public pages themselves (T-080) were built but not merged, so this page says only that a published record "is on the public site". -->

## Your account

### Joining

You join by invitation. Your administrator sends an email with a link; open it, type your name and choose a password, and your account is ready ("You've joined"). The link works once.

Choose a long password you don't use anywhere else. A sentence of several words is easier to remember and harder to guess than a short mix of symbols.

### Two-step sign-in

Every Oculus account signs in with **a password and a second step**: a code from an authenticator app on your phone, or, if your organization allows it, a code sent to your email. This second step keeps your account safe even if someone learns your password. The app is the safer of the two (anyone who can read your email could use an emailed code). Your organization decides which you may use; if both are allowed, Oculus asks you to choose. Your organization may also allow signing in with **the password alone**: then, if you haven't set up a code, Oculus signs you in as soon as your password is right, and asks only for your password again before sensitive changes (anyone who learns your password could then sign in as you, so keep it to yourself). If you set up a code, you still need it, unless your organization has stopped using your kind of code (then your password alone signs you in, and your code is kept in case it is turned back on). On the desktop version, two-step sign-in is optional (see DESKTOP.md). Setting it up takes a minute, the first time you sign in.

**With an authenticator app:**

1. Install an authenticator app on your phone if you don't have one (for example Google Authenticator, Microsoft Authenticator or 2FAS).
2. In Oculus, choose **Start setting up**. A square code (a QR code) appears.
3. In the app, add an account and scan the code. If you can't scan it, type the key shown under "Can't scan it? Type this key into the app instead".
4. Type the 6-digit code the app now shows.
5. Oculus shows your **recovery codes**. **Save them now**: print them, or write them down and keep them somewhere safe that isn't your phone. They are shown only this once. If you lose your phone, each recovery code lets you sign in one time.
6. Check "I have saved these codes" and continue.

**With an emailed code:** choose **Email me a code** (or **Email me a code instead**). Oculus sends a 6-digit code to your email address and shows where it went ("a•••@example.org"). Type it within 10 minutes; **Send a new code** sends another (wait half a minute between them). Then save your recovery codes as in steps 5 and 6. Nobody from your organization will ever ask you for a code.

### Signing in each day

1. Type your email address and password, and choose **Sign in**.
2. Open your authenticator app and type the 6-digit code it shows for Oculus. If you use emailed codes, Oculus sends one as this screen opens: type the code from the email.
3. If you work for more than one organization, choose the one to work in. A system manager isn't asked: Oculus opens the one they worked in last. Oculus keeps their records apart; you can switch later by choosing one of the other organization's sites in the site selector.

If the code is refused, wait for the app to show the next one and type that. Codes change every 30 seconds and each works once. After too many wrong codes Oculus asks you to sign in again from the start.

**No phone with you, or no email arriving?** Choose **Use a recovery code instead** and type one of the codes you saved. Each works once, so cross it off.

**Setting up a code when you sign in with your password alone.** If your organization lets you sign in with the password alone and you haven't set up a code, choose **Set up two-step sign-in** in your account menu (your initials, top right). Oculus may ask for your password again, then lets you choose an authenticator app or an emailed code (as your organization allows): scan the QR code and type the code the app shows, or type the code from the email, and save the 10 recovery codes. From then on you sign in with your password and a code, and you are signed out on other computers.

**Moving from emailed codes to an app.** If you use emailed codes and your organization allows authenticator apps, choose **Use an authenticator app** in your account menu (your initials, top right). Oculus may ask for your password and an emailed code again, then shows a QR code and emails you a code: scan the QR code with the app, type the emailed code (or one of your recovery codes) and the code the app shows, and save the 10 new recovery codes (your old ones stop working). From then on you sign in with the app; emailed codes no longer work for you, and you are signed out on other computers. If your organization stops allowing emailed codes, Oculus says your next emailed code is the last one and takes you to this set-up right after it.

**Lost your phone, or your recovery codes?** First try one of your recovery codes (**Use a recovery code instead** on the code screen). If you have none, choose **Lost your code?** on the code screen, after typing your password. Oculus emails a link to your account's own address; open it within 30 minutes. If that browser isn't waiting for your code, Oculus asks for your password again first. Opening the link stops your old authenticator app or emailed codes and your recovery codes from working, signs you out everywhere else, and takes you straight to setting up two-step sign-in again, with new recovery codes. Oculus emails you, and tells your system managers, that it was reset this way. If you didn't ask for the link, don't open it: someone knows your password, so choose a new one and tell your administrator. If the code screen doesn't offer **Lost your code?** (Oculus's email isn't set up, or your organization turned it off), ask your administrator to reset your two-step sign-in. They send an email with a one-time set-up code, and you set it up again as above.

**Signing in with your organization's account.** If your organization has set it up, the sign-in screen shows a button such as **Sign in with Google**. It takes you to your organization's own sign-in page, then back to Oculus for your code from your authenticator app. It works only for an Oculus account you already have, with the same email address, and only once you have an authenticator app set up (sign in with your password the first time). If it says the sign-in didn't work, sign in with your password instead.

**Forgot your password?** On the sign-in screen choose **Forgot your password?**, type the email address you sign in with, and choose **Send the link**. If the address belongs to an account, a link arrives by email. It works once, for 30 minutes. You still need your two-step code afterwards. If nothing arrives, ask your administrator.

### Staying signed in, and signing out

- If you don't use Oculus for a while, it signs you out by itself and clears the screen. A minute before, it warns you ("You'll be signed out in…"); choose **Stay signed in** to carry on. Your administrator sets how long "a while" is.
- **Save before you step away.** Changes you haven't saved are lost when you are signed out.
- To sign out, open the menu on your name at the top of the screen. From the same menu you can sign out of every *other* place you are signed in (another computer, another browser) while staying signed in here. Do that if you think you left Oculus open somewhere.
- On a shared computer, always sign out when you finish.

## Finding your way around

The **sidebar** on the left has:

- **The site selector** at the top ("Choose a site"). Everything you see below it is for the site you choose. If you have a role on only one site, it is already chosen.
- **View public site**: opens the chosen site's public pages in a new tab. If it says "This site has no public address yet", the site hasn't been put online.
- **Home**, where signing in takes you.
- One link for each area of work: **Items**, **Collections**, **Names and places**, **Gifts and donors**, **Loans and visitors**, **Storage and care**, **Public site** and **Reports**.

**Home** has four parts, each only when there is something in it:

- **What needs you today**: what waits for you on this site, the same things the bell lists. Choose one to go to it, or **Not today** to put it off until tomorrow morning (the bell stays quiet about it too).
- **Finish what you started**: forms you stopped partway, and records still in draft.
- **Start something**: the first few things from the **Add** menu.
- **Changed last**: the four records changed most recently, with their pictures, and a link to all item records.

Choose an area and its pages are **tabs across the top**. **Items**, for example, opens **Item records**, the site's catalog, where you will spend most of your time; **Sets** and **Waiting for review** are tabs beside it.

**Settings** is the cog at the top right (on a phone, choose your picture and then **Settings**), for people who have settings to open. It has two rows of tabs: the groups (your account, people and access, this site, all your sites, records, files and safekeeping, updates, and the system), and under them the pages of the group you chose. You see only the settings you may open. The search box finds a setting by its name too.

**Help** is the question mark beside your name. It asks what you need:

- **This page** shows help for the page you are on, beside it, so you can read while you work. It changes as you go to another page. It can also open in a window of its own. The **F1** key goes straight to it.
- **Full help** has every guide, with contents, an index and a search. Closing it takes you back to where you were.
- **Report or suggest something** sends the people who look after Oculus a ticket. **Tickets** shows what became of yours.

The **search box** at the top of every page ("Find an item, person, box or page") looks for everything at once: pages and settings by name, this site's items, its people, places and events, and boxes and shelves by name, number or barcode. People who may change the public site also get its pages, marked **Public page**, or **Public page, still a draft** when visitors can't see it yet; choosing one opens it to edit. Press Enter to open the first one, or the arrow keys to move through them. **See every record with…** at the end opens the item list on the same words, where you can filter further.

**Add**, at the top of every page, starts anything new: an item, a batch of files, a person, a donation or an import.

You see only what your role allows. If a colleague has a link in their sidebar that you don't, their role is different; that is not a fault.

**A site with a password.** A site manager can put a password on a site as an extra lock. If you choose such a site, Oculus asks for the **site password** before it shows anything. Ask the site's manager for it. System managers are not asked.

## Finding records

Choose **Item records**. You get a table of the site's records: title, kind and type, status, and when each was last changed.

- **Search** ("Search this site's records"): type words from titles or fields, or an ID number, and press Enter. Old ID numbers a record used to have are found too. Search results come best match first.
- **Status**: show only drafts, records ready for review, or published ones.
- **Record type**: any kind of record (object, place, person and so on), or one of your organization's own types.
- **Order**: any column, either way. Pressing a column's heading does the same; press it again for the other way round.
- Use the page buttons under the table for more. **Clear search** shows everything again.

Under the table, type a page's number and press **Go**, or use **First page** and **Last page**. **Records on a page** shows 25, 50 or 100.

**Several records at once.** Check records in the table, or **Select all** on the page. Checks are kept as you go from page to page, and dropped when you search or filter. Then choose:

- **Publish** or **Return to draft** (which also takes a published record off the public site).
- **Change a field**: set, add to or clear one field on all of them. **Undo** puts it back.
- **Move to a collection**, which can be undone too.
- **Hide photos** or **Show photos**, for every photo of the records checked.
- **Delete**. A published record has to be returned to draft first. Deleted records wait in **Deleted records** for some days.

Oculus says what will happen, and to which records, before it does anything. Any it can't change are named with the reason.

**Hide one photo from the public.** On an item's page, or the photo's own, press **Hide from the public** under the photo. Visitors see "Available to view in person" in its place. Hidden photos are marked **Hidden**; **Show to the public** puts one back.

Your search and filters are remembered while the tab stays open, so going into a record and back returns you to the same list.

If the table says "No records match", try other words or clear the filters. If it says "This site has no records yet", choose **Catalog the first item**.

## Cataloging a record

### A new record, step by step

On **Item records**, choose **+ Catalog an item**. It opens a wizard that asks one question at a time.

1. **What do you have?** Pick the one that sounds most like it: a photo, a document, an object you can hold, a recording, a box, folder or album, a person, family or group, a place or building, or an event. Oculus works out the kind of record for you. You see only what your role lets you make.
   - **I'm not sure** asks one or two easy questions and works it out.
   - A person goes on to the **Add a person** wizard.
   - A photo, document or recording fills in **Type** and **Format** where your form has them. You can change both.
2. Answer the rest, or choose **Not sure** to pass over a question. Where you can add files, choose the scan or recording, or take a photo with your phone.
3. **Check your answers**, then **Save as a draft record**.

**Stopping partway.** Your answers are saved after every step. Unfinished wizards wait in a small **Pick up where you left off** box at the top of the screen they belong to: open one, delete it, or leave it there. Only you see yours. **Wizards**, in the sidebar under Add and import, lists all of them for the site. Files you chose aren't kept, so choose them again.

**The wizard or the full form.** **Use the full form**, at the top of the wizard, opens the whole form with everything you entered. **Use the wizard**, at the top of the form, goes back. The main button then opens whichever you picked last. Each computer remembers this separately for each person. Other jobs with both work the same way: a new person, a donation, an intake, an object exit, a deaccession and a new team member.

**Where the other wizards are:**

| Screen | What you can start there |
|---|---|
| Item records | Catalog an item, File records that need sorting |
| An item's own page, under **More** | **Move**, **Lend** and **Deaccession**, with that item already filled in |
| Names and places | A new person, family or organization |
| Accessions and Deeds | Log a donation, Get a deed of gift signed |
| Deed of gift templates | Make a deed of gift form |
| Loan book | Lend, Borrow, Send out, Receive, Return |
| Intakes, Object exit | A new intake, a new object exit |
| Deaccessions | Propose a deaccession |
| Move by scanning | Move objects |
| Import a spreadsheet | Go step by step instead |
| People | Add a team member |

You see only the ones your role lets you do.

### A new record, on the full form

1. On **Item records**, choose **+ Catalog an item**, then **Use the full form** if the wizard opens.
2. **Kind of record**: what sort of thing it is; each choice in the list says what it is for. An object; an archival unit (then choose its **Level**: a fonds holds everything from one source, and series, collection, file and item sit below it); a digital file; a person, family or organization; a place; or an event.
3. **Record type** (optional): your organization's own types, such as Photograph or Oral history.
4. **Template**: which set of fields to use. Often there is only one that fits.
5. **Title** (required).
6. Fill in the fields. Choose **Save as a draft**.

A new record is a **draft**: only staff can see it.

### The fields

A saved record shows each field that has something in it on **one line**. Choose **Edit** beside a line to open it there, then **Done**, or **Cancel** to put back what it said. A dark bar at the foot of the screen counts what you have changed; nothing is kept until you choose **Save changes** in it. Fields with nothing in them wait as buttons under the lines: choose one to fill it in. If you would rather have the whole form in front of you, choose **Open every field**; this browser remembers it.

The form is built from the record's template, so different kinds of record show different fields. Each field shows:

- its label, and "(required)" if it must be filled in before the record can be published;
- **Staff only** if the public will never see it, whatever happens to the record. Notes about condition, value, donors or where something is kept belong in staff-only fields;
- a line of help, if your organization wrote one.

Some kinds of field check what you type:

- **Dates** are typed in a standard form so they sort and search correctly: `1923`, `1923-06`, `1923-06-14`, `1923/1925` for a range, `1923~` for "about 1923", `1923?` for "possibly 1923". If Oculus doesn't accept a date, it says why beside the field.
- **Rights**: choose the statement or license that fits from the list. Under the list, Oculus says what the chosen one means, and **What do these mean?** explains every choice, with a link to its full definition. Not sure yet? Choose *Copyright Not Evaluated*. A record can't be published without one. Your site's managers may have hidden choices the site doesn't use; a record that already has a hidden one keeps it.
- **Controlled terms** (subjects, names, places): choose from your organization's list so the same thing is always spelled the same way.
- **Links to other records**: choose the record; Oculus shows its title.
- **Web links** must be complete addresses, starting `https://`.

**Inherited values.** A record filed under another (an item in a file, a file in a series) shows the values it inherits from above, marked as inherited. You don't need to type them again; type a value only where this record differs.

**Filing a unit.** "Filed under" is the unit this one sits in. A unit can only be filed under one of a higher level (an item under a file, not a file under an item).

Oculus checks the fields as you go and when you save. A problem appears **beside the field it belongs to**, in words. "Not saved: fix the problems marked beside the fields" means nothing was saved; fix them and save again.

### Saving

- **Save changes** saves the record and keeps the old version in its history. Nothing is ever overwritten for good.
- **Discard changes** throws away what you changed since the last save.
- If you try to leave with unsaved changes, Oculus asks first ("Leave without saving?").
- **If the record is published**, the button says **Save and update the public site**: the change is public as soon as you save. Read it once more first. (If your organization uses the approval step, your change is sent for approval instead; see part 2 of this guide.)

**Two people, one record.** If someone else saved the record while you had it open, Oculus doesn't let your save overwrite theirs. It tells you the record was changed elsewhere and offers to load the latest version. Note what you were changing, reload, and make your change again. This is rare, and it means nobody's work is lost silently.

**You can read but not edit?** "You can read this record. Your role doesn't include editing it" means exactly that. Ask a site manager if you think your role should.

### The top of a record

An item, a collection unit or a scan opens with its **pictures** in a dark strip. Swipe or drag, use the arrows, or choose a picture at the side to go to the next one. **Zoom in** enlarges the one in the middle. **Turn** shows it turned; choose **Save it turned** to keep it that way everywhere. The uploaded file is never changed.

Beside the pictures are the **key facts**: where it is, what it is filed in, what the public may do with it, who can see it, its condition and its gift. Each kind of record says its own first:

- **a collection or series:** what it is part of, its dates and what it holds;
- **a scan:** what it is a scan of, and its file;
- **a recording:** its length and captions, with a player in place of the pictures;
- **a person, family or organization:** their dates, the people they are related to, and how many records name them;
- **a place:** the larger place it is in, its address, its position, and how many records name it.

Choose one to go to where it is kept or changed. **More**, at the top, prints, moves, lends, deaccessions, duplicates or deletes the record.

### The other tabs of a record

A record opens on **Details**, with what it is and says about itself. Everything else about it is in the tabs beside that:

- **What is in it** and **Finding aid** (collections and other archival units): its parts, to add to and move, and the finding aid to download or print.
- **Related people** and **Records that use it** (people, places and events): who they are related to, every record that names them, and merging a duplicate into them.
- **Donor and contact** (people, for staff who work with donors): their contact details, accessions and gifts.
- **Files**: its photos, scans and recordings, and the people tagged in them.
- **Text**: the words in its pages, and volunteer transcription.
- **Storage and care**: where it is kept, its condition, treatments, valuations, checks and damage.
- **Rights and access**: who may see it and where it is shown, rights, copies, cultural labels and NAGPRA.
- **Gift and deed**: the gift it came in, for people who work with donors.
- **Work and sharing**: its working stage, exhibitions and shared reports.
- **History**: what was done to it, and its earlier versions.

Under **Storage and care**, **Rights and access** and **Work and sharing**, each part is one line that says where it stands, such as "Never checked". **Open** shows it at the side of the page (over the whole page on a phone); **Close**, the Escape key or a press beside it shuts it, and what you typed is still there if you open it again. **Open every field**, on Details, shows every field and every part at once instead.

You see only the tabs that fit the kind of record and what your role allows.

On these tabs each part is **one line** that says where it stands, such as "Fair, checked March 3" or "Nothing recorded". Choose **Open** at its end to see and change it, and **Close** to fold it again; what you typed stays. A line with a warning, such as a hazard, says so while it is folded. **More**, then **Open every field**, opens everything at once. Fields that take several values, such as subjects, show each value as a small tag; the × on a tag takes that one off.

### ID numbers

<!-- On main when this was written, a record's ID numbers were entered through fields of the kind "ID number" in its template; the screens for ID number types were under System settings (S-103a and S-103b were improving them on branches). -->

Every record has an internal ID that never changes; you rarely need it. The numbers *you* use (an accession number, an object number, a call number, a barcode, a number from an old system) are **ID numbers**. A record can have several, each of a **type** your organization defined (a system manager sets the types up under System settings, ID number types).

- In the record's form, an ID number field has two parts: choose the **type**, then type the **number**. A repeatable field has **Add another** for a second number.
- A type may have a **format**: Oculus says beside the field if a number doesn't fit it. A type may be **unique**: Oculus says if another record already has that number.
- A type is either public or for staff. A staff-only type's numbers never appear on the public site.
- **Old numbers are kept.** A number a record used to have still finds it in search. Never reuse an old number for a different thing.

### Templates

A **template** decides which fields a kind of record has, which are required, and which the public may see. Staff who catalog don't change templates; a system manager does, under System settings, Templates. If a field you need is missing, or a field's help is unclear, ask them: adding a field is a setting, not a programming job.

Two things about templates are worth knowing even if you never edit one:

- A field marked **Staff only** in the template is never shown to the public. If a template changes a field from staff-only to public, Oculus asks the person making the change to confirm, because values already stored would become public.
- A record can be published only if its template has a **Dublin Core mapping** (how its fields are named for the public site). If the editor says "its template has no Dublin Core mapping that fits it", the record can be published but no public site will show it until a system manager adds the mapping.

### The same text in another language

A text field, or the title, can also be kept in Spanish or any other language.

1. A system manager adds a field to the template (System settings, **Templates**), for example "Description (Spanish)".
2. Under **This field translates**, they choose the title or the text field it translates, and the language.
3. The record's form then asks for the translation right under the original.

You type the translation yourself; Oculus never translates by machine. Visitors who read the site in that language see it, and everyone else sees the original. If only the translation is filled in, everyone sees that. Who may see a translation always follows its original.

### Deleting

**Delete this record** is under **More**, at the top of the record, if your role allows it. Oculus asks you to confirm. A published record must be unpublished first. The record's history is kept, and it can be restored for some days (30, unless your system manager chose another number).

**If the record has scans or files,** Oculus says how many, shows them, and asks what to do. Nothing is chosen for you:

- **Delete the files too**: every scan of it, and every file on those scans, goes with it.
- **Keep the files**: the scans stay in the catalog with their files, no longer tied to the record you delete.
- **Cancel**: nothing happens.

It is all or nothing. If one scan can't go (it is published, your role doesn't let you delete it, or something else still needs it), nothing is deleted and Oculus names the scan and says why. If someone adds or changes a scan while you are deciding, Oculus shows you the new list and asks again. A picture that another record also uses is never lost. Deleting a scan by itself asks about its own files; those can't stay without it.

**To put a record back,** open **Deleted records** and choose **Restore**. It comes back as a draft, and so do the scans and files deleted with it, still tied to it, with their page text, captions, picture adjustments and tagged people. Scans you chose to keep aren't tied to it again: open each one and fill in what it is a scan of. Its place on the map, care notes, rescue priority and work stage come back too. The other sites it was shown on, visitors' messages about it, visitors' lists it was in, open invitations and merges into it don't. Someone who may restore records on the site can do this (a site manager, for example), until the date shown in the list. After that the deletion is final.

## Adding photos, scans and other files

Files are kept on a record of the kind **digital file**. Usually that record says which object or archival unit it is a scan or recording of ("Scan of"). Open the record and find the **Files** section.

**From the item itself (the easy way).** An object or archival unit has its own **Files** section. **Add files** there makes a scan record for each file (named after the file, linked to the item) and uploads the file to it, in one step. The section lists the item's scans with a thumbnail of each one's first image; open one to view, download, add to or remove its files. On a published item, new files start as drafts: publish each from its own page. A scan's page has **Open the item this is a scan of** to get back.

### Uploading

1. Choose **Add files** and pick one or more files from your computer. Each shows its progress under "Uploads".
2. When an upload finishes, the file appears in the table "Files on this record" with its name, type, size, when it was added, and its virus scan.

What happens to a file after you add it:

- **Oculus works out the file's type by reading it**, not from its name. A file named `photo.jpg` that is really something else is listed as what it is.
- **It is checked for viruses**, if your install has a scanner. Until the scan finishes, the file can't be downloaded or shown ("Download once the scan is done"). This usually takes seconds. A file found to be infected is **quarantined**: nobody can download or open it. Remove it, and tell your administrator where the file came from.
- **A preview is made** for images, so you can look at a photo without downloading it.
- **The original is kept exactly as you uploaded it.** Oculus never changes or recompresses your file.
- **Its name is kept for staff, never shown to the public.** Published files are named by their ID.

If an upload is refused, the message says why: the file is larger than the server takes, larger than the virus scanner accepts, your organization has used all its space for files, or someone else changed the record while you were uploading (reload and try again).

### The largest file you can add

Every screen where you add files to a record says it: "Files up to … each". Oculus takes files up to 2 GB, unless whoever runs the server changed that or the virus scanner takes less. A file over the limit is refused, and Oculus says so beside its name.

**A large file is sent in pieces**, one after another, so the web host's own limit doesn't stop it. Keep the page open until it says the file was added; the last step, joining a very large file, can take a minute.

- **If the connection drops,** leave the page open. Oculus waits and carries on from where it stopped, for about ten minutes.
- **If the page was closed,** choose the same file again in the same browser within two days, and it carries on from there.

Large films fill your storage and your backups, and everyone who watches one uses your hosting. For a long film, think about a smaller MP4 copy here with the original kept somewhere safe, or put it on YouTube or Vimeo and show it on a page with the **Video** element ([The page builder](the-page-builder.md)).

### Video and sound: which files play

Oculus keeps any recording exactly as you added it, and **never converts it**. Whether people can watch it on the page depends on the kind of file and the codec inside it (how the picture and sound were packed). **Which video and sound files play?**, on the screens where you add files, has this list too.

| What you have | Does it play? |
| --- | --- |
| **MP4 with H.264 video and AAC sound** | Yes, for almost everyone. **Use this one.** |
| **MP3** (sound only) | Yes, for almost everyone. Use this for sound. |
| WebM with VP9 or VP8 video; M4A, WAV or FLAC sound | Yes, in current browsers. |
| MP4 or WebM with **AV1** video | In most browsers. It is the most modern here and makes the smallest files, but older iPhones, iPads and Macs can't play it. |
| MP4 with **H.265 (HEVC)** video; MKV | Only in some browsers. Convert it first. |
| **MOV** (what iPhones usually record), AVI, OGG | No. It is kept, and can be downloaded. Convert it first. |

When you choose a recording, Oculus reads it and warns you beside its name if it won't play for everyone. You can still add it.

**To convert a video,** use a free program such as HandBrake on your computer: choose MP4, with H.264 for video and AAC for sound. Add the MP4 for people to watch. Keep the original too: on the record if it fits, or in your own storage. On a published record, visitors can download the original as well.

### Adding many files at once

On **Item records**, **Add many files** takes a whole batch: choose files, or **Choose a folder**, up to 500 at a time.

1. Oculus reads only each file's **name** first. If the name holds an ID number of a record on this site, the file goes onto that record. Name files like `DS5C740014.jpg`, `DS5C740014_back.tif` or `DS5C740014 (2).jpg`; the number must stand on its own in the name, so `DS5C7400141.jpg` is not read as DS5C740014.
2. You see **the plan**: each file with what will happen to it, **Add to** a record, **New draft** (titled from the file's name), or **Skip it**, and a note saying why. Change any line before you start. A number more than one record holds, or one on a record that doesn't take files (a person or a place, say), is skipped until you choose.
3. Choose the **record type** and **template** for the new drafts, and whether a new draft gets the number from its file's name (when no record here has it yet).
4. If your photos carry their own details (a title, date, caption, keywords or photographer written in by Lightroom, Photoshop or a scanning program), the plan shows them under each file, and **The files' own details** decides whether new drafts are filled from them. They go into the fields your template marks as description, date, subject and creator; a file's title becomes the draft's title. A camera's or scanner's own date is never used, since for a scan it is the day it was scanned. Records a file is added to are never changed.
5. Press **Add**. Each file is added the way an item's own **Add files** adds it, and the list says what happened, with a link to each record. Nothing is published: new drafts and their files wait for you on Item records.

If Oculus says you are going too fast, the batch waits a little and carries on by itself.

### Looking at, downloading and removing files

- **Preview** opens an image in the page. Very large images, and files that aren't plain images, say to download them instead.
- **Download** saves the original to your computer.
- **Remove** takes a file off the record, after asking. You can remove files you added yourself; removing someone else's needs a role that allows it. A removed file is not destroyed at once: a system manager clears removed files later, so a mistake can be put right if you say so quickly.

**If the record is published,** a file you add is on the public site as soon as it passes its scan, and a file you remove is gone from it at once. Add the right file, to the right record.

## Printing records

Open a record and choose **More**, then **Print this record**, or open one of your sets and choose **Print this set**. Then choose a layout:

- **Full sheet**: a page for each record with its main picture, ID number, place, accession and every field that has something in it. A long record runs on to another page.
- **3 x 5 inch catalog cards**: one index card for each record. What doesn't fit is left off.
- **Summary list**: a row for each record with a small picture.

Uncheck **Include staff details** for a copy to hand to a visitor: staff-only fields, the place and the accession are left out. A set prints at most 100 records at a time, and only those you can see. The accession prints only for people who may see donors.

## If something goes wrong

| What you see | What it means | What to do |
|---|---|---|
| "That email address and password don't match an account that can sign in here." | A wrong address or password, or the account is disabled. Oculus doesn't say which, on purpose. | Check for typing mistakes; use **Forgot your password?**; ask your administrator. |
| "Too many wrong codes. Sign in again." | Several wrong codes in a row. | Sign in again and type the code your app shows *now*. Check the phone's clock is set automatically. |
| "There is no such record, or it isn't one you can open." | The record was deleted, belongs to another site, or your role doesn't reach it. | Check the site selector. Ask a site manager. |
| "Not saved: fix the problems marked beside the fields." | A field has a problem. | Scroll through the form; each problem is in words beside its field. |
| A message that the record was changed elsewhere | Someone saved it while you had it open. | Reload, then make your change again. |
| "Your role on this site doesn't include making records." | Your role lets you look, not create. | Ask a site manager. |
| You were signed out and lost a change | Oculus wasn't used for the idle time. | Save often. Use **Stay signed in** when the warning appears. |
