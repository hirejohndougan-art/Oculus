// The item page's pictures (T-058d, D-163): each image with an IIIF image
// service is shown as a listed size within the page's width, described by
// the item's title, and the page loads the deep-zoom script; a page with no
// such image loads none. The viewer itself is tested in zoom-script.test.ts.
// The record and image are invented.
import { describe, expect, it } from "vitest";
import { iiifImageInformation } from "@oculus/core";
import type { PublicImageService } from "./public-api.js";
import { DEFAULT_LOOK, PAGE_PICTURE_SIDE, itemPage } from "./public-pages.js";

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
    expect(page.body).toContain("Download the full-size image");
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
    expect(two).toMatch(/<section class="item-images" aria-label="Images"\s+data-gallery\s*>/);
    expect(two).toMatch(/<div class="gallery-pager" hidden>/);
    expect(two).toContain('aria-label="Show image 2 of 2"');
    expect(pageOf(serviceOf(1300, 700)).body).not.toContain("gallery-pager");
    const plain = pageOf(undefined);
    // Without an image service only the tabs' script is loaded, not the viewer.
    expect(plain.body.match(/<script[^>]*>/gi)).toEqual([
      expect.stringMatching(/^<script src="\/site\/search\.js\?v=[0-9a-f]{16}">$/),
    ]);
    expect(plain.body).not.toContain('class="zoom"');
    // One Download in the first block (S-204); the numbered list is in Technical details.
    expect(plain.body).toContain(">Download</a>");
  });
});
