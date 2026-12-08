// @vitest-environment jsdom
/// <reference lib="dom" />
// The item page's deep zoom (T-058d, D-163): the viewer script run on the
// item page's own markup in a DOM. It replaces the plain picture with a
// viewing area and its buttons, asks only for tiles the IIIF Image API
// answers (T-058c3, D-136), and leaves anything that isn't a service path
// on this host alone. The record and image are invented.
import { runInThisContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { iiifImageInformation, iiifImageRequest } from "@oculus/core";
import type { PublicImageService } from "./public-api.js";
import { ZOOM_SCRIPT } from "./zoom-script.js";

const RECORD = "0b0e0c4a-1111-4222-8333-444455556666";
const FILE = "1c1e1d4b-2222-4333-8444-555566667777";
const SERVICE = `/records/${RECORD}/files/${FILE}/iiif`;
const WIDTH = 1300;
const HEIGHT = 700;

function serviceOf(width: number, height: number): PublicImageService {
  const info = iiifImageInformation(`http://127.0.0.1${SERVICE}`, { width, height });
  const tile = info.tiles[0];
  if (tile === undefined) throw new Error("no tiles");
  return {
    service: SERVICE,
    width,
    height,
    tileWidth: tile.width,
    scaleFactors: [...tile.scaleFactors],
    sizes: info.sizes.map((z) => ({ width: z.width, height: z.height })),
  };
}

/**
 * A figure as the item page draws it (public-pages.ts `picturesOf`; its own
 * markup is checked in public-pages.zoom.test.ts): this file runs in a DOM,
 * where the server's modules don't load.
 */
function pageOf(image: PublicImageService): string {
  return `<figure class="zoom" data-zoom="${image.service}" data-width="${String(image.width)}"
    data-height="${String(image.height)}" data-tile="${String(image.tileWidth)}"
    data-factors="${image.scaleFactors.join(",")}">
    <img src="${SERVICE}/full/650,350/0/default.jpg" alt="An invented &lt;harbour&gt; photograph" width="650" height="350" />
    <figcaption class="muted"><a href="/records/${RECORD}/files/${FILE}" download>Download the full-size image</a></figcaption>
  </figure>`;
}

/** Puts the figure in the document and runs the viewer. */
function load(body: string): void {
  document.body.innerHTML = body;
  // As the browser would: the script's own code, run once in this window.
  runInThisContext(ZOOM_SCRIPT);
}

/** The tile requests now in the viewer, each checked against the Image API's rules. */
function tiles(width = WIDTH, height = HEIGHT): string[] {
  return [...document.querySelectorAll<HTMLImageElement>("img.zoom-tile")].map((img) => {
    const src = img.getAttribute("src") ?? "";
    expect(src.startsWith(`${SERVICE}/`)).toBe(true);
    const [region = "", size = "", rotation = "", image = ""] = src
      .slice(SERVICE.length + 1)
      .split("/");
    const [quality = "", format = ""] = image.split(".");
    const answer = iiifImageRequest({ region, size, rotation, quality, format }, { width, height });
    expect(answer.ok, src).toBe(true);
    return src;
  });
}

const button = (text: string): HTMLButtonElement | undefined =>
  [...document.querySelectorAll("button")].find((b) => b.textContent === text);

beforeEach(() => {
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue({
    width: 800,
    height: 430,
    left: 0,
    top: 0,
    right: 800,
    bottom: 430,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

describe("the deep-zoom viewer (T-058d)", () => {
  it("puts a viewing area with its buttons in place of the picture", () => {
    load(pageOf(serviceOf(WIDTH, HEIGHT)));
    const view = document.querySelector(".zoom-view");
    expect(view?.getAttribute("role")).toBe("group");
    expect(view?.getAttribute("tabindex")).toBe("0");
    expect(view?.getAttribute("aria-label")).toContain("An invented <harbour> photograph");
    expect(document.querySelector<HTMLImageElement>("figure.zoom > img")?.hidden).toBe(true);
    expect(button("Zoom in")?.disabled).toBe(false);
    expect(button("Zoom out")?.disabled).toBe(true);
    expect(document.querySelector(".zoom-status")?.textContent).toBe("Whole image");
    expect(document.querySelector(".zoom-status")?.getAttribute("aria-live")).toBe("polite");
    expect(tiles().length).toBeGreaterThan(0);
  });

  it("asks only for the tiles in view, each one the Image API answers, and stops at its most", () => {
    load(pageOf(serviceOf(WIDTH, HEIGHT)));
    expect(tiles()).toHaveLength(6);
    for (let n = 0; n < 6; n++) {
      button("Zoom in")?.click();
      tiles();
    }
    expect(button("Zoom in")?.disabled).toBe(true);
    expect(document.querySelector(".zoom-status")?.textContent).toMatch(/^Zoomed to \d+%$/);
    // Zoomed in, only the tiles in view are asked for; moving shows others, still all valid.
    const before = tiles();
    expect(before.length).toBeLessThan(6);
    const view = document.querySelector<HTMLElement>(".zoom-view");
    for (const key of ["ArrowRight", "ArrowRight", "ArrowRight", "ArrowDown", "ArrowDown"]) {
      view?.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
    }
    expect(tiles()).not.toEqual(before);
    view?.dispatchEvent(new KeyboardEvent("keydown", { key: "0", bubbles: true }));
    expect(button("Zoom out")?.disabled).toBe(true);
    expect(document.querySelector(".zoom-status")?.textContent).toBe("Whole image");
  });

  it("zooms in where it is double-clicked, and back to the whole image with Fit", () => {
    load(pageOf(serviceOf(WIDTH, HEIGHT)));
    const view = document.querySelector<HTMLElement>(".zoom-view");
    view?.dispatchEvent(new MouseEvent("dblclick", { clientX: 700, clientY: 400, bubbles: true }));
    expect(document.querySelector(".zoom-status")?.textContent).toBe("Zoomed to 200%");
    expect(view?.classList.contains("zoomed")).toBe(true);
    // The bottom-right corner was clicked, so the bottom-right tile stays in view.
    expect(tiles()).toContain(`${SERVICE}/1024,512,276,188/276,/0/default.jpg`);
    button("Fit")?.click();
    expect(document.querySelector(".zoom-status")?.textContent).toBe("Whole image");
    expect(view?.classList.contains("zoomed")).toBe(false);
  });

  it("uses coarser tiles for a large image seen whole, and never too many at once", () => {
    // A small picture underneath (200 across), so even the whole image needs tiles.
    load(pageOf(serviceOf(6000, 4000)).replace('width="650"', 'width="200"'));
    const shown = document.querySelectorAll("img.zoom-tile");
    expect(shown.length).toBeGreaterThan(0);
    expect(shown.length).toBeLessThanOrEqual(96);
    // Seen whole at 800 pixels across, a factor of 8: regions of 4,096 sent 512 wide.
    expect(tiles(6000, 4000)).toContain(`${SERVICE}/0,0,4096,4000/512,/0/default.jpg`);
  });

  it("leaves a figure alone whose service isn't a path on this host", () => {
    for (const service of [
      `https://elsewhere.invalid${SERVICE}`,
      `//elsewhere.invalid${SERVICE}`,
      `${SERVICE}/../../admin`,
      "javascript:alert(1)",
      `/Archives${SERVICE}`,
      `/a/b${SERVICE}`,
      `/-x${SERVICE}`,
    ]) {
      load(pageOf({ ...serviceOf(WIDTH, HEIGHT), service }));
      expect([service, document.querySelector(".zoom-view")]).toEqual([service, null]);
      expect(document.querySelectorAll("img.zoom-tile").length).toBe(0);
    }
  });

  it("works for a site at a path on the admin's host, with the name in front (S-181)", () => {
    const service = `/archives${SERVICE}`;
    load(pageOf({ ...serviceOf(WIDTH, HEIGHT), service }));
    expect(document.querySelector(".zoom-view")).not.toBeNull();
    const srcs = [...document.querySelectorAll<HTMLImageElement>("img.zoom-tile")].map(
      (img) => img.getAttribute("src") ?? "",
    );
    expect(srcs.length).toBeGreaterThan(0);
    for (const src of srcs) expect(src.startsWith(`${service}/`)).toBe(true);
  });

  it("hides a tile the server can't make, never showing it broken (S-181)", () => {
    load(pageOf(serviceOf(WIDTH, HEIGHT)));
    const tile = document.querySelector<HTMLImageElement>("img.zoom-tile");
    expect(tile).not.toBeNull();
    tile?.dispatchEvent(new Event("error"));
    expect(tile?.style.visibility).toBe("hidden");
  });

  it("falls back to the original file when the picture can't be made (S-181)", () => {
    const original = `${location.origin}/archives/records/${RECORD}/files/${FILE}`;
    const page = pageOf(serviceOf(WIDTH, HEIGHT)).replace(
      "<figure ",
      `<figure data-original="${original}" `,
    );
    load(page);
    const under = document.querySelector<HTMLImageElement>("img.zoom-under");
    under?.dispatchEvent(new Event("error"));
    expect(under?.getAttribute("src")).toBe(`/archives/records/${RECORD}/files/${FILE}`);
    // Once only: a second failure doesn't loop.
    under?.dispatchEvent(new Event("error"));
    expect(under?.getAttribute("src")).toBe(`/archives/records/${RECORD}/files/${FILE}`);
  });

  it("never falls back to another host's file or a path that isn't a file (S-181)", () => {
    for (const original of [
      `https://elsewhere.invalid/records/${RECORD}/files/${FILE}`,
      `/records/${RECORD}/files/${FILE}/../../../admin`,
      `/records/${RECORD}/files/${FILE}?x=1`,
      "javascript:alert(1)",
    ]) {
      load(
        pageOf(serviceOf(WIDTH, HEIGHT)).replace(
          "<figure ",
          `<figure data-original="${original}" `,
        ),
      );
      const under = document.querySelector<HTMLImageElement>("img.zoom-under");
      const before = under?.getAttribute("src");
      under?.dispatchEvent(new Event("error"));
      expect([original, under?.getAttribute("src")]).toEqual([original, before]);
    }
  });

  it("asks for no tiles while the picture underneath is sharp enough (S-181)", () => {
    // 6,000 across seen whole at 800 by 400 is 600 pixels: the 650 picture is enough.
    load(pageOf(serviceOf(6000, 4000)));
    expect(document.querySelector(".zoom-view")).not.toBeNull();
    expect(document.querySelectorAll("img.zoom-tile").length).toBe(0);
  });

  it("asks for no more tiles once one fails (S-181)", () => {
    load(pageOf(serviceOf(WIDTH, HEIGHT)));
    const first = document.querySelector<HTMLImageElement>("img.zoom-tile");
    expect(first).not.toBeNull();
    first?.dispatchEvent(new Event("error"));
    button("Zoom in")?.click();
    expect(document.querySelectorAll("img.zoom-tile").length).toBe(0);
    // Zooming still works on the picture underneath.
    expect(document.querySelector(".zoom-status")?.textContent).toMatch(/^Zoomed to \d+%$/);
  });

  it("asks for the original again, twice at most, when it fails too (S-181)", () => {
    vi.useFakeTimers();
    try {
      const original = `/records/${RECORD}/files/${FILE}`;
      load(
        pageOf(serviceOf(WIDTH, HEIGHT)).replace(
          "<figure ",
          `<figure data-original="${original}" `,
        ),
      );
      const under = document.querySelector<HTMLImageElement>("img.zoom-under");
      under?.dispatchEvent(new Event("error"));
      expect(under?.getAttribute("src")).toBe(original);
      under?.dispatchEvent(new Event("error"));
      vi.advanceTimersByTime(1600);
      expect(under?.getAttribute("src")).toBe(`${original}?try=1`);
      under?.dispatchEvent(new Event("error"));
      vi.advanceTimersByTime(3100);
      expect(under?.getAttribute("src")).toBe(`${original}?try=2`);
      under?.dispatchEvent(new Event("error"));
      vi.advanceTimersByTime(10_000);
      expect(under?.getAttribute("src")).toBe(`${original}?try=2`);
    } finally {
      vi.useRealTimers();
    }
  });

  it("asks for no tiles over a picture that is the original file (S-185)", () => {
    // A small picture attribute, which would otherwise need tiles at once.
    load(
      pageOf(serviceOf(6000, 4000))
        .replace("<figure ", '<figure data-direct="1" ')
        .replace('width="650"', 'width="200"'),
    );
    button("Zoom in")?.click();
    button("Zoom in")?.click();
    expect(document.querySelectorAll("img.zoom-tile").length).toBe(0);
  });
});

describe("several pictures in one viewer (John, 2026-12-07)", () => {
  function gallery(count: number): string {
    const image = serviceOf(WIDTH, HEIGHT);
    const figures = Array.from({ length: count }, () => pageOf(image)).join("");
    const picks = Array.from(
      { length: count },
      (_, n) =>
        `<li><button type="button" data-show="${String(n)}" aria-label="Show image ${String(n + 1)} of ${String(count)}"><img src="${SERVICE}/full/100,54/0/default.jpg" data-original="/records/${RECORD}/files/${FILE}" alt="" /></button></li>`,
    ).join("");
    return `<section class="item-images" aria-label="Images" data-gallery>${figures}
      <div class="gallery-pager" hidden><div class="gallery-steps">
        <button type="button" data-step="-1">Previous image</button>
        <span class="gallery-status" aria-live="polite">Image 1 of ${String(count)}</span>
        <button type="button" data-step="1">Next image</button></div>
        <ul class="gallery-thumbs">${picks}</ul></div></section>`;
  }
  const shown = () =>
    [...document.querySelectorAll<HTMLElement>("figure.zoom")].map((f) => !f.hidden);
  const status = () => document.querySelector(".gallery-status")?.textContent;
  const button = (name: string) =>
    [...document.querySelectorAll<HTMLButtonElement>("button")].find(
      (b) => b.textContent === name || b.getAttribute("aria-label") === name,
    );

  it("shows one picture at a time, flipped with Previous, Next and the small pictures", () => {
    load(gallery(3));
    expect(document.querySelector<HTMLElement>(".gallery-pager")?.hidden).toBe(false);
    expect(shown()).toEqual([true, false, false]);
    button("Next image")?.click();
    expect(shown()).toEqual([false, true, false]);
    expect(status()).toBe("Image 2 of 3");
    button("Previous image")?.click();
    button("Previous image")?.click();
    expect(shown()).toEqual([false, false, true]);
    button("Show image 1 of 3")?.click();
    expect(shown()).toEqual([true, false, false]);
    expect(button("Show image 1 of 3")?.getAttribute("aria-current")).toBe("true");
    expect(button("Show image 3 of 3")?.getAttribute("aria-current")).toBe("false");
  });

  it("leaves a single picture alone", () => {
    load(pageOf(serviceOf(WIDTH, HEIGHT)));
    expect(document.querySelector(".gallery-pager")).toBeNull();
    expect(shown()).toEqual([true]);
  });
});
