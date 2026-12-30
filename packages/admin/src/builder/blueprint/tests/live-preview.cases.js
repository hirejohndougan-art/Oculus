/**
 * Live preview: which elements a change re-renders, and the request pipeline.
 */
import assert from "node:assert/strict";
import {
  changedElements,
  sameShape,
  childKind,
  createPreview,
  PATCH_MAX,
  hasPageAware,
} from "../live-preview";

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
const sec = (id, cols, inner = false) => ({
  id,
  elType: "section",
  isInner: inner || undefined,
  settings: {},
  elements: cols,
});
const col = (id, kids = []) => ({
  id,
  elType: "column",
  settings: { _column_size: 100 },
  elements: kids,
});

/** Immutable settings update, like tree.update in the editor. */
function set(list, id, patch) {
  return list.map((el) => {
    if (el.id === id) {
      return { ...el, settings: { ...el.settings, ...patch } };
    }
    const kids = el.elements && el.elements.length ? set(el.elements, id, patch) : el.elements;
    return kids === el.elements ? el : { ...el, elements: kids };
  });
}

test("a settings change is reported for that element only", () => {
  const a = [box("b1", [w("h1", "heading", { title: "A" }), w("h2", "heading", { title: "B" })])];
  const b = set(a, "h2", { title_color: "#f00" });
  const c = changedElements(a, b);
  assert.equal(c.length, 1);
  assert.equal(c[0].el.id, "h2");
  assert.equal(c[0].prev.settings.title, "B");
  assert.equal(c[0].parent, "container");
  assert.deepEqual(changedElements(a, a), []);
});

test("a change on a parent covers its children", () => {
  const a = [box("b1", [w("h1", "heading", { title: "A" })])];
  const b = set(set(a, "h1", { title: "X" }), "b1", { gap: 4 });
  const c = changedElements(a, b);
  assert.deepEqual(
    c.map((x) => x.el.id),
    ["b1"],
  );
  assert.equal(c[0].parent, "root");
});

test("equal settings in a new object are not a change", () => {
  const a = [w("h1", "heading", { title: "A" })];
  const b = [{ ...a[0], settings: { title: "A" } }];
  assert.deepEqual(changedElements(a, b), []);
});

test("added, removed, moved or retyped elements need a full render", () => {
  const a = [box("b1", [w("h1", "heading"), w("h2", "heading")])];
  assert.equal(changedElements(a, [box("b1", [w("h1", "heading")])]), null);
  assert.equal(changedElements(a, [box("b1", [w("h2", "heading"), w("h1", "heading")])]), null);
  assert.equal(changedElements(a, [box("b1", [w("h1", "heading"), w("h2", "button")])]), null);
  assert.equal(changedElements(a, [...a, box("b2")]), null);
  // Settings and a child added at once.
  const b = [{ ...a[0], settings: { gap: 2 }, elements: [...a[0].elements, w("h3", "heading")] }];
  assert.equal(changedElements(a, b), null);
  assert.equal(sameShape(a, a), true);
});

test("parents are named the way the server nests them", () => {
  const a = [sec("s1", [col("c1", [sec("s2", [col("c2", [w("h1", "heading")])], true)])])];
  const c = changedElements(a, set(a, "h1", { title: "x" }));
  assert.equal(c[0].parent, "inner-column");
  assert.equal(changedElements(a, set(a, "c2", { _column_size: 50 }))[0].parent, "inner-section");
  assert.equal(changedElements(a, set(a, "s2", { gap: "wide" }))[0].parent, "column");
  assert.equal(changedElements(a, set(a, "c1", { _column_size: 50 }))[0].parent, "section");
  assert.equal(childKind(w("cp", "component"), "container"), "slots");
});

/* ---------------- pipeline ---------------- */

function harness() {
  const calls = [];
  const pending = [];
  const canvas = {
    renders: 0,
    patches: [],
    render() {
      this.renders++;
    },
    patch(items) {
      this.patches.push(items);
      return true;
    },
    tocs: 0,
    refreshToc() {
      this.tocs++;
    },
    select() {},
  };
  let state = {
    elements: [box("b1", [w("h1", "heading", { title: "A" })])],
    pageSettings: {},
    selectedId: null,
  };
  const p = createPreview({
    fetch: (req) =>
      new Promise((resolve) => {
        calls.push(req);
        pending.push(() =>
          resolve(
            "POST" === req.method && /render-elements/.test(req.path)
              ? { items: req.data.items.map((it) => ({ id: it.element.id, html: null, css: {} })) }
              : { html: "", css_parts: {} },
          ),
        );
      }),
    state: () => state,
    canvas: () => canvas,
    postId: () => 5,
    stylebook: () => false,
    busy: () => {},
    error: () => {},
  });
  const flush = async () => {
    while (pending.length) {
      pending.shift()();
      await new Promise((r) => setTimeout(r, 0));
    }
  };
  return {
    p,
    calls,
    canvas,
    flush,
    setState: (s) => (state = { ...state, ...s }),
    get: () => state,
  };
}

test("one request at a time, and the next uses the latest state", async () => {
  const h = harness();
  h.p.reset();
  assert.equal(h.calls.length, 1);
  assert.equal(h.calls[0].path, "/bpb/v1/render");
  assert.equal(h.calls[0].data.parts, 1);
  await h.flush();
  // Three quick changes while the first is in flight: two requests, not three.
  let els = h.get().elements;
  for (const v of ["B", "C", "D"]) {
    els = set(els, "h1", { title: v });
    h.setState({ elements: els });
    h.p.change();
  }
  assert.equal(h.calls.length, 2);
  assert.equal(h.calls[1].path, "/bpb/v1/render-elements");
  assert.equal(h.calls[1].data.items[0].element.settings.title, "B");
  assert.equal(h.calls[1].data.items[0].previous.settings.title, "A");
  await h.flush();
  assert.equal(h.calls.length, 3);
  assert.equal(h.calls[2].data.items[0].element.settings.title, "D", "latest wins");
  assert.equal(h.calls[2].data.items[0].previous.settings.title, "B");
  assert.equal(h.canvas.patches.length, 2);
});

test("layout changes and big batches render the page; refresh re-renders typed text", async () => {
  const h = harness();
  h.p.reset();
  await h.flush();
  h.setState({ elements: [...h.get().elements, box("b2")] });
  h.p.change();
  assert.equal(h.calls[1].path, "/bpb/v1/render");
  await h.flush();
  const many = [];
  for (let i = 0; i <= PATCH_MAX; i++) {
    many.push(w("x" + i, "heading", { title: "a" }));
  }
  h.setState({ elements: many });
  h.p.change();
  await h.flush();
  h.setState({ elements: many.map((e) => ({ ...e, settings: { title: "b" } })) });
  h.p.change();
  assert.equal(h.calls[h.calls.length - 1].path, "/bpb/v1/render", "too many changes at once");
  await h.flush();
  h.p.refresh("x1", { title: "typed" });
  const last = h.calls[h.calls.length - 1];
  assert.equal(last.path, "/bpb/v1/render-elements");
  assert.equal(last.data.items[0].element.settings.title, "typed");
  assert.equal(last.data.items[0].previous, undefined, "no previous: the markup always comes back");
});

test("a table of contents anywhere in the tree is found", () => {
  assert.equal(hasPageAware([box("b1", [w("h1", "heading")])]), false);
  assert.equal(
    hasPageAware([sec("s1", [col("c1", [box("b2", [w("t1", "table-of-contents")])])])]),
    true,
  );
  assert.equal(hasPageAware([]), false);
  assert.equal(hasPageAware(undefined), false);
});

test("a heading change on a page with a table of contents refreshes it after the patch, without a page render", async () => {
  const h = harness();
  h.setState({
    elements: [box("b1", [w("h1", "heading", { title: "A" })]), w("toc", "table-of-contents")],
  });
  h.p.reset();
  await h.flush();
  const renders = h.canvas.renders;
  h.setState({ elements: set(h.get().elements, "h1", { title: "Renamed", header_size: "h3" }) });
  h.p.change();
  assert.equal(h.canvas.tocs, 0, "not before the new heading is in the canvas");
  await h.flush();
  assert.equal(h.canvas.patches.length, 1, "the heading alone was re-rendered");
  assert.deepEqual(
    h.canvas.patches[0].map((it) => it.id),
    ["h1"],
  );
  assert.equal(h.canvas.tocs, 1, "then the table of contents listed the headings again");
  assert.equal(h.canvas.renders, renders, "no page render");
});

test("a canvas that can't list the headings again renders the page (S-2220)", async () => {
  const h = harness();
  h.setState({
    elements: [box("b1", [w("h1", "heading", { title: "A" })]), w("toc", "table-of-contents")],
  });
  h.p.reset();
  await h.flush();
  h.canvas.refreshToc = () => false;
  const renders = h.canvas.renders;
  h.setState({ elements: set(h.get().elements, "toc", { entries: [{ text: "New line" }] }) });
  h.p.change();
  await h.flush();
  await h.flush();
  assert.equal(h.canvas.renders, renders + 1, "the page, with its headings");
});

test("typing on the canvas isn't cut short by a table of contents; the page is drawn when it ends", async () => {
  const h = harness();
  h.setState({
    elements: [box("b1", [w("h1", "heading", { title: "A" })]), w("toc", "table-of-contents")],
  });
  h.p.reset();
  await h.flush();
  h.canvas.refreshToc = () => false;
  h.canvas.editingId = () => "h1";
  const renders = h.canvas.renders;
  h.setState({ elements: set(h.get().elements, "h1", { title: "Ab" }) });
  h.p.change();
  await h.flush();
  await h.flush();
  assert.equal(h.canvas.renders, renders, "the text stays under the caret");
  h.canvas.editingId = () => null;
  h.p.refresh("h1");
  await h.flush();
  await h.flush();
  assert.equal(h.canvas.renders, renders + 1, "then the page, with its headings");
});

test("pages without a table of contents skip the refresh", async () => {
  const h = harness();
  h.p.reset();
  await h.flush();
  h.setState({ elements: set(h.get().elements, "h1", { title: "Z" }) });
  h.p.change();
  await h.flush();
  assert.equal(h.canvas.patches.length, 1);
  assert.equal(h.canvas.tocs, 0);
});
