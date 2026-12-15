// Preservation copies' images (T-144b4, D-546): each reader against the pixels
// an independent reader (Pillow, ImageMagick) found in the same file, the
// TIFF writer against TIFF 6.0's baseline rules (Part 1, sections 2 and 8),
// read back here field by field, and against JHOVE's TIFF module when an
// operator has installed it (`OCULUS_JHOVE`, its `jhove` script's full path;
// D-113: never bundled, so the gate runs without it). Every image here is
// invented.
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { COPY_FIXTURES } from "./preservation-images.fixtures.js";
import {
  COPY_LIMITS,
  PRESERVATION_COPIER,
  baselineTiff,
  decodeForCopy,
  type CopyImage,
} from "./preservation-images.js";

const bytesOf = (b64: string): Uint8Array => new Uint8Array(Buffer.from(b64, "base64"));

function rgbaOf(image: CopyImage): Uint8Array {
  const n = image.width * image.height;
  const out = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) {
    const c = image.channels;
    const p = image.data.subarray(i * c, i * c + c);
    const grey = c <= 2;
    out[i * 4] = p[0] ?? 0;
    out[i * 4 + 1] = grey ? (p[0] ?? 0) : (p[1] ?? 0);
    out[i * 4 + 2] = grey ? (p[0] ?? 0) : (p[2] ?? 0);
    out[i * 4 + 3] = c === 2 ? (p[1] ?? 0) : c === 4 ? (p[3] ?? 0) : 255;
  }
  return out;
}

interface Tiff {
  readonly fields: Map<number, { type: number; values: number[] | string }>;
  readonly tags: number[];
  readonly width: number;
  readonly height: number;
  readonly samples: number;
  readonly pixels: Uint8Array;
}

/**
 * Reads a TIFF the way TIFF 6.0 describes it, failing on anything a baseline
 * reader need not accept: a little- or big-endian header, one IFD, entries in
 * ascending tag order, every offset even and inside the file, the fields a
 * baseline image must have, uncompressed chunky 8-bit samples, strips that
 * cover the image exactly.
 */
function readBaselineTiff(t: Uint8Array): Tiff {
  const v = new DataView(t.buffer, t.byteOffset, t.byteLength);
  const le = t[0] === 0x49 && t[1] === 0x49;
  expect(le || (t[0] === 0x4d && t[1] === 0x4d)).toBe(true);
  expect(v.getUint16(2, le)).toBe(42);
  const ifd = v.getUint32(4, le);
  expect(ifd % 2).toBe(0);
  expect(ifd + 2).toBeLessThanOrEqual(t.length);
  const n = v.getUint16(ifd, le);
  expect(n).toBeGreaterThan(0);
  const fields = new Map<number, { type: number; values: number[] | string }>();
  const tags: number[] = [];
  const size: Record<number, number> = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8 };
  for (let i = 0; i < n; i++) {
    const e = ifd + 2 + i * 12;
    const tag = v.getUint16(e, le);
    const type = v.getUint16(e + 2, le);
    const count = v.getUint32(e + 4, le);
    expect(size[type], `type of ${String(tag)}`).toBeDefined();
    const bytes = (size[type] ?? 1) * count;
    let at = e + 8;
    if (bytes > 4) {
      at = v.getUint32(e + 8, le);
      expect(at % 2, `offset of ${String(tag)}`).toBe(0);
      expect(at + bytes).toBeLessThanOrEqual(t.length);
    }
    if (tags.length > 0) expect(tag).toBeGreaterThan(tags[tags.length - 1] ?? 0);
    tags.push(tag);
    if (type === 2) {
      const text = String.fromCharCode(...t.subarray(at, at + count));
      expect(text.endsWith("\0")).toBe(true);
      fields.set(tag, { type, values: text.slice(0, -1) });
      continue;
    }
    const values: number[] = [];
    for (let k = 0; k < (type === 5 ? count * 2 : count); k++) {
      if (type === 3) values.push(v.getUint16(at + k * 2, le));
      else if (type === 1) values.push(t[at + k] ?? 0);
      else values.push(v.getUint32(at + k * 4, le));
    }
    fields.set(tag, { type, values });
  }
  expect(v.getUint32(ifd + 2 + n * 12, le), "one image only").toBe(0);
  const one = (tag: number): number => {
    const f = fields.get(tag);
    expect(f, `field ${String(tag)}`).toBeDefined();
    const values = f?.values;
    expect(Array.isArray(values)).toBe(true);
    return (values as number[])[0] ?? NaN;
  };
  // Baseline's required fields (TIFF 6.0, section 8 and the classes' lists).
  const width = one(256);
  const height = one(257);
  expect(one(259), "uncompressed").toBe(1);
  const photometric = one(262);
  expect([1, 2]).toContain(photometric);
  const samples = fields.has(277) ? one(277) : 1;
  const bits = fields.get(258)?.values as number[];
  expect(bits).toHaveLength(samples);
  for (const b of bits) expect(b).toBe(8);
  const extra = fields.has(338) ? (fields.get(338)?.values as number[]) : [];
  expect(samples).toBe((photometric === 2 ? 3 : 1) + extra.length);
  for (const x of extra) expect([0, 1, 2]).toContain(x);
  if (fields.has(284)) expect(one(284), "chunky").toBe(1);
  for (const tag of [282, 283]) {
    const r = fields.get(tag);
    expect(r?.type).toBe(5);
    expect((r?.values as number[])[1]).toBeGreaterThan(0);
    expect((r?.values as number[])[0]).toBeGreaterThan(0);
  }
  expect([1, 2, 3]).toContain(one(296));
  const rows = fields.has(278) ? one(278) : height;
  const offsets = fields.get(273)?.values as number[];
  const counts = fields.get(279)?.values as number[];
  const strips = Math.ceil(height / Math.min(rows, height));
  expect(offsets).toHaveLength(strips);
  expect(counts).toHaveLength(strips);
  const rowBytes = width * samples;
  const pixels = new Uint8Array(rowBytes * height);
  let filled = 0;
  offsets.forEach((o, s) => {
    const want = Math.min(rows, height - s * rows) * rowBytes;
    expect(counts[s]).toBe(want);
    expect(o % 2, "strip offsets are even").toBe(0);
    expect(o + want).toBeLessThanOrEqual(t.length);
    pixels.set(t.subarray(o, o + want), filled);
    filled += want;
  });
  expect(filled).toBe(pixels.length);
  // Only baseline fields are written.
  const baseline = new Set([
    254, 256, 257, 258, 259, 262, 273, 274, 277, 278, 279, 282, 283, 284, 296, 305, 306, 315, 338,
  ]);
  for (const tag of tags) expect(baseline.has(tag), `field ${String(tag)} is baseline`).toBe(true);
  return { fields, tags, width, height, samples, pixels };
}

describe("reading the originals", () => {
  for (const fixture of COPY_FIXTURES) {
    it(`reads ${fixture.name} as Pillow or ImageMagick does`, () => {
      const decoded = decodeForCopy(bytesOf(fixture.base64), fixture.mediaType);
      expect(decoded.ok, decoded.ok ? "" : decoded.detail).toBe(true);
      if (!decoded.ok) return;
      expect(decoded.image.width).toBe(fixture.width);
      expect(decoded.image.height).toBe(fixture.height);
      expect(Buffer.from(rgbaOf(decoded.image)).toString("base64")).toBe(fixture.rgba);
    });
  }

  it("keeps the resolution a bitmap states, as an exact fraction", () => {
    const pil = COPY_FIXTURES.find((f) => f.name === "rle4.bmp");
    const decoded = decodeForCopy(bytesOf(pil?.base64 ?? ""), "image/bmp");
    expect(decoded.ok && decoded.image.resolution).toEqual({
      unit: "centimeter",
      x: [2835, 100],
      y: [2835, 100],
    });
  });

  it("refuses an image past the size cap before making room for its pixels", () => {
    // A bitmap header claiming 30,000 × 30,000 pixels in a few dozen bytes.
    const b = new Uint8Array(54);
    b.set([0x42, 0x4d]);
    const v = new DataView(b.buffer);
    v.setUint32(10, 54, true);
    v.setUint32(14, 40, true);
    v.setInt32(18, 30_000, true);
    v.setInt32(22, 30_000, true);
    v.setUint16(26, 1, true);
    v.setUint16(28, 24, true);
    const decoded = decodeForCopy(b, "image/bmp");
    expect(decoded).toMatchObject({ ok: false, reason: "too_large" });
    expect(decodeForCopy(b, "image/bmp", { maxPixels: 10, maxSide: 4 })).toMatchObject({
      ok: false,
      reason: "too_large",
    });
  });

  it("calls formats it can't read unsupported, and broken ones damaged", () => {
    expect(decodeForCopy(new Uint8Array(100), "image/heic")).toMatchObject({
      ok: false,
      reason: "unsupported",
    });
    expect(decodeForCopy(new Uint8Array([0x42, 0x4d, 0, 0]), "image/bmp")).toMatchObject({
      ok: false,
      reason: "damaged",
    });
    expect(decodeForCopy(new Uint8Array(10), "image/vnd.adobe.photoshop")).toMatchObject({
      ok: false,
      reason: "damaged",
    });
  });

  it("refuses Photoshop images a baseline TIFF can't hold unchanged", () => {
    for (const [depth, mode, name] of [
      [8, 4, "CMYK"],
      [16, 3, "16-bit RGB"],
      [8, 9, "Lab"],
      [8, 8, "duotone"],
    ] as const) {
      const decoded = decodeForCopy(psd({ depth, mode, channels: 4 }), "image/vnd.adobe.photoshop");
      expect(decoded, name).toMatchObject({ ok: false, reason: "unsupported" });
    }
  });

  it("reads a 1-bit Photoshop bitmap as black and white", () => {
    // 10 × 2: 1 is black. Raw rows of 2 bytes.
    const rows = [0b1010_0000, 0b1100_0000, 0b0000_0000, 0b0100_0000];
    const decoded = decodeForCopy(
      psd({ depth: 1, mode: 0, channels: 1, width: 10, height: 2, pixels: rows }),
      "image/vnd.adobe.photoshop",
    );
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;
    expect(decoded.image.channels).toBe(1);
    expect(Array.from(decoded.image.data)).toEqual([
      0, 255, 0, 255, 255, 255, 255, 255, 0, 0, 255, 255, 255, 255, 255, 255, 255, 255, 255, 0,
    ]);
  });

  it("reads an indexed Photoshop image through its palette", () => {
    const palette = new Array<number>(768).fill(0);
    palette[1] = 200; // red of colour 1
    palette[256 + 1] = 100; // green of colour 1
    palette[512 + 2] = 50; // blue of colour 2
    const decoded = decodeForCopy(
      psd({
        depth: 8,
        mode: 2,
        channels: 1,
        width: 2,
        height: 1,
        pixels: [1, 2],
        modeData: palette,
      }),
      "image/vnd.adobe.photoshop",
    );
    expect(decoded.ok && Array.from(decoded.image.data)).toEqual([200, 100, 0, 0, 0, 50]);
    const none = psd({ depth: 8, mode: 2, channels: 1, width: 2, height: 1, pixels: [1, 2] });
    expect(decodeForCopy(none, "image/vnd.adobe.photoshop")).toMatchObject({ reason: "damaged" });
  });

  it("reads a Photoshop resolution as pixels per inch, whatever unit it is shown in", () => {
    // ResolutionInfo for 100 pixels per centimetre: stored as 254 px/inch, shown in cm.
    const info = Buffer.alloc(16);
    info.writeUInt32BE(254 * 65536, 0);
    info.writeUInt16BE(2, 4);
    info.writeUInt16BE(2, 6);
    info.writeUInt32BE(254 * 65536, 8);
    info.writeUInt16BE(2, 12);
    info.writeUInt16BE(2, 14);
    const header = Buffer.alloc(12);
    header.write("8BIM", 0, "latin1");
    header.writeUInt16BE(0x03ed, 4);
    header.writeUInt32BE(16, 8); // an empty name (2 bytes), then the size
    const resource = Buffer.concat([header, info]);
    const decoded = decodeForCopy(
      psd({
        depth: 8,
        mode: 1,
        channels: 1,
        width: 2,
        height: 1,
        pixels: [1, 2],
        resources: resource,
      }),
      "image/vnd.adobe.photoshop",
    );
    expect(decoded.ok && decoded.image.resolution).toEqual({
      unit: "inch",
      x: [254, 1],
      y: [254, 1],
    });
  });

  it("says when a Photoshop file's extra channels are left out", () => {
    const psda = COPY_FIXTURES.find((f) => f.name === "psda.psd");
    const decoded = decodeForCopy(bytesOf(psda?.base64 ?? ""), "image/vnd.adobe.photoshop");
    expect(decoded.ok && decoded.image.leftOut?.[0]).toMatch(/^1 extra channel /);
  });

  it("refuses bit fields that overlap or are wider than a pixel", () => {
    const bmp16 = (masks: readonly number[]): Uint8Array => {
      const b = Buffer.alloc(14 + 40 + 12 + 4);
      b.write("BM", 0, "latin1");
      b.writeUInt32LE(14 + 40 + 12, 10);
      b.writeUInt32LE(40, 14);
      b.writeInt32LE(1, 18);
      b.writeInt32LE(1, 22);
      b.writeUInt16LE(1, 26);
      b.writeUInt16LE(16, 28);
      b.writeUInt32LE(3, 30);
      masks.forEach((m, i) => b.writeUInt32LE(m, 54 + i * 4));
      return new Uint8Array(b);
    };
    expect(decodeForCopy(bmp16([0xf800, 0x07e0, 0x001f]), "image/bmp").ok).toBe(true);
    expect(decodeForCopy(bmp16([0xf800, 0x0fe0, 0x001f]), "image/bmp")).toMatchObject({
      reason: "damaged",
    });
    expect(decodeForCopy(bmp16([0xff0000, 0x07e0, 0x001f]), "image/bmp")).toMatchObject({
      reason: "damaged",
    });
  });

  it("refuses a PackBits row that runs long or short", () => {
    // 2 × 1 greyscale, RLE: a literal of 3 bytes for a 2-byte row.
    const long = psd({
      depth: 8,
      mode: 1,
      channels: 1,
      width: 2,
      height: 1,
      rle: [[2, 1, 2, 3]],
    });
    expect(decodeForCopy(long, "image/vnd.adobe.photoshop")).toMatchObject({
      ok: false,
      reason: "damaged",
    });
    const short = psd({ depth: 8, mode: 1, channels: 1, width: 2, height: 1, rle: [[0, 9]] });
    expect(decodeForCopy(short, "image/vnd.adobe.photoshop")).toMatchObject({
      ok: false,
      reason: "damaged",
    });
  });

  it("never throws on damaged originals", () => {
    let seed = 7;
    const random = (): number => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return seed / 0x7fffffff;
    };
    for (const fixture of COPY_FIXTURES) {
      const good = bytesOf(fixture.base64);
      for (let k = 0; k < 60; k++) {
        const b = Uint8Array.from(good);
        const changes = 1 + Math.floor(random() * 6);
        for (let c = 0; c < changes; c++) {
          b[Math.floor(random() * b.length)] = Math.floor(random() * 256);
        }
        const cut = random() < 0.3 ? b.subarray(0, Math.floor(random() * b.length)) : b;
        const decoded = decodeForCopy(cut, fixture.mediaType, {
          maxPixels: 1_000_000,
          maxSide: 4096,
        });
        if (decoded.ok) {
          const { width, height, channels, data } = decoded.image;
          expect(data.length).toBe(width * height * channels);
        } else {
          expect(["damaged", "unsupported", "too_large"]).toContain(decoded.reason);
        }
      }
    }
  });
});

describe("writing the baseline TIFF", () => {
  it("writes every fixture as a baseline TIFF holding the same pixels", () => {
    for (const fixture of COPY_FIXTURES) {
      const decoded = decodeForCopy(bytesOf(fixture.base64), fixture.mediaType);
      if (!decoded.ok) throw new Error(fixture.name);
      const tiff = readBaselineTiff(baselineTiff(decoded.image));
      expect(tiff.width).toBe(fixture.width);
      expect(tiff.height).toBe(fixture.height);
      const back: CopyImage = {
        width: tiff.width,
        height: tiff.height,
        channels: tiff.samples as 1 | 2 | 3 | 4,
        data: tiff.pixels,
      };
      expect(Buffer.from(rgbaOf(back)).toString("base64"), fixture.name).toBe(fixture.rgba);
      expect(tiff.fields.get(305)?.values).toBe(`Oculus (${PRESERVATION_COPIER})`);
    }
  });

  it("writes alpha only when some pixel isn't opaque, as unassociated alpha", () => {
    const opaque: CopyImage = {
      width: 2,
      height: 1,
      channels: 4,
      data: Uint8Array.of(1, 2, 3, 255, 4, 5, 6, 255),
    };
    const t1 = readBaselineTiff(baselineTiff(opaque));
    expect(t1.samples).toBe(3);
    expect(t1.fields.has(338)).toBe(false);
    expect(Array.from(t1.pixels)).toEqual([1, 2, 3, 4, 5, 6]);
    const clear: CopyImage = { ...opaque, data: Uint8Array.of(1, 2, 3, 0, 4, 5, 6, 255) };
    const t2 = readBaselineTiff(baselineTiff(clear));
    expect(t2.samples).toBe(4);
    expect(t2.fields.get(338)?.values).toEqual([2]);
    const grey: CopyImage = { width: 1, height: 1, channels: 2, data: Uint8Array.of(9, 10) };
    const t3 = readBaselineTiff(baselineTiff(grey));
    expect(t3.fields.get(262)?.values).toEqual([1]);
    expect(t3.samples).toBe(2);
  });

  it("states no invented resolution, and the original's when it had one", () => {
    const image: CopyImage = { width: 1, height: 1, channels: 1, data: Uint8Array.of(0) };
    const none = readBaselineTiff(baselineTiff(image));
    expect(none.fields.get(296)?.values).toEqual([1]);
    expect(none.fields.get(282)?.values).toEqual([1, 1]);
    const inch = readBaselineTiff(
      baselineTiff({ ...image, resolution: { unit: "inch", x: [300, 1], y: [600, 1] } }),
    );
    expect(inch.fields.get(296)?.values).toEqual([2]);
    expect(inch.fields.get(283)?.values).toEqual([600, 1]);
  });

  it("splits a larger image into strips of about 64 KiB, and the same pixels give the same bytes", () => {
    const width = 1000;
    const height = 70;
    const data = new Uint8Array(width * height * 3).map((_, i) => (i * 31) & 0xff);
    const image: CopyImage = { width, height, channels: 3, data };
    const bytes = baselineTiff(image);
    const tiff = readBaselineTiff(bytes);
    expect((tiff.fields.get(273)?.values as number[]).length).toBe(4);
    expect(tiff.fields.get(278)?.values).toEqual([21]);
    expect(Buffer.from(tiff.pixels).equals(Buffer.from(data))).toBe(true);
    expect(Buffer.from(baselineTiff(image)).equals(Buffer.from(bytes))).toBe(true);
  });

  it("starts every strip on a word boundary, also with an odd row length", () => {
    const image: CopyImage = {
      width: 1,
      height: 30_000,
      channels: 3,
      data: new Uint8Array(90_000).map((_, i) => i & 0xff),
    };
    const tiff = readBaselineTiff(baselineTiff(image));
    const offsets = tiff.fields.get(273)?.values as number[];
    expect(offsets.length).toBeGreaterThan(1);
    for (const o of offsets) expect(o % 2).toBe(0);
  });

  it("keeps the copy limits shared hosting can afford", () => {
    expect(COPY_LIMITS.maxPixels * 4).toBeLessThanOrEqual(100_000_000);
  });

  const jhove = process.env.OCULUS_JHOVE?.trim();
  // JHOVE's TIFF module, when an operator installed it (D-113): the
  // standard's own checker. Not in the gate (never bundled).
  it.runIf(jhove !== undefined && jhove !== "")(
    "is well-formed and valid baseline TIFF to JHOVE, when JHOVE is installed",
    () => {
      const dir = mkdtempSync(join(tmpdir(), "oculus-jhove-"));
      try {
        for (const fixture of COPY_FIXTURES) {
          const decoded = decodeForCopy(bytesOf(fixture.base64), fixture.mediaType);
          if (!decoded.ok) throw new Error(fixture.name);
          const file = join(dir, `${fixture.name}.tif`);
          writeFileSync(file, baselineTiff(decoded.image));
          const report = execFileSync(jhove ?? "", ["-m", "TIFF-hul", "-h", "text", file], {
            encoding: "utf8",
            timeout: 60_000,
          });
          expect(report, fixture.name).toMatch(/Status: Well-Formed and valid/);
          expect(report, fixture.name).toMatch(/Profile: .*Baseline/);
        }
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    },
  );
});

/** An invented Photoshop file: header, empty sections, a merged image raw or RLE. */
function psd(o: {
  depth: number;
  mode: number;
  channels: number;
  width?: number;
  height?: number;
  pixels?: readonly number[];
  rle?: readonly (readonly number[])[];
  /** Colour mode data: an indexed image's 768-byte palette. */
  modeData?: readonly number[];
  /** Image resources, whole. */
  resources?: Buffer;
}): Uint8Array {
  const width = o.width ?? 2;
  const height = o.height ?? 2;
  const head = Buffer.alloc(26);
  head.write("8BPS", 0, "latin1");
  head.writeUInt16BE(1, 4);
  head.writeUInt16BE(o.channels, 12);
  head.writeUInt32BE(height, 14);
  head.writeUInt32BE(width, 18);
  head.writeUInt16BE(o.depth, 22);
  head.writeUInt16BE(o.mode, 24);
  const modeData = Buffer.from(o.modeData ?? []);
  const modeLength = Buffer.alloc(4);
  modeLength.writeUInt32BE(modeData.length);
  const resources = o.resources ?? Buffer.alloc(0);
  const resourcesLength = Buffer.alloc(4);
  resourcesLength.writeUInt32BE(resources.length);
  const sections = Buffer.concat([
    modeLength,
    modeData,
    resourcesLength,
    resources,
    Buffer.alloc(4),
  ]);
  let image: Buffer;
  if (o.rle !== undefined) {
    const counts = Buffer.alloc(o.rle.length * 2);
    o.rle.forEach((row, i) => counts.writeUInt16BE(row.length, i * 2));
    image = Buffer.concat([Buffer.from([0, 1]), counts, Buffer.from(o.rle.flat())]);
  } else {
    image = Buffer.concat([Buffer.from([0, 0]), Buffer.from(o.pixels ?? new Array(64).fill(0))]);
  }
  return new Uint8Array(Buffer.concat([head, sections, image]));
}
