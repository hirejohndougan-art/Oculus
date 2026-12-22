/**
 * Editor menus and helpers: menu keys and type-ahead, Reset style, the
 * shortcut matcher, preview width snapping and desktop zoom, @mentions,
 * the clipboard format and note pin geometry.
 */
import assert from "node:assert/strict";
import { menuKeyAction, typeAhead } from "../menu-keys";
import { styleKeys, resetStylePatch } from "../style-reset";
import { shortcutId } from "../shortcut-keys";
import { snapPoints, snapWidth, deskLayout, MIN_W, MAX_W, FIT_DESKTOP } from "../preview-width";
import { mentionQuery, matchPeople, insertMention, splitMentions } from "../mentions";
import { MARKER, toClipboardText, parseClipboardText } from "../clipboard-data";
import { pointIn, pinPosition } from "../note-pins";

export const tests = [];
const test = (name, fn) => tests.push([name, fn]);

/* ---------------- menu keys ---------------- */

test("menu keys: arrows, Home/End, submenus, Escape, Tab, letters", () => {
  assert.equal(menuKeyAction("ArrowDown"), "next");
  assert.equal(menuKeyAction("ArrowUp"), "prev");
  assert.equal(menuKeyAction("Home"), "first");
  assert.equal(menuKeyAction("End"), "last");
  assert.equal(menuKeyAction("ArrowRight", { hasSub: true }), "open");
  assert.equal(menuKeyAction("ArrowRight", { hasSub: false }), null);
  assert.equal(menuKeyAction("Enter", { hasSub: true }), "open");
  assert.equal(menuKeyAction("Enter", { hasSub: false }), null, "Enter clicks the button itself");
  assert.equal(menuKeyAction(" ", { hasSub: false }), "activate");
  assert.equal(menuKeyAction("ArrowLeft", { isSub: true }), "back");
  assert.equal(menuKeyAction("ArrowLeft", { isSub: false }), null);
  assert.equal(menuKeyAction("Escape"), "close");
  assert.equal(menuKeyAction("Tab"), "tab");
  assert.equal(menuKeyAction("d"), "type");
  assert.equal(menuKeyAction("d", { mod: true }), null, "Ctrl+D is a shortcut, not type-ahead");
  assert.equal(menuKeyAction("Shift"), null);
});

test("type-ahead: prefix, cycling with the same letter, wrapping", () => {
  const labels = ["Edit", "Duplicate", "Copy", "Paste", "Paste special", "Delete", "‹ Back"];
  assert.equal(typeAhead(labels, "d", 0), 1);
  assert.equal(typeAhead(labels, "d", 1), 5, "next d");
  assert.equal(typeAhead(labels, "dd", 1), 5, "same letter again moves on");
  assert.equal(typeAhead(labels, "d", 5), 1, "wraps");
  assert.equal(typeAhead(labels, "paste", 0), 3);
  assert.equal(typeAhead(labels, "paste ", 3), 4);
  assert.equal(typeAhead(labels, "b", 0), 6, "leading symbols are skipped");
  assert.equal(typeAhead(labels, "z", 0), -1);
  assert.equal(typeAhead([], "a", 0), -1);
});

/* ---------------- Reset style ---------------- */

const type = {
  controls: [
    { name: "title", tab: "content" },
    { name: "title_color", tab: "style" },
    { name: "typography", tab: "style", responsive: false },
    { name: "align", tab: "style", responsive: true },
    { name: "_margin", tab: "advanced", responsive: true },
    { tab: "style", type: "heading" },
  ],
};

test("reset style: only Style tab keys, every device", () => {
  const keys = styleKeys(type, ["desktop", "tablet", "mobile"]);
  assert.deepEqual([...keys].sort(), [
    "align",
    "align_mobile",
    "align_tablet",
    "title_color",
    "typography",
  ]);
  const el = {
    settings: {
      title: "Hi",
      title_color: "#f00",
      align_mobile: "left",
      _margin: { top: 1 },
      __dynamic__: { title: "x", title_color: "y" },
    },
  };
  const patch = resetStylePatch(el, type, ["desktop", "tablet", "mobile"]);
  assert.deepEqual(Object.keys(patch).sort(), ["__dynamic__", "align_mobile", "title_color"]);
  assert.equal(patch.title_color, undefined);
  assert.deepEqual(patch.__dynamic__, { title: "x" }, "dynamic content stays");
  assert.equal(
    resetStylePatch({ settings: { title: "Hi" } }, type, ["desktop"]),
    null,
    "nothing to reset",
  );
  assert.equal(
    resetStylePatch({ settings: { __dynamic__: { title_color: "y" } } }, type, ["desktop"])
      .__dynamic__,
    undefined,
    "empty dynamic map removed",
  );
});

/* ---------------- shortcuts ---------------- */

const key = (k, o = {}) => ({
  key: k,
  code: o.code || "",
  ctrlKey: !!o.ctrl,
  metaKey: !!o.meta,
  shiftKey: !!o.shift,
  altKey: !!o.alt,
});

test("shortcuts: Ctrl/Cmd+?, Ctrl+Shift+M/H/L, Ctrl+\\, Shift+F10", () => {
  assert.equal(shortcutId(key("?", { ctrl: true, shift: true, code: "Slash" })), "shortcuts");
  assert.equal(
    shortcutId(key("/", { meta: true, shift: true, code: "Slash" })),
    "shortcuts",
    "by physical key",
  );
  assert.equal(shortcutId(key("M", { ctrl: true, shift: true, code: "KeyM" })), "device");
  assert.equal(
    shortcutId(key("µ", { ctrl: true, shift: true, code: "KeyM" })),
    "device",
    "other layouts",
  );
  assert.equal(shortcutId(key("H", { ctrl: true, shift: true, code: "KeyH" })), "history");
  assert.equal(shortcutId(key("L", { meta: true, shift: true, code: "KeyL" })), "library");
  assert.equal(shortcutId(key("\\", { ctrl: true, code: "Backslash" })), "panel");
  assert.equal(shortcutId(key("F10", { shift: true })), "menu");
  assert.equal(shortcutId(key("ContextMenu")), "menu");
  assert.equal(
    shortcutId(key("m", { ctrl: true, code: "KeyM" })),
    null,
    "Ctrl+M alone is not ours",
  );
  assert.equal(
    shortcutId(key("M", { ctrl: true, shift: true, alt: true, code: "KeyM" })),
    null,
    "AltGr combinations are left alone",
  );
  assert.equal(shortcutId(key("p", { ctrl: true, code: "KeyP" })), null, "Ctrl+P stays print");
  assert.equal(shortcutId(key("a")), null);
});

/* ---------------- preview width ---------------- */

const bp = {
  mobile: 767,
  mobile_extra: 0,
  tablet: 1024,
  tablet_extra: 0,
  laptop: 0,
  widescreen: 0,
};

test("preview width: snap points and snapping", () => {
  assert.deepEqual(snapPoints(bp), [767, 768, 1024, 1025]);
  assert.deepEqual(snapWidth(1030, bp, 10), { w: 1025, snapped: 1025 });
  assert.deepEqual(snapWidth(1020, bp, 10), { w: 1024, snapped: 1024 });
  assert.deepEqual(snapWidth(900, bp, 10), { w: 900, snapped: null });
  assert.equal(snapWidth(10, bp, 0).w, MIN_W);
  assert.equal(snapWidth(99999, bp, 0).w, MAX_W);
});

test("desktop zoom: auto, fit and zoom out keep desktop styles", () => {
  assert.deepEqual(deskLayout("auto", 1400, 1025), { scale: 1, width: null });
  const narrow = deskLayout("auto", 900, 1025);
  assert.equal(narrow.width, 1025);
  assert.ok(narrow.scale < 1 && narrow.scale * 1025 <= 900);
  assert.deepEqual(deskLayout("fit", 2000, 1025), { scale: 1, width: null });
  const fit = deskLayout("fit", 1000, 1025);
  assert.equal(fit.width, FIT_DESKTOP);
  assert.ok(fit.scale * FIT_DESKTOP <= 1000);
  assert.deepEqual(deskLayout("0.5", 1000, 1025), { scale: 0.5, width: 2000 });
  const tight = deskLayout("0.75", 600, 1025);
  assert.ok(tight.scale < 0.75 && tight.width >= 1025, "never narrower than desktop styles need");
  assert.deepEqual(deskLayout("auto", 0, 1025), { scale: 1, width: null });
});

/* ---------------- mentions ---------------- */

const people = [
  { id: 1, name: "Ada Admin", slug: "admin", me: true },
  { id: 2, name: "Mira Editor", slug: "mira" },
  { id: 3, name: "Tom Mirren", slug: "tom.m" },
  { id: 4, name: "Zed", slug: "zed" },
];

test("mentions: the query being typed, matching people, inserting", () => {
  assert.deepEqual(mentionQuery("Hi @mi", 6), { start: 3, query: "mi" });
  assert.deepEqual(mentionQuery("@", 1), { start: 0, query: "" });
  assert.equal(mentionQuery("mail@mi", 7), null, "not inside an email address");
  assert.equal(mentionQuery("Hi @mi there", 12), null);
  assert.deepEqual(
    matchPeople(people, "mi").map((p) => p.id),
    [2, 3],
    "name or slug, best first, not me",
  );
  assert.deepEqual(
    matchPeople(people, "").map((p) => p.id),
    [2, 3, 4],
  );
  assert.deepEqual(matchPeople(people, "admin"), [], "never yourself");
  const q = mentionQuery("Hi @mi please", 6);
  assert.deepEqual(insertMention("Hi @mi please", q, "mira"), {
    text: "Hi @mira please",
    caret: 9,
  });
});

test("mentions: picked out of note text", () => {
  const parts = splitMentions("Ask @mira. Also @tom.m, not a@mira or @nobody.", people);
  assert.deepEqual(
    parts.map((p) => (p.person ? "[" + p.person.id + "]" : p.text)).join(""),
    "Ask [2]. Also [3], not a@mira or @nobody.",
  );
  assert.deepEqual(splitMentions("plain", people), [{ text: "plain" }]);
  assert.deepEqual(splitMentions("", people), []);
});

/* ---------------- clipboard ---------------- */

test("clipboard: Blueprint JSON with a marker, anything else ignored", () => {
  const els = [
    { id: "a", elType: "widget", widgetType: "heading", settings: { title: "Hi" }, elements: [] },
  ];
  const text = toClipboardText(els, "https://a.example", 5);
  const back = parseClipboardText(text);
  assert.equal(back.site, "https://a.example");
  assert.equal(back.t, 5);
  assert.deepEqual(back.elements, els);
  assert.ok(text.includes(MARKER));
  assert.equal(parseClipboardText("Just some text"), null);
  assert.equal(parseClipboardText('{"a":1}'), null);
  assert.equal(parseClipboardText('{"' + MARKER + '":1,"elements":[]}'), null, "empty");
  assert.equal(
    parseClipboardText('{"' + MARKER + '":1,"elements":[1,"x",null]}'),
    null,
    "no real elements",
  );
  assert.equal(parseClipboardText('{"' + MARKER + '":1,'), null, "broken JSON");
  assert.equal(
    parseClipboardText(
      '{"' + MARKER + '":1,"site":"https://b.example/","elements":[{"elType":"container"}]}',
    ).site,
    "https://b.example",
    "trailing slash",
  );
});

/* ---------------- pins ---------------- */

test("note pins: point as fractions of the element, and back", () => {
  const r = { left: 100, top: 50, width: 200, height: 100 };
  assert.deepEqual(pointIn(r, 150, 75), { x: 0.25, y: 0.25 });
  assert.deepEqual(pointIn(r, 0, 500), { x: 0, y: 1 }, "kept inside");
  assert.deepEqual(pointIn({ left: 0, top: 0, width: 0, height: 0 }, 5, 5), { x: 0.5, y: 0.5 });
  assert.deepEqual(pinPosition(r, { x: 0.25, y: 0.5 }, 10, 20), { left: 160, top: 120 });
});
