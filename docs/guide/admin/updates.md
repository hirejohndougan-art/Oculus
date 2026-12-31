# Updating Oculus

How an install gets a new version, in each way of running it. Every update is a risk to weigh: Oculus follows the project's `main` branch, which new work is merged into every night, and it is not deployed anywhere yet (December 2026). Make a backup before you update.

## What an update can contain

- **New code only.** Safe to install at any time; the server restarts on the new version.
- **Database changes** (new files in `packages/db/migrations`). They run as the database owner, one after another, each checked before it runs. Oculus makes a database backup first; if it can't, nothing changes and it says why. After the migrations, the writer role is given its rights again.

## Ways to update

| Way you run Oculus | How it updates |
|---|---|
| One computer | Close Oculus and start it again: it pulls the latest from GitHub, builds what changed and backs up the database before a database change. Details in [the desktop guide](../../DESKTOP.md#updating). |
| Shared hosting (SiteGround style) | `deploy/siteground/update.sh --when-due` run by cron every 5 minutes: it checks GitHub about every half hour, builds in a second copy of Oculus and switches over in one step. A database change waits for you: run `update.sh --migrate` with the owner's settings, or press **Update** in System settings › Updates. |
| A server you run | By hand: back up, `git pull --ff-only`, `npm ci`, `npm run build`, `npm run db:migrate` (as the owner), `node packages/db/dist/grant-cli.js <writer role>`, then restart the service. Or upload a signed update package in the admin (below). |

## System settings › Updates

**Updates** has its own tab in the first row of settings, with a dot when an update is ready. System managers see the version running, the version available, how many database changes it has and a short list of what it brings. On shared hosting **Update** starts it: for a database change you sign in again and give the database owner's user name and password. The password is held in memory only, for the one run, and never written to a file or a command line; you needn't keep the page open. The tab shows each step with its time and the job's last sign of life, and every system manager sees a notice when it ends. If your browser offers to save the owner's password, say no.

Signed update packages (for servers with `OCULUS_UPDATE_DIR` and `OCULUS_UPDATE_KEYS` set, [Settings](settings.md#updates-from-the-admin)) are accepted only if signed by a key you trust. The project's own release steps are in `docs/RELEASING.md`.

## If an update fails

- The site stays on the version it had. Read the update log (`~/oculus-update.log` on shared hosting) and the progress and status files the tab shows.
- A failure after a database backup names the backup. To go back, restore it ([Backups and restoring](backups-and-restoring.md)): everything since the backup is undone.
- If GitHub can't be reached, or `main`'s history was rewritten, nothing is installed and the log says a person must look.
- After any update, open System settings › Health, which has the Problems list too. Copy new `index.php` and `.htaccess` files from `deploy/siteground/` by hand on shared hosting when they changed (the update script keeps Oculus and the admin's built files up to date, not every file in `public_html`).

## Stopping or slowing updates

On shared hosting remove the cron job to stop them, or set `OCULUS_UPDATE_BRANCH` to follow another branch. On one computer set `"updateFromGitHub": false` in `desktop.json`. On a server you run, update when you choose.

Updates follow `main` as it is, without a review of each night's work (D-003). If that is too fast for you, follow signed releases instead, or update by hand on a schedule you set.
