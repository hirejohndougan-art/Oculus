# Oculus on shared hosting (SiteGround)

**BUILT, NOT REVIEWED (John, 2026-12-01).** Bug and security checks come later.
Updated with what the first real SiteGround install found (D-225).

Shared hosts like SiteGround let Node run but refuse to let it open a port
(`listen EPERM`), so `npm run admin` can't serve. This mode answers **one
request at a time** instead: a PHP file receives each web request, starts
`packages/api/dist/cgi.js`, which builds the server, answers through Fastify's
`inject` (no port) and exits.

## Files

- `index.php`: the front controller; goes in the subdomain's `public_html`.
- `htaccess.txt`: copy to `public_html/.htaccess`.
- `oculus.env.example`: copy to `~/oculus.env` (outside `public_html`), fill in, `chmod 600`.
- `packages/api/src/cgi.ts`: the one-request entry point. `npm run build` also writes `packages/api/dist/cgi.bundle.js` (scripts/bundle-cgi.mjs; it starts `cgi.app.bundle.js`, the whole server in one file with a source map, and lets Node keep the compiled code in `~/.oculus-compile-cache` between requests, S-997, unless `OCULUS_COMPILE_CACHE='off'`), which index.php starts when it is there and no older than cgi.js, because most of a Node start is finding and compiling about 320 module files (S-268, D-495); `OCULUS_CGI_BUNDLE='off'` in oculus.env goes back to cgi.js. If the bundle's process ever dies without an answer, index.php answers that request again with cgi.js, writes a line to `~/oculus-cgi.log`, keeps the mark `~/.oculus-bundle-failed` (the bundle stays off until a newer one is built; delete the mark to try it again) and Oculus lists a problem (S-560, D-501). A server build made on the host (`npm run build:server`) writes no bundle and so uses cgi.js.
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
`~/oculus-owner.env` (also `chmod 600`, outside `public_html`; write it with
`(umask 077; cat > ~/oculus-owner.env)` so the window's umask stays as it
was, S-623), with the same
rule: `OCULUS_DATABASE_URL` as the owner, plus `OCULUS_WRITER_ROLE`,
`OCULUS_HOST_MANAGED_SCHEMA='on'` and, on SiteGround,
`OCULUS_ALLOW_HOST_WRITER_CREATE='on'` (step 3). Better still, don't keep the
owner's password on the server at all: the website runs as the same Linux
user as your files, so anyone who could run code through it could read that
file. Create it only when you migrate or update, and delete it afterwards.

## Set up

1. **Build.** Clone the repo to `~/oculus-src`, then
   `npm ci && GOMAXPROCS=1 npm run build` there (`GOMAXPROCS=1`: SiteGround's
   process limit counts threads, and the bundler otherwise starts one per
   core and dies with `newosproc`). (The admin's build used `@swc/core`, which can't load on SiteGround
   because it reads `/proc`; it now uses `@vitejs/plugin-react`, D-227.) Then
   make the second copy and the link that updates use (see **Updates** below):
   `git clone ~/oculus-src ~/oculus-b && git -C ~/oculus-b remote set-url origin "$(git -C ~/oculus-src remote get-url origin)"`
   and `ln -sfn ~/oculus-src ~/oculus-app`, and set
   `OCULUS_APP_DIR='/home/USER/oculus-app'` in `~/oculus.env`.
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
   (D-225); it still refuses anything owned by any other role, rights given
   to any role but the host's own, the owner, the writer and the reader, and
   PUBLIC being allowed to create in `public`.
3. **The writer's CREATE.** SiteGround also lets the writer create objects in
   the database and in `public`, and won't take that away (support said no,
   2026-12-01). Oculus refuses such a writer by default (D-067: an object it
   planted could run with the owner's rights during the owner's next
   migration). On SiteGround, put `OCULUS_ALLOW_HOST_WRITER_CREATE='on'` in
   **both** `~/oculus.env` and `~/oculus-owner.env` (D-226). That accepts the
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
   Then put the admin's built files there too, so the web server answers
   them without starting Node (D-228), and tell the update script where:
   `tar -C ~/oculus-app/packages/admin/dist --exclude='*.html' --exclude='./react-aria.css' -cf - . | tar -C ~/www/<subdomain>/public_html -xf -`
   and `OCULUS_WEB_DIR='/home/USER/www/<subdomain>/public_html'` in
   `~/oculus.env`. Each request that reaches Oculus starts a Node process,
   and SiteGround allows about 80 processes and threads per account; a page
   asks for about nine files at once, which used to run out (a 502 on a font
   or the script). Now a page starts two. The front server keeps these files
   in browsers for a year: fine for `assets/` (named by content), fonts and
   icons; `react-aria.css` keeps its name across versions, so it stays with
   Oculus.
5. In Site Tools > Devs > Cron Jobs (SiteGround has no `crontab` command), add two:
   - every 5 minutes, the background jobs:
     `cd ~/oculus-app && UV_THREADPOOL_SIZE=1 /usr/local/bin/node --v8-pool-size=1 --disable-wasm-trap-handler packages/api/dist/with-env.js ~/oculus.env -- /usr/local/bin/node --v8-pool-size=1 --disable-wasm-trap-handler --wasm-max-mem-pages=2048 packages/api/dist/cgi-cron.js >> ~/oculus-cron.log 2>&1`
   - every 5 minutes, updates from GitHub (below; it checks GitHub about
     every half hour, or within 5 minutes of "Check for updates"):
     `bash ~/oculus-app/deploy/siteground/update.sh --when-due`

   Each run of the first is recorded (T-111e). System settings › Health and
   the Problems list warn when it hasn't run for three of its turns (at
   least 15 minutes), when its runs are cut off before they end, or when
   the last one failed. If your host only allows cron every 15 minutes (or
   another interval), set `OCULUS_CRON_EVERY_MINUTES` to it in
   `~/oculus.env`, so the warning waits for three of those.

   PHP's own limits apply to every request first (T-111g): one request can
   carry no more than `post_max_size`. A record's larger files are sent in
   pieces (S-3110), up to Oculus's own limit (`OCULUS_FILE_MAX_MIB`, 2 GiB
   unless set); deed scans, site images and imports are sent in one request,
   so `post_max_size` is their limit. System settings › Health shows both. To
   raise it: Site Tools › Devs › PHP Manager › PHP Variables.

   **Large files go through a folder, not memory (S-199, D-282).** A
   request's body over 256 KiB (an upload) is copied by `index.php` in small
   pieces to a file of its own in `~/.oculus-bodies` (made mode 700; the
   file mode 600; `OCULUS_BODY_DIR` in `~/oculus.env` names another folder,
   an absolute path outside `public_html`, a real folder and not a link,
   that only this account may open (mode 700)), and Oculus reads it from there; an answer over 256 KiB (a PDF, a
   scan) comes back the same way. So `memory_limit` no longer limits
   uploads (an `index.php` from before S-199 held each upload in memory four
   times, and a 6 MB PDF ran out of memory). Each file is deleted when its
   request ends; cron deletes any left behind (older than six hours). The
   folder needs free space for the largest upload twice over while it
   arrives (PHP's own copy and this one).
6. **The page cache.** SiteGround's Dynamic Cache once served the same answer
   to two requests. `index.php` now marks every answer `Cache-Control:
   private, no-store` unless Oculus says it is public, but also turn the
   Dynamic Cache off for this subdomain (Site Tools > Speed > Caching), or
   exclude it.

Errors from Node go to `~/oculus-cgi.log`.

**What is left to do?** `node ~/oculus-app/packages/api/dist/server-check-cli.js` looks at the database's version, restoring, backups from cron, the OAI-PMH line, new crashes and the always-running app, changes nothing and says what to do in plain words (S-176, docs/SERVER-CHECK.md).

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

## Public sites at a path (no subdomain per site)

A site's public pages can live under the admin's own address, Omeka S-style
(D-230): `https://oculus.example.org/archives/` for one site,
`https://oculus.example.org/cemetery/` for another, staff staying at
`https://oculus.example.org/`. No new subdomain is needed.

1. **A third database user, the public reader.** In Site Tools > Site >
   PostgreSQL, create a user (label it `oculus_reader`), letters and digits
   in its password, and add it to the database. Then, as the owner:
   `node packages/api/dist/with-env.js ~/oculus-owner.env -- node packages/db/dist/grant-cli.js --reader READER`
   SiteGround gives this user CREATE too; `OCULUS_ALLOW_HOST_WRITER_CREATE='on'`
   (already set for the writer) accepts that for the reader the same way.
2. **In `~/oculus.env`:**
   `OCULUS_PATH_SITES='archives=<site id>'` (the site's ID is in the admin,
   Settings > Sites; the name is lower-case letters, digits and hyphens, not
   one Oculus uses itself) and
   `OCULUS_PUBLIC_DATABASE_URL='postgresql://READER:PASSWORD@localhost:5432/DBNAME'`
   (the password percent-encoded, as for the writer).
3. Reload `https://oculus.example.org/archives/`. "View public site" in the
   admin now opens it.

The trade-off: public pages then share the admin's address, so the staff
sign-in cookie travels with them. Oculus keeps public pages free of inline
script and needs its anti-forgery header for every staff change, but separate
hosts are safer; D-230 says what remains.

### The public sites' fixed files (S-186a, D-254)

Nothing to set up. The first time a visitor's browser asks for a site's
stylesheet, scripts, fonts or icons, Oculus answers it and `index.php` keeps
a copy in `public_html/oculus-cache/<site name>/`. Every later request for
the same file is answered by the web server from that copy in a few
milliseconds, without starting Oculus. The stylesheet and scripts are asked
for with their content's version (`site.css?v=…`), so a changed theme is a
new address and never an old copy. `update.sh` clears the fonts' and icons'
copies at each update. The folder is safe to delete at any time: the copies
come back as they are asked for. `OCULUS_STATIC_CACHE='off'` in
`~/oculus.env` stops new copies.

Public cards' pictures (S-258, D-390) are kept the same way, in
`oculus-cache/<site name>/card/`, once the background job has made a card's
480-pixel picture, for sites open to everyone (never one behind a password),
and only when `OCULUS_WEB_DIR` is set (Oculus must reach the folder to take
them away). Every change made through Oculus (any request but a GET or HEAD:
saving, publishing, withdrawing, a site's settings) takes every card's copy
away at once (index.php around the request, and Oculus itself once the
change is done), and so do a file found infected by the virus scan,
`npm run holds` and `npm run files:purge`; cron deletes card copies older
than an hour whatever happened, so a
withdrawn picture is never served from a copy. After restoring a backup or
changing the database by hand, delete `public_html/oculus-cache`.
`OCULUS_CARD_COPIES='off'` stops card copies alone.

A site's own pictures (S-996, D-1149), such as those on its home page, are
kept there too, in `oculus-cache/<site name>/card/media/`, at the version its
pages link (`/site/media/<id>?v=<n>`), by the same rules: only on a site open
to everyone and, with the virus scan on, only once found clean. They go with
the cards at any change, so one removed, replaced or found infected is never
served from a copy; cron deletes any older than six hours.

The page builder's stylesheet (S-1290) is kept by those rules as well, in
`oculus-cache/<site name>/card/style/`, because it holds the site's own header
and footer: locking the site takes it away with the rest. Its address carries
its content's version (`site/blueprint.css?v=…`). The other scripts and styles
a page may load (`tags.js`, `insights.js`, `in-person.css`, `exhibit-cards.css`,
`exhibit-cards.js`, `cards.js`, `live-map.js`, `live-map.css`) hold nothing private and are kept with `site.css`. A site's own icon is linked at its
version, so it is kept with the site's pictures.

This works for every site with a public address, whether its name is in
`OCULUS_PATH_SITES` or was given in Oculus (Settings › Sites): Oculus tells
`index.php` which site each answer is for (S-233, D-310). Each site's folder
remembers which site it was made for (a `.htowner` file the web server never
serves); if the name is later given to another site, or taken away, the old
copies are removed the first time one of its pages is asked for. Copy the
new `index.php` into `public_html` when you update past S-233; until then the
old one keeps copies only for the names in `OCULUS_PATH_SITES`, as before.

**Whole pages** (S-1004, D-983) are kept there too, in
`oculus-cache/<site name>/card/page/`: the sites' own pages, Browse and the
other lists, and each record's page. `index.php` answers the next visitors
from them in a few milliseconds, without starting Oculus; its answer carries
`X-Oculus-Saved: 1`. Only a visitor with none of Oculus's cookies gets one or
has one made, only on a site open to everyone, and never a page with a form.
They go with the cards: any change made through Oculus takes every one away
at once, and so does a file added in the background. A list or one of the
site's own pages is shown for an hour at most, a record's page for six, none
past the organization's midnight (an item's season may end with the day), and
none after an update. A site with more than one language keeps a copy for each
way a browser asks for one. A copy made before the last change is refused even
if it was left behind. System settings > Health shows how many are kept, with
a switch and **Clear saved pages**; `OCULUS_PAGE_COPIES='off'` in
`~/oculus.env` turns them off on the server. Visits to them are noted in
`~/.oculus-saved-visits` (the page, the day and the referring site, nothing
about the visitor) until the background job adds them to the statistics. On a
site that counts its visitors, the message each page sends as it is left waits
the same way in `~/.oculus-kept-hits` (S-1428).
Saved pages need `OCULUS_WEB_DIR`, and stop with `OCULUS_CARD_COPIES='off'`
or `OCULUS_STATIC_CACHE='off'` too.

To check it: open a public page, then in the browser's developer tools
(Network) reload; `site.css` should answer in a few milliseconds, and the
folder `public_html/oculus-cache/` should hold the site's name.

## The always-running app (faster pages; optional)

Without it, every request starts Oculus anew: about a second each, and only
about six at once (S-186, D-254). SiteGround's GoGeek plan can keep up to ten
Node.js apps running. With Oculus kept running as one of them, `index.php`
hands each request to it instead, and pages answer in a fraction of a
second. If the app stops, or is a different version from the site (just
after an update), `index.php` simply starts Oculus for each request as
before: the site never goes dark.

**1. Settings (over SSH, once).** Make a long random token:

    openssl rand -hex 32

and add three lines to `~/oculus.env` (the token is a password: never put it
anywhere else):

    OCULUS_ALWAYS_ON_TOKEN='<the 64 letters and digits it printed>'
    OCULUS_ALWAYS_ON_PORT='3186'
    OCULUS_ALWAYS_ON_URL='http://127.0.0.1:3186'

**2. The app (Site Tools > Devs > Node.js).** Create an application:

- **Folder** (application root): `/home/<your user>/oculus-app`, the folder
  update.sh keeps on the version in use. (If the screen won't take it, use
  `/home/<your user>/oculus-src`; then restart the app there after each
  update.)
- **Start command** (or startup file): `node packages/api/dist/always-on.js`
  (startup file `packages/api/dist/always-on.js`; `npm start` runs the same).
  Keep this name: when the build has made `always-on.bundle.js` (the app in
  one file, S-268), the app moves to it by itself at its next restart after an
  update, and a host start always uses the plain file, which always works.
- **Node.js version:** 22 or newer.
- **Port:** `3186`, the same as in the settings. If the screen chooses the
  port itself, put that number in `OCULUS_ALWAYS_ON_PORT` and
  `OCULUS_ALWAYS_ON_URL` instead.
- **No build command and no other settings:** update.sh builds it, and the
  app reads `~/oculus.env` itself. (Only if the screen asks: `HOME` is
  `/home/<your user>`.)

Start it. If SiteGround offers only a "Node.js project" from GitHub
(Client Area > Websites > Node.js Projects) rather than an app in your own
folder: repository `hirejohndougan-art/Oculus`, branch `main`, build command
`npm ci --no-audit --no-fund && npm run build:server`, start command
`npm start`, and every line of `~/oculus.env` as its environment variables
(the same files folder, `OCULUS_FILES_DIR`), with `OCULUS_ALWAYS_ON_URL` in
`~/oculus.env` set to the project's address. Such a project deploys `main` by
itself, so it is used only while it is the same version as the site.

**3. Check it.** In the admin, System settings > Health, press "Check now":
**Always-running app** should say OK, "the always-running app". Anything
else names what is wrong (not answering, another version, another files
folder, the token) and the fix. From SSH:

    curl -s -H "x-oculus-always-on-token: <token>" http://127.0.0.1:3186/oculus-always-on/health

answers `{"oculus":"always-on","version":"…",…}`.

**How to tell it is working:** pages and the admin answer in well under a
second; `~/.oculus-always-on-down` doesn't exist (index.php leaves that note
for 30 seconds whenever the app didn't take a request, saying why).

**After an update,** update.sh asks the app to restart on the new version
(its log says "asked the always-running app … to restart"); meanwhile
requests are answered the old way. If the app runs somewhere update.sh can't
reach, the log says to restart it in Site Tools.

**A site's public address given in Oculus** (Settings › Sites, or the
connector) works in the app without a restart: it reads the addresses again
every few seconds, and at once after a change made through it (S-234,
D-310). A change to `~/oculus.env` itself (`OCULUS_PATH_SITES` among others)
still needs the app restarted in Site Tools.

**To turn it off,** remove `OCULUS_ALWAYS_ON_URL` from `~/oculus.env` and stop
the app.

The app answers only requests carrying the token: anything else, even its
own health check, gets "not found". It listens on 127.0.0.1 unless the host
gives it a port (`PORT`) or `OCULUS_ALWAYS_ON_HOST` says otherwise.

## The Claude connector (T-128, D-240)

Claude's apps reach Oculus at `https://oculus.example.org/api/mcp` and sign
in with "Sign in with Oculus". Apache doesn't hand the `Authorization`
header to PHP by itself: the `.htaccess` here passes it on (the
`RewriteRule … E=HTTP_AUTHORIZATION` lines). `update.sh` keeps the web
folder's `index.php` and `.htaccess` up to date with each release (only
when they are Oculus's own), so once this version is installed nothing
more needs copying by hand.

## Updates

`deploy/siteground/update.sh --when-due`, run by cron every 5 minutes, checks
GitHub about every half hour, or at its next run after a system manager
presses **Check for updates** or **Update** (System settings > Updates, which leaves
`oculus-update-request` beside the status file; where the host lets the
web request start a process, that press also starts the job at once, and
cron takes the request if it can't or the host stops it: T-125b, D-435;
`OCULUS_UPDATE_START_NOW=off` leaves it to cron). It keeps the site on
the latest `main` from GitHub (D-227; the desktop version does the same,
D-221). It follows `main` as it is: what the nightly sessions merge there
reaches the site within half an hour, without a review (D-003).
**Check for updates** only looks (S-3130): what it finds waits on the page, with
what it brings, until Update is pressed or cron's next half-hourly run. With
"Install updates automatically" off (`oculus-update-ask-first` beside the status
file), every update waits for Update, except one that changes only the
project's notes. Every run's progress is on the page, and
`oculus-update-history.json` keeps what the last ten brought, read from
`~/oculus-update.log`.

- **Two copies take turns.** `~/oculus-src` and `~/oculus-b`; `~/oculus-app`
  links to the one in use, and `index.php` and cron go through the link. An
  update is fetched, installed (`npm ci`) and built in the other copy, and
  only then does the link switch, in one step. If GitHub can't be reached or
  the build fails, the site stays as it was and `~/oculus-update.log` says
  why.
- **Built once, on GitHub** (S-188c, D-309). Each commit on `main` is built
  by the project's GitHub workflow and published on the release
  `server-builds`. The update downloads the build for its commit (it needs
  `curl`, `sha256sum` and `tar`, which SiteGround has), checks its SHA-256
  and contents, and unpacks it instead of running `npm ci` and Vite here.
  If GitHub hasn't published it yet, the cron job waits up to 30 minutes after
  the commit (`OCULUS_BUILD_WAIT_MINUTES`), trying again at each run, before
  building here as before. A run you start (by hand, `--migrate`, or the
  admin's Update button) checks once and, with no published build, builds
  here at once and says so (S-328, D-348): a few minutes instead of half an
  hour of silence. A bad
  archive is refused and built here too. `OCULUS_BUILD_DOWNLOAD='off'` in the
  cron job's environment turns downloads off; a fork's own workflow publishes
  its own builds, found from the copy's `origin`.
- **Fast-forward only.** If `main`'s history was rewritten, nothing is
  updated and the log says a person must look.
- **Database changes wait for you.** An update that adds files to
  `packages/db/migrations` isn't installed by cron: the site stays on its
  version and the log says so once. Then, over SSH, put the owner's settings
  back in `~/oculus-owner.env` (`OCULUS_DATABASE_URL` as the owner,
  `OCULUS_WRITER_ROLE`, `OCULUS_HOST_MANAGED_SCHEMA='on'`,
  `OCULUS_ALLOW_HOST_WRITER_CREATE='on'`) and run the update:

  ```bash
  (umask 077; cat > ~/oculus-owner.env)   # paste the settings, then Ctrl-D
  chmod 600 ~/oculus-owner.env
  bash ~/oculus-app/deploy/siteground/update.sh --migrate ~/oculus-owner.env
  ```

  The parentheses keep `umask 077` to that one command (S-623): run on its
  own, it stays set for the window, and files written later (by hand or by
  anything you start there) become unreadable to the web server, which then
  answers 403 for every page. update.sh sets the web folder's files to 0644
  and folders to 0755 itself whatever the window's umask, and checks
  `index.php` and `.htaccess` after switching over.
  It builds the update, backs up the database into `~/oculus-backups`, runs
  its migrations and the writer's grants as the owner, switches over, and you
  delete the file again. The owner's password never stays on the server for
  cron.
- **Or update from the admin** (T-126, D-308; S-330, D-349). System
  settings > Updates shows the running and the available version in words
  (the website's version, the commit's date and time like `2026.12.07.1620`,
  and the database's version, the newest migration's number), how many
  database changes the update has, and a short list of what it brings (the
  roadmap tasks finished in between). Press **Update**. For an update with
  database changes you sign in again (your password and code) and give the
  database owner's user name and password (put the user name, never the
  password, in `~/oculus.env` as `OCULUS_OWNER_ROLE='OWNER'` and the tab fills
  it in; you can still change it there, S-263). You don't need to keep the page
  open: if the update job (cron) isn't listening yet, a small courier process
  on the server holds the password in memory only (never in a file, its
  command line or its settings) and hands it to the job over a private
  socket when the job starts (within 5 minutes), then exits; the job uses it
  in memory for the backup, the migrations and the writer's grants, switches
  over, and forgets it. The tab shows each step with when it began, the time
  since the start and the job's last sign of life (it touches its progress
  file every 15 seconds); any page, or a later visit, shows the same. When it
  finishes or fails, every system manager sees a notice in the admin until
  they close it. If the host won't let Oculus start the courier, the tab says
  so and asks you to keep the page open until the job takes the password, as
  before. If anything fails the site stays on its version and the tab names
  the backup. The cron job must run `update.sh --when-due` every 5 minutes.
  Anyone who can run code as your hosting account could intercept the
  password (as they could read `~/oculus-owner.env` during an SSH install),
  and the first install of a version with this button still goes over SSH.
  If your browser offers to save the owner's password, say no.
- **Or save the owner's sign-in, an option** (S-598, D-557). On System
  settings > Updates, "Saved database owner sign-in" (or the "Remember"
  box in the update form) saves the owner's user name and password on the
  server, so later database updates install with one press of **Update**
  and nothing typed. Oculus checks them against the database first, seals
  the password with `OCULUS_SECRET_KEY` and keeps it in
  `.oculus-update-handoff/owner-saved.json` beside the update status file
  (the folder 0700, the file 0600), never in the database. **Forget the
  saved sign-in** on the same tab removes it at any time. The change log
  says who saved, used or forgot it, never the password. Said plainly:
  anyone who gets into your hosting account's files (including
  `~/oculus.env`) can open it and take full control of the database. If you
  change the owner's password in Site Tools, the next update says the saved
  one was refused and forgets it; save the new one. If you change
  `OCULUS_SECRET_KEY`, the tab says the saved sign-in can't be opened:
  forget it and save it again. The first version with this option is
  installed the usual way (it is the running copy that opens the saved
  sign-in).
- **The backup before a database change** (D-271). If Oculus can't make it
  (no `pg_dump` as new as the database; the command says so), nothing
  changes. Make a backup yourself in Site Tools >
  Security > Backups > Create (check that a backup's Restore Databases lists
  your PostgreSQL database), then run the same command with
  `--host-backup-confirmed` added at the end. If PostgreSQL's client tools
  are installed somewhere Oculus doesn't look, put `PG_BIN='/their/bin'` in
  the owner's settings file (and in `~/oculus.env`, which the Health
  screen's Backups line reads). Each backup stays in `~/oculus-backups`
  until you remove it: keep the last few and delete older ones, as your
  account's disk space allows.
- **In the admin:** System settings > Updates shows the version running,
  the last check and anything waiting for you, from the status file the
  script writes after every run (`~/oculus-update-status.json`). Tell the
  server where it is: `OCULUS_GIT_UPDATES_STATUS='/home/USER/oculus-update-status.json'`
  in `~/oculus.env` (D-229). The tab warns when the job hasn't run for two
  hours.
- **To stop updates**, remove the cron job. To stay on another branch, set
  `OCULUS_UPDATE_BRANCH` in the cron line (`OCULUS_UPDATE_BRANCH=x bash …`).

## The other app at the top of `~/www`

If `~/www/.htaccess` belongs to another app (an Omeka install, for example),
its rewrite rules also apply to this subdomain's folder unless the
subdomain's own `.htaccess` turns the rewrite engine on itself, and they can
send every `.php` request here to that app's missing `index.php` (a 404).
`htaccess.txt` has `RewriteEngine On`: keep it.

## Checking what the host allows

After setup, and whenever something stops working, run the host check
(T-111a). It tries each thing for real and prints, for every feature, what
is in use (OK, FALLBACK, WARNING or STOP) and a plain fix:

    cd ~/oculus-app && /usr/local/bin/node packages/api/dist/with-env.js ~/oculus.env -- /usr/local/bin/node packages/api/dist/host-check-cli.js --one-request

It never prints a setting's value and changes nothing. System managers see
the same results under System settings › Problems › Run the checks.

## Threads: about 80 per account

SiteGround caps the threads an account runs at about 80, and Node starts
about 11 by default, so a page that fires several requests at once, plus the
cron job, ran the account out (Dec 3: "fork: Resource temporarily
unavailable", and "Something went wrong" in the admin). So:

- `index.php` starts each request's Node with `--v8-pool-size=1` and
  `UV_THREADPOOL_SIZE=1` (about 5 threads), and lets at most
  `OCULUS_MAX_PROCESSES` (default 6) run at once; the rest wait their turn
  (up to 25 seconds, then "Oculus is busy").
- The cron lines above pass the same settings; `update.sh` holds npm and the
  build to few threads.
- If the account runs out anyway, `kill -TERM -1` over SSH (a shell builtin,
  so it works when nothing else can start) stops everything the account runs;
  the site starts again with the next request.

## Known gaps and limits

- **Copy `index.php` and `htaccess.txt` again by hand** when they change:
  the update script updates Oculus, not the files in `public_html` other
  than the admin's built files.

- **Limits on SiteGround's shared plans:** about 80 processes for the
  account (each page is one Node process while it runs), about 0.6–0.7 s and
  130 MB of memory per request, and PHP's `post_max_size` caps the size of
  one request, not of a record's file (sent in pieces, S-3110; `upload_max_filesize` isn't
  used; since S-199 `memory_limit` isn't either). An answer Oculus sends is
  still held once in Node's memory while it is made (S-224).
- Every request starts the server again, so pages are slower than a normal
  install. The writer check (D-067) runs alongside that start each time,
  adding about one query.
- Anything kept in memory between requests starts empty each time. The
  limits that must hold are counted in the database here instead (T-111b):
  sign-in, code, set-up and password-reset posts per address (and per IPv6
  /48), and the online deed form's sends per address and per site. The
  per-session API brakes and the public pages' per-address brakes are still
  kept in memory, so they don't hold here; the host's own limit on processes
  per account is the brake for those.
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
