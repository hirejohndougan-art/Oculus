# Checking the server's set-up (S-176, T-051)

One command looks at what is left to set up on a shared host such as SiteGround, and says in plain words what is fine and what to do about the rest. It takes about ten seconds.

**It only looks.** It changes no file, setting or record. It never shows a password, a key, a name, an address or a line of any file, so its answer is safe to copy to Claude.

## Run it

1. Open a terminal on the server: in Site Tools, **Devs › SSH Keys Manager** gives the address to connect to, and you connect as you did to install Oculus.
2. Paste this line and press Enter:

   ```bash
   node ~/oculus-app/packages/api/dist/server-check-cli.js
   ```

3. Read each part. **FINE** needs nothing. **TO DO** has numbered steps, with lines to copy and paste. **NOT CHECKED** says what got in the way.
4. After doing a step, run the same line again. When everything is fine it says "Everything here is fine."

If it says "Cannot find module", the site doesn't have this version yet: update Oculus first (System settings › Updates).

## What it looks at

| Part | What it means when it's fine |
| --- | --- |
| PostgreSQL's version | The database is version 15 or newer. |
| Putting a backup back | The database users this host makes can be used to restore a backup here. |
| Backups from cron | The backup tools are there for scheduled jobs, new enough for the database, and one backup has really been made that way. |
| Sharing records (OAI-PMH) | `OCULUS_OAI_ADMIN_EMAIL` is on a line of its own in `~/oculus.env` and is one plain address. |
| New crashes | `~/oculus-cgi.log` has no crash from the last 7 days. |
| The always-running app | It answers, and is the same version as the site. It's optional: the site works without it, more slowly. |

## For the Dickinson site

- **Sharing records:** when a step says to add your public contact address, it is `info@dickinsonhistoricalsociety.org`. Then open https://oculus.dickinsonhistoricalsociety.org/archives/oai?verb=Identify: it should show a page of tagged text (XML), not "page not found".
- **The always-running app** takes about 15 minutes in Site Tools; do it step by step with Claude.

## Options

- `--days 30` counts crashes from the last 30 days as new (7 unless you say).
- `--settings /path/to/file` reads another settings file than `~/oculus.env`.
- **To try a real spare database** for restoring: make an empty database and a user of its own in the host's PostgreSQL screen, and put its address in `~/oculus-restore.env` (mode 600) as `OCULUS_DATABASE_URL='postgresql://USER:PASSWORD@localhost:5432/DATABASE'`. The check then judges that one. Delete the file afterwards.
- In scripts: it exits 0 when all is fine, 1 when something needs a look, 2 when it couldn't run.

`npm run host:check` is the other check: whether Oculus can run on a host at all (memory, mail, files). This one is about finishing the set-up.
