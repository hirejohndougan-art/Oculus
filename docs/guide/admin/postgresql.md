# PostgreSQL setup

Oculus keeps its records in one PostgreSQL database, version 15 or newer. This page says what to make, which roles Oculus wants and why, and what to do when the database lives on a host that does its own thing.

## Why three roles

Oculus uses separate database roles so that the running server can't rewrite its own tables or read more than it should.

| Role | Used by | Can |
|---|---|---|
| **Owner** | `npm run setup`, `npm run db:migrate`, updates, `grant-cli` | Owns the tables; changes their structure. Keep its password off the server except while you run these. |
| **Writer** | The server (`npm run admin`) and the commands that change data | Reads and writes data the way Oculus's service layer does. It can't change table structure. The server refuses to start as the owner, as a superuser, or as a writer that is missing a permission. |
| **Public reader** (public sites only) | The public pages | Reads only what the public may see. Needed when `OCULUS_PUBLIC_SITES` or `OCULUS_PATH_SITES` is set. |

[Settings](settings.md#which-database-role-each-command-uses) lists which command uses which role.

## Making the database

On a server you run, as a PostgreSQL superuser:

1. Make an owner role with a password, and the database owned by it. Give the database nothing else in it.
2. Make a writer role and, for public sites, a reader role. Plain login roles with passwords: no superuser, no create-database, no create-role.
3. Connect Oculus's commands over TLS when the database is on another machine. Every command refuses a remote database without a certificate it can verify (D-064). A database on the same machine needs no TLS.
4. Run `npm run setup` as the owner (see [Hosting needs and installing](hosting-and-installing.md)), then `node packages/db/dist/grant-cli.js <writer role>` (and `--reader <role>` for public sites). Run `grant-cli` again after every update that adds migrations, so tables a migration made get the writer's rights; `update.sh` and the Updates tab do this for you.

Setup refuses a database holding anything Oculus didn't make, and roles holding rights Oculus didn't give. That is on purpose: it keeps another program's table, or a planted function, from running with the owner's rights during a migration.

## Choosing PostgreSQL version and tools

- Use 15 or newer. Newer is fine; the project tests on 16.
- `pg_dump`, `pg_restore` and `psql` must be at least as new as the server: backups refuse otherwise (D-271). Best is the server's own version, which Oculus uses whenever it is installed. On a server older than 17 it is needed: `pg_restore` 17 and newer can't restore into it, and a backup made by `pg_dump` 17 or newer can only go into 17 or newer. On Debian and Ubuntu, for a version 15 server: `apt install postgresql-client-15` (from PostgreSQL's own package repository if the system doesn't have it). If the tools are installed somewhere Oculus doesn't look, set `PG_BIN` to their folder.
- Keep the server's own settings ordinary. Oculus needs no extensions.

## Hosts that manage the database for you

A shared host gives you a database and users through its control panel, not a superuser.

- **SiteGround** owns the `public` schema itself and gives every database user rights to create in it, and won't take that away. Oculus has settings for exactly this (`OCULUS_HOST_MANAGED_SCHEMA` and `OCULUS_ALLOW_HOST_WRITER_CREATE`), with checks that stay in force. The steps and what remains are in `deploy/siteground/README.md` and in [Settings](settings.md#the-first-setup-command). If you see a refusal that names an object you didn't make, treat the site as compromised: don't drop it and carry on.
- **Other hosts**: make the owner and writer in the host's panel. If the host lets the writer create objects, you will get the same refusal and the same choice. The refusal prints the exact `REVOKE` lines to ask the host to run.

## Moving a database

To copy an install to another database (a new server, a staging copy), make a backup and restore it into an empty database: [Backups and restoring](backups-and-restoring.md). Don't copy the data directory by hand, and don't point two installs at one files folder.

## When it won't connect

- The server says it refuses to start as the owner or a superuser: the URL in `OCULUS_DATABASE_URL` is the wrong role. Use the writer's.
- A command says the connection needs TLS: the database is on another machine; give it a certificate Oculus can verify.
- A migration refuses: something in the database belongs to a role other than the owner. Read the names it prints; see the SiteGround notes above for what is expected there.
- Passwords in a URL must be percent-encoded (`@` is `%40`, `#` is `%23`, `/` is `%2F`).
