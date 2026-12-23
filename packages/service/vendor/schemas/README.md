# The schemas a bag is checked against (S-593, D-773)

When someone checks a bag, on the Bags screen or with `npm run bag:check`, its METS and
PREMIS files are checked against these W3C XML Schemas, by libxml2 built as WebAssembly
(the npm package `xmllint-wasm`, MIT). Nothing is fetched while it runs.

| File | What it is | License |
| --- | --- | --- |
| `mets.xsd` | METS 1.12.1, from the Library of Congress, unchanged | CC0 1.0 |
| `premis-v3-0.xsd` | PREMIS 3.0, from the Library of Congress, unchanged; the same file as `packages/core/vendor/premis/` | a work of the United States Government |
| `xlink-attributes.xsd` | the XLink attributes METS uses, written for Oculus: `mets.xsd` imports them from an address that no longer answers | MIT, as Oculus |

`VENDORED.json` holds each file's source and SHA-256; the license check reads it.
