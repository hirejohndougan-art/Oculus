// Data-only packs (T-123b, D-283, D-518): what the install check accepts
// and every refusal D-283 names: an HTML string, a style string, a URL in
// each field that can hold one, an ID, an unknown widget, an Advanced
// value, a preset that fails the accessibility check, a newer format, an
// unknown key, a file over the limit. Every name here is invented.
import { describe, expect, it } from "vitest";
import {
  MAX_PACK_FILE_LENGTH,
  MAX_PACK_PRESETS,
  PACK_FORMAT,
  parsePack,
  validatePack,
} from "./packs.js";

const heading = (id: string, text = "Visit the reading room") => ({
  id,
  kind: "widget",
  widget: "heading",
  settings: { level: 2, text },
});
const text = (id: string, paragraphs = ["Open Tuesday to Saturday."]) => ({
  id,
  kind: "widget",
  widget: "text",
  settings: { paragraphs },
});
const section = (id: string, children: unknown[], style?: unknown) => ({
  id,
  kind: "section",
  children: [{ id: `${id}col`, kind: "column", span: { desktop: 12 }, children }],
  ...(style === undefined ? {} : { style }),
});

function pack(presets: unknown[], extra: Record<string, unknown> = {}) {
  return {
    format: PACK_FORMAT,
    formatVersion: 1,
    key: "visitor-basics",
    name: "Visitor basics",
    version: "1.0.0",
    description: "Sections for a visit page.",
    license: "MIT",
    layoutFormat: 1,
    presets,
    ...extra,
  };
}
const sectionPreset = (node: unknown, key = "hours") => ({
  key,
  name: "Opening hours",
  kind: "section",
  node,
});
const widgetPreset = (node: unknown, key = "callout") => ({
  key,
  name: "A call to visit",
  kind: "widget",
  node,
});

const codes = (input: unknown): string[] => {
  const r = validatePack(input);
  return r.ok ? [] : r.issues.map((i) => i.code);
};

const good = pack([
  sectionPreset(
    section("hoursec", [heading("hourhead"), text("hourtext")], {
      desktop: { background: "surface", paddingTop: "5" },
    }),
  ),
  widgetPreset({
    id: "visitbtn",
    kind: "widget",
    widget: "button",
    settings: { label: "Plan your visit", link: { type: "home" } },
  }),
  widgetPreset(
    {
      id: "gallery1",
      kind: "widget",
      widget: "gallery",
      settings: {
        heading: "From the collection",
        items: [
          { recordId: "", description: "A picture you choose" },
          { mediaId: "", description: "Another picture you choose" },
        ],
      },
    },
    "gallery",
  ),
  widgetPreset(
    {
      id: "video01",
      kind: "widget",
      widget: "video",
      settings: { provider: "youtube", videoId: "", title: "A short film" },
    },
    "video",
  ),
]);

describe("a pack that passes", () => {
  it("is accepted whole, frozen, with its address slots still empty", () => {
    const r = validatePack(good);
    expect(r.ok ? [] : r.issues).toEqual([]);
    if (!r.ok) return;
    expect(r.value.pack.presets.map((p) => p.key)).toEqual([
      "hours",
      "callout",
      "gallery",
      "video",
    ]);
    expect(Object.isFrozen(r.value.pack)).toBe(true);
    expect(Object.isFrozen(r.value.pack.presets[0])).toBe(true);
    expect(JSON.stringify(r.value.pack)).not.toContain("00000000-0000");
    expect(r.value.pack).toEqual(good);
    // A copy, never the caller's object.
    expect(r.value.pack).not.toBe(good);
  });

  it("may hold a film strip and a map with several places to fill (S-1929)", () => {
    const empty = Array.from({ length: 3 }, () => ({ recordId: "" }));
    const widget = (id: string, name: string, settings: object) =>
      widgetPreset({ id, kind: "widget", widget: name, settings }, name);
    const several = pack([
      widget("strip1", "filmstrip", { frames: empty, heading: "Along the line" }),
      widget("map001", "map", { places: empty }),
    ]);
    const r = validatePack(several);
    expect(r.ok ? [] : r.issues).toEqual([]);
    expect(r.ok && r.value.pack).toEqual(several);
  });

  it("reads a file's text the same way", () => {
    expect(parsePack(JSON.stringify(good)).ok).toBe(true);
  });
});

describe("what a pack never holds (D-283)", () => {
  const inHeading = (t: string) => pack([sectionPreset(section("s00001", [heading("h00001", t)]))]);

  it("refuses an HTML string", () => {
    expect(codes(inHeading("Hours <script>alert(1)</script>"))).toEqual(["html_in_pack"]);
    expect(codes(inHeading("Hours &lt; today"))).toEqual(["html_in_pack"]);
    expect(codes(inHeading("<img src=x onerror=alert(1)>"))).toEqual(["html_in_pack"]);
  });

  it("refuses a style string", () => {
    expect(codes(inHeading("Hours color: red;"))).toEqual(["style_string_in_pack"]);
    expect(codes(inHeading("background url(evil)"))).toEqual(["style_string_in_pack"]);
  });

  it("refuses a URL in every field that can hold text or a link", () => {
    for (const t of [
      "See https://example.org/visit",
      "javascript:alert(1)",
      "//example.org/x",
      "www.example.org today",
      "/admin",
      "mailto:someone@example.org",
    ]) {
      expect([t, codes(inHeading(t))]).toEqual([t, ["url_in_pack"]]);
    }
    const button = (link: unknown) =>
      pack([
        widgetPreset({
          id: "btn001",
          kind: "widget",
          widget: "button",
          settings: { label: "Go", link },
        }),
      ]);
    expect(codes(button({ type: "url", url: "https://example.org" }))).toEqual(["link_in_pack"]);
    expect(codes(button({ type: "search", query: "maps" }))).toEqual(["link_in_pack"]);
    // A video's transcript link, and a rich-text run's link.
    expect(
      codes(
        pack([
          widgetPreset({
            id: "vid001",
            kind: "widget",
            widget: "video",
            settings: {
              provider: "vimeo",
              videoId: "",
              title: "A film",
              transcript: { type: "url", url: "https://example.org" },
            },
          }),
        ]),
      ),
    ).toEqual(["link_in_pack"]);
    expect(
      codes(
        pack([
          widgetPreset({
            id: "rich01",
            kind: "widget",
            widget: "richtext",
            settings: {
              content: [
                {
                  type: "paragraph",
                  runs: [{ text: "Visit", link: { type: "url", url: "https://example.org" } }],
                },
              ],
            },
          }),
        ]),
      ),
    ).toEqual(["link_in_pack"]);
    // An embed's address.
    expect(
      codes(
        pack([
          widgetPreset({
            id: "vid002",
            kind: "widget",
            widget: "video",
            settings: { provider: "youtube", videoId: "dQw4w9WgXcQ", title: "A film" },
          }),
        ]),
      ),
    ).toEqual(["address_in_pack"]);
  });

  it("refuses an ID: a record, a file, a page or a global block", () => {
    const record = "3f1c2b8e-8a4d-4c1e-9b2a-1d2e3f4a5b6c";
    const gallery = (item: unknown) =>
      pack([
        widgetPreset({
          id: "gal001",
          kind: "widget",
          widget: "gallery",
          settings: { items: [item] },
        }),
      ]);
    expect(codes(gallery({ recordId: record, description: "A lantern" }))).toEqual([
      "address_in_pack",
    ]);
    expect(codes(gallery({ mediaId: record, description: "A lantern" }))).toEqual([
      "address_in_pack",
    ]);
    expect(codes(inHeading(`Record ${record}`))).toEqual(["id_in_pack"]);
    expect(
      codes(
        pack([
          widgetPreset({
            id: "glob01",
            kind: "widget",
            widget: "global",
            settings: { globalId: record },
          }),
        ]),
      ),
    ).toContain("global_in_pack");
  });

  it("refuses markup, style and script keys by name", () => {
    const node = { ...heading("h00002"), settings: { level: 2, text: "Hours", onclick: "x" } };
    expect(codes(pack([widgetPreset(node)]))).toEqual(["markup_in_pack"]);
    const classed = { ...heading("h00003"), className: "big" };
    expect(codes(pack([widgetPreset(classed)]))).toEqual(["markup_in_pack"]);
  });

  it("refuses an unknown widget, an unknown node kind and a setting the widget doesn't have", () => {
    const odd = { id: "odd001", kind: "widget", widget: "carousel", settings: {} };
    expect(codes(pack([widgetPreset(odd)]))).not.toEqual([]);
    const extra = { ...heading("h00004"), settings: { level: 2, text: "Hours", colour: "red" } };
    expect(codes(pack([widgetPreset(extra)]))).not.toEqual([]);
    // A widget preset whose node is a section, and the other way round.
    expect(codes(pack([widgetPreset(section("s00002", [heading("h00005")]))]))).toEqual([
      "invalid_node",
    ]);
  });

  it("refuses an Advanced design value, even one with good contrast", () => {
    const advanced = pack([
      sectionPreset(section("s00003", [heading("h00006")], { desktop: { paddingTop: "24px" } })),
    ]);
    expect(codes(advanced)).toEqual(["advanced_value_in_pack"]);
    const r = validatePack(advanced);
    expect(r.ok ? [] : r.issues[0]?.path).toEqual([
      "presets",
      0,
      "node",
      "style",
      "desktop",
      "paddingTop",
    ]);
  });

  it("refuses a preset that fails the accessibility check, naming the preset and the element", () => {
    const failing = pack([
      sectionPreset(
        section("s00004", [heading("h00007")], { desktop: { background: "page", color: "page" } }),
      ),
    ]);
    const r = validatePack(failing);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.issues.map((i) => i.code)).toContain("builder_text_contrast");
    expect(r.issues[0]?.path.slice(0, 3)).toEqual(["presets", 0, "node"]);
    expect(r.issues[0]?.message).toContain('Preset "Opening hours"');
  });
});

describe("the file itself", () => {
  it("refuses another kind of file, or a newer format, with only that reason", () => {
    expect(codes({ ...good, format: "oculus-theme", key: "!!" })).toEqual(["not_a_pack"]);
    expect(codes({ ...good, formatVersion: 2, key: "!!" })).toEqual(["newer_format"]);
    expect(codes({ ...good, layoutFormat: 9, key: "!!" })).toEqual(["newer_format"]);
    expect(codes({ ...good, formatVersion: 0 })).toEqual(["invalid_format_version"]);
  });

  it("refuses an unknown key anywhere, never ignoring it", () => {
    expect(codes({ ...good, extra: 1 })).toEqual(["unknown_key"]);
    expect(
      codes(pack([{ ...sectionPreset(section("s00005", [heading("h00008")])), x: 1 }])),
    ).toEqual(["unknown_key"]);
  });

  it("refuses bad keys, names, versions, licences and preset lists", () => {
    expect(codes({ ...good, key: "Visitor Basics" })).toEqual(["invalid_key"]);
    expect(codes({ ...good, name: "<b>Basics</b>" })).toEqual(["invalid_text"]);
    expect(codes({ ...good, version: "1.0" })).toEqual(["invalid_version"]);
    expect(codes({ ...good, license: "GPL-3.0" })).toEqual(["invalid_license"]);
    expect(codes({ ...good, presets: [] })).toEqual(["invalid_presets"]);
    const many = Array.from({ length: MAX_PACK_PRESETS + 1 }, (_, i) =>
      sectionPreset(
        section(`sec${String(i).padStart(4, "0")}`, [heading(`hd${String(i).padStart(4, "0")}`)]),
        `p${String(i)}`,
      ),
    );
    expect(codes(pack(many))).toEqual(["invalid_presets"]);
    const twice = pack([
      sectionPreset(section("s00006", [heading("h00009")])),
      sectionPreset(section("s00007", [heading("h00010")])),
    ]);
    expect(codes(twice)).toEqual(["duplicate_key"]);
  });

  it("refuses a file over the limit, text that isn't JSON, and things that aren't data", () => {
    expect(parsePack("x".repeat(MAX_PACK_FILE_LENGTH + 1))).toMatchObject({
      ok: false,
      issues: [{ code: "too_large" }],
    });
    expect(parsePack("{")).toMatchObject({ ok: false, issues: [{ code: "not_json" }] });
    expect(parsePack(42)).toMatchObject({ ok: false, issues: [{ code: "not_text" }] });
    expect(validatePack([good])).toMatchObject({ ok: false });
    const hostile = {
      ...good,
      get key(): string {
        throw new Error("no");
      },
    };
    expect(validatePack(hostile).ok).toBe(false);
  });
});
