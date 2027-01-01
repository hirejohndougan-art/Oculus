# Backups: keeping copies, and putting one back

For system managers. A backup is a copy of everything Oculus holds, so that a broken server, a mistake or a lost hosting account doesn't lose your collection's records.

## What a backup holds

- **A database backup** holds every record, every version of it, people's accounts, roles, donors, deeds' details and the settings you made in Oculus. It doesn't hold the files themselves (photos, scans, PDFs).
- **A full backup** holds the database and every stored file: originals, deed scans, logos, thumbnails and zoom images, and the server's settings with every password and secret key left out. Once the collection's files are in, it can be many gigabytes. It leaves out files removed from records and waiting in the trash for the clean-up: after a restore, those can't be put back.

Every backup holds every private record, donor detail and person's account. Treat a downloaded backup like the donor files in a locked cabinet: keep it private, and never email it or put it in a shared folder.

## Making backups on a schedule

The first time, the **Database password** part of the page asks for the database owner's user name and password, which whoever set up the server has. Oculus checks them first and keeps them sealed on the server. If they are already saved for updates, press **Use the saved password for backups**. You can stop it there at any time.

In **System settings › Backups**:

1. Check **Make backups on a schedule**, and choose every day or every week, the time and your time zone (such as `America/Chicago`).
2. Choose **What to back up**. It starts on everything: the database and every file. A full backup is refused when the server's disk would run short; **Work out its size now** says how big one would be and whether it fits. On shared hosting your account's storage quota may be smaller than the disk's free space: check your plan's quota too (on SiteGround, Site Tools › Statistics).
3. Choose how many backups to keep. When a new one is made, the oldest of the same kind beyond that number is deleted from the server (database backups and full backups are counted separately).
4. **Save the schedule**. Oculus asks for your password and a two-step code first.

The server's background job makes each backup (on shared hosting, the cron job your host runs every few minutes), so it may start a few minutes after the time you chose. **Back up now** asks for one at the next run. **Latest backups** shows each one and how it ended; a backup that failed, or one that started more than two hours late because the background job didn't run, also appears on the **Problems** list.

## Watching, pausing and stopping a backup

While a backup is being made, the tab shows what it is doing and how far it is, and brings itself up to date every few seconds. You can leave the page: the backup keeps going.

- **How far it is.** The database is copied first. How long that takes isn't known beforehand, so the tab says how much is copied so far. Then come the files of a full backup, with a bar, the number of files and the size.
- **Pause** puts a full backup aside within seconds, or once the database is copied. **Resume** carries on from the last whole file, when the background job next runs (usually within a few minutes). A paused backup takes up disk space and no other backup starts meanwhile, so it ends by itself after 24 hours. A database backup can't be paused, only stopped.
- **Stop** ends the backup and deletes what it has made so far. Backups you already have are kept. A scheduled one that you stop isn't started again until its next time.
- **Cancel it**, beside a backup asked for that is still waiting, takes the request back.

If the server restarts, or the host ends the background job, while a full backup is being made, it carries on by itself from the last whole file at a later run.

If the tab says no connection for backups is set (this server can't keep the password itself), or the server's PostgreSQL tools are too old, Oculus can't make backups on this server yet: whoever looks after the server can fix the first (see the admin guide), and until then keep your host's own backups (on SiteGround: Site Tools › Security › Backups).

## Downloading a backup

Next to each backup in **Latest backups**, **Download** asks for your password and a two-step code, then gives a link that:

- works in your browser only (it is useless to anyone you might pass it to);
- must be started within 15 minutes, and then works for 6 hours, long enough for a large backup over a slow connection;
- downloads the backup in parts (smaller on shared hosting, up to 128 MB elsewhere), so a host's memory and time limits don't cut off a large one. Download every part into the same folder. A part that stops halfway can be downloaded again, up to three times; after that, make a new link. The backups list says how many parts each backup is before you make its link. **Download all N parts** fetches them one after another in this browser: where the browser allows it (Chrome, Edge) you pick a folder once and every part is saved there; elsewhere each part is saved as a download (the browser may ask once to allow several). Keep the page open until it says all are saved; if it stops, **Carry on from part N** picks up where it stopped. Each part's own link is still listed, under **Or one part at a time**.

Every link made and every download is in the change log (People › Audit trail).

## Keep copies somewhere other than the server

A backup that only lives on the server is lost with the server. Keep at least one copy elsewhere, and ideally follow the "3-2-1" habit archivists use: **three** copies, on **two** kinds of storage, **one** of them away from the building.

- **Download a backup regularly**, for example a full backup once a month and a database backup once a week, on a day you will remember.
- **Keep it on an encrypted drive or in encrypted storage** you control: a USB drive with BitLocker (Windows) or FileVault (Mac), or a cloud folder only your organization can open. A backup holds donors' details and people's accounts.
- **Keep one copy off-site**: a drive kept by a board member at home, or your organization's own cloud storage, not just the office.
- **Label each copy** with its date, and keep the older ones for a while: a mistake noticed late may only be undone from an older backup.
- **Check now and then that a copy opens**: a full backup is an ordinary `.tar` file that any computer can list, and `npm run restore` checks every file in it before it changes anything.

## Putting a backup back

Restoring replaces everything with what the backup holds: anything changed since it was made is undone, and everyone is signed out. It is done on the server, usually by whoever installed Oculus, never from the admin.

1. Copy the backup (every part, if it was downloaded in parts) to the server.
2. Make an **empty** database for it, owned by a plain role, as the admin guide's restore steps say, and set `OCULUS_DATABASE_URL` to it.
3. Run, for a full backup:

   ```
   npm run restore -- --files-into /path/to/an/empty/files-folder oculus-full-….oculus-full.tar
   ```

   For a database backup, leave out `--files-into`. For a backup in parts, name any one part: the parts are joined first, and every part must be there.

4. Oculus checks the whole backup first: every file against the checksum the backup lists, and every original against its own name. If anything was damaged or changed, it stops and changes nothing. Then it restores the database, checks it, and writes the stored files into the empty folder.
5. Set `OCULUS_FILES_DIR` to that folder, set again the settings the backup's `settings.txt` marks "left out" (passwords and keys are never in a backup), and start Oculus. Then check **People** before people sign in again.
