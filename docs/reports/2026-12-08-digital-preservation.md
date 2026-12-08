# Digital preservation for Oculus: research and recommended design (T-144a)

Written 2026-12-08 by builder S4 (Sonnet) for John. No code. This is a proposal: T-144b builds nothing until John approves it.

**How far to trust this report.** Facts marked **[checked]** were confirmed against a public page on 2026-12-08 (a web search of the standard's or tool's own site). Facts marked **[recalled]** are from the writer's knowledge of the standards and were not re-read in this run: the fetches of ndsa.org and rfc-editor.org were refused by the session's permission system. The task requires an independent subagent to check every **[recalled]** fact and every source before this goes to John; that check has not been done yet. Where a number matters (a licence, a version, a requirement), treat it as unconfirmed until that check.

---

## 1. Summary for John

1. **Most of what T-144 asks for can be done on shared hosting with no new dependency**, if Oculus does its own work in TypeScript and treats outside tools as optional. The pieces: format identification (a built-in signature table first; Siegfried if the host can run it), scheduled fixity checks (Node's own `crypto`, in small batches in the existing background job), a preservation history (a database table that exports as PREMIS 3 XML), and BagIt export (plain files and checksums; Oculus already writes tar files for backups).
2. **Two parts should wait or be narrowed.** Preservation copies: Oculus can write an uncompressed TIFF from the images it already decodes; JPEG 2000 and PDF/A *conversion* need native encoders or Ghostscript or LibreOffice, whose licences (GPL, AGPL, MPL, LGPL) D-002 forbids bundling. Archivematica transfer is only a BagIt upload to someone else's server and is small once BagIt export exists.
3. **Tools with licences D-002 does not allow** (JHOVE, veraPDF, Ghostscript, ClamAV) can still be used the way D-113 uses ClamAV: an operator installs them, Oculus runs them as a separate program, reads the result, never links or bundles. That needs John's yes.
4. **Honest claim for a small organization:** NDSA Levels, not ISO 16363 or CoreTrustSeal. Oculus can reach Level 2 across most areas and Level 3 for integrity, and should say so in plain words, never "OAIS compliant" or "trustworthy digital repository".
5. **Biggest risk:** shared hosts. Long checks must be cut into time-boxed batches (the cron run is every 5 minutes on John's host), and a host that blocks running programs gets the built-in fallback and a notice, as T-111's host check already does for other features.

Questions for John are in section 11.

---

## 2. OAIS (ISO 14721) and how Oculus maps to it

**What it is.** The Open Archival Information System reference model: ISO 14721, first 2003, revised 2012 (the CCSDS "Magenta Book", CCSDS 650.0-M-2) **[recalled]**; a further revision may exist, which the checker should confirm. It is a vocabulary and a functional model, not a technical specification or a certification.

**Core ideas [recalled].**
- Information packages: **SIP** (what a producer submits), **AIP** (what the archive keeps), **DIP** (what a consumer receives).
- Six functional entities: Ingest, Archival Storage, Data Management, Administration, Preservation Planning, Access.
- Content Information = the Content Data Object plus its Representation Information (what is needed to understand it); Preservation Description Information (PDI) = Reference, Provenance, Context, Fixity (and Access Rights).
- A "Designated Community" decides what "understandable" means.

**Map to Oculus (the writer's reading of the repository).**

| OAIS | Oculus today | Gap |
|---|---|---|
| SIP | An upload to a record (M-002), an EAD or Omeka import, a spreadsheet import (T-116) | No package; the "SIP" is a request. Fine for a small archive; BagIt import is optional later |
| Ingest | Upload checks media type from bytes, records size and SHA-256, queues a virus scan (D-113) | No format identification, no record of what happened (provenance) |
| AIP | The stored original (by content hash) plus the record, its versions and change log | The package is implicit: nothing says which files, metadata and history belong together or what state they were in |
| Archival Storage | One files folder or an S3-compatible bucket (Q-31); full-system backup (T-130) | One copy on one place unless the backup goes elsewhere; no scheduled re-check |
| Data Management | PostgreSQL, search index | Fine |
| Administration | Roles, change log, Problems list | |
| Preservation Planning | None | Format-risk report is the first piece |
| Access / DIP | Public sites, derivatives (thumbnails, tiles), downloads | Derivatives are not recorded as derived from a given original |

**Recommendation.** Do not build a SIP/AIP/DIP machine. Make the AIP *explicit at export*: a BagIt bag is the AIP-on-demand, and an Archivematica transfer is a SIP for someone else's system.

---

## 3. NDSA Levels of Digital Preservation 2.0 and where Oculus stands

**What it is.** The National Digital Stewardship Alliance's matrix, version 2.0 (2019) **[recalled]**: five areas (Storage, Integrity, Control, Metadata, Content) times four levels (1 Know your content, 2 Protect your content, 3 Monitor your content, 4 Sustain your content). It is a self-assessment, not an audit.

**Where Oculus stands (writer's reading; John or a reviewer should confirm).** "Reaches" means with T-144 built as recommended.

| Area | Today | With T-144 (recommended) |
|---|---|---|
| Storage | L1 at best: files and a database backup, but the backup is a file in a folder, often on the same machine (D-284) | L2 if the organization sets a second location (a download, a bucket, a second disk) and the report says whether it has one |
| Integrity | L1: SHA-256 made at upload and stored (M-002); virus scan optional (D-113) | L3: checks on a schedule, mismatches on the Problems list, logged results |
| Control | L1 to L2: roles, permissions, no automatic deletion (D-086), change log | L2 |
| Metadata | L1: inventory is the database; versions and change log are administrative metadata | L2: events (PREMIS) for each file |
| Content | Below L1: formats are not recorded, only a sniffed media type | L2: format ID and a format-risk report; L3 needs validation (see section 6) |

L4 in most areas needs things a one-server install cannot honestly claim (geographic separation of copies, a community-wide format-obsolescence watch).

---

## 4. PREMIS 3.0

**[checked]** The current version of the PREMIS Data Dictionary is 3.0, published June 2015 (full PDF updated November 2015), maintained by the PREMIS Editorial Committee at the Library of Congress. Its data model has four entities: Object (file, bitstream, representation, and, from 3.0, intellectual entity), Event, Agent and Rights. There is an XML schema and an OWL ontology. Sources: https://loc.gov/standards/premis/v3/ and https://loc.gov/standards/premis/version-3-0-dd-announcement.html.

**What Oculus should record (a small, honest subset).**
- **Object:** `objectIdentifier` (the file's id), `objectCategory` = file, `fixity` (algorithm SHA-256, value), `size`, `format` (name, version, PRONOM PUID when known), `originalName`, `storage` (the content hash location), and the relationship "derived from" for thumbnails, tiles and preservation copies.
- **Event** types, using the Library of Congress PREMIS event-type vocabulary where one exists **[recalled]**: `ingestion`, `virus check`, `format identification`, `fixity check`, `message digest calculation`, `replication` (a backup or a copy to a second place), `migration` (a preservation copy), `validation`, `deletion` (never done automatically today), each with date and time, `eventOutcome` (success, failure, with detail), and the linked agent.
- **Agent:** software (Oculus with its version, the identifier tool and its version, clamd's version) and persons (the signed-in user who uploaded).
- **Rights:** Oculus's own rights field (D-011) is richer than preservation needs; export a `rightsStatement` pointing at it, do not duplicate.

**How.** One table `file_events` (organization, file content hash, event type, outcome, detail text, agent kind, agent name and version, time), insert-only like the other logs; it must be cheap enough to write for every fixity run (see section 8: write one event per file *only on a state change or on a schedule's summary*, to avoid a table that grows by millions of rows). Export as PREMIS 3.0 XML inside BagIt and, later, as METS for Archivematica.

**Decision for John:** how much history to keep per file (every check forever, or the last check plus every failure).

---

## 5. BagIt and its profiles

**Specification.** BagIt is RFC 8493 (October 2018), version 1.0 **[recalled]**. A bag is a directory with `bagit.txt` (version and tag-file encoding, UTF-8), a payload under `data/`, one or more payload manifests `manifest-<algorithm>.txt` (checksum, space, path per line), optional `bag-info.txt` (reserved elements such as Source-Organization, Bagging-Date, Payload-Oxum, External-Identifier, External-Description), optional tag manifests `tagmanifest-<algorithm>.txt`. The RFC says implementations MUST support at least SHA-256 and SHOULD support SHA-512 **[recalled]**; MD5 and SHA-1 are historic. Paths use forward slashes, are relative, and must not escape the bag; Unicode normalization of file names is a known trap. A bag need not be one file: it may be a directory or a serialization (tar, zip).

**Profiles.** The BagIt Profiles specification (a JSON description of which tags and manifests a bag must have) is used by several communities **[recalled]**; those named in the task: the Beyond the Repository / APTrust profile, and Archivematica, which writes its own AIPs as a bag with METS and PREMIS inside. The checker should confirm each profile's required tags and version.

**Validators for tests.** bagit-python (Python, Library of Congress; public domain / CC0 **[recalled]**) and the Library of Congress `bagit-java`. Tests should run the real validator in the gate where the tool is installable, as T-144b's brief says.

**Recommendation.** Export a bag as a **ZIP or tar of a bag**, written by Oculus (no dependency), with SHA-256 and SHA-512 manifests, `bag-info.txt` (Source-Organization, Contact-Email only if the organization sets it, Bagging-Date, Payload-Oxum, Bag-Size, External-Identifier = the record id), payload = original files under `data/files/<record id>/<name>`, metadata under `data/metadata/` (Dublin Core XML, EAD for archival units, PREMIS XML, a JSON of the record), and a tag manifest. Whole-site exports must be **resumable and chunked** on shared hosts (the same pattern as D-284's background job and D-285's parts).

---

## 6. Format identification and validation

**Identification: what format is this file?**
- **PRONOM** is the UK National Archives' registry of formats and their identifiers (PUIDs such as `fmt/353` for a TIFF) **[checked]**: https://www.nationalarchives.gov.uk/PRONOM/.
- **Siegfried** (Richard Lehane): signature-based identifier using PRONOM, freedesktop.org MIME-info and Library of Congress FDD signatures; **Apache-2.0**; a single Go binary; latest release seen 1.11.2 (March 2025) with PRONOM v118 **[checked]**: https://pkg.go.dev/github.com/richardlehane/siegfried. Archivematica ships it **[recalled]**. Apache-2.0 fits D-002.
- **DROID** (The National Archives, Java, BSD-style licence **[recalled]**): the reference tool; needs a Java runtime, heavy for shared hosting.
- **`file` / libmagic:** BSD-licensed `file`; gives MIME types, not PUIDs; present on most Linux hosts but not guaranteed.

**Validation: is this file well formed?**
- **JHOVE** (Java; validates TIFF, JPEG, JPEG 2000, PDF, WAVE, GIF, HTML, XML and more) **[recalled]**; its licence has been LGPL **[recalled]**: not allowed by D-002 to bundle or link. Run as a separate operator-installed program only if John allows the D-113 pattern. https://jhove.openpreservation.org/
- **veraPDF** (Java, PDF/A validator, the industry reference for ISO 19005) **[recalled]**; dual-licensed GPLv3+ and MPL 2.0 **[recalled]**; the same "separate program, optional" pattern applies. https://verapdf.org/

**Recommendation.**
1. **Baseline (always on, built into Oculus):** a TypeScript signature table for the formats archives actually hold (TIFF, JPEG, PNG, GIF, JPEG 2000, PDF with its version, WAV, MP3, FLAC, MP4/MOV, plain text, XML, common Office zips, SVG, HEIC), giving a name, version where cheaply readable, PUID, and a **risk class** (preferred, acceptable, at risk, unidentified). Oculus already sniffs the media type from bytes (D-086); this extends that, with a hand-curated table of PUIDs checked against PRONOM by the independent checker.
2. **Better (optional):** if the host check finds a runnable Siegfried binary on the path or in a documented folder, use its answer (run as a child process, JSON output, bounded time and output size) and keep the built-in table as the fallback. Oculus does not download it itself (downloading programs is a separate security question).
3. **Validation** only through an optional separately installed JHOVE or veraPDF, if John agrees; otherwise no "valid" claim, only "identified".

---

## 7. Recommended formats and preservation copies

**Sources to choose by.**
- **Library of Congress, Recommended Formats Statement (RFS):** a yearly document ranking preferred and acceptable formats by content type (still images, audio, video, text, datasets, and so on) **[recalled]**: https://www.loc.gov/preservation/resources/rfs/.
- **FADGI** (Federal Agencies Digital Guidelines Initiative) technical guidelines for digitizing cultural heritage materials: still image (updated 2023 **[recalled]**), audio, video; they specify capture quality (resolution, bit depth, colour management) and recommend TIFF, with JPEG 2000 as an acceptable alternative for some uses.
- **NARA** (U.S. National Archives) preservation and transfer formats: NARA's digital preservation strategy and its format guidance for transfers of digital records **[recalled; the checker must find the current document and its name]**.

**PDF/A (ISO 19005)** [recalled]: -1 (2005, based on PDF 1.4), -2 (2011, PDF 1.7, JPEG 2000 and layers allowed), -3 (2012, allows embedded files), -4 (2020, based on PDF 2.0). PDF/A forbids encryption, external font references and some dynamic content, so converting an arbitrary PDF can change its appearance; conversion needs a real PDF engine (Ghostscript is AGPL, LibreOffice MPL, commercial engines are paid), none of which D-002 allows bundling.

**TIFF vs JPEG 2000 [recalled]:** TIFF 6.0 (baseline, uncompressed or lossless) is simple, universally supported and large; JPEG 2000 (ISO 15444-1) gives lossless compression of roughly half the size and tiles, but has fewer readers and every encoder is a native library (OpenJPEG is BSD-2 but native). Oculus already writes no TIFF and no JPEG 2000.

**Recommendation (preservation copies).**
- **Images:** write an uncompressed (or LZW if John wants the space saving; LZW's patents expired) baseline TIFF from the pixels Oculus already decodes (jpeg-js, pngjs, omggif, the thumbnail decision "Thumbnails: permissive decoders" in DECISIONS.md), with sRGB or the embedded profile noted, only for formats classed "at risk" or for a source that is not already TIFF/JPEG 2000/PNG; the copy is a new file linked as "derived from" the original, made in the background, never replacing it. Not for a 300-megapixel scan on shared hosting: a size cap with a clear message.
- **Documents:** no conversion in the first release. Report the PDF's version and whether it is PDF/A (the PDF/A identification entry in an XMP block can be read without an engine); offer conversion only through an optional installed tool.
- **Audio/video:** identify and report only; migration needs FFmpeg (LGPL/GPL builds), which D-002 rules out for bundling.

---

## 8. Fixity practice

**Facts [recalled].** SHA-256 is the usual algorithm today (MD5 and SHA-1 are collision-weak but still seen in old bags); NDSA says to check at ingest, then on a schedule, and to log the result. Practice varies from every file every 90 days to continuous sampling.

**Recommendation.**
- Keep SHA-256 as the algorithm (it is what M-002 already stores). In BagIt export add SHA-512 only if John wants it.
- **Schedule:** a background batch in the existing cron/always-on job: each run takes the files whose last check is oldest, works for at most N seconds (default 20) and M megabytes read, stops, records progress. A full pass target of **once every 90 days** for the whole collection, adjustable by the organization; the time and bytes per run are settings so a shared host is never starved (S-188). The Problems list shows "never checked", "overdue" and "mismatch".
- **Sampling is not enough for small archives:** with a few hundred gigabytes a full pass is feasible; sampling is offered only as a setting for very large stores.
- **On a mismatch:** do not touch the file; record a `fixity check` failure event; put it on the Problems list with the file, record and last good check; check whether another copy exists (a bucket copy, a backup recorded in the backups table) and say which holds a good copy *only if Oculus can verify it* (it can for the second location it controls; it cannot look inside a downloaded backup the organization keeps elsewhere); never "repair" automatically. Repair is a staff action with a confirm, from a verified good copy.
- **Reads cost money on a bucket** (egress): the S3 case checks with the bucket's own object checksum or ETag where the provider offers it, else a full read on a lower frequency; the organization sets it.

---

## 9. Archivematica and audit standards

**Archivematica [recalled].** Open source (AGPL-3.0), from Artefactual Systems: takes a *transfer*, runs micro-services (virus check, identify with Siegfried, extract packages, normalize to preservation and access formats according to a **Format Policy Registry** (FPR) that maps each PRONOM format to a rule), creates an AIP (a bag containing METS with PREMIS) and a DIP. Standard transfer types include "standard", "zipped bag", "dspace", and "Archivists' Toolkit/ArchivesSpace" CSV-driven. AtoM and ArchivesSpace integrate with it. Because it is AGPL and a separate server, Oculus only *sends* a bag and later *receives* a DIP; no code is shared, so D-002 is not touched.

**Audit standards [recalled].**
- **ISO 16363** audits a repository against OAIS (a large, formal audit); **ISO 16919** sets requirements for the auditors. A small organization does not undertake it.
- **CoreTrustSeal** (Core Trustworthy Data Repositories Requirements, a 16-requirement self-assessment reviewed by peers) is the lighter route; designed for data repositories (research data), and still heavy for a single local museum.
- **NDSA Levels** and the **Digital Preservation Coalition's Rapid Assessment Model** (a maturity model) are the honest tools for a small organization.

**What Oculus can honestly say:** "Oculus gives you the tools to reach NDSA Level 2 to 3 in integrity and metadata; it does not make your organization an OAIS or a trusted repository, which depends on your policies, staffing and second copies." No certification claim anywhere in the product.

---

## 10. How comparable systems do it

| System | Approach (from the writer's knowledge; to be checked) |
|---|---|
| **Archivematica** | The reference workflow: micro-services, Siegfried, FPR rules, AIP as a bag with METS/PREMIS, DIP out. Heavy: its own servers (Gearman, MySQL, Elasticsearch, ClamAV) |
| **AtoM** | A catalogue only; digital objects get derivatives; preservation through Archivematica (DIP upload links objects to AIPs) |
| **ArchivesSpace** | A catalogue; no preservation functions; exports EAD and can feed Archivematica through its integration |
| **Preservica** | Commercial; full OAIS, active preservation (format migration plans), cloud; the high bar and a cost a small society will not match |
| **Islandora** | Fedora repository underneath: checksum at ingest, Fedora's fixity API, PREMIS-like audit events; Islandora 2 uses Fedora 6 (OCFL) |
| **Samvera / Hyrax** | Fedora/Valkyrie; characterizes files with FITS (a wrapper around JHOVE, DROID, ExifTool and others), runs fixity checks periodically, records events |
| **Omeka's preservation modules** | Omeka S has little: a few community modules for fixity and BagIt export (for example "BagIt"-style modules **[recalled; the checker should name and confirm any specific module]**); most Omeka users rely on host backups |

**Lesson:** the successful small-organization pattern is *do the cheap things always* (checksums, a scheduled re-check, a report of formats, a bag export) and hand the heavy work (normalization, validation, audit) to a separate tool by export.

---

## 11. Recommended design for Oculus

**Constraints that shape it:** D-002 permissive licences only; D-004 no AI (format identification is signature matching, not AI); no long processes in a request; no outside service (a bundled or operator-installed tool only); fallbacks through the host check (T-111); one-request start-up module budget (new server code loads with `import()` or a core subpath, as this batch did for spreadsheet import).

**Parts, in build order, with effort in builder runs (one run is about one claimed task) and a decision entry where marked.**

| # | Part | In scope now | Effort | Risk |
|---|---|---|---|---|
| 1 | **Preservation history table and PREMIS XML writer** (`file_events`, insert-only; PREMIS 3 serialization in core, tested against the PREMIS XSD) | yes | 2 (migration + core writer, then wiring ingest/virus/backup events) | schema change: a reviewed migration; table growth (mitigated in section 4) |
| 2 | **Format identification:** the built-in signature table with PUIDs and risk classes, run at upload (the same place the media type is sniffed) and as a background pass over existing files; a "Formats" report (counts by format and risk, files at risk, unidentified); optional Siegfried through the host check | yes | 2 to 3 | wrong PUIDs (checked against PRONOM by a reviewer); Siegfried on the host: not all hosts allow running a binary |
| 3 | **Scheduled fixity:** batch verification in the background job, settings (interval, time and bytes per run), Problems-list entries, events | yes | 2 | reading large files on a shared host; bucket egress cost |
| 4 | **BagIt export** of a record, a collection, the whole site: ZIP/tar of a bag, resumable chunks, Dublin Core, EAD, PREMIS, checksums; tests run a real BagIt validator | yes | 3 | big exports on shared hosts (disk space, time); personal data in metadata: staff-only fields excluded unless the exporter has the right, by the same rule as public output (D-013) |
| 5 | **Preservation copies:** baseline TIFF from images for formats at risk, linked as derived | narrowed to images | 2 | memory on large images (a size cap and the existing decoder budgets) |
| 6 | **Archivematica transfer** (send a bag by the "zipped bag" route to the organization's own Archivematica) and **receive a DIP** link back | later, after 4 | 2 (send) + 2 (receive) | an outgoing connection to an address the user controls: needs the same fixed-host care as look-ups; needs real Archivematica to test, which the gate cannot run |
| 7 | **PDF/A conversion, audio/video migration, JPEG 2000** | **not now** | n/a | licences (D-002); native tools |
| 8 | **Validation with JHOVE or veraPDF as optional installed tools** | only if John says yes | 1 to 2 | running external programs: the D-113 pattern (no shell, fixed argument list, time and output caps) |

**Decision entry needed:** one covering the history table's shape and event types, and the "optional operator-installed tools" rule (like D-113); D-378 reserved by this batch records only that this report exists.

**Honesty rules in the product:** screens say "checked on <date>", "never checked", "format not identified"; never "preserved" or "safe". The Problems list is the only alert channel.

**What is out of scope:** any claim of OAIS conformance or audit; a second copy that Oculus does not control; automatic repair; automatic deletion; storing preservation data about files that are not stored (links).

---

## 12. Questions for John

1. **Second copy:** is a second location (a bucket or another disk the organization sets) something the install wizard should push for, since NDSA Storage Level 2 depends on it and Oculus cannot create it by itself?
2. **Optional installed tools (JHOVE, veraPDF, Siegfried, ClamAV style):** may Oculus run them as separate programs when an operator installs them, under the D-113 rules, even though their licences are not on D-002's list? MPL 2.0 (veraPDF's option) is a file-level copyleft: is that "similarly permissive" for D-002, or does it need your entry?
3. **How much history:** keep every fixity check forever, or only the last check plus every failure?
4. **Fixity cycle:** is 90 days for a full pass right for the Dickinson Historical Society, and should the cron's 5-minute run be allowed to spend 20 seconds on it?
5. **Preservation copies:** baseline TIFF only for images (my recommendation), or do you want JPEG 2000 and PDF/A attempted now through an installed tool?
6. **Bag contents:** may a bag export include staff-only fields and donor records (for the organization's own offsite copy) if the exporter has the right, with an explicit warning, or must it hold public data only unless the organization turns it on?
7. **Archivematica:** does the Society run one, or plan to, or should part 6 stay on the roadmap as "later"?
8. **Claims:** are you content that Oculus says "NDSA Level 2 to 3 tools" and nothing about certification?

---

## 13. Sources

**[checked] 2026-12-08**
- PREMIS Data Dictionary for Preservation Metadata, Version 3.0 (Library of Congress): https://loc.gov/standards/premis/v3/ ; announcement June 10, 2015: https://loc.gov/standards/premis/version-3-0-dd-announcement.html
- PRONOM (The National Archives): https://www.nationalarchives.gov.uk/PRONOM/
- Siegfried: https://pkg.go.dev/github.com/richardlehane/siegfried (Apache-2.0, v1.11.2, March 2025); Portico's use of JHOVE, ExifTool and Siegfried: https://www.portico.org/wp-content/uploads/2023/09/Portico_JHOVE_Usage_1_3.pdf

**[recalled] and for the independent checker to verify (not re-read in this run)**
- ISO 14721:2012 / CCSDS 650.0-M-2 (OAIS); ISO 16363 and ISO 16919; CoreTrustSeal requirements (https://www.coretrustseal.org/)
- NDSA Levels of Digital Preservation v2.0 (2019), https://ndsa.org/publications/levels-of-digital-preservation/ (the fetch was refused by the permission system)
- RFC 8493, The BagIt File Packaging Format (V1.0), https://www.rfc-editor.org/rfc/rfc8493 (the fetch was refused); BagIt Profiles specification; bagit-python (https://github.com/LibraryOfCongress/bagit-python)
- JHOVE (https://jhove.openpreservation.org/), veraPDF (https://verapdf.org/), DROID (https://www.nationalarchives.gov.uk/information-management/manage-information/preserving-digital-records/droid/)
- Library of Congress Recommended Formats Statement, https://www.loc.gov/preservation/resources/rfs/ ; FADGI guidelines, https://www.digitizationguidelines.gov/ ; NARA's digital preservation and transfer guidance (document to be named by the checker)
- ISO 19005 (PDF/A-1 to -4); TIFF 6.0 (Adobe); ISO/IEC 15444-1 (JPEG 2000)
- Archivematica documentation (https://www.archivematica.org/docs/), Format Policy Registry, transfer types; AtoM, ArchivesSpace, Preservica, Islandora, Hyrax and Omeka module documentation for section 10
- Inside this repository: D-002, D-004, D-011, D-086, D-113, D-284, D-285; M-002, Q-31, T-111, T-130; docs/reports/2026-12-hosting-research.md
