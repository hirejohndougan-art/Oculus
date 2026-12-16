# The MODS 3.8 schema, for the tests (T-160a)

`mods-3-8.xsd` is the W3C XML Schema of MODS version 3.8 (Metadata Object
Description Schema; namespace `http://www.loc.gov/mods/v3`), byte for byte as the
Library of Congress publishes it. The tests check every MODS record Oculus's
writer makes against it (`../../src/mods.schema.fixtures.ts`). Nothing that
ships reads it, and nothing is fetched when the tests run.

| | |
|---|---|
| Source | <https://www.loc.gov/standards/mods/v3/mods-3-8.xsd>, downloaded 2026-12-15 |
| License | A work of the United States Government, public domain in the United States (17 U.S.C. § 105); `LICENSE` explains. Allowed for schema files only (`SCHEMA_ONLY_LICENSES` in `scripts/check-licenses.mjs`). |
| SHA-256 | `ded45d61d3378d4bed750d8f80633bb0b37e1883afd3a106eef6225c54737a18` |
| Imports | the W3C `xml` namespace and the XLink namespace, by web address. Oculus's MODS uses neither, so the test fixture gives the validator two small stand-in schemas in memory (the few attributes the MODS schema refers to) instead of fetching them; this file is not changed. |

To replace it, put loc.gov's current file here, update the SHA-256 here and in
`VENDORED.json`, and run the tests.
