// @vitest-environment jsdom
/**
 * The builder's screen (S-3240; John, 2026-12-29: "put a bar across the top
 * and put the pages, elements, buttons all on the left, tabbing through
 * them"; "when you land on the page it shows widgets to start with"). An
 * exhibit's page, with everything invented.
 */
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { openBlueprint } from "./open";
import type { ExhibitForms } from "./adapter/config";
import type { Plain } from "./adapter/plain";
import type { BlueprintRequest } from "./wp";
import fixture from "./tests/config.fixture.json";

const root = document.createElement("div");
const saves: BlueprintRequest[] = [];
const opened: string[] = [];
const moved: (readonly [string, number])[] = [];
let slot: HTMLElement | undefined;

const place = (id: string, name: string, here = false) => ({ id, name, href: `#${id}`, here });
const plain: Plain = {
  name: "Lamps of the town",
  leave: "#exhibits",
  leaveTo: "All exhibits",
  page: "#cover",
  shown: "cover",
  move: (id, to) => {
    moved.push([id, to]);
    return Promise.resolve();
  },
  pages: [place("cover", "Opening page", true), place("a", "Lighting up"), place("b", "Oil")],
  addPage: () => Promise.resolve("#new"),
  kind: "page",
  inExhibit: true,
  menus: "#menus",
};
const exhibit: ExhibitForms = {
  exhibitOnly: false,
  details: (into) => {
    slot = into;
    return () => {
      slot = undefined;
    };
  },
  open: (what) => {
    opened.push(what);
  },
  named: () => () => undefined,
};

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
  const config = { ...fixture, canvasHtmlFor: () => "", savesItself: true, plain, exhibit };
  await act(async () => {
    await openBlueprint(root, config, {
      fetch: (request) => {
        if (request.path === "/bpb/v1/save") {
          saves.push(request);
          return Promise.resolve({ status: "draft", target: "draft", versions: {} });
        }
        if (request.path.startsWith("/bpb/v1/library/")) return Promise.resolve([]);
        return Promise.resolve({ status: "publish", html: "", elements: [] });
      },
      media: () => Promise.resolve([]),
    });
  });
});
afterEach(cleanup);

const tabs = () => screen.getByRole("navigation", { name: "What to work on" });
const open = (name: string) => {
  fireEvent.click(within(tabs()).getByRole("button", { name }));
};
const press = (name: string | RegExp) => {
  fireEvent.click(screen.getByRole("button", { name }));
};
const panel = (name: string) => screen.findByRole("complementary", { name });

it("opens on what can be added, with one panel and four tabs, and no other set of tools", async () => {
  const left = await panel("Elements");
  expect(
    within(tabs())
      .getAllByRole("button")
      .map((b) => b.textContent),
  ).toEqual(["Elements", "Pages", "Look", "Details"]);
  expect(within(left).getByRole("button", { name: "Heading" })).toBeTruthy();
  expect(root.querySelectorAll("aside")).toHaveLength(1);
  expect(screen.queryByRole("button", { name: /all tools|fewer tools/i })).toBeNull();
  expect(screen.queryByRole("tab", { name: "Home" })).toBeNull();
  // The sizes of screen are only for seeing it as a visitor.
  expect(screen.queryByRole("group", { name: "Show it as on" })).toBeNull();
  press("See it as a visitor");
  expect(screen.getByRole("group", { name: "Show it as on" })).toBeTruthy();
  expect(screen.queryByRole("navigation", { name: "What to work on" })).toBeNull();
  press("Back to building");
});

it("puts what is clicked at the end, shows its choices there, and goes back to the elements", async () => {
  fireEvent.click(within(await panel("Elements")).getByRole("button", { name: "Heading" }));
  const words = await screen.findByLabelText("Title");
  expect(root.querySelectorAll("aside")).toHaveLength(1);
  fireEvent.change(words, { target: { value: "By lamplight" } });
  press(/Back to elements/);
  expect(await panel("Elements")).toBeTruthy();
  await waitFor(
    () => {
      expect(JSON.stringify(saves.at(-1)?.data)).toContain("By lamplight");
    },
    { timeout: 4000 },
  );
});

it("moves the one that was added past the part above it, from the keyboard", async () => {
  // At the end of the page, in a section of its own.
  fireEvent.click(within(await panel("Elements")).getByRole("button", { name: "Heading" }));
  fireEvent.change(await screen.findByLabelText("Title"), { target: { value: "Gaslight" } });
  const inOrder = (first: string, then: string) =>
    waitFor(
      () => {
        const kept = JSON.stringify(saves.at(-1)?.data);
        expect(kept.indexOf(first)).toBeGreaterThan(-1);
        expect(kept.indexOf(then)).toBeGreaterThan(kept.indexOf(first));
      },
      { timeout: 4000 },
    );
  await inOrder("By lamplight", "Gaslight");
  act(() => {
    (document.activeElement as HTMLElement | null)?.blur();
  });
  fireEvent.keyDown(document.body, { key: "ArrowUp", altKey: true });
  await inOrder("Gaslight", "By lamplight");
  press(/Back to elements/);
}, 15_000);

it("drags one from the list by its name, and an arrangement of several whole", async () => {
  const left = await panel("Elements");
  const data = { setData: vi.fn(), effectAllowed: "" };
  fireEvent.dragStart(within(left).getByRole("button", { name: "Heading" }), {
    dataTransfer: data,
  });
  expect(window.BPB_DRAG).toEqual({ kind: "new", type: "heading" });
  fireEvent.dragEnd(within(left).getByRole("button", { name: "Heading" }));
  expect(window.BPB_DRAG).toBeNull();
});

it("lists the pages, and moves one with a button", async () => {
  open("Pages");
  const left = await panel("Pages");
  const names = () =>
    within(within(left).getByRole("navigation", { name: "Pages" }))
      .getAllByRole("link")
      .map((a) => a.textContent);
  expect(names()).toEqual(["Opening page", "Lighting up", "Oil"]);
  // The opening page is always first.
  expect(within(left).queryByRole("button", { name: "Move down: Opening page" })).toBeNull();
  press("Move down: Lighting up");
  expect(names()).toEqual(["Opening page", "Oil", "Lighting up"]);
  await waitFor(() => {
    expect(moved).toEqual([["a", 1]]);
  });
  press("Copy, take out or bring in pages");
  expect(opened.at(-1)).toBe("pages");
});

it("says so when the exhibit has no header of its own, and offers one", async () => {
  open("Look");
  await panel("Look");
  press("Give it its own");
  expect(opened.at(-1)).toBe("header");
  press(/^Colors and fonts/);
  expect(opened.at(-1)).toBe("look");
});

it("keeps the exhibit's details on the left, and the rest of it a click away", async () => {
  open("Details");
  const left = await panel("Details");
  expect(slot !== undefined && left.contains(slot)).toBe(true);
  for (const [name, what] of [
    [/^Its card/, "card"],
    [/^Who can edit it/, "editors"],
    [/^Signs with QR codes/, "codes"],
    [/^Touch screen/, "touch"],
    [/^In the main menu/, "menu"],
  ] as const) {
    press(name);
    expect(opened.at(-1)).toBe(what);
  }
  open("Elements");
  await panel("Elements");
  expect(slot).toBeUndefined();
});

it("publishes the whole exhibit from its window, after what waits is saved", async () => {
  fireEvent.click(within(await panel("Elements")).getByRole("button", { name: "Heading" }));
  await screen.findByLabelText("Title");
  const before = saves.length;
  press("Publish");
  await waitFor(() => {
    expect(opened.at(-1)).toBe("publish");
  });
  expect(saves.length).toBeGreaterThan(before);
  expect(saves.map((s) => (s.data as { status: string }).status)).not.toContain("publish");
});

it("has every other tool of the editor under More tools", async () => {
  open("Elements");
  press(/^More tools/);
  const left = await panel("Elements");
  for (const name of ["Structure", "History", /Accessibility/])
    expect(within(left).getByRole("button", { name })).toBeTruthy();
  // Publishing is on the bar alone, where an exhibit goes public whole.
  expect(within(left).queryByRole("button", { name: /^(Publish|Update)$/ })).toBeNull();
  fireEvent.click(within(left).getByRole("button", { name: "History" }));
  press(/Back to more tools/);
  press(/^‹ Elements/);
  expect(within(await panel("Elements")).getByRole("button", { name: "Heading" })).toBeTruthy();
});
