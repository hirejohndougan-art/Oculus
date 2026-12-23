import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { ES } from "./catalogs/es.js";
import { EN_READING } from "./catalogs/en-reading.js";
import { readingPage } from "./reading-page.js";
import { READING_PAGE_ADDRESS, validateSitePages } from "./site-pages.js";

const text = (blocks: ReturnType<typeof readingPage>["blocks"]) =>
  blocks.flatMap((b) => (b.type === "heading" ? [b.text] : b.type === "text" ? b.paragraphs : []));

describe("the How to read our records page (S-426)", () => {
  it("is a page the site's checks take, at its own address", () => {
    const page = { id: randomUUID(), ...readingPage() };
    expect(page.address).toBe(READING_PAGE_ADDRESS);
    const checked = validateSitePages({ pages: [page] });
    expect(checked.ok, JSON.stringify(checked)).toBe(true);
  });

  it("explains every sign the records use", () => {
    const { blocks } = readingPage();
    expect(blocks.flatMap((b) => (b.type === "heading" ? [b.text] : []))).toEqual([
      "Square brackets",
      "Dates",
      "Creator and donor",
      "Type and format",
      "Subjects",
      "Identifiers",
      "Rights",
      "Can you help?",
    ]);
    const all = text(blocks).join("\n");
    for (const sign of ["devised title", "[1925]", "1925?", "--", "genre", "medium", "donor"]) {
      expect(all).toContain(sign);
    }
  });

  it("uses every word in its list, and names no organization or place of one", () => {
    const used = new Set<string>();
    const page = readingPage((key) => {
      used.add(key);
      return EN_READING[key] ?? "";
    });
    expect([...used].sort()).toEqual(
      Object.keys(EN_READING)
        .filter((k) => k.startsWith("reading_page."))
        .sort(),
    );
    expect(text(page.blocks).every((t) => t !== "")).toBe(true);
    expect(JSON.stringify(page)).not.toMatch(/Dickinson|Texas|Galveston|DHS|Oculus/iu);
  });

  it("is made in another language from the word lists", () => {
    const page = readingPage((key) => ES[key] ?? "missing");
    expect(page.title).toBe("Cómo leer nuestros registros");
    expect(text(page.blocks)).not.toContain("missing");
    expect(page.address).toBe(READING_PAGE_ADDRESS);
  });
});
