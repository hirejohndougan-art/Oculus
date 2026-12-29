// @vitest-environment jsdom
/** What the canvas's own script does with typing and with a visitor's view (F41). */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const SCRIPT = readFileSync(join(import.meta.dirname, "canvas.js"), "utf8");
const PAGE =
  '<div class="bpb-el bpb-widget bpb-el-head1" data-id="head1" data-widget="heading"><div class="bpb-widget__inner">' +
  '<h2 class="bpb-heading"><a href="https://example.org" target="_blank" rel="noopener">Our friends' +
  '<span class="screen-reader-text"> (opens in a new tab)</span></a></h2></div></div>';

interface Canvas {
  readonly render: (html: string, css: string) => void;
  readonly startEdit: (id: string) => boolean;
  readonly endEdit: () => void;
  readonly editingId: () => string | null;
}
type Inside = Window & typeof globalThis & { eval: (code: string) => void };

let frame: HTMLIFrameElement;
let canvas: Canvas;
const bridge = {
  i18n: {},
  canvasReady: vi.fn(),
  select: vi.fn(),
  contextMenu: vi.fn(),
  closeMenus: vi.fn(),
  inlineAllowed: vi.fn(() => "Heading"),
  inlineInput: vi.fn(),
  inlineEnd: vi.fn(),
};
const inside = () => {
  const doc = frame.contentDocument;
  if (doc === null) throw new Error("no canvas");
  return doc;
};
const find = (selector: string): HTMLElement => {
  const found = inside().querySelector<HTMLElement>(selector);
  if (found === null) throw new Error(`no ${selector}`);
  return found;
};

beforeEach(() => {
  vi.clearAllMocks();
  frame = document.createElement("iframe");
  document.body.append(frame);
  const view = frame.contentWindow as Inside;
  inside().body.innerHTML = '<div id="bpb-root"></div>';
  Object.assign(view.parent, { BPBEditor: bridge });
  // What jsdom has none of.
  Object.assign(view, { CSS: { escape: (text: string) => text } });
  view.eval(SCRIPT);
  canvas = bridge.canvasReady.mock.calls[0]?.[0] as Canvas;
  canvas.render(PAGE, "");
});
afterEach(() => {
  frame.remove();
});

it("words that only say a link opens a new tab never become part of a heading typed on the page", () => {
  expect(canvas.startEdit("head1")).toBe(true);
  const typed = find(".bpb-heading a");
  typed.append(" and neighbours");
  canvas.endEdit();
  expect(bridge.inlineInput).toHaveBeenCalledWith(
    "head1",
    "title",
    "Our friends and neighbours",
    expect.any(Number),
  );
});

it("seen as a visitor, nothing on the page can be typed in, moved or right-clicked", () => {
  const view = frame.contentWindow as Inside;
  const does = (type: string) => {
    const event = new view.MouseEvent(type, { bubbles: true, cancelable: true });
    find(".bpb-heading").dispatchEvent(event);
    return event;
  };
  inside().documentElement.classList.add("bpbc-visitor");
  does("dblclick");
  expect(canvas.editingId()).toBeNull();
  does("contextmenu");
  expect(bridge.contextMenu).not.toHaveBeenCalled();
  expect(does("dragstart").defaultPrevented).toBe(true);
  inside().documentElement.classList.remove("bpbc-visitor");
  does("dblclick");
  expect(canvas.editingId()).toBe("head1");
  does("contextmenu");
  expect(bridge.contextMenu).toHaveBeenCalled();
});
