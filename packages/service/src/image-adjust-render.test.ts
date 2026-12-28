// Image adjustments in the decoder and the IIIF image service (S-437,
// D-430): the rendering turned, mirrored and toned in the decoder process,
// `info.json` showing the adjusted size, a region of the adjusted image
// mapped back to the original's, and the recipe in the cache key. The
// stored original is never changed.
import { createHash } from "node:crypto";
import { closeSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { newOrganizationId, type OrganizationId } from "@oculus/core";
import {
  imageAdjustmentKey,
  imagePostSteps,
  parseImageAdjustment,
  type ImageAdjustment,
} from "@oculus/core/image-adjustments";
import { openFileStore, type FileStore } from "./file-store.js";
import {
  forgetIiifMemory,
  iiifCacheKey,
  iiifImage,
  iiifInformation,
  type IiifSource,
} from "./iiif-images.js";
import { decodeJpeg, makeJpeg } from "./images.fixtures.js";
import {
  applyPostSteps,
  checkPostSteps,
  ImageRefused,
  renderRegion,
  renderThumbnail,
} from "./thumbnail-worker.js";
import { createThumbnailRenderer, type ThumbnailRenderer } from "./thumbnails.js";

const recipe = (value: unknown): ImageAdjustment => {
  const parsed = parseImageAdjustment(value);
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues));
  return parsed.value;
};

/** A 3 × 2 image whose pixel (x, y) has red x and green y. */
function labelled(): { width: number; height: number; data: Uint8Array } {
  const data = new Uint8Array(3 * 2 * 4);
  for (let y = 0; y < 2; y++) {
    for (let x = 0; x < 3; x++) {
      const i = (y * 3 + x) * 4;
      data[i] = x;
      data[i + 1] = y;
      data[i + 2] = 9;
      data[i + 3] = 255;
    }
  }
  return { width: 3, height: 2, data };
}

const pixel = (image: { width: number; data: Uint8Array }, x: number, y: number): number[] =>
  Array.from(image.data.slice((y * image.width + x) * 4, (y * image.width + x) * 4 + 3));

/** The red and green of a JPEG's pixel, as low or high (the gradient's corners). */
function corner(bytes: Uint8Array, x: number, y: number): string {
  const image = decodeJpeg(bytes);
  const [r = 0, g = 0] = pixel(image, x, y);
  return `${r > 128 ? "R" : "r"}${g > 128 ? "G" : "g"}`;
}

describe("applyPostSteps and checkPostSteps (the decoder's side)", () => {
  it("turns and mirrors every pixel to where core's mapping says", () => {
    // (x, y) after one quarter turn clockwise of a 3 × 2 image: (1 - y, x).
    const turned = applyPostSteps(labelled(), { turns: 1, flip: false, greyscale: false });
    expect([turned.width, turned.height]).toEqual([2, 3]);
    expect(pixel(turned, 1, 0)).toEqual([0, 0, 9]);
    expect(pixel(turned, 0, 0)).toEqual([0, 1, 9]);
    expect(pixel(turned, 0, 2)).toEqual([2, 1, 9]);
    const half = applyPostSteps(labelled(), { turns: 2, flip: false, greyscale: false });
    expect(pixel(half, 0, 0)).toEqual([2, 1, 9]);
    const mirrored = applyPostSteps(labelled(), { turns: 0, flip: true, greyscale: false });
    expect(pixel(mirrored, 0, 0)).toEqual([2, 0, 9]);
    const left = applyPostSteps(labelled(), { turns: 3, flip: false, greyscale: false });
    expect(pixel(left, 0, 0)).toEqual([2, 0, 9]);
    const both = applyPostSteps(labelled(), { turns: 1, flip: true, greyscale: false });
    expect(pixel(both, 0, 0)).toEqual([0, 0, 9]);
  });

  it("greys and tones in place", () => {
    const tone = Array.from({ length: 256 }, (_, v) => 255 - v);
    const out = applyPostSteps(labelled(), { turns: 0, flip: false, greyscale: true, tone });
    // Luma of (2, 1, 9): round(0.598 + 0.587 + 1.026) = 2, inverted.
    expect(pixel(out, 2, 1)).toEqual([253, 253, 253]);
  });

  it("refuses post steps that aren't what the service sends", () => {
    for (const bad of [
      null,
      "x",
      { turns: 4, flip: false, greyscale: false },
      { turns: 1.5, flip: false, greyscale: false },
      { turns: 0, flip: 1, greyscale: false },
      { turns: 0, flip: false, greyscale: false, tone: [1, 2] },
      { turns: 0, flip: false, greyscale: false, tone: Array.from({ length: 256 }, () => 256) },
    ]) {
      expect(() => checkPostSteps(bad), JSON.stringify(bad)).toThrow(ImageRefused);
    }
    expect(checkPostSteps(undefined)).toBeUndefined();
  });

  it("is done to thumbnails and regions alike", async () => {
    const bytes = makeJpeg(200, 100);
    // Red grows to the right and green downwards: the top left is dark.
    expect(corner(await renderThumbnail("image/jpeg", bytes, 100), 0, 0)).toBe("rg");
    const half = imagePostSteps(recipe({ turns: 2 }));
    const thumb = await renderThumbnail("image/jpeg", bytes, 100, "planned", undefined, half);
    expect(decodeJpeg(thumb)).toMatchObject({ width: 100, height: 50 });
    expect(corner(thumb, 0, 0)).toBe("RG");
    const quarter = imagePostSteps(recipe({ turns: 1 }));
    const region = await renderRegion(
      "image/jpeg",
      bytes,
      { x: 0, y: 0, w: 200, h: 100, width: 100, height: 50 },
      "planned",
      undefined,
      quarter,
    );
    expect(decodeJpeg(region)).toMatchObject({ width: 50, height: 100 });
    // The bottom left (no red, all green) comes to the top left.
    expect(corner(region, 0, 0)).toBe("rG");
  });
});

describe("the IIIF image service with adjustments (S-437)", () => {
  let dir: string;
  let store: FileStore;
  let renderer: ThumbnailRenderer;
  const org: OrganizationId = newOrganizationId();

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), "oculus-adjust-"));
    store = await openFileStore({ dir });
    renderer = createThumbnailRenderer();
  });
  afterAll(async () => {
    await renderer.close();
    rmSync(dir, { recursive: true, force: true });
  });

  async function stored(bytes: Uint8Array): Promise<IiifSource> {
    async function* one(): AsyncIterable<Uint8Array> {
      await Promise.resolve();
      yield bytes;
    }
    const got = await store.receive(org, one());
    if (!got.ok) throw new Error(got.code);
    await store.place(got.file);
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    return { organizationId: org, sha256, size: bytes.length, mediaType: "image/jpeg" };
  }

  const request = (region: string, size: string) => ({
    region,
    size,
    rotation: "0",
    quality: "default",
    format: "jpg",
  });

  it(
    "shows the turned size, renders the turned picture and keeps it apart in the cache",
    { timeout: 60_000 },
    async () => {
      forgetIiifMemory();
      const original = makeJpeg(600, 300);
      const plain = await stored(original);
      const turned: IiifSource = { ...plain, adjust: recipe({ turns: 1 }) };

      const info = await iiifInformation(store, turned, "https://archive.example.org/iiif/3/f1");
      expect(info.ok && [info.value.width, info.value.height]).toEqual([300, 600]);

      const full = await iiifImage(store, renderer, turned, request("full", "max"));
      expect(full.ok).toBe(true);
      if (!full.ok) return;
      expect(decodeJpeg(full.value.jpeg)).toMatchObject({ width: 300, height: 600 });
      expect(corner(full.value.jpeg, 0, 0)).toBe("rG");
      expect(corner(full.value.jpeg, 299, 599)).toBe("Rg");

      // The adjusted image's top half is the original's left half, turned.
      const top = await iiifImage(store, renderer, turned, request("0,0,300,300", "150,"));
      expect(top.ok).toBe(true);
      if (top.ok) {
        expect(decodeJpeg(top.value.jpeg)).toMatchObject({ width: 150, height: 150 });
        expect(corner(top.value.jpeg, 149, 0)).toBe("rg");
      }

      // The same request without the recipe is the original, and cached apart.
      const untouched = await iiifImage(store, renderer, plain, request("full", "max"));
      expect(untouched.ok && corner(untouched.value.jpeg, 0, 0)).toBe("rg");
      const cacheFolder = join(dir, org, "iiif", plain.sha256.slice(0, 2), plain.sha256);
      const key = imageAdjustmentKey(recipe({ turns: 1 }));
      expect(readdirSync(cacheFolder).sort()).toEqual(
        [
          `${iiifCacheKey("full/max/0/default.jpg")}.jpg`,
          `${iiifCacheKey("full/max/0/default.jpg", key)}.jpg`,
        ].sort(),
      );
    },
  );

  it(
    "crops and tones, and refuses a crop that doesn't fit the file",
    { timeout: 60_000 },
    async () => {
      forgetIiifMemory();
      const plain = await stored(makeJpeg(400, 200));
      const cropped: IiifSource = {
        ...plain,
        adjust: recipe({ turns: 2, crop: { x: 0, y: 0, width: 100, height: 50 }, invert: true }),
      };
      const info = await iiifInformation(store, cropped, "https://archive.example.org/iiif/3/f2");
      expect(info.ok && [info.value.width, info.value.height]).toEqual([100, 50]);
      const full = await iiifImage(store, renderer, cropped, request("full", "max"));
      expect(full.ok).toBe(true);
      // Turned half way, the top left is the original's bottom right (red and
      // green high), inverted: both low.
      if (full.ok) expect(corner(full.value.jpeg, 0, 0)).toBe("rg");

      const misfit: IiifSource = {
        ...plain,
        adjust: recipe({ crop: { x: 300, y: 0, width: 200, height: 10 } }),
      };
      const none = await iiifInformation(store, misfit, "https://archive.example.org/iiif/3/f3");
      expect(none).toMatchObject({ ok: false, problem: "unrenderable" });
      const noImage = await iiifImage(store, renderer, misfit, request("full", "max"));
      expect(noImage).toMatchObject({ ok: false, problem: "unrenderable" });
    },
  );

  it("leaves the original's bytes alone", async () => {
    const bytes = makeJpeg(64, 32);
    const source = await stored(bytes);
    await iiifImage(
      store,
      renderer,
      { ...source, adjust: recipe({ turns: 2 }) },
      request("full", "max"),
    );
    const content = await store.readContent(org, source.sha256, source.size, source.size);
    expect(content && Buffer.from(content).equals(bytes)).toBe(true);
  });
});

describe("the IIIF image service under a largest public side (T-158a)", () => {
  let dir: string;
  let store: FileStore;
  let renderer: ThumbnailRenderer;
  const org: OrganizationId = newOrganizationId();

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), "oculus-cap-"));
    store = await openFileStore({ dir });
    renderer = createThumbnailRenderer();
  });
  afterAll(async () => {
    await renderer.close();
    rmSync(dir, { recursive: true, force: true });
  });

  const request = (region: string, size: string) => ({
    region,
    size,
    rotation: "0",
    quality: "default",
    format: "jpg",
  });

  it(
    "describes and renders a copy no larger than the cap, whatever region is asked for",
    { timeout: 60_000 },
    async () => {
      forgetIiifMemory();
      const bytes = makeJpeg(1300, 700);
      async function* one(): AsyncIterable<Uint8Array> {
        await Promise.resolve();
        yield bytes;
      }
      const got = await store.receive(org, one());
      if (!got.ok) throw new Error(got.code);
      await store.place(got.file);
      const sha256 = createHash("sha256").update(bytes).digest("hex");
      const full: IiifSource = {
        organizationId: org,
        sha256,
        size: bytes.length,
        mediaType: "image/jpeg",
      };
      const capped: IiifSource = { ...full, largestSide: 650 };

      const info = await iiifInformation(store, capped, "https://archive.example.org/iiif/3/c1");
      expect(info.ok && [info.value.width, info.value.height]).toEqual([650, 350]);
      const max = await iiifImage(store, renderer, capped, request("full", "max"));
      expect(max.ok && decodeJpeg(max.value.jpeg)).toMatchObject({ width: 650, height: 350 });
      // Asking for the full size is asking to scale up: refused, as the spec says.
      const bigger = await iiifImage(store, renderer, capped, request("full", "1300,"));
      expect(bigger).toMatchObject({ ok: false, problem: "bad_request" });
      // A tile at full detail of the copy is a quarter of the full image's detail.
      const tile = await iiifImage(store, renderer, capped, request("0,0,325,350", "max"));
      expect(tile.ok && decodeJpeg(tile.value.jpeg)).toMatchObject({ width: 325, height: 350 });
      if (tile.ok) {
        // Its right edge is the full image's middle: red about half.
        const image = decodeJpeg(tile.value.jpeg);
        const red = image.data[(10 * image.width + image.width - 1) * 4] ?? 0;
        expect(red).toBeGreaterThan(100);
        expect(red).toBeLessThan(155);
      }
      // Without the cap: the full size, cached apart.
      const uncapped = await iiifInformation(store, full, "https://archive.example.org/iiif/3/c1");
      expect(uncapped.ok && [uncapped.value.width, uncapped.value.height]).toEqual([1300, 700]);
      // A cap that isn't one gives no image service, never the full size.
      const bad = await iiifInformation(
        store,
        { ...full, largestSide: 5 },
        "https://x.example.org/",
      );
      expect(bad).toMatchObject({ ok: false, problem: "unrenderable" });
    },
  );

  it("names a capped rendering apart from a full one, and from an adjusted one", () => {
    expect(iiifCacheKey("full/max/0/default.jpg", "cap650")).not.toBe(
      iiifCacheKey("full/max/0/default.jpg"),
    );
    expect(iiifCacheKey("full/max/0/default.jpg", "a1-o2-cap650")).not.toBe(
      iiifCacheKey("full/max/0/default.jpg", "a1-o2"),
    );
  });
});

describe("the name watermark (T-158d)", () => {
  let dir: string;
  let store: FileStore;
  let renderer: ThumbnailRenderer;
  const org: OrganizationId = newOrganizationId();

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), "oculus-mark-"));
    store = await openFileStore({ dir });
    renderer = createThumbnailRenderer();
  });
  afterAll(async () => {
    await renderer.close();
    rmSync(dir, { recursive: true, force: true });
  });

  const request = (region: string, size: string) => ({
    region,
    size,
    rotation: "0",
    quality: "default",
    format: "jpg",
  });

  it("draws white dots and their shadow at the opacity, only where the cells are", () => {
    const image = { width: 4, height: 2, data: new Uint8Array(4 * 2 * 4).fill(100) };
    applyPostSteps(image, {
      turns: 0,
      flip: false,
      greyscale: false,
      mark: { cells: ["w.", ".s"], x: 0, y: 0, dotX: 2, dotY: 1, opacity: 0.5 },
    });
    // Cell (0, 0) covers pixels 0 and 1 of the first row: halfway to white.
    expect(pixel(image, 0, 0)).toEqual([178, 178, 178]);
    expect(pixel(image, 1, 0)).toEqual([178, 178, 178]);
    expect(pixel(image, 2, 0)).toEqual([100, 100, 100]);
    // The shadow cell (1, 1): towards black at 0.6 of the opacity.
    expect(pixel(image, 2, 1)).toEqual([70, 70, 70]);
    expect(pixel(image, 0, 1)).toEqual([100, 100, 100]);
  });

  it("refuses a watermark that isn't what the service sends", () => {
    const base = { turns: 0, flip: false, greyscale: false };
    const good = { cells: ["w."], x: 0, y: 0, dotX: 1, dotY: 1, opacity: 1 };
    for (const mark of [
      "w",
      { ...good, cells: [] },
      { ...good, cells: ["w.", "w"] },
      { ...good, cells: ["wx"] },
      { ...good, dotX: 0 },
      { ...good, opacity: 2 },
      { ...good, x: Number.NaN },
      { ...good, cells: ["w".repeat(600)] },
      { ...good, cells: Array.from({ length: 65 }, () => "w") },
    ]) {
      expect(() => checkPostSteps({ ...base, mark })).toThrow(ImageRefused);
    }
    expect(checkPostSteps({ ...base, mark: good })).toMatchObject({ mark: good });
    // A logo's cells (T-158d2b2b): up to 48 rows and their shadow pass.
    const logo = { ...good, cells: Array.from({ length: 49 }, () => "w".repeat(193)) };
    expect(checkPostSteps({ ...base, mark: logo })).toMatchObject({ mark: logo });
  });

  it(
    "marks every rendering in the same place of the whole picture, and caches it apart",
    { timeout: 60_000 },
    async () => {
      forgetIiifMemory();
      const bytes = makeJpeg(1300, 700);
      async function* one(): AsyncIterable<Uint8Array> {
        await Promise.resolve();
        yield bytes;
      }
      const got = await store.receive(org, one());
      if (!got.ok) throw new Error(got.code);
      await store.place(got.file);
      const sha256 = createHash("sha256").update(bytes).digest("hex");
      const plain: IiifSource = {
        organizationId: org,
        sha256,
        size: bytes.length,
        mediaType: "image/jpeg",
      };
      const marked: IiifSource = {
        ...plain,
        watermark: {
          text: "Invented Harbour Society",
          mark: { kind: "name", position: "center", opacity: 100 },
        },
      };
      const before = await iiifImage(store, renderer, plain, request("full", "650,"));
      const after = await iiifImage(store, renderer, marked, request("full", "650,"));
      if (!before.ok || !after.ok) throw new Error("not rendered");
      const a = decodeJpeg(before.value.jpeg);
      const b = decodeJpeg(after.value.jpeg);
      expect([b.width, b.height]).toEqual([650, 350]);
      // Somewhere in the middle row of the mark a dot is white; the corners are untouched.
      const whitest = (image: typeof a, y: number) => {
        let most = 0;
        for (let x = 0; x < image.width; x++) {
          const [r = 0, g = 0, bl = 0] = pixel(image, x, y);
          most = Math.max(most, Math.min(r, g, bl));
        }
        return most;
      };
      expect(whitest(b, 175)).toBeGreaterThan(whitest(a, 175) + 60);
      expect(pixel(b, 2, 2)).toEqual(pixel(a, 2, 2));
      expect(pixel(b, 647, 347)).toEqual(pixel(a, 647, 347));
      // A tile away from the mark is the same as without it.
      const tileA = await iiifImage(store, renderer, plain, request("0,0,256,128", "256,"));
      const tileB = await iiifImage(store, renderer, marked, request("0,0,256,128", "256,"));
      if (!tileA.ok || !tileB.ok) throw new Error("not rendered");
      expect(Buffer.from(tileB.value.jpeg).equals(Buffer.from(tileA.value.jpeg))).toBe(true);
      // A tile over the middle is marked.
      const midA = await iiifImage(store, renderer, plain, request("520,300,260,100", "260,"));
      const midB = await iiifImage(store, renderer, marked, request("520,300,260,100", "260,"));
      if (!midA.ok || !midB.ok) throw new Error("not rendered");
      expect(Buffer.from(midB.value.jpeg).equals(Buffer.from(midA.value.jpeg))).toBe(false);
    },
  );
});

describe("straightening in the decoder and the image service (S-437d)", () => {
  let dir: string;
  let store: FileStore;
  let renderer: ThumbnailRenderer;
  const org: OrganizationId = newOrganizationId();

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), "oculus-straight-"));
    store = await openFileStore({ dir });
    renderer = createThumbnailRenderer();
  });
  afterAll(async () => {
    await renderer.close();
    rmSync(dir, { recursive: true, force: true });
  });

  const request = (region: string, size: string) => ({
    region,
    size,
    rotation: "0",
    quality: "default",
    format: "jpg",
  });

  it("keeps the picture as it is for no angle, and turns about the centre given", () => {
    const image = labelled();
    const same = applyPostSteps(image, {
      turns: 0,
      flip: false,
      greyscale: false,
      straighten: { angle: 0, x: 1.5, y: 1, width: 3, height: 2 },
    });
    expect(pixel(same, 0, 0)).toEqual(pixel(labelled(), 0, 0));
    expect(pixel(same, 2, 1)).toEqual(pixel(labelled(), 2, 1));
    expect(() =>
      checkPostSteps({
        turns: 0,
        flip: false,
        greyscale: false,
        straighten: { angle: 50, x: 1, y: 1, width: 3, height: 2 },
      }),
    ).toThrow(ImageRefused);
    expect(() =>
      checkPostSteps({
        turns: 0,
        flip: false,
        greyscale: false,
        straighten: { angle: 2, x: 1, y: 1, width: 0.5, height: 2 },
      }),
    ).toThrow(ImageRefused);
  });

  it.each([6, 45])(
    "renders the picture turned by %i degrees, a tile of it matching the whole, and its thumbnail",
    { timeout: 60_000 },
    async (angle) => {
      forgetIiifMemory();
      const bytes = makeJpeg(1300, 700);
      async function* one(): AsyncIterable<Uint8Array> {
        await Promise.resolve();
        yield bytes;
      }
      const got = await store.receive(org, one());
      if (!got.ok) throw new Error(got.code);
      await store.place(got.file);
      const sha256 = createHash("sha256").update(bytes).digest("hex");
      const source: IiifSource = {
        organizationId: org,
        sha256,
        size: bytes.length,
        mediaType: "image/jpeg",
        adjust: recipe({ angle }),
      };
      const info = await iiifInformation(store, source, "https://archive.example.org/iiif/3/s1");
      if (!info.ok) throw new Error("no info");
      expect(info.value.width).toBeLessThan(1300);
      expect(info.value.height).toBeLessThan(700);
      const { width: W, height: H } = info.value;
      const whole = await iiifImage(store, renderer, source, request("full", "max"));
      if (!whole.ok) throw new Error(`not rendered ${JSON.stringify(whole)}`);
      const full = decodeJpeg(whole.value.jpeg);
      expect([full.width, full.height]).toEqual([W, H]);
      // The centre keeps the original centre's colour (red and green about half).
      const [r = 0, g = 0] = pixel(full, Math.floor(W / 2), Math.floor(H / 2));
      expect(Math.abs(r - 128)).toBeLessThan(20);
      expect(Math.abs(g - 128)).toBeLessThan(20);
      // Turned clockwise, the top left corner comes from lower down the
      // original than the top right (green grows down the original).
      const [, gLeft = 0] = pixel(full, 2, 2);
      const [, gRight = 0] = pixel(full, W - 3, 2);
      expect(gLeft).toBeGreaterThan(gRight + 10);
      // A tile is the same part of the whole.
      const tile = await iiifImage(store, renderer, source, request("200,200,256,128", "256,"));
      if (!tile.ok) throw new Error("tile not rendered");
      const t = decodeJpeg(tile.value.jpeg);
      let diff = 0;
      for (let y = 4; y < 124; y += 8) {
        for (let x = 4; x < 252; x += 8) {
          const a = pixel(t, x, y);
          const b = pixel(full, 200 + x, 200 + y);
          diff += Math.abs((a[0] ?? 0) - (b[0] ?? 0)) + Math.abs((a[1] ?? 0) - (b[1] ?? 0));
        }
      }
      expect(diff / (15 * 31 * 2)).toBeLessThan(6);
      // The thumbnail is straightened too (a region job).
      const fd = await store.openContentDescriptor(org, sha256, bytes.length);
      if (fd === undefined) throw new Error("no copy");
      const { renderAdjustedThumbnail } = await import("./adjusted-thumbnails.js");
      try {
        const thumb = await renderAdjustedThumbnail({
          renderer,
          store,
          organizationId: org,
          sha256,
          bytes: bytes.length,
          mediaType: "image/jpeg",
          fd,
          box: 200,
          adjust: source.adjust,
        });
        if (!thumb.ok) throw new Error(`no thumbnail ${thumb.code}`);
        const small = decodeJpeg(thumb.jpeg);
        expect(small.width).toBe(200);
        expect(Math.abs(small.height - Math.round((200 * H) / W))).toBeLessThanOrEqual(1);
      } finally {
        closeSync(fd);
      }
    },
  );
});
