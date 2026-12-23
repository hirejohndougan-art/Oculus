// A pack's presets as the builder inserts them (S-520, D-731): every widget
// a pack may hold either comes in as something the editor can change, works
// as it is, or leaves its preset out; what comes in passes the page's own
// check at once, its empty pictures left to choose. Every word is invented.
import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { WIDGET_TYPES, type WidgetNode } from "../builder-layout.js";
import { PACK_FORMAT, parsePack, validatePack } from "../packs.js";
import { validateBlueprint } from "../site-pages.js";
import { presetElements } from "./presets.js";
import type { PageElement } from "./types.js";
import { pageElements as walk } from "./walk.js";

const HOME = { type: "home" };
const PICTURE = { recordId: "", description: "A placeholder" };
const PANELS = [
  { title: "Parking?", paragraphs: ["Behind the hall.", "It is free."] },
  { title: "Cameras?", paragraphs: ["Yes."] },
];

/** Settings for each widget a pack may hold. */
const SETTINGS: Readonly<Record<string, object>> = {
  heading: { level: 2, text: "Hours" },
  text: { paragraphs: ["Ten to four."] },
  image: PICTURE,
  media: { mediaId: "", description: "A placeholder", caption: "A caption" },
  links: { items: [{ label: "Visit", link: HOME }] },
  form: { kind: "contact" },
  search: {},
  facets: {},
  items: { recordId: "", count: 3 },
  tree: { recordId: "" },
  featured: { ...PICTURE, caption: "A caption" },
  recent: { count: 3 },
  decades: {},
  filmstrip: { frames: [{ recordId: "" }] },
  departures: { count: 3 },
  postcard: { ...PICTURE, message: "Wish you were here" },
  map: { places: [{ recordId: "" }] },
  recordmap: {},
  collections: {},
  random: { count: 3 },
  richtext: { content: [{ type: "paragraph", runs: [{ text: "Words", link: HOME }] }] },
  institution: { recordId: "" },
  recordfiles: { recordId: "", show: "play" },
  // T-201's block, a pack's too once both are merged.
  personnel: {},
  button: { label: "Go", link: HOME },
  spacer: { size: "4" },
  divider: {},
  gallery: { heading: "Pictures", items: [PICTURE, { mediaId: "", description: "Another" }] },
  video: { provider: "youtube", videoId: "", title: "A talk" },
  accordion: { items: PANELS },
  tabs: { items: PANELS },
  icons: { items: [{ icon: "photograph", text: "Photographs" }] },
  hero: {
    heading: "Welcome",
    text: "Come in.",
    picture: PICTURE,
    button: { label: "Visit", link: HOME },
  },
};
/** Never in a pack, or only in a header or footer. */
const NOT_HERE = new Set(["global", "logo", "menu", "sitesearch"]);
/** What the editor has no panel for: nothing since T-200d1 (Oculus's own widgets) and T-200e (video). */
const LEFT_OUT: readonly string[] = [];

const widget = (name: string, extra: object = {}): WidgetNode =>
  ({
    id: "own",
    kind: "widget",
    widget: name,
    settings: SETTINGS[name],
    ...extra,
  }) as unknown as WidgetNode;

const pageElements = (elements: readonly PageElement[]) => [...walk(elements)];
const kinds = (elements: readonly PageElement[]) =>
  pageElements(elements).flatMap((e) => (e.elType === "widget" ? [e.widgetType] : []));

function made(name: string, extra: object = {}) {
  const out = presetElements({ kind: "widget", node: widget(name, extra) });
  if (out === undefined) throw new Error(`${name} was left out`);
  const checked = validateBlueprint({ v: 1, elements: out.elements });
  if (!checked.ok) throw new Error(`${name}: ${JSON.stringify(checked.issues)}`);
  return out;
}

describe("a preset inserted", () => {
  it("covers every widget a pack may hold, and leaves out only what nobody could fill in", () => {
    const names = WIDGET_TYPES.filter((w) => !NOT_HERE.has(w));
    expect(names.filter((n) => SETTINGS[n] === undefined)).toEqual([]);
    const out = names.filter(
      (n) => presetElements({ kind: "widget", node: widget(n) }) === undefined,
    );
    expect(out.sort()).toEqual(LEFT_OUT);
    for (const name of names) if (!LEFT_OUT.includes(name)) made(name);
  });

  it("leaves no empty address behind, and counts what is left to choose", () => {
    const image = made("image");
    expect(image).toMatchObject({ pictures: 1, links: 0 });
    expect(JSON.stringify(image.elements)).not.toContain('""}');
    const [shown] = pageElements(image.elements).filter((e) => e.elType === "widget");
    expect(shown).toMatchObject({ widgetType: "image" });
    expect(shown?.settings).not.toHaveProperty("image");
    expect(made("button")).toMatchObject({ pictures: 0, links: 1 });
    expect(made("hero")).toMatchObject({ pictures: 1, links: 1 });
    expect(made("gallery")).toMatchObject({ pictures: 2, links: 0 });
    // A video starts with no address rather than a player's with no video in it.
    const film = made("video");
    expect(film).toMatchObject({ videos: 1, pictures: 0 });
    expect(JSON.stringify(film.elements)).not.toContain("youtube.com");
    expect(made("items")).toMatchObject({ records: 1, pictures: 0 });
    expect(made("map")).toMatchObject({ records: 1 });
  });

  it("keeps questions, tabs, galleries, icon lists and banners whole, every word kept (S-727)", () => {
    const questions = made("accordion");
    expect(kinds(questions.elements)).toEqual(["accordion"]);
    const words = JSON.stringify(questions.elements);
    for (const word of ["Parking?", "Behind the hall.", "It is free.", "Cameras?", "Yes."]) {
      expect(words).toContain(word);
    }
    expect(kinds(made("tabs").elements)).toEqual(["tabs"]);
    // A gallery's heading beside it, in a Box of their own; its pictures left to choose.
    const pictures = made("gallery");
    expect(kinds(pictures.elements)).toEqual(["heading", "gallery"]);
    expect(pageElements(pictures.elements).filter((e) => e.elType === "container")).toHaveLength(1);
    expect(JSON.stringify(pictures.elements)).toContain("Pictures");
    expect(kinds(made("gallery", { settings: { items: [PICTURE] } }).elements)).toEqual([
      "gallery",
    ]);
    // The nearest line icon, or a tick.
    const icons = made("icons", {
      settings: {
        items: [
          { icon: "photograph", text: "Photographs" },
          { icon: "quilt", text: "Quilts" },
        ],
      },
    });
    expect(kinds(icons.elements)).toEqual(["icon-list"]);
    const [list] = pageElements(icons.elements).filter((e) => e.elType === "widget");
    expect(list?.settings.items).toMatchObject([
      { text: "Photographs", icon: "camera" },
      { text: "Quilts", icon: "check" },
    ]);
    const banner = made("hero");
    expect(kinds(banner.elements)).toEqual(["call-to-action"]);
    expect(JSON.stringify(banner.elements)).toContain("Come in.");
    // A banner whose picture has a caption is taken apart, so the caption stays.
    const captioned = made("hero", {
      settings: { ...SETTINGS.hero, picture: { ...PICTURE, caption: "In 1910" } },
    });
    expect(kinds(captioned.elements)).toEqual(["image", "heading", "text-editor", "button-group"]);
    expect(JSON.stringify(captioned.elements)).toContain("In 1910");
  });

  it("keeps a section's columns, boxes and styles, and gives every node a new ID", () => {
    const node = {
      id: "mysection",
      kind: "section",
      style: { desktop: { background: "surface" } },
      children: [
        {
          id: "mycolumn",
          kind: "column",
          span: { desktop: 6 },
          children: [
            {
              id: "mybox",
              kind: "box",
              flow: { desktop: "row" },
              children: [widget("heading"), widget("accordion", { id: "faq" })],
            },
          ],
        },
        { id: "other", kind: "column", span: { desktop: 6 }, children: [widget("image")] },
      ],
    };
    const out = presetElements({ kind: "section", node: node as never });
    if (out === undefined) throw new Error("left out");
    expect(validateBlueprint({ v: 1, elements: out.elements }).ok).toBe(true);
    const all = pageElements(out.elements);
    const ids = all.map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const old of ["mysection", "mycolumn", "mybox", "own", "faq", "other"]) {
      expect(ids).not.toContain(old);
    }
    // The row still holds two things: the heading, and the questions whole (S-727).
    const row = all.find((e) => e.elType === "container");
    expect(row?.elType === "container" ? row.elements.map((e) => e.elType) : []).toEqual([
      "widget",
      "widget",
    ]);
  });

  it("takes in every preset of the repository's own packs", () => {
    const folder = new URL("../../../../directory/packs/", import.meta.url);
    for (const file of readdirSync(folder)) {
      const pack = parsePack(readFileSync(new URL(file, folder), "utf8"));
      if (!pack.ok) throw new Error(file);
      for (const preset of pack.value.pack.presets) {
        const out = presetElements(preset);
        expect([file, preset.key, out === undefined]).toEqual([file, preset.key, false]);
        expect(validateBlueprint({ v: 1, elements: out?.elements }).ok).toBe(true);
      }
    }
  });

  it("starts from what a checked pack holds", () => {
    // Every widget here is one the pack check itself accepts, so the list above is a pack's.
    const pack = validatePack({
      format: PACK_FORMAT,
      formatVersion: 1,
      key: "all-of-them",
      name: "All of them",
      version: "1.0.0",
      license: "MIT",
      layoutFormat: 1,
      presets: WIDGET_TYPES.filter((w) => !NOT_HERE.has(w)).map((w, i) => ({
        key: `p-${String(i)}`,
        name: w,
        kind: "widget",
        node: { id: "ownwidget", kind: "widget", widget: w, settings: SETTINGS[w] },
      })),
    });
    if (!pack.ok) throw new Error(JSON.stringify(pack.issues));
    expect(pack.value.pack.presets).toHaveLength(WIDGET_TYPES.length - NOT_HERE.size);
  });
});
