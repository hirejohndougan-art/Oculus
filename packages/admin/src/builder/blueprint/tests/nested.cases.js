/**
 * Tabs, Accordion, Toggle and Off-Canvas holding layouts: keeping one Box
 * per item in the editor (nested.js), copies keeping their Boxes, moves and
 * Replace with respecting the item Boxes, live preview kinds.
 */
import assert from "node:assert/strict";
import { slotsOf, syncElement, syncTree, itemOf, keepItemIds, hiddenLayouts, KEY } from "../nested";
import { cloneWithNewIds } from "../tree";
import { canDrop } from "../tree-moves";
import { replaceElement } from "../replace";
import { childKind, changedElements } from "../live-preview";

export const tests = [];
const test = (name, fn) => tests.push([name, fn]);

const TABS = { mode: "content_type", on: "layout", items: "tabs", text: "content", label: "title" };
const OC = { mode: "content_source", on: "layout", single: true };
let n = 0;
const ids = () => "id" + ++n;
const w = (id, type = "heading", settings = {}) => ({
  id,
  elType: "widget",
  widgetType: type,
  settings,
});
const box = (id, kids = [], settings = {}) => ({
  id,
  elType: "container",
  settings,
  elements: kids,
});
const items = () => [
  { _id: "a", title: "One", content: "<p>First</p>" },
  { _id: "b", title: "Two", content: "" },
];
const tabs = (kids, extra = {}) => ({
  id: "t1",
  elType: "widget",
  widgetType: "tabs",
  settings: { content_type: "layout", tabs: items(), ...extra },
  elements: kids,
});
const info = (el) =>
  "tabs" === el.widgetType
    ? { cfg: TABS, defaults: {} }
    : "off-canvas" === el.widgetType
      ? { cfg: OC, defaults: {} }
      : null;

test("slots follow the mode and the items (defaults count)", () => {
  assert.equal(slotsOf({ tabs: items() }, TABS), null);
  assert.deepEqual(
    slotsOf({ content_type: "layout", tabs: items() }, TABS).map((s) => s.key),
    ["a", "b"],
  );
  assert.deepEqual(
    slotsOf({ content_type: "layout" }, TABS, { tabs: [{ _id: "d1" }] }).map((s) => s.key),
    ["d1"],
  );
  assert.deepEqual(slotsOf({ content_source: "layout" }, OC), [
    { key: "content", text: "", title: "" },
  ]);
});

test("switching to layouts adds Boxes, seeded with the item text", () => {
  const el = syncElement({ ...tabs([]) }, TABS, {}, ids);
  assert.equal(el.elements.length, 2);
  assert.equal(el.elements[0].settings[KEY], "a");
  assert.equal(el.elements[0].elements[0].widgetType, "text-editor");
  assert.equal(el.elements[0].elements[0].settings.editor, "<p>First</p>");
  assert.deepEqual(el.elements[1].elements, [], "an empty item gets an empty Box");
});

test("in sync: the same object comes back", () => {
  const el = tabs([box("x", [], { [KEY]: "a" }), box("y", [], { [KEY]: "b" })]);
  assert.equal(syncElement(el, TABS, {}, ids), el);
  const page = [box("p", [el])];
  assert.equal(syncTree(page, info, ids), page);
});

test("reorder, remove and add items: Boxes follow", () => {
  const el = tabs([box("x", [w("h")], { [KEY]: "a" }), box("y", [], { [KEY]: "b" })]);
  const re = syncElement(
    { ...el, settings: { ...el.settings, tabs: items().reverse() } },
    TABS,
    {},
    ids,
  );
  assert.deepEqual(
    re.elements.map((b) => b.id),
    ["y", "x"],
  );
  const rm = syncElement(
    { ...el, settings: { ...el.settings, tabs: [items()[1]] } },
    TABS,
    {},
    ids,
  );
  assert.deepEqual(
    rm.elements.map((b) => b.id),
    ["y"],
  );
  const add = syncElement(
    { ...el, settings: { ...el.settings, tabs: [...items(), { _id: "c", title: "Three" }] } },
    TABS,
    {},
    ids,
  );
  assert.equal(add.elements.length, 3);
  assert.equal(add.elements[2].settings[KEY], "c");
  const off = syncElement(
    { ...el, settings: { ...el.settings, content_type: "text" } },
    TABS,
    {},
    ids,
  );
  assert.equal(off.elements, el.elements, "text mode keeps the layouts");
  assert.equal(off.elements.length, 2);
  const back = syncElement(
    { ...off, settings: { ...off.settings, content_type: "layout" } },
    TABS,
    {},
    ids,
  );
  assert.equal(back.elements[0].id, "x", "switching back restores them exactly");
  assert.equal(back.elements[0].elements[0].id, "h");
});

test("Boxes without a known item pair by position", () => {
  const el = syncElement(tabs([box("p1"), box("p2"), box("p3")]), TABS, {}, ids);
  assert.deepEqual(
    el.elements.map((b) => b.id),
    ["p1", "p2"],
  );
  assert.deepEqual(
    el.elements.map((b) => b.settings[KEY]),
    ["a", "b"],
  );
});

test("copies (duplicate, paste, templates) keep each item with its Box", () => {
  const el = tabs([box("x", [w("h1")], { [KEY]: "a" }), box("y", [w("h2")], { [KEY]: "b" })]);
  const copy = cloneWithNewIds(el);
  assert.notEqual(copy.settings.tabs[0]._id, "a");
  assert.equal(copy.elements[0].settings[KEY], copy.settings.tabs[0]._id);
  assert.equal(copy.elements[1].settings[KEY], copy.settings.tabs[1]._id);
  assert.equal(syncElement(copy, TABS, {}, ids), copy, "already in sync");
  assert.equal(copy.elements[1].elements[0].widgetType, "heading");
});

test("item labels for the Structure panel", () => {
  const el = tabs([box("x", [], { [KEY]: "a" }), box("y", [], { [KEY]: "b" })]);
  assert.deepEqual(itemOf(el.elements[1], el, TABS), { index: 1, title: "Two", key: "b" });
});

test("moves: item Boxes stay put; content moves between tabs", () => {
  const page = [
    box("pg", [tabs([box("x", [w("h1")], { [KEY]: "a" }), box("y", [], { [KEY]: "b" })]), w("h9")]),
  ];
  assert.equal(canDrop(page, "h1", "y", "inside"), true, "into the other tab");
  assert.equal(canDrop(page, "h9", "x", "inside"), true, "from the page into a tab");
  assert.equal(canDrop(page, "h9", "x", "after"), false, "not beside an item Box");
  assert.equal(canDrop(page, "x", "pg", "inside"), false, "an item Box does not move");
  assert.equal(canDrop(page, "h9", "t1", "inside"), false, "not straight into the widget");
});

test("Replace with on an item Box replaces what is inside it", () => {
  const page = [
    box("pg", [tabs([box("x", [w("h1")], { [KEY]: "a" }), box("y", [], { [KEY]: "b" })])]),
  ];
  const res = replaceElement(page, "x", [box("tpl", [w("th")])]);
  assert.equal(res.error, null);
  const t = res.elements[0].elements[0];
  assert.equal(t.elements.length, 2);
  assert.equal(t.elements[0].id, "x", "the item Box stays");
  assert.equal(t.elements[0].elements[0].elType, "container");
  assert.equal(t.elements[0].elements[0].elements[0].widgetType, "heading");
  assert.equal(
    replaceElement(page, "x", [{ id: "s", elType: "section", settings: {}, elements: [] }]).error,
    "nested-section",
  );
});

test('live preview: item Boxes render as "nested"; a title change patches the widget', () => {
  assert.equal(childKind({ elType: "widget", widgetType: "tabs" }, "container"), "nested");
  assert.equal(childKind({ elType: "widget", widgetType: "component" }, "container"), "slots");
  const a = [box("pg", [tabs([box("x", [], { [KEY]: "a" }), box("y", [], { [KEY]: "b" })])])];
  const t = a[0].elements[0];
  const b = [
    {
      ...a[0],
      elements: [
        {
          ...t,
          settings: { ...t.settings, tabs: [{ ...items()[0], title: "Renamed" }, items()[1]] },
        },
      ],
    },
  ];
  const ch = changedElements(a, b);
  assert.equal(ch.length, 1);
  assert.equal(ch[0].el.id, "t1");
  const inner = [
    {
      ...a[0],
      elements: [
        {
          ...t,
          elements: [
            { ...t.elements[0], settings: { ...t.elements[0].settings, padding: 4 } },
            t.elements[1],
          ],
        },
      ],
    },
  ];
  const ch2 = changedElements(a, inner);
  assert.equal(ch2[0].el.id, "x");
  assert.equal(ch2[0].parent, "nested");
});

test("item text moves into the layout only on the first switch; later items get an empty Box", () => {
  const el = syncElement(tabs([]), TABS, {}, ids);
  assert.equal(el.elements[0].elements[0].widgetType, "text-editor");
  const more = syncElement(
    {
      ...el,
      settings: {
        ...el.settings,
        tabs: [
          ...el.settings.tabs,
          { _id: "c", title: "New", content: "<p>Tab content. Click to edit.</p>" },
        ],
      },
    },
    TABS,
    {},
    ids,
  );
  assert.equal(more.elements.length, 3);
  assert.deepEqual(more.elements[2].elements, [], "no stale or default text in a new item");
});

test("a Box naming a removed item is never handed to another item", () => {
  const el = tabs([box("x", [w("h")], { [KEY]: "a" }), box("y", [], { [KEY]: "b" })]);
  const next = syncElement(
    {
      ...el,
      settings: {
        ...el.settings,
        tabs: [
          { _id: "b", title: "Two" },
          { _id: "z", title: "New" },
        ],
      },
    },
    TABS,
    {},
    ids,
  );
  assert.deepEqual(next.elements.map((b) => b.id).slice(0, 1), ["y"]);
  assert.notEqual(
    next.elements[1].id,
    "x",
    "the removed item's layout does not move to the new item",
  );
  assert.deepEqual(next.elements[1].elements, []);
});

test("pasting content keeps this widget's item ids by position; hidden layouts are recognised", () => {
  assert.deepEqual(
    keepItemIds(
      [{ _id: "p1", title: "A" }, { _id: "p2", title: "B" }, { _id: "p3" }],
      [{ _id: "a" }, { _id: "b" }],
    ).map((i) => i._id),
    ["a", "b", "p3"],
  );
  const el = tabs([box("x", [], { [KEY]: "a" })], { content_type: "text" });
  assert.equal(hiddenLayouts(el, TABS), true);
  assert.equal(
    hiddenLayouts({ ...el, settings: { ...el.settings, content_type: "layout" } }, TABS),
    false,
  );
});
