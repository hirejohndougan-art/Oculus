// @vitest-environment jsdom
/** A page of an exhibit saves its draft by itself, and says when (S-2950). */
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { openBlueprint } from "./open";
import type { BlueprintRequest } from "./wp";
import fixture from "./tests/config.fixture.json";

const root = document.createElement("div");
const saves: BlueprintRequest[] = [];
let refuse: Error | undefined;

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
  const config = { ...fixture, canvasHtmlFor: () => "", savesItself: true };
  await act(async () => {
    await openBlueprint(root, config, {
      fetch: (request) => {
        if (request.path === "/bpb/v1/library/templates") return Promise.resolve([]);
        if (request.path === "/bpb/v1/library/blocks") return Promise.resolve([]);
        if (request.path === "/bpb/v1/save") {
          saves.push(request);
          if (refuse !== undefined) return Promise.reject(refuse);
          return Promise.resolve({ status: "publish", target: "draft", versions: {} });
        }
        return Promise.resolve({ status: "publish", html: "", elements: [] });
      },
      media: () => Promise.resolve([]),
    });
  });
});
afterEach(cleanup);

it("saves the draft a moment after a change, says when, and doesn't repeat what was refused", async () => {
  await screen.findByRole("tab", { name: "Home" });
  fireEvent.keyDown(window, { key: "i", ctrlKey: true });
  const structure = await waitFor(() => {
    const found = root.querySelector<HTMLElement>(".bpb-navigator");
    if (found === null) throw new Error("Structure is not open yet");
    return found;
  });
  fireEvent.click(within(structure).getByText("Heading"));
  const words = await screen.findByLabelText<HTMLTextAreaElement>("Title");
  expect(saves).toHaveLength(0);
  fireEvent.change(words, { target: { value: "Why we are here" } });
  expect(await screen.findByText("Saving in a moment…")).toBeTruthy();
  expect(await screen.findByText(/^Saved by itself, \d/, {}, { timeout: 4000 })).toBeTruthy();
  // Only ever the draft: visitors see nothing of it.
  expect(saves.map((s) => (s.data as { target: string }).target)).toEqual(["draft"]);
  expect(JSON.stringify(saves[0]?.data)).toContain("Why we are here");

  refuse = new Error("The page is too long.");
  fireEvent.change(words, { target: { value: "Longer" } });
  expect(await screen.findByText("Changes not saved", {}, { timeout: 4000 })).toBeTruthy();
  await new Promise((resolve) => setTimeout(resolve, 2600));
  expect(saves).toHaveLength(2);
}, 20_000);
