<!-- Written from the built branches autopilot/T-107a to autopilot/T-107f (CL1, 2026-12-01), before they were merged. The decisions behind it are D-210, D-211 and D-212 in docs/DECISIONS.md. -->

# Claude and the Problems list

## Turning Claude on

Claude is **off** until a system manager turns it on, in **System settings › Claude**:

1. Get an API key from Anthropic's console (console.anthropic.com). The organization pays Anthropic for what Claude uses.
2. Paste it into **Anthropic API key**, check **Claude is on for this organization**, and choose a **Model** (Opus is the most capable; Sonnet and Haiku are faster and cost less).
3. Choose when Claude **asks the person first**: before every change (the default, and the safest), or only before risky ones. Publishing, withdrawing, deleting, uploads, removing files and changes the public sees at once always ask, whatever you choose.
4. Save. Oculus asks for your password again first.

The key is stored encrypted with the server's secret key (`OCULUS_SECRET_KEY`, see [Settings](settings.md)) and is never shown again: the page shows only its last four characters. To change it, paste a new one; to remove it, check **Remove the stored key**, which also turns Claude off. If you change the secret key, paste the Claude key again afterwards (until S-142 teaches the reseal command to do it).

Nothing is ever sent to Anthropic while Claude is off. When it is on, what Claude reads to help someone (records, staff-only fields and, if you allow it, donor details) is sent to Anthropic's API over HTTPS. Oculus sends nothing anywhere else.

## Who can use Claude, and for what

Nobody can use Claude until you give them a level, under **Who can use Claude, and for what**:

- **No Claude** (the default): no Claude button.
- **Chosen sites**: Claude works only on the sites you check, and only does the kinds of work you check: making and changing records, uploading files, publishing, deleting, donors and deeds, site settings and public pages, people's roles. It can always read records on those sites.
- **Whole system**: Claude can do everything that person can do themselves. For a system manager, that includes System settings.

**Claude never has more than the person it is helping.** A cataloger with the whole-system level still can't publish, because catalogers can't. The limit is checked by the database itself for every request Claude makes, whatever Claude asks for. And whatever the level, Claude can never change the Claude settings, anyone's level, sign-ins, passwords or updates: those stay with people.

**What Claude has done** lists the latest actions: whose request, what kind, whether the person confirmed it, and the result. It keeps record IDs and field names, never what was written in the fields. Each change also shows in the record's own history as the person's.

## The Claude connector (Claude's own apps)

Besides the Claude panel inside Oculus, staff can connect **Claude's own apps** (claude.ai, the Claude desktop and phone apps, Claude Code) to Oculus. Claude then works in Oculus from there, on the person's own Claude plan: it needs **no Anthropic API key** in Oculus.

**To turn it on:** System settings › Claude, check **Staff can connect Claude's apps to Oculus**, and save. Give each person a level under *Who can use Claude* (nobody can connect without one).

**To connect (each person):** in Claude, open **Settings › Connectors › Add custom connector**, name it Oculus and enter the address shown in System settings (for the Society: `https://oculus.dickinsonhistoricalsociety.org/api/mcp`). Leave the advanced settings empty and press **Connect**. An Oculus page opens ("Connect Claude to Oculus"): sign in if asked, choose what Claude may do, and press **Allow**. You go back to Claude, connected.

- **Read only**: search and read. **Read and make changes**: also create and edit records and drafts. **Everything my Claude level allows**: also publish, withdraw, delete and change site settings; Claude asks you before each of these.
- Claude never does more than you can, nor more than your level. Sites with a site password stay locked to it.
- No key or password is ever pasted into Claude. Oculus gives Claude a pass that lasts an hour and renews itself; it stops when you disconnect, change your password, set up two-step sign-in, or lose your membership, and, for someone who signed in with only a password, when the sign-in rules start asking for a code. Then connect again.
- **Your connections:** account menu › **Claude connections**, with **Disconnect**. System managers see everyone's under System settings › Claude.
- Everything Claude does through the connector is in **What Claude has done**, like the panel's.

### Everything the admin does

Claude has its own tools for the everyday work: records, files, collections, public pages, exhibits. For everything else the admin's screens do (accessions, donors, loans, exhibitions, care, insurance, incidents, inventories, storage, memberships, gifts, researchers, transcriptions, imports, reports, templates, themes and more) it finds the screen's own action and runs it. You don't need to know any names: ask for what you want done.

- The same limits hold: your rights, your Claude level, the access you chose, and Claude asks before anything that publishes, deletes, shares, sends messages or changes settings.
- **Some things stay with you**, whatever the level: passwords and sign-ins, people's accounts and roles, keys, updates, backups, and Claude's own settings.
- **Imports and templates** ask a system manager for their password in Oculus. Claude can do them without it, but only on a connection you gave full access, and it asks you before each one.
- **Any other step that asks for your password again** (such as a change to the organization's settings) is refused to Claude. It says so, and you do that step in Oculus.
- A picture or PDF Oculus makes (a report, a label sheet) isn't sent to Claude; open it in Oculus.

### Claude and the Oculus on your own computer

Claude's connectors are called from the web, which can't reach a copy of Oculus on your computer. So the desktop version has an **extension** for the Claude desktop app instead (Windows or Mac):

1. In Oculus, open **System settings › Claude**, check **Staff can connect Claude's apps to Oculus**, and save. Give yourself a level under *Who can use Claude*.
2. Press **Download the Oculus extension**, then open the file. The Claude app asks to install it. Choose the folders your photos and files are in.
3. In Claude, say "Connect to Oculus". Oculus's page opens in your browser: sign in, choose what Claude may do, and press **Allow**.

Then ask for what you want, such as "Add the photos in my Barn folder to Oculus, one item each". Oculus must be open while Claude uses it.

- **Claude can only send files from the folders you chose.** Change them in the Claude app under Settings › Extensions › Oculus.
- Files go straight from the folder into Oculus on the same computer. What Claude reads (records, file names) is sent to Anthropic under your own Claude account.
- It is one of **Claude connections** in your account menu, where you can disconnect it.
- To get the newest extension after an Oculus update, download it and open it again.

### Letting Claude read the server's logs

On shared hosting a crash can end Oculus before it can record anything; only the server's log files show it. Under System settings › Claude, below the connector's switch, check **Claude can read the server's log files** and save. It is off until you do.

- Only a system manager's connection can use it, at any access.
- Claude can read the end of three files: failed pages (`~/oculus-cgi.log`), the background jobs (`~/oculus-cron.log`) and updates (`~/oculus-update.log`). It can't change them, or open any other file. If the cron line writes its log elsewhere, put that whole path in `~/oculus.env` as `OCULUS_CRON_LOG`.
- Passwords, keys, email and network addresses are blanked out first. Blanking is careful but can't know every private thing a log might hold, so turn the switch off again if you don't need it.
- Each reading is in **What Claude has done**. If Oculus is down altogether, so is this: read the files over SSH.

## The Problems list

**System settings › Health** has the Problems list, which shows what Oculus noticed wrong with itself:

- **Server**: an operation that failed unexpectedly.
- **A request**: a request that failed with a server error.
- **The admin in a browser**: an error in someone's admin screen.
- **A check**: one of Oculus's checks on itself that failed.
- **Something that died** (shared hosting): the next background run lists background jobs that stopped partway and pages that gave no answer, with `out_of_memory` where the log says so. Oculus itself couldn't record these.

Each problem shows where it happened, the error's name and code, how many times it happened and when, and the places in Oculus's code involved. **It never holds a record, a person, or what anyone typed**: Oculus keeps only those facts, and the database refuses anything else.

What to do with one:

- **Run the checks now** checks the database role, virus scanning and the secret key, and says in plain words what to fix.
- Set its **State**: *diagnosed* when you know the cause, *fixed* when it's fixed (it opens again if it happens again), *ignored* if it isn't worth fixing (still counted, but hidden from the usual list). Add a **Note** for whoever comes next.
- **Ask Claude to diagnose** (needs your Whole system level) opens Claude with the problem. Claude explains the likely cause in plain words. If the cause is in your data or settings, it proposes a fix through the usual Confirm box.
- **Report to Oculus developers** appears under **Details**. If the cause is a bug in Oculus itself, it opens GitHub with an issue already written from the problem's facts. Read it, add what you were doing (without names of people or donors), and send it yourself. Oculus never sends anything to GitHub on its own. The fix then arrives as an update.
