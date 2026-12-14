# Admin and install guide

For whoever runs an Oculus install: the person who sets up the server (or the one computer), keeps it updated and backed up, and is called when it won't start. It assumes you can edit a settings file and run a command, not that you can read the code.

Parts:

1. **[Settings, limits and security](settings.md)**: every setting Oculus reads when it starts, the request limits and sign-in waits people can meet, and the security settings to get right before staff use it.
2. **[People, roles and custom roles](people.md)**: the system manager and site managers, the built-in roles and where each reaches, inviting people, and the organization's own roles.
3. **[Virus scanning and quarantined files](scanning.md)**: what scanning does to new and older files, scanning every file again after a signature update, and releasing a false positive.
4. **[Claude and the Problems list](claude-and-problems.md)**: turning Claude on, the API key, who can use Claude and for what, the action log, and what to do with the problems Oculus finds in itself.
5. **[Making themes and packs](themes-and-packs.md)**: the theme and pack files, what each may and may never hold, the checks before install, and sharing one through the directory.
6. **The rest** (U-012b, not written yet): hosting needs, installing on a server and on one computer, PostgreSQL setup, sites, backups and restoring them, updates, fixity and troubleshooting. Until it is written, `README.md` has the commands in one long paragraph and `docs/DESKTOP.md` is the step-by-step guide for one Windows computer.

Two things to know before anything else:

- **Oculus refuses to start rather than run unsafely.** A missing or wrong setting stops it at once with a message that names the setting (never its value). Read the message: it says what to fix.
- **Nothing here is secret except what you put in.** The repository is public. Your database passwords, the secret key and the mail password belong only in your server's own settings, never in a file you share or commit.
