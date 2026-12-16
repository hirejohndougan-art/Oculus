// Words found on an adjusted picture (S-453): a page's word boxes, read on
// the original, moved onto the picture as its recipe shows it (turned,
// straightened, cropped), so IIIF Content Search answers them on the
// adjusted canvas. Every word is invented.
import { describe, expect, it } from "vitest";
import { adjustedBox, parseImageAdjustment } from "@oculus/core/image-adjustments";
import { contentSearchPage } from "./iiif.js";
import { adjustedHit } from "./public-api.js";

const recipe = (value: unknown) => {
  const parsed = parseImageAdjustment(value);
  if (!parsed.ok) throw new Error("not a recipe");
  return parsed.value;
};

const FILE = "6a2f4c1e-3b5d-4e7f-8a9b-0c1d2e3f4a5b";
// Read on a 1000 × 500 page image of a 2000 × 1000 original (a smaller OCR copy).
const hit = {
  fileId: FILE,
  page: 1,
  width: 1000,
  height: 500,
  x: 100,
  y: 50,
  w: 120,
  h: 30,
  word: "Ferry",
};

describe("a word on an adjusted picture (S-453)", () => {
  it("is moved with a quarter turn, in the adjusted picture's pixels", () => {
    const moved = adjustedHit(
      hit,
      { adjust: recipe({ turns: 1 }), size: { width: 2000, height: 1000 } },
      adjustedBox,
    );
    // In the original: (200..440, 100..160). Turned right on a 1000-wide turned picture:
    // x = 1000 - 160 .. 1000 - 100, y = 200 .. 440.
    expect(moved).toEqual({
      ...hit,
      width: 1000,
      height: 2000,
      x: 840,
      y: 200,
      w: 60,
      h: 240,
    });
  });

  it("is moved by the crop, and left out when cropped away", () => {
    const picture = {
      adjust: recipe({ crop: { x: 150, y: 80, width: 1000, height: 600 } }),
      size: { width: 2000, height: 1000 },
    };
    expect(adjustedHit(hit, picture, adjustedBox)).toMatchObject({
      width: 1000,
      height: 600,
      x: 50,
      y: 20,
      w: 240,
      h: 60,
    });
    expect(
      adjustedHit({ ...hit, x: 900, y: 450, w: 50, h: 20 }, picture, adjustedBox),
    ).toBeUndefined();
  });

  it("lands on the adjusted canvas, scaled to its size", () => {
    const moved = adjustedHit(
      hit,
      { adjust: recipe({ turns: 2 }), size: { width: 2000, height: 1000 } },
      adjustedBox,
    );
    expect(moved).toBeDefined();
    if (moved === undefined) return;
    const page = contentSearchPage({
      searchUrl: "https://example.org/iiif/r/search",
      canvasBase: "https://example.org/iiif/r/canvas/",
      query: "ferry",
      hits: [moved],
      // The image service's whole picture, capped to half.
      canvases: new Map([[FILE, { width: 1000, height: 500 }]]),
    });
    // Half turned: (2000 - 440 .. 2000 - 200, 1000 - 160 .. 1000 - 100), halved.
    expect((page.items as { target: string }[])[0]?.target).toBe(
      `https://example.org/iiif/r/canvas/${FILE}#xywh=780,420,120,30`,
    );
  });
});
