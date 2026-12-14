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

## What is out of scope

Omeka modules' own data (mapping, annotations, collecting forms…), sites,
pages, navigation, themes and users. A later task may add a module.
