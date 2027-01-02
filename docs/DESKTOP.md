# Running Oculus on your own computer

Oculus is a web app, but you can run it on one computer and use it in your browser there. Nothing goes on the internet. Your records stay in a PostgreSQL database on that computer (D-088).

These steps are for Windows 11. On a Mac or Linux they are the same, except that in a terminal in the Oculus folder you run `npm ci && npm run build`, then `npm run desktop:database` once, then `npm run desktop` each time.

## What you need, once

1. **Node.js 22 or newer** (26 is best) from https://nodejs.org/, and **Git** from https://git-scm.com/.
2. **PostgreSQL 15 or newer** from https://www.postgresql.org/download/windows/ (the EDB installer, about 10 minutes). It asks you to choose a password for the `postgres` account. Write it down; you need it once, below.
3. **A browser.** Oculus opens in the one you use already; Windows 11 comes with Edge.

## Get Oculus, once

In a Command Prompt:

```
git clone https://github.com/hirejohndougan-art/Oculus.git
```

That makes an `Oculus` folder wherever the Command Prompt was (usually your user folder).

## Start Oculus

Double-click `scripts\start-oculus.cmd` in the Oculus folder. To make a desktop icon, right-click it and choose **Show more options › Send to › Desktop (create shortcut)**. To give the shortcut the Oculus icon, right-click it, choose **Properties › Change Icon… › Browse…**, and pick `design\icon\favicon.ico` in the Oculus folder (T-109).

- The first time it installs what Oculus needs (this needs the internet) and builds Oculus (a few minutes). After an update it builds Oculus again first; it installs again only when the update changed what Oculus needs, so most updates start without the internet.
- **The very first time** it then sets up Oculus's database (T-057). It asks for the `postgres` password you chose when installing PostgreSQL (used once, never saved), then **whether Oculus should ask you to sign in on this computer** (S-3790). Yes: it asks for your organization's name, the first site's name, your name and email, your time zone (press Enter to take this computer's; it decides the day access restrictions end) and a password, and you sign in each time Oculus opens. No: it asks only for the three names, and Oculus just opens (see [Going straight in](#going-straight-in)). It makes three accounts in PostgreSQL just for Oculus (one of them can only read what the public may see, for the public sites), with long random passwords kept in `%APPDATA%\postgresql\pgpass.conf`, and writes `%APPDATA%\Oculus\desktop.json`. If making the database goes wrong, it removes what it made, so you can simply try again. If it was stopped partway (the window closed, the computer restarted) and left Oculus's accounts or an empty database behind, the next try says so and offers to remove them and start again; it only offers when they hold nothing and have no rights anywhere else, and only removes them when you type `yes`. If a setup answer goes wrong (say the two passwords don't match), the database is kept and the next double-click asks the setup questions again.
- Each start also checks access restrictions (T-034f): records whose restriction ended are put back on the public site, and records a new restriction or unsigned deed holds back are taken off it. Each change shows in the record's history.
- Oculus opens in your browser, in front, and the black window closes (S-3790). Unless you chose to sign in, it goes straight in (S-3760; see [Going straight in](#going-straight-in)). When it does ask, you sign in with your password alone: two-step sign-in is optional here (John, 2026-12-01; D-216), and Oculus says so the first time. See [Two-step sign-in on this computer](#two-step-sign-in-on-this-computer).
- **Oculus keeps running when you close the browser.** Its icon beside the clock (Windows may keep it under the **^** arrow; drag it out to always see it) opens it again in the browser, in front. **To stop Oculus, right-click the icon and choose Stop Oculus.** What it says while it runs is in `%APPDATA%\Oculus\oculus.log`.
- On a Mac or Linux there is no icon: Oculus opens in the browser, and Ctrl+C in the terminal stops it.
- **To have a window of its own instead**, as before S-3790, add `"openIn": "window"` to `desktop.json`: an Edge or Chrome window with no tabs or address bar. Closing that window stops Oculus, and the black window stays open behind it. If Windows doesn't let Oculus show its icon, it opens that way by itself.
- Starting it again while it runs just opens it in the browser. It never installs or builds anything under a running Oculus, even after an update: the update is used the next time you start Oculus after stopping it. **One exception:** the first update to this version (from a copy older than it) can't ask whether Oculus is open, and always installs and builds, so close Oculus before starting it that once. And if the launcher's own check can't run (say an install was interrupted), it goes on to install and build again rather than stop, even if Oculus happens to be open: if that happens, close Oculus and start it again.
- If you double-click it twice while it's updating, the second window says to wait for the first.
- With a window of its own on a Mac, quit it with Cmd+Q; closing it isn't enough.
- While it runs, Oculus tidies up by itself: every hour (starting five minutes after it opens) it deletes ended sign-ins and old reset links. There's nothing to schedule (S-063). The "someone is guessing your two-step codes" emails go out only once email is set up (see below); when it is, the ones from the last day are sent and older ones are only recorded.

## Your public sites

Oculus also shows each site's public side, the pages visitors will see, on this computer only (T-071).

- When Oculus starts, the black window lists each one, for example `Public site "Digital archive": http://localhost:4781/`.
- In Oculus, the **View public site** button under the site name opens it in your usual web browser.
- Each site keeps its own address (`localhost` and a number) from one start to the next, so you can bookmark it.
- It shows exactly what a visitor would see: nothing that isn't published, and you aren't signed in there. It opens the site's home page in its theme: the page you published at the address / in Design › Pages, or until there is one, a welcome with the site's name and a link to search the collection.
- Nobody else can open it: like the rest of Oculus, it answers only this computer.
- A site you add while Oculus is running gets its public address the next time you start Oculus.

**If you set up Oculus before the public sites came** (the black window says "The public sites aren't set up on this computer yet"): close Oculus, then in a Command Prompt in the Oculus folder run `node packages\api\dist\desktop-database-cli.js` (`npm run desktop:database` on a Mac or Linux). It asks for the `postgres` password once more and adds the read-only account. Then start Oculus as usual. If adding it fails, nothing else changes: Oculus still starts as before, without the public sites, and you can try again later.

Things to know about the public side on this computer (S-116, D-206):

- **The View public site button** opens your default browser. If this computer can't start one, the button shows the address in a new tab of the window you are in instead.
- **Restrictions that begin while Oculus is open** (a donor's access restriction, T-034f) are applied when Oculus starts, not while it runs. A record whose restriction begins today may still show on the public side here until you close and start Oculus again.
- **Other web pages in your browser can read what the public sites publish**, as on a server: published records and images are answered to any page (`Access-Control-Allow-Origin: *`). Nothing private is in them (D-206).
- **Cookies are shared between the public sites here**, because browsers don't tell `localhost` ports apart. The public side sets no cookie today; when site passwords for visitors (T-080f) or "show a popup once" (T-088g2) set one, each cookie's name must carry its site's ID (D-206).

## Using Claude with it

The Claude desktop app can work in this Oculus and add photos and files to it (S-3410). System settings › Claude has a download, the Oculus extension, and the steps; the guide is [Claude and the Oculus on your own computer](guide/admin/claude-and-problems.md#claude-and-the-oculus-on-your-own-computer). It talks to this computer only, takes files only from the folders you choose, and does nothing until you press Allow on Oculus's own page. It keeps its pass in `%APPDATA%\Oculus for Claude` (on a Mac, `~/Library/Application Support/Oculus for Claude`).

## Going straight in

On this computer Oculus doesn't ask who you are (John, 2027-01-01; D-1510): its address, in any browser here, opens signed in as the one person who uses it. **Anyone who can use this computer while Oculus is open can see and change everything in it**, donors' details included. Lock the computer when you leave it, or turn this off.

- Sensitive steps, such as backups' settings and people's roles, still ask for your password. If Oculus was set up without an account, there is no password, so they only ask you to confirm.
- **To add a password later** to an Oculus set up without an account, run `npm run desktop:password` in the Oculus folder, then stop Oculus and start it again. It says the address to sign in with (an account's address can't be changed). Do this before giving a second person an account, since Oculus then asks who you are.
- It asks you to sign in when more than one person has an account in this Oculus (so the record of who changed what stays true), or when you turned on two-step sign-in for yourself.
- If you sign out, it stays signed out, with an **Open Oculus** button.
- **To be asked every time**, add `"askForPassword": true` to `desktop.json` and start Oculus again.
- A server never does this, whatever its settings.

## Two-step sign-in on this computer

On a server, everyone signs in with a password **and** a second step (a code from an authenticator app or an email, D-215). On the desktop version that second step is optional (D-216):

- **Without a set-up**, you sign in with your password alone, and confirm sensitive changes with your password alone. Oculus still slows down wrong passwords and signs you out after 30 minutes without use.
- **If you set up two-step sign-in yourself**, Oculus asks for its code from then on, on this computer too, and keeps your recovery codes working. Signing in never takes you to set one up here: before this was fixed, a first sign-in could land on the set-up screen by mistake. **To stop using one:** a system manager (you, on a one-person install) opens **People**, the person, **Reset two-step sign-in…**, and confirms with a current code or a recovery code. That person is signed out and from then on signs in with the password alone.
- `npm run desktop:database` marks the database as this computer's when it makes it (only the database's owner can make that mark, so it can't be set from inside Oculus). A database made before this release gets the mark the next time you run `npm run desktop:database` (on Windows, `node packages\api\dist\desktop-database-cli.js`); until then the launcher says that two-step sign-in is still required.
- With no set-ups, losing the secret key locks nobody out: it seals only authenticator set-ups.

**Moving this database to a server.** A server must not keep the desktop's mark. On the server, run `npm run db:require-two-step` with `OCULUS_DATABASE_URL` naming the database's **owner** (as for `npm run db:migrate`). It signs everyone out, and each person sets up two-step sign-in at their next sign-in. A server started with `npm run admin` on a marked database still asks everyone for their second step, and says at start that the mark should go. A backup carries the mark too: run the same command after restoring a desktop backup on a server.

## Keep these safe

- **Your database.** Oculus backs it up by itself before every update that changes it, into `%APPDATA%\Oculus\backups`. System settings › Backups makes more, on a schedule or when you ask, while Oculus is open: the database, or everything with your files. They go in the `oculus-backups` folder of your user folder. To make one by hand, in a Command Prompt in the Oculus folder: `npm run db:backup -- C:\path\to\my.oculus-backup` with `set OCULUS_DATABASE_URL=postgresql://oculus_owner@localhost:5432/oculus` first. Copy backups somewhere safe (a USB drive or cloud folder) with a copy of the secret key below.
- **The secret key** in `%APPDATA%\Oculus\secret-key`, made the first time Oculus starts. Two-step sign-in with an authenticator app depends on it (people who haven't set one up, or use emailed codes, don't), and database backups don't include it. Copy it somewhere safe, like a USB drive kept with your backups. Once anyone has set up two-step sign-in, Oculus refuses to start without that key rather than make a new one that would lock everyone out: put it back from your backup. If it's truly lost, see "If the secret key is truly lost" below.
- **Your files.** Photos, scans and other files you add to records are kept in `%APPDATA%\Oculus\files` (or the folder `OCULUS_FILES_DIR` names), tied to your database by a small `.oculus-store-id` file there. Database backups don't include them: copy the whole folder along with each backup, and restore both together (D-086). Oculus never deletes stored files on its own: removing a file from a record keeps its bytes. A system manager can free the space of removed files under System settings, Removed files ("Clean up removed files"): a file removed at least 7 days ago and not used since goes to a trash folder, and a later step at least a day after that deletes it; uploading the same file again brings it back. It never takes a file any database has used since it was removed, or while another Oculus database uses the folder. Two cases it can't guard against, so avoid them: a file-level copy of the whole PostgreSQL server run on the folder while the original stays stopped for more than a day can delete files that copy removed; and a database restored on its own may list files cleaned up after its backup was taken. Always restore the files folder from the same backup as the database. After upgrading PostgreSQL (pg_upgrade, or a dump and restore into a new version) or moving the database to another server, cleaning up stops with "The files folder names another database": stop every other Oculus that uses the folder and run `npm run files:adopt` (it waits until the folder has been quiet for three hours). Files removed before the adopt are then kept for good; only later removals are cleaned up. Adopt only the database that really is the folder's own, with every other one stopped for good: any copy can adopt once the real one has been stopped for three hours, and if the real one then stays stopped for about eight days, that copy's cleaning up can remove files the real one still lists. Cleaning up also needs Oculus's database role to read the server's identity. PostgreSQL allows that by default, and `npm run desktop:database` grants it anyway; if setup printed a line saying purging will answer `identity_unknown`, have a superuser run the `GRANT EXECUTE ON FUNCTION pg_catalog.pg_control_system() TO …` it shows, in Oculus's database. Nothing is cleaned up on a timer unless `OCULUS_FILES_AUTO_PURGE=on`. Restore the database and the folder from the same backup: a database restored alone doesn't list files added after its backup (they are still in the folder), and a folder restored alone lacks the files added since it was copied. After a restore Oculus may log the warning `files_shared_or_restored` (it can't always tell); it is harmless and deletes nothing, and until it is cleared nothing is cleaned up. Once you are sure no other Oculus uses the folder, `npm run files:adopt` (with `OCULUS_DATABASE_URL` and `OCULUS_FILES_DIR` set to Oculus's database and this folder, and Oculus stopped for three hours first) clears it; it deletes nothing either.
- **Your password and recovery codes.** Without email the password reset is the command in "If you forget your password" below, and the recovery codes Oculus shows at your first sign-in are the only way in if you lose your phone. Keep both somewhere safe.

## Updating

**Oculus gets the latest from GitHub each time you start it (D-221).** When Oculus isn't already open, `start-oculus.cmd` first runs `git pull --ff-only` in the Oculus folder, then builds what changed as below. So to update, close Oculus and start it again. It never stops Oculus from starting: with no internet, no Git, or changes made in the folder that are in the way, it says so and starts the version you have. It follows `main`, which the nightly sessions merge to (D-003), so you get each night's work, reviewed or not, the next time you start it; the backup before a database change (below) is the way back. To stop it, add `"updateFromGitHub": false` to `desktop.json`, and update by hand as below.

To update by hand: stop Oculus first. Then, in the Oculus folder, `git pull` (or replace the folder's contents with a new download, keeping nothing of the old one), and double-click `start-oculus.cmd` as usual. It sees what changed by itself (it doesn't need git for that) and builds Oculus again; it needs the internet for a minute only when the update changed what Oculus needs, and says so. If you forget to stop Oculus first, the double-click just opens the running one; stop it and start again to use the update. If the update changes the database, Oculus backs it up first and says where the backup is. If it can't make the backup, it changes nothing and says why. (It finds PostgreSQL's backup tools in `C:\Program Files\PostgreSQL`; if you installed PostgreSQL somewhere else, set `PG_BIN` to its `bin` folder.)

To undo an update with one of those backups, ask for help: it means making a new, empty database in pgAdmin owned by `oculus_owner`, restoring into it with `npm run db:restore`, and pointing `desktop.json` at it. It rebuilds Oculus and updates the database by itself. After a restore everyone signs in again, and anything changed since that backup (a password, a two-step set-up, a role) is back as it was then. If the update you are undoing was the one that added public sites on this computer (T-071), an older Oculus refuses `desktop.json`'s `publicDatabaseUrl` and `publicPorts`: remove those two lines from the file before starting the older one (S-116).


**Knowing when there's a new version (T-106, D-209).** If Oculus has the publisher's public keys (in `packages/api/update-keys.txt`, which releases carry once the publisher adds them, or `OCULUS_UPDATE_KEYS`, which wins over the file; S-150), and your copy's `package.json` has a real version (releases set it), system managers see a notice in the admin when a newer signed release is out. The desktop version doesn't use signed releases: it updates from GitHub when it starts, as above (D-221). (A copy whose `package.json` says `0.0.0` is a development copy and is never told about releases. The last check and hidden notices are kept in the settings folder's `update-check` folder, so "Hide this notice" lasts across restarts; S-143.)

## If you forget your password

In a Command Prompt in the Oculus folder, run `node packages\api\dist\desktop-password-cli.js` (`npm run desktop:password` on a Mac or Linux). It asks for the account's email address and a new password, twice. It's the same reset as the emailed link, with this computer standing in for the email: anyone signed in to that account is signed out, and your two-step sign-in stays as it is, so you still need your phone's code or a recovery code. An account that hasn't set up two-step sign-in yet can only have its password reset by a system admin, from People. So sign in once and set up two-step sign-in right after the first-time setup, and keep your recovery codes.

## Changing the secret key

Change the key if a copy of it may have leaked. Close Oculus, keep the old key's text, and put a new key in `%APPDATA%\Oculus\secret-key` (make one with `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`). Start Oculus with the old key in `OCULUS_SECRET_KEY_PREVIOUS` (in a Command Prompt: `set OCULUS_SECRET_KEY_PREVIOUS=<old key>`, then start it from that window). Then, in a window with the same setting, run `node packages\api\dist\desktop-reseal-secrets-cli.js` (`npm run desktop:reseal-secrets` on a Mac or Linux). It seals everyone's two-step sign-in again under the new key and says when the old key may be removed. Only then start Oculus without `OCULUS_SECRET_KEY_PREVIOUS`, and back up the new key.

## If the secret key is truly lost

First look everywhere for a copy of `%APPDATA%\Oculus\secret-key`: your backup drive, another computer, an old copy of the folder. Putting it back is always better.

If no copy exists, Oculus refuses to start once anyone has set up two-step sign-in, because nobody's phone code can be checked without it. Close Oculus, then in a Command Prompt in the Oculus folder run `node packages\api\dist\desktop-two-step-reset-cli.js` (`npm run desktop:two-step-reset` on a Mac or Linux). It refuses, and changes nothing, while Oculus is running (or starting) on this computer. It says how many people's two-step sign-in can't be opened and asks you to type `reset two-step sign-in`. It then:

- turns off every two-step sign-in set-up the key in use can't open, with its recovery codes (set-ups the key in use opens are kept);
- signs everyone out;
- notes the reset in the change log (People, then Audit trail, for system managers).

Start Oculus again: it makes a new secret key (back it up this time). Everyone whose set-up was turned off signs in with their password and sets up two-step sign-in again with their phone. A key file that held no usable key is renamed (`secret-key.unusable-…`) so a new one can be made. The command uses the database owner's account from `desktop.json` (`ownerDatabaseUrl`, with its password in your pgpass file), since the app's own account isn't allowed to do this. If you find the old key later, it won't bring the old set-ups back.

Before you type the phrase, read the line that says where the command looked for the key. If Oculus normally gets its key from somewhere else (a shortcut or service that sets `OCULUS_SECRET_KEY`), the key isn't lost: stop and run the command the same way. Oculus must be closed while the command runs. If this copy of Oculus is newer than its database, the command updates the database first, after saving a backup in the `backups` folder as an update does.

Afterwards, anyone whose set-up was turned off must sign in with their password to set up again; a password reset (by email or `desktop-password-cli.js`) works for them only after that, and reset links sent before the command stop working. Someone who has also forgotten their password needs a system manager who has already set up again to help them.

## Checking the window on a real Windows 11 (S-034f)

**A program checks it.** `.github/workflows/windows-window.yml` runs `scripts/windows-window-check.mjs` on two of GitHub's machines, a Windows 11 and a Windows Server 2025, whenever the launcher changes on `main`, on the first of each month (a new Edge can change what the window does) and by hand (Actions › windows window › Run workflow). Each makes a PostgreSQL of its own, starts Oculus with `scripts\start-oculus.cmd` from nothing, answers the setup questions with invented names, and looks at the real Edge window. It checks that:

- the first start, and one with a new window profile, open straight at the sign-in screen, with nothing of Edge's own (no welcome page, sync, default browser or import question) and no address bar;
- the window's X stops Oculus: "Stopping Oculus…" within 5 seconds, the black window gone, and no `msedge.exe` left with Oculus's profile (about a second in the first runs);
- Alt+F4 and the taskbar's **Close window** do the same;
- all of that holds with Edge's Startup boost and its background running turned on;
- with an everyday Edge open, Oculus has its own window, and closing either leaves the other;
- a second start opens a second window, and only closing the last one stops Oculus;
- after everything is ended at once with Oculus open, the next start works, with no "Oculus is already starting" and no offer to restore pages;
- in the browser (S-3790): the black window closes by itself, the browser comes to the front with Oculus, Oculus keeps running when the browser is closed, a click on the icon and a second start each bring it back in front, and **Stop Oculus** ends it and its icon.

All but the last are checked with `OCULUS_DESKTOP_OPEN_IN=window`, the window of its own.

GitHub's Windows 11 machine shows its new user a "Microsoft account" page over the whole screen, so the mouse and keyboard can't be tried there: that machine closes the window with the message its X sends, and says Alt+F4 and the taskbar were not tried. The Windows Server machine, with the same Edge and nothing over the screen, tries them all with a real mouse and keyboard. The pictures each run takes are kept for a week on the run's page.

**What needs a person, once (John, 2027-01-01: it works right), about 3 minutes** on a Windows 11 computer with Oculus set up, since GitHub's machines are set up fresh each time and can't restart:

(With `"openIn": "window"` in `desktop.json`.)

1. Double-click `scripts\start-oculus.cmd`. The Oculus window should open Oculus and nothing else.
2. Restart Windows with the window still open, then double-click it again. It should open as before, with no question about restoring pages.
3. Close the window with its X. The black window should close by itself within about 5 seconds.

If a step goes differently, the black window's last lines and the step's number are what's needed. (In the taskbar, hovering over Oculus's button may say "Microsoft Edge": the window is Edge's.) If closing the window ever leaves the black window running, click it and press Ctrl+C.

## How it compares with the server version

They are the same Oculus, built from the same `main` branch: every page and action the server has, the desktop version has too, and a test holds them together (S-3780). A site you make while Oculus is open has its public pages at once. The desktop version gets what is new when you close Oculus and start it again. What differs:

- **No email unless you set it up.** Oculus can send email through any mail account's SMTP settings (the `OCULUS_SMTP_…` settings in the README, D-085). Without them, "Forgot your password?" and invitations send nothing (see "If you forget your password" above).
- **One computer.** Other people can't reach it. That needs the server version (T-051).

## Settings

Everything is optional. In `desktop.json`:

- `"databaseUrl"`: the database account Oculus works as (or set `OCULUS_DATABASE_URL`, which wins and is then used for everything).
- `"ownerDatabaseUrl"`: the account that owns the database, used only to update it and check it at start (or `OCULUS_DATABASE_OWNER_URL`).
- `"updateFromGitHub"`: `false` to stop `start-oculus.cmd` getting the latest from GitHub each time it starts Oculus (default `true`; D-221).
- `"backupBeforeUpdate"`: `false` to skip the backup before an update changes the database (not recommended).
- `"keepUpdateBackups"`: how many of those `before-update-*` backups to keep in the settings folder's `backups` folder (default 5; the oldest are removed once an update has finished, never while one keeps failing, and the backup made before an update's first try is kept through that update). Backups you make yourself, or rename, are never removed. Each database counts on its own (S-088b): a backup's name ends in a short tag for its database (never its address), so one settings folder used with two databases keeps that many of each; backups from before this change carry no tag and are never removed.
- `"publicDatabaseUrl"`: the read-only account the public sites use (or `OCULUS_PUBLIC_DATABASE_URL`).
- `"openIn"`: `"browser"` (default) or `"window"`, a window of its own (S-3790).
- `"noAccount"`: written by the first-time setup when nobody has an account here; don't change it by hand (S-3790).
- `"askForPassword"`: `true` to ask for the password each time Oculus is opened (default `false`; S-3760).
- `"port"`: the port Oculus uses on this computer (default 4780; another free one if that's taken).
- `"publicPorts"`: each site's public port, by site ID. Oculus fills this in itself (from 4781 up) and keeps it; change a number only if another program needs that port.

Other settings: `OCULUS_DESKTOP_HOME` moves the settings folder (only to a folder no one else on the computer can open, since the secret key lives there; on macOS and Linux Oculus refuses to start if someone else could change the folder, `desktop.json`, the key, any folder above them, or a shortcut (symbolic link) on the way to them, and says which; see "Who may change the settings" below), `OCULUS_DESKTOP_BROWSER` names the browser to open, and `OCULUS_SECRET_KEY` replaces the key file.

### Who may change the settings (macOS and Linux)

Oculus refuses to start when someone else on the computer could change its settings folder, `desktop.json` or the secret key: they name the database Oculus signs in to and seal two-step sign-in. The message names the folder or file that is the problem and what to run.

- **Only its group can change it** (a folder made with `umask 002`, common where each person has a group of their own): `chmod g-w` on the path named fixes it. Oculus doesn't yet tell a group that is yours alone from a shared one, so it refuses both (S-088b; whether to accept a personal group is a question for John, Q-25).
- **An access list (ACL) lets someone else change it.** On macOS Oculus reads each path's access list (`ls -le` shows it) and refuses an entry that lets anyone but you write, add or remove files, or change its permissions; `chmod -N` on the path removes every entry. On Linux nothing more is needed: an access list entry that lets anyone else write shows as the group's write permission, which is refused as above.
- **A drive without permissions** (FAT or exFAT, or a Windows drive under WSL) shows every file as changeable by everyone, so it can never pass. Keep the settings folder on your own drive (leave `OCULUS_DESKTOP_HOME` unset). If it truly must be there, **the computer's administrator** can accept that one folder in `/etc/oculus/desktop-settings-accept`, one line per path, the folder's full path exactly as Oculus names it:

  ```
  # Oculus settings folders accepted by the administrator (S-088b)
  no-permissions /mnt/usb/oculus
  group /home/shared-desk/.config/oculus
  ```

  `no-permissions` accepts any write permission on that exact path; `group` accepts only its group's (never everyone's). The file, and every folder above it, must belong to root and be writable by no one else, or Oculus ignores it, so the people the check protects you from can't write one. It never covers a path that belongs to another account, an access list, or anything above or below the path named (`desktop.json` and the key are judged on their own). Every start that relies on it says so in the black window.

