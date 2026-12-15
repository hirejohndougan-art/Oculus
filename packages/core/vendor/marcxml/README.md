# The MARC 21 slim schema, for the tests (S-522, S-237 part 1)

`MARC21slim.xsd` is the W3C XML Schema of MARCXML (the MARC 21 "slim" format;
namespace `http://www.loc.gov/MARC21/slim`; its own header lists versions up
to 1.2, 2009), byte for byte as the Library of Congress publishes it. The
tests check every MARCXML file Oculus's writer makes against it
(`../../src/marc.schema.fixtures.ts`). Nothing that ships reads it, and
nothing is fetched when the tests run.

| | |
|---|---|
| Source | <https://www.loc.gov/standards/marcxml/schema/MARC21slim.xsd>, downloaded 2026-12-15 |
| License | A work of the United States Government, public domain in the United States (17 U.S.C. § 105); `LICENSE` explains. Allowed for schema files only (`SCHEMA_ONLY_LICENSES` in `scripts/check-licenses.mjs`). |
| SHA-256 | `6befa853d5762985a3c23f40400a9b828fbf9b18e330c41808d072b0ed0a8d76` |
| Imports | none: the one file is the whole schema |

To replace it, put loc.gov's current file here, update the SHA-256 here and in
`VENDORED.json`, and run the tests.
