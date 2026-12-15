# Sites

An install holds one **organization** and one or more **sites**. A site is a catalog with its own ID numbers, people, roles and public website: for example a society's archive and the library it hosts, or an archive and a cemetery project. This page is for the system manager.

## What a site is

- Every record has a **home site**. Staff roles are given on one site or on every site ([People, roles and custom roles](people.md)); records another site shares can be seen there and never changed.
- Each site has its own ID number rules, templates in use, settings and public design (the staff guide's [public site design](../staff/the-public-site-design.md)).
- Everything lives in the one database and one files folder. Sites are not separate installs: for two organizations that must be kept apart, run two installs.

The first site is made by `npm run setup`. After that, only the system manager makes and renames sites, in the admin under **Settings › Sites**. A site's ID (a lowercase UUID) is shown there; you need it to publish a site (below).

## Giving a site a public address

A site is private until it has a public address. There are three ways, set in the server's settings ([Settings](settings.md#public-sites)):

1. **A host of its own** (the usual way on a server you run). `OCULUS_PUBLIC_SITES` maps each address to a site: `https://archive.example.org=<site id>`. The address must also be in `OCULUS_ORIGINS`, must not use the admin's host name, and needs `OCULUS_PUBLIC_DATABASE_URL`, the public reader role's connection.
2. **A path on the admin's address** (shared hosting): `OCULUS_PATH_SITES='archives=<site id>'` makes `https://oculus.example.org/archives/`. Public pages then share the admin's address and its cookies; separate hosts are safer (D-230 says what remains).
3. **Given in Oculus**: a system manager can enter a site's public address in the admin, and a running server picks it up within seconds. A change to the server's settings file itself still needs a restart.

On one computer, each site gets its own `localhost` address and number, which it keeps from one start to the next ([the desktop guide](../../DESKTOP.md)).

A site shows only what is published and public. Staff roles never reach it, and a visitor never signs in there. Records can be shown on a site, withdrawn and published again at any time; nothing needs rebuilding.

## Site passwords

A site can be put behind a password (a preview for the board, say) from its settings. Only the system manager sets one. (On shared hosting, a site behind a password gets no kept copies of its card pictures.)

## Harvesting

Setting `OCULUS_OAI_ADMIN_EMAIL` turns on OAI-PMH at `/oai` on the public sites, for harvesters such as aggregators. It lists only what the site shows. Its sets are the site's top-level collections (`collection:<record ID>`) and, since S-298, one set per record type the site shows records of (`type:<key>`, named by the type's label). A record that only moves to another set gets no "deleted" notice in the old one (S-323): only a record that stops being shown does.

## Removing or merging sites

The admin has no way to delete a site that has records, and this guide does not describe one: a site's history is in the change log. To retire a site, withdraw its public address and its records' publication, and leave it. If you need two sites joined, ask for help before you move records.

## Checking a site

- Open its public address in a private browser window: you should see only published records.
- System settings › Health and the Problems list show what Oculus finds wrong in itself; run `npm run host:check` ([Hosting needs and installing](hosting-and-installing.md)) when a public address doesn't answer.
