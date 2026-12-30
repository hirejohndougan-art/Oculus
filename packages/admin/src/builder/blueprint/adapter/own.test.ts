/** @vitest-environment jsdom */
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PageElement, WidgetElement } from "@oculus/core/blueprint";
import { canvasSiteCss } from "./config";
import { OwnWidgets, adminPictures } from "./own";
import type { EditedSite } from "./site";

const site = {
  siteId: "s",
  globals: [{ id: "g" }],
  inExhibit: (id: string) => id === "in-exhibit",
} as unknown as EditedSite;
const widget = (id: string, widgetType: string, settings: object = {}) =>
  ({ id, elType: "widget", widgetType, settings }) as unknown as WidgetElement;
const box = (...elements: WidgetElement[]) =>
  [{ id: "b", elType: "container", settings: {}, elements }] as unknown as PageElement[];

describe("Oculus's own widgets on the canvas", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const serve = (reply: object) => {
    const asked: { part: string; elements: { elements: object[] }[] }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn((_path: string, init: RequestInit) => {
        asked.push(JSON.parse(init.body as string) as never);
        return Promise.resolve(new Response(JSON.stringify(reply)));
      }),
    );
    return asked;
  };

  it("asks once for a page's own widgets, each drawn alike asked for once", async () => {
    const asked = serve({
      html:
        '<main><div class="bpb-el-own0"><div class="bpb-widget__inner"><h2>New</h2></div></div>' +
        '<div class="bpb-el-own1"><div class="bpb-widget__inner"><form></form></div></div></main>',
      css: "",
    });
    const own = new OwnWidgets(site);
    const recent = widget("r1", "recently-added", { count: 3 });
    const again = widget("r2", "recently-added", { count: 3 });
    const form = widget("f1", "site-form");
    const page = box(widget("h", "heading", { title: "x" }), recent, again, form);
    await own.know(page, "page-id");
    await own.know(page, "page-id");
    expect(asked).toHaveLength(1);
    expect(asked[0]?.part).toBe("page");
    expect(asked[0]?.elements[0]?.elements).toHaveLength(2);
    expect(own.html(recent, "page-id")).toBe("<h2>New</h2>");
    expect(own.html(again, "page-id")).toBe("<h2>New</h2>");
    expect(own.html(form, "page-id")).toBe("<form></form>");
    // The header's menu isn't the page's.
    expect(own.html(recent, "header")).toBeUndefined();
  });

  it("leaves out the script a widget brings for visitors (F41)", async () => {
    serve({
      html:
        '<main><div class="bpb-el-own0"><div class="bpb-widget__inner">' +
        '<form></form><script src="/site/search.js"></script></div></div></main>',
      css: "",
    });
    const own = new OwnWidgets(site);
    const form = widget("f1", "site-form");
    await own.know(box(form), "page-id");
    expect(own.html(form, "page-id")).toBe("<form></form>");
  });

  it("asks for an exhibit's page as one, and shows another site's picture through this site (T-207j)", async () => {
    const asked = serve({
      html:
        '<main><div class="bpb-el-own0"><div class="bpb-widget__inner">' +
        '<img src="/site/images/rec/file?from=other"><img src="/site/images/mine/file"></div></div></main>',
      css: "",
    });
    const own = new OwnWidgets(site);
    const lamp = widget("r1", "featured-record");
    await own.know(box(lamp), "in-exhibit");
    expect(asked[0]).toMatchObject({ inExhibit: true });
    expect(own.html(lamp, "in-exhibit")).toBe(
      '<img src="/api/sites/s/other-sites/rec/picture"><img src="/api/records/mine/files/file/thumbnail?size=medium">',
    );
    await own.know(box(widget("r2", "random-items")), "page-id");
    expect(asked[1]).not.toHaveProperty("inExhibit");
  });

  it("shows someone given one exhibit its items' pictures as visitors have them (S-1260)", async () => {
    const drawn = {
      html:
        '<main><div class="bpb-el-own0"><div class="bpb-widget__inner">' +
        '<img src="/site/images/mine/file?size=card" srcset="x 2x"><img src="/site/images/rec/file?from=other">' +
        '<img src="/site/media/m1?v=2"><img src="/site/logo?v=1"></div></div></main>',
      css: "",
    };
    serve(drawn);
    const lamp = widget("r1", "featured-record");
    const own = new OwnWidgets(Object.assign({}, site, { exhibitOnly: true }));
    await own.know(box(lamp), "in-exhibit");
    // No address of a record, which they may not open.
    expect(own.html(lamp, "in-exhibit")).toBe(
      '<img src="/api/sites/s/shown-records/mine/picture"><img src="/api/sites/s/other-sites/rec/picture">' +
        '<img src="/api/sites/s/shown-images/m1"><img src="/api/sites/s/shown-images/logo">',
    );
    // Everyone else has them as before.
    serve(drawn);
    const theirs = new OwnWidgets(Object.assign({}, site, { exhibitOnly: false }));
    await theirs.know(box(lamp), "in-exhibit");
    expect(theirs.html(lamp, "in-exhibit")).toContain(
      '"/api/records/mine/files/file/thumbnail?size=medium"',
    );
    expect(theirs.html(lamp, "in-exhibit")).toContain('"/api/sites/s/media/m1/content"');
  });

  it("shows nothing of its own for a site with no public address", async () => {
    serve({ html: null, css: "" });
    const own = new OwnWidgets(site);
    const recent = widget("r1", "recently-added");
    await own.know(box(recent), "p");
    expect(own.html(recent, "p")).toBeUndefined();
  });

  it("takes pictures from the admin's own addresses", () => {
    const root = document.createElement("div");
    root.innerHTML =
      '<img src="/site/images/rec-1/file-2?size=card" srcset="x 2x"><img src="/site/media/m1?v=2"><img src="/site/logo?v=1">';
    adminPictures(root, "s");
    expect(Array.from(root.querySelectorAll("img")).map((i) => i.getAttribute("src"))).toEqual([
      "/api/records/rec-1/files/file-2/thumbnail?size=medium",
      "/api/sites/s/media/m1/content",
      "/api/sites/s/logo/content",
    ]);
    expect(root.innerHTML).not.toContain("srcset");
  });
});

describe("the site's stylesheet on the canvas", () => {
  const css = '@font-face{font-family:"Lora";src:url("/site/fonts/lora.woff2")}body{margin:0}';

  it("takes fonts from the site's address under the admin's own host, and from nowhere else", () => {
    const here = canvasSiteCss(css, `${window.location.origin}/archives`);
    expect(here).toContain(`url("${window.location.origin}/archives/site/fonts/lora-latin-400`);
    expect(here).not.toContain('"/site/fonts');
    expect(here).toContain("body{margin:0}");
    expect(canvasSiteCss(css, "https://other.example.org")).toBe("body{margin:0}");
  });
});
