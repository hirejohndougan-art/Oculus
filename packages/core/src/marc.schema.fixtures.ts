// The MARCXML check for the tests (T-135a, D-291; S-522). Every MARCXML file
// the writer makes is checked against the Library of Congress's own MARC 21
// slim schema, vendored in `packages/core/vendor/marcxml/` (a US government
// work). Run with libxml2 as WebAssembly (`xmllint-wasm`, tests only).
import { readFileSync } from "node:fs";
import { validateXML } from "xmllint-wasm";

const SCHEMA = readFileSync(new URL("../vendor/marcxml/MARC21slim.xsd", import.meta.url), "utf8");

/** What the Library of Congress's schema says is wrong with each file; none when every file is valid. */
export async function marcXmlSchemaProblems(files: readonly string[]): Promise<string[]> {
  const problems: string[] = [];
  for (const [i, xml] of files.entries()) {
    const result = await validateXML({
      xml: [{ fileName: "marc.xml", contents: xml }],
      schema: [{ fileName: "MARC21slim.xsd", contents: SCHEMA }],
    });
    if (result.valid) continue;
    const said = result.errors.map((e) => e.message.trim()).filter((m) => m !== "");
    for (const message of said.length > 0 ? said : [result.rawOutput.trim() || "not valid"]) {
      problems.push(`file ${String(i + 1)}: ${message}`);
    }
  }
  return problems;
}
