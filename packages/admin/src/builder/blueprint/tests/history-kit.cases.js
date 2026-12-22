/**
 * Undo history with Page Settings and Site Settings, the Site Settings
 * checkpoint, and the live Site Settings CSS.
 */
import assert from "node:assert/strict";
import { record, jumpTo, kitCheckpoint, rebaseKit, HISTORY_LIMIT } from "../history";
import { kitCss, darkCss, colorCss, breakpointsChanged } from "../kit-css";

export const tests = [];
const test = (name, fn) => tests.push([name, fn]);

const w = (id, type = "heading", settings = {}) => ({
  id,
  elType: "widget",
  widgetType: type,
  settings,
  elements: [],
});

/* ---------------- history ---------------- */

const base = (extra = {}) => {
  const kit = { colors: [{ _id: "primary", title: "Primary", color: "#111111" }] };
  return {
    elements: [w("a")],
    pageSettings: {},
    kit,
    kitSaved: kit,
    kitDirty: false,
    kitCheckpoint: null,
    past: [],
    future: [],
    lastKey: null,
    lastTime: 0,
    dirty: false,
    multi: [],
    selectedId: null,
    ...extra,
  };
};

test("page settings changes are undo steps and mark the page changed", () => {
  let s = base();
  s = record(
    s,
    { pageSettings: { hide_title: "yes" } },
    "page:hide_title",
    "Changed page settings",
    1000,
  );
  assert.equal(s.past.length, 1);
  assert.equal(s.dirty, true);
  assert.equal(s.past[0].label, "Changed page settings");
  s = jumpTo(s, 0);
  assert.deepEqual(s.pageSettings, {});
  assert.equal(s.future.length, 1);
  s = jumpTo(s, 1);
  assert.deepEqual(s.pageSettings, { hide_title: "yes" });
});

test("site settings changes are undo steps that do not mark the page changed", () => {
  let s = base();
  const kit2 = { ...s.kit, colors: [{ _id: "primary", title: "Primary", color: "#ff0000" }] };
  s = record(s, { kit: kit2 }, "kit:colors:0", "Changed global color Primary", 1000);
  assert.equal(s.dirty, false, "the page itself did not change");
  assert.equal(s.kitDirty, true);
  s = jumpTo(s, 0);
  assert.equal(s.kit.colors[0].color, "#111111");
  assert.equal(s.kitDirty, false, "back to what is saved");
});

test("quick changes to the same thing join one step; others do not", () => {
  let s = base();
  s = record(s, { pageSettings: { a: 1 } }, "page:a", "x", 1000);
  s = record(s, { pageSettings: { a: 2 } }, "page:a", "x", 1500);
  assert.equal(s.past.length, 1);
  s = record(s, { pageSettings: { a: 3 } }, "page:a", "x", 3000);
  assert.equal(s.past.length, 2, "after a pause it is a new step");
  s = record(s, { elements: [] }, null, "Deleted", 3100);
  assert.equal(s.past.length, 3);
  assert.equal(record(s, { elements: s.elements }, null, "same"), s, "no change, no step");
});

test("history keeps at most the limit of steps", () => {
  let s = base();
  for (let i = 0; i < HISTORY_LIMIT + 20; i++) {
    s = record(s, { pageSettings: { n: i } }, null, "step " + i, i * 1000);
  }
  assert.equal(s.past.length, HISTORY_LIMIT);
});

test("a site settings save is a checkpoint: kit-only steps go, page steps stay", () => {
  let s = base();
  const k1 = { colors: [{ _id: "primary", color: "#222222" }] };
  const k2 = { colors: [{ _id: "primary", color: "#333333" }] };
  s = record(s, { elements: [w("a"), w("b")] }, null, "Added b", 1000);
  s = record(s, { kit: k1 }, null, "Color 1", 2000);
  s = record(s, { pageSettings: { x: 1 } }, null, "Page x", 3000);
  s = record(s, { kit: k2 }, null, "Color 2", 4000);
  assert.equal(s.past.length, 4);
  const saved = { colors: [{ _id: "primary", color: "#333333" }] };
  s = kitCheckpoint(s, saved, 5000);
  assert.equal(s.kit, saved);
  assert.equal(s.kitSaved, saved);
  assert.equal(s.kitDirty, false);
  assert.deepEqual(
    s.past.map((e) => e.label),
    ["Added b", "Page x"],
  );
  assert.ok(
    s.past.every((e) => e.kit === saved),
    "every step has the saved kit",
  );
  assert.deepEqual(s.kitCheckpoint, { at: 2, time: 5000 });
  // Undo now moves only the page.
  s = jumpTo(s, 1);
  assert.equal(s.kit, saved);
  assert.deepEqual(s.pageSettings, {});
  assert.equal(s.elements.length, 2);
  s = jumpTo(s, 0);
  assert.equal(s.elements.length, 1);
  assert.equal(s.kitDirty, false);
});

test("checkpoint while undone: redo steps keep the right labels", () => {
  let s = base();
  const k1 = { colors: [{ _id: "primary", color: "#222222" }] };
  s = record(s, { kit: k1 }, null, "Color 1", 1000);
  s = record(s, { elements: [] }, null, "Deleted a", 2000);
  s = jumpTo(s, 0); // before both
  assert.equal(s.future.length, 2);
  s = kitCheckpoint(s, s.kit, 3000); // save the original kit
  assert.equal(s.past.length, 0);
  assert.deepEqual(
    s.future.map((e) => e.label),
    ["Deleted a"],
    "the kit-only redo step is gone",
  );
  s = jumpTo(s, 1);
  assert.deepEqual(s.elements, []);
  assert.equal(s.kit, s.kitSaved);
});

test("rebaseKit keeps page steps when there are no kit changes", () => {
  let s = base();
  s = record(s, { elements: [] }, null, "A", 1);
  s = record(s, { pageSettings: { y: 1 } }, null, "B", 2);
  const kit = { colors: [] };
  const r = rebaseKit(s, kit);
  assert.deepEqual(
    r.past.map((e) => e.label),
    ["A", "B"],
  );
  assert.equal(r.kit, kit);
});

test("a new edit after undoing past the checkpoint forgets it", () => {
  let s = base();
  s = record(s, { elements: [] }, null, "A", 1);
  s = kitCheckpoint(s, s.kit, 2);
  assert.equal(s.kitCheckpoint.at, 1);
  s = jumpTo(s, 0);
  s = record(s, { pageSettings: { z: 1 } }, null, "B", 5000);
  assert.equal(s.kitCheckpoint, null);
});

/* ---------------- live site settings CSS ---------------- */

test("kitCss builds the variables, theme style and fonts like the PHP side", () => {
  const kit = {
    colors: [
      { _id: "primary", color: "#1f4d3f" },
      { _id: "bad;", color: "red" },
    ],
    custom_colors: [{ _id: "c1", color: "globals/primary" }],
    fonts: [
      { _id: "primary", family: "Inter", weight: "600" },
      { _id: "text", family: "", weight: "" },
    ],
    content_width: "1200",
    widgets_space: 16,
    variables: [{ _id: "gap", value: "24px", value_mobile: "12px" }],
    body_color: "globals/primary",
    heading_font: "primary",
    link_color: "#00f",
    button_bg: "#123456",
  };
  const out = kitCss(kit, {
    devices: ["desktop", "tablet", "mobile"],
    breakpoints: { tablet: 1024, mobile: 767 },
    stacks: { Inter: "'Inter', sans-serif" },
    google: ["Inter"],
  });
  assert.match(
    out.css,
    /^:root\{--bpb-c-primary:#1f4d3f;--bpb-c-bad:red;--bpb-c-c1:var\(--bpb-c-primary\);/,
  );
  assert.match(
    out.css,
    /--bpb-f-primary-family:'Inter', sans-serif;--bpb-f-primary-weight:600;--bpb-f-text-family:inherit;--bpb-f-text-weight:400/,
  );
  assert.match(out.css, /--bpb-content-width:1200px;--bpb-widgets-space:16px;--bpb-v-gap:24px\}/);
  assert.match(out.css, /@media \(max-width:767px\)\{:root\{--bpb-v-gap:12px\}\}/);
  assert.match(out.css, /body\{color:var\(--bpb-c-primary\)\}/);
  assert.match(
    out.css,
    /\.bpb h6\{font-family:var\(--bpb-f-primary-family\);font-weight:var\(--bpb-f-primary-weight\)\}/,
  );
  assert.match(out.css, /\.bpb a:not\(\[class\]\)\{color:#00f\}/);
  assert.match(out.css, /\.bpb \.bpb-button\{background-color:#123456\}/);
  assert.deepEqual(out.fonts, ["Inter"]);
  assert.deepEqual(kitCss({ ...kit, google_fonts: "off" }).fonts, []);
  assert.equal(darkCss(kit), "", "no dark CSS while dark mode is off");
});

test("dark mode CSS previews before saving", () => {
  const css = darkCss({
    dark_mode: "toggle",
    dark_colors: { primary: "#88ffcc", "x y": "#000" },
    dark_bg: "",
    dark_heading: "#fff",
  });
  assert.match(
    css,
    /^html\[data-bpb-theme=dark\]\{color-scheme:dark;--bpb-c-primary:#88ffcc;--bpb-dark-bg:#111418;--bpb-dark-text:#e6e8ea\}/,
  );
  assert.match(css, /html\[data-bpb-theme=dark\] \.bpb h6\{color:#fff\}/);
  assert.ok(!css.includes("x y"));
});

test("kit values cannot break out of the style block", () => {
  assert.equal(colorCss("red;}</style><script>"), "red/stylescript");
  const out = kitCss({ variables: [{ _id: "v", value: "1px}body{display:none" }] });
  assert.ok(!out.css.includes("}body{display"));
});

test("breakpointsChanged only looks at breakpoints", () => {
  assert.equal(
    breakpointsChanged(
      { bp_tablet: 1024, body_color: "#000" },
      { bp_tablet: "1024", body_color: "#fff" },
    ),
    false,
  );
  assert.equal(breakpointsChanged({ bp_tablet: 1024 }, { bp_tablet: 900 }), true);
});
