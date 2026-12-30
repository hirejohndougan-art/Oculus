// @vitest-environment jsdom
/** A page of an exhibit in the builder: its header is the exhibit's own, never the site's (F41). */
import { act, cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { openBlueprint } from "./open";
import type { BlueprintRequest } from "./wp";
import fixture from "./tests/config.fixture.json";
import type { Plain } from "./adapter/plain";

const root = document.createElement("div");
const calls: BlueprintRequest[] = [];
const goes: string[] = [];
const plain: Partial<Plain> = {
  name: "Lamps",
  leave: "#overview",
  // Someone who may edit only the exhibit has no footer to open.
  header: "#exhibit-header",
  pages: [],
  kind: "page",
  inExhibit: true,
  menus: "#menus",
};

beforeAll(async () => {
  localStorage.clear();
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
  window.addEventListener("hashchange", () => goes.push(window.location.hash));
  document.body.append(root);
  await act(async () => {
    await openBlueprint(
      root,
      { ...fixture, canvasHtmlFor: () => "", savesItself: true, plain },
      {
        fetch: (request) => {
          calls.push(request);
          return Promise.resolve({ status: "publish", html: "", elements: [] });
        },
        media: () => Promise.resolve([]),
      },
    );
  });
});
afterEach(cleanup);

it("goes to the exhibit's header, and offers no footer that can't be opened", async () => {
  fireEvent.click(await screen.findByRole("button", { name: /^More tools/ }));
  await screen.findByRole("heading", { name: "More tools" });
  for (const name of ["Header", "Footer"])
    expect(screen.queryByRole("button", { name })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Look" }));
  await vi.waitFor(() => {
    expect(goes).toEqual(["#exhibit-header"]);
  });
  expect(calls.filter((c) => c.path.startsWith("/bpb/v1/document/"))).toEqual([]);
});
