// @vitest-environment jsdom
/// <reference lib="dom" />
// The item page's deep zoom (T-058d, D-163; S-429): the viewer script run on
// the item page's own markup in a DOM. The plain picture is on the page
// first; Zoom builds a viewing area and swaps it in only once its own
// picture has loaded (and gives the reason and leaves the plain picture if
// it can't), asks only for tiles the IIIF Image API answers (T-058c3,
// D-136), and leaves anything that isn't a service path on this host alone.
// The record and image are invented.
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
    <div class="zoom-stage">
    <img class="zoom-picture" src="${SERVICE}/full/650,350/0/default.jpg" alt="An invented &lt;harbour&gt; photograph" width="650" height="350" />
    <span class="pic-actions"><button type="button" class="pic-btn" data-zoom-open hidden aria-label="Zoom"></button>
    <a class="pic-btn" href="/records/${RECORD}/files/${FILE}" download aria-label="Download the full-size image"></a></span>
    </div>
  </figure>`;
}

/** Puts the figure in the document and runs the viewer. */
function load(body: string): void {
  document.body.innerHTML = body;
  // As the browser would: the script's own code, run once in this window.
  runInThisContext(ZOOM_SCRIPT);
}

/** Zoom pressed: the viewer's own picture is asked for, not yet loaded. */
function press(): void {
  document.querySelector<HTMLButtonElement>("[data-zoom-open]")?.click();
}

/** Zoom pressed and the viewer's own picture loaded: the view is shown and drawn. */
function open(): void {
  press();
  document.querySelector(".zoom-under")?.dispatchEvent(new Event("load"));
}

/** The tile requests now in the viewer, each checked against the Image API's rules. */
function tiles(width = WIDTH, height = HEIGHT): string[] {
  return [...document.querySelectorAll<HTMLImageElement>("img.zoom-tile")].map((img) => {
    const src = img.getAttribute("data-src") ?? "";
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

const button = (name: string): HTMLButtonElement | undefined =>
  [...document.querySelectorAll("button")].find(
    (b) => b.textContent === name || b.getAttribute("aria-label") === name,
  );
const FIT = "Fit the whole image";
const status = () => document.querySelector(".zoom-status")?.textContent;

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

describe("the deep-zoom viewer (T-058d, S-429)", () => {
  it("leaves the plain picture alone and only offers Zoom until it is pressed", () => {
    load(pageOf(serviceOf(WIDTH, HEIGHT)));
    expect(document.querySelector(".zoom-view")).toBeNull();
    expect(document.querySelector<HTMLImageElement>("img.zoom-picture")?.hidden).toBe(false);
    expect(document.querySelector<HTMLButtonElement>("[data-zoom-open]")?.hidden).toBe(false);
    expect(document.querySelectorAll("img.zoom-tile").length).toBe(0);
  });

  it("opens at a click on the picture itself, as its button does (S-3620)", () => {
    load(pageOf(serviceOf(WIDTH, HEIGHT)));
    expect(document.querySelector(".zoom-stage")?.classList.contains("opens")).toBe(true);
    const picture = document.querySelector<HTMLImageElement>("img.zoom-picture");
    // With Ctrl it is the browser's own.
    picture?.dispatchEvent(new MouseEvent("click", { bubbles: true, ctrlKey: true }));
    expect(document.querySelector(".zoom-under")).toBeNull();
    picture?.click();
    open();
    expect(document.querySelector(".zoom-stage")?.classList.contains("zooming")).toBe(true);
  });

  it("swaps a viewing area in for the picture only once its own picture has loaded", () => {
    load(pageOf(serviceOf(WIDTH, HEIGHT)));
    press();
    // Asked for, not yet drawn: the plain picture is still what shows.
    expect(document.querySelector(".zoom-stage")?.classList.contains("zooming")).toBe(false);
    open();
    const view = document.querySelector(".zoom-view");
    expect(document.querySelector(".zoom-stage")?.classList.contains("zooming")).toBe(true);
    expect(view?.getAttribute("role")).toBe("group");
    expect(view?.getAttribute("tabindex")).toBe("0");
    expect(view?.getAttribute("aria-label")).toContain("An invented <harbour> photograph");
    expect(button("Zoom in")?.disabled).toBe(false);
    expect(button("Zoom out")?.disabled).toBe(true);
    expect(button(FIT)?.disabled).toBe(true);
    expect(button("Close the zoom view")).toBeDefined();
    expect(status()).toBe("Zoomed to 100%");
    expect(document.querySelector(".zoom-status")?.getAttribute("aria-live")).toBe("polite");
    expect(tiles().length).toBeGreaterThan(0);
  });

  it("keeps the plain picture, takes Zoom away and says why when its picture can't be made", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    load(pageOf(serviceOf(WIDTH, HEIGHT)));
    press();
    // No original file to fall back to: the picture is given up.
    document.querySelector(".zoom-under")?.dispatchEvent(new Event("error"));
    const stage = document.querySelector(".zoom-stage");
    expect(stage?.classList.contains("zooming")).toBe(false);
    expect(stage?.getAttribute("data-zoom-failed")).toBe("picture-failed");
    expect(document.querySelector(".zoom-view")).toBeNull();
    expect(document.querySelector<HTMLImageElement>("img.zoom-picture")?.hidden).toBe(false);
    expect(document.querySelector<HTMLButtonElement>("[data-zoom-open]")?.hidden).toBe(true);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("picture-failed"));
  });

  it("keeps the plain picture when the viewing area has no size (nothing drawn)", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    load(pageOf(serviceOf(WIDTH, HEIGHT)));
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue({
      width: 0,
      height: 0,
      left: 0,
      top: 0,
      right: 0,
      bottom: 0,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });
    open();
    const stage = document.querySelector(".zoom-stage");
    expect(stage?.classList.contains("zooming")).toBe(false);
    expect(stage?.getAttribute("data-zoom-failed")).toBe("view-has-no-size");
    expect(document.querySelector<HTMLImageElement>("img.zoom-picture")?.hidden).toBe(false);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("view-has-no-size"));
  });

  it("goes back to the plain picture with Close or Escape, and zooms again on request", () => {
    load(pageOf(serviceOf(WIDTH, HEIGHT)));
    open();
    const stage = document.querySelector(".zoom-stage");
    button("Close the zoom view")?.click();
    expect(stage?.classList.contains("zooming")).toBe(false);
    press();
    expect(stage?.classList.contains("zooming")).toBe(true);
    document
      .querySelector(".zoom-view")
      ?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(stage?.classList.contains("zooming")).toBe(false);
  });

  it("takes its words from the page, so any language works", () => {
    load(
      `<section class="item-images" data-w-zoom-in="Acercar" data-w-zoomed="Ampliada al {percent}%" data-w-help="{title}. Ayuda.">${pageOf(serviceOf(WIDTH, HEIGHT))}</section>`,
    );
    open();
    expect(button("Acercar")).toBeDefined();
    expect(status()).toBe("Ampliada al 100%");
    expect(document.querySelector(".zoom-view")?.getAttribute("aria-label")).toBe(
      "An invented <harbour> photograph. Ayuda.",
    );
  });

  it("asks only for the tiles in view, each one the Image API answers, and stops at its most", () => {
    load(pageOf(serviceOf(WIDTH, HEIGHT)));
    open();
    expect(tiles()).toHaveLength(6);
    for (let n = 0; n < 6; n++) {
      button("Zoom in")?.click();
      tiles();
    }
    expect(button("Zoom in")?.disabled).toBe(true);
    expect(status()).toMatch(/^Zoomed to \d+%$/);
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
    expect(status()).toBe("Zoomed to 100%");
  });

  it("zooms in where it is double-clicked, and back to the whole image with Fit", () => {
    load(pageOf(serviceOf(WIDTH, HEIGHT)));
    open();
    const view = document.querySelector<HTMLElement>(".zoom-view");
    view?.dispatchEvent(new MouseEvent("dblclick", { clientX: 700, clientY: 400, bubbles: true }));
    expect(status()).toBe("Zoomed to 200%");
    expect(view?.classList.contains("zoomed")).toBe(true);
    // The bottom-right corner was clicked, so the bottom-right tile stays in view.
    expect(tiles()).toContain(`${SERVICE}/1024,512,276,188/276,/0/default.jpg`);
    button(FIT)?.click();
    expect(status()).toBe("Zoomed to 100%");
    expect(view?.classList.contains("zoomed")).toBe(false);
  });

  it("uses coarser tiles for a large image seen whole, and never too many at once", () => {
    // A small picture underneath (200 across), so even the whole image needs tiles.
    load(pageOf(serviceOf(6000, 4000)).replace('width="650"', 'width="200"'));
    open();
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
      // No Zoom is offered, and nothing is built or asked for.
      expect([
        service,
        document.querySelector<HTMLButtonElement>("[data-zoom-open]")?.hidden,
        document.querySelector(".zoom-view"),
      ]).toEqual([service, true, null]);
      expect(document.querySelectorAll("img.zoom-tile").length).toBe(0);
    }
  });

  it("works for a site at a path on the admin's host, with the name in front (S-181)", () => {
    const service = `/archives${SERVICE}`;
    load(pageOf({ ...serviceOf(WIDTH, HEIGHT), service }));
    open();
    expect(document.querySelector(".zoom-view")).not.toBeNull();
    const srcs = [...document.querySelectorAll<HTMLImageElement>("img.zoom-tile")].map(
      (img) => img.getAttribute("data-src") ?? "",
    );
    expect(srcs.length).toBeGreaterThan(0);
    for (const src of srcs) expect(src.startsWith(`${service}/`)).toBe(true);
  });
  it("works on an exhibit's touch screen, under its address (T-207q)", () => {
    const service = `/archives/exhibits/trains/touch${SERVICE}`;
    load(pageOf({ ...serviceOf(WIDTH, HEIGHT), service }));
    open();
    expect(document.querySelector(".zoom-view")).not.toBeNull();
    const srcs = [...document.querySelectorAll<HTMLImageElement>("img.zoom-tile")].map(
      (img) => img.getAttribute("data-src") ?? "",
    );
    expect(srcs.length).toBeGreaterThan(0);
    for (const src of srcs) expect(src.startsWith(`${service}/`)).toBe(true);
  });

  it("hides a tile the server can't make, never showing it broken (S-181)", () => {
    load(pageOf(serviceOf(WIDTH, HEIGHT)));
    open();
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
    press();
    const under = document.querySelector<HTMLImageElement>("img.zoom-under");
    under?.dispatchEvent(new Event("error"));
    expect(under?.getAttribute("src")).toBe(`/archives/records/${RECORD}/files/${FILE}`);
    // The original loads: the view is shown over the plain picture.
    under?.dispatchEvent(new Event("load"));
    expect(document.querySelector(".zoom-stage")?.classList.contains("zooming")).toBe(true);
  });

  it("never falls back to another host's file or a path that isn't a file (S-181)", () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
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
      press();
      const under = document.querySelector<HTMLImageElement>("img.zoom-under");
      const before = under?.getAttribute("src");
      under?.dispatchEvent(new Event("error"));
      expect([original, under?.getAttribute("src")]).toEqual([original, before]);
    }
  });

  it("asks for no tiles while the picture underneath is sharp enough (S-181)", () => {
    // 6,000 across seen whole at 800 by 400 is 600 pixels: the 650 picture is enough.
    load(pageOf(serviceOf(6000, 4000)));
    open();
    expect(document.querySelector(".zoom-view")).not.toBeNull();
    expect(document.querySelectorAll("img.zoom-tile").length).toBe(0);
  });

  /** The tiles asked for and not yet answered. */
  const asked = () => [...document.querySelectorAll<HTMLImageElement>("img.zoom-tile[src]")];

  it("asks for three tiles at a time, the middle first, and the next as each comes (S-3820)", () => {
    load(pageOf(serviceOf(WIDTH, HEIGHT)));
    open();
    expect(tiles()).toHaveLength(6);
    const first = asked();
    expect(first).toHaveLength(3);
    // 1,300 by 700: the middle column's two are nearer the middle than any other.
    expect(first.map((t) => t.getAttribute("src"))).toContain(
      `${SERVICE}/512,0,512,512/512,/0/default.jpg`,
    );
    first[0]?.dispatchEvent(new Event("load"));
    expect(asked()).toHaveLength(4);
    first[1]?.dispatchEvent(new Event("load"));
    first[2]?.dispatchEvent(new Event("load"));
    expect(asked()).toHaveLength(6);
  });

  it("asks again for a tile refused, and zooming goes on (S-3820)", () => {
    vi.useFakeTimers();
    try {
      load(pageOf(serviceOf(WIDTH, HEIGHT)));
      open();
      const [refused, second, third] = asked();
      refused?.dispatchEvent(new Event("error"));
      expect(refused?.style.visibility).toBe("hidden");
      // Another has its turn meanwhile.
      expect(asked()).toHaveLength(4);
      second?.dispatchEvent(new Event("load"));
      third?.dispatchEvent(new Event("load"));
      const again = vi.fn();
      if (refused !== undefined) {
        Object.defineProperty(refused, "src", { configurable: true, set: again });
      }
      for (const tile of asked().slice(3)) tile.dispatchEvent(new Event("load"));
      vi.advanceTimersByTime(2000);
      expect(again).toHaveBeenCalledExactlyOnceWith(refused?.getAttribute("data-src"));
      refused?.dispatchEvent(new Event("load"));
      expect(refused?.style.visibility).toBe("");
      button("Zoom in")?.click();
      expect(document.querySelectorAll("img.zoom-tile").length).toBeGreaterThan(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("asks for no more tiles once one fails every try and none has come (S-181)", () => {
    vi.useFakeTimers();
    try {
      load(pageOf(serviceOf(WIDTH, HEIGHT)));
      open();
      const first = asked()[0];
      for (const wait of [2000, 6000]) {
        for (const tile of asked()) tile.dispatchEvent(new Event("error"));
        vi.advanceTimersByTime(wait);
      }
      first?.dispatchEvent(new Event("error"));
      button("Zoom in")?.click();
      expect(document.querySelectorAll("img.zoom-tile").length).toBe(0);
      // Zooming still works on the picture underneath.
      expect(status()).toMatch(/^Zoomed to \d+%$/);
    } finally {
      vi.useRealTimers();
    }
  });

  it("asks for the original again, twice at most, when it fails too (S-181)", () => {
    vi.useFakeTimers();
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      const original = `/records/${RECORD}/files/${FILE}`;
      load(
        pageOf(serviceOf(WIDTH, HEIGHT)).replace(
          "<figure ",
          `<figure data-original="${original}" `,
        ),
      );
      press();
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
      // Then it is given up, and the plain picture stays.
      expect(document.querySelector(".zoom-stage")?.getAttribute("data-zoom-failed")).toBe(
        "picture-failed",
      );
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
    open();
    button("Zoom in")?.click();
    button("Zoom in")?.click();
    expect(document.querySelectorAll("img.zoom-tile").length).toBe(0);
  });
});

function gallery(count: number): string {
  const image = serviceOf(WIDTH, HEIGHT);
  const figures = Array.from({ length: count }, (_, n) =>
    pageOf(image)
      .replace("<figure ", `<figure id="item-image-${String(n + 1)}" `)
      .replace(
        '<span class="pic-actions">',
        `<a class="pic-btn" href="#item-image-${String(((n + count - 1) % count) + 1)}" data-step="-1" aria-label="Previous image"></a><a class="pic-btn" href="#item-image-${String(((n + 1) % count) + 1)}" data-step="1" aria-label="Next image"></a><span class="pic-actions">`,
      ),
  ).join("");
  const picks = Array.from(
    { length: count },
    (_, n) =>
      `<li><button type="button" data-show="${String(n)}" aria-label="Show image ${String(n + 1)} of ${String(count)}"><img src="${SERVICE}/full/100,54/0/default.jpg" data-original="/records/${RECORD}/files/${FILE}" alt="" /></button></li>`,
  ).join("");
  return `<section class="item-images" aria-label="Images" data-gallery>${figures}
    <div class="gallery-pager" hidden><span class="visually-hidden gallery-status" aria-live="polite">Image 1 of ${String(count)}</span>
      <ul class="gallery-thumbs">${picks}</ul></div></section>`;
}

describe("several pictures in one viewer (John, 2026-12-07)", () => {
  const shown = () =>
    [...document.querySelectorAll<HTMLElement>("figure.zoom")].map((f) => !f.hidden);
  const galleryStatus = () => document.querySelector(".gallery-status")?.textContent;
  const control = (name: string) =>
    [...document.querySelectorAll<HTMLElement>("figure.zoom:not([hidden]) a, button")].find(
      (b) => b.textContent === name || b.getAttribute("aria-label") === name,
    );

  it("shows one picture at a time, flipped with Previous, Next and the small pictures", () => {
    load(gallery(3));
    expect(document.querySelector<HTMLElement>(".gallery-pager")?.hidden).toBe(false);
    expect(shown()).toEqual([true, false, false]);
    control("Next image")?.click();
    expect(shown()).toEqual([false, true, false]);
    expect(galleryStatus()).toBe("Image 2 of 3");
    control("Previous image")?.click();
    control("Previous image")?.click();
    expect(shown()).toEqual([false, false, true]);
    control("Show image 1 of 3")?.click();
    expect(shown()).toEqual([true, false, false]);
    expect(control("Show image 1 of 3")?.getAttribute("aria-current")).toBe("true");
    expect(control("Show image 3 of 3")?.getAttribute("aria-current")).toBe("false");
  });

  it("keeps the keyboard on the same arrow after flipping, and leaves zoom behind", () => {
    load(gallery(2));
    open();
    const first = document.querySelector("#item-image-1 .zoom-stage");
    expect(first?.classList.contains("zooming")).toBe(true);
    const next = document.querySelector<HTMLAnchorElement>('#item-image-1 a[data-step="1"]');
    next?.click();
    expect(shown()).toEqual([false, true]);
    expect(document.activeElement).toBe(document.querySelector('#item-image-2 a[data-step="1"]'));
    expect(first?.classList.contains("zooming")).toBe(false);
  });

  it("leaves a single picture alone", () => {
    load(pageOf(serviceOf(WIDTH, HEIGHT)));
    expect(document.querySelector(".gallery-pager")).toBeNull();
    expect(shown()).toEqual([true]);
  });
});

describe("the larger picture over the page (S-625)", () => {
  // jsdom has the element but not the modal part a browser gives it.
  const proto = HTMLDialogElement.prototype;
  beforeEach(() => {
    proto.showModal = function () {
      this.setAttribute("open", "");
    };
    proto.close = function () {
      if (!this.hasAttribute("open")) return;
      this.removeAttribute("open");
      this.dispatchEvent(new Event("close"));
    };
  });
  afterEach(() => {
    Reflect.deleteProperty(proto, "showModal");
    Reflect.deleteProperty(proto, "close");
  });
  const dialog = () => document.querySelector<HTMLDialogElement>("dialog.zoom-overlay");
  const isOpen = () => dialog()?.hasAttribute("open") === true;
  const count = () => document.querySelector(".overlay-count")?.textContent;
  const inside = (name: string) =>
    [...(dialog()?.querySelectorAll("button") ?? [])].find(
      (b) => b.getAttribute("aria-label") === name,
    );

  /** The larger pictures asked for while `act` runs, not yet loaded nor in the page. */
  function asked(act: () => void): HTMLImageElement[] {
    const appended = vi.spyOn(Node.prototype, "appendChild");
    act();
    const nodes = appended.mock.calls.map(([node]) => node);
    appended.mockRestore();
    return nodes.filter(
      (n): n is HTMLImageElement => n instanceof HTMLImageElement && n.className === "zoom-under",
    );
  }
  /** Zoom pressed on the first picture, and its larger picture loaded. */
  function larger(): void {
    asked(press)[0]?.dispatchEvent(new Event("load"));
  }

  it("opens once its picture has loaded, zooms inside, and leaves the page's picture alone", () => {
    load(pageOf(serviceOf(WIDTH, HEIGHT)));
    const [under] = asked(press);
    expect(dialog()).toBeNull();
    under?.dispatchEvent(new Event("load"));
    expect(isOpen()).toBe(true);
    expect(dialog()?.getAttribute("aria-label")).toBe("Larger picture");
    expect(dialog()?.querySelector(".zoom-view")).toBe(document.activeElement);
    expect(document.querySelector(".zoom-stage")?.classList.contains("zooming")).toBe(false);
    inside("Zoom in")?.click();
    expect(status()).toBe("Zoomed to 200%");
    expect(tiles().length).toBeGreaterThan(0);
    // One picture: nothing to step to, and one Close.
    expect(inside("Next image")).toBeUndefined();
    expect(count()).toBeUndefined();
    expect(inside("Close the zoom view")).toBeUndefined();
  });

  it("closes with its button, Escape or a click outside, back to the Zoom button", () => {
    load(pageOf(serviceOf(WIDTH, HEIGHT)));
    const opener = document.querySelector("[data-zoom-open]");
    larger();
    inside("Close the larger picture")?.click();
    expect(isOpen()).toBe(false);
    expect(document.activeElement).toBe(opener);
    press();
    expect(isOpen()).toBe(true);
    document
      .querySelector(".zoom-view")
      ?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(isOpen()).toBe(false);
    press();
    // Pressed on the picture and let go outside: a drag, not a click outside.
    document
      .querySelector(".zoom-view")
      ?.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    dialog()?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(isOpen()).toBe(true);
    dialog()?.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    dialog()?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(isOpen()).toBe(false);
    expect(document.activeElement).toBe(opener);
  });

  it("goes to the next and previous picture inside it, the page's pictures with it", () => {
    load(gallery(3));
    larger();
    expect(count()).toBe("Image 1 of 3");
    expect(dialog()?.querySelectorAll(".story-thumbs button").length).toBe(3);
    const [second] = asked(() => inside("Next image")?.click());
    // Still the first until the second has loaded.
    expect(count()).toBe("Image 1 of 3");
    second?.dispatchEvent(new Event("load"));
    expect(count()).toBe("Image 2 of 3");
    expect(document.querySelectorAll(".zoom-overlay .zoom-view").length).toBe(1);
    inside("Previous image")?.click();
    expect(count()).toBe("Image 1 of 3");
    const [third] = asked(() => inside("Previous image")?.click());
    third?.dispatchEvent(new Event("load"));
    expect(count()).toBe("Image 3 of 3");
    inside("Close the larger picture")?.click();
    // The page shows the picture last looked at, with the keyboard on its Zoom button.
    expect(document.querySelector<HTMLElement>("#item-image-3")?.hidden).toBe(false);
    expect(document.activeElement).toBe(document.querySelector("#item-image-3 [data-zoom-open]"));
  });

  it("never shows a picture that finishes loading after another was asked for, or after closing", () => {
    load(gallery(3));
    larger();
    const [second] = asked(() => inside("Next image")?.click());
    const [third] = asked(() => inside("Next image")?.click());
    third?.dispatchEvent(new Event("load"));
    second?.dispatchEvent(new Event("load"));
    expect(count()).toBe("Image 3 of 3");
    dialog()?.close();
    load(gallery(2));
    larger();
    const [late] = asked(() => inside("Next image")?.click());
    dialog()?.close();
    late?.dispatchEvent(new Event("load"));
    expect(isOpen()).toBe(false);
  });

  it("shows the plain picture for one whose zoom fails on the way", () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    load(gallery(2));
    larger();
    const [second] = asked(() => inside("Next image")?.click());
    second?.dispatchEvent(new Event("error"));
    expect(count()).toBe("Image 2 of 2");
    expect(document.querySelector(".zoom-overlay img.overlay-plain")?.getAttribute("alt")).toBe(
      "An invented <harbour> photograph",
    );
    expect(document.activeElement).toBe(inside("Close the larger picture"));
  });

  it("shows an exhibit's photo with its story, and asks for the next by button, picture, key or swipe (S-2740)", () => {
    load(pageOf(serviceOf(WIDTH, HEIGHT)));
    const go = vi.fn();
    Object.assign(document.querySelector("figure.zoom") ?? {}, {
      story: {
        ...{ title: "The depot", text: "In 1909.", link: { href: "/records/x", text: "Source" } },
        ...{ thumbs: ["/a.png", "/b.png"], at: () => 0, go },
      },
    });
    larger();
    expect(dialog()?.querySelector(".story-words")?.textContent).toContain(
      "The depotIn 1909.Source",
    );
    expect(dialog()?.querySelector(".overlay-count")?.textContent).toBe("Image 1 of 2");
    expect(dialog()?.querySelector(".zoom-percent")?.textContent).toBe("100%");
    dialog()?.querySelector<HTMLButtonElement>(".story-next")?.click();
    inside("Show image 2 of 2")?.click();
    const view = dialog()?.querySelector(".zoom-view");
    view?.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
    expect(go.mock.calls).toEqual([[1], [1], [1]]);
    // Zoomed in, the arrows move the photo instead.
    inside("Zoom in")?.click();
    view?.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
    expect(go).toHaveBeenCalledTimes(3);
  });

  const under = () => document.querySelector<HTMLElement>(".zoom-overlay .zoom-under");
  const turned = () =>
    document
      .querySelector<HTMLElement>(".zoom-overlay .zoom-turn")
      ?.style.transform.replaceAll(" ", "");
  const press2 = (name: string) => {
    [...(dialog()?.querySelectorAll<HTMLButtonElement>(".story-turn button") ?? [])]
      .find((b) => b.textContent === name)
      ?.click();
  };
  const tilt = (degrees: number) => {
    const hand = dialog()?.querySelector<HTMLInputElement>(".turn-hand input");
    if (!hand) throw new Error("no slider");
    hand.value = String(degrees);
    hand.dispatchEvent(new Event("input"));
  };

  it("turns, flips and tilts a photo to look, whole each way, and restores it (S-2790)", () => {
    load(pageOf(serviceOf(WIDTH, HEIGHT)));
    larger();
    expect(turned()).toBe("");
    const wide = parseFloat(under()?.style.width ?? "");
    press2("Turn right");
    expect(turned()).toBe("matrix(0,1,-1,0,0,0)");
    // Standing on its side it is drawn smaller, so all of it is still seen.
    expect(parseFloat(under()?.style.width ?? "")).toBeLessThan(wide);
    expect(dialog()?.querySelector(".zoom-percent")?.textContent).toBe("100%");
    press2("Turn left");
    expect(turned()).toBe("");
    press2("Flip");
    expect(turned()).toBe("matrix(-1,0,0,1,0,0)");
    tilt(30);
    expect(turned()).toMatch(/^matrix\(-0\.86602\d,-0\.5,-0\.5,0\.86602\d,0,0\)$/);
    expect(dialog()?.querySelector(".turn-hand span")?.textContent).toBe("30 degrees");
    // Flipped as it is seen: the tilt goes the other way with it.
    press2("Flip");
    expect(dialog()?.querySelector<HTMLInputElement>(".turn-hand input")?.value).toBe("-30");
    press2("Restore");
    expect(turned()).toBe("");
    expect(dialog()?.querySelector<HTMLInputElement>(".turn-hand input")?.value).toBe("0");
    expect(parseFloat(under()?.style.width ?? "")).toBeCloseTo(wide, 3);
  });

  it("asks for the tiles under what is seen, and follows the finger, when it is turned (S-2790)", () => {
    load(pageOf(serviceOf(WIDTH, HEIGHT)));
    larger();
    press2("Turn right");
    inside("Zoom in")?.click();
    inside("Zoom in")?.click();
    expect(tiles().length).toBeGreaterThan(0);
    for (const src of tiles()) {
      expect(src).toMatch(/\/iiif\/\d+,\d+,\d+,\d+\/\d+,\/0\/default\.jpg$/);
    }
    const view = dialog()?.querySelector(".zoom-view");
    const left = parseFloat(under()?.style.left ?? "");
    const top = parseFloat(under()?.style.top ?? "");
    // Dragged down the screen: along the photo's own width, a quarter turn round.
    const at = (type: string, y: number) =>
      view?.dispatchEvent(
        Object.assign(new MouseEvent(type, { clientX: 200, clientY: y, bubbles: true }), {
          pointerId: 1,
        }),
      );
    at("pointerdown", 100);
    at("pointermove", 110);
    at("pointerup", 110);
    expect(parseFloat(under()?.style.left ?? "") - left).toBeCloseTo(10, 3);
    expect(parseFloat(under()?.style.top ?? "")).toBeCloseTo(top, 3);
  });

  it("brings each photo up as it is kept, however the last was turned (S-2790)", () => {
    load(gallery(2));
    larger();
    press2("Turn right");
    const [second] = asked(() => inside("Next image")?.click());
    second?.dispatchEvent(new Event("load"));
    expect(turned()).toBe("");
    inside("Previous image")?.click();
    expect(turned()).toBe("");
  });

  it("turns a picture drawn with a recipe too, and sends nothing (S-2790)", () => {
    const sent = vi.fn();
    vi.stubGlobal("fetch", sent);
    load(`<figure class="zoom" data-drawn="1"><div class="zoom-stage">
      <svg class="zoom-picture drawn-picture" role="img" aria-label="An invented view" viewBox="0 0 4 3">
        <image href="/x"></image></svg></div>
      <button type="button" data-zoom-open hidden aria-label="Zoom"></button></figure>`);
    press();
    press2("Turn right");
    const plain = document.querySelector<HTMLElement>(".zoom-overlay .overlay-plain");
    expect(plain?.style.transform).toMatch(/^matrix\(0,/);
    press2("Restore");
    expect(plain?.style.transform).toBe("");
    expect(sent).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("shows a picture drawn with a recipe larger, its filter its own", () => {
    load(`<figure class="zoom" data-drawn="1"><div class="zoom-stage">
      <svg class="zoom-picture drawn-picture" role="img" aria-label="An invented view" viewBox="0 0 4 3">
        <filter id="drawn-1"></filter><image href="/x" filter="url(#drawn-1)"></image></svg></div>
      <button type="button" data-zoom-open hidden aria-label="Zoom"></button></figure>`);
    expect(document.querySelector<HTMLButtonElement>("[data-zoom-open]")?.hidden).toBe(false);
    press();
    expect(isOpen()).toBe(true);
    const copy = dialog()?.querySelector("svg.overlay-plain");
    expect(copy?.getAttribute("aria-label")).toBe("An invented view");
    expect(copy?.querySelector("filter")?.id).toBe("drawn-1-larger");
    expect(copy?.querySelector("image")?.getAttribute("filter")).toBe("url(#drawn-1-larger)");
    expect(document.querySelectorAll("#drawn-1").length).toBe(1);
  });
});
