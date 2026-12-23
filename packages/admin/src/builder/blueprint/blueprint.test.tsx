// @vitest-environment jsdom
/**
 * Blueprint's editor in the admin (T-199b): its own tests of the pure parts,
 * run as they are, and the editor opened with a page and used.
 */
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { needsReload, openBlueprint } from "./open";
import { setBlueprintHost, sprintf, wp, type BlueprintRequest } from "./wp";
import fixture from "./tests/config.fixture.json";
import { tests as controlsMath } from "./tests/controls-math.cases";
import { tests as editorHelpers } from "./tests/editor-helpers.cases";
import { tests as historyKit } from "./tests/history-kit.cases";
import { tests as livePreview } from "./tests/live-preview.cases";
import { tests as menus } from "./tests/menus.cases";
import { tests as nested } from "./tests/nested.cases";
import { tests as structureMoves } from "./tests/structure-moves.cases";

/** The canvas's document is empty here: only the editor round it is tested. */
const config = { ...fixture, canvasHtmlFor: () => "" };

/** A pack's preset, as the adapter hands it over (S-520). */
const PRESET = {
  id: "visitor-basics/hours",
  title: "Opening hours",
  category: "Visitor basics",
  keywords: "",
  note: "Choose its picture after inserting it.",
  elements: [
    {
      id: "preset1",
      elType: "container",
      settings: {},
      elements: [
        {
          id: "preset2",
          elType: "widget",
          widgetType: "heading",
          settings: { title: "Ten to four" },
          elements: [],
        },
      ],
    },
  ],
};

type Case = readonly [name: string, run: () => unknown];

describe.each([
  ["controls-math", controlsMath],
  ["editor-helpers", editorHelpers],
  ["history-kit", historyKit],
  ["live-preview", livePreview],
  ["menus", menus],
  ["nested", nested],
  ["structure-moves", structureMoves],
] satisfies [string, readonly Case[]][])("Blueprint's own tests: %s", (_file, cases) => {
  it.each(cases.map(([name, run]) => ({ name, run })))("$name", async ({ run }) => {
    await run();
  });
});

describe("what stands in for WordPress", () => {
  it("fills in words as WordPress's sprintf does", () => {
    expect(sprintf("Edit %s", "Heading")).toBe("Edit Heading");
    expect(sprintf("%2$s of %1$d", 3.7, "one")).toBe("one of 3");
    expect(sprintf("shown at %d%%", 50)).toBe("shown at 50%");
  });

  it("reads words, plurals, the server and the picker from the host", async () => {
    const fetch = vi.fn(() => Promise.resolve({ ok: true }));
    setBlueprintHost({
      fetch,
      media: () => Promise.resolve([]),
      translate: (english) => (english === "Save draft" ? "Guardar borrador" : english),
    });
    expect(wp.i18n.__("Save draft")).toBe("Guardar borrador");
    expect(wp.i18n._n("%d note", "%d notes", 2)).toBe("%d notes");
    await expect(wp.apiFetch({ path: "/bpb/v1/save", method: "POST" })).resolves.toEqual({
      ok: true,
    });
    expect(fetch).toHaveBeenCalledWith({ path: "/bpb/v1/save", method: "POST" });
  });
});

describe("the editor, opened", () => {
  const calls: BlueprintRequest[] = [];
  const root = document.createElement("div");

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
    expect(needsReload()).toBe(false);
    await act(async () => {
      await openBlueprint(root, config, {
        fetch: (request) => {
          calls.push(request);
          if (request.path === "/bpb/v1/library/templates") return Promise.resolve([]);
          if (request.path === "/bpb/v1/library/blocks") return Promise.resolve([PRESET]);
          return Promise.resolve({ status: "publish", html: "", elements: [] });
        },
        media: () => Promise.resolve([]),
      });
    });
  });
  afterEach(cleanup);

  it("shows the toolbar's tabs, the widgets and the page's name", async () => {
    await screen.findByRole("tab", { name: "Home" });
    for (const name of ["View", "Review", "Page", "Design", "Site"]) {
      expect(screen.getByRole("tab", { name })).toBeTruthy();
    }
    expect(screen.getByRole("button", { name: "Heading" })).toBeTruthy();
    expect(screen.getAllByText("Home").length).toBeGreaterThan(1);
  });

  it("offers nothing that belongs to WordPress", async () => {
    const seen: string[] = [];
    for (const name of ["Home", "View", "Review", "Page", "Design", "Site"]) {
      fireEvent.click(screen.getByRole("tab", { name }));
      seen.push((await screen.findByRole("tabpanel")).textContent);
    }
    const words = seen.join(" ");
    expect(words).toContain("Header");
    expect(words).toContain("Footer");
    expect(words).not.toMatch(
      /WordPress|Mailchimp|Blueprint|Theme Builder|Control Panel|\bAI\b|Performance|Share/,
    );
    expect(root.innerHTML).not.toContain("wp-admin");
  });

  it("opens an element from Structure, changes it and undoes the change", async () => {
    fireEvent.keyDown(window, { key: "i", ctrlKey: true });
    const structure = await waitFor(() => {
      const found = root.querySelector<HTMLElement>(".bpb-navigator");
      if (found === null) throw new Error("Structure is not open yet");
      return found;
    });
    fireEvent.click(within(structure).getByText("Heading"));
    const words = await screen.findByLabelText<HTMLTextAreaElement>("Title");
    expect(words.value).toBe("Our mission");
    fireEvent.change(words, { target: { value: "Why we are here" } });
    expect(screen.getByLabelText<HTMLTextAreaElement>("Title").value).toBe("Why we are here");
    const [undo] = screen.getAllByRole("button", { name: /^Undo/ });
    if (undo === undefined) throw new Error("no Undo");
    fireEvent.click(undo);
    await waitFor(() => {
      expect(screen.getByLabelText<HTMLTextAreaElement>("Title").value).toBe("Our mission");
    });
  });

  it("inserts a preset of an offered pack from the Library, copied with new IDs (S-520)", async () => {
    fireEvent.click(screen.getByRole("tab", { name: "Home" }));
    fireEvent.click(await screen.findByRole("button", { name: "Library" }));
    const library = await screen.findByRole("dialog", { name: "Template library" });
    fireEvent.click(within(library).getByRole("tab", { name: "Packs" }));
    await within(library).findByRole("heading", { name: "Visitor basics" });
    const card = within(library).getByRole("button", { name: /^Opening hours/ });
    expect(card.textContent).toContain("Choose its picture after inserting it.");
    fireEvent.click(card);
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "Template library" })).toBeNull();
    });
    fireEvent.keyDown(window, { key: "s", ctrlKey: true });
    const saved = await waitFor(() => {
      const found = calls.findLast((c) => c.path === "/bpb/v1/save");
      if (found === undefined) throw new Error("not saved yet");
      return JSON.stringify(found.data);
    });
    expect(saved).toContain("Ten to four");
    expect(saved).not.toContain("preset1");
    expect(saved).not.toContain("preset2");
  });

  it("asks for the screen to be loaded again rather than opening twice", async () => {
    expect(needsReload()).toBe(true);
    await expect(
      openBlueprint(root, config, {
        fetch: () => Promise.resolve(),
        media: () => Promise.resolve([]),
      }),
    ).rejects.toThrow("already open");
  });
});
