// Regions of images scaled to an exact size for the IIIF Image API
// (T-058c2, D-136): cut from the decoded image, never upscaled, checked
// again in the decoder whatever the caller sent, and run in the same
// decoder processes as thumbnails.
import { afterAll, describe, expect, it } from "vitest";
import { decodeJpeg, makeJpeg, makePng } from "./images.fixtures.js";
import { ImageRefused, regionBlocks, renderRegion, type RegionJob } from "./thumbnail-worker.js";
import { createThumbnailRenderer, type ThumbnailRenderer } from "./thumbnails.js";

const renderers: ThumbnailRenderer[] = [];
afterAll(async () => {
  for (const r of renderers) await r.close();
});

/** The colour at (x, y) of a decoded JPEG. */
function pixel(image: { width: number; data: Uint8Array }, x: number, y: number): number[] {
  const i = (y * image.width + x) * 4;
  return [image.data[i] ?? 0, image.data[i + 1] ?? 0, image.data[i + 2] ?? 0];
}

describe("renderRegion", () => {
  it("cuts the region and scales it to exactly the size asked", async () => {
    // The fixture's gradient: red grows left to right, green top to bottom.
    const png = makePng(256, 256, false);
    const job: RegionJob = { x: 128, y: 0, w: 128, h: 64, width: 64, height: 32 };
    const out = decodeJpeg(await renderRegion("image/png", png, job));
    expect([out.width, out.height]).toEqual([64, 32]);
    // The right half's top strip: red from about 128 to 255, green near 0.
    const left = pixel(out, 0, 0);
    const right = pixel(out, 63, 0);
    expect(left[0]).toBeGreaterThan(110);
    expect(left[0]).toBeLessThan(150);
    expect(right[0]).toBeGreaterThan(235);
    expect(pixel(out, 32, 0)[1]).toBeLessThan(20);
    expect(pixel(out, 32, 31)[1]).toBeGreaterThan(40);
    expect(pixel(out, 32, 31)[1]).toBeLessThan(80);
  });

  it("keeps a region at its own size, and reduces a large one by halves first", async () => {
    const jpeg = makeJpeg(1200, 800);
    const same = decodeJpeg(
      await renderRegion("image/jpeg", jpeg, {
        x: 10,
        y: 20,
        w: 300,
        h: 200,
        width: 300,
        height: 200,
      }),
    );
    expect([same.width, same.height]).toEqual([300, 200]);
    const small = decodeJpeg(
      await renderRegion("image/jpeg", jpeg, {
        x: 0,
        y: 0,
        w: 1200,
        h: 800,
        width: 150,
        height: 100,
      }),
    );
    expect([small.width, small.height]).toEqual([150, 100]);
    // A distorted size (IIIF's w,h) is made as asked.
    const odd = decodeJpeg(
      await renderRegion("image/jpeg", jpeg, {
        x: 0,
        y: 0,
        w: 1200,
        h: 800,
        width: 7,
        height: 300,
      }),
    );
    expect([odd.width, odd.height]).toEqual([7, 300]);
  });

  it("reduces each side on its own, so a size of another shape never copies the region whole", async () => {
    // Stage 2 review: one block size for both sides kept full/1,2501 of a
    // 10,000 × 5,000 image at k = 1, a 200 MB copy.
    const job = { x: 0, y: 0, w: 10_000, h: 5_000, width: 1, height: 2_501 };
    const { kx, ky } = regionBlocks(job);
    expect(Math.floor(job.w / kx)).toBeLessThan(2 * job.width);
    expect(Math.floor(job.h / ky)).toBeLessThan(2 * job.height);
    expect([kx, ky]).toEqual([8192, 1]);
    // And it still draws the asked size from a stretched request.
    const out = decodeJpeg(
      await renderRegion("image/png", makePng(64, 32), {
        x: 0,
        y: 0,
        w: 64,
        h: 32,
        width: 1,
        height: 20,
      }),
    );
    expect([out.width, out.height]).toEqual([1, 20]);
  });

  it("refuses anything outside the image, upscaling, past the output limits or not whole numbers", async () => {
    const png = makePng(100, 50, false);
    const bad: RegionJob[] = [
      { x: 100, y: 0, w: 1, h: 1, width: 1, height: 1 },
      { x: 0, y: 0, w: 101, h: 50, width: 10, height: 10 },
      { x: 90, y: 0, w: 20, h: 10, width: 10, height: 10 },
      { x: 0, y: 0, w: 10, h: 10, width: 11, height: 10 },
      { x: 0, y: 0, w: 10, h: 10, width: 0, height: 10 },
      { x: -1, y: 0, w: 10, h: 10, width: 5, height: 5 },
      { x: 0.5, y: 0, w: 10, h: 10, width: 5, height: 5 },
      { x: 0, y: 0, w: 10, h: 10, width: Number.NaN, height: 5 },
      { x: 0, y: 0, w: 100, h: 50, width: 3001, height: 1 },
      { x: 0, y: 0, w: 100, h: 50, width: 2500, height: 2000 },
    ];
    for (const job of bad) {
      await expect(renderRegion("image/png", png, job), JSON.stringify(job)).rejects.toBeInstanceOf(
        ImageRefused,
      );
    }
  });

  it("runs in the decoder process, as thumbnails do", { timeout: 60_000 }, async () => {
    const renderer = createThumbnailRenderer();
    renderers.push(renderer);
    const jpeg = makeJpeg(640, 480);
    const answer = await renderer.renderRegion?.("image/jpeg", jpeg, {
      x: 0,
      y: 0,
      w: 512,
      h: 480,
      width: 256,
      height: 240,
    });
    expect(answer?.ok).toBe(true);
    if (answer?.ok === true)
      expect(decodeJpeg(answer.jpeg)).toMatchObject({ width: 256, height: 240 });
    const refused = await renderer.renderRegion?.("image/jpeg", jpeg, {
      x: 0,
      y: 0,
      w: 700,
      h: 480,
      width: 10,
      height: 10,
    });
    expect(refused).toMatchObject({ ok: false, code: "refused" });
  });
});
