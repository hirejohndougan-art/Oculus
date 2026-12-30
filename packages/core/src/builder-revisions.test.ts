// Revisions of builder pages (T-131c, D-247): which pages a publish keeps a
// revision of, restoring one into the pages, and comparing two layouts.
// Every name here is invented.
import { describe, expect, it } from "vitest";
import { checkLayout, layoutFromBlocks, type PageLayout } from "./builder-layout.js";
import {
  MAX_PAGE_REVISIONS,
  changedBuilderPages,
  compareLayouts,
  stableJson,
  withRestoredLayout,
} from "./builder-revisions.js";
import type { Issue } from "./issues.js";
import { newRecordId } from "./record-id.js";
import { checkBlock, validateSitePages, type SitePages } from "./site-pages.js";

function layout(input: unknown): PageLayout {
  const issues: Issue[] = [];
  const out = checkLayout(input, [], issues, checkBlock);
  if (out === undefined) throw new Error(JSON.stringify(issues));
  return out;
}

const w = (id: string, text: string) => ({
  id,
  kind: "widget",
  widget: "heading",
  settings: { level: 2, text },
});
const col = (id: string, children: unknown[], desktop = 12) => ({
  id,
  kind: "column",
  span: { desktop },
  children,
});
const sec = (id: string, columns: unknown[]) => ({ id, kind: "section", children: columns });

const base = layout({
  sections: [
    sec("sec001", [col("col001", [w("wid001", "One"), w("wid002", "Two"), w("wid003", "Three")])]),
    sec("sec002", [col("col002", [w("wid004", "Four")])]),
  ],
});

describe("comparing layouts", () => {
  it("finds nothing between a layout and itself", () => {
    expect(compareLayouts(base, base)).toEqual([]);
    expect(MAX_PAGE_REVISIONS).toBe(50);
  });

  it("finds added, removed, changed and moved elements", () => {
    const next = layout({
      sections: [
        sec("sec001", [
          col("col001", [w("wid003", "Three"), w("wid001", "One, changed"), w("wid002", "Two")]),
        ]),
        sec("sec002", [col("col002", [w("wid005", "Five")])]),
      ],
    });
    expect(compareLayouts(base, next)).toEqual([
      { change: "moved", id: "wid003", kind: "widget", widget: "heading" },
      { change: "changed", id: "wid001", kind: "widget", widget: "heading" },
      { change: "added", id: "wid005", kind: "widget", widget: "heading" },
      { change: "removed", id: "wid004", kind: "widget", widget: "heading" },
    ]);
  });

  it("counts a move to another container, and a container's own change", () => {
    const next = layout({
      sections: [
        sec("sec002", [col("col002", [w("wid004", "Four"), w("wid002", "Two")], 12)]),
        {
          ...sec("sec001", [col("col001", [w("wid001", "One"), w("wid003", "Three")])]),
          style: { desktop: { background: "surface" } },
        },
      ],
    });
    const changes = compareLayouts(base, next);
    expect(changes).toContainEqual({
      change: "moved",
      id: "wid002",
      kind: "widget",
      widget: "heading",
    });
    expect(changes).toContainEqual({ change: "changed", id: "sec001", kind: "section" });
    // One of the two sections swapped places; only one of them is "moved".
    expect(changes.filter((c) => c.change === "moved" && c.kind === "section")).toHaveLength(1);
    expect(changes.some((c) => c.id === "wid001" || c.id === "wid003")).toBe(false);
  });
});

describe("revisions of a site's pages", () => {
  const ids = (() => {
    let n = 0;
    return () => `p${String((n += 1)).padStart(7, "0")}`;
  })();
  const pages = (list: unknown[]): SitePages => {
    const r = validateSitePages({ pages: list });
    if (!r.ok) throw new Error(JSON.stringify(r.issues));
    return r.value;
  };
  const a = newRecordId();
  const b = newRecordId();
  const simple = { id: a, title: "About", address: "/about", blocks: [{ type: "search" }] };
  const built = {
    id: b,
    title: "Visit",
    address: "/visit",
    blocks: [],
    layout: layoutFromBlocks([{ type: "heading", level: 2, text: "Hours" }], ids),
  };

  it("keeps a revision of each builder page that is new or changed", () => {
    const live = pages([simple, built]);
    expect(changedBuilderPages(undefined, live).map((p) => p.id)).toEqual([b]);
    expect(changedBuilderPages(live, live)).toEqual([]);
    // Equal data with keys in another order is no change.
    const reordered = pages([simple, JSON.parse(JSON.stringify(built)) as unknown]);
    expect(changedBuilderPages(live, reordered)).toEqual([]);
    const switched = pages([
      { ...simple, blocks: [], layout: layoutFromBlocks([{ type: "search" }], ids) },
      built,
    ]);
    expect(changedBuilderPages(live, switched).map((p) => p.id)).toEqual([a]);
  });

  it("puts a revision's layout back on its page, which then checks whole", () => {
    const live = pages([simple, built]);
    const revision = layoutFromBlocks([{ type: "heading", level: 3, text: "Old hours" }], ids);
    const restored = withRestoredLayout(live, a, revision);
    expect(restored?.pages[0]?.blocks).toEqual([]);
    expect(restored?.pages[0]?.layout).toBe(revision);
    expect(validateSitePages(JSON.parse(JSON.stringify(restored)) as unknown).ok).toBe(true);
    expect(withRestoredLayout(live, newRecordId(), revision)).toBeUndefined();
  });

  it("keeps what the page always keeps, and that it isn't ready, when a revision is put back", () => {
    const element = { id: "aaaaaa1", elType: "widget", widgetType: "heading", settings: {} };
    const blueprint = { v: 1, elements: [element] } as never;
    const locks = [{ id: "aaaaaa1", name: "Title" }];
    const page = { ...simple, blocks: [], blueprint, locks, draft: true } as never;
    expect(withRestoredLayout({ pages: [page] }, a, blueprint)?.pages[0]).toMatchObject({
      locks,
      draft: true,
      blueprint,
    });
  });

  it("writes stable JSON whatever the key order", () => {
    expect(stableJson({ b: 1, a: [{ d: 2, c: undefined }] })).toBe('{"a":[{"d":2}],"b":1}');
  });

  it("keeps what makes a page a lesson when a version is put back (S-1897)", () => {
    const lesson = { grades: "4", questions: ["Who built the depot?"] };
    const page = { ...simple, lesson } as never;
    const old = layoutFromBlocks([{ type: "heading", level: 2, text: "Old" }], ids);
    expect(withRestoredLayout({ pages: [page] }, a, old)?.pages[0]).toMatchObject({ lesson });
  });
});
