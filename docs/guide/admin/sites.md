# Sites

An install holds one **organization** and one or more **sites**. A site is a catalog with its own ID numbers, people, roles and public website: for example a society's archive and the library it hosts, or an archive and a cemetery project. This page is for system managers and site managers.

## What a site is

- Every record has a **home site**. Staff roles are given on one site or on every site ([People, roles and custom roles](people.md)); records another site shares can be seen there and never changed.
- Each site has its own ID number rules, templates in use, settings and public design (the staff guide's [public site design](../staff/the-public-site-design.md)).
- Everything lives in the one database and one files folder. Sites are not separate installs: for two organizations that must be kept apart, run two installs.

The first site is made by `npm run setup`. After that, sites are made in the admin, on **Manage sites** (below). A system manager also has **Settings › Sites**, with a site's password and the step-by-step way to set up a new site.

## Making and managing sites

**Manage sites**, under the site's name at the top of the menu, lists the sites you manage; a system manager sees every site. Each shows its web address, how many records it has, who manages it and who can see it.

- **Make a site** needs a name. A site manager needs nobody's approval: they become the new site's manager, and it starts **closed to visitors** until they open it in its settings. Pick its **look** there too, from a small picture of each; it can be changed later under **Design**.
- A new site starts with a full **home page**, made in the page builder so you can change any of it: a search box, four cards on where to start, your exhibits, some of your items, the newest ones, an invitation to offer materials, and your mission and vision. A part with nothing in it yet doesn't show to visitors.
- The words in [square brackets] on its pages and in its footer are yours to fill in. **Publish** lists the ones still there, with a link to each place, and lets you publish anyway.
- **Rename** changes the name everywhere. **Change address** changes the site's name in its web address; links to the old one are sent on.
- **Settings and who can see it** opens the site's own settings, where it is opened or closed to visitors.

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

A harvester remembers each record by a name. On a site with a web address of its own the name holds that address (`oai:archive.example.org:<record ID>`). On a site at a path it holds the site's ID instead (`oai:site-<site ID>.oculus.invalid:<record ID>`), so renaming the site or its path, or moving Oculus to another address, changes nothing for harvesters but where to ask. If such a site later gets a web address of its own, put its ID in `OCULUS_OAI_KEEP_NAMES` to keep the same names (D-1485).

## Deleting a site

A site manager can ask for their own site to be deleted: **Manage sites**, **Delete**, then a reason and the site's name typed. A system manager is told in their notifications and answers there with **Approve, to the trash** or **Say no**. Until then nothing changes, and the request can be taken back. A system manager's own deletion needs no second yes.

A site in the **Trash** closes at once, to visitors and to its staff. Its records, files, people and settings stay as they were, for at least 30 days, and its site manager or a system manager can **Put it back** exactly as it was.

**Nothing is erased, not even after the 30 days.** Oculus has no way yet to erase a site for good. Until it has, a site stays in the trash, and backups hold it like everything else.

Oculus refuses, and says why, while:

- something of the site is on a loan that isn't closed, in or out;
- one of its records is shown on another site, or offered to one;
- another site's records use a person, a place or a collection of this one;
- a donor recorded here also gave things to another site;
- it is on the shared portal, or it is the organization's only site.

The site's storage places stay as they are, and so do gifts, which belong to the organization.

To join two sites, ask for help before you move records.

## Checking a site

- Open its public address in a private browser window: you should see only published records.
- System settings › Health and the Problems list show what Oculus finds wrong in itself; run `npm run host:check` ([Hosting needs and installing](hosting-and-installing.md)) when a public address doesn't answer.

## Partner collections

A site can show other organizations' records beside its own, on one page of their own, **Partner collections** (`/partners`). They are never mixed into the site's records, search or counts. Each one carries the partner's credit and opens on the partner's own website. Until a partner is turned on, the page doesn't exist for visitors.

1. **Get the partner's permission in writing.** Agree on what it covers: everything, or one set of its records. Ask how it wants to be credited, and for its **OAI-PMH address**, which libraries and archives use to share their catalogs. It must start with `https://`.
2. Open **Site settings › Partner collections › Add a partner** and fill in its name, website, credit line and address. File a scan of the letter as an unpublished record if you like, and paste that record's address.
3. Under **Written permission**, record who gave it, the date, and which document it is and where it is kept. Without all three the partner can't be turned on. Visitors never see this.
4. Press **Turn on**. The background job collects its records a few at a time, then asks once a week for what is new. Records the partner removes are removed here.
5. Add **Partner collections** to a menu in **Design › Menus**.

**Turn off** hides a partner's records at once. **Remove** also deletes them. If permission ends, do either. Changing the address or the set turns the partner off, because the permission on file was for the old one.

Only text is collected, not pictures. A partner with more than 20,000 records is too large for shared hosting: ask it for a smaller set. If something is wrong, the partner's line says what, and Oculus tries again by itself, waiting longer each time.
