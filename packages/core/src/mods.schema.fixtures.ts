// The MODS check for the tests (T-160a, D-483). Every MODS record the writer
// makes in a test is checked against the Library of Congress's own MODS 3.8
// schema, vendored in `packages/core/vendor/mods/` (a US government work). Run
// with libxml2 as WebAssembly (`xmllint-wasm`, tests only).
//
// The schema imports the W3C `xml` namespace and XLink by web address. Oculus's
// MODS uses neither, so the two imports are pointed, in memory, at empty
// stand-in schemas of their own namespaces; the vendored file is not changed.
import { readFileSync } from "node:fs";
import { validateXML } from "xmllint-wasm";

const SCHEMA = readFileSync(new URL("../vendor/mods/mods-3-8.xsd", import.meta.url), "utf8")
  .replace("http://www.loc.gov/mods/xml.xsd", "xml-standin.xsd")
  .replace("http://www.loc.gov/standards/xlink/xlink.xsd", "xlink-standin.xsd");
// Only what the MODS schema refers to: `xml:lang` and `xml:space`, and XLink's `simpleLink` attributes.
const XML_STAND_IN = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" targetNamespace="http://www.w3.org/XML/1998/namespace"><xs:attribute name="lang" type="xs:language"/><xs:attribute name="space"><xs:simpleType><xs:restriction base="xs:NCName"><xs:enumeration value="default"/><xs:enumeration value="preserve"/></xs:restriction></xs:simpleType></xs:attribute></xs:schema>`;
const XLINK_STAND_IN = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" targetNamespace="http://www.w3.org/1999/xlink"><xs:attributeGroup name="simpleLink"><xs:attribute name="href" type="xs:anyURI"/></xs:attributeGroup></xs:schema>`;

/** What the Library of Congress's schema says is wrong with each record; none when every record is valid. */
export async function modsSchemaProblems(files: readonly string[]): Promise<string[]> {
  const problems: string[] = [];
  for (const [i, xml] of files.entries()) {
    const result = await validateXML({
      xml: [{ fileName: "mods.xml", contents: xml }],
      schema: [{ fileName: "mods-3-8.xsd", contents: SCHEMA }],
      preload: [
        { fileName: "xml-standin.xsd", contents: XML_STAND_IN },
        { fileName: "xlink-standin.xsd", contents: XLINK_STAND_IN },
      ],
    });
    if (result.valid) continue;
    const said = result.errors.map((e) => e.message.trim()).filter((m) => m !== "");
    for (const message of said.length > 0 ? said : [result.rawOutput.trim() || "not valid"]) {
      problems.push(`file ${String(i + 1)}: ${message}`);
    }
  }
  return problems;
}
