// Looking a book up at the Library of Congress (S-484, D-714): one HTTPS
// address, the words typed kept inside one quoted term; MARCXML answers read
// as a MARC file is; a bad answer refused, a bad record left out. Invented.
import { describe, expect, it } from "vitest";
import { locBookResults, locBookUrl, locBookWithIsbn, locBooks } from "./library-congress.js";

const ISBN = "9780140328721";
const marc = (title: string, extra = "") =>
  `<record xmlns="http://www.loc.gov/MARC21/slim"><leader>00000nam a2200000 a 4500</leader>
  <datafield tag="100" ind1="1" ind2=" "><subfield code="a">Author, Invented,</subfield></datafield>
  <datafield tag="245" ind1="1" ind2="0"><subfield code="a">${title} :</subfield><subfield code="b">a tale /</subfield></datafield>
  <datafield tag="260" ind1=" " ind2=" "><subfield code="b">Invented Press,</subfield><subfield code="c">1988.</subfield></datafield>${extra}</record>`;
const isbn = `<datafield tag="020" ind1=" " ind2=" "><subfield code="a">0140328726 (pbk.)</subfield></datafield>`;
const answer = (...records: string[]) =>
  new TextEncoder().encode(
    `<?xml version="1.0"?><zs:searchRetrieveResponse xmlns:zs="http://www.loc.gov/zing/srw/"><zs:version>1.1</zs:version><zs:numberOfRecords>${String(records.length)}</zs:numberOfRecords><zs:records>${records
      .map(
        (r) =>
          `<zs:record><zs:recordSchema>marcxml</zs:recordSchema><zs:recordData>${r}</zs:recordData></zs:record>`,
      )
      .join("")}</zs:records></zs:searchRetrieveResponse>`,
  );

describe("locBookUrl", () => {
  it("asks one HTTPS address, by ISBN in both forms or by one quoted title", () => {
    const byIsbn = locBookUrl({ isbn: ISBN });
    expect(byIsbn.origin + byIsbn.pathname).toBe("https://lx2.loc.gov/sru/lcdb");
    expect(byIsbn.searchParams.get("query")).toBe(`bath.isbn=${ISBN} or bath.isbn=0140328726`);
    expect(byIsbn.searchParams.get("recordSchema")).toBe("marcxml");
    const byTitle = locBookUrl({ title: 'fox" or cql.anywhere=\\* ?' });
    expect(byTitle.searchParams.get("query")).toBe('dc.title="fox or cql.anywhere="');
  });
});

describe("locBooks", () => {
  it("copies each record as a MARC file's, and finds the one with the ISBN", () => {
    const read = locBooks(answer(marc("Old atlas"), marc("Invented fox", isbn)));
    if (!read.ok) throw new Error(JSON.stringify(read.issues));
    expect(read.value.map((b) => b.title)).toEqual(["Old atlas", "Invented fox"]);
    expect(locBookWithIsbn(read.value, ISBN)?.title).toBe("Invented fox");
    expect(locBookWithIsbn(read.value, "9780000000002")).toBeUndefined();
    expect(locBookResults(read.value)).toMatchObject([
      // An old book with no ISBN still comes whole.
      { title: "Old atlas: a tale", year: "1988", book: { fields: { subtitle: "a tale" } } },
      { isbn: ISBN, publisher: "Invented Press" },
    ]);
    expect(locBookResults(read.value)[0]).not.toHaveProperty("isbn");
  });

  it("leaves out what isn't a titled MARC record, and refuses what isn't an answer", () => {
    const none = locBooks(answer("<mods/>", `<record xmlns="urn:other"/>`));
    expect(none).toEqual({ ok: true, value: [] });
    expect(locBooks(answer())).toEqual({ ok: true, value: [] });
    const text = (s: string) => locBooks(new TextEncoder().encode(s));
    expect(text("<html/>")).toMatchObject({ ok: false, issues: [{ code: "not_sru" }] });
    expect(
      text(
        "<searchRetrieveResponse><diagnostics><diagnostic/></diagnostics></searchRetrieveResponse>",
      ),
    ).toMatchObject({ ok: false, issues: [{ code: "diagnostic" }] });
    expect(text('<!DOCTYPE x [<!ENTITY a "b">]><searchRetrieveResponse/>').ok).toBe(false);
    expect(text("not xml").ok).toBe(false);
  });
});
