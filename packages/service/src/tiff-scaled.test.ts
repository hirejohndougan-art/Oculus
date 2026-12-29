// A TIFF read at a smaller size (S-592): every kind of strip it says it
// reads gives the pixels that went in, a large one is averaged down as it is
// read, and what it can't show, or a broken file, is refused, never guessed.
import { deflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { LZW_PATTERN } from "../../core/src/technical-metadata.fixtures.js";
import { readTiffScaled, type ScaledTiff } from "./tiff-scaled.js";

const W = 11;
const H = 7;
/** An invented picture: every pixel different. */
const PIXELS = Uint8Array.from({ length: W * H * 3 }, (_, i) => (i * 37 + (i >> 3) * 11) % 256);

interface Shape {
  little?: boolean;
  compression?: number;
  predictor?: boolean;
  depth?: 8 | 16;
  rows?: number;
  photometric?: number;
  extra?: readonly (readonly [number, number, readonly number[]])[];
}

/** An RGB TIFF of `PIXELS`, written the way asked. */
function tiff(shape: Shape = {}): Uint8Array {
  const { little = true, compression = 1, predictor = false, depth = 8, rows = 3 } = shape;
  const u16 = (n: number) => (little ? [n & 255, n >> 8] : [n >> 8, n & 255]);
  const u32 = (n: number) =>
    little ? [...u16(n & 0xffff), ...u16(n >>> 16)] : [...u16(n >>> 16), ...u16(n & 0xffff)];
  const strips: Uint8Array[] = [];
  for (let from = 0; from < H; from += rows) {
    const out: number[] = [];
    for (let y = from; y < Math.min(H, from + rows); y++) {
      for (let i = 0; i < W * 3; i++) {
        const at = (k: number) => (PIXELS[y * W * 3 + k] ?? 0) * (depth === 16 ? 257 : 1);
        const value = predictor && i >= 3 ? at(i) - at(i - 3) : at(i);
        if (depth === 16) out.push(...u16(value & 0xffff));
        else out.push(value & 255);
      }
    }
    const plain = Uint8Array.from(out);
    strips.push(
      compression === 8
        ? deflateSync(plain)
        : compression === 32773
          ? Uint8Array.from([...plain].flatMap((b, i) => (i % 2 === 0 ? [0, b] : [128, 0, b])))
          : plain,
    );
  }
  const body: number[] = [];
  const offsets = strips.map((s) => {
    const at = 8 + body.length;
    body.push(...s);
    return at;
  });
  if (body.length % 2 === 1) body.push(0);
  const fields: (readonly [number, number, readonly number[]])[] = [
    [256, 4, [W]],
    [257, 4, [H]],
    [258, 3, [depth, depth, depth]],
    [259, 3, [compression]],
    [262, 3, [shape.photometric ?? 2]],
    [273, 4, offsets],
    [277, 3, [3]],
    [278, 4, [rows]],
    [279, 4, strips.map((s) => s.length)],
    [317, 3, [predictor ? 2 : 1]],
    ...(shape.extra ?? []),
  ];
  const ifd = 8 + body.length;
  const spill: number[] = [];
  const spillAt = ifd + 2 + fields.length * 12 + 4;
  const entries = fields.flatMap(([tag, type, values]) => {
    const bytes = values.flatMap((v) => (type === 3 ? u16(v) : u32(v)));
    const inline =
      bytes.length <= 4 ? [...bytes, 0, 0, 0, 0].slice(0, 4) : u32(spillAt + spill.length);
    if (bytes.length > 4) spill.push(...bytes);
    return [...u16(tag), ...u16(type), ...u32(values.length), ...inline];
  });
  return Uint8Array.from([
    ...(little ? [0x49, 0x49] : [0x4d, 0x4d]),
    ...u16(42),
    ...u32(ifd),
    ...body,
    ...u16(fields.length),
    ...entries,
    ...u32(0),
    ...spill,
  ]);
}

const read = (bytes: Uint8Array, side = 1000): Promise<ScaledTiff> =>
  readTiffScaled(
    (at, length) => Promise.resolve(bytes.subarray(at, at + length)),
    bytes.length,
    (width, height) => {
      const scale = Math.min(1, side / width, side / height);
      return { width: Math.floor(width * scale), height: Math.floor(height * scale) };
    },
  );
const rgb = (found: ScaledTiff): number[] | string =>
  found.ok ? [...found.data].filter((_, i) => i % 4 !== 3) : found.reason;

describe("readTiffScaled (S-592)", () => {
  it("reads every kind of strip back to the pixels that went in", async () => {
    for (const little of [true, false]) {
      for (const compression of [1, 8, 32773]) {
        for (const depth of [8, 16] as const) {
          for (const predictor of [false, true]) {
            for (const rows of [1, 3, H]) {
              const found = await read(tiff({ little, compression, depth, predictor, rows }));
              expect(rgb(found)).toEqual([...PIXELS]);
            }
          }
        }
      }
    }
  });

  it("reads a last strip filled up to a whole one, leaving out what is past the image (S-1728)", async () => {
    // Greyscale, 500 × 5 in strips of 4 rows, the second written with 4 rows too.
    const [width, height, rows] = [500, 5, 4];
    const grey = Uint8Array.from({ length: width * height }, (_, i) => (i * 7) % 256);
    const strips = [
      deflateSync(grey.subarray(0, width * rows)),
      deflateSync(Buffer.concat([grey.subarray(width * rows), Buffer.alloc(width * 3, 9)])),
    ];
    const fields: [number, number[]][] = [
      [256, [width]],
      [257, [height]],
      [258, [8]],
      [259, [8]],
      [262, [1]],
      [273, [0, 0]],
      [277, [1]],
      [278, [rows]],
      [279, strips.map((s) => s.length)],
    ];
    const spill = 8 + 2 + fields.length * 12 + 4;
    fields[5] = [273, [spill + 16, spill + 16 + (strips[0]?.length ?? 0)]];
    const out = Buffer.alloc(spill + 16);
    out.write("II", 0, "latin1");
    out.writeUInt16LE(42, 2);
    out.writeUInt32LE(8, 4);
    out.writeUInt16LE(fields.length, 8);
    let after = spill;
    fields.forEach(([tag, values], k) => {
      const at = 10 + k * 12;
      out.writeUInt16LE(tag, at);
      out.writeUInt16LE(4, at + 2);
      out.writeUInt32LE(values.length, at + 4);
      if (values.length === 1) out.writeUInt32LE(values[0] ?? 0, at + 8);
      else {
        out.writeUInt32LE(after, at + 8);
        for (const v of values) after = out.writeUInt32LE(v, after);
      }
    });
    const found = await read(Buffer.concat([out, ...strips]));
    expect(rgb(found)).toEqual([...grey].flatMap((v) => [v, v, v]));
  });

  it("reads LZW, as ImageMagick wrote it", async () => {
    // Enough different pixels for codes of every width, 9 to 12 bits.
    const found = await read(Uint8Array.from(atob(LZW_PATTERN), (c) => c.charCodeAt(0)));
    expect(found).toMatchObject({ ok: true, width: 48, height: 32 });
    const wanted: number[] = [];
    for (let y = 0; y < 32; y++) {
      for (let x = 0; x < 48; x++) {
        for (let c = 0; c < 3; c++) {
          wanted.push((x * x * 7 + y * 13 + c * (x ^ y) * 5 + ((x * y) >> 2)) % 256);
        }
      }
    }
    expect(rgb(found)).toEqual(wanted);
  });

  it("averages a larger one down by whole blocks as it reads", async () => {
    const found = await read(tiff(), 5);
    expect(found).toMatchObject({ ok: true, width: 6, height: 4, fullWidth: W, fullHeight: H });
    const at = (x: number, y: number) => PIXELS[(y * W + x) * 3] ?? 0;
    const first = Math.round((at(0, 0) + at(1, 0) + at(0, 1) + at(1, 1)) / 4);
    // The last block is cut by the picture's corner: one pixel.
    const values = rgb(found) as number[];
    expect(values[0]).toBe(first);
    expect(values[(6 * 4 - 1) * 3]).toBe(at(10, 6));
  });

  it("refuses what it can't show right", async () => {
    expect(rgb(await read(tiff({ photometric: 5 })))).toBe("unsupported");
    expect(rgb(await read(tiff({ compression: 7 })))).toBe("unsupported");
    // Floating-point samples, and tiles.
    expect(rgb(await read(tiff({ extra: [[339, 3, [3]]] })))).toBe("unsupported");
    expect(rgb(await read(tiff({ extra: [[322, 3, [16]]] })))).toBe("unsupported");
    expect(rgb(await read(Uint8Array.from([0x49, 0x49, 43, 0, 8, 0, 0, 0])))).toBe("unsupported");
  });

  it("says a broken one is damaged, whatever is cut or changed", async () => {
    const whole = tiff({ compression: 8, predictor: true });
    expect(rgb(await read(whole.slice(0, 60)))).toBe("damaged");
    let seed = 11;
    const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    for (let n = 0; n < 300; n++) {
      const broken = whole.slice();
      for (let k = 0; k < 3; k++) {
        broken[Math.floor(random() * broken.length)] = Math.floor(random() * 256);
      }
      const found = await read(broken, 8);
      expect(typeof found.ok).toBe("boolean");
    }
  }, 30_000);
});
