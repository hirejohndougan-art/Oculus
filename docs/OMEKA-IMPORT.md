# Importing an Omeka S archive (Phase 6)

How Oculus brings the archive part of an Omeka S installation over: items
with all their metadata, item sets as collections, and media files with
their metadata (John, 2026-12-07). Sites, pages, menus and staff accounts
do not come over (T-096 and T-097 dropped): sites and pages are rebuilt in
Oculus by hand, and staff are invited fresh. The decision is D-526.

The importer is code in this repository, built and tested against
fixtures. It never runs against the Society's live Omeka site from a build
or a test; John's own migration run comes after (T-100, T-101).

## Three steps

1. **Read** (T-091): Oculus reads the Omeka S REST API into a local
   **snapshot**, a folder of JSON files plus the downloaded originals. The
   admin pastes the site's address and an API key (a read-only Omeka user's
   key). Nothing is written to Oculus's catalog in this step.
2. **Map** (T-092): from the snapshot's vocabularies, properties and
   resource templates Oculus writes a **mapping file** with sensible
   defaults. The admin reviews it and may change it before importing.
3. **Import** (T-093 to T-095, T-098): Oculus plans the import from the
   snapshot and the mapping (the **dry run**: counts, unmapped properties,
   problems, nothing written), then does it: item sets become collections,
   items become records, media become digital assets with their files, and
   old Omeka links get redirects. Every run writes a report.

An offline JSON export in the same shape as a snapshot works too, for hosts
that block API access.

## The snapshot

A folder:

```
snapshot.json                  the manifest (below)
vocabularies/page-0001.json    one file per API page, as Omeka sent it
properties/page-0001.json
resource_classes/page-0001.json
resource_templates/page-0001.json
sites/page-0001.json           read only for site slugs (old links)
item_sets/page-0001.json
items/page-0001.json …
media/page-0001.json …
files/<media id>               each original, named by its Omeka media ID
```

The manifest (`format: "oculus-omeka-snapshot"`, `version: 1`) names the
source (scheme, host and path only: **never the API key**), when the read
started and finished, each resource's pages read so far (so a stopped read
resumes at the next page), and each downloaded original's size and SHA-256.
An original is kept only when its SHA-256 matches the one Omeka recorded
(`o:sha256`); one that doesn't is deleted and reported.

## How things map

| Omeka S | Oculus |
|---|---|
| item | an `object` record on the target site, its template the one the admin chooses (the starter `item` template by default) |
| item set | an archival unit at level `collection` on the target site |
| an item's item sets | the first becomes the item's collection (its `parentId`, D-373: one home); the others are listed in the report |
| media | a `digital_asset` record representing the item, with the original file attached through the normal upload path |
| resource template, property, vocabulary | the mapping file: each property used goes to the record's title, a template field, or a new field added to the template |
| Omeka resource ID | a current identifier of type `omeka_id` (label "Former Omeka ID"), staff only |
| `o:is_public: false` | the record stays a private draft |
| `o:created`, `o:modified` | kept in the record's history note and the report |
| dcterms:rights | by the rights setting (below) |

Omeka S gives items, item sets and media IDs from one sequence, so the
plain number is unique across them and is the identifier's value.

**What doesn't fit isn't lost** (T-100, D-881). These go to the record's
staff notes, and the dry run's report counts them with examples: a private
value, a property the mapping leaves out, a second value for a field that
takes one, a value of a kind Oculus doesn't know (map coordinates, say), a
note Omeka keeps on one value, and the item's class. A date in words
("circa 1910", "May 4, 1912") is read as a date when it can mean one thing
only, its words kept in the staff notes; "5/4/1912" isn't guessed. Not kept
at all, and said in the report: the language a value is marked with, an
item's own thumbnail picture, and item sets past the first.

**Private stays private.** A record whose title is private in Omeka is
"Untitled", a draft, its title in the staff notes. A private item's name is
never written into another record's public field.

**Re-running** the import updates what changed and never duplicates: a
record is found by its `omeka_id` identifier, and an unchanged one is left
alone.

**Rights** (Q-29, John 2026-12-14: A). By default Omeka's rights text is
kept as a rights note (the `omeka_rights` field), never turned into a
license or CC0. A rights value that is already a rightsstatements.org or
Creative Commons 4.0 / CC0 address becomes the record's rights statement.
The setting can map a rights text to a statement instead (for example
"Free Use" to rightsstatements.org "No Copyright - Other Known Legal
Restrictions"), with the original words kept as the statement's note. A
record without a statement can't be published (D-011): it lands as a draft
and the report lists it.

**Media**: files go through the normal upload (virus scan, checksums,
thumbnails and tiles). YouTube, oEmbed and URL media are kept as links;
HTML media is kept as text, sanitized, never run. A file Omeka lost is
reported, and the import goes on.

**Old links** (T-098): `/s/<site>/item/<id>`, `/s/<site>/item-set/<id>`,
`/item/<id>`, `/item-set/<id>`, `/files/original/<file>` and
`/files/large/<file>` (and the other derivative sizes) redirect to the new
pages and files through the site's redirects (T-088a). A record that is
private gets no redirect (D-133: it answers 404 like a missing one).

## Limits

- Pages of 50 resources, a pause of 500 ms between requests by default (the
  admin may change both), so the Omeka server is never hurried.
- The read keeps one page in memory at a time. The plan reads the snapshot
  page by page and keeps only what it needs of each item (about 2 KB): at
  most 50,000 items, 5,000 item sets and 200,000 media in one import.
- Estimate for the Society: its Omeka archive holds a few thousand items;
  a snapshot of their metadata is tens of megabytes, the originals several
  gigabytes, and a full read at the default pace takes about an hour plus
  the downloads.

## Running it (T-099)

- **Set up:** nothing to do. Oculus keeps what it reads in
  `<OCULUS_FILES_DIR>-imports/omeka`, which it makes itself (S-3420). To use
  another disk, set `OCULUS_OMEKA_DIR` (an absolute path, never inside
  `OCULUS_FILES_DIR`, and not one that holds it) and restart Oculus. It needs
  room for the originals. Each organization gets
  a folder in it holding `snapshot/`, `mapping.json` and `report.json`
  (D-528).
- **System settings → Import from Omeka S** (system managers only): read
  the site (address and key; the key is used for that read and never kept),
  check the mapping (a table, and the mapping file to change it), do a dry
  run, then import into the site you choose there. A read or an import
  can be stopped and started again. The last import's report can be
  downloaded.
- **Reading it again** (T-100): once a read is finished, "Read it again"
  starts from the beginning and takes the old snapshot's place when it ends.
  Originals whose checksum hasn't changed aren't downloaded twice. If Omeka
  turns the new read away, the old snapshot stays. An unfinished read carries
  on, or starts over when the box is ticked.
- **The dry run ends in a report** in plain words: what to put right first,
  what didn't map, rights, what stays a draft, files, and what else to know.
  "Download this report" saves it as a text file. Private values and private
  items are counted in it, never quoted.
- **Items copied by hand before** (S-1005, D-992): the dry run lists every
  record whose staff notes say it came from an Omeka item ("Copied from Omeka S
  item #979") and that the import didn't make itself. Say of each whether it is
  that item; the import doesn't start while one is unanswered. A yes leaves the
  record as it is: not retitled, refiled, relinked or published. Its files that
  are the same as Omeka's aren't added again; ones it lacks are, as scans of
  it, and the item's old Omeka addresses lead to it. A no imports the item as a
  new record. The answers are kept in `copies.json` for the next run.
- **An offline export** (for hosts that block the API; S-525, D-842): zip the
  snapshot folder (`snapshot.json`, the page folders and `files/`) and upload
  it on the same screen, up to 16 GB. Oculus checks all of it (nothing that
  leads out of its folder, no links, sizes and counts within limits, every
  page and original the manifest names and nothing else, each original's
  SHA-256) and only then puts it in place as the organization's snapshot; an
  earlier snapshot is replaced only when the box is ticked. Behind a proxy or
  PHP, their own upload limits apply first; a larger export can still be
  copied to `<OCULUS_OMEKA_DIR>/<organization ID>/snapshot/` on the server.
- **The mapping used is kept** after the first import, so running it again
  maps the same way.

## The dry run on the Society's data (T-100, John)

All of it was rehearsed on 2026-12-24 on a throwaway install with an invented
Omeka site (`packages/api/src/omeka-rehearsal.test.ts` does it again with
every run of the tests). What is left needs the Society's own data.

On a **test install**, never the live Oculus and never by a build:

1. Make a read-only user in the Society's Omeka S (role "Researcher" or a
   custom read-only role) and an API key for it. Keep the key out of chats,
   tickets and files.
2. Check the test install's disk has room for the originals. The starter
   "Item" template works as it is; another one must be for objects, archival
   units and digital assets, or the dry run says so. Make a site for the
   archive.
3. Sign in as a system manager, open System settings → Import from Omeka S,
   paste the Omeka address and the key, and **Read the Omeka site**. At the
   default pace this takes about an hour plus the downloads; it can be
   stopped and resumed. No key to give? An offline export can be uploaded
   there instead (S-525).
4. **Check the mapping**, then **Do a dry run** and **Download this report**.
   If it says nothing read is private but Omeka has private items, the key's
   user can't see them: read it again with another key.
5. Optionally **Import** on the test install and look through a sample of
   records, files and old links as [CUTOVER.md](CUTOVER.md) describes.
6. The report is the list of what didn't map; anything in it, or in step 5,
   that came out wrong goes in as a new task.

Rights (Q-29) are John's call: the default keeps Omeka's rights words as a
note; a rights text can be mapped to a statement in the mapping's
`rights.statements`.

## Files only (T-121)

On an item's Files panel, **From Omeka S** copies chosen media originals of
one Omeka item in as scans of the item being edited (D-529): address and an
optional read-only key, search the items, tick the files, Copy. Each file
goes through the normal upload with its checksum checked. Rights: Omeka's
rights words are kept as a note unless "use Omeka's rights address as the
rights statement" is ticked. Nothing else comes over.

## What is out of scope

Omeka modules' own data (mapping, annotations, collecting forms…), sites,
pages, navigation, themes and users. A later task may add a module.
