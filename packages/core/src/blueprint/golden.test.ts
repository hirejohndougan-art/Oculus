/**
 * Oculus draws what Blueprint draws (T-199e): every setting of every widget,
 * compared with the answers Blueprint's own PHP gave (golden.fixture.json,
 * written by tools/blueprint-export/golden.mjs).
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { checkBlueprintPage } from "./check.js";
import { blueprintCss, type CssSite } from "./css.js";
import { drawBlueprint, type DrawSite } from "./draw.js";
import { OWN_FORMS, cssRules, tidyHtml } from "./golden.fixtures.js";
import type { PageElement, Settings } from "./types.js";

interface Golden {
  readonly base: Readonly<Record<string, Settings>>;
  readonly plain: Readonly<
    Record<string, { readonly html: string; readonly css: readonly string[] }>
  >;
  readonly cases: readonly {
    readonly w: string;
    readonly s: Settings;
    readonly html?: string;
    readonly css: readonly string[];
    readonly gone: readonly string[];
  }[];
  readonly pages: readonly {
    readonly elements: readonly PageElement[];
    readonly html: string;
    readonly css: readonly string[];
  }[];
}
const golden = JSON.parse(
  readFileSync(new URL("./golden.fixture.json", import.meta.url), "utf8"),
) as Golden;

const css: CssSite = {
  fontStack: () => "'Inter', sans-serif",
  pictureUrl: () => "https://site.test/pier.jpg",
  asset: (name) => `/${name}.svg`,
};
const site: DrawSite = {
  editor: false,
  link: (l) => (l.type === "url" ? l.url : "https://site.test/"),
  picture: () => ({ src: "https://site.test/pier.jpg" }),
  richText: (blocks) =>
    blocks
      .map((b) => (b.type === "paragraph" ? `<p>${b.runs.map((r) => r.text).join("")}</p>` : ""))
      .join(""),
  name: "Site",
  year: 2026,
  search: { action: "/", name: "s", value: "" },
  own: () => undefined,
  words: {
    newTab: "",
    search: "Search",
    link: "Link",
    addButtons: "",
    finished: "Finished:",
    currentStep: "Current step:",
    rated: (rating, most) => `Rated ${rating} out of ${most}`,
    onNetwork: (name, network) => `${name} on ${network}`,
    email: "Email",
    phone: "Phone",
    website: "Website",
    originalPrice: "Original price:",
    salePrice: "Sale price:",
    notIncluded: "(not included)",
    included: "Included",
    leftOut: "Not included",
    comparison: "Comparison table",
    outOf: (score, most) => `${score} out of ${most}`,
    time: "Time",
    cost: "Cost",
    hours: (count) => `${count} hr`,
    minutes: (count) => `${count} min`,
    progress: "Progress",
    ofMost: (most) => `of ${most}`,
    valueOf: (value, most, percent) => `${value} of ${most} (${percent}%)`,
    item: (number) => `Item ${number}`,
    tabs: "Tabs",
    table: "Table",
    announcement: "Announcement",
    moreInformation: "More information",
    timeline: "Timeline",
    choose: "Choose what to show",
    readMore: "Read more",
    readLess: "Read less",
    compare: "Compare before and after images",
    beforeShown: (percent) => `${percent}% of the before image shown`,
    previous: "Previous",
    pause: "Pause",
    play: "Play",
    next: "Next",
    slideOf: (number, total) => `${number} of ${total}`,
    slides: "Slides",
    contents: "Table of Contents",
    shareOn: (network) => `Share on ${network}`,
    picture: "Picture",
    home: "Home",
    breadcrumbs: "Breadcrumbs",
    siteName: "Site name",
    thisPage: "This page",
    noPages: "No pages",
    noContents: "No contents",
    noFigures: "No figures",
    chart: (what) => `Chart: ${what}`,
    figures: "The figures",
    other: "Other",
    backToTop: "Back to top",
    widget: (n) => n,
  },
};

function page(w: string, s: Settings): readonly PageElement[] {
  const settings = { ...golden.base[w], ...s };
  if (w === "section" || w === "container")
    return [{ id: "e1", elType: w, settings, elements: [] }];
  const holder = (elements: readonly PageElement[]) =>
    [{ id: "p1", elType: "section", settings: {}, elements }] as unknown as readonly PageElement[];
  if (w === "column") return holder([{ id: "e1", elType: "column", settings, elements: [] }]);
  const el: PageElement =
    w === "inner-section"
      ? { id: "e1", elType: "section", isInner: true, settings, elements: [] }
      : { id: "e1", elType: "widget", widgetType: w, settings };
  return holder([{ id: "p2", elType: "column", settings: {}, elements: [el] }]);
}

/** Added to Blueprint's rules by Oculus: what a slide's words stand on in a header (S-2510). */
const OURS = /\{\s*--bpb-slide-ground:[^;}]*;?\s*\}$/;

function ours(elements: readonly PageElement[], w = "") {
  const checked = checkBlueprintPage({ v: 1, elements });
  if (!checked.ok) throw new Error(JSON.stringify(checked.issues));
  return {
    html: OWN_FORMS.includes(w) ? "" : tidyHtml(drawBlueprint(elements, site)),
    css: cssRules(blueprintCss(elements, css)).filter((r) => !OURS.test(r)),
  };
}

describe("drawing like Blueprint (T-199e)", () => {
  it.each(Object.keys(golden.plain))("%s, every setting", (w) => {
    const plain = golden.plain[w];
    expect(ours(page(w, {}), w)).toEqual(plain);
    const wrong: unknown[] = [];
    for (const c of golden.cases) {
      if (c.w !== w || !plain) continue;
      const drawn = ours(page(w, c.s), w);
      const got = {
        html: drawn.html,
        css: drawn.css.filter((r) => !plain.css.includes(r)),
        gone: plain.css.filter((r) => !drawn.css.includes(r)),
      };
      const want = { html: c.html ?? plain.html, css: c.css, gone: c.gone };
      if (JSON.stringify(got) !== JSON.stringify(want)) wrong.push({ settings: c.s, got, want });
    }
    expect(wrong).toEqual([]);
  });

  it("whole pages, in the same order", () => {
    for (const p of golden.pages) expect(ours(p.elements)).toEqual({ html: p.html, css: p.css });
  });

  it("covers every widget with many settings", () => {
    expect(Object.keys(golden.plain)).toHaveLength(67);
    expect(golden.cases.length).toBeGreaterThan(1000);
  });
});
