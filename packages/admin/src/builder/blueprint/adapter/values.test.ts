/** @vitest-environment jsdom */
import { describe, expect, it } from "vitest";
import type { PageElement } from "@oculus/core/blueprint";
import { validateBlueprint } from "@oculus/core/site-checks";
import { MAX_COLUMNS, newSection } from "../tree";
import type { SitePage } from "../../../sitedesign/types";
import {
  LinkProblem,
  editorElements,
  htmlRich,
  pageElementsOf,
  richHtml,
  type Values,
} from "./values";

const RECORD = "7b0e1a52-6a3a-4f0f-9a37-0f4f2f0c9a11";
const PAGE = "0c9f6d0e-1b1a-4a51-8f43-4f9b7a1f2c33";
const pages: readonly SitePage[] = [{ id: PAGE, title: "Visit", address: "/visit", blocks: [] }];
const values: Values = { pages, pictureUrl: (p) => `/pic/${p.recordId ?? p.mediaId}` };

const widget = (widgetType: string, settings: object, id = "w1"): PageElement =>
  ({ id, elType: "widget", widgetType, settings }) as unknown as PageElement;
const page = (...elements: PageElement[]): readonly PageElement[] =>
  [{ id: "b1", elType: "container", settings: {}, elements }] as unknown as readonly PageElement[];

describe("a page in the editor and back", () => {
  const stored = page(
    widget("heading", {
      title: "Hours",
      link: { link: { type: "page", pageId: PAGE }, external: true },
      title_color: "globals/accent",
    }),
    widget(
      "image",
      {
        image: { recordId: RECORD, alt: "A bridge" },
        link: { link: { type: "record", recordId: RECORD } },
      },
      "w2",
    ),
    widget(
      "text-editor",
      {
        editor: [
          { type: "paragraph", runs: [{ text: "Open " }, { text: "daily", bold: true }] },
          {
            type: "list",
            ordered: false,
            items: [[{ text: "One" }], [{ text: "Two", italic: true }]],
          },
        ],
      },
      "w3",
    ),
  );

  it("comes back the same, and passes the server's check", () => {
    const shown = editorElements(stored, values);
    const back = pageElementsOf(JSON.parse(JSON.stringify(shown)) as unknown[], values);
    expect(back).toEqual(stored);
    const checked = validateBlueprint({ v: 1, elements: back });
    expect(checked.ok ? [] : checked.issues).toEqual([]);
  });

  it("a section as full as the editor lets it be is one the server takes (F41)", () => {
    const take = (n: number) =>
      validateBlueprint({
        v: 1,
        elements: pageElementsOf([newSection(Array<number>(n).fill(100 / n))], values),
      }).ok;
    expect([take(MAX_COLUMNS), take(MAX_COLUMNS + 1)]).toEqual([true, false]);
  });

  it("gives the editor addresses and HTML, which the page never keeps", () => {
    const text = JSON.stringify(editorElements(stored, values));
    expect(text).toContain('"url":"/visit"');
    expect(text).toContain(`"id":"record:${RECORD}"`);
    expect(text).toContain("<p>Open <strong>daily</strong></p>");
    expect(JSON.stringify(stored)).not.toMatch(/\/pic\/|<p>|\/visit/);
  });

  it("leaves out settings a widget doesn't have", () => {
    const [box] = pageElementsOf(
      page(widget("heading", { title: "Hi", _css_classes: "x", _custom_css: "a{}", junk: 1 })),
      values,
    );
    expect(JSON.stringify(box)).not.toMatch(/css|junk/);
  });

  it("keeps a link to an anchor on the page as its name, and gives it back", () => {
    const typed = page(widget("heading", { title: "Hi", link: { url: "#Our Hours" } }));
    const back = pageElementsOf(typed, values);
    expect(back).toEqual(page(widget("heading", { title: "Hi", link: { spot: "our-hours" } })));
    expect(JSON.stringify(editorElements(back, values))).toContain('"url":"#our-hours"');
    const none = page(widget("heading", { title: "Hi", link: { url: "#—" } }));
    expect(() => pageElementsOf(none, values)).toThrow(LinkProblem);
  });

  it("names a link that goes nowhere, and only leaves it out while drawing", () => {
    const wrong = page(widget("heading", { title: "Hi", link: { url: "javascript:alert(1)" } }));
    expect(() => pageElementsOf(wrong, values)).toThrow(LinkProblem);
    const drawn = pageElementsOf(wrong, { ...values, lenient: true });
    expect(JSON.stringify(drawn)).not.toContain("javascript");
  });
});

describe("typed text", () => {
  it("keeps only words, bold, italic, links and lists", () => {
    const rich = htmlRich(
      '<div style="color:red">One <b>two</b><br>three</div><script>x()</script>' +
        '<h3 onclick="x()">Four</h3><ol><li>a<ul><li>b</li></ul></li></ol><p>&nbsp;</p>' +
        '<p><a href="/visit"><i>five</i></a></p>',
      pages,
    );
    expect(rich).toEqual([
      { type: "paragraph", runs: [{ text: "One " }, { text: "two", bold: true }] },
      { type: "paragraph", runs: [{ text: "three" }] },
      { type: "paragraph", runs: [{ text: "Four" }] },
      { type: "list", ordered: true, items: [[{ text: "a b" }]] },
      {
        type: "paragraph",
        runs: [{ text: "five", italic: true, link: { type: "page", pageId: PAGE } }],
      },
    ]);
  });

  it("leaves out marks nobody sees that came with pasted words, but for joiners (S-1896)", () => {
    const teacher = "\u{1F469}\u200D\u{1F3EB}";
    const rich = htmlRich(`<p>Dickin\u00ADson\u200E ${teacher} \u00AD</p>`, pages);
    expect(rich).toEqual([{ type: "paragraph", runs: [{ text: `Dickinson ${teacher}` }] }]);
  });

  it("escapes what it shows", () => {
    expect(richHtml([{ type: "paragraph", runs: [{ text: '<img src="x">' }] }], pages)).toBe(
      "<p>&lt;img src=&quot;x&quot;&gt;</p>",
    );
  });
});
