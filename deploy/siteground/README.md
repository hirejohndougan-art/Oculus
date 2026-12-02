# Oculus on shared hosting (SiteGround)

**BUILT, NOT REVIEWED (John, 2026-12-01).** Bug and security checks come later.
Updated with what the first real SiteGround install found (D-222).

Shared hosts like SiteGround let Node run but refuse to let it open a port
(`listen EPERM`), so `npm run admin` can't serve. This mode answers **one
request at a time** instead: a PHP file receives each web request, starts
`packages/api/dist/cgi.js`, which builds the server, answers through Fastify's
`inject` (no port) and exits.

## Files

- `index.php`: the front controller; goes in the subdomain's `public_html`.
- `htaccess.txt`: copy to `public_html/.htaccess`.
- `oculus.env.example`: copy to `~/oculus.env` (outside `public_html`), fill in, `chmod 600`.
- `packages/api/src/cgi.ts`: the one-request entry point.
- `packages/api/src/cgi-cron.ts`: the background jobs, run from cron.
- `packages/api/src/with-env.ts`: runs a command with `~/oculus.env`'s values.

## The settings file

`~/oculus.env` is read the same way by `index.php` and by
`packages/api/dist/with-env.js` (cron, and commands you run by hand). Write
every value as `NAME='value'`: one pair of single quotes is removed and
nothing else changes, so spaces (`OCULUS_MAIL_FROM_NAME='Dickinson Historical
Society'`) and `# $ ! & @` are kept. A value can't hold `'` or a line break.
A password inside `OCULUS_DATABASE_URL` is part of a URL: percent-encode every
character other than `A-Z a-z 0-9 - . _ ~` (`@` is `%40`, `#` is `%23`).
Don't load it with `. ~/oculus.env` in a shell: bash splits values at spaces
and expands `$` and `!`.

Keep the owner's settings for setup and migrations in a second file, e.g.
`~/oculus-owner.env` (also `chmod 600`, outside `public_html`), with the same
rule: `OCULUS_DATABASE_URL` as the owner, plus `OCULUS_WRITER_ROLE`,
`OCULUS_HOST_MANAGED_SCHEMA='on'` and, on SiteGround,
`OCULUS_ALLOW_HOST_WRITER_CREATE='on'` (step 3). Better still, don't keep the
owner's password on the server at all: the website runs as the same Linux
user as your files, so anyone who could run code through it could read that
file. Create it only when you migrate or update, and delete it afterwards.

## Set up

1. **Build.** `@swc/core` (the admin's build tool) can't load on SiteGround
   (it reads `/proc`, which the host hides: "read Linux mount table"), so the
   admin can't be built there.
   - On the server: clone the repo to `~/oculus-src`, then
     `npm ci && npm run build:server` there (everything but the admin).
   - On your own computer, from the **same commit**: `npm ci && npm run build`,
     then upload the folder `packages/admin/dist` to
     `~/oculus-src/packages/admin/dist` (Site Tools' File Manager takes a zip;
     or `scp -r`). Do this again after every update.
2. **The database.** Create a PostgreSQL database and two users in Site Tools
   (Site > PostgreSQL): one to own Oculus's tables, one for the server (the
   writer). SiteGround gives both CREATE on the database and on schema
   `public`, and a hidden role of its own owns the database (`root` owns
   `public`). Then, as the owner:

   ```
   cd ~/oculus-src
   node packages/api/dist/with-env.js ~/oculus-owner.env -- npm run setup
   node packages/api/dist/with-env.js ~/oculus-owner.env -- node packages/db/dist/grant-cli.js WRITER
   ```

   `OCULUS_HOST_MANAGED_SCHEMA=on` lets setup accept SiteGround's `public`
   (D-222); it still refuses anything owned by any other role, rights given
   to any role but the host's own, the owner, the writer and the reader, and
   PUBLIC being allowed to create in `public`.
3. **The writer's CREATE.** SiteGround also lets the writer create objects in
   the database and in `public`, and won't take that away (support said no,
   2026-12-01). Oculus refuses such a writer by default (D-067: an object it
   planted could run with the owner's rights during the owner's next
   migration). On SiteGround, put `OCULUS_ALLOW_HOST_WRITER_CREATE='on'` in
   **both** `~/oculus.env` and `~/oculus-owner.env` (D-223). That accepts the
   writer's own CREATE on the database and on `public` only, and in return:
   - the site refuses to answer (503, reason in `~/oculus-cgi.log`) if the
     writer owns anything at all, so anything it plants stops the site;
   - setup, `db:migrate`, `grant-cli` and updates refuse to run if anything in
     the database belongs to a role other than the owner or SiteGround's own,
     checked again inside each migration just before it runs, and migrations
     never search a schema named after the owner.

   **What remains:** someone who already had the writer's access could plant
   something in the moment between that check and a migration using it. If
   either refusal ever names something you didn't make, don't drop it and
   carry on: treat the site as compromised. The admin's Problems page keeps
   showing the writer's CREATE (`database_create, schema_create`) as a
   reminder. If SiteGround ever agrees to run the support request below,
   remove the setting from both files.
4. Copy `index.php` and `htaccess.txt` (as `.htaccess`) into
   `~/www/<subdomain>/public_html`. A new `.php` file can take about a minute
   before PHP sees it (until then it 404s); wait and reload. Don't test with a
   file named `t.php`: the web server answers that name with its own 403.
5. In Site Tools > Devs > Cron Jobs, every 5 minutes:
   `cd ~/oculus-src && /usr/local/bin/node packages/api/dist/with-env.js ~/oculus.env -- /usr/local/bin/node packages/api/dist/cgi-cron.js`
6. **The page cache.** SiteGround's Dynamic Cache once served the same answer
   to two requests. `index.php` now marks every answer `Cache-Control:
   private, no-store` unless Oculus says it is public, but also turn the
   Dynamic Cache off for this subdomain (Site Tools > Speed > Caching), or
   exclude it.

Errors from Node go to `~/oculus-cgi.log`.

### The support request (if SiteGround ever agrees)

> Hello. On my PostgreSQL database `DBNAME`, the database user `WRITER` must
> not be able to create objects (the application refuses to run otherwise).
> I can't revoke these privileges myself because they were granted by your
> system roles. Could you please run, as the role that granted them:
>
> ```
> REVOKE CREATE ON DATABASE DBNAME FROM WRITER;
> REVOKE CREATE ON SCHEMA public FROM WRITER;
> ```
>
> Please keep CONNECT and TEMPORARY on the database and USAGE on schema
> `public` for that user, and don't change any other user. Thank you.

Setup and the server's refusal print these two lines with the real names.
For the Dickinson install they are
`REVOKE CREATE ON DATABASE dbb87mgberbef7 FROM u5sstmvc08rvt;` and
`REVOKE CREATE ON SCHEMA public FROM u5sstmvc08rvt;`.

## The other app at the top of `~/www`

If `~/www/.htaccess` belongs to another app (an Omeka install, for example),
its rewrite rules also apply to this subdomain's folder unless the
subdomain's own `.htaccess` turns the rewrite engine on itself, and they can
send every `.php` request here to that app's missing `index.php` (a 404).
`htaccess.txt` has `RewriteEngine On`: keep it.

## Known gaps and limits

- **Limits on SiteGround's shared plans:** about 80 processes for the
  account (each page is one Node process while it runs), about 0.6–0.7 s and
  130 MB of memory per request, and PHP's upload limits
  (`upload_max_filesize`, `post_max_size`, `max_execution_time`) cap the
  size of a file staff can upload, below Oculus's own.
- Every request starts the server again, so pages are slower than a normal
  install. The writer check (D-067) runs alongside that start each time,
  adding about one query.
- Anything kept in memory between requests starts empty each time; the
  sign-in rate limits (rate-limit.ts) are among them, so they **don't hold
  here** (SH-1's known gap; T-111 moves them to the database).
- The file scans, file sweep and updates' timers only run while a request or
  the cron run is open.
- **No virus scanner** (no clamd on shared hosting): uploaded files are
  served unscanned. The warning is written once per cron run, not with every
  page.
- **Purging removed files answers `identity_unknown`.** It needs
  `GRANT EXECUTE ON FUNCTION pg_catalog.pg_control_system()`, which only a
  superuser can give, and SiteGround gives none. Removed files stay on disk.
- PHP writes its errors to `public_html/php_errorlog`; `htaccess.txt`
  refuses to serve it.
