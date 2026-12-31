# People, roles and custom roles

<!-- Written from main on 2026-11-30 (U-012b1). Each rule was checked against the code that enforces it (core permissions.ts, service admin.ts and custom-roles.ts, the admin's People screens); where this page and the code disagree, the code is right and this page needs fixing. Two changes were on branches when this was written: custom roles that manage people (S-067) and the custom roles screen (T-041g1). Update the "Custom roles" section when they merge. -->

Everyone who signs in to the admin is a **person** in an organization, with **roles** that say what they may do and where. This page is for whoever sets people up: who may do what, how roles are given and taken away, and the organization's own roles.

## The system manager

The first account, the one `npm run setup` makes, is a **system manager**, and may make others ([below](#more-than-one-system-manager)). A system manager may do everything, on every site, and only a system manager may:

- invite people to any site or to none yet, and disable or enable their accounts (a site manager invites people to their own site, below);
- make site managers, and give roles on **every site**;
- send someone a password reset link, reset their two-step sign-in, or sign them out everywhere;
- make, change and delete custom roles (below);
- change the System settings and set site passwords;
- approve deleting a site ([Sites](sites.md#deleting-a-site)). Site managers make and rename their own sites.

The last system manager's account can't be disabled ("This is the last active system manager"). Keep its password and two-step sign-in safe, and its recovery codes somewhere other than the computer it signs in from.

### More than one system manager

A system manager can make another from the person's page (**System manager** panel), with their own code. **While there is more than one, one asks and another confirms** (S-290; John, 2026-12-07): **Ask to make a system manager…** records the request, and a different system manager, one for at least a week before it was asked for, confirms it within seven days with **Confirm…** and their own code. The one who asked can't confirm it; any system manager can cancel it. Demoting or disabling a system manager works the same way (**Ask to demote or disable…**). The only system manager makes a second alone, as there is nobody to ask.

**Every active system manager gets an email** when someone is made a system manager, or asked to be made one, demoted or disabled, naming who and by whom. If you didn't expect one, check with the other system managers and cancel the open request from the person's page.

## Inviting people

**People** has two views. **Directory** is for everyone who signs in: who works here and how to reach them. **Manage**, beside it, is for system managers and site managers: roles, last sign-in, and who was invited and hasn't come yet. Choose someone's name in either to open their page, with what they can do and their account beneath their profile.

Under **People**, **Manage**, choose **+ Add a team member**. It opens a wizard; **Use the full form** opens **Invite someone** instead, and the button remembers which you picked last. **Invite someone** sends an invitation to an email address, with a role on a site. A system manager may leave the role for later or give it on every site; a site manager always chooses a role below site manager, on a site they manage. Oculus must be able to send email first ([email settings](settings.md#email)); until then the screen says so. The link works for 1 to 14 days (7 unless you choose), goes only to that address, and you never see it. The person chooses their own password when they accept it, and sets up two-step sign-in.

**Add a team member** sends the role with the invitation: choose their job, the site and, if you like, one part of the catalog, and they have that role as soon as they join. If the role can't be given by then (you are no longer a system manager, or that part of the catalog is gone), they join without one and you give it from their page. A site manager's invitation stops working instead, once they no longer manage that site.

Someone invited **without a role** can sign in but opens no site until someone gives them one.

**Invited, not here yet**, at the foot of **Manage**, lists the invitations nobody has answered. **Send again** sends a new link, and the one before it stops working. **Withdraw it** stops the link. A site manager sees those for the sites they manage. If someone else has invited the same address for another site, a site manager is told to ask a system manager.

Changes to people (an invitation, a role given or removed, an account disabled) ask for your password or a code again unless you gave one recently.

## The built-in roles

| Role | May |
|---|---|
| Site manager | everything on their site's records, donors and deeds, the site's settings and design, and give or remove the roles below on that site |
| Reviewer | see, add and change records, add scans and files, see old versions, **publish and withdraw** |
| Cataloger | see, add and change records, add scans and files, see old versions (not publish) |
| Scanner | see records and add scans and files to them (no descriptions) |
| Read-only | see records |
| Donor relations | see and change donors, accessions and deeds of gift (no records) |

**People › Roles** shows the same table with every permission, the organization's custom roles beside the built-in ones.

Only site managers may delete records. Donors, accessions and deeds are never public, and only site managers and Donor relations (or a custom role given it) see them.

## Where a role reaches

A role is given **on one site** or **on every site**:

- **On one site**, it reaches the records whose home site that is. Records another site shared with it can be seen there, never changed. A site's settings and design are reached only by a role on that site (or on every site).
- **On every site**, it reaches every site of the organization, now and later. Only the system manager gives roles on every site.
- Records on no site at all are reached by the system manager only.

A role can also be limited to **one collection**: a fonds, series or file and everything filed under it, on the role's site. The People screen gives whole-site roles; a role for one collection is given through the staff API (`POST /api/people/:id/roles` with `scope`, the collection's record ID). A site manager's role is always for a whole site.

A role given or removed takes effect at once, on the person's next action: nobody has to sign in again.

## Site managers

The system manager makes someone a **site manager** of one site (or of every site). Under **People**, a site manager:

- sees the people who hold a role on the sites they manage, and, by name only, the people with no role yet (a system manager gives those their first role);
- gives and removes the roles below site manager on those sites (**Give a role**, **Remove the role** on a person's page), the organization's custom roles included;
- invites new people to those sites, with any role below site manager;
- never makes another site manager, never gives a role on every site, and never touches passwords, two-step sign-in or accounts.

A site manager of every site manages people on every site, but still gives each role on one site at a time.

## The audit trail

**Audit trail**, under Administration, lists the changes to people (invitations, roles given and removed, accounts disabled and enabled) with who made each and when, besides the changes to records. The system manager sees all of it; a site manager sees the changes to the people on the sites they manage.

## Custom roles

The organization may have **its own roles**: a name, a short description and a chosen set of permissions, for work the built-in roles don't fit (a volunteer who adds records but never sees old versions, say). Only the system manager makes, changes and deletes them; once made, a site manager gives them like any built-in role below theirs.

- **What one may hold:** any permission over records, donors and deeds, and the site's settings. Never a system manager's power. A role that may act on records must also see them, and one that may change donors must also see donors.
- **Confirmed first:** a role that may publish, or see or change donors, is saved only after you confirm each of those.
- **People affected:** changing what a role allows while people hold it shows who holds it, and is saved only once you confirm their number. Each holder's access changes on their next action.
- **Deleting:** a role nobody holds is deleted at once. One people hold is deleted only by naming the role to move them to (a built-in role other than site manager, or another custom role), confirming the people, and confirming any publishing or donor permission the move gives them. Each person moves at the same site and collection.
- **Its key:** each role has a key (lower case letters and underscores) that never changes and is what the audit trail shows. Pick it with care.
- **Logged:** every role made, changed or deleted is kept in its own change log, with the permissions it then had and how many people held it.

Until the custom roles screen is in the admin, the system manager uses the staff API with a recent sign-in: `GET /api/custom-roles` lists them, `PUT /api/custom-roles/:key` makes one (`If-None-Match: *`) or changes one (`If-Match: "v<n>"`), `POST /api/custom-roles/:key/delete` deletes one, `GET /api/custom-roles/:key/holders` lists who holds one and `GET /api/custom-roles/history` reads the change log. A refusal names what to confirm (`needs_confirmation`, `affects_people`).

## Accounts

On a person's page the system manager can also:

- **Disable the account**: they are signed out everywhere and can't sign in until it is enabled again. Their roles stay.
- **Send a password reset link** to their own email address (it works for 30 minutes).
- **Reset two-step sign-in**, when they lost their phone and their recovery codes: they set it up again at their next sign-in. While [resetting a lost code by email](settings.md#two-step-methods) is on, they can also do this themselves from the code screen with **Lost your code?**; you get an email notice when someone does, and the audit trail shows it.
- **Sign them out** of every session, in every organization.
