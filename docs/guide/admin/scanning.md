# Virus scanning and quarantined files

<!-- Written from main on 2026-11-30 (U-012b2). Checked against the admin's System settings (FileScans.tsx) and D-113 (S-040a's release, S-111's quarantine list); where this page and the code disagree, the code is right and this page needs fixing. -->

How to turn scanning on is in [Settings, limits and security](settings.md#virus-scanning): install ClamAV's daemon (`clamd`) on the same machine and point `OCULUS_CLAMD_SOCKET` (or `OCULUS_CLAMD_HOST`) at it. This page is about running it: what happens to files, what the system manager sees, and what to do when the scanner flags something.

## What scanning does

With scanning on, **every file is scanned for viruses before anyone can download or open it**: scans and other files added to records, deed of gift scans and site logos. Scanning runs in the background, a few files at a time (`OCULUS_CLAMD_CONCURRENCY`), so an upload finishes at once and its file becomes available when its scan finds it clean.

- **A new file** waits for its first scan; until then nobody can open it.
- **A file stored before scanning was turned on** can still be opened while it waits for its first scan.
- **A file larger than the scanner takes** (`OCULUS_CLAMD_STREAM_MAX_MIB`, which must match clamd's own `StreamMaxLength`) is refused at upload while scanning is on. One stored before can still be opened, unscanned.
- **A scan that fails** (the daemon is down or too slow) is tried again later by itself. The file stays as it was: a new one closed, an older one open.
- **A file the scanner finds a virus in is quarantined**: nobody can download or open it until a system manager releases it.

Without a scanner, files are served unscanned and System settings says so.

## What the system manager sees

**System settings › Virus scanning** counts the organization's files by how their scans stand (clean, waiting, not scanned yet, too large, quarantined), in plain words. Nothing there needs doing unless a count of quarantined files appears, or files keep waiting.

If files keep waiting or failing, check that the daemon runs and that Oculus can reach its socket (the folder's permissions), and the server's log.

## After the scanner's signatures are updated

ClamAV learns new viruses through its signature updates (`freshclam`). A file found clean last month may hold something found today. After an update, **Scan every file again** (System settings › Virus scanning) puts every file of the organization back in the queue:

- clean files can still be opened while they wait;
- a file now found to hold a virus is quarantined from then on;
- files that couldn't be scanned are tried again;
- quarantined files stay quarantined.

Run it after each signature update you care about; on a large collection it takes a while, and the counts show its progress.

## Quarantined files and false positives

**System settings › Quarantined files** lists each quarantined file: its name, what the scanner found and when.

A scanner sometimes flags a harmless file (a **false positive**). To release one:

1. Ask whoever runs the scanner to update its signatures first; otherwise it finds the same thing again.
2. Choose **Release…** beside the file, and say why it is a false positive, in one line (for example: the scanner's vendor confirmed it, or the file was checked another way).
3. **Release and scan again**. The file is scanned at once. It can be opened only once that scan finds it clean; if the scanner still finds the same thing, it is quarantined again.

Your name and reason are kept with the file's scan results. If the scanner found something else in the file since you opened the page, Oculus says so and releases nothing: look at it again first.

A quarantined file is never deleted by Oculus on its own.
