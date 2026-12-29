// @vitest-environment jsdom
/** Unsaved work, and the panels round the page, in the editor as opened (full review F42). */
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { openBlueprint } from "./open";
import type { BlueprintRequest } from "./wp";
import fixture from "./tests/config.fixture.json";

const root = document.createElement("div");
const KEY = `bpb-backup:${String(fixture.post.id)}:${String(fixture.user.id)}`;
const titled = (title: string) =>
  JSON.parse(JSON.stringify(fixture.elements).replace("Our mission", title)) as object[];
/** What each address answers; one not here answers with an empty page. */
const answers = new Map<string, () => Promise<unknown>>();
const calls: BlueprintRequest[] = [];
const saved = () => calls.filter((c) => c.path === "/bpb/v1/save");

beforeAll(async () => {
  const idle = { matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() };
  vi.stubGlobal("matchMedia", () => idle);
  vi.stubGlobal(
    "ResizeObserver",
    vi.fn(function () {
      return { observe: vi.fn(), unobserve: vi.fn(), disconnect: vi.fn() };
    }),
  );
  Element.prototype.scrollIntoView = vi.fn();
  document.body.append(root);
  window.localStorage.setItem(
    KEY,
    JSON.stringify({
      time: Date.now(),
      elements: titled("Typed before the power went"),
      pageSettings: {},
      title: "Home",
      base: { live: "", draft: "" },
    }),
  );
  answers.set("/bpb/v1/save", () =>
    Promise.resolve({ status: "publish", target: "draft", versions: {} }),
  );
  for (const path of ["/bpb/v1/library/templates", "/bpb/v1/library/blocks"])
    answers.set(path, () => Promise.resolve([]));
  const config = {
    ...fixture,
    canvasHtmlFor: () => "",
    savesItself: true,
    saving: { versions: { live: "", draft: "" }, savedAt: "2026-01-01T00:00:00Z" },
  };
  await act(async () => {
    await openBlueprint(root, config, {
      fetch: (request) => {
        calls.push(request);
        const [path = ""] = request.path.split("?");
        return (
          answers.get(path)?.() ?? Promise.resolve({ status: "publish", html: "", elements: [] })
        );
      },
      media: () => Promise.resolve([]),
    });
  });
});
afterAll(cleanup);

async function structure(): Promise<HTMLElement> {
  if (root.querySelector(".bpb-navigator") === null)
    fireEvent.keyDown(window, { key: "i", ctrlKey: true });
  return waitFor(() => {
    const found = root.querySelector<HTMLElement>(".bpb-navigator");
    if (found === null) throw new Error("Structure is not open yet");
    return found;
  });
}
async function type(value: string): Promise<void> {
  fireEvent.click(within(await structure()).getByText("Heading"));
  fireEvent.change(await screen.findByLabelText("Title"), { target: { value } });
}

describe("unsaved work", () => {
  it("stays offered when the page saves itself before anyone answers (S-1911)", async () => {
    expect(await screen.findByRole("region", { name: "Unsaved changes" })).toBeTruthy();
    await type("Typed today");
    await screen.findByText(/^Saved by itself, \d/, {}, { timeout: 4000 });
    const offer = screen.getByRole("region", { name: "Unsaved changes" });
    expect(offer.textContent).toContain("The page has been saved since then.");
    fireEvent.click(within(offer).getByRole("button", { name: "Restore" }));
    expect(screen.queryByRole("region", { name: "Unsaved changes" })).toBeNull();
    await type("Typed before the power went, and more");
    await screen.findByText(/^Saved by itself, \d/, {}, { timeout: 4000 });
    expect(JSON.stringify(saved().at(-1)?.data)).toContain("Typed before the power went");
  }, 15_000);

  it("says when this browser couldn't keep a copy, and never that one was saved elsewhere (S-1911)", async () => {
    const full = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("full");
    });
    answers.set("/bpb/v1/save", () => Promise.reject(new Error("Not reached.")));
    await type("Nowhere to keep this");
    const chip = await waitFor(
      () => {
        const found = root.querySelector<HTMLElement>(".bpb-savestate__auto.is-failed");
        if (found === null) throw new Error("not said yet");
        return found;
      },
      { timeout: 4000 },
    );
    expect(chip.title).toContain("couldn't keep a copy");
    full.mockRestore();
    expect(calls.some((c) => c.path.includes("autosave"))).toBe(false);
  }, 15_000);

  it("asks about a page changed elsewhere with the keyboard in the question; Escape changes nothing (S-1917)", async () => {
    answers.set("/bpb/v1/save", () =>
      Promise.reject(Object.assign(new Error("Changed."), { code: "bpb_conflict", data: {} })),
    );
    fireEvent.keyDown(window, { key: "s", ctrlKey: true });
    const asked = await screen.findByRole("alertdialog");
    expect(asked.contains(document.activeElement)).toBe(true);
    const all = within(asked).getAllByRole("button");
    all.at(-1)?.focus();
    fireEvent.keyDown(document.activeElement ?? window, { key: "Tab" });
    expect(document.activeElement).toBe(all[0]);
    fireEvent.keyDown(document.activeElement ?? window, { key: "Escape" });
    await waitFor(() => {
      expect(screen.queryByRole("alertdialog")).toBeNull();
    });
    expect(screen.getByLabelText<HTMLTextAreaElement>("Title").value).toBe("Nowhere to keep this");
  });

  it("lets a save finish before a header opens in its place (S-1913)", async () => {
    let answer: (v: object) => void = () => undefined;
    answers.set("/bpb/v1/save", () => new Promise((resolve) => (answer = resolve)));
    answers.set("/bpb/v1/document/header", () =>
      Promise.resolve({
        id: "header",
        title: "The header",
        status: "publish",
        templateType: "header",
        elements: [],
        pageSettings: {},
        saving: { versions: { live: "h1", draft: "" } },
      }),
    );
    const versions = () =>
      (window as unknown as { BPBSaveSafety: { versions(): object } }).BPBSaveSafety.versions();
    const editor = (window as unknown as { BPBEditor: { openTemplate(id: string): void } })
      .BPBEditor;
    await type("Saved on the way out");
    fireEvent.keyDown(window, { key: "s", ctrlKey: true });
    act(() => {
      editor.openTemplate("header");
    });
    await new Promise((resolve) => setTimeout(resolve, 200));
    await act(async () => {
      answer({ status: "publish", target: "draft", versions: { live: "p2", draft: "d2" } });
      await Promise.resolve();
    });
    await waitFor(
      () => {
        expect(versions()).toEqual({ live: "h1", draft: "" });
      },
      { timeout: 3000 },
    );
    answers.set("/bpb/v1/save", () => Promise.resolve({ status: "publish", target: "draft" }));
    act(() => {
      (editor as unknown as { returnToPage(): void }).returnToPage();
    });
    await waitFor(() => {
      expect(versions()).toEqual({ live: "p2", draft: "d2" });
    });
  }, 15_000);
});

describe("round the page", () => {
  it("opens a found page at its own address, and offers nothing that has none (S-1910)", async () => {
    answers.set("/wp/v2/search", () =>
      Promise.resolve([
        { id: "p2", title: "Visit us", subtype: "page", editUrl: "#visit-builder" },
        { id: "r1", title: "Visit ledger", subtype: "record", url: "record:r1" },
      ]),
    );
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    const palette = await screen.findByRole("dialog", { name: "Command palette" });
    fireEvent.change(within(palette).getByRole("combobox"), { target: { value: "visit" } });
    const page = await within(palette).findByRole("option", { name: /Visit us/ });
    expect(within(palette).queryByText("Visit ledger")).toBeNull();
    fireEvent.click(page);
    expect(window.location.hash).toBe("#visit-builder");
  });

  it("says what went wrong with the saved templates and the versions, not that there are none (S-1918)", async () => {
    answers.set("/bpb/v1/library/templates", () => Promise.reject(new Error("No answer.")));
    answers.set("/bpb/v1/revisions", () => Promise.reject(new Error("No versions came.")));
    fireEvent.keyDown(window, { key: "l", code: "KeyL", ctrlKey: true, shiftKey: true });
    const library = await screen.findByRole("dialog", { name: "Template library" });
    expect((await within(library).findByRole("alert")).textContent).toBe("No answer.");
    expect(within(library).queryByText("No saved templates yet.")).toBeNull();
    fireEvent.click(within(library).getByRole("button", { name: "Close" }));
    fireEvent.keyDown(window, { key: "h", code: "KeyH", ctrlKey: true, shiftKey: true });
    fireEvent.click(await screen.findByRole("tab", { name: "Revisions" }));
    expect((await screen.findByRole("alert")).textContent).toBe("No versions came.");
    answers.set("/bpb/v1/revisions", () => Promise.resolve([]));
    fireEvent.click(screen.getByRole("tab", { name: "Actions" }));
    fireEvent.click(screen.getByRole("tab", { name: "Revisions" }));
    expect(await screen.findByText("Revisions appear here each time you publish.")).toBeTruthy();
  });

  it("keeps a tab's commands open when the tab the mouse just opened is clicked (S-1919)", async () => {
    const tab = screen.getByRole("tab", { name: "View" });
    fireEvent.mouseEnter(tab);
    await screen.findByRole("tabpanel");
    fireEvent.click(tab);
    expect(screen.getByRole("tabpanel")).toBeTruthy();
    fireEvent.click(tab);
    expect(screen.queryByRole("tabpanel")).toBeNull();
  });

  it("drags a row of Structure with a finger only by its picture, so a finger can scroll (S-1919)", async () => {
    const list = await structure();
    const label = within(list).getByText("Heading");
    const row = label.closest(".bpb-navigator__row");
    const icon = label.parentElement?.querySelector(".bpb-ui-icon");
    if (!row || !icon) throw new Error("no row");
    const dragged = (from: Element) => {
      const at = (kind: string, target: Element | Window, y: number) =>
        fireEvent(
          target,
          Object.assign(new MouseEvent(kind, { bubbles: true, button: 0, clientY: y }), {
            pointerType: "touch",
          }),
        );
      document.elementFromPoint = () => null;
      at("pointerdown", from, 0);
      at("pointermove", window, 30);
      const now = list.classList.contains("is-dragging");
      at("pointercancel", window, 30);
      return now;
    };
    expect(dragged(label)).toBe(false);
    expect(dragged(icon)).toBe(true);
  });

  it("lists no keys for notes, which Oculus hasn't got (S-1919)", async () => {
    fireEvent.keyDown(window, { key: "?", ctrlKey: true, shiftKey: true });
    const list = await screen.findByRole("dialog", { name: "Keyboard shortcuts" });
    expect(within(list).getByText("Canvas edge: narrower or wider")).toBeTruthy();
    expect(list.textContent).not.toMatch(/note\b/i);
  });
});
