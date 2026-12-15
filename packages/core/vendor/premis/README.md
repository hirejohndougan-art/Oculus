# The PREMIS 3.0 schema, for the tests (T-144b3, D-545)

`premis-v3-0.xsd` is the W3C XML Schema of the PREMIS Data Dictionary for
Preservation Metadata, version 3.0, as the Library of Congress publishes it
(header: "VERSION 3.0 … January 18, 2016"; namespace
`http://www.loc.gov/premis/v3`). The tests check every PREMIS document
Oculus's writer makes against it (`../../src/premis.schema.fixtures.ts`).
Nothing that ships reads it, and nothing is fetched when the tests run.

| | |
|---|---|
| Source | <https://www.loc.gov/standards/premis/v3/premis-v3-0.xsd>. loc.gov can't be reached from the sandbox the builders run in, so this copy was taken from the E-ARK project's `eatb` 0.2.9 wheel on PyPI (`eatb/resources/schemas/premis-v3-0.xsd`, MIT-licensed package, wheel SHA-256 `45a9fe8ab0ee26fcde5440b192d121cd897886996a3be28da5c6f220751fa117`). Compare it with loc.gov's copy when you can. |
| License | A work of the United States Government, public domain in the United States (17 U.S.C. § 105); `LICENSE` explains. Allowed for schema files only (`SCHEMA_ONLY_LICENSES` in `scripts/check-licenses.mjs`). |
| SHA-256 | `03b8a77a20b32b882ad799e12262671d07ad18210c60233f4e613a1289491cba` |
| Imports | none: the one file is the whole schema |

To replace it, put loc.gov's file here, update the SHA-256 here and in
`VENDORED.json`, and run the tests.
