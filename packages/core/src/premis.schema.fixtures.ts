// The PREMIS 3.0 schema check for the tests (T-144b3, D-545). Every
// document is checked against the Library of Congress's PREMIS 3.0 schema
// kept in `packages/core/vendor/premis/` (a US Government work). The
// validator is libxml2 as WebAssembly (`xmllint-wasm`, MIT, a development
// dependency), as for EAD3 (D-184): tests only, never part of what ships.
import { readFileSync } from "node:fs";
import { validateXML } from "xmllint-wasm";

const SCHEMA = readFileSync(new URL("../vendor/premis/premis-v3-0.xsd", import.meta.url), "utf8");
const MEMORY_PAGES = { initialMemoryPages: 256, maxMemoryPages: 16_384 };

/** What the PREMIS 3.0 schema says is wrong with each document; none when all are valid. */
export async function premisSchemaProblems(files: readonly string[]): Promise<string[]> {
  const problems: string[] = [];
  for (const [i, xml] of files.entries()) {
    const result = await validateXML({
      xml: [{ fileName: "premis.xml", contents: xml }],
      schema: [{ fileName: "premis-v3-0.xsd", contents: SCHEMA }],
      ...MEMORY_PAGES,
    });
    if (result.valid) continue;
    const said = result.errors.map((e) => e.message.trim()).filter((m) => m !== "");
    for (const message of said.length > 0 ? said : [result.rawOutput.trim() || "not valid"]) {
      problems.push(`file ${String(i + 1)}: ${message}`);
    }
  }
  return problems;
}
