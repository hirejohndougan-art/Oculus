// Partner collections (T-216): what staff write down about a partner, and what
// is taken from a partner's OAI-PMH reply. Every name is invented.
import { describe, expect, it } from "vitest";
import {
  checkPartner,
  plainWords,
  readOaiReply,
  wordsQuery,
  type OaiReply,
} from "./partner-collections.js";

const GOOD = {
  name: "Invented Bay Library",
  homeUrl: "https://library.example.org",
  baseUrl: "https://records.example.org/oai",
  credit: "Courtesy of the Invented Bay Library",
};
const PERMISSION = { by: "A. Reader", on: "2026-12-03", document: "Letter, in the Partners file" };

const codes = (input: unknown): string[] => {
  const checked = checkPartner(input);
  return checked.ok ? [] : checked.issues.map((i) => `${i.path.join(".")} ${i.code}`);
};

describe("checking a partner", () => {
  it("keeps what is given, trimmed, and leaves out what is empty", () => {
    expect(
      checkPartner({ ...GOOD, name: "  Invented Bay Library ", set: "", permission: PERMISSION }),
    ).toEqual({ ok: true, value: { ...GOOD, permission: PERMISSION } });
  });

  it("needs a name, a credit, a website and a collecting address", () => {
    expect(codes({})).toEqual([
      "name required",
      "credit required",
      "homeUrl required",
      "baseUrl required",
    ]);
    expect(codes(null)).toEqual([" not_a_partner"]);
    expect(codes({ ...GOOD, extra: 1 })).toEqual(["extra unknown_property"]);
  });

  it("takes only a plain https collecting address, without a sign-in, a port or a query", () => {
    for (const baseUrl of [
      "http://records.example.org/oai",
      "https://a:b@records.example.org/oai",
      "https://records.example.org:8443/oai",
      "https://records.example.org/oai?verb=Identify",
      "https://localhost/oai",
      "javascript:alert(1)",
    ]) {
      expect(codes({ ...GOOD, baseUrl }), baseUrl).toEqual(["baseUrl not_a_collecting_address"]);
    }
    expect(codes({ ...GOOD, homeUrl: "javascript:alert(1)" })).toEqual(["homeUrl not_an_address"]);
    expect(codes({ ...GOOD, set: "photos:local" })).toEqual([]);
    expect(codes({ ...GOOD, set: "photos and maps" })).toEqual(["set not_a_set"]);
  });

  it("takes a permission only whole, on a real day", () => {
    expect(codes({ ...GOOD, permission: { by: "A. Reader" } })).toEqual([
      "permission.on required",
      "permission.document required",
    ]);
    expect(codes({ ...GOOD, permission: { ...PERMISSION, on: "2026-02-30" } })).toEqual([
      "permission.on not_a_day",
    ]);
    expect(codes({ ...GOOD, permission: { ...PERMISSION, recordId: "x" } })).toEqual([
      "permission.recordId not_a_record",
    ]);
    expect(codes({ ...GOOD, credit: "a\u202eb" })).toEqual(["credit bad_text"]);
  });
});

const reply = (inside: string) => `<?xml version="1.0" encoding="UTF-8"?>
<OAI-PMH xmlns="http://www.openarchives.org/OAI/2.0/"><responseDate>2026-12-28T09:00:00Z</responseDate>
<request>https://records.example.org/oai</request>${inside}</OAI-PMH>`;
const dc = (inside: string) =>
  `<metadata><oai_dc:dc xmlns:oai_dc="http://www.openarchives.org/OAI/2.0/oai_dc/" xmlns:dc="http://purl.org/dc/elements/1.1/">${inside}</oai_dc:dc></metadata>`;
const read = (inside: string): OaiReply =>
  readOaiReply(reply(inside), ["https://library.example.org", "https://records.example.org/oai"]);

describe("reading a partner's reply", () => {
  it("reads records, what is gone, and where the next page is", () => {
    const got = read(`<ListRecords>
      <record><header><identifier>oai:example.org:1</identifier><datestamp>2026-01-01</datestamp></header>
        ${dc(`<dc:title>Shrimp boats at the  dock</dc:title><dc:creator>Ada Invented</dc:creator><dc:date>1931</dc:date>
          <dc:identifier>Box 4</dc:identifier><dc:identifier>https://hdl.example.net/20/1</dc:identifier>
          <dc:identifier>https://digital.example.org/items/1</dc:identifier><dc:rights>No known copyright</dc:rights>`)}</record>
      <record><header status="deleted"><identifier>oai:example.org:2</identifier><datestamp>2026-01-02</datestamp></header></record>
      <resumptionToken completeListSize="250">next page/2</resumptionToken></ListRecords>`);
    expect(got).toEqual({
      kind: "records",
      records: [
        {
          sourceId: "oai:example.org:1",
          title: "Shrimp boats at the dock",
          // The partner's own page, before a handle's.
          url: "https://digital.example.org/items/1",
          details: { creators: ["Ada Invented"], dates: ["1931"], rights: ["No known copyright"] },
          words: "shrimp boats at the dock ada invented 1931",
        },
      ],
      deleted: ["oai:example.org:2"],
      token: "next page/2",
      size: 250,
      at: "2026-12-28T09:00:00Z",
    });
  });

  it("takes only web addresses as links, keeps markup as text, and drops what hides text", () => {
    const got = read(`<ListRecords><record><header><identifier>oai:x:1</identifier></header>
      ${dc(`<dc:title>&lt;script&gt;alert(1)&lt;/script&gt;\u202e</dc:title><dc:identifier>javascript:alert(1)</dc:identifier>
        <dc:identifier>https://a:b@example.org/</dc:identifier><dc:description>${"long ".repeat(900)}</dc:description>`)}</record>
      <record><header><identifier>oai:x:2</identifier></header></record></ListRecords>`);
    if (got.kind !== "records") throw new Error(got.kind);
    expect(got.records[0]?.title).toBe("<script>alert(1)</script>");
    expect(got.records[0]?.url).toBeUndefined();
    expect(got.records[0]?.details.description).toHaveLength(2000);
    // One with nothing said of it goes by its identifier.
    expect(got.records[1]?.title).toBe("oai:x:2");
    expect(got.token).toBeUndefined();
  });

  it("never takes a next page it can't ask for as the end of the list", () => {
    expect(
      read(`<ListRecords><resumptionToken>${"x".repeat(5000)}</resumptionToken></ListRecords>`),
    ).toEqual({ kind: "other" });
  });

  it("knows an error, a description and anything else apart", () => {
    expect(read('<error code="noRecordsMatch">None</error>')).toEqual({
      kind: "error",
      code: "noRecordsMatch",
    });
    expect(
      read(`<Identify><deletedRecord>persistent</deletedRecord>
        <granularity>YYYY-MM-DDThh:mm:ssZ</granularity></Identify>`),
    ).toEqual({ kind: "identify", remembersDeleted: true, seconds: true });
    expect(
      read(
        "<Identify><deletedRecord>no</deletedRecord><granularity>YYYY-MM-DD</granularity></Identify>",
      ),
    ).toEqual({ kind: "identify", remembersDeleted: false, seconds: false });
    expect(readOaiReply("<html><body>Not here</body></html>")).toEqual({ kind: "other" });
    expect(readOaiReply("not xml")).toEqual({ kind: "other" });
    expect(
      readOaiReply(
        `<!DOCTYPE x [<!ENTITY a "b">]><OAI-PMH xmlns="http://www.openarchives.org/OAI/2.0/"/>`,
      ),
    ).toEqual({ kind: "other" });
  });
});

describe("the words a record is found by", () => {
  it("leaves out accents, capitals and punctuation, and starts words", () => {
    expect(plainWords("Peña's café, 1931")).toEqual(["pena", "s", "cafe", "1931"]);
    expect(wordsQuery("Shrimp  boats!")).toBe("'shrimp':* & 'boats':*");
    expect(wordsQuery("' | !& (:*")).toBeUndefined();
  });
});
