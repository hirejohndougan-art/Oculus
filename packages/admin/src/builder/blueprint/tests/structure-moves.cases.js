/**
 * Structure panel moves: the canvas's nesting rules, drop zones and the
 * keyboard moves (Alt+arrow keys).
 */
import assert from "node:assert/strict";
import {
  canDrop,
  resolveDrop,
  zoneAt,
  isNoop,
  keyboardMove,
  positionOf,
  lockedAt,
} from "../tree-moves";
import { MAX_COLUMNS, move as treeMove } from "../tree";

export const tests = [];
const test = (name, fn) => tests.push([name, fn]);

const w = (id, type = "heading", settings = {}) => ({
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
const col = (id, kids = []) => ({
  id,
  elType: "column",
  settings: { _column_size: 50 },
  elements: kids,
});
const sec = (id, cols, isInner = false) =>
  isInner
    ? { id, elType: "section", isInner: true, settings: {}, elements: cols }
    : { id, elType: "section", settings: {}, elements: cols };

const page = () => [
  sec("s1", [
    col("c1", [w("h1"), w("h2")]),
    col("c2", [sec("in1", [col("ic1", [w("h3")])], true)]),
  ]),
  box("b1", [w("h4"), box("b2", [w("h5")])]),
  box("b3", [
    {
      id: "cmp",
      elType: "widget",
      widgetType: "component",
      settings: {},
      elements: [box("slot", [w("h6")])],
    },
  ]),
];

/* ---------------- move rules ---------------- */

test("top-level sections stay at the top level", () => {
  const els = page();
  assert.equal(canDrop(els, "s1", "b1", "after"), true);
  assert.equal(canDrop(els, "s1", "b1", "inside"), false);
  assert.equal(canDrop(els, "s1", "h4", "before"), false);
  assert.equal(canDrop(els, "s1", "c2", "inside"), false, "not into its own column");
});

test("sections hold only columns; columns move between columns", () => {
  const els = page();
  assert.equal(
    canDrop(els, "h4", "s1", "inside"),
    false,
    "a widget does not go straight into a section",
  );
  assert.equal(canDrop(els, "c1", "c2", "after"), true);
  assert.equal(
    canDrop(els, "c1", "ic1", "before"),
    true,
    "into the inner section, next to its column",
  );
  assert.equal(canDrop(els, "c1", "h4", "before"), false);
  assert.equal(canDrop(els, "c1", "b1", "inside"), false);
  assert.equal(canDrop(els, "h4", "c1", "before"), false, "only columns go next to a column");
  assert.equal(
    resolveDrop(els, "h4", "c1", "before"),
    "inside",
    "the row of a column takes the widget inside",
  );
});

test("a section takes no more columns than a page may have", () => {
  assert.equal(MAX_COLUMNS, 6);
  const many = (n) => Array.from({ length: n }, (_, i) => col("y" + i));
  const tree = (n) => [sec("s1", [col("a")]), sec("s2", many(n))];
  assert.equal(canDrop(tree(5), "a", "y0", "after"), true);
  assert.equal(canDrop(tree(6), "a", "y0", "after"), false);
});

test("a section with 10 columns takes no more", () => {
  const many = Array.from({ length: 10 }, (_, i) => col("x" + i));
  const els = [sec("full", many), sec("s2", [col("y1"), col("y2")])];
  assert.equal(canDrop(els, "y1", "x3", "after"), false);
  assert.equal(
    canDrop(els, "x1", "x3", "after"),
    true,
    "reordering inside the full section is fine",
  );
});

test("widgets hold no children, Boxes and columns do", () => {
  const els = page();
  assert.equal(canDrop(els, "h1", "h4", "inside"), false);
  assert.equal(canDrop(els, "h1", "b2", "inside"), true);
  assert.equal(canDrop(els, "h1", "c2", "inside"), true);
  assert.equal(canDrop(els, "h1", "h5", "after"), true);
  assert.equal(resolveDrop(els, "h1", "h4", "inside"), null);
});

test("inner sections never go inside a Box or another inner section", () => {
  const els = page();
  assert.equal(canDrop(els, "in1", "b1", "inside"), false);
  assert.equal(
    canDrop(els, "in1", "h4", "after"),
    false,
    "next to a widget in a Box is inside the Box",
  );
  assert.equal(canDrop(els, "in1", "c1", "inside"), true);
  assert.equal(
    canDrop(els, "b2", "ic1", "inside"),
    true,
    "a Box may go in an inner section column",
  );
});

test("no drop into itself or its own children", () => {
  const els = page();
  assert.equal(canDrop(els, "b1", "b2", "inside"), false);
  assert.equal(canDrop(els, "b1", "h5", "before"), false);
  assert.equal(canDrop(els, "b1", "b1", "after"), false);
});

test("component slots stay put and only take content inside", () => {
  const els = page();
  assert.equal(canDrop(els, "slot", "b1", "inside"), false, "a slot does not move");
  assert.equal(canDrop(els, "h4", "slot", "before"), false);
  assert.equal(canDrop(els, "h4", "slot", "inside"), true);
  assert.equal(
    canDrop(els, "h4", "cmp", "inside"),
    false,
    "the component widget holds only its slots",
  );
});

test("locked elements and their contents do not move, and nothing moves into them", () => {
  const els = page();
  els[1] = { ...els[1], settings: { _locked: "yes" } };
  assert.equal(lockedAt(els, "h5"), true);
  assert.equal(canDrop(els, "h4", "b3", "inside"), false);
  assert.equal(canDrop(els, "h1", "b2", "inside"), false);
  assert.equal(
    canDrop(els, "h1", "h4", "after"),
    false,
    "next to a child of a locked Box is inside it",
  );
  assert.equal(canDrop(els, "h1", "b1", "after"), true, "next to a locked Box is fine");
});

test("drop zones: quarters for containers, halves for widgets", () => {
  assert.equal(zoneAt(box("x"), 2, 30), "before");
  assert.equal(zoneAt(box("x"), 15, 30), "inside");
  assert.equal(zoneAt(box("x"), 28, 30), "after");
  assert.equal(zoneAt(w("x"), 14, 30), "before");
  assert.equal(zoneAt(w("x"), 16, 30), "after");
});

test("isNoop spots drops that change nothing", () => {
  const els = page();
  assert.equal(isNoop(els, "h1", "h2", "before"), true);
  assert.equal(isNoop(els, "h2", "h1", "after"), true);
  assert.equal(isNoop(els, "h1", "h2", "after"), false);
  assert.equal(isNoop(els, "h5", "b2", "inside"), true);
  assert.equal(isNoop(els, "h4", "b2", "inside"), false);
});

test("keyboard moves: past neighbours, out of and into containers", () => {
  const els = page();
  assert.deepEqual(keyboardMove(els, "h2", "up"), { targetId: "h1", where: "before" });
  assert.deepEqual(keyboardMove(els, "h4", "down"), { targetId: "b2", where: "after" });
  assert.deepEqual(
    keyboardMove(els, "h5", "up"),
    { targetId: "b2", where: "before" },
    "at the top: out above the parent",
  );
  assert.deepEqual(keyboardMove(els, "h5", "out"), { targetId: "b2", where: "after" });
  assert.deepEqual(keyboardMove(els, "b2", "up"), { targetId: "h4", where: "before" });
  assert.deepEqual(keyboardMove(els, "b3", "in"), { targetId: "b1", where: "inside" });
  assert.equal(
    keyboardMove(els, "h1", "up"),
    null,
    "first in a column: a column is no place for a widget",
  );
  assert.deepEqual(
    keyboardMove(els, "h1", "out"),
    { targetId: "s1", where: "after" },
    "out of a column: after the section",
  );
  assert.deepEqual(keyboardMove(els, "c2", "up"), { targetId: "c1", where: "before" });
  assert.equal(keyboardMove(els, "c1", "out"), null, "a column never leaves its sections");
  assert.deepEqual(keyboardMove(els, "b1", "up"), { targetId: "s1", where: "before" });
  assert.equal(keyboardMove(els, "s1", "up"), null);
});

test("positionOf reports place and container", () => {
  const els = treeMove(page(), "h1", "c1", 2);
  const p = positionOf(els, "h1");
  assert.equal(p.index, 2);
  assert.equal(p.count, 2);
  assert.equal(p.parent.id, "c1");
  assert.equal(positionOf(els, "b3").parent, null);
});
