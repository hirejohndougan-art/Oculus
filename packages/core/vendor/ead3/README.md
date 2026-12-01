# The EAD3 schema, for the tests (S-068, D-184)

`ead3.xsd` is the W3C XML Schema of EAD3 1.1.1 (2019-12-16), byte for byte as
the Society of American Archivists publishes it. The tests check every EAD3
file Oculus's writer makes against it (`../../src/ead.schema.fixtures.ts`).
Nothing that ships reads it, and nothing is fetched when the tests run.

| | |
|---|---|
| Source | <https://github.com/SAA-SDT/EAD3>, tag `v1.1.1`, commit `8d2481d88a145e8bc6698b7f3c7d7aa06d938456`, file `ead3.xsd` |
| License | CC0 1.0 Universal (`LICENSE`, the repository's own, copied unchanged) |
| SHA-256 | `cac7ea4afdadf2167c6cc392c93b6526f518cfbeb0f26f6bec4b45b1a9b13b85` |
| Imports | none: the one file is the whole schema |

The EAD 2002 schema is not here and must not be added: it states no license
(D-110). EAD 2002 exports stay checked by the writer's own rules and the
shape table in `../../src/ead-write.test.ts`.

To move to a later EAD3 release, replace the file from that release's tag,
update the commit and the SHA-256 here and in `VENDORED.json`, and run the
tests. The gate's license check (`scripts/check-licenses.mjs`) refuses a
schema file anywhere in the repository that isn't listed in a `VENDORED.json`
beside it with an allowed license, its license text and its SHA-256.
