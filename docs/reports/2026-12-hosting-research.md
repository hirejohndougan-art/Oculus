# Hosting research for T-111: what breaks Oculus on real hosts, and what to try next

John, 2026-12-01 19:22 CT: "do a comprehensive search on hosting services and their forums and figure out what all to add … I want most users to be able to install this and it self solve most of the issues. If one thing doesn't work then it tries the next until it works."

Researched 2026-12-01 from host documentation, knowledge bases and support forums (cPanel, CloudLinux, LiteSpeed, Plesk, Hostinger, Bluehost, A2/hosting.com, Namecheap, InMotion, DreamHost, GoDaddy, DigitalOcean, Render, Railway, Heroku, Cloudflare, Neon, Supabase, PgBouncer, AWS RDS). Sources are at the end. Facts about a host's plans change; the host check (T-111) must test for real and never rely on this list.

## What Oculus needs, and what that rules in or out

Oculus needs: Node 22 or newer, PostgreSQL 15 or newer, a writable folder outside the web root for files, a way to run background jobs, outgoing email, and (for updates) outgoing HTTPS. It uses no PostgreSQL extensions and no WebSockets, which helps a lot on shared hosting. It does use session-level advisory locks in migrations and backups, and `SET search_path` in places, which matters behind connection poolers (below).

## Findings, grouped by layer, each with the ladder to try

### 1. Running Node at all

**What hosts do:**
- **cPanel/CloudLinux "Setup Node.js App" and Plesk's Node.js extension run apps under Phusion Passenger.** The app must not bind its own fixed port; Passenger gives it one (or the app calls `listen()` on what it's given), the startup file defaults to `app.js`, and restarts happen from the panel or by touching `tmp/restart.txt`. A fixed `listen(3000)` gives a 503. Plesk can't start an ES-module startup file directly (`ERR_REQUIRE_ESM`); a small `.cjs` file that `import()`s the real one is the documented fix.
- **SiteGround** lets Node run but not listen (`listen EPERM`), which is why SH-1's one-request mode exists.
- **Hostinger** runs Node only on Business and Cloud plans, as one long-running process per site, with a shared process limit, a 120-second cap per request, and no always-running background workers.
- **Some hosts kill long-running processes on a schedule** (A2/hosting.com says so outright and recommends the Node.js Selector or a cron that restarts the app).
- **No Node on the plan at all:** DreamHost shared hosting (Node only on VPS and dedicated); Hostinger's cheaper web plans.
- **New "upload a zip" Node platforms** (GoDaddy Node.js Hosting, generally available August 2026, runs Node 22; Hostinger's web-app hosting) come with managed **MySQL**, not PostgreSQL.

**Ladder (serving):**
1. Listen on the port the platform gives (`PORT`, then `OCULUS_PORT`), on the address it expects. Covers VPS, Docker, Render, Railway, Heroku, DigitalOcean App Platform, Fly.
2. **Passenger mode:** ship a `app.cjs` startup file that detects Passenger and listens the way it wants; restart by touching `tmp/restart.txt`. Covers cPanel/CloudLinux, Plesk and other Passenger hosts.
3. **One-request mode** (SH-1) through PHP, when Node can't listen and there's no Passenger.
4. **Nothing works:** say plainly that this plan can't run Oculus, name the kind of plan that can, and offer the desktop version.

### 2. Installing and building on the host

**What hosts do:**
- **`npm install` and builds run out of memory** on shared hosting; cPanel documents "Run NPM Install" failing on LVE memory limits, and forums are full of `Killed` / exit 137 builds.
- **Inode limits:** Bluehost allows 50,000 files and folders per cPanel account; Network Solutions 200,000; others similar. A Node app's `node_modules` alone can pass 100,000.
- **Hidden `/proc`** (SiteGround) breaks native tools such as SWC.
- **`/tmp` mounted `noexec`** stops native modules that unpack there; setting `TMPDIR` to a folder in the user's home is the known workaround.
- **Node versions differ per host and per app** (CloudLinux's Node.js Selector picks the version per application).

**Ladder (installing):**
1. **Never build on the server.** Install from a release zip with the built admin and only production dependencies, already pruned (T-060's releases). Count its files and say so before unpacking.
2. Before unpacking: check free space and, where it can be read, the inode quota; stop with the numbers if it won't fit.
3. Set `TMPDIR` to a folder inside Oculus's own data folder at start.
4. Check the Node version and tell the user which one to pick in their panel.
5. Keep native modules out of the server's required dependencies (pure JavaScript fallbacks), so nothing needs compiling.

### 3. The database

**What hosts do:**
- **Many shared hosts offer no PostgreSQL:** Hostinger (VPS only), DreamHost shared, and the new zip-upload Node platforms (MySQL only). Others offer it through cPanel (InMotion, A2/hosting.com, SiteGround), but only if the host has turned it on, and versions can be old (reviews have reported 8.4 and 9.6 on shared plans in past years).
- **cPanel-style panels create the users; customers can't `CREATE ROLE`** and have no superuser. Oculus's separate writer, public reader and restore roles have to be made in the panel by hand.
- **Host-owned `public` schema and grants to hidden roles** (SiteGround; see T-111's install findings).
- **Managed PostgreSQL** (Neon, Supabase, RDS, DigitalOcean) works from anywhere but brings its own rules:
  - **TLS required**, and Neon routes by SNI, so the client must send the host name (`sslmode=require` or stricter).
  - **Scale to zero:** Neon suspends after 5 minutes idle by default, so the first connection after a pause takes longer and can time out with short connect timeouts.
  - **Poolers in transaction mode** (Supabase's shared pooler on port 6543, PgBouncer, Neon's `-pooler` host) break session-level advisory locks, session `SET`, `LISTEN/NOTIFY` and (in some versions) prepared statements. Providers say to run migrations over the direct connection.
  - **No real superuser:** RDS's `postgres` is not a superuser but can create roles; other providers vary.
  - **Small connection limits** on cheap tiers.

**Ladder (database):**
1. PostgreSQL on the same host, version 15+ (refuse older, with the version found).
2. Roles: if the owner can `CREATE ROLE`, make them; if not, print the panel steps ("make three users named …, give each access to this database") and check each login once they exist. There is no single-role mode (it would weaken security; decided, Q-29).
3. No PostgreSQL on the host, or too old: guide the user to an outside managed PostgreSQL, and check it:
   - TLS on and the certificate checked; SNI sent.
   - A longer connect timeout with retries, so a sleeping database wakes up instead of failing setup.
   - **Detect a transaction-mode pooler** (port 6543, a `-pooler` host name, or a test that a session `SET` doesn't survive to the next transaction). Migrations, backups and anything that takes a session advisory lock use the direct URL; if only a pooled URL is given, refuse with the exact fix.
   - Read `max_connections` and size Oculus's pools under it.
4. Host-managed schema (SiteGround): the opt-in from T-111's install findings.

### 4. The web server, firewalls and caches in front of Oculus

**What hosts do:**
- **ModSecurity and other web application firewalls** give 403 (sometimes 404 or 500) for legitimate requests: JSON POSTs, PUT and DELETE methods, custom headers, and form text that looks like SQL or HTML. On shared hosting the customer usually can't change the rules; the host whitelists a rule ID on request, or offers a per-domain on/off switch in the panel.
- **Server page caches** (LiteSpeed's LSCache on many cPanel hosts, SiteGround's dynamic cache, Varnish) can store and replay dynamic answers unless told not to; LiteSpeed reads its own `X-LiteSpeed-Cache-Control` header as well as `Cache-Control`.
- **Reverse proxies and HTTPS:** behind a proxy that ends TLS, the app sees plain HTTP. Unless it trusts the proxy's `X-Forwarded-Proto`, it won't set secure cookies and nobody can sign in, with nothing obvious in the logs. Trusting every hop lets a client fake its address, which defeats rate limits.
- **Cloudflare** (common in front of small sites): a 100 MB request body limit on Free and Pro, and a 524 when the origin takes longer than the proxy read timeout (100 seconds in older docs, 120 in current ones).
- **Platform timeouts:** Heroku's router ends requests after 30 seconds; Hostinger after 120.

**Ladder (requests):**
1. **Probe the firewall** at setup and from `host:check`: send Oculus's own test endpoint a JSON POST, a PUT, a PATCH, a DELETE, and bodies with SQL-looking and HTML-looking text. Each must reach Oculus.
2. If a method is blocked: **fall back to POST with a method-override header**, accepted only on Oculus's own API, with the same sign-in, CSRF and recent-sign-in checks as the real method. (Decided, Q-30; security-sensitive, so it needs a decision entry and review.)
3. If bodies are blocked: report it and write the host support request (which URL, which method, the time) so the host can whitelist the rule. Never tell users to turn the firewall off for the whole site.
4. **Caches:** every staff, API and signed-in answer carries `Cache-Control: no-store` (or `private`) and `X-LiteSpeed-Cache-Control: no-cache`; the probe makes two requests that must differ.
5. **HTTPS behind a proxy:** the probe compares the scheme and address the browser used with what Oculus sees, and setup sets `OCULUS_TRUSTED_PROXY` to the exact number of hops (never "trust all"). Sign-in refuses with a plain message when the browser is on HTTPS but Oculus sees HTTP and no trusted proxy is set.
6. **Upload and time limits:** find the real body limit (Cloudflare, PHP in one-request mode, the host's proxy) by test, and **upload in chunks** under it. Keep every request well under the shortest timeout found (30 s on Heroku); long work (EAD import, tiling, fixity) runs as background jobs with progress shown.

### 5. Processes, memory and background jobs

**What hosts do:**
- **CloudLinux limits per account:** physical memory (vendor defaults have ranged from 256 MB to 1 GB), about 100 processes (`NPROC`) and about 20 entry processes (`EP`, concurrent requests). Going over memory kills processes and shows as 500/503 errors; going over processes makes new ones fail to start. LiteSpeed documents idle Node processes piling up under one user until no new ones can start.
- **Cron limits:** at least every 15 minutes on Bluehost and A2/hosting.com shared plans; Namecheap allows no interval under 5 minutes and no more than 5 cron jobs; Hostinger's Node cron jobs run in UTC, stop after 30 minutes and don't get the site's environment variables.

**Ladder (background work):**
1. Timers inside the running server (normal and Passenger mode).
2. Cron, **as one combined job**, that loads its own settings (never relies on the cron environment), works in UTC, catches up on anything missed, takes a lock so two runs can't overlap, and stops well before 30 minutes.
3. **If the host allows only 15-minute cron:** say what that delays (alert emails, scans) on the health screen. Also run due jobs briefly after answering a staff request (with the same lock), so a busy site doesn't wait for cron.
4. **Memory and processes:** read the limits where the host shows them; otherwise test a few safe sizes. Then size the pools, the image-decoder process and its memory cap, and concurrent uploads to fit. Run one decoder at a time on small accounts. Make sure every child process exits when done.

### 6. Files

**What hosts do:**
- **Ephemeral disks on PaaS:** Render, Railway and Heroku wipe files written at run time on every deploy or restart, unless a paid persistent disk or volume is mounted at the right path. Forums are full of lost uploads.
- **Inode limits** (above) matter for **deep-zoom tiles**, which make many small files per image; a few thousand images could use up a 50,000-file account.

**Ladder (files):**
1. The files folder must be writable, outside the web root, and **persistent**. On a known ephemeral platform (detected from the platform's own environment variables), refuse uploads until the files folder is on a mounted volume, and say how to add one.
2. Check free space and files left against the expected size; warn early.
3. **Tiles:** where files are limited, store each image's tiles packed into one file (served by Oculus), or fall back to the plain image viewer for that site. (A design point for the builder's decision entry.)
4. An S3-compatible bucket the organization supplies, for hosts with no lasting disk (decided, Q-31: built now).

### 7. Outgoing connections

**What hosts do:**
- **SMTP ports blocked:** DigitalOcean blocks 25, 465 and 587 on Droplets by default (465 and 587 since March 2025). Mail providers' port 2525 or an HTTPS email API are the usual ways round. Other clouds block port 25.
- **Outgoing HTTPS** may be filtered on some shared plans, which stops update checks, the map service and the Claude connection.

**Ladder (email):**
1. The configured SMTP server and port.
2. If the connection times out: try the same server on 587 (STARTTLS), then 465 (TLS), then 2525, and save the first that works.
3. If none works: say "outgoing email is blocked by your host", queue mail, and **show invitation and password-reset links to a system manager to pass on by hand**, so nobody is locked out.
4. Before giving up on step 3: an email service over HTTPS when the organization gives a key (decided, Q-32: built now).

**Ladder (other outgoing):** each feature that needs the internet (update checks, maps, Claude) checks once, turns itself off with a note if it can't connect, and keeps the manual route (zip upload for updates).

## Decisions (John, 2026-12-01 19:29 CT: "figure out how to solve them yourself")

Decided in the same chat; the full wording is on Q-29 to Q-33 under T-111 in docs/ROADMAP.md.

1. **Only one database user allowed (Q-29):** no single-role mode, because it would run every page as the owner and let the public sites read with staff rights. Setup makes the three roles itself where it can, prints the panel steps where a panel makes users, and otherwise walks the person through connecting an outside PostgreSQL.
2. **Firewall blocks PUT, PATCH or DELETE (Q-30):** try the real method, then POST with an override header, then POST to a reserved path. Staff API only, POST only, and every check of the real route still runs.
3. **No lasting disk (Q-31):** a lasting folder first, then an S3-compatible bucket the organization supplies (private, signed by hand with no vendor SDK, files still scanned and streamed through Oculus), then refuse uploads with the fix.
4. **Every SMTP port blocked (Q-32):** other ports, then an email service over HTTPS (Mailgun, SendGrid, Postmark, Brevo, Amazon SES or a generic webhook) when a key is given, then queued mail with links a system manager passes on by hand.
5. **Naming outside PostgreSQL providers (Q-33):** yes, as examples with no endorsement; the host check tests the database, not the provider's name.

## Not covered

Windows servers (IIS), ARM boards (Raspberry Pi, NAS boxes) and Docker images weren't researched this time.

## Sources

- cPanel: How to install a Node.js application; Out of memory after "Run NPM Install"; PostgreSQL Databases; cron and Passenger community threads — docs.cpanel.net, support.cpanel.net
- CloudLinux: limits documentation; default LVE values; web-interface resource limiting modes — docs.cloudlinux.com, cloudlinux.zendesk.com
- LiteSpeed: CloudLinux troubleshooting (Node process build-up); LSCache controls — docs.litespeedtech.com
- Kualo, Ultra Web Hosting, Softsys, InMotion, Spaceship: Node.js Selector / Passenger guides
- Plesk: Node.js port can't be changed (Passenger); `ERR_REQUIRE_ESM` startup file fix — support.plesk.com
- Hostinger: Node.js limits per plan; databases supported (PostgreSQL VPS only); Node.js cron jobs — hostinger.com/support
- DreamHost: supported technologies on shared hosting — help.dreamhost.com
- GoDaddy: Node.js Hosting FAQ and launch post — godaddy.com
- A2/hosting.com: cron reset to 15 minutes; persistent Node.js apps; inode count — a2hosting.com/kb, kb.hosting.com
- Bluehost: cron job basics; inode limits — bluehost.com/help
- Namecheap: cron job limits; resource limits (LVE); ModSecurity — namecheap.com/support
- Network Solutions: inode limits
- DigitalOcean: Why is SMTP blocked; 2025 release note — docs.digitalocean.com
- Render: persistent disks; community threads on lost uploads — render.com/docs, community.render.com
- Railway: station.railway.com threads on ephemeral storage and volumes
- Heroku: request timeout (H12) — devcenter.heroku.com
- Cloudflare: error 524; error 413; request body limits by plan — developers.cloudflare.com
- Neon: connection errors (SNI), connection latency and scale to zero — neon.com/docs
- Supabase: disabling prepared statements for the transaction-mode pooler — supabase.com/docs
- PgBouncer: features and pooling modes — pgbouncer.org
- AWS: understanding the rds_superuser role — docs.aws.amazon.com
- ModSecurity false positives: cPanel, Plesk, SuiteCRM, ScalaHosting, Ultra Web Hosting, OVHcloud community posts
- Reverse proxy and secure cookies: Express `trust proxy` guides and forum threads
