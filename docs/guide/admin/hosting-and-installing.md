# Hosting needs and installing Oculus

For whoever sets Oculus up. It is written for someone who can use a terminal and edit a settings file. Every command here was taken from the project's own scripts and notes; where a longer recipe exists, this page says which file has it.

Oculus is not in use anywhere yet (December 2026). Don't put real collections on an install until the project's full review is done (see the README's status line).

## What Oculus needs

| Need | What | Notes |
|---|---|---|
| Node.js | version 22 or newer (26 is the project's own) | Oculus is a Node.js server. |
| PostgreSQL | version 15 or newer | One database per install. See [PostgreSQL setup](postgresql.md). |
| A folder for files | any folder the server account may write to | Uploaded originals, scans and thumbnails live here, not in the database. One folder per database. |
| Web address and HTTPS | at least one address for the admin | Staff sign-in needs HTTPS everywhere except `localhost`. |
| Email (SMTP) | an outgoing mail server | For invitations, password resets and emailed codes. See [Email](settings.md#email). |
| A scheduler | cron, or a service that runs a command every few minutes | Runs the background jobs (backups, update checks, clean-ups). Not needed on one computer. |
| A virus scanner (optional) | ClamAV's `clamd` | Not available on shared hosting. See [Virus scanning](scanning.md). |
| `pg_dump`, `pg_restore`, `psql` | the database server's own version, or newer (on a server older than 17: not 17 or newer) | For backups and restores. |

How much room it takes: a small society's catalog is small. The files folder is what grows: plan for every original, its thumbnails and its zoom images, plus space for a full backup of everything.

## Three ways to run it

| | One computer | Shared hosting | Your own server |
|---|---|---|---|
| For | One person or one reading-room computer; nothing on the internet | A host like SiteGround that won't let programs listen on a port | A virtual private server, a dedicated machine or a container |
| How Oculus runs | In its own window, started by double-click | One request at a time: a PHP file starts Node for each web request (`one-request mode`), or an always-running Node.js app where the host allows it | One long-running Node process behind a web server |
| Public sites | On this computer only | Yes, at their own address or at a path | Yes |
| Virus scanning | No | No | Yes, with `clamd` |
| Guide | [docs/DESKTOP.md](../../DESKTOP.md) | [deploy/siteground/README.md](../../../deploy/siteground/README.md) and [docs/SHARED-HOSTING.md](../../SHARED-HOSTING.md) | This page, below |

Oculus must install and run on shared hosting with no extra setup beyond what those files ask: that is a standing rule of the project (D-004 and the shared-hosting rule in `docs/AUTOPILOT.md`). Shared hosting is slower and has limits (about 80 processes for an account on SiteGround, a smaller upload size, no virus scanner); `docs/SHARED-HOSTING.md` lists them with their costs.

In one-request mode the server starts afresh for each page, from one bundled file (`cgi.bundle.js`, which the build writes beside the server's other files in packages/api/dist), so how fast that file loads is most of what a visitor waits for. Every change to Oculus is checked against limits on that load time and on the file's size before it is released. If the bundle is missing or can't run on a host, Oculus uses its separate files instead: slower, but nothing else changes.

## Installing on a server you run

These are the steps the project's commands support. They are not yet tested on every kind of server (a plain Ubuntu server, Docker and a second shared host are still to be installed and checked: roadmap T-197).

1. **Install the needs above.** Node.js 22 or newer and PostgreSQL 15 or newer, with the client tools.
2. **Get Oculus** from `https://github.com/hirejohndougan-art/Oculus` and build it: `git clone …`, then in the folder `npm ci` and `npm run build`.
3. **Make the database and its roles**, as [PostgreSQL setup](postgresql.md) says: an owner role, a writer role and, for public sites, a public reader role.
4. **Run the first setup**: `OCULUS_DATABASE_URL=<the owner's URL> npm run setup`. It applies the migrations and asks for the organization, the first site, the first system manager's name and email, the time zone and a password. It refuses a database that holds anything Oculus didn't make.
5. **Give the writer its rights**: `node packages/db/dist/grant-cli.js <writer role>`, as the owner, and for public sites `node packages/db/dist/grant-cli.js --reader <reader role>`.
6. **Write the server's settings** (the table in [Settings](settings.md#the-settings-every-server-needs)). Keep the file readable by the server account alone, and out of any web folder. At least: `OCULUS_DATABASE_URL` (the writer's), `OCULUS_ORIGINS`, `OCULUS_ADMIN_ORIGIN`, `OCULUS_SECRET_KEY`, `OCULUS_FILES_DIR`, the client-address setting and the mail settings. Back up the secret key now: [the secret key](settings.md#the-secret-key).
7. **Start it**: `npm run admin`. It listens on `127.0.0.1:3000` unless `OCULUS_HOST` and `OCULUS_PORT` say otherwise. Put a web server or proxy in front of it that serves HTTPS, and tell Oculus how to find each visitor's address (`OCULUS_TRUSTED_PROXY`). Run it under a service manager (systemd, a container's restart policy) so it starts again after a crash or a restart.
8. **Schedule the background jobs.** The server runs its own timers while it is up; on a host where it is only up when asked (shared hosting) cron runs them: see the deploy notes. Also run `npm run holds` once a day, soon after midnight in your time zone: it applies access restrictions and unsigned deeds to the public site.
9. **Sign in** as the system manager and set up two-step sign-in (an authenticator app or emailed codes). Then check System settings › Health and the Problems list; every line should be OK or say what to fix.

## Checking what a host allows

`npm run host:check` tries each thing Oculus uses for real (threads, child processes, writing to the files folder, outgoing mail, the database's rights) and prints, for every feature, whether it is OK, using a fallback, a warning or a stop, with a plain fix. It never prints a setting's value and changes nothing. System managers see the same under System settings › Problems › Run the checks. On shared hosting run it the way `deploy/siteground/README.md` shows (`--one-request`). Run it after installing and whenever something stops working.

## Where everything lives

| What | Where |
|---|---|
| Records, people, settings, history | The PostgreSQL database |
| Originals, scans, thumbnails, zoom images | The files folder (`OCULUS_FILES_DIR`) |
| What imports read (Omeka S, newspaper batches) | Beside the files folder, with `-imports` after its name, unless `OCULUS_OMEKA_DIR` or `OCULUS_NEWSPAPER_DIR` says otherwise; holds the saved Omeka mapping, so keep it until an import is finished |
| Cached finding aid PDFs | `cache/finding-aid-pdf` under the files folder; safe to delete, made again as needed |
| Backups | `OCULUS_BACKUP_DIR` (default `~/oculus-backups`), outside the files folder and every web folder |
| A second copy of every file | `OCULUS_SECOND_COPY_DIR`: an empty folder on another disk, share or mounted bucket (D-549); warned about until set |
| The secret key | `OCULUS_SECRET_KEY` (or a key file on the desktop version): keep a copy away from the server |
| Settings | Environment variables, or one file such as `~/oculus.env` on shared hosting |

Back up all of these, not only the database: [Backups and restoring](backups-and-restoring.md).
