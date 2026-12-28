// IIIF regions of JPEGs too large to decode whole (T-074b3, D-097, D-136):
// a region is cut from a decode at 1/2, 1/4 or 1/8, mapped through the scale
// factor and never upscaled; a tile shows the part of the image its
// coordinates name (the decode's scale is never visible in them); a region
// asked for at half its size or more still has no rendering. The pictures
// are invented flat-block JPEGs (images.fixtures.ts), whose pixels are known
// exactly, so each tile is compared with the area average of the full
// image's pixels over the same box.
import { describe, expect, it } from "vitest";
import {
  DECODE_BUDGET_BYTES,
  ImageRefused,
  THUMBNAIL_LIMITS,
  planDecode,
  regionScales,
  renderRegion,
  type RegionJob,
} from "./thumbnail-worker.js";
import { blockJpeg, decodeJpeg } from "./images.fixtures.js";
import { createThumbnailRenderer } from "./thumbnails.js";

const SIDE = 3600;

/** The grey level of an 8 × 8 block: a gradient, and a bright rectangle (pixels 800 to 1,600 by 2,000 to 2,800). */
function level(bx: number, by: number): number {
  if (bx >= 100 && bx < 200 && by >= 250 && by < 350) return 240;
  return 30 + Math.floor((bx * 100) / 450) + Math.floor((by * 50) / 450);
}

/** A 3,600² 4:4:4 file (over the budget decoded whole), grey: luma `level`, chroma 128. */
const picture = (progressive = false): Buffer =>
  blockJpeg(SIDE, SIDE, (k, bx, by) => (k === 0 ? level(bx, by) : 128), { progressive });

/** The full image's pixel at x, y (grey). */
const pixel = (x: number, y: number): number => level(Math.floor(x / 8), Math.floor(y / 8));

/** The area-weighted mean of the full image over a box (fractions of a pixel), by brute force. */
function boxMean(x: number, y: number, w: number, h: number): number {
  let sum = 0;
  let weight = 0;
  for (let yy = Math.floor(y); yy < Math.ceil(y + h); yy++) {
    const wy = Math.min(yy + 1, y + h) - Math.max(yy, y);
    for (let xx = Math.floor(x); xx < Math.ceil(x + w); xx++) {
      const wx = Math.min(xx + 1, x + w) - Math.max(xx, x);
      sum += wx * wy * pixel(xx, yy);
      weight += wx * wy;
    }
  }
  return sum / weight;
}

/** How far a rendered tile is from the full image's area averages over each output pixel's share of the region. */
function against(tile: Uint8Array, job: RegionJob): { mean: number; worst: number } {
  const image = decodeJpeg(tile);
  expect({ width: image.width, height: image.height }).toEqual({
    width: job.width,
    height: job.height,
  });
  const fw = job.w / job.width;
  const fh = job.h / job.height;
  let total = 0;
  let worst = 0;
  for (let oy = 0; oy < job.height; oy++) {
    for (let ox = 0; ox < job.width; ox++) {
      const expected = boxMean(job.x + ox * fw, job.y + oy * fh, fw, fh);
      const got = image.data[(oy * job.width + ox) * 4] ?? 0;
      const d = Math.abs(got - expected);
      total += d;
      worst = Math.max(worst, d);
    }
  }
  return { mean: total / (job.width * job.height), worst };
}

/** The grey of a rendered tile at x, y. */
const grey = (tile: Uint8Array, x: number, y: number): number => {
  const image = decodeJpeg(tile);
  return image.data[(y * image.width + x) * 4] ?? 0;
};

describe("which scales a region may be read at (T-074b3)", () => {
  const job = (w: number, h: number, width: number, height: number): RegionJob => ({
    x: 0,
    y: 0,
    w,
    h,
    width,
    height,
  });

  it("allows those that leave at least the output's size on each side, cheapest first", () => {
    expect(regionScales(job(3600, 3600, 900, 900))).toEqual([4, 2]);
    expect(regionScales(job(3600, 3600, 450, 450))).toEqual([8, 4, 2]);
    expect(regionScales(job(3600, 3600, 1800, 1800))).toEqual([2]);
    // Either side short of the ratio takes the scale away.
    expect(regionScales(job(3600, 3600, 450, 900))).toEqual([4, 2]);
    expect(regionScales(job(4000, 1000, 500, 500))).toEqual([2]);
  });

  it("allows half of an odd size rounded up, as a picture's last tile is asked for (S-1570)", async () => {
    expect(regionScales(job(17, 1024, 9, 512))).toEqual([2]);
    expect(regionScales(job(17, 1023, 9, 512))).toEqual([2]);
    expect(regionScales(job(17, 1024, 10, 512))).toEqual([]);
    const wide = blockJpeg(3601, 3600, (k) => (k === 0 ? 90 : 128));
    const last = { x: 3584, y: 0, w: 17, h: 1024, width: 9, height: 512 };
    const tile = decodeJpeg(await renderRegion("image/jpeg", wide, last));
    expect([tile.width, tile.height]).toEqual([9, 512]);
    expect(Math.abs((tile.data[8 * 4] ?? 0) - 90)).toBeLessThanOrEqual(3);
  });

  it("allows none for a region asked for at more than half its size, or a region that isn't whole numbers", () => {
    expect(regionScales(job(3600, 3600, 1801, 1801))).toEqual([]);
    expect(regionScales(job(512, 512, 512, 512))).toEqual([]);
    expect(regionScales(job(3600, 3600, 1800, 1801))).toEqual([]);
    expect(regionScales(job(Number.NaN, 3600, 100, 100))).toEqual([]);
    expect(regionScales(job(3600.5, 3600, 100, 100))).toEqual([]);
    expect(regionScales(job(0, 3600, 100, 100))).toEqual([]);
    expect(regionScales(job(Number.MAX_SAFE_INTEGER, 3600, 100, 100))).toEqual([]);
  });
});

describe("IIIF regions of JPEGs too large to decode whole (T-074b3)", () => {
  const big = picture();

  it("uses a file that can't be decoded whole, and plans only the scales it is given", () => {
    expect(() => planDecode("image/jpeg", big, THUMBNAIL_LIMITS, [])).toThrow("too_large");
    expect(planDecode("image/jpeg", big, THUMBNAIL_LIMITS).scale).toBe(4);
    // The scales given are the only ones tried, in the order given.
    expect(planDecode("image/jpeg", big, THUMBNAIL_LIMITS, [2]).scale).toBe(2);
    expect(planDecode("image/jpeg", big, THUMBNAIL_LIMITS, [8, 4]).scale).toBe(8);
    // What a caller needs beyond the decode is counted.
    const plain = planDecode("image/jpeg", big, THUMBNAIL_LIMITS, [4]).bytes;
    const more = planDecode("image/jpeg", big, THUMBNAIL_LIMITS, [4], 64 * 1024 * 1024).bytes;
    expect(more - plain).toBeGreaterThanOrEqual(64 * 1024 * 1024);
    // And a scale whose cost with it passes the budget is not planned.
    expect(() => planDecode("image/jpeg", big, THUMBNAIL_LIMITS, [4], DECODE_BUDGET_BYTES)).toThrow(
      "too_large",
    );
  });

  it("renders each region where its coordinates say, at 1/2, 1/4 and 1/8, as the full image's area averages", async () => {
    const jobs: [string, RegionJob][] = [
      // 1/4: the whole image at a quarter.
      ["whole at 1/4", { x: 0, y: 0, w: 3600, h: 3600, width: 900, height: 900 }],
      // 1/2: an odd corner and odd size, a ratio of exactly 3.
      ["odd box at 1/2", { x: 1001, y: 777, w: 1203, h: 999, width: 401, height: 333 }],
      // 1/8: a ratio of 10.
      ["wide at 1/8", { x: 40, y: 1000, w: 3000, h: 2000, width: 300, height: 200 }],
      // 1/4, between two scales: a ratio of 5.55.
      ["odd box at 1/4", { x: 333, y: 1777, w: 2222, h: 1111, width: 400, height: 200 }],
      // Reaching the image's last row and column.
      ["bottom right at 1/2", { x: 2400, y: 2400, w: 1200, h: 1200, width: 500, height: 500 }],
      // A distorted size (IIIF's w,h): ratios of 4 across, 8 down.
      ["distorted", { x: 100, y: 200, w: 2000, h: 2400, width: 500, height: 300 }],
    ];
    for (const [name, job] of jobs) {
      const { mean, worst } = against(await renderRegion("image/jpeg", big, job), job);
      // Measured: a mean under 1 level (the tiles' own JPEG coding), most at the rectangle's edges.
      expect(mean, name).toBeLessThan(2);
      expect(worst, name).toBeLessThan(30);
    }
  });

  it("shows the part of the image the coordinates name, not the part a scaled decode would put there", async () => {
    // The bright rectangle is pixels 800 to 1,599 across and 2,000 to 2,799 down.
    const job: RegionJob = { x: 1200, y: 1800, w: 1200, h: 1200, width: 300, height: 300 };
    const tile = await renderRegion("image/jpeg", big, job);
    // Columns 0 to 99 (pixels 1,200 to 1,599) and rows 50 to 249 (pixels 2,000 to 2,799) are bright.
    expect(grey(tile, 50, 150)).toBeGreaterThan(225);
    expect(grey(tile, 99, 100)).toBeGreaterThan(225);
    expect(grey(tile, 150, 150)).toBeLessThan(210);
    expect(grey(tile, 50, 20)).toBeLessThan(210);
    expect(grey(tile, 50, 270)).toBeLessThan(210);
    // The same tile one quarter-tile to the right has the rectangle's edge a quarter-tile nearer.
    const moved = await renderRegion("image/jpeg", big, { ...job, x: 1500 });
    expect(grey(moved, 50, 150)).toBeLessThan(210);
    expect(grey(moved, 5, 150)).toBeGreaterThan(225);
  });

  it("puts a black and white halves' edge where it is at 1/8, as the whole image has it, not at its 1/8 place", async () => {
    // Left half black, right half white (the edge at pixel 3,504 of 7,000); a 1/8 decode is
    // 875 pixels wide: read in the full image's coordinates its edge would fall in the first 438.
    const halves = blockJpeg(7000, 7000, (k, bx) => (k === 0 ? (bx < 438 ? 0 : 255) : 128));
    const job: RegionJob = { x: 3000, y: 0, w: 4000, h: 4000, width: 500, height: 500 };
    expect(regionScales(job)).toEqual([8, 4, 2]);
    const tile = await renderRegion("image/jpeg", halves, job);
    // Black from 3,000 to 3,503: columns 0 to 62; white from column 63.
    expect(grey(tile, 10, 100)).toBeLessThan(30);
    expect(grey(tile, 55, 100)).toBeLessThan(30);
    expect(grey(tile, 70, 100)).toBeGreaterThan(225);
    expect(grey(tile, 400, 100)).toBeGreaterThan(225);
    // A tile entirely in the white half, and one entirely in the black.
    const white = await renderRegion("image/jpeg", halves, {
      ...job,
      x: 3600,
      w: 3400,
      width: 340,
    });
    expect(grey(white, 5, 5)).toBeGreaterThan(225);
    const black = await renderRegion("image/jpeg", halves, {
      x: 0,
      y: 0,
      w: 3400,
      h: 3400,
      width: 340,
      height: 340,
    });
    expect(grey(black, 335, 5)).toBeLessThan(30);
  });

  it("gives a progressive file's tile the very bytes of its baseline twin's (the flat blocks are the same)", async () => {
    const job: RegionJob = { x: 1001, y: 777, w: 1203, h: 999, width: 401, height: 333 };
    const progressive = picture(true);
    expect(planDecode("image/jpeg", progressive, THUMBNAIL_LIMITS, [2]).scale).toBe(2);
    expect(Buffer.from(await renderRegion("image/jpeg", progressive, job))).toEqual(
      Buffer.from(await renderRegion("image/jpeg", big, job)),
    );
  });

  it("still gives no rendering of a region asked for at more than half its size", async () => {
    const refusedAs = async (job: RegionJob, code: string): Promise<void> => {
      await expect(renderRegion("image/jpeg", big, job)).rejects.toThrow(new ImageRefused(code));
    };
    await refusedAs({ x: 0, y: 0, w: 3600, h: 3600, width: 1801, height: 1801 }, "too_large");
    await refusedAs({ x: 0, y: 0, w: 512, h: 512, width: 512, height: 512 }, "too_large");
    await refusedAs({ x: 4096 - 3584, y: 0, w: 512, h: 512, width: 256, height: 512 }, "too_large");
    await refusedAs({ x: 0, y: 0, w: 3600, h: 3600, width: 2000, height: 2000 }, "too_large");
  });

  it("refuses a job that is wrong however the file is decoded: outside the image, upscaling, not whole numbers", async () => {
    const good: RegionJob = { x: 0, y: 0, w: 3600, h: 3600, width: 900, height: 900 };
    const bad = async (job: RegionJob): Promise<void> => {
      await expect(renderRegion("image/jpeg", big, job)).rejects.toThrow(
        new ImageRefused("bad_region"),
      );
    };
    // Outside the image (a ratio of 5 at the edge, which scales fine: the region doesn't).
    await bad({ ...good, x: 3500, w: 500, h: 500, width: 100, height: 100 });
    await bad({ ...good, x: 3600, w: 100, h: 100, width: 10, height: 10 });
    await bad({ ...good, y: -1 });
    await bad({ ...good, x: 0.5, w: 1000, width: 100 });
    // The output asked for past the limits.
    await bad({ ...good, width: 3001, height: 100 });
    await bad({ ...good, width: 0 });
    await bad({ ...good, width: 2500, height: 2500 });
  });

  it("keeps the peak of large regions' decodes under their plans, in the decoder process", async () => {
    const cases: [string, Buffer, RegionJob][] = [
      [
        // 35 megapixels, a ratio of 3.5: the 1/2 decode (3,500 × 2,500) and a 2,000 × 1,428 output.
        "7,000 × 5,000 baseline 4:4:4",
        blockJpeg(7000, 5000, (k, bx, by) => (k === 0 ? (bx + by) % 256 : 128)),
        { x: 0, y: 0, w: 7000, h: 5000, width: 2000, height: 1428 },
      ],
      [
        // Progressive 4:2:0 at 1/2 (ratio 2): kept terms and history for every block.
        "4,000 × 3,000 progressive 4:2:0",
        blockJpeg(4000, 3000, (k, bx, by) => (k === 0 ? (bx + by) % 256 : 128), {
          progressive: true,
          sampling: [
            [2, 2],
            [1, 1],
            [1, 1],
          ],
        }),
        { x: 0, y: 0, w: 4000, h: 3000, width: 2000, height: 1500 },
      ],
    ];
    for (const [name, bytes, job] of cases) {
      const scales = regionScales(job);
      const plan = planDecode(
        "image/jpeg",
        bytes,
        THUMBNAIL_LIMITS,
        scales,
        16 * job.width * job.height,
      );
      expect(plan.scale, name).toBe(2);
      expect(plan.bytes, name).toBeLessThanOrEqual(DECODE_BUDGET_BYTES);
      const renderer = createThumbnailRenderer({ timeoutMs: 120_000 });
      try {
        const result = await renderer.renderRegion?.("image/jpeg", bytes, job);
        expect(result?.ok, name).toBe(true);
        if (result?.ok === true) {
          expect(result.peakBytes ?? Number.POSITIVE_INFINITY, name).toBeLessThan(plan.bytes);
          expect(decodeJpeg(result.jpeg).width, name).toBe(job.width);
        }
      } finally {
        await renderer.close();
      }
    }
  });

  it("goes through the decoder process, queue and limits as any rendering does", async () => {
    const renderer = createThumbnailRenderer({ timeoutMs: 120_000 });
    try {
      const job: RegionJob = { x: 1200, y: 1800, w: 1200, h: 1200, width: 300, height: 300 };
      const result = await renderer.renderRegion?.("image/jpeg", big, job);
      expect(result?.ok).toBe(true);
      if (result?.ok === true) {
        expect(grey(result.jpeg, 50, 150)).toBeGreaterThan(225);
        // The peak is the plan's and the cap's: the output and its encoding included.
        expect(result.peakBytes ?? 0).toBeLessThan(DECODE_BUDGET_BYTES);
      }
      // A region at its own size still has no rendering.
      const full = await renderer.renderRegion?.("image/jpeg", big, {
        x: 0,
        y: 0,
        w: 512,
        h: 512,
        width: 512,
        height: 512,
      });
      expect(full?.ok).toBe(false);
    } finally {
      await renderer.close();
    }
  });
});
