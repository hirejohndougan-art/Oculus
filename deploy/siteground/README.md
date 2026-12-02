# Oculus on shared hosting (SiteGround)

**BUILT, NOT REVIEWED (John, 2026-12-01).** Bug and security checks come later.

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

## Set up

1. Clone the repo to `~/oculus-src`, then `npm ci && npm run build` there.
2. Create a PostgreSQL database in Site Tools (Site > PostgreSQL), fill in
   `~/oculus.env`, and run `npm run setup` / `npm run db:migrate` as the docs
   for a server install describe.
3. Copy `index.php` and `htaccess.txt` (as `.htaccess`) into
   `~/www/<subdomain>/public_html`.
4. In Site Tools > Devs > Cron Jobs, every 5 minutes:
   `cd ~/oculus-src && set -a && . ~/oculus.env && set +a && node packages/api/dist/cgi-cron.js`

Errors from Node go to `~/oculus-cgi.log`.

## Known gaps (for the later review)

- Every request starts the server again, so pages are slower than a normal install.
- Anything kept in memory between requests starts empty each time; the
  sign-in rate limits (rate-limit.ts) are among them, so they don't hold here.
- Uploads pass through PHP, so the host's upload size and time limits apply.
- The file scans, file sweep and updates' timers only run while a request or
  the cron run is open.
