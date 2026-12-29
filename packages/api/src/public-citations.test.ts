// The citations an item page offers (S-625): APA 7 and MLA 9 from public
// values. Every name and item is invented.
import { describe, expect, it } from "vitest";
import { apaCitation, mlaCitation, personOf, type CitationSource } from "./public-item-parts.js";

const base: CitationSource = {
  title: "An invented depot",
  creators: ["Smith, John Allen, 1880-1950"],
  date: "1912-05-03",
  identifier: "2026.001",
  noun: "photograph",
  siteName: "Invented Society",
  url: "https://x.example/records/1",
  accessed: "2026-12-23",
};
/** As it is read: the italics as underscores, the rest of the markup gone. */
const read = (value: unknown): string =>
  String(value)
    .replace(/<\/?i>/g, "_")
    .replace(/<[^>]+>/g, "")
    .replaceAll("&amp;", "&");
const apa = (over: Partial<CitationSource> = {}) => read(apaCitation({ ...base, ...over }));
const mla = (over: Partial<CitationSource> = {}) => read(mlaCitation({ ...base, ...over }));

describe("an item's citations (S-625)", () => {
  it("write the item as each style does", () => {
    expect(apa()).toBe(
      "Smith, J. A. (1912, May 3). _An invented depot_ (2026.001) [Photograph]. Invented Society. Retrieved December 23, 2026, from https://x.example/records/1",
    );
    expect(mla()).toBe(
      "Smith, John Allen. _An invented depot_. 3 May 1912. _Invented Society_, 2026.001, https://x.example/records/1. Accessed 23 Dec. 2026.",
    );
  });

  it("put the title first with no creator, and say a missing date only in APA", () => {
    const none = { creators: [], identifier: undefined, date: undefined, url: undefined };
    const { creators, title, siteName, accessed } = { ...base, ...none };
    const bare = { creators, title, siteName, accessed };
    expect(read(apaCitation(bare))).toBe("_An invented depot_. (n.d.). Invented Society.");
    expect(read(mlaCitation(bare))).toBe(
      "“An invented depot.” _Invented Society_. Accessed 23 Dec. 2026.",
    );
  });

  it("list several creators", () => {
    const two = { creators: ["Smith, John", "Doe, Mary-Ann"] };
    expect(apa(two)).toMatch(/^Smith, J\., & Doe, M\.-A\. \(1912/);
    expect(mla(two)).toMatch(/^Smith, John, and Mary-Ann Doe\. _/);
    const three = { creators: [...two.creators, "Invented Studio"] };
    expect(apa(three)).toMatch(/^Smith, J\., Doe, M\.-A\., & Invented Studio\. \(/);
    expect(mla(three)).toMatch(/^Smith, John, et al\. _/);
  });

  it("never turn round a name that isn't written as a person's heading", () => {
    for (const name of [
      "Invented Historical Society",
      "John Smith",
      "Invented Film Works, Inc.",
      "Dickinson, Texas",
      "Harris, Lewis, Poe & Co.",
      "First Church (Galveston, Tex.)",
    ]) {
      expect(personOf(name), name).toBeUndefined();
      expect(apa({ creators: [name] }).startsWith(name), name).toBe(true);
    }
    expect(personOf("de la Cruz, Ana María, active 1912")).toEqual({
      surname: "de la Cruz",
      given: "Ana María",
    });
    expect(apa({ creators: ["Poe, Ed, Jr., b. 1900"] })).toMatch(/^Poe, E\., Jr\. \(/);
  });

  it.each([
    ["1912", "(1912).", " 1912. "],
    ["1912-05", "(1912, May).", " May 1912. "],
    ["1912~", "(ca. 1912).", " circa 1912. "],
    ["1912?", "(ca. 1912).", " circa 1912. "],
    ["1950/1955", "(1950–1955).", " 1950–1955. "],
    ["188X", "(1880s).", " 1880s. "],
    ["1912-21", "(Spring 1912).", " Spring 1912. "],
    ["before the flood", "(before the flood).", " before the flood. "],
  ])("write the date %s", (date, inApa, inMla) => {
    expect(apa({ date })).toContain(inApa);
    expect(mla({ date })).toContain(inMla);
  });

  it("keep a title's own ending, and escape everything", () => {
    expect(mla({ title: "Who goes there?", noun: "letter" })).toContain("“Who goes there?” 3 May");
    const out = String(
      apaCitation({ ...base, title: "<script>x</script>", creators: ["A <b>"], siteName: "<i>S" }),
    );
    expect(out).not.toMatch(/<script|<b>|<i>S/);
    expect(String(mlaCitation({ ...base, identifier: "<u>1" }))).toContain("&lt;u&gt;1");
  });

  it("draw one line with no added spaces, so what is copied is what is read", () => {
    for (const out of [String(apaCitation(base)), String(mlaCitation(base))]) {
      expect(out).not.toMatch(/\n| {2}/);
    }
  });
});
