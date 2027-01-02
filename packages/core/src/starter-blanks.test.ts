import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { READING_PAGE_ADDRESS, legalPageAt } from "./site-page-parts.js";
import { checkDesignAccessibility } from "./site-accessibility.js";
import { STARTER_BLANKS, blanksIn } from "./starter-blanks.js";
import { starterSite } from "./starter-site.js";

const site = starterSite(randomUUID);
const check = (design: Pick<typeof site, "pages" | "headerFooter">) =>
  checkDesignAccessibility({ menus: site.menus, ...design }).filter((f) => f.code === "blank_left");
/** The same with every blank filled in. */
const filled = <T>(value: T): T =>
  JSON.parse(
    STARTER_BLANKS.reduce(
      (text, blank) => text.replaceAll(JSON.stringify(blank).slice(1, -1), "Invented words"),
      JSON.stringify(value),
    ),
  ) as T;

describe("the blanks a new site starts with (S-3740)", () => {
  it("lists every one on the starter's pages and footer, and no other", () => {
    const text = JSON.stringify([
      site.headerFooter,
      // "How to read our records" shows brackets as examples of what a record says.
      site.pages.pages.filter(
        (p) => legalPageAt(p.address) === undefined && p.address !== READING_PAGE_ADDRESS,
      ),
    ]);
    const there = new Set(
      [...text.matchAll(/\[[^[\]"{}]+\]/gu)].map((m) => m[0]).filter((b) => /\p{L}/u.test(b)),
    );
    expect([...there].sort()).toEqual([...STARTER_BLANKS].sort());
  });

  it("warns once a page, and for the footer, naming each blank there", () => {
    const found = check(site);
    expect(found.every((f) => f.severity === "minor")).toBe(true);
    const footer = found.find((f) => f.key === "headerFooter/footer/blanks");
    expect(footer?.message).toContain("[Your organization's name], [Street address");
    expect(footer?.message).toContain("[Phone number], [Email address]");
    const about = site.pages.pages.find((p) => p.address === "/about");
    expect(found.find((f) => f.key === `pages/${about?.id ?? ""}/blanks`)?.message).toContain(
      'Page "About" (/about) still has blanks to fill in',
    );
    // The home page's mission and vision hide until they are written, and the
    // legal pages have their own rule.
    const named = found.map((f) => f.message).join("\n");
    expect(named).not.toContain('Page "Home"');
    expect(named).not.toContain("/privacy");
  });

  it("warns of a blank beside words already written, and stops once all are filled in", () => {
    const pages = site.pages;
    const half = JSON.parse(
      JSON.stringify(pages).replace("[Your mission statement.]", "[Your mission statement.] soon"),
    ) as typeof site.pages;
    expect(check({ ...site, pages: half }).some((f) => f.message.includes('Page "Home"'))).toBe(
      true,
    );
    expect(check(filled(site))).toEqual([]);
  });

  it("leaves other words in brackets alone", () => {
    expect(blanksIn("Dear [illegible], sincerely [name torn off]")).toEqual([]);
    expect(blanksIn("[Email address] or [Phone number]")).toEqual([
      "[Email address]",
      "[Phone number]",
    ]);
  });
});
