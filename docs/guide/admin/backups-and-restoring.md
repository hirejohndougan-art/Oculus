# Backups and restoring them (for whoever runs the server)

The staff guide's [Backups](../staff/backups.md) page explains the admin's Backups tab: making backups on a schedule, downloading them and the 3-2-1 habit. This page is the server side: what to set so backups run, how to make one by hand, and every step of a restore.

## What to back up

| What | Backed up by | Note |
|---|---|---|
| The database | A database backup (`.oculus-backup`) | Every record, version, account, role, donor, deed detail and setting. |
| The files | A full backup (`.oculus-full.tar`), or your own copy of the files folder | Originals, deed scans, logos, thumbnails. The cache folder (`cache/`) need not be kept. |
| The secret key | You, by hand | A backup never holds it. Without it two-step sign-in can't be opened. Keep a copy away from the server. |
| Your settings | You, by hand | A backup's `settings.txt` lists the server's settings with passwords and keys left out. |

A backup holds every private record and person's account. Treat each copy like the donor files in a locked cabinet.

## Making them run on their own

Scheduled backups need a connection that can read every table (the owner's) and a place to keep them. The simplest way, on any server: a system manager enters the owner's user name and password once under **Database password** in System settings › Backups. Oculus checks them against the database and keeps them sealed with the server's secret key (D-1509), in the update job's private folder, or in `~/.oculus-owner/` where updates don't come by git. Or set them on the server, which then comes first: set `OCULUS_BACKUP_DATABASE_URL` (or `OCULUS_UPDATE_MIGRATE_DATABASE_URL`) and, if you don't want `~/oculus-backups`, `OCULUS_BACKUP_DIR`: [Settings, Scheduled backups](settings.md#scheduled-backups). A system manager then chooses the schedule in System settings › Backups. Backups need `pg_dump` as new as the database server.

While a full backup is being made or paused, the folder holds its unfinished file (`.oculus-full-….partial`) and a list of what is in it (`.journal`). Leave both: a backup that was paused, or that the host ended, carries on from them. Oculus deletes them when the backup is finished or stopped.

Keep each install's backup folder to itself: two installs sharing a folder would delete each other's backups, so the second is refused.

## Making one by hand

On the server, with `OCULUS_DATABASE_URL` set to the owner's connection:

- `npm run db:backup -- oculus-2026-12-14.oculus-backup` makes a database backup into a new file. It never overwrites.
- Schedulers should build once (`npm run build`) and run `node packages/db/dist/backup-cli.js backup <file>` directly.

A full backup is made from the admin's Backups tab (it needs the files folder and the running server).

## Restoring: every step

Restoring replaces everything with what the backup holds. Anything changed since it was made is undone, and everyone is signed out. Do it on the server, never from the admin. Practice on a spare database before you need it.

1. **Stop Oculus** (or the one-request front) so nobody writes while you restore.
2. **Gather the pieces**: every part of the backup (a backup downloaded in parts has several; name any one and the rest are joined), your copy of the secret key and your settings.
3. **Make an empty database** for it, owned by a plain role (no superuser). Set `OCULUS_DATABASE_URL` to it. A restore refuses a database that isn't empty.
   - **On SiteGround** (or another host that owns the schema `public`), make a new database in Site Tools and link the database user Oculus's owner uses to it, and only to it: unlink it from the old database (the restoring user may have nothing on another database). Set `OCULUS_HOST_MANAGED_SCHEMA=on` for the restore, as for setup. The restore then accepts that `public` is the host's, and still refuses anything else in the database.
4. **Restore** (with `pg_restore` of the server's own version; if the one installed can't restore into this server, Oculus says which to install and touches nothing):
   - A full backup: `npm run restore -- --files-into /path/to/an/empty/files-folder oculus-full-….oculus-full.tar`
   - A database backup: `npm run restore -- oculus-….oculus-backup`, or `npm run db:restore -- <file>`.
   - `--database-only` restores the database of a full backup and no files.
   Oculus checks the whole backup first: every file against the checksum the backup lists, and every original against its own name. If the backup was damaged since it was made, it stops and changes nothing. An original that was damaged already on the server when it was backed up is put back as it was, and the command says how many there were. If a restore is interrupted, the next one says so and tells you to start again in a fresh empty database.
5. **Point Oculus at the restored copy**: `OCULUS_DATABASE_URL` as the writer (run `grant-cli` as the owner first to give the writer its rights: [PostgreSQL setup](postgresql.md)), `OCULUS_FILES_DIR` at the restored files folder, the secret key, and every setting the backup's `settings.txt` marks "left out".
6. **Make the files folder the database's own.** After a full backup there is nothing to do: the restore ties the folder to the database. If you put back only the database and point it at a folder you kept yourself, run `npm run files:adopt`. It gives the folder a new lease and sets a time before which no file event counts for a later clean-up. It deletes nothing. It is refused while the folder was used in the last three hours, in case another database is still using it.
7. **Clear copies kept by the web server**: on shared hosting delete `public_html/oculus-cache` (copies made before the restore may show withdrawn records).
8. **Start Oculus, sign in, and check** People and a few records you know. Run `npm run holds -- --dry-run` to see what access restrictions would change.

If the restored install is a copy (a staging site), give it its own secret key and its own files folder, and don't let it send real email.

## Test your backups

A backup you have never restored is a hope. Twice a year restore the newest one into a spare database on another machine, sign in, and open a record with a file. Keep notes of how long it took.
