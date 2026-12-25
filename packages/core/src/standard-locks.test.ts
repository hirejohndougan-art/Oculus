// What a site's own standard pages keep (S-1030): what is certain without a
// lock, and the parts a manager marks. Every name here is invented.
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { convertLayout } from "./blueprint/convert.js";
import type { PageElement } from "./blueprint/types.js";
import { layoutFromBlocks, newNodeId } from "./builder-layout.js";
import type { PageBlock, SitePage, SitePages } from "./site-pages.js";
import { certainElements, certainPartShown, partsToMark } from "./standard-locks.js";
import { standardPageIssues } from "./standard-pages.js";

const words = (paragraph: string): PageBlock => ({ type: "text", paragraphs: [paragraph] });
const form = (kind: "contact" | "research_request" = "contact"): PageBlock => ({
  type: "form",
  kind,
});
const page = (address: string, blocks: readonly PageBlock[]): SitePage => ({
  id: randomUUID(),
  title: "Ours",
  address,
  blocks,
});
const layoutOf = (blocks: readonly PageBlock[]) =>
  layoutFromBlocks(blocks, (taken) => newNodeId(Math.random, taken));
/** The same page as the builder before this one kept it, and as today's does. */
const inLayout = (p: SitePage, blocks = p.blocks as readonly PageBlock[]): SitePage => ({
  ...p,
  blocks: [],
  layout: layoutOf(blocks),
});
const inBuilder = (p: SitePage, blocks = p.blocks as readonly PageBlock[]): SitePage => ({
  ...p,
  blocks: [],
  blueprint: convertLayout(layoutOf(blocks), { spacing: 1, corner: 4, borderWidth: 1 }),
});
const site = (...pages: SitePage[]): SitePages => ({ pages });
const issues = (before: SitePage, after: SitePage, published?: SitePage) =>
  standardPageIssues(site(before), site(after), {
    published: published === undefined ? undefined : site(published),
  }).map((i) => i.message.split('"')[1]);

const contact = page("/contact", [words("Call us."), form()]);
const collections = page("/our-collections", [words("What we hold."), { type: "collections" }]);

describe("what is certain on a page a site made itself", () => {
  it.each([
    ["contact form", contact, "Contact form"],
    ["collection cards", collections, "Collection cards"],
  ])("is the %s, however the page is built", (_name, own, name) => {
    const only = [words("Only words now.")];
    for (const before of [own, inLayout(own), inBuilder(own)]) {
      expect(certainPartShown(before)).toBe(name);
      // Moved, reworded, and turned from one kind of page into another.
      const turned = [...(own.blocks as readonly PageBlock[])].reverse();
      for (const after of [{ ...own, blocks: turned }, inLayout(own, turned), inBuilder(own)]) {
        expect(issues(before, after)).toEqual([]);
      }
      for (const after of [{ ...own, blocks: only }, inLayout(own, only), inBuilder(own, only)]) {
        expect(issues(before, after)).toEqual([name]);
      }
    }
  });

  it("may not be hidden from every visitor", () => {
    const before = inBuilder(contact);
    const hide = (e: PageElement): PageElement =>
      e.elType === "widget"
        ? { ...e, settings: { ...e.settings, _draft: "yes" } }
        : ({ ...e, elements: e.elements.map(hide) } as PageElement);
    const { blueprint } = before;
    if (blueprint === undefined) throw new Error("not built");
    const elements = blueprint.elements.map(hide) as typeof blueprint.elements;
    const after: SitePage = { ...before, blueprint: { ...blueprint, elements } };
    expect(issues(before, after)).toEqual(["Contact form"]);
    // Hidden before this rule: the page can still be saved.
    expect(issues(after, after)).toEqual([]);
  });

  it("is never guessed: a page without it, another form, or another page is held to nothing", () => {
    const none = page("/contact", [words("Write to us.")]);
    expect(issues(none, { ...none, blocks: [] })).toEqual([]);
    const other = page("/contact", [form("research_request")]);
    expect(certainPartShown(other)).toBeUndefined();
    expect(issues(other, { ...other, blocks: [] })).toEqual([]);
    const elsewhere = page("/write-to-us", [form()]);
    expect(issues(elsewhere, { ...elsewhere, blocks: [] })).toEqual([]);
    const about = page("/about", [form(), { type: "collections" }]);
    expect(issues(about, { ...about, blocks: [] })).toEqual([]);
  });

  it("is said once where the page also locks it", () => {
    const built = inBuilder(contact);
    const [id = ""] = certainElements("/contact", built.blueprint?.elements ?? [])?.ids ?? [];
    const before = { ...built, locks: [{ id, name: "Contact form" }] };
    expect(issues(before, inBuilder(contact, [words("Gone.")]))).toEqual(["Contact form"]);
  });
});

describe("the parts a manager marks", () => {
  it("are those of the page's kind that aren't certain", () => {
    expect(partsToMark("/about")).toEqual(["About text", "Mission", "Visit details"]);
    expect(partsToMark("/contact")).toEqual(["Contact details"]);
    expect(partsToMark("/our-collections")).toEqual(["Introduction"]);
    expect(partsToMark("/picnic")).toEqual([]);
    expect(certainElements("/about", [])).toBeUndefined();
  });

  it("can be taken back until the page is published with them, and not after", () => {
    const out = inBuilder(page("/about", [words("Who we are."), words("More.")]));
    const id = out.blueprint?.elements[0]?.id ?? "";
    const marked = { ...out, locks: [{ id, name: "About text" }] };
    expect(issues(marked, out, out)).toEqual([]);
    expect(issues(marked, out, marked)).toEqual(["About text"]);
    // A page nobody has seen yet, as Oculus started it: its locks stay.
    expect(issues(marked, out)).toEqual(["About text"]);
  });
});
