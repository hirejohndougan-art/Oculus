// The holding institution block on a public page (S-492): the record's
// address, contact, opening times, access, accessibility and holdings under
// their labels in a fixed order, escaped, line breaks kept; nothing when the
// record isn't public on the site or has no details. Every name is invented.
import { describe, expect, it } from "vitest";
import { newRecordId, type SitePage } from "@oculus/core";
import { validateSitePage } from "@oculus/core/site-checks";
import { DEFAULT_LOOK, sitePage, type Look, type PageCollections } from "./public-pages.js";

const look: Look = { ...DEFAULT_LOOK, siteName: "Invented Archive", logo: undefined };
const record = newRecordId();

function page(blocks: unknown[]): SitePage {
  const checked = validateSitePage({
    id: newRecordId(),
    title: "Visit",
    address: "/visit",
    blocks,
  });
  if (!checked.ok) throw new Error(JSON.stringify(checked.issues));
  return checked.value;
}

function found(p: SitePage, publicRecords: string[]) {
  return { page: p, globals: {}, pageAddresses: {}, publicRecords };
}

const collections: PageCollections = {
  featured: new Map(),
  recent: [],
  institutions: new Map([
    [
      record,
      {
        id: record,
        title: "An invented historical society",
        details: {
          holdings: "Photographs & <papers>",
          opening_times: "Tuesday to Saturday\n10 to 4",
          institution_address: "100 Invented Street",
        },
      },
    ],
  ]),
};

function section(body: string): string {
  return /<section class="page-institution">[\s\S]*?<\/section>/.exec(body)?.[0] ?? "";
}

describe("the holding institution block", () => {
  it("draws the details under their labels, in order, escaped, with line breaks", () => {
    const p = page([{ type: "institution", recordId: record }]);
    const body = sitePage(look, p, found(p, [record]), new Map(), new Map(), collections).body;
    const shown = section(body);
    expect(shown).toContain(`<a href="/records/${record}">An invented historical society</a>`);
    expect(shown).toContain("Tuesday to Saturday<br />10 to 4");
    expect(shown).toContain("Photographs &amp; &lt;papers&gt;");
    expect(shown).not.toContain("<papers>");
    const order = ["Address", "Opening times", "What we hold"].map((v) => shown.indexOf(v));
    expect(order.every((at) => at > 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(shown).not.toContain("Accessibility");
  });

  it("uses the block's heading when it has one", () => {
    const p = page([{ type: "institution", recordId: record, heading: "Plan your visit" }]);
    const body = sitePage(look, p, found(p, [record]), new Map(), new Map(), collections).body;
    expect(section(body)).toContain(`<a href="/records/${record}">Plan your visit</a>`);
  });

  it("draws nothing for a record not public on the site, or one never read", () => {
    const p = page([{ type: "institution", recordId: record }]);
    expect(sitePage(look, p, found(p, []), new Map(), new Map(), collections).body).not.toContain(
      "page-institution",
    );
    expect(sitePage(look, p, found(p, [record])).body).not.toContain("page-institution");
  });
});
