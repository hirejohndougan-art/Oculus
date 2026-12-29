// @vitest-environment jsdom
/**
 * The full editor on a page of the site (F41): its header opened in place
 * and left again, several elements copied at once, a refusal that is not
 * called a success, and messages that stay to be read.
 */
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { openBlueprint } from "./open";
import type { BlueprintRequest } from "./wp";
import fixture from "./tests/config.fixture.json";

interface El {
  readonly id: string;
  readonly settings: Readonly<Record<string, unknown>>;
  readonly elements?: readonly El[];
}
interface Bridge {
  readonly getState: () => {
    readonly elements: readonly El[];
    readonly saving: boolean;
    readonly dirty: boolean;
    readonly title: string;
    readonly past: readonly unknown[];
  };
  readonly select: (id: string, add?: boolean) => void;
  readonly openTemplate: (id: string) => void;
  readonly isKept: (id: string) => boolean;
  readonly addColumn: (id: string) => void;
  readonly moveElement: (id: string, target: string, where: string) => void;
}
const editor = () => (window as unknown as { BPBEditor: Bridge }).BPBEditor;
const now = () => editor().getState();
const ids = (list: readonly El[] = now().elements): string[] =>
  list.flatMap((el) => [el.id, ...ids(el.elements ?? [])]);

const heading = (id: string, title: string) => ({
  id,
  elType: "widget",
  widgetType: "heading",
  settings: { title },
  elements: [],
});
const column = (id: string, size: number, ...elements: object[]) => ({
  id,
  elType: "column",
  settings: { _column_size: size },
  elements,
});
const section = (id: string, ...elements: object[]) => ({
  id,
  elType: "section",
  settings: {},
  elements,
});
const WHY = "“Mission” always stays on this page.";
const MENU_WHY = "The main menu always stays.";
const PAGE = [
  section("sec0001", column("col0001", 100, heading("hea0001", "Our mission"))),
  section("sec0002", column("col0002", 100, heading("one", "One"), heading("two", "Two"))),
  section("sec0003", column("left", 50), column("right", 50)),
];
const HEADER = [
  section("hsec", column("hcol", 100, { ...heading("menu", ""), widgetType: "nav-menu" })),
];

const root = document.createElement("div");
const calls: BlueprintRequest[] = [];
/** Lets a save that waits go on. */
let release: (() => void) | undefined;
let hold = false;
/** The page has a draft beside its live version. */
let drafted = false;

beforeAll(async () => {
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {
        // Nothing to measure here.
      }
      unobserve() {
        // Nothing was observed.
      }
      disconnect() {
        // Nothing was observed.
      }
    },
  );
  document.body.append(root);
  const config = {
    ...fixture,
    canvasHtmlFor: () => "",
    elements: PAGE,
    post: { ...fixture.post, kept: [{ id: "hea0001", why: WHY }], toKeep: [] },
  };
  await act(async () => {
    await openBlueprint(root, config, {
      fetch: (request) => {
        calls.push(request);
        if (request.path === "/bpb/v1/save") {
          const draft = drafted ? { name: "", time: "2026-12-29T10:00:00Z" } : null;
          const reply = { status: "publish", target: "draft", versions: {}, draft };
          return hold
            ? new Promise((resolve) => {
                release = () => {
                  resolve(reply);
                };
              })
            : Promise.resolve(reply);
        }
        if (request.path === "/bpb/v1/document/header") {
          return Promise.resolve({
            id: "header",
            title: "The site's header",
            status: "publish",
            postType: "page",
            templateType: "header",
            elements: HEADER,
            pageSettings: {},
            kept: [{ mainMenu: true, why: MENU_WHY }],
            saving: {},
          });
        }
        if (request.method === "DELETE" && request.path.startsWith("/bpb/v1/draft"))
          return Promise.resolve({
            elements: [section("live", column("livecol", 100, heading("livehead", "Live")))],
            pageSettings: {},
            title: "Home",
            post: { kept: [], toKeep: [] },
          });
        if (request.path.startsWith("/bpb/v1/revisions?"))
          return Promise.resolve([
            { id: "home:2", date: "2026-12-01T10:00:00Z", author: "Home" },
            { id: "home:1", date: "2026-11-01T10:00:00Z", author: "Home" },
          ]);
        // An old version, from before the page had to keep its mission.
        if (request.path.startsWith("/bpb/v1/revisions/"))
          return Promise.resolve({ elements: [section("old", column("oldcol", 100))] });
        return Promise.resolve({ status: "publish", html: "", elements: [] });
      },
      media: () => Promise.resolve([]),
    });
  });
  await screen.findByRole("tab", { name: "Home" });
});
afterEach(cleanup);

const select = (...which: string[]) => {
  act(() => {
    which.forEach((id, i) => {
      editor().select(id, i > 0);
    });
  });
};
const undo = () => {
  fireEvent.keyDown(window, { key: "z", ctrlKey: true });
};

it("copies every one of several chosen elements, as one step to undo", () => {
  const before = ids().length;
  select("one", "two");
  fireEvent.keyDown(window, { key: "d", ctrlKey: true });
  expect(ids()).toHaveLength(before + 2);
  const titles = now().elements[1]?.elements?.[0]?.elements?.map((el) => el.settings.title);
  expect(titles).toEqual(["One", "One", "Two", "Two"]);
  undo();
  expect(ids()).toHaveLength(before);
});

it("copies an element once when what holds it is chosen too", () => {
  const before = ids().length;
  select("sec0002", "one");
  fireEvent.keyDown(window, { key: "d", ctrlKey: true });
  expect(ids()).toHaveLength(before + 4);
  undo();
});

it("a section takes as many columns as a page may have, and says so at the last", async () => {
  for (let i = 0; i < 9; i += 1) {
    act(() => {
      editor().addColumn("sec0003");
    });
  }
  expect(now().elements[2]?.elements).toHaveLength(6);
  expect(await screen.findByText("A section can hold up to 6 columns.")).toBeTruthy();
  for (let i = 0; i < 4; i += 1) undo();
  expect(now().elements[2]?.elements).toHaveLength(2);
});

it("a column moved to another section shares each one's width out again", () => {
  act(() => {
    editor().moveElement("right", "col0002", "after");
  });
  const widths = (i: number) =>
    now().elements[i]?.elements?.map((c) => Number(c.settings._column_size));
  expect(widths(1)).toEqual([50, 50]);
  expect(widths(2)).toEqual([100]);
  undo();
});

it("a message is there as long as any other, however soon after another it comes", async () => {
  for (let i = 0; i < 4; i += 1) {
    act(() => {
      editor().addColumn("sec0003");
    });
  }
  select("hea0001");
  fireEvent.keyDown(window, { key: "Delete" });
  const shown = () => root.querySelector(".bpb-toast")?.textContent;
  expect(shown()).toBe(WHY);
  await new Promise((resolve) => setTimeout(resolve, 2500));
  // Another, just before the first one's time is up.
  act(() => {
    editor().addColumn("sec0003");
  });
  expect(shown()).toContain("6 columns");
  await new Promise((resolve) => setTimeout(resolve, 1500));
  expect(shown()).toContain("6 columns");
  for (let i = 0; i < 4; i += 1) undo();
}, 15_000);

it("an old version without what the page keeps is refused, and not called loaded", async () => {
  const before = now().elements;
  fireEvent.keyDown(window, { key: "H", ctrlKey: true, shiftKey: true });
  fireEvent.click(await screen.findByRole("tab", { name: "Revisions" }));
  const [restore] = await screen.findAllByRole("button", { name: "Restore" });
  if (restore === undefined) throw new Error("no version to restore");
  fireEvent.click(restore);
  await waitFor(() => {
    expect(calls.some((c) => c.path === "/bpb/v1/revisions/home:2")).toBe(true);
  });
  await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
  expect(root.querySelector(".bpb-toast")?.textContent).toBe(WHY);
  expect(now().elements).toBe(before);
});

it("two versions compared have the page's look, and either can be changed for another", async () => {
  const [compare] = await screen.findAllByRole("button", { name: /^Compare the revision/ });
  if (compare === undefined) throw new Error("nothing to compare");
  const asked = calls.length;
  fireEvent.click(compare);
  const dialog = await screen.findByRole("dialog", { name: "Compare versions" });
  fireEvent.change(within(dialog).getByLabelText("Before"), { target: { value: "home:1" } });
  await waitFor(() => {
    expect(calls.slice(asked).map((c) => c.path)).toContain("/bpb/v1/revisions/home:1");
  });
  expect(within(dialog).queryByRole("alert")).toBeNull();
  // Delete with a window open is for that window, not for the page behind it.
  const before = now().elements;
  select("two");
  fireEvent.keyDown(within(dialog).getByRole("button", { name: "Close" }), { key: "Delete" });
  expect(now().elements).toBe(before);
  fireEvent.keyDown(window, { key: "Escape" });
});

it("a version drawn to compare is given the page's styles once it has loaded", async () => {
  const { dressFrame, srcdoc } = (await import("./compare")) as {
    dressFrame: (frame: HTMLIFrameElement) => void;
    srcdoc: (render: object) => string;
  };
  const frame = document.createElement("iframe");
  document.body.append(frame);
  const inside = frame.contentDocument;
  if (inside === null) throw new Error("no frame");
  inside.write(srcdoc({ css: ".bpb-el-a{color:red}", html: "<p>Then</p>" }));
  dressFrame(frame);
  const rules = inside.adoptedStyleSheets.flatMap((sheet) =>
    Array.from(sheet.cssRules).map((rule) => rule.cssText),
  );
  expect(rules.join(" ")).toMatch(/\.bpb-el-a \{\s*color: red/);
  frame.remove();
});

it("discarding a draft shows the live version, whatever was marked in the draft", async () => {
  drafted = true;
  fireEvent.keyDown(window, { key: "s", ctrlKey: true });
  fireEvent.click(screen.getByRole("tab", { name: "Home" }));
  const sure = vi.spyOn(window, "confirm").mockReturnValue(true);
  fireEvent.click(await screen.findByRole("button", { name: "Discard draft" }));
  // The live page is from before the draft's mark: it has no such element.
  await waitFor(() => {
    expect(ids()).toEqual(["live", "livecol", "livehead"]);
  });
  expect(editor().isKept("livehead")).toBe(false);
  expect(now().dirty).toBe(false);
  sure.mockRestore();
  drafted = false;
  undo();
  expect(ids()).toContain("hea0001");
});

it("the header opens in place with what it keeps, and the page comes back as it was left", async () => {
  select("two");
  fireEvent.keyDown(window, { key: "d", ctrlKey: true });
  const left = now().elements;
  // A save is still on its way when the header is asked for.
  hold = true;
  fireEvent.keyDown(window, { key: "s", ctrlKey: true });
  await waitFor(() => {
    expect(now().saving).toBe(true);
  });
  act(() => {
    editor().openTemplate("header");
  });
  await new Promise((resolve) => setTimeout(resolve, 20));
  hold = false;
  release?.();
  await waitFor(() => {
    expect(ids()).toContain("menu");
  });
  // The header's own rule, not the page's.
  expect(editor().isKept("menu")).toBe(true);
  select("menu");
  fireEvent.keyDown(window, { key: "Delete" });
  expect(ids()).toContain("menu");
  expect(root.querySelector(".bpb-toast")?.textContent).toBe(MENU_WHY);
  // Asked for again, it stays as it is.
  const asked = calls.length;
  act(() => {
    editor().openTemplate("header");
  });
  expect(calls).toHaveLength(asked);

  fireEvent.click(screen.getByRole("tab", { name: "Header and footer" }));
  fireEvent.click(await screen.findByRole("button", { name: "Back to the page" }));
  await waitFor(() => {
    expect(now().elements).toEqual(left);
  });
  expect(now().saving).toBe(false);
});

it("closing the window asks first while the page behind an open header has changes", async () => {
  select("two");
  fireEvent.keyDown(window, { key: "d", ctrlKey: true });
  expect(now().dirty).toBe(true);
  act(() => {
    editor().openTemplate("header");
  });
  await waitFor(() => {
    expect(ids()).toContain("menu");
  });
  const leave = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(leave);
  expect(leave.defaultPrevented).toBe(true);
});
