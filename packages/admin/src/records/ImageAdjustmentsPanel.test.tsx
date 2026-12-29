// @vitest-environment jsdom
// "Turn and fix the pictures" on an asset's screen (S-437c, D-430): a turn
// changes the preview (the server's rendering of the recipe, before
// saving), Save sends the whole recipe for the picture shown, "Save for
// every picture" sends it for all, "Restore" resets, and someone
// who may not adjust sees no panel. Every record is invented.
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeQueryClient } from "../App";
import { SITE_1, fakeServer } from "../testing.fixtures";
import { recipeJson } from "../photoviewer/recipes";
import { ImageAdjustmentsPanel, previewUrl } from "./ImageAdjustmentsPanel";

const ASSET = "00000000-0000-4000-8000-0000000000a6";
const F1 = "00000000-0000-4000-8000-0000000000f1";
const F2 = "00000000-0000-4000-8000-0000000000f2";
const PATH = `/api/records/${ASSET}/image-adjustments`;

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function show() {
  return render(
    <QueryClientProvider client={makeQueryClient()}>
      <ImageAdjustmentsPanel siteId={SITE_1} recordId={ASSET} />
    </QueryClientProvider>,
  );
}

const none = {
  turns: 0,
  flip: false,
  brightness: 0,
  contrast: 0,
  invert: false,
  greyscale: false,
} as const;

const view = (first: unknown = null, canAdjust = true) => ({
  recordId: ASSET,
  canAdjust,
  files: [
    { fileId: F1, mediaType: "image/jpeg", adjust: first, adjustedAt: null },
    { fileId: F2, mediaType: "image/png", adjust: null, adjustedAt: null },
  ],
});

const preview = () => screen.getByRole<HTMLImageElement>("img", { name: /Preview of the picture/ });

describe("ImageAdjustmentsPanel", () => {
  it("previews a turn, then saves the whole recipe for the picture shown", async () => {
    let saved: unknown = null;
    const sent = fakeServer({
      [`GET ${PATH}`]: () => [200, view(saved)],
      [`PUT ${PATH}`]: () => {
        saved = { ...none, turns: 2 };
        return [200, view(saved)];
      },
    });
    show();
    await screen.findByRole("heading", { name: "Turn and fix the pictures" });
    await screen.findByRole("img", { name: /Preview of the picture/ });
    expect(decodeURIComponent(preview().src)).toContain("recipe={}");
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Save" }).disabled).toBe(true);
    await userEvent.click(screen.getByRole("button", { name: "Turn upside down" }));
    await waitFor(() => {
      expect(decodeURIComponent(preview().src)).toContain('recipe={"turns":2}');
    });
    expect(screen.getByText("Preview, not saved yet.")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText(/Saved\. The picture is shown this way/)).toBeTruthy();
    const put = sent.find((s) => s.method === "PUT");
    expect(put?.body).toEqual({ fileId: F1, adjust: { turns: 2 } });
    expect(put?.headers["x-oculus-site"] ?? put?.headers["X-Oculus-Site"]).toBe(SITE_1);
    await waitFor(() => {
      expect(screen.getByText("As shown now.")).toBeTruthy();
    });
  });

  it("saves for every picture, and puts one back as uploaded", async () => {
    const sent = fakeServer({
      [`GET ${PATH}`]: [200, view({ ...none, turns: 1 })],
      [`PUT ${PATH}`]: [200, view(null)],
    });
    show();
    await screen.findByRole("button", { name: "Save for every picture" });
    await userEvent.click(screen.getByRole("checkbox", { name: "Black and white" }));
    await userEvent.click(screen.getByRole("button", { name: "Save for every picture" }));
    await screen.findByText(/Saved for every picture/);
    await userEvent.click(screen.getByRole("button", { name: "Restore" }));
    await screen.findByText(/shown as uploaded again/);
    const puts = sent.filter((s) => s.method === "PUT").map((s) => s.body);
    expect(puts).toEqual([
      { all: true, adjust: { turns: 1, greyscale: true } },
      { fileId: F1, reset: true },
    ]);
  });

  it("lets a number be typed a key at a time, and asks for the preview once it stops (S-1735)", async () => {
    const saved = { ...none, brightness: 5, levels: { black: 0, white: 255, gamma: 1 } };
    fakeServer({ [`GET ${PATH}`]: [200, view(saved)] });
    show();
    const brightness = await screen.findByRole<HTMLInputElement>("spinbutton", {
      name: /^Brightness/,
    });
    const asked = new Set<string>();
    const watch = new MutationObserver(() => {
      asked.add(decodeURIComponent(preview().src).split("recipe=")[1] ?? "");
    });
    watch.observe(document.body, { subtree: true, attributes: true, attributeFilter: ["src"] });
    // Emptied, then another number: the box isn't filled in again meanwhile.
    await userEvent.clear(brightness);
    expect(brightness.value).toBe("");
    await userEvent.type(brightness, "-30");
    expect(brightness.value).toBe("-30");
    // Below 1 a gamma starts with "0", which is under the least it takes.
    const gamma = screen.getByRole<HTMLInputElement>("spinbutton", { name: /^Gamma/ });
    await userEvent.clear(gamma);
    await userEvent.type(gamma, "0.5");
    expect(gamma.value).toBe("0.5");
    await waitFor(() => {
      expect(decodeURIComponent(preview().src)).toContain('"gamma":0.5');
    });
    expect(decodeURIComponent(preview().src)).toContain('"brightness":-30');
    // One picture for each number typed, at most, never one for each key.
    expect(asked.size).toBeLessThanOrEqual(2);
    watch.disconnect();
    // Out of its limits: leaving the box shows the number used.
    await userEvent.clear(brightness);
    await userEvent.type(brightness, "400");
    await userEvent.tab();
    expect(brightness.value).toBe("100");
  });

  it("keeps the changes, and says why, when saving and reading again both fail (S-1731)", async () => {
    let up = true;
    fakeServer({
      [`GET ${PATH}`]: () => (up ? [200, view(null)] : [401, { error: "unauthenticated" }]),
      [`PUT ${PATH}`]: () => {
        up = false;
        return [401, { error: "unauthenticated" }];
      },
    });
    show();
    await userEvent.click(await screen.findByRole("button", { name: "Turn upside down" }));
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText(/sign-in has ended/)).toBeTruthy();
    expect(screen.getByText("Preview, not saved yet.")).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Save" }).disabled).toBe(false);
  });

  it("isn't shown to someone who may not adjust", async () => {
    fakeServer({ [`GET ${PATH}`]: [200, view(null, false)] });
    const { container } = show();
    await waitFor(() => {
      expect(container.textContent).toBe("");
    });
  });

  it("names the recipe the way the server stores it", () => {
    expect(recipeJson({ ...none })).toEqual({});
    expect(
      recipeJson({ ...none, flip: true, crop: { x: 1, y: 2, width: 3, height: 4 }, contrast: 5 }),
    ).toEqual({ flip: true, crop: { x: 1, y: 2, width: 3, height: 4 }, contrast: 5 });
    // Straightening (S-437d) is sent when it is set.
    expect(recipeJson({ ...none, angle: -2.5 })).toEqual({ angle: -2.5 });
    expect(recipeJson({ ...none, angle: 0 })).toEqual({});
    expect(previewUrl(ASSET, F1, { ...none, turns: 1 })).toBe(
      `${PATH}/${F1}/preview?size=medium&recipe=${encodeURIComponent('{"turns":1}')}`,
    );
  });
});
