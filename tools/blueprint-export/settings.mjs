/**
 * Writes packages/core/src/blueprint/data.ts and art.ts: Blueprint's widgets
 * and their settings, cut down to what Oculus's page builder offers (D-634),
 * with its icons, shape dividers and masks. Run it again only to take in a
 * newer Blueprint; the two files are never edited by hand.
 *
 *   node tools/blueprint-export/settings.mjs ../blueprint
 */
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { stillSelector } from "../../packages/core/src/blueprint/golden.fixtures.ts";

const here = dirname(fileURLToPath(import.meta.url));
const blueprint = process.argv[2];
if (!blueprint) throw new Error("Give Blueprint's folder.");
const php = (file) =>
  JSON.parse(
    execFileSync("php", [join(here, file), blueprint], { maxBuffer: 64 << 20 }).toString(),
  );

/** Whole groups left out: scripts, free HTML or CSS, or WordPress. */
const DROP_SECTIONS = new Set([
  "_section_interactions",
  "_section_attributes",
  "_section_conditions",
  "_section_custom_css",
  "_section_slot",
  "section_live",
  "section_style_live",
  "section_style_overlay",
  "section_style_share",
]);
/** Single settings left out: moving pictures, motion that isn't a fade, and WordPress's own. */
const DROP = [
  /^background_video/,
  /^bg_(slideshow|lazy)/,
  /^_(animation_(tablet|mobile|ms|delay|easing|repeat)|loop|scroll|sfx|mouse|mfx|motion|sticky)/,
  /^sticky_(bg|shadow|hide)$/,
  /^_(css_classes|element_id|item|preset|mask_image)$/,
  /^(toggle_icon|post_type|image_size|bg_image_size|graphic_image_size)$/,
  /^_?tr_note$/,
];
const DROP_FROM = {
  image: new Set(["size"]),
  "image-box": new Set(["size"]),
  "image-swap": new Set(["size"]),
  // Closing, counting up and filling as it scrolls into view take a script; so do layouts in items.
  accordion: new Set(["content_type", "layout_note", "duration", "faq_schema"]),
  toggle: new Set(["content_type", "layout_note", "duration", "faq_schema"]),
  alert: new Set(["dismiss", "dismiss_label", "remember"]),
  "progress-bar": new Set(["animate", "fill_duration", "stripes_animated"]),
  // A gradient's colours are inline styles in its drawing.
  "progress-ring": new Set(["animate", "duration", "gradient"]),
  counter: new Set(["start", "duration"]),
  "stats-grid": new Set(["animate", "duration", "stagger"]),
  tabs: new Set(["content_type", "layout_note", "accordion_on", "title_tag"]),
  "notification-bar": new Set(["position", "push", "remember", "schedule", "start", "end"]),
  // Facts for search engines go in a script.
  "review-box": new Set(["schema", "author", "item_type"]),
  "how-to": new Set(["schema"]),
  "search-form": new Set(["skin"]),
  // Drawing the highlight as it scrolls into view takes a script.
  "dual-heading": new Set(["animate", "hl_duration"]),
  // A link that sends the quote to X.
  blockquote: new Set(["share", "share_label", "share_via", "share_url"]),
};
/** The same, by how their names begin. */
const DROP_STARTS = {
  // It opens when pressed and closes with Escape, where the browser finds room.
  tooltip: /^(link|flip|event|delay_|editor_show|arrow|tip_z|tip_duration|trig_bg_hover)/,
  // Which day it is: a page kept by a browser or a proxy would be wrong about it.
  "business-hours": /^(highlight_|show_status|open_|closed_label|status_|shut_|badge_|today_)/,
  // Searching, sorting and turning pages take a script; so does a card for each row.
  "data-table":
    /^(csv_file|csv_url|cache_hours|search|sort|pagination|per_page|pages_|info_|export|responsive|stack_on|card_|head_(bg_hover|color_active))/,
  "progress-tracker": /^(relative|selector|show_percent|percent_|label|hide_top|z_index)/,
  "notification-bar": /^(dismissible|close_|z_index)/,
  // Typed events only, all of them shown; the story layout is a slide show.
  timeline:
    /^(source|q_|ev_|date_(from|f)|(title|text|image|link)_(from|field)|text_words|link_(to|new_tab)|feed_|nothing_|scroll_buttons|reveal|story|tls|eras|group|undated_label|filter|nav_)/,
  "content-toggle": /^group$/,
  "content-reveal": /^(scroll_back|editor_open)/,
  // Its pictures open when pressed, by touch and keyboard as well.
  "image-accordion": /^(trigger|image_size)/,
  "before-after": /^hover$/,
  hotspot: /^trigger$/,
  // A picture's link and caption are beside it in its list; opening it larger takes a script.
  gallery:
    /^(gallery_type|galleries|filter|order|lazy|link_to|custom_link|lightbox|overlay_(title|desc|anim|bg_anim|always)|info_)/,
  // Moving by itself, going round and fading take a script. Visitors scroll or press instead.
  "image-carousel":
    /^(effect|loop|speed|autoplay|pause_|arrow_icon|carousel_direction|slides_to_scroll|link_to|custom_links|links_new_tab|lightbox)/,
  "testimonial-carousel":
    /^(effect|loop|speed|autoplay|pause_|arrow_icon|carousel_direction|slides_to_scroll)/,
  "logo-carousel":
    /^(effect|loop|speed|autoplay|pause_|arrow_icon|carousel_direction|slides_to_scroll|source|gallery|links_new_tab|marquee)/,
  slides:
    /^(effect|loop|speed|autoplay|pause_|arrow_icon|carousel_direction|slides_to_scroll|content_animation|ken_burns)/,
  // The page itself is what is shared; its address and a copied link's note take a script.
  "share-buttons": /^(url_source|custom_url|share_text|native|copied_label|tip_)/,
  // A film has a widget of its own.
  "device-mockup": /^(media_type|video|poster|autoplay)/,
  "scrolling-image": /^speed$/,
  // A site has a name and no tagline.
  "site-title": /^(show_tagline|tagline|layout)/,
  // Pages only, placed by their addresses; facts for search engines go in a script.
  breadcrumbs: /^(source|show_(blog|archive|terms)|schema|label_)/,
  sitemap: /^(nofollow|count_color)/,
  // Drawn by the server in two set shapes; a mark says its figure when pointed at.
  chart:
    /^(csv_url|tooltip|tension|points|line_width|bar_radius|cutout|animation|height|font_size|palette_note)/,
  // A path of one's own is markup.
  "text-path": /^custom_/,
  "back-to-top": /^(focus_target|editor_note|z_index|transition)/,
  "table-of-contents":
    /^(include_h1|container|exclude|collapse|scroll_offset|min_|sticky|active_|link_(color|bg)_active)/,
};
/** Parts of a list's entries left out, and of its samples. */
const DROP_FIELDS = {
  "business-hours": ["weekday", "open", "close"],
  slides: ["ken_burns"],
  chart: ["colors", "fill"],
  sitemap: [
    ...["kind", "post_type", "taxonomy", "order"],
    ...["hide_empty", "show_count", "exclude"],
  ],
  timeline: [
    ...["end_date", "video", "caption", "credit", "group"],
    ...["bg_image", "now_image", "now_label"],
  ],
};
const less = (o, ...keys) =>
  Object.fromEntries(Object.entries(o).filter(([k]) => !keys.includes(k)));
const pick = (options, keys) => Object.fromEntries(keys.map((k) => [k, options[k]]));
const without = (options, keys) =>
  Object.fromEntries(Object.entries(options).filter(([k]) => !keys.includes(k)));

/** Figures people type to be read, not sizes: a budget or a count of records passes 10,000. */
const FIGURES = ["counter.end", "progress-ring.value", "progress-ring.max", "stats-grid.number"];
const LARGEST = 1e12;
/** Ways to share that take a script. */
const SCRIPTED = ["print", "copy"];

/** Blueprint keeps a gallery's pictures alone; here each has its caption and link beside it. */
const PICTURES = {
  type: "repeater",
  title_field: "caption",
  default: [],
  fields: [
    { name: "image", type: "media", label: "Picture" },
    { name: "caption", type: "text", label: "Caption" },
    { name: "link", type: "url", label: "Link" },
  ],
};

function change(widget, c) {
  if (FIGURES.includes(`${widget}.${c.name}`)) return { min: -LARGEST, max: LARGEST, ...c };
  if (c.type === "gallery") return { ...c, ...PICTURES };
  if (widget === "share-buttons" && c.name === "network")
    return { ...c, options: without(c.options, SCRIPTED) };
  if (widget === "share-buttons" && c.name === "networks")
    return { ...c, default: c.default.filter((n) => !SCRIPTED.includes(n.network)) };
  if (widget === "breadcrumbs" && c.condition?.source !== undefined)
    return { ...c, condition: less(c.condition, "source") };
  if (widget === "site-title" && c.name === "tag")
    return { ...less(c, "description"), options: pick(c.options, ["div", "span", "p"]) };
  if (widget === "sitemap" && c.name === "sections")
    return {
      ...c,
      default: c.default.slice(0, 1),
      fields: {
        ...c.fields,
        under: {
          name: "under",
          type: "url",
          label: "Only the pages under",
          description:
            "Type a page's name to list only the pages whose address starts with its own. Leave empty for every page.",
        },
      },
    };
  if (widget === "sitemap" && c.name === "orderby")
    return { ...c, options: pick(c.options, ["title", "menu_order"]) };
  if (widget === "chart" && c.name === "type")
    return { ...c, options: without(c.options, ["radar", "polarArea"]) };
  // Which colour is which set is never left out.
  if (widget === "chart" && c.name === "legend")
    return { ...c, options: pick(c.options, ["top", "bottom"]) };
  if (widget === "chart" && c.name === "stacked")
    return { ...c, condition: { type: ["bar", "horizontalBar"] } };
  if (widget === "chart" && c.name === "begin_zero")
    return { ...c, condition: { type: ["line", "area"] } };
  if (widget === "chart" && c.name === "color")
    return { ...c, selectors: { "{{WRAPPER}} {{CURRENT_ITEM}}": "--bpb-chart-c: {{VALUE}};" } };
  if (widget === "chart" && c.name === "show_table")
    return {
      ...c,
      label: "Show the table of figures",
      description: "Off, visitors open it with a button below the chart.",
    };
  if (widget === "text-path" && c.name === "path")
    return { ...c, options: without(c.options, ["custom"]) };
  // It always shows a picture here.
  if (widget === "device-mockup" && c.condition?.media_type === "image")
    return { ...c, condition: less(c.condition, "media_type") };
  if (widget === "menu-anchor" && c.name === "anchor")
    return {
      ...c,
      description:
        "Letters, numbers and dashes. To link here, type # and this name as a link on the same page, such as #contact.",
    };
  if (widget === "logo-carousel" && c.name === "logos") return less(c, "condition");
  if (c.options && c.name === "caption" && ["gallery", "image-carousel"].includes(widget))
    return { ...c, default: "caption", options: pick(c.options, ["", "caption"]) };
  switch (c.name) {
    case "_animation":
      return { ...c, options: pick(c.options, ["", "fadeIn"]) };
    case "_animation_duration":
      return { ...c, options: without(c.options, ["custom"]) };
    case "hover_animation":
    case "btn_hover_animation":
      return { ...c, options: pick(c.options, ["", "grow", "shrink", "float", "sink"]) };
    case "_position":
    case "position":
      return { ...c, options: without(c.options, ["fixed"]) };
    case "html_tag":
      return { ...c, options: pick(c.options, ["section", "div", "article", "aside"]) };
    case "layout":
      if (widget === "timeline") return { ...c, options: without(c.options, ["story"]) };
      if (widget === "logo-carousel") return { ...c, options: without(c.options, ["marquee"]) };
      return c;
    case "title_tag":
    case "name_tag":
    case "label_tag":
    case "tag": // The page's title is its h1.
      return c.options ? { ...c, options: without(c.options, ["h1"]) } : c;
    case "icon_source":
      return { ...c, options: without(c.options, ["svg"]) };
    case "link_to":
      return { ...c, options: without(c.options, ["file"]) };
    case "caption_source":
      return { ...c, options: without(c.options, ["attachment"]) };
    case "_mask_shape": {
      const options = without(c.options, ["custom"]);
      const image = (k) => `url("{{ASSETS}}mask-${k}.svg")`;
      return {
        ...c,
        options,
        selectors_dictionary: Object.fromEntries(
          Object.keys(options).map((k) => [
            k,
            `-webkit-mask-image: ${image(k)}; mask-image: ${image(k)};`,
          ]),
        ),
      };
    }
    default:
      return c;
  }
}

/** Blueprint's sample text, paragraphs of HTML, as Oculus keeps formatted text. */
function paragraph(html) {
  if (!/^(<p>[^<]+<\/p>)+$/.test(html)) throw new Error(`Sample text that isn't plain: ${html}`);
  return [...html.matchAll(/<p>([^<]+)<\/p>/g)].map(([, words]) => ({
    type: "paragraph",
    runs: [{ text: words }],
  }));
}

const KEEP = [
  "name",
  "type",
  "label",
  "tab",
  "section",
  "description",
  "placeholder",
  "default",
  "options",
  "selectors",
  "selectors_dictionary",
  "selector",
  "condition",
  "ui_condition",
  "responsive",
  "units",
  "range",
  "min",
  "max",
  "step",
  "steps",
  "rows",
  "allow_negative",
  "title_field",
  "state",
];

function tidy(widget, c, names) {
  const out = {};
  const changed = change(widget, c);
  // Any step at all is what a number box here takes unless told otherwise.
  for (const key of KEEP)
    if (changed[key] !== undefined && changed[key] !== "any") out[key] = changed[key];
  if (out.selectors_dictionary && out.options) {
    out.selectors_dictionary = Object.fromEntries(
      Object.entries(out.selectors_dictionary).filter(([k]) => k in out.options),
    );
  }
  for (const key of ["options", "selectors", "condition", "selectors_dictionary"]) {
    if (Array.isArray(out[key]) && out[key].length === 0) delete out[key];
  }
  if (widget === "copyright" && c.name === "text")
    out.description =
      "{copy} is the © sign, {year} this year and {site} the site's name. The rest is shown as typed.";
  if (["tooltip", "content-toggle", "content-reveal"].includes(widget) && c.type === "wysiwyg")
    out.default = paragraph(c.default);
  // Links and pictures are Oculus's own (a page's or record's ID), so Blueprint's empty ones go.
  if (["url", "media"].includes(c.type)) delete out.default;
  if (Array.isArray(out.default) && out.type === "repeater") {
    const all = Object.values(changed.fields);
    const named = (...types) => all.filter((f) => types.includes(f.type)).map((f) => f.name);
    const rich = named("wysiwyg");
    out.default = out.default.map((item) =>
      Object.fromEntries(
        Object.entries(less(item, ...named("url", "media"), ...(DROP_FIELDS[widget] ?? []))).map(
          ([k, v]) => [k, rich.includes(k) ? paragraph(v) : v],
        ),
      ),
    );
  }
  for (const key of ["condition", "ui_condition"]) {
    if (!out[key]) continue;
    for (const [on, wants] of Object.entries(out[key])) {
      const name = on.replace(/!$/, "");
      if (names.has(name) || names.has(name.replace(/_(tablet|mobile)$/, ""))) continue;
      const met = Array.isArray(wants) ? wants.includes("") : wants === "";
      if (on.endsWith("!") ? met : !met) return undefined; // It only ever showed with a setting we left out.
      delete out[key][on];
    }
    if (Object.keys(out[key]).length === 0) delete out[key];
  }
  if (changed.fields) {
    const list = Object.values(changed.fields);
    const own = new Set(list.map((f) => f.name));
    out.fields = list
      .filter((f) => !["svg", "anchor", ...(DROP_FIELDS[widget] ?? [])].includes(f.name))
      .map((f) => tidy(widget, f, own))
      .filter(Boolean);
  }
  return out;
}

/**
 * Slides that turn by themselves, with a Pause button, and each slide's own
 * color for its words to stand on in a header (S-2510).
 */
function turningSlides(c) {
  if (c.name === "slides") {
    const color = (f) => ({
      ...f,
      selectors: {
        ...f.selectors,
        "{{WRAPPER}} {{CURRENT_ITEM}}.bpb-slides__slide": "--bpb-slide-ground: {{VALUE}};",
      },
    });
    return [{ ...c, fields: c.fields.map((f) => (f.name === "bg_color" ? color(f) : f)) }];
  }
  if (c.name !== "carousel_label") return [c];
  const { tab, section } = c;
  return [
    {
      ...{ tab, section, name: "turn", type: "switch", label: "Turn the slides by themselves" },
      description:
        "With a Pause button. They wait while someone points at them or uses the keyboard in them, and stay still for visitors who asked their device for less motion.",
    },
    {
      ...{ tab, section, name: "turn_every", type: "slider", label: "Seconds each slide stays" },
      default: { size: 7, unit: "s" },
      condition: { turn: "yes" },
      units: ["s"],
      range: { s: { min: 4, max: 30 } },
    },
    c,
  ];
}

/**
 * What Oculus adds to a widget's own settings (S-2220): a table of contents
 * lists lines a person writes, not only the page's headings, and can leave
 * a heading out.
 */
function withOurs(widget, controls) {
  if (widget === "slides") return controls.flatMap(turningSlides);
  if (widget !== "table-of-contents") return controls;
  const headings = { condition: { source: "headings" } };
  const ours = (list) => list.map((c) => ({ tab: "content", section: "section_toc", ...c }));
  const last = controls.findLastIndex((c) => c.name.startsWith("include_h"));
  return controls.flatMap((c, i) => [
    ...(c.name === "headings_heading"
      ? ours([
          {
            name: "source",
            type: "select",
            label: "What it lists",
            default: "headings",
            options: { headings: "This page's headings, then your lines", own: "Only your lines" },
          },
          {
            name: "entries",
            type: "repeater",
            label: "Your lines",
            description:
              "Add a line for anything: another page, a record, a website, or a place on this page. Drag the lines to put them in order.",
            title_field: "text",
            fields: [
              { name: "text", type: "text", label: "Words", default: "New line" },
              { name: "link", type: "url", label: "Link" },
              { name: "under", type: "switch", label: "Under the line above" },
            ],
          },
        ])
      : []),
    c.name === "headings_heading" || c.name.startsWith("include_h") ? { ...c, ...headings } : c,
    ...(i === last
      ? ours([
          {
            name: "leave_out",
            type: "textarea",
            label: "Headings to leave out",
            description: "One to a line, as they are written on the page.",
            condition: { source: "headings" },
          },
        ])
      : []),
  ]);
}

const all = php("widgets.php");
const art = php("art.php");
const blocks = {};
const known = new Map();
const widgets = {};
for (const [name, w] of Object.entries(all)) {
  if (name === "page-settings") continue;
  const kept = w.controls.filter(
    (c) =>
      !DROP_SECTIONS.has(c.section) &&
      !DROP.some((d) => d.test(c.name)) &&
      !DROP_FROM[name]?.has(c.name) &&
      !DROP_STARTS[name]?.test(c.name),
  );
  const names = new Set(withOurs(name, kept).map((c) => c.name));
  const groups = [];
  for (const c of withOurs(name, kept)) {
    const t = tidy(name, c, names);
    if (!t) continue;
    const last = groups.at(-1);
    if (last && last.tab === t.tab && last.id === t.section) last.controls.push(t);
    else {
      const s = w.sections.find((x) => x.id === t.section);
      const condition = s?.condition && !Array.isArray(s.condition) ? s.condition : undefined;
      groups.push({
        id: t.section,
        tab: t.tab,
        label: s?.label ?? "",
        ...(condition ? { condition } : {}),
        controls: [t],
      });
    }
  }
  widgets[name] = {
    title: w.title,
    icon: w.icon,
    type: w.type,
    categories: w.categories,
    keywords: w.keywords,
    show: w.show,
    sections: groups.map((g) => {
      const { controls, ...rest } = g;
      const block = {
        ...rest,
        controls: controls.map((c) => less(c, "tab", "section")),
      };
      // What is chosen or open says so itself: no script marks it.
      const text = stillSelector(JSON.stringify(block));
      let key = known.get(text);
      if (!key) {
        const plain = g.id.replace(/^_?section_?/, "") || "hidden";
        key = plain;
        for (let n = 2; key in blocks; n += 1) key = `${plain}_${n}`;
        known.set(text, key);
        blocks[key] = JSON.parse(text);
      }
      return key;
    }),
  };
}

const head = (what) => `/**
 * ${what} (T-199e, D-634). Written by
 * tools/blueprint-export/settings.mjs from Blueprint (MIT, Copyright (c) 2026
 * John Dougan): change the tool, never this file.
 */
`;
const target = join(here, "../../packages/core/src/blueprint");
const lines = (o) =>
  Object.entries(o)
    .map(([k, v]) => {
      if (!v.controls) return `  ${JSON.stringify(k)}: ${JSON.stringify(v)},`;
      const { controls, ...rest } = v;
      return `  ${JSON.stringify(k)}: ${JSON.stringify(rest).slice(0, -1)},"controls":[\n${controls.map((c) => `    ${JSON.stringify(c)},`).join("\n")}\n  ]},`;
    })
    .join("\n");
writeFileSync(
  join(target, "data.ts"),
  `${head("Blueprint's widgets and their settings, as far as Oculus offers them")}import type { SettingBlock, WidgetInfo } from "./types.js";

export const SETTING_BLOCKS: Readonly<Record<string, SettingBlock>> = {
${lines(blocks)}
};

export const WIDGETS: Readonly<Record<string, WidgetInfo>> = {
${lines(widgets)}
};

/** The icons there are (art.ts draws them): what a checked page may name. */
export const ICON_NAMES: readonly string[] = ${JSON.stringify(Object.keys(art.icons))};
`,
);
writeFileSync(
  join(target, "art.ts"),
  `${head("Blueprint's icons, shape dividers and masks")}
/** Icon name to the drawing inside its 24 by 24 frame. */
export const ICONS: Readonly<Record<string, string>> = {
${lines(art.icons)}
};

/** Shape divider name to its layers: how solid each is, and its outline in a 1000 by 100 frame. */
export const SHAPES: Readonly<Record<string, readonly (readonly [number, string])[]>> = {
${lines(art.shapes)}
};

/** Mask name to its picture (an SVG file the public site serves). */
export const MASKS: Readonly<Record<string, string>> = {
${lines(art.masks)}
};
`,
);
