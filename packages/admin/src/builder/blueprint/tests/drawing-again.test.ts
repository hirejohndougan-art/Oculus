// @vitest-environment jsdom
/** The parts of the editor that draw, compare and build (full review F42). */
import { beforeAll, describe, expect, it, vi } from "vitest";
import { createPreview } from "../live-preview";
import { changedKeys, diffVersions } from "../version-diff";

interface Shorthand {
  elementsFor(s: string): { elements: { widgetType: string }[] }[] | null;
  describe(s: string): unknown;
}
interface Store {
  initialState(): Record<string, unknown>;
  reducer(state: object, action: object): Record<string, unknown>;
}
interface Panels {
  isOf(control: { name: string }, key: string): boolean;
}
interface Force {
  setHoverPreview(on: boolean, id?: string): void;
  redrawHoverPreview(): void;
}
const config: Record<string, unknown> = {
  post: { templateType: "" },
  devices: ["desktop", "tablet", "mobile"],
  widgets: {
    heading: { name: "heading", type: "widget", title: "Heading" },
    button: { name: "button", type: "widget", title: "Button" },
    quiz: { name: "quiz", type: "widget", title: "Quiz", on: { page: true } },
    old: { name: "old", type: "widget", title: "Old one", show: false },
  },
};
let shorthand: Shorthand;
let store: Store;
let panels: Panels;
let force: Force;
beforeAll(async () => {
  (window as { BPB_CONFIG?: unknown }).BPB_CONFIG = config;
  // The copied files have no types of their own.
  const load = async (name: string) => (await import(/* @vite-ignore */ `../${name}`)) as unknown;
  shorthand = (await load("shorthand.js")) as Shorthand;
  store = (await load("store.js")) as Store;
  panels = (await load("panels.jsx")) as Panels;
  force = (await load("force-state.js")) as Force;
});

const widget = (id: string, settings: object = {}) => ({
  id,
  elType: "widget",
  widgetType: "heading",
  settings,
});

describe("comparing two versions (S-1912)", () => {
  it("doesn't call a setting changed for the order the server keeps its parts in", () => {
    expect(
      changedKeys(
        { pad: { size: 4, unit: "px", more: [{ a: 1, b: 2 }] } },
        { pad: { unit: "px", more: [{ b: 2, a: 1 }], size: 4 } },
      ),
    ).toEqual([]);
    expect(changedKeys({ pad: { size: 4, unit: "px" } }, { pad: { unit: "px", size: 5 } })).toEqual(
      ["pad"],
    );
  });

  it("says which element changed places among its neighbours, and no other", () => {
    const [a, b, c, d] = ["a", "b", "c", "d"].map((id) => widget(id));
    const moved = diffVersions([a, b, c, d], [d, a, widget("new"), b, c], undefined);
    expect(moved.changes.map((x: { id: string; text: string }) => [x.id, x.text])).toEqual([
      ["d", "heading: moved"],
      ["new", "heading: added"],
    ]);
    expect(diffVersions([a, b, c], [a, c], undefined).changes).toHaveLength(1);
  });
});

describe("building from a line of words (S-1915)", () => {
  const kinds = (s: string) =>
    shorthand.elementsFor(s)?.flatMap((box) => box.elements.map((w) => w.widgetType)) ?? null;
  it("repeats a group whole, in its order", () => {
    expect(kinds("(heading + button)*2")).toEqual(["heading", "button", "heading", "button"]);
    expect(kinds("(heading*2)*2")).toHaveLength(4);
    expect(shorthand.describe("(heading + button)*2")).toBe(4);
  });
  it("builds only what goes in the page, header or footer that is open", () => {
    expect(kinds("box > quiz")).toEqual(["quiz"]);
    expect(kinds("box > old")).toBeNull();
    config.post = { templateType: "header" };
    expect(kinds("box > quiz")).toBeNull();
    expect(kinds("box > heading")).toEqual(["heading"]);
    config.post = { templateType: "" };
  });
});

describe("the settings said to be changed (S-1916)", () => {
  it("doesn't take one setting for another whose name starts the same", () => {
    expect(panels.isOf({ name: "title" }, "title")).toBe(true);
    expect(panels.isOf({ name: "title" }, "title_mobile")).toBe(true);
    expect(panels.isOf({ name: "title" }, "title_color")).toBe(false);
  });
});

describe("back from a header or footer (S-1913)", () => {
  it("never leaves the page waiting for a save that was on its way", () => {
    const state = store.initialState();
    const back = store.reducer(state, { type: "RESTORE", state: { ...state, saving: true } });
    expect(back.saving).toBe(false);
  });
});

describe("Preview hover (S-1914)", () => {
  it("is told each time the canvas is drawn, though only styles changed", async () => {
    const at = (color: string) => ({ elements: [widget("one", { color })], selectedId: null });
    let state = at("red");
    const drawn = vi.fn();
    const preview = createPreview({
      fetch: ({ path }: { path: string }) =>
        Promise.resolve(
          path.endsWith("render") ? { html: "", css: "" } : { items: [{ id: "one", html: null }] },
        ),
      state: () => state,
      canvas: () => canvas,
      postId: () => 1,
      stylebook: () => false,
      busy: () => undefined,
      error: () => undefined,
      drawn,
    });
    const canvas = { render: vi.fn(), select: vi.fn(), patch: vi.fn(() => true) };
    preview.full();
    await vi.waitFor(() => {
      expect(drawn).toHaveBeenCalledTimes(1);
    });
    state = at("blue");
    preview.change();
    await vi.waitFor(() => {
      expect(drawn).toHaveBeenCalledTimes(2);
    });
    expect(canvas.patch).toHaveBeenCalledTimes(1);
    expect(canvas.render).toHaveBeenCalledTimes(1);
  });

  it("copies the hover styles again when it is", async () => {
    const written: string[] = [];
    class Sheet {
      replaceSync(css: string) {
        written.push(css);
      }
    }
    const rule = { selectorText: ".b:hover", style: { cssText: "color: red" } };
    const node = { classList: { add: vi.fn(), remove: vi.fn() }, querySelectorAll: () => [] };
    const doc = {
      defaultView: { CSSStyleSheet: Sheet },
      adoptedStyleSheets: [],
      styleSheets: [{ cssRules: [rule] }],
      querySelectorAll: () => [],
      querySelector: () => node,
    };
    const frame = document.createElement("iframe");
    frame.className = "bpb-frame";
    Object.defineProperty(frame, "contentDocument", { value: doc });
    document.body.append(frame);
    force.redrawHoverPreview();
    force.setHoverPreview(true, "one");
    expect(written.at(-1)).toContain("color: red");
    rule.style.cssText = "color: blue";
    force.redrawHoverPreview();
    await vi.waitFor(() => {
      expect(written.at(-1)).toContain("color: blue");
    });
    force.setHoverPreview(false);
    frame.remove();
  });
});
