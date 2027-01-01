# Stored files and checking they are still intact

Oculus keeps uploaded files (originals, deed scans, logos) in the files folder, not in the database, and the database says which file belongs to which record. This page says how files are kept, what keeps them intact and what is still to come.

## How files are kept

- Each file is stored under a name made from its **SHA-256 checksum**, in a folder for its organization. The same content is kept once. The name is what lets Oculus, and a restore, notice a file that changed or was damaged.
- **Originals are never overwritten.** Thumbnails, zoom images and other derived copies are made from them, kept beside them and made again when needed.
- One files folder belongs to one database. A folder that holds another database's files is refused, and a folder a database used before can't be replaced by an empty one without a warning (set `OCULUS_FILES_DIR` to the folder the database used, or restore it from backup).
- New uploads are checked by a virus scanner where one is set up, and quarantined if infected: [Virus scanning](scanning.md).

## Removing files

Deleting a file from a record doesn't remove it from disk at once. **Clean up removed files** in the admin, or `npm run files:purge` on the server, moves files that were removed at least 7 days ago and aren't used by anything into a trash folder, and deletes what has been in the trash for a day. `npm run files:purge -- --dry-run` says what a step would do and changes nothing. Every step that changes something goes into the change log. Files deleted together with a record are left alone while that deletion can still be undone (**Deleted records**, 30 days unless you change it), then treated as any removed file. On a host that can't give Oculus a certain database right (SiteGround), purging answers `identity_unknown` and removed files simply stay on disk.

## After restoring a database or copying a folder

If Oculus says the files folder is shared or restored but it is this Oculus's own (an update of the folder's mark was cut off, say), the background job puts it right within a few hours. If the message stays and no other Oculus uses the folder, press **No other Oculus uses this folder** in System settings, Removed files. It deletes nothing, and waits until the folder's mark has been still for three hours.

When the folder names another database, as after a restore, use the command on the server: `npm run files:adopt` makes the folder the restored database's own again: a new lease, and a time before which no file event counts toward a later purge. It deletes nothing. See [Backups and restoring](backups-and-restoring.md).

## What checks files today

- **Backups.** A full backup lists a checksum for each file. A restore checks every file against that list, and every original against its own name, before it changes anything. A damaged backup is refused.
- **Uploads.** Each upload is stored under its own checksum.

## Bags for an offsite copy or another preservation system

A bag is one file holding records, their files and their preservation history in the BagIt format. System managers make them:

- **Settings, then Bags:** everything the public sees on one site, or, while full bags are on, every record and file. A site's bag also holds the records it shows from your other sites and those other organizations have shared into it, with their scans; `shared-from.json` beside each shared one names the site and organization it belongs to.
- **A record's own page, under "Make a bag":** that record and its files. On an archival unit you can also choose the unit with everything filed under it; its finding aid (EAD 2002) goes in as `ead.xml`, the public one in a public bag and the staff one in a full bag. If the finding aid can't be made, the bag is made without it and `ead.json` says why.

The background job makes the bag within a few minutes. Download it from Settings, then Bags, within 14 days.

Each record's folder holds its Dublin Core (`dc.xml`), its files, their preservation history (`premis.xml`) and a METS file (`mets.xml`) that names all of them with their sizes and checksums. The bag has a METS and a PREMIS file of its own.

**Checking a bag.** Press **Check this bag** beside a finished one. The background job reads all of it and says whether every file is there and unchanged, and whether the METS and PREMIS files follow their standards. To check a bag you downloaded, on any computer with Oculus's folder and Node:

```
npm run bag:check -- the-bag.tar
```

It works on a `.tar` file or an unpacked folder, on bags other programs made too, and needs no database. Join a bag downloaded in parts first.

## Off-site copies

**System settings › Preservation › Off-site copies** copies every original to storage your organization has somewhere else: Backblaze B2, Wasabi, Amazon S3 or any other S3-compatible service. It is off until a system manager turns it on.

1. Open an account with the service and make a private bucket.
2. Make an access key that may read, write, list and delete in that bucket only.
3. Enter the address (the service's, then the bucket, then a folder if you like), the region, the key's ID and its secret. The secret is kept encrypted with the server's secret key and never shown again.
4. Press **Check the storage**, check **Copy every file to this storage** and save.

- The background job sends files a few at a time, the smallest first. A large file goes in parts, over as many runs as it needs.
- Each copy is checked as it arrives, and noted in the file's preservation history. After 90 days the storage is asked about it again; a copy that is gone is sent again.
- **Nothing is deleted there by itself.** Withdrawing a record or removing a file here leaves its copy. The screen lists what is kept only off-site, and a system manager can delete it.
- A file the virus scan found infected, or whose copy here failed its fixity check, isn't sent.
- Finished bags are sent too if you check that. They stay there after the 14 days they are kept here.
- To get files back, copy the organization's folder from the bucket into the files folder: the layout is the same.
- After restoring Oculus on another server, the storage says it belongs to another copy of Oculus. Check the box the screen then shows, once the old server is no longer used.

This is apart from the server's second storage location (`OCULUS_SECOND_COPY_DIR` or `OCULUS_SECOND_COPY_BUCKET`), which whoever runs the server sets for every organization on it, and which lets go of a file after it is purged here.

## Preservation settings on one page

**System settings › Preservation › Preservation settings** holds, for system managers:

- **The schedule,** for the whole server: within how many days every stored file is checked again (30 to 365; 90 unless you change it), and how hard the background job works on files still to do and on copies elsewhere (slow, normal or fast).
- **The background job's lines.** On shared hosting nothing happens until the host runs them. The page shows each line as this server needs it, to paste into Site Tools › Devs › Cron Jobs on SiteGround, and whether it has run lately. A server that stays running needs none.
- **Where copies are kept,** with links to the second storage location and off-site copies.
- **What each format counts as, and the copies made of it,** the same list as on File formats.

## Storage health

**System settings › Preservation › Storage health** puts every stored file on one screen: how many good copies it has, whether its check failed or is late, whether its format is at risk, whether it is off-site, and whether it was ever scanned for viruses. Choose a number to see the files behind it, with their records.

## When a file fails its check

Oculus reads every stored file again within 90 days, or the days you chose. When it finds one changed, missing or unreadable:

- **A message stands at the top of every admin screen** for system managers until one of them opens **System settings › Preservation › Fixity checks** and presses **I've looked at these**. The files stay listed there until they check right.
- **Each system manager is emailed once about each failure,** with the file, its record and when it last checked good. Everything found at about the same time comes in one email. A record with a restricted title isn't named.
- If email isn't set up on the server, the message says nobody was emailed.

Oculus never repairs a file by itself. The Fixity checks screen can put a damaged copy back from the server's second storage location, when that copy is good. Otherwise use a backup from before the last good check, or the off-site copy.

## Formats at risk, and checking copies

**File formats at risk.** **System settings › File formats** counts your stored files by format and says which formats are at risk (few programs will open them in years to come). Below the counts:

- **Files at risk or not identified** lists every such file with its record, and saves the whole list as a CSV, so you know what to convert or replace first.
- **What each format counts as** holds Oculus's own starting list, with the reason for each class. A system manager can change a format's class and say why, and can go back to Oculus's at any time. It changes no file.

**Copies to keep and to look at.** By itself Oculus makes one kind of copy: a plain TIFF of an image whose format is at risk. In **What each format counts as**, **Copies** changes that for a format:

- a **preservation copy** to keep: a TIFF of a picture, or a PDF/A of a PDF or an office document;
- an **access copy**, smaller, to look at or send: JPEG or WebP, at most 2,400 pixels a side.

The background job makes them a few at a time, never while someone uploads. The original never changes. Each copy is on the file's **History**, with the program that made it, its version and the copy's checksum. A TIFF isn't made when it would lose something, such as 16-bit color. Oculus keeps a PDF/A only if the file says it is one, but it doesn't check every rule of PDF/A. Some copies need a program on the server; name its full path in `oculus.env`:

| Setting | Program | Makes |
| --- | --- | --- |
| `OCULUS_GHOSTSCRIPT` | Ghostscript | PDF/A from PDFs |
| `OCULUS_LIBREOFFICE` | LibreOffice (`soffice`) | PDF/A from Word, Excel, PowerPoint, OpenDocument and RTF files |
| `OCULUS_CWEBP` | cwebp (part of WebP) | WebP access copies |

**Checking the TIFFs.** If JHOVE, a program that knows the TIFF standard, is on the server, name its full path as `OCULUS_JHOVE` in `oculus.env`. The background job then checks each preservation TIFF Oculus makes, and those it made before. What JHOVE said is on the file's **History**, and a TIFF it calls not valid goes on the Problems list. JHOVE needs Java.

**Technical details.** The background job reads each file's technical details: an image's size, color and bit depth, a PDF's page count, a recording's length and codecs, and what a camera, scanner or person wrote inside the file (EXIF, IPTC and XMP). See them on a file's **History**. Files added before this are read a few at a time until all are done. Nothing has to be installed. If the server has these programs, name their full paths in `oculus.env` and Oculus asks them too:

| Setting | Program | Adds |
| --- | --- | --- |
| `OCULUS_EXIFTOOL` | ExifTool | more of what is written inside images and PDFs |
| `OCULUS_FFPROBE` | ffprobe (part of FFmpeg) | more recording formats, frame rates and exact lengths |
| `OCULUS_GHOSTSCRIPT` | Ghostscript | page counts of PDFs Oculus can't read itself |

Oculus also re-reads stored files in the background and compares them with their checksums (**System settings › Fixity**). As well as that:

- Keep full backups, at least one away from the server, and test a restore ([Backups and restoring](backups-and-restoring.md)).
- Once a year compare a copy of the files folder against the live one with your own tools (for example, a checksum listing of each folder, compared). Any difference in a file's content is a problem to look into before the next backup replaces the good copy.
- Use a file system or storage service that checks and repairs its own data (a RAID with scrubbing, ZFS, or a host's managed storage).

## Page text

**System settings › Files › Page text** shows how much of the words on scanned pages and in PDFs has been read by machine: read, waiting, not read yet, and stopped, with why.

A file is read soon after it is added. Files added before Oculus could read pages, or whose reading stopped, wait until someone asks. **Read the text of every file not read yet** asks for all of them, on every site or one. It says first how many files that is and about how long the background job needs. Check **Also try the files that stopped again** after something changed that could help, such as a new language installed on the server.

To stop reading by machine, uncheck **Read the words on scanned pages and in PDFs** and press **Save**. Files added meanwhile wait their turn, and text already read stays and can still be searched. Check it again to go on. If the server's settings file has `OCULUS_OCR=off`, reading stays off whatever is chosen here, and the page says so.

- The background job reads a few files at a time, so the server stays quick. A page someone adds or asks for by itself is read before the rest.
- A page a person has written or checked is never changed.
- A file a virus scan hasn't found clean is left out until it has.
- Each request is in the change log. One press asks for at most 20,000 files; press again for more.
