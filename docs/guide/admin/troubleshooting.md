# Troubleshooting

Start with the two places Oculus reports on itself, then find your symptom below.

- **System settings › Health** (system managers), with "Check my setup", what the server lets Oculus do, and the Problems list on one page. The Problems list shows what Oculus finds wrong in itself, with what to do. **Run the checks** tries each thing the host must allow, for real, and says what is in use and what to fix.
- **`npm run host:check`** on the server does the same from the command line. It never prints a setting's value and changes nothing. On shared hosting add `--one-request` as `deploy/siteground/README.md` shows.
- **On shared hosting,** `node ~/oculus-app/packages/api/dist/server-check-cli.js` says what is left to set up there and how, changing nothing ([Checking the server's set-up](../../SERVER-CHECK.md)).

Never paste a database URL, a secret key or a password into a message asking for help. Logs and the host check leave them out on purpose; check what you copy.

## The server won't start

| What it says | Why | What to do |
|---|---|---|
| It refuses to start as the owner or a superuser | `OCULUS_DATABASE_URL` is the wrong role | Use the writer's URL ([PostgreSQL setup](postgresql.md)). |
| A setting is missing or malformed | `OCULUS_ORIGINS`, `OCULUS_ADMIN_ORIGIN`, `OCULUS_SECRET_KEY`, `OCULUS_FILES_DIR` or the client address and mail settings | The refusal names it. See [Settings](settings.md). |
| The files folder is refused | It is empty but the database has used a folder before, or it holds another database's files | Set `OCULUS_FILES_DIR` to the folder the database used, or restore it from backup. |
| The writer can create objects | A host gave it rights Oculus won't accept by default | See the host notes in [PostgreSQL setup](postgresql.md). |
| It starts but a database update is waiting | The code is newer than the database | Install the update with the owner's role: [Updating](updates.md). |

## Nobody can sign in

- **Two-step codes are refused**: the phone's clock is wrong, or the secret key changed. Check the clock first. If the key was lost, see [the secret key](settings.md#the-secret-key); on one computer, `docs/DESKTOP.md` has the reset.
- **A password is forgotten**: a system manager sends a reset link from People (needs email working). On one computer, `npm run desktop:password`.
- **Too many tries**: sign-in has waits that grow with failures; wait, then try once. [Limits people can meet](settings.md#limits-people-can-meet) lists them.
- **No email arrives**: check the mail settings, then the spam folder, then the Problems list's mail line.

## The site is slow, or "busy"

- On shared hosting every request starts Oculus anew (about a second); about six run at once, the rest wait up to 25 seconds, then "Oculus is busy". If a host offers an always-running Node.js app, use it: `deploy/siteground/README.md`, "The always-running app".
- "fork: Resource temporarily unavailable" means the account ran out of processes (about 80 on SiteGround). Over SSH `kill -TERM -1` stops everything the account runs; the site starts again with the next request.
- A large collection's first printable PDF takes a second or two to draw; later ones are kept.

## Uploads fail

- The file is larger than Oculus's limit or the host's (PHP's `post_max_size` on shared hosting, which doesn't limit files added to records: those are sent in pieces); System settings › Health shows the smaller one.
- The disk is short of space: uploads are refused when they would leave less free than the floor (5% or 2 GiB, whichever is smaller).
- The virus scanner can't be reached, or the file is infected: [Virus scanning](scanning.md).

## Public pages are wrong

- **A record that should be hidden shows, or a published one doesn't**: access restrictions and unsigned deeds hold records back. Run `npm run holds -- --dry-run` to see what it would change, then without `--dry-run`. Schedule it daily.
- **Old pictures or styles on shared hosting**: delete `public_html/oculus-cache` (copies are made again as needed).
- **A public address gives 404**: it must be in `OCULUS_ORIGINS` and mapped to a site ([Sites](sites.md)), with the public reader role set up.

## Backups fail

- "No connection for backups": set `OCULUS_BACKUP_DATABASE_URL` or `OCULUS_UPDATE_MIGRATE_DATABASE_URL`. "Tools too old": install `pg_dump` at least as new as the database server, or set `PG_BIN`.
- "Restore refused (tools_too_new)": the server is older than PostgreSQL 17 and only newer tools are installed. Nothing was restored. Install the server's own version of the client tools (the message names the package), or set `PG_BIN` to their folder, and restore again. If it says the backup was made by a newer `pg_dump`, restore into PostgreSQL 17 or newer instead. See [Backups and restoring](backups-and-restoring.md).
- "folder_shared": two installs use one backup folder; give each its own.
- A backup that started late appears on the Problems list: the background job didn't run (cron stopped, or the host cut it off).

## A restore fails

Read what it says: it checks everything before changing anything, and it says "damaged" for a file that doesn't match its checksum. A restore interrupted halfway needs a fresh empty database. Everything is in [Backups and restoring](backups-and-restoring.md).

## Still stuck

Run `npm run host:check`, copy its output (it has no secrets), note the version (System settings › Updates) and what you did just before, and ask in the project's issue tracker or the channel your organization uses. A security problem goes to the maintainer privately, not in a public issue.
