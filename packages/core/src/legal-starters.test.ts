// The approved legal-page starter wording's placeholders (T-102, D-213):
// found on a legal page only, and refused at publish while they remain.
// Every name here is invented.
import { describe, expect, it } from "vitest";
import { convertLayout } from "./blueprint/convert.js";
import { layoutFromBlocks, newNodeId } from "./builder-layout.js";
import { LEGAL_STARTER_PLACEHOLDERS, legalPlaceholdersLeft } from "./legal-starters.js";
import { checkDesignAccessibility } from "./site-accessibility.js";
import { EMPTY_HEADER_FOOTER } from "./site-header-footer.js";
import { EMPTY_MENUS } from "./site-menus.js";
import type { PageBlock, SitePage } from "./site-pages.js";

const id = "0d6f9a3e-8b1c-4f2a-9e5d-7c4b3a2f1e0d";
const page = (
  address: string,
  blocks: readonly PageBlock[],
  title = "Privacy notice",
): SitePage => ({
  id,
  title,
  address,
  blocks,
});
const text = (...paragraphs: string[]): PageBlock => ({ type: "text", paragraphs });
const check = (p: SitePage) =>
  checkDesignAccessibility({
    menus: EMPTY_MENUS,
    pages: { pages: [p] },
    headerFooter: EMPTY_HEADER_FOOTER,
  });

describe("the legal pages' starter placeholders", () => {
  it("lists distinct bracketed spans only", () => {
    expect(new Set(LEGAL_STARTER_PLACEHOLDERS).size).toBe(LEGAL_STARTER_PLACEHOLDERS.length);
    for (const p of LEGAL_STARTER_PLACEHOLDERS) {
      expect(p.startsWith("[") && p.endsWith("]")).toBe(true);
    }
    expect(LEGAL_STARTER_PLACEHOLDERS).toContain("[organization name]");
    expect(LEGAL_STARTER_PLACEHOLDERS).toContain("[number]");
  });

  it("finds them on a legal page, in its title, headings and text", () => {
    const left = legalPlaceholdersLeft(
      page(
        "/privacy",
        [
          { type: "heading", level: 2, text: "About [site name]" },
          text("Last updated: [date]", "We are the Invented County Historical Society."),
        ],
        "Privacy notice for [site name]",
      ),
    );
    expect(left).toEqual([
      { block: "title", text: "[site name]", starter: true },
      { block: 0, text: "[site name]", starter: true },
      { block: 1, text: "[date]", starter: true },
    ]);
  });

  it("finds them on a page of the page builder too, however its words are styled (T-205a)", () => {
    const blocks = [
      { type: "heading", level: 2, text: "About [site name]" } as const,
      text("Last updated: [date]"),
    ];
    const built = convertLayout(
      layoutFromBlocks(blocks, (taken) => newNodeId(Math.random, taken)),
      { spacing: 1, corner: 4, borderWidth: 1 },
    );
    const p: SitePage = { ...page("/privacy", []), blueprint: built };
    expect(legalPlaceholdersLeft(p).map((l) => l.text)).toEqual(["[site name]", "[date]"]);
    expect(check(p).some((f) => f.code === "legal_placeholder_left")).toBe(true);

    const split = structuredClone(built) as unknown as { elements: unknown[] };
    const runs = JSON.stringify(split.elements).replace(
      '{"text":"Last updated: [date]"}',
      '{"text":"Last updated: [da"},{"text":"te]","bold":true}',
    );
    const styled = { v: 1, elements: JSON.parse(runs) as unknown } as SitePage["blueprint"];
    expect(runs).toContain('"bold":true');
    expect(
      legalPlaceholdersLeft({ ...p, ...(styled && { blueprint: styled }) }).map((l) => l.text),
    ).toContain("[date]");
  });

  it("ignores every page but the three fixed places", () => {
    expect(legalPlaceholdersLeft(page("/about", [text("Last updated: [date]")]))).toEqual([]);
    expect(legalPlaceholdersLeft(page("/privacy/old", [text("[date]")]))).toEqual([]);
    for (const address of ["/privacy", "/terms-of-use", "/accessibility"]) {
      expect(legalPlaceholdersLeft(page(address, [text("[date]")]))).toHaveLength(1);
    }
  });

  it("names a placeholder held inside another once, by the outer one", () => {
    const outer = LEGAL_STARTER_PLACEHOLDERS.find(
      (p) => p.includes("[number]") && p !== "[number]",
    );
    expect(outer).toBeDefined();
    const left = legalPlaceholdersLeft(page("/privacy", [text(`Logs. ${outer ?? ""}`)]));
    expect(left.map((p) => p.text)).toEqual([outer]);
    // Filled in only in part: the inner one is still the starter's.
    const part = legalPlaceholdersLeft(
      page("/privacy", [text("[Our host keeps logs for [number] days.]")]),
    );
    expect(part.map((p) => `${String(p.starter)}:${p.text}`)).toEqual(["true:[number]"]);
  });

  it("reports other bracketed text as not the starter's", () => {
    const left = legalPlaceholdersLeft(page("/terms-of-use", [text("As the deed says [sic].")]));
    expect(left).toEqual([{ block: 0, text: "[sic]", starter: false }]);
  });

  it("is refused at publish while a starter placeholder is on a legal page", () => {
    const findings = check(page("/privacy", [text("Write to [contact email].")]));
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      severity: "serious",
      code: "legal_placeholder_left",
      path: ["pages", 0, "blocks", 0],
      key: `pages/${id}/blocks/0`,
    });
    expect(findings[0]?.message).toContain("[contact email]");
    const title = check(page("/accessibility", [], "Accessibility at [site name]"));
    expect(title[0]).toMatchObject({ code: "legal_placeholder_left", path: ["pages", 0, "title"] });
  });

  it("only warns about other brackets, and passes a filled-in page", () => {
    const warned = check(page("/privacy", [text("Quoted as written [sic].")]));
    expect(warned.map((f) => `${f.severity}:${f.code}`)).toEqual(["minor:legal_brackets_left"]);
    expect(check(page("/privacy", [text("Write to info@invented.org.")]))).toEqual([]);
    // The same words on an ordinary page are nobody's business.
    expect(check(page("/about", [text("Write to [contact email].")], "About us"))).toEqual([]);
  });
});
