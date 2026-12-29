# Admin and install guide

For whoever runs an Oculus install: the person who sets up the server (or the one computer), keeps it updated and backed up, and is called when it won't start. It assumes you can edit a settings file and run a command, not that you can read the code.

Parts:

1. **[Settings, limits and security](settings.md)**: every setting Oculus reads when it starts, the request limits and sign-in waits people can meet, and the security settings to get right before staff use it.
2. **[People, roles and custom roles](people.md)**: the system manager and site managers, the built-in roles and where each reaches, inviting people, and the organization's own roles.
3. **[Virus scanning and quarantined files](scanning.md)**: what scanning does to new and older files, scanning every file again after a signature update, and releasing a false positive.
4. **[Claude and the Problems list](claude-and-problems.md)**: turning Claude on, the API key, who can use Claude and for what, the action log, and what to do with the problems Oculus finds in itself.
5. **[Hosting needs and installing](hosting-and-installing.md)**: what Oculus needs, the three ways to run it, installing on a server, the host check and where everything lives.
6. **[PostgreSQL setup](postgresql.md)**: the three database roles, making the database, shared-host databases and what to do when it won't connect.
7. **[Sites](sites.md)**: what a site is, giving it a public address, site passwords and OAI-PMH.
8. **[Backups and restoring them](backups-and-restoring.md)**: what to back up, making backups run, every step of a restore.
9. **[Updating Oculus](updates.md)**: updates on one computer, shared hosting and a server, and what to do when one fails.
10. **[Stored files and fixity](files-and-fixity.md)**: how files are kept, removing them, and what checks them today and what does not yet.
11. **[Troubleshooting](troubleshooting.md)**: the self-checks and the common symptoms.
12. **[Making themes and packs](themes-and-packs.md)**: the theme and pack files, what each may and may never hold, the checks before install, and sharing one through the directory.
13. **[Reading handwriting](reading-handwriting.md)**: having a program on another computer read handwritten pages, and checking what it read.
14. **[Ready-made templates](ready-made-templates.md)**: which set of forms suits which kind of organization, and what comes with them.

Two things to know before anything else:

- **Oculus refuses to start rather than run unsafely.** A missing or wrong setting stops it at once with a message that names the setting (never its value). Read the message: it says what to fix.
- **Nothing here is secret except what you put in.** The repository is public. Your database passwords, the secret key and the mail password belong only in your server's own settings, never in a file you share or commit.
