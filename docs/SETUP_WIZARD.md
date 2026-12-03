# The browser setup wizard for shared hosting (design, not built)

**PROPOSED (2026-12-01).** A design only; nothing here is built. Decision
entry: D-231 in DECISIONS.md (first numbered D-221, then D-222; both were taken). It changes `deploy/siteground/` (the
one-request-at-a-time mode: `index.php`, `cgi.ts`, `cgi-cron.ts`, built
2026-12-01 and not yet reviewed) and adds one Node entry point.

## Why

Installing Oculus on SiteGround today means SSH, `nano ~/oculus.env`, a
second hand-made env file holding the owner's password for `npm run setup`
and `grant-cli`, and getting the quoting right for two different parsers.
The first real install (the Dickinson Historical Society, 2026-12-01) showed
that this is the hard part. The goal is the WordPress experience: upload the
files, open the site, fill in a form, done.

## What stays outside the wizard

The wizard does not install the code. The admin still:

1. puts the release in `~/oculus-src` (clone or upload; see "The admin
   build" below, which removes the server build step);
2. creates the PostgreSQL database and two users in Site Tools > Site >
   PostgreSQL, and links both users to the database;
3. copies `index.php` and `htaccess.txt` (as `.htaccess`) into the
   subdomain's `public_html`, then **waits about a minute** (SiteGround
   doesn't see a new or changed `.php` file at once);
4. opens the site's address in a browser.

Everything after that happens in the browser. The cron job is added at the
end, from a line the wizard shows (Site Tools > Devs > Cron Jobs has no API).

## How a request reaches the wizard

No new `.php` file (it would be invisible for a minute, and a second
front controller is a second thing to secure). `index.php` gets one branch:

```
~/oculus.env exists          -> packages/api/dist/cgi.js        (today)
~/oculus.env missing         -> packages/api/dist/cgi-setup.js  (new)
```

`cgi-setup.js` speaks the same stdin/stdout JSON as `cgi.ts` and builds a
small Fastify app with only the `/setup` routes (no database pool, no
mailer, no admin build). Any other path redirects to `/setup`. Node and the
app folder come from `index.php`'s defaults (`/usr/local/bin/node`,
`~/oculus-src`), overridable by two constants at the top of `index.php`
for hosts that differ; the wizard writes the values it was actually started
with into `oculus.env` (`process.execPath`, the app folder).

The wizard's pages are plain server-rendered HTML with one small script
(no React), so they work before the admin is built and stay tiny. The
script only drives the "Test" buttons and the install steps; the form
fields live in the browser page and are re-sent with each step.

## (1) A stranger can't claim an unconfigured site: the setup token

Between step 3 and the admin opening the page, anyone on the internet can
reach the wizard. So the wizard first asks for a **setup token** that only
someone with the hosting account can read (the pattern Jenkins uses for its
first unlock):

- On the first request in setup mode, `cgi-setup.js` creates
  `~/oculus-setup/` (mode 700) and in it `token` (mode 600, created with
  `O_EXCL`): 32 random bytes as base64url. It is **never** shown in a page,
  a response or the log. The page says: *"Open Site Tools > Site > File
  Manager, open `oculus-setup/token` in your home folder (not in
  public_html), and paste what it says here. Or over SSH: `cat
  ~/oculus-setup/token`."*
- The token lasts 24 hours from the file's creation; an older one is
  deleted and a new one made at the next visit.
- Wrong tokens are counted in `~/oculus-setup/attempts` (memory doesn't
  last between requests here). After 10, the token is deleted and setup
  refuses until the admin deletes `oculus-setup/attempts` (proving account
  access again). Compared in constant time.
- A right token sets a cookie `oculus_setup`, `HttpOnly; Secure;
  SameSite=Strict; Path=/setup`, whose value is HMAC-SHA-256(token,
  "setup session"). Every later request recomputes it from the file, so
  nothing is kept server-side; deleting or replacing the token ends every
  setup session. Each POST also carries a CSRF field, HMAC(token, "setup
  form"), and must have an `Origin` equal to the request's own origin.
- Only HTTPS. Over plain HTTP the wizard shows only "open this over
  https://" (SiteGround's free certificate covers the subdomain).

*Rejected:* no token, first visitor wins (WordPress's own weakness; bots
scan for fresh installs); a token printed in `oculus-cgi.log` (the log is
the one file people paste into support chats); a password set in
`index.php` (a secret in a web-served file).

## The form

One page, five sections, each with its own **Test** button. Non-secret
fields are prefilled where the wizard can know them.

| Section | Fields | Notes |
|---|---|---|
| Site address | Address (e.g. `https://oculus.example.org`) | Prefilled from the request's host, shown for the admin to confirm. Becomes `OCULUS_ADMIN_ORIGIN` and `OCULUS_ORIGINS`. Must be `https://`, no path. |
| Database | Database name; host (default `localhost`); port (default 5432) | SiteGround's generated names (`dbXXXXXXXX`) are typed as they are. |
| Owner (used once) | User name, password | Runs the migrations and grants. **Never stored anywhere.** |
| Server account | User name, password | The writer (D-067). Stored in `OCULUS_DATABASE_URL`. Must differ from the owner. |
| Email | SMTP host, port (465), TLS (`implicit` / `starttls`), user, password, from address, from name | SiteGround's mail server: `mail.<domain>`, 465, implicit. The password goes in its own file (below). |
| First system admin | Organization, first site, your name, your email, time zone, password (twice) | Exactly `npm run setup`'s questions; same checks (`setUpFirstInstall`). Time zone prefilled from the browser's `Intl` zone. |

Secret fields are `type=password autocomplete="new-password"`, never
prefilled, never echoed back by the server, and nothing goes in a URL.

### The Test buttons

Each sends its section (plus the token cookie and CSRF field) to
`POST /setup/test/<section>` and gets back `{ ok, problem }`, where
`problem` is a fixed code with a sentence, never a value:

- **Database, owner:** connects as the owner; reports the server version;
  checks the database with `checkBeforeSetup` (empty, already Oculus, or
  something else, with setup-cli's existing messages); checks the owner
  can `CREATE` in `public` (it must own the tables it makes). On PostgreSQL
  15+ `public` belongs to `pg_database_owner`, so this is usually "is this
  user the database's owner"; if the *other* user is, the wizard says
  "these look swapped".
- **Server account:** connects as the writer; checks it is not a
  superuser, not the owner, has no CREATEROLE/BYPASSRLS/REPLICATION and is
  a member of no role. Excess **object** privileges (from SiteGround's
  link, below) are reported as "will be trimmed at install", not as a
  failure.
- **Email:** opens an SMTP session with nodemailer's `verify()` (connect,
  TLS, AUTH), sends nothing. An optional "send me a test message" sends one
  to the first admin's address.

Tests run one at a time (the script disables the other buttons while one
runs): each is a Node process, and SiteGround allows 80 processes per
account.

## Values both parsers read the same way

Today `index.php` splits each line at the first `=` and keeps the rest
raw, while cron runs `set -a; . ~/oculus.env`, which is bash. They disagree
on anything with quotes, spaces, `$`, `&`, `#`, `;`, `` ` ``, `(`, `<`, `|`, `*`
or `?`. The wizard writes **one format both read identically**, and
`index.php` learns that format:

- Every value is written single-quoted: `NAME='value'`.
- `index.php`'s parser: if the value starts and ends with `'` (length ≥ 2),
  strip that one pair. Hand-written unquoted lines keep working as today.
- A value may contain any printable character **except `'`** and control
  characters (newline, CR, NUL …). Inside single quotes bash takes
  everything literally, so `$ & # ; \` and spaces are safe in both.
- **The database URL** is built by the wizard, not typed: user name and
  password are percent-encoded byte by byte for **everything outside
  `A-Z a-z 0-9 - . _ ~`** (stricter than `encodeURIComponent`, which leaves
  `' ( ) * !` alone), so any password, `'` included, ends up as
  `postgresql://u%40x:p%27%23%24@localhost:5432/dbname` and the URL itself
  never holds a `'`.
- **The SMTP password** is never in `oculus.env`: it goes raw (no
  newline at the end) in `~/oculus-smtp-password` (mode 600), named by
  `OCULUS_SMTP_PASSWORD_FILE` (mail.ts already supports this and strips one
  trailing newline). Any character is fine there.
- Every other value (host names, addresses, the from name, paths) is
  checked by its own rule first; the from name refuses `'` with a plain
  message rather than mangling it.
- The secret key is base64url, safe as is.

`cgi-cron`'s documented command stays `set -a && . ~/oculus.env && set +a`.
A test (`env-file.test.ts`) writes values full of `@ # $ & ' " \ ; space`
through the writer, then reads the file with the PHP rule (ported to TS)
and with a real `bash -c 'set -a; . file; env'`, and requires identical
results.

## Install: what happens, in order

**Install** is one button, but runs as **steps**, each its own request,
because one SiteGround request can't safely run ~100 migrations (the web
server's timeout is about two minutes, and every request pays Node's
start). The browser page holds the passwords in memory and re-sends what
each step needs; the server keeps no secret between requests. Each step is
safe to repeat.

0. **Lock.** Each step takes `~/oculus-setup/install.lock` (`O_EXCL`,
   holding a timestamp; a lock older than 10 minutes is stale) so two tabs
   can't install at once.
1. **Check** all sections again (the Tests above), and that `~/oculus.env`
   still doesn't exist.
2. **Migrate**, as the owner, at most ~20 seconds of migrations per
   request (`migrate` gains a `deadlineMs` option: it stops between files
   and reports `{ applied, remaining }`). The page shows "Preparing the
   database: 64 of 106" and repeats until none remain. Migration logs go
   through `redact()` (backup-connection.ts) like setup-cli's.
3. **Trim and grant**, as the owner, in one transaction. SiteGround gives
   every linked user broad rights on the database and offers no choice, so
   the writer arrives with more than D-067 allows. The owner removes what
   it can: `REVOKE ALL ON DATABASE <db> FROM <writer>`, then `GRANT
   CONNECT, TEMPORARY`; `REVOKE ALL ON SCHEMA public FROM <writer>`, then
   `GRANT USAGE`; `REVOKE ALL ON ALL TABLES/SEQUENCES/FUNCTIONS IN SCHEMA
   public FROM <writer>`; drop default privileges the owner set for it;
   then `grantWriterRole(writer)` and `grantIdentityRead` (a non-superuser
   owner usually can't; that's the existing one-line hint, not a failure).
   This lives in db as `trimAndGrantWriterRole` so the desktop and a
   future host can use it too. What an owner **can't** change (the writer
   is a superuser, has CREATEROLE, is a member of a role, or owns
   something) stops the install with the problem's code and what to do in
   Site Tools (usually: make a new user, link it, and test again).
4. **Verify**: a fresh connection as the writer, `checkWriterConnection`
   must be empty (the same check `npm run admin` and `cgi-cron` refuse
   on). Nothing is written to disk before this passes.
5. **First admin**: `setUpFirstInstall` with the form's answers, as the
   owner (as `npm run setup` runs), with `roles: { writer }` so the
   grants made in step 3 are expected. It checks again, with the tables
   locked, that nobody else got there first. After this step the browser
   **forgets the owner password** (the script clears the field and its
   variable) and no later step accepts one.
6. **Write the files**, all mode 600, each written to a `.tmp` beside it
   with `O_EXCL`, `fsync`ed, then renamed:
   - `~/oculus-smtp-password`;
   - `~/oculus-files/` (mode 700) for `OCULUS_FILES_DIR`;
   - `~/oculus.env` **last**, since its appearance switches `index.php` to
     normal mode. Its contents: `OCULUS_NODE_BIN`, `OCULUS_APP_DIR`,
     `NODE_ENV=production`, `OCULUS_DATABASE_URL` (the writer),
     `OCULUS_ADMIN_ORIGIN`, `OCULUS_ORIGINS`, `OCULUS_SECRET_KEY` (32 fresh
     bytes from `randomBytes`, base64url, made here and checked with
     secret-key.ts's own parser before writing), `OCULUS_FILES_DIR`, the
     `OCULUS_SMTP_*` settings with `OCULUS_SMTP_PASSWORD_FILE`, and
     `OCULUS_MAIL_FROM`/`_NAME`. **The owner's password is in none of
     them**; there is no `oculus-owner.env`.
7. **Finish**: write `~/oculus-setup/done` (date, release), delete
   `token`, `attempts` and the lock. The page shows the cron line to paste
   into Site Tools > Devs > Cron Jobs, a reminder to keep a copy of
   `OCULUS_SECRET_KEY` somewhere safe (without showing it: "it's in
   `~/oculus.env`; losing it means everyone sets up two-step sign-in
   again"), and **Sign in**, which goes to the normal admin, where the
   first sign-in sets up two-step sign-in as today.

If step 6 fails after step 5 (disk full, say), the next attempt sees a
database that is set up, writer-checked and owned by this install, and
allows step 6 alone with a valid token; it does not ask for the owner
again.

Later updates still need the owner (migrations and `grant-cli` after each
release, D-092). That stays an SSH task for now; a later design can give
the Updates tab an "owner password, used once" form on the same pattern.

## (3) The wizard locks itself

Three independent locks, any one enough:

- `index.php` starts `cgi-setup.js` only while `~/oculus.env` is missing.
- `cgi-setup.js` refuses (404 for every path) if `~/oculus.env` or
  `~/oculus-setup/done` exists, before reading the token.
- Step 1 and step 5 refuse a database that already has people or
  organizations (`checkBeforeSetup`, `setUpFirstInstall`'s own lock).

`/setup` doesn't exist in the normal app (`cgi.js`), so after setup it's an
ordinary 404. To set up again, the admin deletes `~/oculus.env` and
`~/oculus-setup/` over SSH or the File Manager, which needs the account,
and even then step 5 refuses a database that's in use.

## (4) No secret in a log, a page or a process list

- Passwords reach Node only through the request body on stdin (PHP's
  `proc_open` pipe), never argv or the environment (`ps` shows both to the
  account) and never a query string (the access log has URLs).
- `cgi-setup.js` logs only event names and error codes to
  `~/oculus-cgi.log`; every error message passes `redact()` with the
  form's secrets before it is logged or shown, as setup-cli does.
  PostgreSQL and nodemailer errors are mapped to fixed codes (`auth_failed`,
  `no_database`, `tls_failed` …) and shown with a fixed sentence.
- Responses never contain a submitted secret, carry `Cache-Control:
  no-store`, and the wizard's pages set `Referrer-Policy: no-referrer`
  and a CSP without inline script.
- The token, the secret key and the passwords are never shown, including
  on the final page.
- Tests assert this: a run of every step with distinctive passwords
  checks that none appears in any response body, header, log line or file
  other than `oculus.env` (the writer, URL-encoded) and
  `oculus-smtp-password`.

## (5) SiteGround specifics

| What | How the design handles it |
|---|---|
| Generated database and user names | Typed as they are. `grantWriterRole`'s name rule (`^[a-z_][a-z0-9_]{0,62}$`) is checked at Test time; if SiteGround's names ever fall outside it, the rule is widened (names already go through `format('%I')`), not worked around. |
| No privilege choice when linking a user | Step 3 trims as the owner; step 4 proves it with D-067's own check. |
| No `/proc` | The wizard reads nothing from `/proc` and needs no native module (`@swc/core` is the one that fails; see below). |
| 80 processes per account | One Node process per request; Tests and install steps run one at a time; the cron job is added only after setup. |
| New `.php` invisible for ~1 minute | No new `.php` file. The README says to wait a minute after copying `index.php`; if PHP returns its source or a 404, that's the cause. |
| Omeka's `~/www/.htaccess` | Its rewrite rules apply to the subdomain unless the subdomain's own `.htaccess` turns `RewriteEngine On` (htaccess.txt does). The README says the copy is required, not optional; the wizard's first page loads `/setup/check.txt` through `index.php`, and if that doesn't come back the page explains the `.htaccess` step. |
| Free HTTPS certificate | Required (wizard refuses plain HTTP). |

## Two existing problems this design fixes on the way

1. **`cgi.ts` doesn't check the writer.** `npm run admin` and
   `cgi-cron.ts` refuse to start unless `writerConnectionRefusal` passes;
   `cgi.ts` doesn't, so an owner or a superuser in `OCULUS_DATABASE_URL`
   would serve every web request. Fix: call `writerConnectionRefusal`
   before `buildAdminServer` in `answerCgiRequest` and answer 503 with its
   message (without the URL). It is one catalog query per request; if
   that's measurably slow, cache a pass in `~/oculus-setup/writer-ok`
   keyed by the latest migration's name (written by cron and the wizard,
   mode 600) and check fully when it doesn't match. Lands before the
   wizard, on its own.
2. **The admin can't be built on SiteGround.** `@vitejs/plugin-react-swc`
   pulls in `@swc/core` 1.16.x, a native binary that fails to load where
   there's no `/proc`. It is the only package depending on `@swc/core`.
   Two parts:
   - **Ship the build.** The signed release package (D-207,
     `release-cli.ts` `pack`) already carries every package's `dist`,
     the admin's built files among them. The shared-hosting README
     changes from "clone and `npm run build`" to "unpack the release
     (checked with `npm run release -- verify`) into `~/oculus-src`, then
     `npm ci --omit=dev`", so a shared host never builds. This is the main
     fix: it also spares the host's 80-process and memory limits a Vite
     build. (To check when building: that the package's runtime
     dependencies install without `@swc/core`, which is a dev dependency.)
   - **Switch the plugin** to `@vitejs/plugin-react` (MIT; Babel, pure
     JavaScript, Vite 7 supported), so a server that does build from
     source can. Slower builds in development are the cost; there is no
     SWC-only feature in use. Recorded as an amendment to D-073.

## What gets built (when it is)

- `packages/api/src/cgi-setup.ts` (the wizard's routes and pages),
  `setup-token.ts`, `env-file.ts` (writer and the PHP-rule reader), tests.
- `packages/db`: `migrate`'s `deadlineMs`; `trimAndGrantWriterRole`.
- `deploy/siteground/index.php`: the setup branch, the quote-stripping
  parser. README: the new, shorter steps.
- `cgi.ts`: the writer check (separately, first).
- `packages/admin`: the plugin switch. README: install from the release.

## Open questions

- Is SiteGround's linked-user grant exactly "ALL on the database", or more
  (role membership)? The trim covers the first; the second would need a
  new user. Check on the real account with the Test button's report.
- Does SiteGround's web server time out a request at 120 s or less? The
  ~20 s step size leaves room either way.
- Should the wizard also offer the public sites' reader (D-080)? Left out:
  the Society's install doesn't use it yet; it can be a later section.
