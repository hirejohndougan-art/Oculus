/**
 * Writes packages/core/src/blueprint/golden.fixture.json: every setting of
 * every widget, with sample values, drawn by Blueprint's own PHP (T-199e).
 * golden.test.ts draws the same with Oculus's engine and compares. Run after
 * settings.mjs, with packages/core built.
 *
 *   node tools/blueprint-export/golden.mjs ../blueprint
 */
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { WIDGETS } from "../../packages/core/dist/blueprint/data.js";
import { deviceKey, widgetSettings } from "../../packages/core/dist/blueprint/settings.js";
import {
  OWN_FORMS,
  cssRules,
  tidyHtml,
} from "../../packages/core/src/blueprint/golden.fixtures.ts";

const here = dirname(fileURLToPath(import.meta.url));
const RECORD = "0b4d3c1e-5a6f-4e2d-9c8b-7a6f5e4d3c2b";

const SIDES = { top: 1, right: 2, bottom: 3, left: 4 };
const size = (n, unit) => ({ size: n, unit });
function samples(s) {
  switch (s.type) {
    case "text":
      return s.selectors ? ["1fr 2fr", "repeat(auto-fit, minmax(220px, 1fr))"] : ["Bay & pier"];
    case "textarea":
      return ["One\nTwo"];
    case "wysiwyg":
      return [[{ type: "paragraph", runs: [{ text: "Hello" }] }]];
    case "select":
    case "choose":
      return Object.keys(s.options ?? {});
    case "icon":
      return ["star", "", "play"];
    case "switch":
      return ["yes", ""];
    case "number":
      return [Math.max(2, s.min ?? 2)];
    case "color":
      return ["#1F4D3F", "globals/accent"];
    case "slider":
      return (s.units ?? ["px"]).map((u, i) => size(i ? 1.5 : 7, u));
    case "dimensions":
      return [
        { ...SIDES, unit: s.units?.at(-1) ?? "px" },
        { top: 5, right: "", bottom: "", left: "" },
      ];
    case "url":
      return [
        { link: { type: "url", url: "https://example.org/a" } },
        { link: { type: "home" }, external: true },
      ];
    case "media":
      return [{ recordId: RECORD, alt: "A pier" }];
    case "typography":
      return [
        {
          global: "heading",
          weight: "700",
          transform: "uppercase",
          style: "italic",
          decoration: "underline",
        },
        {
          family: "inter",
          size: size(20, "px"),
          size_mobile: size(1.2, "rem"),
          line_height: size(1.4, ""),
          letter_spacing_tablet: size(-0.5, "px"),
          word_spacing: size(1, "em"),
        },
      ];
    case "background":
      return [
        { color: "globals/surface" },
        {
          image: { recordId: RECORD },
          position: "top left",
          position_mobile: "center center",
          repeat: "repeat-x",
          size: "contain",
          size_tablet: "custom",
          size_width_tablet: size(60, "%"),
        },
        { type: "classic", color: "rgba(0, 0, 0, .5)", image: { recordId: RECORD } },
        {
          type: "gradient",
          grad_color: "#fff",
          grad_color_b: "globals/accent",
          grad_angle: 45,
          grad_stop: 10,
        },
        { type: "gradient", grad_type: "radial", grad_color: "#fff", grad_position: "top left" },
      ];
    case "border":
      return [
        {
          style: "solid",
          width: { ...SIDES, unit: "px" },
          width_mobile: { top: 1, right: 1, bottom: 1, left: 1, unit: "em" },
          color: "globals/border",
        },
        { style: "dashed" },
        { style: "none", color: "#000" },
      ];
    case "box_shadow":
      return [
        { color: "#000", h: 1, v: 2, blur: 3, spread: 4 },
        { color: "#000", inset: true },
        { h: 4 },
      ];
    case "text_shadow":
      return [{ color: "#000", h: 1, v: 2, blur: 3 }];
    case "css_filters":
      return [{ blur: 2, brightness: 110, hue: 20, contrast: 100 }];
    default:
      return [];
  }
}

/** Settings that make another setting's condition hold. */
function meets(known, condition, seen = new Set()) {
  const out = {};
  for (const [key, wants] of Object.entries(condition ?? {})) {
    const not = key.endsWith("!");
    const name = key.replace(/!$/, "");
    const s = known.byName.get(name);
    if (!s || seen.has(name)) continue;
    const value = not
      ? samples(s).find((v) => v !== "" && ![wants].flat().includes(v))
      : [wants].flat()[0];
    Object.assign(out, meets(known, s.condition, new Set([...seen, name])), { [name]: value });
  }
  return out;
}

const entry = (fields) => ({ _id: "aa1", ...fields });
const answer = entry({
  title: "When?",
  content: [{ type: "paragraph", runs: [{ text: "Now" }] }],
});
const base = {
  heading: { title: "Heading" },
  "text-editor": { editor: [{ type: "paragraph", runs: [{ text: "Hello" }] }] },
  "button-group": { buttons: [entry({ text: "Go", link: { link: { type: "home" } } })] },
  "icon-list": { items: [entry({ text: "One", icon: "check" })] },
  image: { image: { recordId: RECORD, alt: "A pier" } },
  // Blueprint's own samples link to "#", which isn't a link here: these say what they link to.
  "team-member": {
    name: "Ana Ruiz",
    social: [entry({ icon: "mail", url: { link: { type: "url", url: "https://example.org/a" } } })],
  },
  "process-steps": { steps: [entry({ title: "Bring it in", text: "One\nTwo", icon: "camera" })] },
  "social-icons": {
    items: [entry({ network: "facebook", link: { link: { type: "home" } } })],
  },
  "price-table": {
    features: [entry({ text: "Copies", icon: "check" })],
    link: { link: { type: "home" } },
  },
  "call-to-action": { link: { link: { type: "home" } } },
  "hover-card": { link: { link: { type: "home" } } },
  "review-box": {
    link: { link: { type: "home" } },
    criteria: [entry({ label: "Guide", score: 9 })],
  },
  "comparison-table": {
    plans: [
      entry({ title: "Friend", price: "$25", link: { link: { type: "home" } } }),
      { _id: "bb2", title: "Family", featured: "yes", badge: "Popular" },
    ],
    rows: [
      entry({ label: "Visits", values: "yes | Up to 4" }),
      { _id: "bb2", label: "Events", heading: "yes" },
      { _id: "bb3", label: "Talks", note: "Six a year", values: "no" },
    ],
  },
  "how-to": {
    steps: [entry({ title: "Gloves", text: [{ type: "paragraph", runs: [{ text: "First" }] }] })],
  },
  "image-swap": {
    image: { recordId: RECORD, alt: "A pier" },
    hover_image: { recordId: RECORD, alt: "Later" },
  },
  accordion: { items: [answer, { ...answer, _id: "bb2", title: "" }] },
  toggle: { items: [answer, { ...answer, _id: "bb2", title: "Why?" }] },
  "stats-grid": {
    items: [entry({ icon: "users", number: 12500.5, suffix: "+", label: "Visits" })],
  },
  tabs: {
    tabs: [answer, { ...answer, _id: "bb2", title: "Where?", icon: "star", icon_active: "check" }],
  },
  "flip-box": { link: { link: { type: "home" } } },
  tooltip: { content: answer.content },
  "business-hours": {
    rows: [
      entry({ day: "Monday", hours: "9 to 5" }),
      { _id: "bb2", day: "Sunday", closed: "yes", hours: "9 to 5" },
    ],
  },
  "data-table": {
    header: "Name | Year | Paid",
    rows: [entry({ cells: "Ana | 1910 | $5" }), { _id: "bb2", cells: "Ben | 1912 | " }],
    rows_text: "Name | Year\nAna | 1910\n\nBen & Co | 1912 | more",
    csv_text: 'Name,Year\n"Ruiz, Ana",1910\n"He said ""yes""",1912',
  },
  "notification-bar": { link: { link: { type: "home" } } },
  timeline: {
    items: [
      entry({ date: "May 4, 1912", title: "Depot opens", content: answer.content, icon: "star" }),
      { _id: "bb2", date: "1899", title: "A town" },
      { _id: "bb3", date: "long ago", title: "", content: answer.content },
    ],
  },
  "content-toggle": { content_a: answer.content, content_b: answer.content },
  "content-reveal": { content: answer.content },
  "image-accordion": { items: [entry({ title: "Pier", image: { recordId: RECORD } })] },
  "before-after": {
    before_image: { recordId: RECORD, alt: "Then" },
    after_image: { recordId: RECORD, alt: "Now" },
  },
  hotspot: {
    image: { recordId: RECORD, alt: "A map" },
    pins: [entry({ title: "Depot", content: answer.content })],
  },
  gallery: { gallery: [entry({ image: { recordId: RECORD, alt: "A pier" } })] },
  "image-carousel": { gallery: [entry({ image: { recordId: RECORD, alt: "A pier" } })] },
  "testimonial-carousel": { items: [entry({ quote: "Lovely", name: "Ana Ruiz", rating: 5 })] },
  "logo-carousel": { logos: [entry({ name: "Museum", image: { recordId: RECORD } })] },
  slides: { slides: [entry({ title: "Welcome", bg_color: "#1f4d3f" })] },
  "share-buttons": { networks: [entry({ network: "facebook" })] },
  "device-mockup": { image: { recordId: RECORD, alt: "A page" }, alt: "A page" },
  "scrolling-image": { image: { recordId: RECORD, alt: "A page" } },
  "menu-anchor": { anchor: "visit" },
  "site-title": {},
  breadcrumbs: {},
  sitemap: { sections: [entry({ title: "Pages" })] },
  chart: { labels: "A, B", datasets: [entry({ label: "One", values: "1, 2" })] },
  "text-path": { text: "Round we go" },
  "back-to-top": {},
  "price-list": { items: [entry({ title: "Copy", price: "$5", description: "One\nTwo" })] },
};
const element = (w, settings, elements = []) => {
  const own = { ...base[w], ...settings };
  if (w === "container") return { id: "e1", elType: "container", settings: own, elements };
  if (w === "column") return { id: "e1", elType: "column", settings: own, elements };
  if (w === "section") return { id: "e1", elType: "section", settings: own, elements };
  if (w === "inner-section")
    return { id: "e1", elType: "section", isInner: true, settings: own, elements };
  return { id: "e1", elType: "widget", widgetType: w, settings: own };
};
/** The page an element of this kind may sit on. */
const page = (w, el) => {
  if (w === "section" || w === "container") return [el];
  if (w === "column") return [{ id: "p1", elType: "section", settings: {}, elements: [el] }];
  return [
    {
      id: "p1",
      elType: "section",
      settings: {},
      elements: [{ id: "p2", elType: "column", settings: {}, elements: [el] }],
    },
  ];
};

const cases = [];
const done = new Set();
for (const w of Object.keys(WIDGETS)) {
  cases.push({ w, settings: {} });
  const known = widgetSettings(w);
  for (const block of WIDGETS[w].sections) {
    if (done.has(block)) continue; // The same settings, already tried on another widget.
    done.add(block);
  }
  for (const s of known.list) {
    if (/^_(title|locked|draft|animation)/.test(s.name) || s.type === "structure") continue;
    // Blueprint reads it in its script; here it is a rule of the page's own (tested by itself).
    if (w === "back-to-top" && s.name === "show_after") continue;
    const mark = JSON.stringify([
      s,
      w === "section" || w === "container" || w === "column" ? w : "",
    ]);
    if (done.has(mark)) continue;
    done.add(mark);
    const needs = meets(known, s.condition);
    if (s.type === "repeater") {
      for (const f of s.fields) {
        // The same: a set's colour goes to Blueprint's script, and to a rule here.
        if (w === "chart" && f.name === "color") continue;
        const inner = { byName: new Map(s.fields.map((x) => [x.name, x])) };
        for (const v of samples(f))
          cases.push({
            w,
            settings: {
              [s.name]: [{ ...base[w][s.name][0], ...meets(inner, f.condition), [f.name]: v }],
            },
          });
      }
      continue;
    }
    if (s.name === "_column_size") {
      cases.push({ w, settings: { _column_size: 33.3333 } });
      continue;
    }
    for (const v of samples(s)) cases.push({ w, settings: { ...needs, [s.name]: v } });
    if (s.responsive)
      for (const d of ["tablet", "mobile"])
        cases.push({ w, settings: { ...needs, [deviceKey(s.name, d)]: samples(s).at(-1) } });
  }
}

/** Whole pages, for the order of the rules and what sits in what. */
const row = (...elements) => elements;
const pages = [
  [
    {
      id: "s1",
      elType: "section",
      settings: {
        gap: "wide",
        sticky: "top",
        sticky_offset: 4,
        shape_top: "waves-opacity",
        shape_bottom: "zigzag",
        shape_bottom_invert: "yes",
        overlay: { color: "#000" },
        reverse_mobile: "yes",
        padding: { top: 40, right: 0, bottom: 40, left: 0, unit: "px" },
        padding_mobile: { top: 10, right: 0, bottom: 10, left: 0, unit: "px" },
      },
      elements: row(
        {
          id: "c1",
          elType: "column",
          settings: {
            _column_size: 50,
            _inline_size: 62.5,
            _inline_size_tablet: 50,
            _inline_size_mobile: 100,
            overlay: { type: "gradient", grad_color: "#fff" },
          },
          elements: [
            {
              id: "h1",
              elType: "widget",
              widgetType: "heading",
              settings: {
                title: "Pilots & keepers",
                tag: "h3",
                align: "center",
                title_color: "globals/heading",
                title_typography: { size: size(40, "px"), size_mobile: size(28, "px") },
                gradient_text: { type: "gradient", grad_color: "#000", grad_color_b: "#fff" },
                _tr_rotate: size(4, "deg"),
                _badge: "New",
                _hide_mobile: "yes",
              },
            },
            {
              id: "n1",
              elType: "section",
              isInner: true,
              settings: {},
              elements: [
                {
                  id: "n2",
                  elType: "column",
                  settings: { _column_size: 50 },
                  elements: [{ id: "n3", elType: "container", settings: {}, elements: [] }],
                },
                {
                  id: "n4",
                  elType: "column",
                  settings: { _column_size: 50 },
                  elements: [
                    {
                      id: "n5",
                      elType: "widget",
                      widgetType: "divider",
                      settings: {
                        style: "wave",
                        element: "icon",
                        icon: "star",
                        icon_view: "framed",
                        element_position: "left",
                      },
                    },
                  ],
                },
              ],
            },
          ],
        },
        {
          id: "c2",
          elType: "column",
          settings: { _column_size: 50 },
          elements: [
            {
              id: "g1",
              elType: "widget",
              widgetType: "button-group",
              settings: {
                size: "lg",
                stack_mobile: "yes",
                equal: "yes",
                label: "Visit",
                btn_hover_animation: "grow",
                buttons: [
                  entry({
                    text: "Go",
                    icon: "arrow-right",
                    link: {
                      link: { type: "url", url: "https://example.org/?a=1&b=2" },
                      external: true,
                    },
                  }),
                  {
                    _id: "bb2",
                    text: "",
                    icon: "phone",
                    aria: "Call us",
                    variant: "outline",
                    link: { link: { type: "home" } },
                  },
                ],
              },
            },
            {
              id: "i1",
              elType: "widget",
              widgetType: "image",
              settings: {
                ...base.image,
                link_to: "custom",
                link: { link: { type: "home" } },
                caption_source: "custom",
                caption: "The pier, 1910",
                hover_animation: "float",
              },
            },
          ],
        },
      ),
    },
  ],
  [
    {
      id: "b1",
      elType: "container",
      settings: {
        content_width: "boxed",
        flex_direction: "row",
        gap: size(24, "px"),
        min_height: size(60, "vh"),
        shape_top: "tilt",
      },
      elements: [
        {
          id: "b2",
          elType: "container",
          settings: { link: { link: { type: "home" } }, overlay: { color: "globals/accent" } },
          elements: [
            {
              id: "x1",
              elType: "widget",
              widgetType: "spacer",
              settings: { space: size(30, "px"), space_mobile: size(10, "px") },
            },
          ],
        },
        {
          id: "b3",
          elType: "container",
          settings: { display: "grid", grid_columns: 4, grid_columns_mobile: 2 },
          elements: [
            {
              id: "l1",
              elType: "widget",
              widgetType: "icon-list",
              settings: {
                layout: "inline",
                divider: "yes",
                items: [
                  entry({ text: "One", icon: "check", link: { link: { type: "home" } } }),
                  { _id: "bb2", text: "Two", icon: "", icon_color: "#ff0000" },
                ],
              },
            },
            {
              id: "f1",
              elType: "widget",
              widgetType: "search-form",
              settings: {
                button: "icon_text",
                layout: "joined",
                show_label: "yes",
                label: "Search the archive",
              },
            },
          ],
        },
      ],
    },
  ],
];

/** What Blueprint is told besides, so it leaves out what Oculus has no setting for. */
const TOLD = {
  tabs: { accordion_on: "none" },
  chart: { height: { size: "", unit: "px" } },
  "business-hours": { highlight_today: "", show_status: "" },
  "data-table": { sortable: "" },
  "notification-bar": { dismissible: "", remember: "" },
  timeline: { scroll_buttons: "" },
  "image-carousel": { effect: "slide" },
  "testimonial-carousel": { effect: "slide" },
  slides: { effect: "slide", ken_burns_duration: "" },
};
const told = (value) =>
  Array.isArray(value.settings?.gallery) && value.settings.gallery[0]?.image !== undefined
    ? told({
        ...value,
        settings: { ...value.settings, gallery: value.settings.gallery.map((p) => p.image) },
      })
    : withTold(value);
const withTold = (value) =>
  value.widgetType in TOLD
    ? { ...value, settings: { ...value.settings, ...TOLD[value.widgetType] } }
    : value;

/** The same page as Blueprint keeps it: addresses for links and pictures, HTML for text. */
function forBlueprint(value) {
  if (Array.isArray(value)) {
    if (value[0]?.runs)
      return value.map((b) => `<p>${b.runs.map((r) => r.text).join("")}</p>`).join("");
    return value.map(forBlueprint);
  }
  if (typeof value !== "object" || value === null) return value;
  if (value.link?.type)
    return {
      url: value.link.type === "url" ? value.link.url : "https://site.test/",
      external: value.external === true,
      nofollow: false,
    };
  if (value.recordId) return { id: 0, url: "https://site.test/pier.jpg", alt: value.alt ?? "" };
  return Object.fromEntries(
    Object.entries(told(value)).map(([k, v]) => [k, k === "family" ? "Inter" : forBlueprint(v)]),
  );
}

const all = [...cases.map((c) => page(c.w, element(c.w, c.settings))), ...pages];
const drawn = JSON.parse(
  execFileSync("php", [join(here, "draw.php"), process.argv[2]], {
    input: JSON.stringify({ pages: forBlueprint(all) }),
    maxBuffer: 256 << 20,
  }).toString(),
);
const answers = all.map((elements, i) => ({
  elements,
  html: OWN_FORMS.includes(cases[i]?.w) ? "" : tidyHtml(drawn[i].html),
  css: cssRules(drawn[i].css),
}));
// Most cases change a rule or two of the widget's plain drawing: keep only the difference.
const plain = {};
const out = cases.map((c, i) => {
  const { html, css } = answers[i];
  if (!plain[c.w]) {
    plain[c.w] = { html, css };
    return undefined;
  }
  const p = plain[c.w];
  return {
    w: c.w,
    s: c.settings,
    ...(html === p.html ? {} : { html }),
    css: css.filter((r) => !p.css.includes(r)),
    gone: p.css.filter((r) => !css.includes(r)),
  };
});
const lines = (list) => `[\n${list.map((x) => JSON.stringify(x)).join(",\n")}\n]`;
writeFileSync(
  join(here, "../../packages/core/src/blueprint/golden.fixture.json"),
  `{"base":${JSON.stringify(base)},\n"plain":${JSON.stringify(plain)},\n"cases":${lines(out.filter(Boolean))},\n"pages":${lines(answers.slice(cases.length))}}\n`,
);
process.stdout.write(`${String(cases.length)} settings and ${String(pages.length)} pages drawn.\n`);
