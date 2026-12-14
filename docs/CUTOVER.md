# Cutover checklist: the Society's archive from Omeka S to Oculus (T-101)

John does the cutover himself. This list covers **the archive only**: items,
item sets (collections), media files and the redirects from their old Omeka
addresses (John, 2026-12-07). The public sites and their pages are rebuilt
in Oculus by hand **before** the cutover; nothing here moves a page, a menu,
a theme or a staff account (T-096 and T-097 were dropped). How the import
works is in [OMEKA-IMPORT.md](OMEKA-IMPORT.md); the decisions are D-526 to
D-529.

Nothing in this list is done by a build or a test: every step is John's, on
the servers he chooses, when he chooses.

## Before the day

1. **The sites are ready in Oculus.** The public site the archive lands in
   exists, its pages and menus are rebuilt, and its public address is set.
   The archive comes into the site you are **working in** when you start
   the import (the site chooser at the top of the admin).
2. **The import folder is set up.** `OCULUS_OMEKA_DIR` names a folder on the
   Oculus server with room for every Omeka original (several gigabytes) plus
   the same again for the copies Oculus keeps; Oculus was restarted after it
   was set. System settings → Import from Omeka S then shows the read form.
3. **A backup of Oculus** (System settings → Backups) and **of Omeka S**
   (its database and its `files/` folder), each tested by opening it.
4. **The dry run was done and read** (T-100): the counts match what Omeka
   shows, the unmapped properties are ones you mean to keep only in the staff
   notes, and you know which records will be drafts (no rights statement)
   and which files Omeka lost.
5. **The mapping is saved** the way you want it (System settings → Import
   from Omeka S → Check the mapping). Rights follow Q-29: by default Omeka's
   rights words become a rights note, and records without a rights statement
   land as drafts.
6. **A first full import has run** well before the day (it can take hours
   for the files). Running the import again later only updates what changed
   and adds what is new: nothing is made twice.
7. **Pick the day and tell people**: staff, volunteers and anyone who edits
   in Omeka. Choose a quiet time.

## On the day

1. **Freeze edits in Omeka S.** Tell editors to stop; in Omeka, take away
   every role that can edit (leave one administrator account for you), or
   put the site in maintenance mode with a module if you use one. Note the
   time.
2. **Read the Omeka site again** (System settings → Import from Omeka S →
   Read it again). A second read of the same site carries on into the same
   snapshot. To be sure every change is in, delete the snapshot folder
   (`<OCULUS_OMEKA_DIR>/<organization>/snapshot/`) on the server first so
   the read starts fresh; the mapping and the last report stay.
3. **Dry run** again and compare with the last one: only the changes made
   since should differ.
4. **Import.** Watch the progress; it can be stopped and started again. When
   it ends, **download the report** and keep it with the cutover notes.
5. **Read the report's "not done" list** (`failures`): each line names an
   Omeka ID, the step (`create`, `attach`, `publish`…) and why. Fix what you
   can (a missing rights statement, a file that failed its checksum) and run
   the import again for those.

## Checks before switching the address

1. **Counts.** The report's records made plus unchanged equals Omeka's items
   plus item sets plus media with files.
2. **A sample of records**: open ten items you know well in Oculus, staff
   side and public side. Check the title, the description, dates, subjects,
   the collection each is filed in, the links between items, the files in
   their Omeka order, and that private Omeka items are not on the public
   site.
3. **A sample of files**: open a few images (the viewer and the download),
   a PDF and anything unusual (an audio file). The import refused any file
   whose checksum wasn't the one Omeka recorded, and the report lists it.
4. **Redirects**: on the Oculus public site, try old Omeka addresses for a
   few published items, an item set and a file
   (`/s/<site>/item/<id>`, `/item/<id>`, `/s/<site>/item-set/<id>`,
   `/files/original/<file>`, `/files/large/<file>`); each goes to the new
   page or file. A private item's old address answers "not found", as it
   should (D-133). The site's redirects list (the site designer's Redirects tab)
   shows them all; a site holds at most a set number, and the report says
   how many didn't fit (`redirectsOverLimit`).
5. **Search** the public site for a few words you know are in the archive.

## Switching the address

1. **Lower the DNS time-to-live** for the Omeka address a day before, so the
   switch reaches people quickly.
2. **Point the Omeka address at Oculus**: the address the old links use
   (the host, and the path if Omeka lived under one) must reach the Oculus
   public site for the redirects to work. If Omeka lived under a path (for
   example `/omeka`), the redirects already include it.
3. **Give Omeka another address** for the time it stays read-only (for
   example `old-archive.` on the same domain), reachable by you only if you
   can.
4. **Check the old links again** from outside (a phone off the office
   network), and the certificate on the address.

## Keeping Omeka read-only for a while

Keep Omeka S running, read-only, at its new address for **at least 90 days**
(longer if anyone may still need it): editors can compare, and nothing is
lost if something was missed. Keep its backups for at least a year. When
the time is up, take a last backup, then switch it off.

## Going back if something is wrong

The import only adds and updates records in Oculus; it never changes Omeka.
So going back is about the address:

1. **Point the address back at Omeka S** (the DNS or proxy change you made),
   and give editors their Omeka roles back.
2. In Oculus, nothing has to be undone at once: the imported records stay
   as they are (drafts or published as the import made them). If they
   should not show, unpublish them (each record's Unpublish), or restore the
   Oculus backup taken before the import.
3. Fix what was wrong (the mapping, a rights choice, a missing file), then
   run the import again: it finds every record by its former Omeka ID and
   updates it, and makes only what is missing.

## Notes for John

- The importer was built and tested against invented fixtures only; the
  first run on the Society's data is the dry run of T-100.
- Q-29 (rights) is still yours: the default keeps Omeka's rights words as a
  note. A rights text can be mapped to a statement in the mapping's
  `rights.statements` (for example "Free Use" to rightsstatements.org
  "No Copyright - Other Known Legal Restrictions").
