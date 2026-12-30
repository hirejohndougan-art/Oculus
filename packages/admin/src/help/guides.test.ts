// The guides as Oculus's own help (S-3320): the reader on small pieces, and
// on every real guide: nothing left as Markdown marks, every link to a topic
// that is there, and every page's topic one of them.
import type { RouteObject } from "react-router";
import { describe, expect, it } from "vitest";
import {
  findTopic,
  linkTarget,
  plainText,
  readBlocks,
  readGuide,
  readGuides,
  readInline,
  searchTopics,
  subjects,
  type Block,
  type Inline,
} from "./guides";
import managerGuides from "./managerGuides";
import { GENERAL, PLACES, topicFor } from "./places";
import staffGuides from "./staffGuides";

const STAFF = readGuides("staff", staffGuides);
const ALL = [...STAFF, ...readGuides("admin", managerGuides)];
const SITE = "/sites/a1111111-1111-4111-8111-111111111111";

describe("reading a guide", () => {
  it("reads bold, code, links and emphasis, one inside another", () => {
    expect(readInline("Open **[the `list`](a.md#b)** *now* (2 * 3 * 4)")).toEqual([
      { type: "text", text: "Open " },
      {
        type: "strong",
        inside: [
          {
            type: "link",
            href: "a.md#b",
            inside: [
              { type: "text", text: "the " },
              { type: "code", text: "list" },
            ],
          },
        ],
      },
      { type: "text", text: " " },
      { type: "em", inside: [{ type: "text", text: "now" }] },
      { type: "text", text: " (2 * 3 * 4)" },
    ]);
  });

  it("keeps lists inside lists, code inside a list, and a list's first number", () => {
    const blocks = readBlocks([
      "3. One",
      "   - Inner",
      "",
      "   ```",
      "   run it",
      "     further",
      "   ```",
      "4. Two",
      "",
      "After",
    ]);
    expect(blocks).toHaveLength(2);
    const [list] = blocks;
    expect(list).toMatchObject({ type: "list", start: 3 });
    if (list?.type !== "list") throw new Error("not a list");
    expect(list.items).toHaveLength(2);
    expect(list.items[0]?.map((b) => b.type)).toEqual(["paragraph", "list", "code"]);
    expect(list.items[0]?.[2]).toEqual({ type: "code", text: "run it\n  further" });
  });

  it("reads a table, and never takes HTML for anything but text", () => {
    expect(readBlocks(["| A | B |", "| --- | --- |", "| 1 | <b>2</b> |"])).toEqual([
      {
        type: "table",
        head: [[{ type: "text", text: "A" }], [{ type: "text", text: "B" }]],
        rows: [[[{ type: "text", text: "1" }], [{ type: "text", text: "<b>2</b>" }]]],
      },
    ]);
  });

  it("makes a topic of each section, comments left out, a heading in code no section", () => {
    const guide = readGuide(
      "staff/x",
      "# Things: all of them\n<!-- not\nshown -->\nStart.\n\n## What's in a box?\nWords.\n```\n## not one\n```\n\n## What's in a box?\nAgain.",
    );
    expect(guide.title).toBe("Things: all of them");
    expect(guide.topics.map((t) => t.id)).toEqual([
      "staff/x",
      "staff/x#whats-in-a-box",
      "staff/x#whats-in-a-box-1",
    ]);
    expect(guide.topics[0]?.words).toBe("Start.");
  });

  it("leads links to topics, or outside, and never to a script", () => {
    expect(linkTarget("staff/a#b", "c.md#d")).toEqual({ topic: "staff/c#d" });
    expect(linkTarget("staff/a#b", "#d")).toEqual({ topic: "staff/a#d" });
    expect(linkTarget("admin/a", "../staff/c.md")).toEqual({ topic: "staff/c" });
    expect(linkTarget("admin/a", "../../DESKTOP.md")).toEqual({
      url: "https://github.com/hirejohndougan-art/Oculus/blob/main/docs/DESKTOP.md",
    });
    expect(linkTarget("admin/a", "https://example.org/")).toEqual({ url: "https://example.org/" });
    expect(linkTarget("admin/a", "javascript:alert(1)")).toBeUndefined();
  });
});

describe("the real guides", () => {
  const each = (blocks: readonly Block[], see: (inside: readonly Inline[]) => void): void => {
    for (const b of blocks) {
      if (b.type === "list") for (const item of b.items) each(item, see);
      else if (b.type === "table") for (const row of [b.head, ...b.rows]) row.forEach(see);
      else if (b.type !== "code") see(b.inside);
    }
  };

  it("are all there, in their README's order", () => {
    expect(STAFF.length).toBeGreaterThan(15);
    expect(STAFF[0]?.id).toBe("staff/signing-in-and-cataloging");
    expect(ALL.length).toBe(
      Object.keys(staffGuides).length + Object.keys(managerGuides).length - 2,
    );
  });

  it("show no Markdown marks, and every link between them leads to a topic", () => {
    const marks: string[] = [];
    const lost: string[] = [];
    const links = (from: string, inside: readonly Inline[]): void => {
      for (const i of inside) {
        if (i.type === "text" && /\*\*|\]\(|^#+ |`/u.test(i.text)) marks.push(`${from}: ${i.text}`);
        if (i.type === "link") {
          const to = linkTarget(from, i.href);
          if (to === undefined || ("topic" in to && findTopic(ALL, to.topic) === undefined))
            lost.push(`${from}: ${i.href}`);
        }
        if (i.type !== "text" && i.type !== "code") links(from, i.inside);
      }
    };
    for (const guide of ALL)
      for (const topic of guide.topics) {
        expect(plainText(readInline(topic.title))).toBe(topic.title);
        each(topic.blocks, (inside) => {
          links(topic.id, inside);
        });
      }
    expect(marks).toEqual([]);
    expect(lost).toEqual([]);
  });

  it("have every topic a page is given, named exactly", () => {
    const ids = new Set(ALL.flatMap((g) => g.topics.map((t) => t.id)));
    expect([GENERAL, ...PLACES.map(([, topic]) => topic)].filter((x) => !ids.has(x))).toEqual([]);
  });

  it("finds words wherever they are, a topic named for them first", () => {
    const hits = searchTopics(STAFF, "Rooms BOXES");
    expect(hits[0]?.topic.id).toBe("staff/collections-care#rooms-shelves-and-boxes");
    expect(searchTopics(STAFF, "barcode").length).toBeGreaterThan(1);
    expect(searchTopics(STAFF, "zzqx")).toEqual([]);
    expect(searchTopics(STAFF, " . ")).toEqual([]);
  });

  it("make an index in order, with sections and what lists name", () => {
    const all = subjects(STAFF);
    const names = all.map((s) => s.name);
    expect(names).toContain("Hazards");
    expect(names).toContain("Missing items");
    expect([...names].sort((a, b) => a.localeCompare(b, "en"))).toEqual(names);
  });
});

describe("topicFor", () => {
  it("knows a page by its address, the most exact first", () => {
    expect(topicFor("/storage", false)).toBe("staff/collections-care#rooms-shelves-and-boxes");
    expect(topicFor("/storage/care-due", false)).toMatch(/second-look$/);
    expect(topicFor(`${SITE}/collections/x`, false)).toBe("staff/collections#a-collections-tree");
    expect(topicFor(SITE, false)).toMatch(/#finding-records$/);
    expect(topicFor(`${SITE}/records/x`, false)).toMatch(/#cataloging-a-record$/);
    expect(topicFor(`${SITE}/design/exhibits/x/setup/2`, false)).toMatch(/#exhibits$/);
    expect(topicFor("/no/such/page", true)).toBe(GENERAL);
  });

  it("gives the managers' guides to managers alone", () => {
    expect(topicFor("/audit", true)).toBe("admin/people#the-audit-trail");
    expect(topicFor("/audit", false)).toMatch(/^staff\//);
    expect(topicFor("/settings/fixity", false)).toBe(GENERAL);
  });

  it("has no line for a page that is gone", async () => {
    const { ROUTES } = await import("../App");
    const paths = (routes: readonly RouteObject[], above = ""): string[] =>
      routes.flatMap((r) => {
        const path = r.path?.startsWith("/") === true ? r.path : `${above}/${r.path ?? ""}`;
        const own = path.replace(/\/+/g, "/");
        return [own.replace(/:[A-Za-z]+/g, "x"), ...paths(r.children ?? [], own)];
      });
    const all = paths(ROUTES);
    // Design's tabs are one route, `design/:tab`.
    const gone = PLACES.filter(
      ([where]) => !where.source.includes("design") && !all.some((path) => where.test(path)),
    );
    expect(gone.map(([where]) => where.source)).toEqual([]);
  });
});
