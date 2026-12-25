# Publishing, review and history

<!-- Written from main on 2026-11-30 (U-011b). Not merged then, and described here only as far as main had them: proposing a change from the record editor (S-098a, S-098b; on main a held save was refused with a message and the proposal was made through the server only), proposing a restore (S-086b2b), and the public pages themselves (T-080). Update the sections marked "when this was written" once those are on main. -->

This part is about what the public sees: how a record gets onto the public site, how it comes off, who checks it, and how to see or undo what was changed. Read [part 1](signing-in-and-cataloging.md) first.

## The four statuses

Every record has a **status**, shown in the record editor and in the Status column of the item list:

| Status | Who can see the record | What it means |
|---|---|---|
| **Draft** | Staff only | Being worked on. Every new record starts here. |
| **Ready for review** | Staff only | Its cataloger thinks it is finished and has asked for it to be checked. |
| **Published** | Staff, and the public on the record's site | On the public site now. |
| **Withdrawn** | Staff only | Was published and has been taken off the public site. |

The buttons that change the status are at the top of the record editor. You see only the ones your role allows:

- **Send for review**: draft → ready for review.
- **Return to draft**: back to draft, for more work.
- **Publish**: onto the public site.
- **Unpublish**: off the public site (the record becomes withdrawn). Nothing is deleted.

Save or discard your changes before changing the status; Oculus asks you to. Each change of status is kept in the record's history with who did it and when.

## Publishing

### What Oculus checks first

**Publish** runs a check, and refuses, with the reasons in words, if the record isn't fit to be public. The usual reasons:

- A **required field** is empty.
- There is **no rights statement**. Objects, archival units and digital files can't be published without one.
- A value **doesn't fit its field** any more (for example, an ID number that no longer matches its type's format after the format was changed).
- The record belongs to an accession whose **deed of gift isn't signed**, or that has an **access restriction** still in force.
- A record it sits under, or a record it links to, has a problem of its own that would show through.

Fix what the message names and try again. There is no way to publish past the check, for anyone.

One thing is a warning, not a refusal: a **recording without captions**. If a sound or video file on the record has no captions track (subtitles in another language don't count), Publish names each such recording and asks **Publish without captions?** Choose **Publish anyway** to go ahead, or **Don't publish yet** and add captions from the recording's Play panel first. Captions are how deaf and hard-of-hearing visitors follow a recording, so add them when you can. Publishing several records at once never confirms this for you: such a record is left unpublished with the same warning, to publish from its own page.

### What becomes public, and what never does

- Only fields the template marks as **public** are shown. A **Staff only** field is never shown, on any page, feed or download.
- A record filed under others shows the public values it **inherits** from them, even if those records above it aren't published themselves.
- Only ID numbers of a **public type** are shown.
- A digital file's **files** are shown once they have passed their virus scan, named by an ID, never by the file name you uploaded.
- A record that is not published simply isn't there for the public: its address answers "not found", exactly like an address that never existed.

If the editor says the record is "published, but no public site shows it yet: its template has no Dublin Core mapping that fits it", tell a system manager. The record is published; the public site just doesn't know how to name its fields until the mapping is added (System settings, Templates).

### After a record is published

- **An edit is public the moment you save.** The save button says **Save and update the public site** to remind you. (With the review step on, see below.)
- **A published record stays publishable.** If an edit would make it fail the publish check (say, you clear the rights statement), the save is refused and nothing changes. Unpublish it first if it really needs to lose something the public site requires.
- **To delete** a published record, unpublish it first.

## The review step

Your organization chooses whether a second person must check what goes public. A system manager turns it on or off under System settings, Publishing ("Review before publishing"). It applies to the whole organization.

**With the review step off:** anyone whose role includes publishing can publish a record straight from a draft, and edits to published records are public at once.

**With the review step on:**

1. **A record is published only after it has been marked ready for review.** The cataloger chooses **Send for review**; someone whose role includes publishing opens it from **Waiting for review**, checks it, and chooses **Publish** or **Return to draft**.
2. **Changes to published records wait for approval.** An edit to a published record isn't saved straight onto the public site. It is kept as a proposed change until someone who may publish on that site approves or rejects it. Files and a recording's captions, subtitles, descriptions and chapters wait the same way: the public site keeps the ones it has until someone approves the change under **Waiting for review** or on the record itself.

### Waiting for review

**Waiting for review**, a tab under **Items** (if your role includes publishing) lists the records sent for review on the sites you can publish on: title, kind, site, and when each was last changed. Open one, read it as a visitor would, and publish it or return it to draft. If you return it, tell the cataloger why; Oculus doesn't send messages for you.

### Changes waiting for approval

On the same page, **Changes waiting for approval** lists the proposed changes to published records.

- Open one to see what would change. **Approve** applies the change to the record and the public site at once ("Approved and published"). **Reject** leaves the record as it was. You can add a reason either way; it is kept with the change.
- Only one change of a record can wait at a time. Decide the waiting one before another can be proposed.
- If the list says a change "can't be applied as it was proposed: the record or its rules have changed since", reject it and ask for it to be proposed again from the record as it is now.
- The person who proposed a change can take it back while it waits.

When this was written, proposing a change from the record editor was still being built: saving an edit to a published record with the review step on was refused with the message that the organization reviews changes that reach the public. If that is what you see, ask a system manager how changes are being handled meanwhile (unpublish, edit, send for review and publish again is the long way round, and works).

## History: seeing and undoing changes

### A record's history

Open a record and find **History** (if your role includes reading history). Every save and every change of status is a **version**, newest first, with who made it, when, the reason they gave, and which fields changed.

- **View** a version to see the record as it was.
- **Compare two versions**: choose "From version" and "To version" to see each changed field, before and after.
- **Restore this version** saves the old version again as a new one. Nothing is lost: the versions in between stay in the history, and you can restore one of those instead.

Restoring is checked like any save. If it would put a value on the public site that isn't there now ("Public values would change"), Oculus lists those fields and asks you to confirm them (**Restore and confirm these values**), because a value stored long ago may have been staff-only then. Only someone who may publish can confirm that for a published record. Save or discard your own unsaved changes before restoring.

With the review step on, restoring a *published* record is a change that reaches the public, so it is held like an edit.

### What is kept, and for how long

Everything, and for good. Versions are never changed or removed, by anyone, including system managers; the database itself refuses. A deleted record's history stays in the audit trail. This is deliberate: an archive should be able to say who changed what and when.

So write as if your words will be read later. Use the **reason** box when you make a change someone might question.

### The audit trail

**Audit trail**, under **Settings** (if your role shows it) lists changes across the organization, newest first: when, who, what, and details. You can filter by person, by date, and by a record's ID.

It shows changes to records (with the fields that changed and any reason), status changes, files added and removed and their virus scans, moves between storage locations, items offered to and accepted by other sites, people invited, enabled and disabled, roles granted and revoked, sign-in events such as a password reset link sent or two-step sign-in reset, changes to templates and settings, and updates of Oculus itself.

Some entries name "Oculus (automatically)" or "Oculus's daily clean-up" instead of a person: those are things the system did on its own.

What you see depends on your role: the audit trail never shows you a change to something you couldn't see for yourself.

## Sharing an item with another site

A published record can also be shown on **another site** (your organization's library as well as its archive, or another organization's site on the same install). The record stays yours: it is edited only on its home site, and the other site shows what the home site shows.

### Offering one

1. Open the published record and find its sharing section. (Only a published record can be offered.)
2. Paste the **site ID** the other site's manager gave you, and for a site of another organization, its **organization ID** too.
3. Choose to offer it. "Offered. The other site's manager can now accept or decline it."

You can **withdraw** an offer or a share at any time from the same section: "That site no longer shows this record." If the other site declines, you can offer the same record again after 30 days.

### Being offered one

**Shared with this site**, under **Public site**, has two lists:

- **Offers waiting for an answer**: what other sites have offered. A site manager **accepts** or **declines** each. You see the item's title, kind and where it is from; its public pages show no other fields.
- **Items shared with this site**: what has been accepted. **Remove** takes one off your site again.

A shared item ends by itself if its home site withdraws it, unpublishes it, moves it or deletes it. Your site then stops showing it; you don't need to do anything.

## If something goes wrong

| What you see | What it means | What to do |
|---|---|---|
| Publish is refused with a list | The publish check found problems. | Each line names a field or a reason. Fix them and publish again. |
| No Publish button | Your role doesn't include publishing, or the review step is on and the record isn't ready for review yet. | **Send for review**, or ask someone who may publish. |
| "A published record must be unpublished first." | You tried to delete a published record. | **Unpublish**, then delete. |
| "Save or discard your changes before changing the status." | You have unsaved changes. | Save or discard, then use the status button. |
| A save of a published record is refused because the organization reviews changes | The review step is on. | See "Changes waiting for approval" above. |
| "Someone has already decided this change." | Another reviewer approved or rejected it first. | Nothing; reload the list. |
| A version "can't be restored" with reasons | The old version would fail today's checks (a template changed since, a number is now taken). | Read the reasons. Often it is easier to copy the old values in by hand from **View**. |
| "Only a published record can be offered." | Sharing needs a published record. | Publish it first. |
