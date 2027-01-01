# Settings, limits and security

<!-- Written from main on 2026-11-30 (U-012a). Each setting was checked against the code that reads it; where this page and the code disagree, the code is right and this page needs fixing. Public sites (`OCULUS_PUBLIC_SITES`) are read by the server on main, but their pages were still being merged when this was written. -->

Oculus is configured with **environment settings**: names that start with `OCULUS_`, given to the server when it starts. How you set them depends on the host (a control panel's "environment variables" page, a systemd unit, a `.env` file your process manager reads). This page lists every one.

How to read the tables: **Needed** says whether the server starts without it. "Production" means every run where `NODE_ENV` is not `development` or `test`; leaving `NODE_ENV` unset counts as production, so a real install gets the strict checks without doing anything.

The desktop version (one computer, `npm run desktop`) sets most of these itself. See [the desktop version](#the-desktop-version) at the end and `docs/DESKTOP.md`.

## The settings every server needs

| Setting | Needed | What it is |
|---|---|---|
| `OCULUS_DATABASE_URL` | always | The PostgreSQL address the server connects with, as a `postgresql://` URL. For the server (`npm run admin`) it must be the plain **writer** role, never the owner or a superuser: the server refuses to start as either, or as a writer that is missing a permission. |
| `OCULUS_ORIGINS` | always | Every web address this server answers for, separated by commas: the admin's and each public site's. Each is a bare origin such as `https://admin.example.org` (no path, no trailing slash). Only `https`, except `http://localhost`, `http://127.0.0.1` and `http://[::1]`. |
| `OCULUS_ADMIN_ORIGIN` | in production | The admin's own address. It must also be in `OCULUS_ORIGINS`. Links in emails are built from it. |
| `OCULUS_SECRET_KEY` | always | The key that seals two-step sign-in secrets in the database. See [the secret key](#the-secret-key). |
| `OCULUS_FILES_DIR` | always | The folder uploaded files are kept in: an absolute path to a folder that exists and that the server may write to. Use one folder per database. A folder that is not empty and belongs to another database is refused. |
| `OCULUS_TRUSTED_PROXY` or `OCULUS_CLIENT_ADDRESS` | one of them, in production | How the server learns each visitor's address. See [the client address](#the-client-address). |
| `OCULUS_SMTP_HOST` and `OCULUS_MAIL_FROM` | in production | The mail server and the sender's address, for invitations and password resets. See [email](#email). |

Three more that are not required:

| Setting | Default | What it is |
|---|---|---|
| `OCULUS_PORT` | 3000 | The port the server listens on (1 to 65535). |
| `OCULUS_HOST` | 127.0.0.1 | The address it listens on. The default takes connections from this machine only, which is right behind a proxy on the same machine. |
| `OCULUS_OMEKA_DIR` | `omeka` in `<files folder>-imports` | Where the import from Omeka S keeps what it reads: an absolute path outside the files folder and every web folder. Oculus makes the default itself, beside the files folder. Set it only to use another disk: a large archive needs several gigabytes. |
| `OCULUS_NEWSPAPER_DIR` | `newspapers` in `<files folder>-imports` | The same for newspaper batches. Copy each batch into a folder of its own, in the folder named with your organization's ID there (Oculus makes it when the import screen is first opened). |
| `OCULUS_AUTHORITY_LOOKUPS` | off | `on` lets the record editor look up names, subjects and genres in the Library of Congress's authority files and Wikidata. It also turns on **Look up this book**, which asks Open Library (`openlibrary.org`) or the Library of Congress's catalog (`lx2.loc.gov`). The server then sends only the words a person types to the place asked, over HTTPS (`id.loc.gov` and `www.wikidata.org` for names); nothing about the record goes with them, but the words themselves (a donor's name, say) do. A host that blocks outgoing connections just shows "paste the URI" instead. |
| `OCULUS_SYNC_HOSTS` | (none) | The other Oculus installs this one may sync with: their host names (or `host:port`), separated by commas, for example `archive.example.org`. A sync link set up by a system manager (System settings, People and access, Sync links) runs only while its host is listed here; with nothing listed, no sync reaches anywhere. Requests go over HTTPS to public addresses only, with a time and size limit, from the background job. |
| `OCULUS_ARCHIVEMATICA_HOSTS` | (none) | The Archivematica servers (Dashboard and Storage Service) bags may be sent to: host names (or `host:port`), separated by commas. With nothing listed, none is reached. |
| `OCULUS_ARCHIVEMATICA_PRIVATE` | `off` | `on`: an Archivematica on a private network may be reached too. |
| `OCULUS_ARCHIVEMATICA_TRANSFER_DIR` | (none) | The folder bags are copied into for Archivematica, which reads it through a transfer source location. It must exist, outside the web, files, backup and app folders. Fine for a server with one organization that uses Archivematica; with more than one, no bag is sent from it, because each Archivematica could read every organization's bags. |
| `OCULUS_ARCHIVEMATICA_TRANSFER_DIRS` | (none) | A folder of each organization's own instead: `<organization ID>=<folder>`, several separated by semicolons. Settings › Archivematica shows the organization's ID. The same rules apply to each folder, and none may be, hold or be inside another or the shared one. Point that organization's transfer source location at its folder. A bag asked for before the change still goes where it was asked for. |
| `OCULUS_OFFSITE_PRIVATE` | `off` | `on`: an organization's off-site storage (System settings, Preservation, Off-site copies) may be on a private network, or on this machine over plain HTTP. Off, only public `https://` addresses are reached. |
| `OCULUS_PORTAL_SITE` | (none) | One public site of this server (its ID, as in `OCULUS_PUBLIC_SITES`) that serves as a portal for every organization on the install: it searches the published records of the sites whose organizations put them in the portal (System settings), each result linking to the record on its own site and naming its organization and site. Oculus refuses to start if it names no public site. |

### Which database role each command uses

Oculus uses separate PostgreSQL roles so that the running server can't change its own tables' structure or read more than it should.

| Command | `OCULUS_DATABASE_URL` connects as |
|---|---|
| `npm run admin` (the server), `npm run holds`, `npm run files:purge`, `npm run files:adopt`, `npm run db:cleanup`, `npm run reseal-secrets` | the writer role |
| `npm run db:migrate`, `npm run setup` | the role that owns the tables |
| `npm run db:restore` | a plain role that owns the empty database being restored into |

`OCULUS_PUBLIC_DATABASE_URL` is a third role, the **public reader**, used only for the public sites. It is needed when `OCULUS_PUBLIC_SITES` is set, and must point at the same database as the writer.

Every command connects to a database on another machine only over TLS with a certificate it can verify.

## The secret key

`OCULUS_SECRET_KEY` is at least 32 random bytes, written as base64, base64url or hexadecimal (64 or more hex characters), at most 512 characters long. A key that is too short or too regular (fewer than 16 different byte values) is refused. One way to make one:

```
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
```

- **Keep it with the backups, but not in them.** A database restored without its key can't check anyone's two-step sign-in codes.
- **To change it:**
  1. Put the new key in `OCULUS_SECRET_KEY` and the old one in `OCULUS_SECRET_KEY_PREVIOUS`, so what the old key sealed can still be opened. Several old keys are separated by commas with **no spaces**: a space after a comma, or a comma at the end, is refused.
  2. Restart every Oculus server with both settings. A server still running with only the old key can't open what step 3 seals.
  3. Run `npm run reseal-secrets` (as the writer role, with the same two settings). It seals every two-step sign-in secret, the Claude keys, the sign-in providers' secrets (staff's and visitors'), the sync links' keys and the Archivematica keys again under the new key, then says either that the old key may now be removed, or that some set-ups are still under it (someone set one up while it ran, or a server still has the old key as its current one): restart that server and run it again.
  4. Only when it says so, take the old key out of `OCULUS_SECRET_KEY_PREVIOUS` everywhere and restart. Until then, the old key still opens what it sealed.

  If it reports set-ups that open with none of the keys given, those were sealed with a key it wasn't given. Add that key to `OCULUS_SECRET_KEY_PREVIOUS` and run it again if anyone still has it; otherwise those people sign in with a recovery code, or a system manager resets their two-step sign-in. A sign-in provider's secret, a sync link's key or an Archivematica key that opens with none of the keys is named in the report, which says how a system manager puts it back. On the desktop version the command is `npm run desktop:reseal-secrets` (see [DESKTOP.md](../../DESKTOP.md)).
- **If it leaks,** change it as above, run `npm run reseal-secrets` until it says the old key may be removed, remove it, then have everyone sign in again.

## The client address

Sign-in waits and request limits count per visitor address, so the server must know the real one.

- **Behind a proxy** (nginx, Apache, a host's front end): set `OCULUS_TRUSTED_PROXY` to the proxy's address. It takes addresses, ranges such as `10.0.0.0/8`, or the word `loopback` for a proxy on the same machine, separated by commas. A public range may be no wider than /16 (IPv4) or /32 (IPv6). Only then does Oculus believe the forwarded address the proxy sends.
- **Facing visitors directly:** set `OCULUS_CLIENT_ADDRESS=direct` (exactly that word).

In production the server refuses to start with neither. Without one of them every visitor would look like the proxy, and one person's wrong passwords would make everyone wait.

## Public sites

| Setting | What it is |
|---|---|
| `OCULUS_PUBLIC_SITES` | Which web address shows which site: `https://archive.example.org=<site id>`, several separated by commas. The site ID is the site's ID in Oculus (a lowercase UUID). Each address must be in `OCULUS_ORIGINS`, must not use the admin's host name, and may be listed once; two addresses may show the same site. Unset: no public sites. |
| `OCULUS_PUBLIC_DATABASE_URL` | The public reader role's connection (above). Required when `OCULUS_PUBLIC_SITES` or `OCULUS_PATH_SITES` is set. Give the role its rights with `node packages/db/dist/grant-cli.js --reader <role>`, as the owner. |
| `OCULUS_PATH_SITES` | Shared hosting only (`cgi.js`, D-230): sites at a path on the admin's own address instead of a host of their own, `archives=<site id>,cemetery=<site id>`, so `https://oculus.example.org/archives/` shows that site and staff keep `https://oculus.example.org/`. A name is lower-case letters and digits joined by hyphens, and can't be one Oculus uses itself (`api`, `sign-in`, `sites`, `settings`, `assets`, `records` and the like). Public pages then share the admin's address, which separate hosts avoid: see D-230 before choosing it. |
| `OCULUS_OAI_ADMIN_EMAIL` | Turns on OAI-PMH harvesting at `/oai` on the public sites, and is the contact address harvesters are shown. Unset: no OAI-PMH. Browse, search and "recent additions" work either way. |
| `OCULUS_OAI_KEEP_NAMES` | Site IDs, separated by commas. Only for a site that harvesters collected while it was at a path (`/archives/oai`) and that now has a web address of its own: its records keep the names harvesters already know (D-1485). Don't set it for a site that always had its own address: that would change its names. |
| `OCULUS_PUBLIC_DOWNLOADS_PER_ADDRESS` | How many files one address may be sent at the same time (1 to 256; default 8). Raise it if many visitors share one address, such as a reading room or a school. |

### Advanced design (in the admin, not a server setting)

Each site's **Advanced design** is set in the admin, not in the server's settings: a system manager turns it on in the site's **Site settings** (site managers see it but can't change it). Off, the default, the page builder offers only the theme's colors, sizes and spacing, and a page with a serious accessibility problem can't be published, which keeps the site in step with the ADA. On, the builder also takes custom colors, sizes and spacing within fixed limits and turns those problems into warnings that someone must check. It never allows HTML, CSS or scripts on public pages. Turning it on asks you to confirm; each change is in the audit trail. Turning it off keeps pages as they are, but a page holding a custom value can't be published until it is replaced. Staff guide: [the page builder](../staff/the-page-builder.md#accessibility-and-advanced-design).

## Email

Oculus sends invitations, password resets and notices by SMTP. In production it refuses to start without a mail server.

| Setting | Default | What it is |
|---|---|---|
| `OCULUS_SMTP_HOST` | none | The mail server's name or address. |
| `OCULUS_SMTP_PORT` | 587, or 465 with `implicit` | Its port. |
| `OCULUS_SMTP_TLS` | `starttls` | `starttls` (encryption is required, not optional), `implicit` (encrypted from the first byte), or `none`, which is allowed only for a mail server on this same machine. |
| `OCULUS_SMTP_USER` | none | The account name, if the server asks for one. Set it together with a password. |
| `OCULUS_SMTP_PASSWORD` or `OCULUS_SMTP_PASSWORD_FILE` | none | The password, or the path of a file that holds it (better: it stays out of the process list and the settings page). Not both. |
| `OCULUS_MAIL_FROM` | none | The address messages come from. Required with a mail server. |
| `OCULUS_MAIL_FROM_NAME` | Oculus | The name shown beside it (up to 100 characters). |

For trying things out only (`NODE_ENV=development`, no mail server): messages are not sent. `OCULUS_DEV_MAIL_DIR` writes each to a file in a folder you made, and `OCULUS_DEV_MAIL_SHOW_TOKENS=1` shows the links in them. Both are refused in production.

### Languages

Staff emails (invitations to someone who already has an account, password resets, codes, alerts and reminders) are written in the language the person chose under their name, **Language**; otherwise in English. A visitor's sign-in code is in the language of the page they asked on.

**Spanish is written but not yet offered.** Claude wrote it, and a fluent speaker has to read it first. To read it on screen, set `OCULUS_PUBLIC_DRAFT_LANGUAGES=on` on a **test install** (never a live one): each person can then choose Español for themselves, and public sites can offer it.

**To have someone translate or correct Oculus's words:** open System settings, People and access, **Languages**.

1. Choose the language and **Download** its file. Each entry has the English and a place for the translation. Send it to the person who knows the language.
2. When it comes back, choose it under **Check a file that came back**. The page shows each new or changed text beside the English, and why any was refused.
3. Check the texts you accept and **Download** them. Send that file to whoever builds Oculus: the texts arrive with a later update.

The file is read only in your browser. Nothing is sent, kept or changed by checking it.

## Uploaded files

| Setting | Default | What it is |
|---|---|---|
| `OCULUS_FILE_MAX_MIB` | 2048 (2 GiB) | The largest single file, in MiB. A record's larger files are sent in pieces of at most 16 MiB, so PHP's `post_max_size` on shared hosting doesn't limit them. It still limits what is sent in one request: deed scans, site images and imports. With virus scanning on, `OCULUS_CLAMD_STREAM_MAX_MIB` counts when it is smaller. **System settings › Health** shows both limits under **Upload size**. |
| `OCULUS_FILES_TOTAL_MAX_MIB` | 20480 (20 GiB) | The most one organization may store, in MiB. |
| `OCULUS_FILES_MIN_FREE_MIB` | 5% of the disk or 2 GiB, whichever is smaller | Uploads stop when the disk has less free space than this. |
| `OCULUS_DISK_LIMIT_GIB` | none | Your hosting plan's disk space, in GiB. Shared hosts show the whole server's free space, not your plan's, so set this and **System settings › Health** warns before your own space is full. |
| `OCULUS_FILES_AUTO_PURGE` | `off` | `on` frees the space of removed files by itself, one step every 25 hours (on shared hosting, from cron). Left off, a system manager does it from System settings ("Clean up removed files") or with `npm run files:purge`. |

Oculus never deletes a stored file on its own unless you turn that last setting on.

## Saved pages

On shared hosting, the web server keeps finished copies of the public pages, so visitors get them at once instead of waiting for Oculus to start. System settings › Health says how many are kept.

- A copy is thrown away as soon as anything is changed in Oculus, and after six hours at most (an hour for the home page, lists and the site's own pages). The first visitor after a change waits as before.
- People who are signed in, sites behind a password, searches, and pages with a form (such as Contact) never use one.
- **Clear saved pages** throws them all away now. Use it if a public page looks out of date, or after changing the database by hand.
- **Turn off** makes Oculus draw every page as it is asked for. `OCULUS_PAGE_COPIES=off` in the server's settings file does the same, whatever is chosen here.
- Visits to saved pages are still counted in the site's statistics, a little later.

## Virus scanning

Optional, and recommended wherever people outside the staff can send files. Oculus talks to a ClamAV daemon (`clamd`) that you install separately.

| Setting | Default | What it is |
|---|---|---|
| `OCULUS_CLAMD_SOCKET` | none | The daemon's Unix socket (an absolute path). Preferred: the folder's permissions decide who may connect. |
| `OCULUS_CLAMD_HOST` | none | Instead of a socket: the daemon's address, which must be this machine (`127.0.0.1` or `::1`), not a name. Not together with the socket. |
| `OCULUS_CLAMD_PORT` | 3310 | Its port, with `OCULUS_CLAMD_HOST`. |
| `OCULUS_CLAMD_TIMEOUT_SECONDS` | 120 | How long one scan may take (1 to 3600). |
| `OCULUS_CLAMD_STREAM_MAX_MIB` | 100 | The largest file the daemon takes (1 to 4095). Make it match clamd's own `StreamMaxLength`. While scanning is on, larger uploads are refused. |
| `OCULUS_CLAMD_CONCURRENCY` | 2 | How many files are scanned at once (1 to 16). |

With neither a socket nor a host there is no scanning: files are served unscanned, the admin says so, and in production the server writes a warning when it starts but keeps running.

## Updates from the admin

Leave these unset and updates are installed by hand. Set them to let a system manager upload a signed update in System settings.

| Setting | What it is |
|---|---|
| `OCULUS_UPDATE_DIR` | An absolute path to a folder for update packages. Unset: the feature is off. |
| `OCULUS_UPDATE_KEYS` | The public keys an update must be signed with, one to eight, each `ed25519:` followed by the key. An update signed by any other key is refused. Unset: the publisher's keys shipped in `packages/api/update-keys.txt` are used (S-150; none are listed until the publisher adds them, and then nothing is trusted). `none` trusts nothing even when that file lists keys. With an updates folder, one of the two must list keys. Once keys are listed, the server looks at the project's GitHub Releases about once a day; `OCULUS_UPDATE_SOURCE=off` stops that. |
| `OCULUS_UPDATE_RESTART` | `exit` makes the server stop after an install so that your process manager starts the new version; `none` (the default) leaves restarting to you. |
| `OCULUS_UPDATE_MIGRATE_DATABASE_URL` and `OCULUS_UPDATE_WRITER_ROLE` | Set both or neither. The table owner's connection and the writer role's name, used only when an update changes the database. Without them such an update is refused in the admin and must be installed with the command. |
| `OCULUS_UPDATE_BACKUP` | `skip` installs without taking a backup first. Leave it unset. |
| `OCULUS_OWNER_ROLE` | Shared hosting (`~/oculus.env`): the database owner's **user name**, never its password (S-263). The Updates tab fills it in when you install a database update; you can still change it there. Unset: you type it each time. A value that isn't a database user name is ignored. |

## Scheduled backups

The background job makes the backups a system manager sets up in System settings › Backups (T-130, D-284 to D-287; the staff guide's [Backups](../staff/backups.md) page explains the tab, downloading and restoring).

| Setting | What it is |
|---|---|
| `OCULUS_BACKUP_DATABASE_URL` | The table owner's connection, used only by the backup's own tools (pg_dump reads every table and sequence, which the writer role can't). Unset: `OCULUS_UPDATE_MIGRATE_DATABASE_URL` is used if set; with neither, backups use the owner's sign-in saved in System settings › Backups once a system manager turns that on (S-3750, D-1509), so a new server needs nothing typed here. Never the writer's URL. |
| `OCULUS_BACKUP_DIR` | Where backups are kept; default `~/oculus-backups` (the folder `update.sh` uses). An absolute path, outside `public_html` and every web folder, outside the files folder and Oculus's own folder, private to the account (made `0700`; refused if others can read it, or if it is a link). Give each install on an account (the live site, a staging copy) its own folder: the first install to use a folder marks it with a small `.oculus-backup-owner` file, and any other install that points at it is refused (`folder_shared`), because its clean-up would delete the other's backups. |
| `OCULUS_KEEP_UPDATE_BACKUPS` | Default 5. How many of the backups `update.sh` makes before an update it keeps, from 1 to 9999; after an update that finished it deletes its older ones. Never one made by hand, on a schedule, or before Oculus began keeping count. |
| `OCULUS_SECOND_COPY_DIR` | A second storage location (T-144b7, D-549): an empty folder on another disk, a mounted network share or a storage bucket the host mounts as a folder, private to the account. The background job copies every stored file there, checks those copies on the fixity cycle, and says on the Problems list which copy was found unchanged when one is damaged; it never repairs either. Oculus marks the folder with `.oculus-second-copy` and refuses it if it is another install's, holds other files, lost its mark while copies are recorded (a disk not mounted), or is an empty folder on the files folder's own disk (set `OCULUS_SECOND_COPY_SAME_DISK=on` if that is meant). To move it, move the folder with its mark. Until one is set, Health and the Problems list warn. |

Backups need `pg_dump` as new as the database server (D-271); the server's own version is used when it is installed. A full backup also needs free space for every stored file: the tab works out the size before it runs.

## The first setup command

`npm run setup` asks its questions at the keyboard. Four answers can be given ahead instead: `OCULUS_SETUP_ORGANIZATION`, `OCULUS_SETUP_SITE`, `OCULUS_SETUP_NAME` and `OCULUS_SETUP_EMAIL`. The first person's password is always typed (or piped in), never taken from a setting.

Setup refuses any database that has anything in it Oculus didn't make, or roles holding rights Oculus didn't give. Two settings tell it what to expect:

| Setting | What it is |
|---|---|
| `OCULUS_WRITER_ROLE` (and `OCULUS_PUBLIC_READER_ROLE`) | The writer (and public reader) role's name, when it already holds rights before setup: given by `npm run db:grant`, or by a shared host that grants every database user rights on `public`. |
| `OCULUS_HOST_MANAGED_SCHEMA` | `on` only on a shared host that owns the schema `public` itself and grants every database user rights on it (SiteGround does; you can't change it there). Setup then accepts that `public` belongs to the host and that the database's owner, the role running setup, the writer and the reader may use and create in it. It still refuses anything else: tables, functions or types in `public` owned by any other role, rights given to any other role, and anyone at all (`PUBLIC`) being allowed to create in `public`. `off` (the default) keeps the full check. Setup suggests it when this is the only reason it refused. `npm run restore` and `npm run db:restore` read it the same way, for restoring a backup on such a host. |

On such a host the writer is also allowed to create in the database and in `public`, and **by default the server refuses to start with it** (D-067): a writer that can create objects could plant one that the owner's next migration runs. The setup command and the server's refusal print the exact request for your host, which looks like `REVOKE CREATE ON DATABASE <database> FROM <writer>; REVOKE CREATE ON SCHEMA public FROM <writer>;`.

If the host won't run it (SiteGround won't), `OCULUS_ALLOW_HOST_WRITER_CREATE=on` (D-226), set for the server **and** for the owner's commands, accepts the writer's own CREATE on the database and on `public` (and, for public sites, the public reader's, D-230), and nothing more (CREATE through PUBLIC or on any other schema is still refused). In return the server refuses if the writer owns anything at all, and `npm run setup`, `npm run db:migrate`, `grant-cli` and updates refuse while anything in the database belongs to a role other than the owner, the database's owner or `public`'s owner (checked again just before each migration runs), and migrations never search a schema named after the owner. This is weaker than D-067: someone with the writer's access could still plant something in the moment between that check and a migration using it. The Problems page keeps listing the writer's CREATE as a reminder. See `deploy/siteground/README.md`.

## Shared hosting (one request at a time)

On a host that won't let Node listen on a port (SiteGround), the settings live in one file, `~/oculus.env`, read the same way by the web front (`index.php`) and by cron and commands run by hand (`node packages/api/dist/with-env.js ~/oculus.env -- <command>`). Write each value as `NAME='value'`: one pair of single quotes is removed and nothing else changes, so spaces and `# $ ! & @` are fine, but a value may not hold `'` or a line break. A password inside `OCULUS_DATABASE_URL` is still part of a URL, so write it percent-encoded (`@` as `%40`, `#` as `%23`, `/` as `%2F`, `%` as `%25`). Updates from GitHub there come from `deploy/siteground/update.sh` run by cron, following `main` (D-227), not from the settings below; an update with database changes waits until you run it with the owner's settings. The rest is in `deploy/siteground/README.md`.

## Limits people can meet

These are built in. No setting changes them, except the downloads setting above.

**Requests a minute.** Past a limit the server answers "too many requests" (`429`) and the admin asks the person to wait a minute.

| What | Limit a minute | Counted per |
|---|---|---|
| Reading in the admin | 600 | signed-in session |
| Saving and other changes | 120 | signed-in session |
| Checks before saving | 600 | signed-in session |
| Searches | 60 | signed-in session |
| EAD exports; EAD imports | 6 each | signed-in session (exports on a public site: visitor address) |
| Sign-in, codes, password resets | 60 | visitor address |
| The same, for a whole IPv6 network (/48) | 600 | network |
| Public pages and records | 300 | visitor address |
| Public images (IIIF) | 900 | visitor address |
| OAI-PMH harvesting | 12 | visitor address |

An IPv6 address is counted by its /64, the block one connection usually has. Everyone in one IPv6 /48 also shares the 600 a minute for sign-in requests, so a very large institution on one allocation could, rarely, see "wait a minute" on the sign-in pages when many people load the admin at once.

**Wrong passwords.** Nobody is ever locked out for good. After 5 wrong passwords for one account, each further try must wait: 1 second, then 2, 4 and so on up to 15 minutes; the count is forgotten after a day without a failure. An address gets 20 wrong tries before the same waits, forgotten after an hour, because offices share addresses. A right password clears the account's count.

**Signed-in time.** A session ends after 30 minutes without activity, and after 12 hours whatever happens. Sensitive changes ask for the password again if it was last typed more than 10 minutes ago.

**The counts live in the server's memory** (the per-minute ones) **or the database** (the password ones). Restarting the server clears the first kind only.

## Security settings to check before staff use it

1. **`https` everywhere.** Every address in `OCULUS_ORIGINS` is `https`. The admin then tells browsers to use `https` for it for a year (HSTS), and its sign-in cookie is one browsers only send over `https` to that exact host.
2. **The admin on its own host name,** different from every public site's. Oculus refuses a public site on the admin's host.
3. **The client address** setting matches how the server is reached (above). Check it by signing in from two networks: a wrong password on one must not slow the other.
4. **The server runs as the writer role,** and the owner's password is used only for `npm run db:migrate` and updates.
5. **The secret key** is random, kept outside the repository and the web folders, and saved somewhere the backups aren't.
6. **Mail** uses `starttls` or `implicit`, and the password is in a file only the server's account can read.
7. **`NODE_ENV` is unset or `production`.** `development` turns off the strict checks and must never be used on a server others can reach.
8. **Two-step sign-in** is set up by each person at first sign-in, unless you allow **password only** in the sign-in rules (S-309): then nobody without a code set up is asked for one, and anyone who learns a staff password gets in. Leave it off unless you have weighed that. A database that came from the desktop version carries its mark (two-step sign-in optional there, D-216): `npm run admin` says so at start; remove it with `npm run db:require-two-step` as the owner before staff use the server. Which methods people may use is yours to choose: see [two-step methods](#two-step-methods).

## Two-step methods

**Settings › Sign-in rules** says how people may sign in (D-215, D-342; John, 2026-12-01: the organization chooses, an emailed code is one of the choices, and nobody is forced to use an authenticator app; 2026-12-07: "just the password should be an option in sign in rules", and the system manager may also allow an emailed code or an authenticator app). Check at least one:

- **Password only.** Someone who hasn't set up a code signs in with their password alone, and re-enters only the password before a sensitive change. **With this checked, anyone who learns a staff member's password gets in**, and so does anyone with the database's writer password who also learns a staff password (the rule is a System setting, which that role can change). Someone who has set up a code uses it while its method stays checked; **uncheck their method (for example Authenticator app, leaving Password only) and they sign in with the password alone too, system managers included** (S-366; John, 2026-12-07: "Choosing password alone should let me in when I change to that option in settings"). Their set-up is kept: check the method again and they are asked for their code again. Nobody is offered a code at sign-in while this is checked; to let people protect their accounts anyway, also check a code method: anyone without a set-up then finds **Set up two-step sign-in** in their account menu (S-318), with the password entered in the last 10 minutes, and gets recovery codes as at sign-in.
- **Password and an emailed code.**
- **Password and a code from an authenticator app.**

With both code methods checked (the default), each person picks when they set up. With only emailed codes checked, while Oculus can't send email people setting up are offered an authenticator app instead, so the rule never leaves nobody a way in; Oculus refuses that choice outright while its email isn't set up.

What the database holds for password only (0363, 0403): a session becomes full with the password alone only while the stored rule says so, and for someone with a set-up only while the rule leaves out its method, read in the same transaction, so once you uncheck it nobody new signs in that way, even if they started before you saved. **Saving a rule that no longer lets someone in with the password alone signs them out at once** (S-317, 0412): everyone whose sign-in, or latest re-entry, was by the password alone and whom the new rule would ask for a code, in the same save, you included if that is how you signed in. People signed in with a code keep their sessions. A system manager who signs in with the password alone can reset the two-step sign-in of someone on emailed codes or with none, but never someone's authenticator app or another system manager's, and can't make a system manager. Every change of the rule is in the audit trail with the other System settings changes.

Recovery codes are given at set-up whichever method is chosen, and keep working.

**An emailed code is weaker than an authenticator app.** Choose it knowing what it costs:

- **Anyone who can read the person's mailbox** (a shared mailbox, a forwarding rule, a stolen mail password) can pass their second step. With an authenticator, they would need the phone.
- **The database can't hold the line the way it does for authenticators.** Oculus's server makes each emailed code and stores its fingerprint, so whoever has the database's writer password (the server's own connection) can pass the second step **for people on email**. For people with an authenticator they still can't: those codes need a secret sealed with the secret key, which the database never sees.
- What Oculus does about it: a code is 6 random digits, lasts 10 minutes, works once, only in the sign-in (or the change) it was sent for, and is stored only as a salted fingerprint, compared in constant time. It goes only to the account's own address. Five wrong codes end that sign-in; wrong codes slow the person's next tries and are reported to them and to you, exactly as authenticator codes are. At most 5 codes are sent for one sign-in and 10 for one person in an hour, 30 seconds apart.
- **A system manager's emailed code can't reset someone's authenticator.** To reset a person who uses an authenticator app, use your own authenticator app or one of your recovery codes, or ask a system manager who uses an authenticator. This is why system managers should use an authenticator.
- **System managers may use emailed codes, but are warned** (John, 2026-12-01: not required to use an authenticator; S-163). When a system manager sets up two-step sign-in and email is offered, the set-up screen says plainly that emailed codes are less secure than an authenticator app, that anyone who can read their email could sign in as them and manage the whole install, and that while they use emailed codes they can't reset other people's authenticators. It recommends an authenticator app and lets them choose email anyway. A system manager's page under People says the same while they use emailed codes. (Only the install's first account holds system-manager rights today, so there is not yet a moment when the rights are given to someone already set up.)
- **Someone who set up an authenticator is never sent or accepted an emailed code**, whatever the rule says, until a system manager resets their two-step sign-in. So choosing "either" can't be used to step around anyone's authenticator.

**Resetting a lost code by email** (S-422, D-414). **Allow resetting a lost code by email**, under the methods, is on by default (John, 2026-12-09: "we need a way to start with a fresh authentication code when you lose it"; he chose only the reset by email link, knowing its cost). While it is on and Oculus can send email, the code screen offers **Lost your code?** after the right password: a single-use link to the account's own address (never one typed in), good for 30 minutes, one live link per person (a new one replaces the old), at most one a minute and three an hour per person. Opened in a browser whose sign-in waits for its code (the one that asked, or a newer sign-in of the same person), the link revokes the person's set-up and recovery codes, signs them out everywhere else, and takes them to set up again; every start of that set-up needs the link's own token, which the screen carries, so the password alone still sets nothing up. The person is emailed that it happened, every other system manager gets a notice naming the account by address, and the audit trail shows it. **What it costs:** anyone who knows a staff member's password and can read their email can get in, system managers included, and whoever has the database's writer password (who can already set a password, and can turn this setting back on) can reset anyone's two-step sign-in, people with an authenticator app included. The mailbox alone isn't enough: for 7 days after someone uses a password reset link they asked for themselves, Oculus offers and accepts no such link for them. Turn it off and people use their recovery codes or ask a system manager. It applies to everyone; the database refuses a link while it is off, even one sent before.

**Moving from email to an authenticator** (D-220). Anyone on emailed codes can move to an authenticator app themselves whenever the rule allows apps: **Use an authenticator app** in their account menu (top right). They need their password and an emailed code from the last 10 minutes to start (Oculus asks again if it has been longer); then they scan a QR code and type both a new emailed code (sent for the move; a recovery code instead if email isn't arriving) and the app's code. In that one step the app comes into use, emailed codes stop working for them, they get 10 new recovery codes (the old ones stop), and they are signed out everywhere else, and Oculus emails them a notice that their two-step sign-in changed. Until they type the app's code, their emailed codes keep working, so a half-finished set-up shuts nobody out. There is no way back to email except a system manager's reset.

When the rule narrows, nobody already set up is shut out:

- **Authenticator app only.** People on email sign in once more with an emailed code (the code screen says it is the last one), and Oculus then shows them the authenticator's set-up before anything else, with only **Sign out** beside it. The same happens while Oculus can't send email, for people who sign in with a recovery code. What holds this: the admin's screens. The server itself doesn't refuse their other requests meanwhile, so someone using the server's API directly could put it off; the People screen shows who is still on email. Someone without a phone can sign out, and a system manager can reset them (they then set up an app at their next sign-in, or wait until you allow email again).
- **Emailed code only.** Authenticators keep working; new set-ups use email. Nobody can move to an app while this is the rule.

For system managers and anyone with access to donor records, an authenticator app is the better choice. One thing the move can't change: because the database can't check an emailed code against anything the server doesn't write (above), whoever has the writer password could also make the move for someone on email, with an app of their own. Against everyone else (including someone who reads the person's email but doesn't have their password), the move needs the password, a current emailed code (or a recovery code) and the new app's code: someone who has only a signed-in session can't make it.

## Sign in with your organization's accounts

**Single sign-on** (T-156, D-417). Under **Settings › Sign-in rules**, a system manager can let people sign in with their organization's own accounts: Google Workspace, Microsoft Entra ID (Microsoft 365) or another OpenID Connect provider. People still get their Oculus account by invitation, as now; the provider is matched to it by email address, and roles don't change. It replaces only the password step: **Oculus's own code is still asked for afterwards**, so only people with an authenticator app can sign in this way (an emailed code could go to the very mailbox the provider controls). That holds even while the sign-in rules allow the password alone, and **Lost your code?** is offered only after a password, not after a provider. Everyone else signs in with their password as before.

To add one: register Oculus with the provider as a web application (Google: Google Cloud console › APIs & Services › Credentials, an OAuth client ID of type "Web application", internal to your Workspace; Microsoft: Entra admin center › App registrations, accounts in this organizational directory only, with a client secret). Give it the return address the section shows (`<OCULUS_ADMIN_ORIGIN>/api/sign-in/provider/callback`). Then **Add a provider** with the name for the button, the issuer (`https://accounts.google.com`, or `https://login.microsoftonline.com/<tenant ID>/v2.0`), the client ID and secret (stored encrypted, never shown again) and your email domains. Changing the issuer or the client ID later asks for the secret again, so a stored secret is never sent to another provider. It needs `OCULUS_ADMIN_ORIGIN` set, and isn't offered on the desktop version.

What Oculus checks: the provider's signed answer, that it was for this sign-in in this browser, the address's domain, that the address belongs to an active Oculus account, and, the first time, ties that provider account to the person, so afterwards no other provider account can claim their address. For Google, only Workspace accounts of your domains are taken; for Microsoft, only your own tenant and no guests. Check **Our organization manages the addresses this provider gives** only for Microsoft Entra ID, which sends no proof that an address was checked. Every change to a provider is in the change log; changes need a recent sign-in.

**Someone's account at the provider changed** (S-444). A person's page under **People** shows which provider accounts they are tied to and since when, for system managers. **Untie** signs them out wherever they signed in with it, and the next account there that signs in with their address and their Oculus code is tied instead. Use it when their account was replaced, or the first sign-in tied the wrong one. It is in the change log.

Oculus keeps the provider's published addresses and public keys for an hour, so signing in is quick on shared hosting (S-443). Saving the provider in Oculus fetches them again. The provider must be on the public internet: Oculus won't connect to one at a private or local network address. If more than 120 people start signing in with one provider within a minute, the rest are asked to wait; their passwords still work.

**Confirming it's you** (S-442, D-740). Before a sensitive change, Oculus asks people to confirm it's them. A sign-in with a provider doesn't count for this, because the provider may have let the person in without asking for anything. Someone who signed in with a provider can type their Oculus password and a code, as before, or press **Confirm with …**: they sign in again there in a new tab, then type their Oculus code. Oculus's own code is always needed. It works only if the provider says when the person signed in (`auth_time`), and only if that was after they pressed the button. For Microsoft Entra ID, add `auth_time` under the app registration's **Token configuration** (an optional claim of the ID token). A provider that doesn't send it can still be used to sign in; people then confirm with their password.

## Visitors sign in with Google or Microsoft

On a public site, visitors in a visitor group sign in with an emailed code. They can also sign in with a Google or Microsoft account (S-655, D-801), once two people have said so: a system manager enters your organization's details, once for every site, and each site's manager turns the provider on. Both are under **Site settings › Google and Microsoft accounts**. Visitors never get staff access this way, whatever address they use.

- **Google:** in the Google Cloud console, make an OAuth client ID of type "Web application", with the audience set to external. Add the address the section shows for each site as an authorized redirect URI. Paste the client ID and secret into Oculus.
- **Microsoft:** in the Entra admin center › App registrations, register a web app for accounts in any organizational directory and personal Microsoft accounts. Add the address the section shows for each site as a redirect URI, and make a client secret. In the app's manifest, add `email` and `xms_edov` to `optionalClaims.idToken`. The list may warn that `xms_edov` isn't supported: leave it. Without it Oculus refuses every Microsoft sign-in.

Oculus takes only an address the provider answers for. From Google that is a Gmail address or a Workspace account; from Microsoft, one marked by `xms_edov`. Anyone else uses the emailed code. Turning a provider off for a site signs out the visitors who came by it. When `OCULUS_SECRET_KEY` changes, `npm run reseal-secrets` keeps both client secrets working.

## The desktop version

`npm run desktop` runs Oculus for one computer and sets the server's settings itself: the addresses (this computer only), the secret key (kept in a file in its settings folder), the files folder (a `files` folder there unless you set `OCULUS_FILES_DIR`), and development mode. It ignores `OCULUS_TRUSTED_PROXY` and `OCULUS_CLIENT_ADDRESS`. Don't set `OCULUS_PUBLIC_SITES` with it: the desktop has no public reader connection and will not start.

| Setting | Default | What it is |
|---|---|---|
| `OCULUS_DESKTOP_HOME` | `%APPDATA%\Oculus` on Windows; `~/Library/Application Support/Oculus` on a Mac; `~/.config/oculus` on Linux | The settings folder (its settings file and the secret key). On a Mac or Linux it is refused if other accounts could change it. |
| `OCULUS_DESKTOP_BROWSER` | the first Edge or Chrome found | The browser the window opens in, as a full path. |
| `OCULUS_PORT` | 4780 | The port on this computer (1024 to 65535). |
| `OCULUS_DATABASE_URL` | from the settings file | If set, it is used for everything, in place of the settings file's connections. |
| `OCULUS_DATABASE_OWNER_URL` | from the settings file | The table owner's connection, for database changes and the backup before an update. |
| `OCULUS_DESKTOP_ADMIN_URL` | `postgresql://postgres@localhost:5432/postgres` | Used once by `npm run desktop:database` to make the database and its roles. It must not contain a password: the command asks for it. |
