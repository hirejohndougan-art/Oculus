// The item page's pictures (T-058d, D-163): each image with an IIIF image
// service is shown as a listed size within the page's width, described by
// the item's title, and the page loads the deep-zoom script; a page with no
// such image loads none. The viewer itself is tested in zoom-script.test.ts.
// The record and image are invented.
import { describe, expect, it } from "vitest";
import { iiifImageInformation } from "@oculus/core";
import {
  adjustedDrawing,
  NO_IMAGE_ADJUSTMENT,
  parseImageAdjustment,
} from "@oculus/core/image-adjustments";
import { watermarkLayout, watermarkPaths } from "@oculus/core/watermark";
import type { PublicImageService } from "./public-api.js";
import { DEFAULT_LOOK, PAGE_PICTURE_SIDE, itemPage, siteCss } from "./public-pages.js";

const RECORD = "0b0e0c4a-1111-4222-8333-444455556666";
const FILE = "1c1e1d4b-2222-4333-8444-555566667777";
const SERVICE = `/records/${RECORD}/files/${FILE}/iiif`;
const look = { ...DEFAULT_LOOK, siteName: "Invented Harbour Society", logo: undefined };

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

function pageOf(image: PublicImageService | undefined, count = 1, mediaType = "image/jpeg") {
  return itemPage(
    look,
    {
      id: `http://127.0.0.1/records/${RECORD}`,
      recordId: RECORD,
      dublinCore: { title: ["An invented <harbour> photograph"] },
      files: Array.from({ length: count }, () => ({
        id: FILE,
        url: `http://127.0.0.1/records/${RECORD}/files/${FILE}`,
        size: 1234,
        mediaType,
        ...(image === undefined ? {} : { image }),
      })),
    },
    undefined,
    undefined,
    "http://127.0.0.1",
  );
}

describe("the item page's pictures (T-058d)", () => {
  it("shows a listed size within the page width, described by the title, and loads the viewer", () => {
    const page = pageOf(serviceOf(1300, 700));
    expect(page.script).toBe(true);
    expect(page.body).toContain(`src="${SERVICE}/full/650,350/0/default.jpg"`);
    expect(page.body).toContain('alt="An invented &lt;harbour&gt; photograph"');
    expect(page.body).toContain(`data-zoom="${SERVICE}"`);
    expect(page.body).toContain('data-width="1300"');
    expect(page.body).toContain('data-factors="1,2,4"');
    // The original file, for when the picture can't be made (S-181).
    expect(page.body).toContain(`data-original="http://127.0.0.1/records/${RECORD}/files/${FILE}"`);
    // No download on the picture or under the title (John, 2026-12-09, S-430): files are in Technical details.
    expect(page.body).not.toContain("Download the full-size image");
    expect(page.body.match(/<script[^>]*>/gi)).toEqual([
      expect.stringMatching(/^<script src="\/site\/zoom\.js\?v=[0-9a-f]{16}">$/),
      // The tabs and Copy (John, 2026-12-07).
      expect.stringMatching(/^<script src="\/site\/search\.js\?v=[0-9a-f]{16}">$/),
    ]);
  });

  it("shows the original file itself where images are made in process (S-185)", () => {
    const page = pageOf({ ...serviceOf(1300, 700), direct: true });
    expect(page.body).toContain(`src="http://127.0.0.1/records/${RECORD}/files/${FILE}"`);
    expect(page.body).not.toContain("/full/650,350/");
    expect(page.body).toContain('data-direct="1"');
  });

  it("draws the original turned, cropped and toned where it is shown directly with a recipe (S-437b4)", () => {
    const recipe = parseImageAdjustment({
      turns: 1,
      crop: { x: 100, y: 200, width: 500, height: 900 },
      greyscale: true,
      invert: true,
    });
    if (!recipe.ok) throw new Error("bad recipe");
    const drawn = adjustedDrawing(recipe.value, { width: 1300, height: 700 });
    if (drawn === undefined) throw new Error("no drawing");
    const page = pageOf({ ...serviceOf(1300, 700), direct: true, drawn }, 2);
    // An SVG picture (attributes only: the page's policy allows no inline styles).
    expect(page.body).toContain('viewBox="100 200 500 900"');
    expect(page.body).toContain('transform="matrix(0 1 -1 0 700 0)"');
    expect(page.body).toMatch(
      new RegExp(
        `<image\\s+href="http://127.0.0.1/records/${RECORD}/files/${FILE}"\\s+width="1300"\\s+height="700"`,
      ),
    );
    expect(page.body).toContain('filter="url(#drawn-1)"');
    expect(page.body).toContain('<filter id="drawn-2-small"');
    expect(page.body).toMatch(
      /class="zoom-picture drawn-picture"[^>]*role="img"\s+aria-label="[^"]+"/,
    );
    expect(page.body).toContain('<feColorMatrix type="saturate" values="0"');
    expect(page.body).not.toMatch(/ style="/);
    // Shown at its adjusted size within the page width, with no deep zoom (no tiles in process).
    expect(page.body).toMatch(/class="zoom-picture drawn-picture"[^>]*width="500"\s+height="900"/);
    expect(page.body).not.toContain("data-zoom=");
    expect(page.body).toContain('data-drawn="1"');
  });

  it("draws a watermark over a picture shown directly (T-158d2b)", () => {
    const drawn = adjustedDrawing(NO_IMAGE_ADJUSTMENT, { width: 1300, height: 700 });
    const layout = watermarkLayout(
      "Invented Harbour Society",
      { kind: "name", position: "bottom_right", opacity: 50 },
      { width: 1300, height: 700 },
    );
    if (drawn === undefined || layout === undefined) throw new Error("no drawing");
    const page = pageOf({
      ...serviceOf(1300, 700),
      direct: true,
      drawn,
      marked: { ...watermarkPaths(layout), opacity: layout.opacity },
    });
    expect(page.body).toMatch(/<path\s+d="M[0-9][^"]*"\s+fill="#fff"\s+fill-opacity="0.5"/);
    expect(page.body).toMatch(/fill="#000"\s+fill-opacity="0.3"/);
    expect(page.body).not.toMatch(/ style="/);
  });

  it("shares the original with its own type and size where it is shown directly (S-399)", () => {
    const meta = (body: string) =>
      [...body.matchAll(/<meta property="(og:image[^"]*)" content="([^"]*)"/g)].map(
        (m) => `${m[1] ?? ""}=${m[2] ?? ""}`,
      );
    expect(meta(pageOf({ ...serviceOf(1300, 700), direct: true }, 1, "image/png").body)).toEqual([
      `og:image=http://127.0.0.1/records/${RECORD}/files/${FILE}`,
      "og:image:type=image/png",
      "og:image:width=1300",
      "og:image:height=700",
      "og:image:alt=An invented &lt;harbour&gt; photograph",
    ]);
    expect(meta(pageOf(serviceOf(1300, 700)).body).slice(0, 4)).toEqual([
      `og:image=http://127.0.0.1${SERVICE}/full/650,350/0/default.jpg`,
      "og:image:type=image/jpeg",
      "og:image:width=650",
      "og:image:height=350",
    ]);
  });

  it("never shows more than the page width, and only a size the service lists", () => {
    const big = serviceOf(5000, 2000);
    const shown = /full\/(\d+),(\d+)\//.exec(pageOf(big).body);
    expect(Number(shown?.[1])).toBeLessThanOrEqual(PAGE_PICTURE_SIDE);
    expect(Number(shown?.[2])).toBeLessThanOrEqual(PAGE_PICTURE_SIDE);
    expect(big.sizes).toContainEqual({ width: Number(shown?.[1]), height: Number(shown?.[2]) });
  });

  it("numbers several images, and needs no viewer without an image service", () => {
    expect(pageOf(serviceOf(1300, 700), 2).body).toContain(
      'alt="An invented &lt;harbour&gt; photograph, image 2 of 2"',
    );
    // Several pictures are one viewer to flip through (John, 2026-12-07): its
    // controls are drawn hidden, for the script; one picture has none.
    const two = pageOf(serviceOf(1300, 700), 2).body;
    expect(two).toMatch(
      /<section\s+class="item-images"\s+aria-label="Images"[^>]*data-gallery\s*>/,
    );
    expect(two).toMatch(/<div class="gallery-pager" hidden>/);
    expect(two).toContain('aria-label="Show image 2 of 2"');
    // The thumbnails and a screen reader's count are the pager; the count is said once.
    expect(two).toMatch(/<span class="visually-hidden gallery-status"[^>]*>\s*Image 1 of 2\s*</);
    expect(pageOf(serviceOf(1300, 700)).body).not.toContain("gallery-pager");
    const plain = pageOf(undefined);
    // Without an image service only the tabs' script is loaded, not the viewer.
    expect(plain.body.match(/<script[^>]*>/gi)).toEqual([
      expect.stringMatching(/^<script src="\/site\/search\.js\?v=[0-9a-f]{16}">$/),
    ]);
    expect(plain.body).not.toContain('class="zoom"');
    // The one file to download beside it (S-1020), numbered in Technical details too; no Share (S-430).
    expect(plain.body).toMatch(/<a class="item-download" href="[^"]+" download>Download<\/a>/);
    expect(plain.body).not.toContain("<summary>Share</summary>");
  });
  it("puts the picture in the HTML first, with its controls on it, one image (S-429)", () => {
    const body = pageOf(serviceOf(1300, 700)).body;
    // A plain image before any script: it shows with scripts off, and stays if zoom fails.
    const picture = body.search(/<img\s+class="zoom-picture"/);
    expect(picture).toBeGreaterThan(-1);
    expect(picture).toBeLessThan(body.indexOf("<script"));
    expect(body).toContain(`src="${SERVICE}/full/650,350/0/default.jpg"`);
    // Zoom is there but hidden until the script unhides it; no download button (S-430).
    expect(body).toMatch(/data-zoom-open\s+hidden\s+aria-label="Zoom"/);
    expect(body).not.toMatch(/class="pic-btn"\s+href=/);
    // One image: no arrows, no badge, no count, no "Whole image" line, no caption.
    expect(body).not.toContain("Previous image");
    expect(body).not.toContain("Next image");
    expect(body).not.toContain("pic-count");
    expect(body).not.toContain("Whole image");
    expect(body).not.toContain("<figcaption");
    // Inline stroke icons, hidden from screen readers; no emoji.
    expect(body).toMatch(/<svg[^>]*stroke="currentColor"[^>]*aria-hidden="true"/);
    // The viewer's words travel with the page, in the page's language.
    expect(body).toContain('data-w-zoom-in="Zoom in"');
  });

  it("puts arrows on each of several pictures, linking to its neighbours, with a badge (S-429)", () => {
    const body = pageOf(serviceOf(1300, 700), 2).body;
    expect(body).toContain('id="item-image-1"');
    expect(body).toContain('id="item-image-2"');
    // The first picture's Previous wraps to the last; Next goes to the second.
    expect(body).toMatch(/href="#item-image-2"\s+data-step="-1"\s+aria-label="Previous image"/);
    expect(body).toMatch(/href="#item-image-2"\s+data-step="1"\s+aria-label="Next image"/);
    expect(body).toMatch(/href="#item-image-1"\s+data-step="1"\s+aria-label="Next image"/);
    // "1 of 2" is the badge, hidden from screen readers, who have the picture's own "image 1 of 2".
    expect(body).toMatch(/<span class="pic-count" aria-hidden="true"\s*>1 of 2</);
    expect(body).toMatch(/<span class="pic-count" aria-hidden="true"\s*>2 of 2</);
    expect(body).not.toContain("Whole image");
    expect(body).not.toMatch(/Image 1 of 2\. /);
    // Order: the pictures come before the kind and the title.
    expect(body.indexOf('class="item-images"')).toBeLessThan(body.indexOf("<h1"));
  });

  it("keeps the title beside several pictures, their book link in the same column (S-625)", () => {
    const body = pageOf(serviceOf(1300, 700), 2).body;
    const top = body.slice(body.indexOf('class="item-top has-picture"'), body.indexOf("<h1"));
    expect(top).toMatch(
      /has-picture">\s*<div class="item-pictures">\s*<section\s+class="item-images"/,
    );
    expect(top).toMatch(/class="book-link">[\s\S]*<\/p>\s*<\/div>\s*<div class="item-head">/);
  });
});

describe("the small pictures under a picture (S-1592)", () => {
  it("mark the one shown in a color of the theme, never one the stylesheet doesn't have", () => {
    const css = siteCss({ ...DEFAULT_LOOK, siteName: "Invented Archive", logo: undefined });
    expect(css).toContain(
      `.gallery-thumbs button[aria-current=true]{border-color:${DEFAULT_LOOK.colors.accent}}`,
    );
    expect(css).not.toContain("var(--accent)");
  });
});
