/**
 * Device changes, frame sizes, version diff, replace and publish gate.
 */
import assert from "node:assert/strict";
import {
  hasValue,
  overridesOf,
  deviceOverrides,
  clearDevice,
  frameSize,
  stylesAt,
  fitScale,
} from "../device-changes";
import { diffVersions, changedKeys, elementText } from "../version-diff";
import { replaceElement } from "../replace";
import { gateIssues, isBlocking, checkMode, canPublishAnyway } from "../publish-gate";

export const tests = [];
const test = (name, fn) => tests.push([name, fn]);

const w = (id, type, settings = {}) => ({
  id,
  elType: "widget",
  widgetType: type,
  settings,
  elements: [],
});
const box = (id, kids = [], settings = {}) => ({
  id,
  elType: "container",
  settings,
  elements: kids,
});
const sec = (id, cols) => ({ id, elType: "section", settings: {}, elements: cols });
const col = (id, kids = []) => ({
  id,
  elType: "column",
  settings: { _column_size: 100 },
  elements: kids,
});

/* ---------------- device changes ---------------- */

test("hasValue ignores empty sliders, dimensions and strings", () => {
  assert.equal(hasValue(""), false);
  assert.equal(hasValue({ size: "", unit: "px" }), false);
  assert.equal(
    hasValue({ top: "", right: "", bottom: "", left: "", unit: "px", isLinked: true }),
    false,
  );
  // Only that the sides are apart, as the panel says it: nothing of the device's own yet.
  assert.equal(hasValue({ unit: "px", linked: false }), false);
  assert.equal(hasValue({ size: 0, unit: "px" }), true);
  assert.equal(hasValue("center"), true);
  assert.equal(hasValue([]), false);
});

test("overridesOf finds top-level and group keys for exactly that device", () => {
  const s = {
    align: "left",
    align_tablet: "center",
    gap_tablet_extra: 10,
    size_tablet: { size: "", unit: "px" },
    typography: {
      size: { size: 40 },
      size_tablet: { size: 28, unit: "px" },
      size_mobile: { size: 20 },
    },
  };
  assert.deepEqual(overridesOf(s, "tablet"), [
    { key: "align_tablet", sub: null },
    { key: "typography", sub: "size_tablet" },
  ]);
  assert.deepEqual(overridesOf(s, "tablet_extra"), [{ key: "gap_tablet_extra", sub: null }]);
  assert.deepEqual(overridesOf(s, "desktop"), []);
  assert.deepEqual(overridesOf(null, "mobile"), []);
});

test("deviceOverrides walks the tree in page order", () => {
  const els = [
    box("b1", [w("h1", "heading", { title: "Hi", align_mobile: "center" }), w("h2", "heading")], {
      gap_mobile: { size: 4 },
    }),
  ];
  const list = deviceOverrides(els, "mobile");
  assert.deepEqual(
    list.map((x) => x.id),
    ["b1", "h1"],
  );
  assert.equal(deviceOverrides(els, "tablet").length, 0);
});

test("clearDevice removes only that device and keeps the rest", () => {
  const el = w("h", "heading", {
    title: "Hi",
    align_mobile: "center",
    align_tablet: "right",
    typography: { family: "Inter", size_mobile: { size: 20 } },
  });
  const out = clearDevice(el, "mobile");
  assert.deepEqual(out.settings, {
    title: "Hi",
    align_tablet: "right",
    typography: { family: "Inter" },
  });
  assert.equal(el.settings.align_mobile, "center", "original untouched");
  assert.equal(clearDevice(el, "laptop"), el, "nothing to clear returns the same object");
});

test("frameSize uses the exact breakpoint and swaps when turned", () => {
  const bp = { tablet: 1024, mobile: 767, laptop: 1440 };
  assert.equal(frameSize("desktop", bp), null);
  const t = frameSize("tablet", bp, false);
  assert.equal(t.w, 1024);
  assert.equal(t.h, 1365);
  assert.equal(t.rotatable, true);
  const tl = frameSize("tablet", bp, true);
  assert.equal(tl.w, 1365);
  assert.equal(tl.h, 1024);
  assert.equal(tl.landscape, true);
  assert.equal(frameSize("mobile", bp).w, 767);
  assert.equal(frameSize("laptop", bp, true).w, 1440, "laptop does not turn");
  assert.equal(frameSize("laptop", bp).h, null);
});

test("stylesAt follows the breakpoint ranges", () => {
  const bp = { tablet: 1024, mobile: 767, widescreen: 2000 };
  assert.equal(stylesAt(767, bp), "mobile");
  assert.equal(stylesAt(768, bp), "tablet");
  assert.equal(stylesAt(1024, bp), "tablet");
  assert.equal(stylesAt(1365, bp), "desktop");
  assert.equal(stylesAt(2400, bp), "widescreen");
});

test("fitScale never enlarges and fits both sides", () => {
  assert.equal(fitScale({ w: 400, h: 800 }, 1000, 1000, 0), 1);
  assert.equal(fitScale({ w: 1000, h: 500 }, 500, 1000, 0), 0.5);
  assert.equal(fitScale({ w: 500, h: 1000 }, 1000, 500, 0), 0.5);
  assert.equal(fitScale(null, 100, 100), 1);
});

/* ---------------- version diff ---------------- */

test("diffVersions marks added, removed, changed and moved, top of branch only", () => {
  const before = [
    box("b1", [w("h", "heading", { title: "Welcome", color: "#000" }), w("old", "text")]),
    box("b2", [w("m", "button")]),
  ];
  const after = [
    box("b1", [w("h", "heading", { title: "Hello", color: "#111" }), w("m", "button")]),
    box("b3", [w("n", "text")]),
  ];
  const d = diffVersions(before, after, {
    nameFor: (el) => el.widgetType || "box",
    labelFor: (el, k) => ("title" === k ? "text" : k),
  });
  assert.equal(d.status.h, "changed");
  assert.equal(d.status.old, "removed");
  assert.equal(d.status.b2, "removed");
  assert.equal(d.status.b3, "added");
  assert.equal(d.status.n, "added");
  assert.equal(d.status.m, "changed", "moved to another parent");
  const texts = d.changes.map((c) => c.text);
  assert.ok(texts.includes("heading: text changed, color changed"), texts.join(" | "));
  assert.ok(texts.includes("button: moved"));
  assert.equal(
    d.changes.filter((c) => "added" === c.kind).length,
    1,
    "only the new Box, not its child",
  );
  assert.equal(d.changes.filter((c) => "removed" === c.kind).length, 2);
});

test('diffVersions treats 5 and "5" as the same and same trees as no change', () => {
  const a = [w("x", "heading", { size: 5 })];
  const b = [w("x", "heading", { size: "5" })];
  assert.deepEqual(diffVersions(a, b).changes, []);
  assert.deepEqual(changedKeys({ a: 1, b: { c: 1 } }, { a: 1, b: { c: 2 }, d: 3 }), ["b", "d"]);
});

test("diffVersions merges device variants under one label", () => {
  const a = [w("x", "heading", { align: "left" })];
  const b = [w("x", "heading", { align: "center", align_mobile: "right" })];
  const d = diffVersions(a, b, { labelFor: (el, k) => k.replace(/_mobile$/, "") });
  assert.deepEqual(d.changes[0].fields, ["align"]);
});

test("elementText strips tags and shortens", () => {
  assert.equal(elementText(w("x", "heading", { title: "<b>Welcome</b> home" })), "Welcome home");
  assert.equal(elementText(w("x", "text", { editor: "a".repeat(50) })).length, 31);
  assert.equal(elementText(box("b")), "");
});

/* ---------------- replace ---------------- */

test("replaceElement swaps a top-level section in place with fresh ids", () => {
  const page = [box("a"), sec("s", [col("c", [w("w", "text")])]), box("z")];
  const tpl = [box("t1", [w("t2", "heading")]), box("t3")];
  const r = replaceElement(page, "s", tpl);
  assert.equal(r.error, null);
  assert.equal(r.elements.length, 4);
  assert.equal(r.elements[0].id, "a");
  assert.equal(r.elements[3].id, "z");
  assert.notEqual(r.elements[1].id, "t1", "ids regenerated");
  assert.equal(r.first, r.elements[1].id);
  assert.equal(r.elements[1].elements[0].widgetType, "heading");
  assert.equal(tpl[0].id, "t1", "template untouched");
});

test("replaceElement wraps loose widgets at the top and refuses sections inside a Box", () => {
  const page = [box("outer", [box("inner")])];
  const top = replaceElement(page, "outer", [w("x", "heading"), w("y", "text")]);
  assert.equal(top.elements.length, 1);
  assert.equal(top.elements[0].elType, "container");
  assert.equal(top.elements[0].elements.length, 2);
  const nested = replaceElement(page, "inner", [sec("s", [col("c")])]);
  assert.equal(nested.error, "nested-section");
  assert.equal(nested.elements, page);
  const ok = replaceElement(page, "inner", [box("n", [w("q", "text")])]);
  assert.equal(ok.elements[0].elements[0].elements[0].widgetType, "text");
  assert.equal(replaceElement(page, "nope", [box("n")]).error, "missing");
  assert.equal(replaceElement(page, "inner", []).error, "empty");
});

/* ---------------- publish gate ---------------- */

test("gateIssues keeps errors, heading skips and contrast, merges server, no duplicates", () => {
  const audit = [
    { id: "a", level: "error", code: "img-alt", msg: "no alt" },
    { id: "b", level: "warning", code: "heading-skip", msg: "skip" },
    { id: "c", level: "warning", code: "contrast", msg: "low" },
    { id: "d", level: "notice", code: "vague", msg: "vague" },
    { id: "e", level: "warning", code: "iframe", msg: "iframe" },
  ];
  const server = [
    { id: "a", code: "img-alt", msg: "dup" },
    { id: "f", code: "img-heavy", msg: "big" },
  ];
  const out = gateIssues(audit, server);
  assert.deepEqual(
    out.map((i) => i.id + ":" + i.code),
    ["a:img-alt", "b:heading-skip", "c:contrast", "f:img-heavy"],
  );
  assert.equal(out[0].msg, "no alt", "the canvas message wins");
  assert.equal(isBlocking(null), false);
});

test("checkMode and canPublishAnyway", () => {
  assert.equal(checkMode({}), "warn");
  assert.equal(checkMode({ publishCheck: { mode: "off" } }), "off");
  assert.equal(checkMode({ publishCheck: { mode: "nonsense" } }), "warn");
  assert.equal(
    canPublishAnyway({ publishCheck: { mode: "warn" }, post: { canPublish: true } }),
    true,
  );
  assert.equal(
    canPublishAnyway({ publishCheck: { mode: "block" }, post: { canPublish: true } }),
    false,
  );
  assert.equal(
    canPublishAnyway({
      publishCheck: { mode: "block", canOverride: true },
      post: { canPublish: true },
    }),
    true,
  );
  assert.equal(
    canPublishAnyway({ publishCheck: { mode: "block" }, post: { canPublish: false } }),
    true,
    "submit for review is never blocked",
  );
});
