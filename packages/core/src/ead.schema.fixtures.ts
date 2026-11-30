// The EAD3 schema check for the tests (S-068, D-184). `writeEad` here is the
// real writer, and every EAD3 file it writes in a test file that imports it
// is checked, once that file's tests have run, against the EAD3 1.1.1 schema
// kept in `packages/core/vendor/ead3/` (SAA's, CC0). The validator is
// libxml2 as WebAssembly (`xmllint-wasm`, MIT, a development dependency):
// tests only, never part of what ships. EAD 2002 has no schema here (its
// schema states no license, D-110); `ead-write.test.ts` checks its shape.
import { readFileSync } from "node:fs";
import { afterAll, expect } from "vitest";
import { validateXML } from "xmllint-wasm";
import { writeEad as plainWriteEad } from "./ead-write.js";

const SCHEMA = readFileSync(new URL("../vendor/ead3/ead3.xsd", import.meta.url), "utf8");
/** WebAssembly pages of 64 KiB: room for the largest file the tests write. */
const MEMORY_PAGES = { initialMemoryPages: 1024, maxMemoryPages: 16_384 };

/**
 * What the EAD3 1.1.1 schema says is wrong with each file, as lines of text
 * (`file 2: …`); none when every file is valid. A file that isn't XML at all
 * is a problem too.
 */
export async function ead3SchemaProblems(files: readonly string[]): Promise<string[]> {
  const problems: string[] = [];
  for (const [i, xml] of files.entries()) {
    const result = await validateXML({
      xml: [{ fileName: "export.xml", contents: xml }],
      schema: [{ fileName: "ead3.xsd", contents: SCHEMA }],
      ...MEMORY_PAGES,
    });
    if (result.valid) continue;
    const said = result.errors.map((e) => e.message.trim()).filter((m) => m !== "");
    // Never "invalid" with nothing to show: fall back to the validator's own output.
    for (const message of said.length > 0 ? said : [result.rawOutput.trim() || "not valid"]) {
      problems.push(`file ${String(i + 1)}: ${message}`);
    }
  }
  return problems;
}

// One set and one `afterAll` per test file: Vitest loads each test file's
// modules apart (its default). With `isolate: false` this module would load
// once and only the first file's exports would be checked (D-184).
const written = new Set<string>();

/** `writeEad`, remembering each EAD3 file it writes for the check below. */
export const writeEad: typeof plainWriteEad = (aid, options) => {
  const result = plainWriteEad(aid, options);
  // `options` may be anything in the tests that pass the writer nonsense.
  if (result.ok && (options as { version?: unknown } | null)?.version === "ead3") {
    written.add(result.value.xml);
  }
  return result;
};

/** How many different EAD3 files this test file has written so far. */
export function ead3FilesWritten(): number {
  return written.size;
}

afterAll(async () => {
  expect(await ead3SchemaProblems([...written])).toEqual([]);
}, 300_000);
