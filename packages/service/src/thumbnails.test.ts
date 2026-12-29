// Thumbnails (M-003, T-072, D-097): reading sizes from headers as the
// format named, the limits, decoding JPEG, PNG, GIF and WebP and refusing
// everything else, decompression bombs refused before or at the inflate
// ceiling, the scaling, the decoder process's queue, time limit, closing
// and hard memory cap, and the third review's four repros. Every image is
// invented (images.fixtures.ts), and made here.
import { spawn, type ChildProcess } from "node:child_process";
import { EventEmitter } from "node:events";
import { createHash } from "node:crypto";
import { closeSync, openSync, readFileSync, readSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { monitorEventLoopDelay } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import { deflateSync } from "node:zlib";
import { afterAll, describe, expect, it } from "vitest";
import {
  THUMBNAIL_LIMITS,
  VIEW_LIMITS,
  DECODE_BUDGET_BYTES,
  DECODE_MEMORY_CAP_BYTES,
  DECODER_MARKER_FD,
  GIF_MAX_SUB_BLOCKS,
  KILL_HEADROOM_BYTES,
  THUMBNAIL_HEADER_BYTES,
  procMemory,
  spawnDecoder,
  precheckThumbnail,
  decodeAny,
  decodeImage,
  decodeJpegDc,
  JPEG_DC_SCALE,
  JPEG_SCALED_MIN_SIDE,
  gifExtent,
  planDecode,
  viewDimensions,
  fitInBox,
  imageDimensions,
  renderThumbnail,
  renderRegion,
  vp8lGroupBytes,
  withinLimits,
  WEBP_DECODER_MIN_VERSION,
  WEBP_WASM,
  instantiateWebp,
  decodeWebpWith,
  ImageRefused,
  type WebpExports,
} from "./thumbnail-worker.js";
import { DESCRIPTOR_PAUSE_MS, createThumbnailRenderer } from "./thumbnails.js";
import {
  alphBigTables,
  blockJpeg,
  decodeJpeg,
  encodeJpeg,
  flatJpeg,
  gifFrameOutside,
  gifManyFrames,
  jpegManyDri,
  pngEmptyIdats,
  pngEmptyTexts,
  pngShortTrns,
  webpManyChunks,
  hugeGif,
  hugeJpeg,
  makeGif,
  makeJpeg,
  makeLogoPng,
  makePng,
  pngBombs,
  pngOf,
  ihdr,
  jpegDriSlack,
  jpegSmuggles,
  jpegSofSlack,
  makeWebp,
  noiseJpeg,
  noisePng,
  pngFrom,
  vp8lBigTables,
  vp8lIncompleteCode,
  vp8lManyGroups,
  webpAttacks,
  zeroPng,
  webpHeader,
} from "./images.fixtures.js";
import { JPEG_DC_FIXTURES } from "./jpeg-dc.fixtures.js";

const renderers: { close(): Promise<void> }[] = [];
afterAll(async () => {
  for (const r of renderers) await r.close();
});

describe("image sizes from headers", () => {
  it("reads each format as named, and nothing as another format", () => {
    expect(imageDimensions("image/jpeg", makeJpeg(40, 30))).toEqual({ width: 40, height: 30 });
    expect(imageDimensions("image/png", makePng(41, 31))).toEqual({ width: 41, height: 31 });
    expect(imageDimensions("image/gif", makeGif(42, 32))).toEqual({ width: 42, height: 32 });
    expect(imageDimensions("image/webp", webpHeader(4000, 3000))).toEqual({
      width: 4000,
      height: 3000,
    });
    // Never guessed: a PNG read as a JPEG, a GIF or a WebP has no size.
    const png = makePng(8, 8);
    expect(imageDimensions("image/jpeg", png)).toBeUndefined();
    expect(imageDimensions("image/gif", png)).toBeUndefined();
    expect(imageDimensions("image/webp", png)).toBeUndefined();
    expect(imageDimensions("image/svg+xml", png)).toBeUndefined();
    expect(imageDimensions("image/png", Buffer.from("GIF89a<script>alert(1)</script>"))).toBe(
      undefined,
    );
    expect(imageDimensions("image/jpeg", Buffer.from([0xff, 0xd8, 0xff]))).toBeUndefined();
  });

  it("finds a JPEG's frame header after other segments, and none after the image data", () => {
    const real = makeJpeg(16, 12);
    const comment = Buffer.concat([
      Buffer.from([0xff, 0xfe, 0x10, 0x02]),
      Buffer.alloc(0x1000, 0x41),
    ]);
    const withComment = Buffer.concat([real.subarray(0, 2), comment, real.subarray(2)]);
    expect(imageDimensions("image/jpeg", withComment)).toEqual({ width: 16, height: 12 });
    const sosFirst = Buffer.from([0xff, 0xd8, 0xff, 0xda, 0x00, 0x08, 0, 0, 0, 0, 0, 0]);
    expect(imageDimensions("image/jpeg", sosFirst)).toBeUndefined();
  });

  it("holds sizes to the limits", () => {
    expect(withinLimits({ width: 7000, height: 7000 }, THUMBNAIL_LIMITS)).toBe(true);
    expect(withinLimits({ width: 7072, height: 7072 }, THUMBNAIL_LIMITS)).toBe(false);
    expect(withinLimits({ width: 20_001, height: 1 }, THUMBNAIL_LIMITS)).toBe(false);
    expect(withinLimits({ width: 0, height: 10 }, THUMBNAIL_LIMITS)).toBe(false);
    expect(withinLimits({ width: 10_000, height: 10_000 }, VIEW_LIMITS)).toBe(true);
    expect(withinLimits({ width: 10_001, height: 10_000 }, VIEW_LIMITS)).toBe(false);
    expect(withinLimits(undefined, VIEW_LIMITS)).toBe(false);
  });
});

describe("decoding", () => {
  it("decodes JPEG, PNG (8- and 16-bit, palette, interlaced) and a GIF's first frame", () => {
    expect(decodeImage("image/jpeg", makeJpeg(20, 10), THUMBNAIL_LIMITS)).toMatchObject({
      width: 20,
      height: 10,
    });
    expect(decodeImage("image/png", makePng(9, 7), THUMBNAIL_LIMITS)).toMatchObject({
      width: 9,
      height: 7,
    });
    // 16-bit grey, 3 × 2: rows with a filter byte each.
    const grey16 = pngOf(3, 2, deflateSync(Buffer.alloc(2 * (1 + 6), 0)), { depth: 16 });
    expect(decodeImage("image/png", grey16, THUMBNAIL_LIMITS).data.length).toBe(3 * 2 * 4);
    // Interlaced 8-bit grey, 9 × 9 (Adam7's seven passes, all filled).
    const passes = [
      [2, 2],
      [1, 2],
      [3, 1],
      [2, 3],
      [5, 2],
      [4, 5],
      [9, 4],
    ];
    const interlacedData = Buffer.concat(
      passes.map(([w = 0, h = 0]) => Buffer.alloc((w + 1) * h, 0)),
    );
    const interlaced = pngOf(9, 9, deflateSync(interlacedData), { interlace: 1 });
    expect(decodeImage("image/png", interlaced, THUMBNAIL_LIMITS)).toMatchObject({
      width: 9,
      height: 9,
    });
    const gif = decodeImage("image/gif", makeGif(6, 4), THUMBNAIL_LIMITS);
    expect(gif).toMatchObject({ width: 6, height: 4 });
    // The first frame: blue on the left (palette entry 1), not the second frame's black.
    expect([...gif.data.subarray(0, 4)]).toEqual([0x22, 0x55, 0xaa, 255]);
  });

  it("never decodes a format other than the one named", () => {
    for (const [format, bytes] of [
      ["image/jpeg", makePng(4, 4)],
      ["image/png", makeJpeg(4, 4)],
      ["image/gif", makePng(4, 4)],
      ["image/webp", webpHeader(4, 4)],
      ["image/svg+xml", Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>")],
      ["image/gif", Buffer.from("GIF89a<script>alert(1)</script>")],
    ] as const) {
      expect(() => decodeImage(format, bytes, THUMBNAIL_LIMITS), format).toThrow();
    }
  });

  it("refuses decompression bombs before decoding or at the inflate ceiling", async () => {
    const bombs = await pngBombs(64);
    for (const [name, bytes, code] of [
      ["huge PNG", bombs.huge, "too_large"],
      ["small PNG holding 64 MiB", bombs.small, "png_data"],
      ["interlaced PNG holding 64 MiB", bombs.interlaced, "png_data"],
      ["huge JPEG", hugeJpeg(), "too_large"],
      ["huge GIF", hugeGif(), "too_large"],
      ["GIF frame outside its screen", gifFrameOutside(), "gif_frame"],
    ] as const) {
      const before = process.memoryUsage().arrayBuffers;
      expect(
        () =>
          decodeImage(
            name.includes("PNG") ? "image/png" : name.includes("JPEG") ? "image/jpeg" : "image/gif",
            bytes,
            THUMBNAIL_LIMITS,
          ),
        name,
      ).toThrow(code);
      // Nothing near the claimed size was allocated.
      expect(process.memoryUsage().arrayBuffers - before, name).toBeLessThan(32 * 1024 * 1024);
    }
  });

  it("refuses a truncated PNG and one with a bad header", () => {
    const png = makePng(8, 8);
    expect(() =>
      decodeImage("image/png", png.subarray(0, png.length - 20), THUMBNAIL_LIMITS),
    ).toThrow();
    const badDepth = pngOf(4, 4, deflateSync(Buffer.alloc(20)), { depth: 3 });
    expect(() => decodeImage("image/png", badDepth, THUMBNAIL_LIMITS)).toThrow("png_header");
  });
});

describe("libwebp's decoder, built here (S-057, D-125)", () => {
  const folder = join(fileURLToPath(new URL(".", import.meta.url)), "..", "vendor", "libwebp");

  it("is the file VENDORED.json lists, libwebp 1.6.0, past CVE-2023-4863's fix", async () => {
    const listed = JSON.parse(readFileSync(join(folder, "VENDORED.json"), "utf8")) as {
      files: Record<string, { sha256: string }>;
    };
    expect(WEBP_WASM).toBe(join(folder, "webp_dec.wasm"));
    const sha256 = createHash("sha256").update(readFileSync(WEBP_WASM)).digest("hex");
    expect(listed.files["webp_dec.wasm"]?.sha256).toBe(sha256);
    expect(readFileSync(join(folder, "README.md"), "utf8")).toContain(sha256);
    const decoder = await instantiateWebp();
    expect(decoder.oculus_decoder_version()).toBe(0x010600);
    expect(decoder.oculus_decoder_version()).toBeGreaterThanOrEqual(WEBP_DECODER_MIN_VERSION);
  });

  it("asks nothing of its host but start-up randomness", () => {
    // Node's WebAssembly (the project's type library has no DOM types).
    const { Module } = (
      globalThis as unknown as {
        WebAssembly: {
          Module: {
            new (bytes: Uint8Array): object;
            imports(module: object): { module: string; name: string; kind: string }[];
            exports(module: object): { name: string; kind: string }[];
          };
        };
      }
    ).WebAssembly;
    const module = new Module(readFileSync(WEBP_WASM));
    expect(Module.imports(module)).toEqual([
      { module: "wasi_snapshot_preview1", name: "random_get", kind: "function" },
    ]);
    expect(
      Module.exports(module)
        .map((entry) => entry.name)
        .sort(),
    ).toEqual([
      "_initialize",
      "memory",
      "oculus_alloc",
      "oculus_decode_rgba",
      "oculus_decoder_version",
      "oculus_free",
      "oculus_height",
      "oculus_width",
    ]);
  });

  it("refuses a decoder older than 1.3.2", async () => {
    // A stand-in module with the same exports whose version is 1.1.0.
    const file = join(tmpdir(), `oculus-old-webp-${String(process.pid)}.wasm`);
    writeFileSync(file, oldDecoderModule(0x010100));
    try {
      await expect(instantiateWebp(file)).rejects.toThrow("older than 1.3.2");
      await expect(instantiateWebp(file).catch(() => undefined)).resolves.toBeUndefined();
      writeFileSync(file, oldDecoderModule(0x010302));
      expect((await instantiateWebp(file)).oculus_decoder_version()).toBe(0x010302);
    } finally {
      rmSync(file, { force: true });
    }
  });

  it("refuses CVE-2023-4863's kind of stream itself, even unplanned", async () => {
    // The plan refuses it first (below); this is libwebp 1.6.0's own check.
    await expect(
      decodeAny("image/webp", vp8lIncompleteCode(), THUMBNAIL_LIMITS, "unplanned"),
    ).rejects.toThrow("decode");
    // And the decoder still works after a refusal.
    const image = await decodeAny("image/webp", await makeWebp(9, 7), THUMBNAIL_LIMITS);
    expect(image).toMatchObject({ width: 9, height: 7 });
  });

  it("decodes many files in one instance without its memory growing", async () => {
    const bytes = await makeWebp(64, 64, { lossless: true });
    await decodeAny("image/webp", bytes, THUMBNAIL_LIMITS);
    const before = process.memoryUsage().arrayBuffers;
    for (let i = 0; i < 200; i += 1) await decodeAny("image/webp", bytes, THUMBNAIL_LIMITS);
    expect(process.memoryUsage().arrayBuffers - before).toBeLessThan(8 * 1024 * 1024);
  });

  // From the Stage 2 review (W11 second run): the two tests above could not
  // fail for the reasons they name, so these look at the instance itself.
  it("answers CVE-2023-4863's kind of stream with libwebp's bitstream error, not a trap", async () => {
    const decoder = await instantiateWebp();
    const bytes = vp8lIncompleteCode();
    const input = decoder.oculus_alloc(bytes.length) >>> 0;
    const slot = decoder.oculus_alloc(4) >>> 0;
    new Uint8Array(decoder.memory.buffer, input, bytes.length).set(bytes);
    // VP8_STATUS_BITSTREAM_ERROR: libwebp 1.6.0 read the code and refused it.
    expect(decoder.oculus_decode_rgba(input, bytes.length, slot)).toBe(3);
    expect(new DataView(decoder.memory.buffer).getUint32(slot, true)).toBe(0);
    decoder.oculus_free(slot);
    decoder.oculus_free(input);
    expect(() => decodeWebpWith(decoder, bytes)).toThrow(ImageRefused);
    // The same instance decodes a good file afterwards.
    expect(decodeWebpWith(decoder, await makeWebp(9, 7))).toMatchObject({ width: 9, height: 7 });
  });

  it("frees what each decode allocated: the instance's own memory stops growing", async () => {
    const decoder = await instantiateWebp();
    const good = await makeWebp(256, 256, { lossless: true });
    const bad = vp8lIncompleteCode();
    const once = (): void => {
      expect(decodeWebpWith(decoder, good).data.length).toBe(256 * 256 * 4);
      expect(() => decodeWebpWith(decoder, bad)).toThrow(ImageRefused);
    };
    for (let i = 0; i < 5; i += 1) once();
    const before = decoder.memory.buffer.byteLength;
    // 300 decodes of 262,144 bytes of pixels: one buffer never freed each
    // time would be 78 MB more.
    for (let i = 0; i < 300; i += 1) once();
    expect(decoder.memory.buffer.byteLength).toBe(before);
  });

  it("calls a failed allocation transient and a refusal a refusal, freeing either way", () => {
    // Stand-in decoders: only the calls are watched.
    const standIn = (alloc: number[], status: number) => {
      const freed: number[] = [];
      const memory = { buffer: new ArrayBuffer(4096) };
      const decoder: WebpExports = {
        memory,
        _initialize: () => undefined,
        oculus_alloc: () => alloc.shift() ?? 0,
        oculus_free: (pointer) => void freed.push(pointer),
        oculus_decoder_version: () => 0x010600,
        oculus_width: () => 0,
        oculus_height: () => 0,
        oculus_decode_rgba: () => status,
      };
      return { decoder, freed };
    };
    const data = new Uint8Array(16);
    const noInput = standIn([0], 0);
    expect(() => decodeWebpWith(noInput.decoder, data)).toThrow("could not allocate");
    const noSlot = standIn([64, 0], 0);
    expect(() => decodeWebpWith(noSlot.decoder, data)).toThrow("could not allocate");
    expect(noSlot.freed).toEqual([64]);
    const outOfMemory = standIn([64, 128], 1);
    expect(() => decodeWebpWith(outOfMemory.decoder, data)).toThrow("out of memory");
    expect(() => decodeWebpWith(standIn([64, 128], 1).decoder, data)).not.toThrow(ImageRefused);
    expect(outOfMemory.freed).toEqual([128, 64]);
    for (const status of [2, 3, 4, 5, 6, 7]) {
      const refused = standIn([64, 128], status);
      expect(() => decodeWebpWith(refused.decoder, data)).toThrow(ImageRefused);
      expect(refused.freed).toEqual([128, 64]);
    }
    // An address past 2 GB comes back negative from WebAssembly: still an address, not a failure.
    const high = standIn([-64, 128], 3);
    expect(() => decodeWebpWith(high.decoder, data)).toThrow(RangeError);
    expect(high.freed).toEqual([128, 4294967232]);
  });
});

/**
 * A minimal WebAssembly module with the decoder's exports, whose
 * `oculus_decoder_version` returns `version` (the others do nothing).
 */
function oldDecoderModule(version: number): Uint8Array {
  const uleb = (value: number): number[] => {
    const out: number[] = [];
    do {
      let byte = value & 0x7f;
      value >>>= 7;
      if (value !== 0) byte |= 0x80;
      out.push(byte);
    } while (value !== 0);
    return out;
  };
  const sleb = (value: number): number[] => {
    const out: number[] = [];
    for (;;) {
      const byte = value & 0x7f;
      value >>= 7;
      if ((value === 0 && (byte & 0x40) === 0) || (value === -1 && (byte & 0x40) !== 0)) {
        out.push(byte);
        return out;
      }
      out.push(byte | 0x80);
    }
  };
  const section = (id: number, body: number[]): number[] => [id, ...uleb(body.length), ...body];
  const vector = (items: number[][]): number[] => [...uleb(items.length), ...items.flat()];
  const name = (text: string): number[] => [...uleb(text.length), ...Buffer.from(text)];
  // Types: 0 () -> (), 1 () -> i32, 2 (i32) -> i32, 3 (i32) -> (), 4 (i32 i32 i32) -> i32.
  const types = vector([
    [0x60, 0, 0],
    [0x60, 0, 1, 0x7f],
    [0x60, 1, 0x7f, 1, 0x7f],
    [0x60, 1, 0x7f, 0],
    [0x60, 3, 0x7f, 0x7f, 0x7f, 1, 0x7f],
  ]);
  const functions: [string, number, number[]][] = [
    ["_initialize", 0, []],
    ["oculus_alloc", 2, [0x41, ...sleb(0)]],
    ["oculus_free", 3, []],
    ["oculus_decoder_version", 1, [0x41, ...sleb(version)]],
    ["oculus_width", 1, [0x41, 0]],
    ["oculus_height", 1, [0x41, 0]],
    ["oculus_decode_rgba", 4, [0x41, 2]],
  ];
  const code = vector(
    functions.map(([, , body]) => uleb(body.length + 2).concat([0, ...body, 0x0b])),
  );
  return Uint8Array.from([
    0x00,
    0x61,
    0x73,
    0x6d,
    1,
    0,
    0,
    0,
    ...section(1, types),
    ...section(3, vector(functions.map(([, type]) => [type]))),
    ...section(5, vector([[0, 1]])),
    ...section(
      7,
      vector([
        [...name("memory"), 2, 0],
        ...functions.map(([text], index) => [...name(text), 0, index]),
      ]),
    ),
    ...section(10, code),
  ]);
}

describe("WebP", () => {
  it("decodes lossy, lossless and alpha WebP, told the format", async () => {
    const lossy = await makeWebp(120, 80);
    const lossless = await makeWebp(33, 21, { lossless: true });
    const alpha = await makeWebp(40, 30, { alpha: true });
    expect(lossy.subarray(12, 16).toString()).toBe("VP8 ");
    expect(lossless.subarray(12, 16).toString()).toBe("VP8L");
    expect(alpha.subarray(12, 16).toString()).toBe("VP8X");
    for (const [bytes, width, height] of [
      [lossy, 120, 80],
      [lossless, 33, 21],
      [alpha, 40, 30],
    ] as const) {
      expect(imageDimensions("image/webp", bytes)).toEqual({ width, height });
      const image = await decodeAny("image/webp", bytes, THUMBNAIL_LIMITS);
      expect({ width: image.width, height: image.height }).toEqual({ width, height });
      expect(image.data.length).toBe(width * height * 4);
    }
    // Lossless keeps the exact pixels: the first is the gradient's start.
    const exact = await decodeAny("image/webp", lossless, THUMBNAIL_LIMITS);
    expect([...exact.data.subarray(0, 4)]).toEqual([0, 0, 96, 255]);
    // Alpha survives decoding (the right edge is transparent) and becomes white in the thumbnail.
    const withAlpha = await decodeAny("image/webp", alpha, THUMBNAIL_LIMITS);
    expect(withAlpha.data[(10 * 40 + 39) * 4 + 3]).toBeLessThan(20);
    const thumb = decodeJpeg(await renderThumbnail("image/webp", alpha, 160));
    expect({ width: thumb.width, height: thumb.height }).toEqual({ width: 40, height: 30 });
    expect(thumb.data[(10 * 40 + 39) * 4]).toBeGreaterThan(230);
    // Never decoded as another format, nor another format as WebP.
    expect(() => decodeImage("image/webp", lossy, THUMBNAIL_LIMITS)).toThrow("format");
    await expect(decodeAny("image/webp", makePng(8, 8), THUMBNAIL_LIMITS)).rejects.toThrow(
      "header",
    );
    await expect(decodeAny("image/png", lossy, THUMBNAIL_LIMITS)).rejects.toThrow();
  });

  it("refuses size bombs, a lying RIFF size, a frame bigger than its canvas and animation", async () => {
    const attacks = await webpAttacks();
    for (const [name, bytes, code] of [
      ["16,384² lossless header", attacks.hugeLossless, "too_large"],
      ["16,384² canvas over a 16² frame", attacks.hugeCanvas, "webp_canvas"],
      ["RIFF size past the file", attacks.lyingRiff, "webp_riff"],
      ["animated", attacks.animated, "webp_animated"],
    ] as const) {
      const before = process.memoryUsage().arrayBuffers;
      await expect(decodeAny("image/webp", bytes, THUMBNAIL_LIMITS), name).rejects.toThrow(code);
      expect(process.memoryUsage().arrayBuffers - before, name).toBeLessThan(32 * 1024 * 1024);
    }
    // A 2,000 × 2,000 frame under a 16 × 16 canvas: refused by the walk,
    // before libwebp sees it.
    expect(() => planDecode("image/webp", attacks.smallCanvas, THUMBNAIL_LIMITS)).toThrow(
      "webp_canvas",
    );
  });

  it(
    "renders WebP thumbnails in the decoder process and refuses the attacks there",
    { timeout: 60_000 },
    async () => {
      const renderer = createThumbnailRenderer();
      renderers.push(renderer);
      const ok = await renderer.render("image/webp", await makeWebp(640, 480), 160);
      expect(ok.ok).toBe(true);
      if (ok.ok) expect(decodeJpeg(ok.jpeg)).toMatchObject({ width: 160, height: 120 });
      // Over 4 megapixels: rendered, then the process (its WebAssembly memory
      // grown) is replaced, and the next job still works.
      const large = await renderer.render("image/webp", await makeWebp(2100, 2000), 160);
      expect(large.ok).toBe(true);
      expect((await renderer.render("image/webp", await makeWebp(50, 50), 160)).ok).toBe(true);
      const attacks = await webpAttacks();
      for (const bytes of Object.values(attacks)) {
        expect(await renderer.render("image/webp", bytes, 160)).toMatchObject({
          ok: false,
          code: "refused",
        });
      }
    },
  );
});

describe("strict walks and the memory budget (review B1, B2)", () => {
  const idat = deflateSync(Buffer.alloc(4 * (1 + 4)));
  const plain = (extra: readonly (readonly [string, Uint8Array])[] = []) =>
    pngFrom([["IHDR", ihdr(4, 4)], ...extra, ["IDAT", idat], ["IEND", new Uint8Array(0)]]);

  it("takes a well-formed PNG", () => {
    expect(planDecode("image/png", plain(), THUMBNAIL_LIMITS)).toMatchObject({
      width: 4,
      height: 4,
    });
    expect(decodeImage("image/png", plain(), THUMBNAIL_LIMITS).data.length).toBe(64);
  });

  it("refuses a second IHDR (pngjs would decode by the last), and every other misplaced chunk", () => {
    const end = ["IEND", new Uint8Array(0)] as const;
    const cases: [string, Buffer, string][] = [
      // B1's file: a small first header, a large second one.
      [
        "second IHDR",
        pngFrom([["IHDR", ihdr(4, 4)], ["IHDR", ihdr(12_000, 12_000)], ["IDAT", idat], end]),
        "png_second_header",
      ],
      [
        "IHDR of 14 bytes",
        pngFrom([["IHDR", Buffer.concat([ihdr(4, 4), Buffer.alloc(1)])], ["IDAT", idat], end]),
        "png_header",
      ],
      ["IDAT first", pngFrom([["IDAT", idat], ["IHDR", ihdr(4, 4)], end]), "png_header"],
      ["data after IEND", Buffer.concat([plain(), Buffer.from("trailing")]), "png_after_end"],
      [
        "chunk after IEND",
        Buffer.concat([plain(), pngFrom([["tEXt", Buffer.from("x")]]).subarray(8)]),
        "png_after_end",
      ],
      [
        "IDAT split by another chunk",
        pngFrom([
          ["IHDR", ihdr(4, 4)],
          ["IDAT", idat],
          ["tEXt", Buffer.from("x")],
          ["IDAT", idat],
          end,
        ]),
        "png_chunk",
      ],
      [
        "palette PNG without PLTE",
        pngFrom([["IHDR", ihdr(4, 4, 8, 3)], ["IDAT", idat], end]),
        "png_palette",
      ],
      [
        "PLTE after IDAT",
        pngFrom([["IHDR", ihdr(4, 4, 8, 3)], ["IDAT", idat], ["PLTE", Buffer.alloc(3)], end]),
        "png_palette",
      ],
      [
        "two PLTE",
        pngFrom([
          ["IHDR", ihdr(4, 4, 8, 3)],
          ["PLTE", Buffer.alloc(3)],
          ["PLTE", Buffer.alloc(3)],
          ["IDAT", idat],
          end,
        ]),
        "png_palette",
      ],
      ["PLTE in a grey PNG", plain([["PLTE", Buffer.alloc(3)]]), "png_palette"],
      ["no IEND", plain().subarray(0, plain().length - 12), "png_truncated"],
      ["8-bit depth 3", pngFrom([["IHDR", ihdr(4, 4, 3)], ["IDAT", idat], end]), "png_header"],
    ];
    for (const [name, bytes, code] of cases) {
      expect(() => planDecode("image/png", bytes, THUMBNAIL_LIMITS), name).toThrow(code);
      expect(() => decodeImage("image/png", bytes, THUMBNAIL_LIMITS), name).toThrow(code);
    }
  });

  it("holds every format to the memory budget, 16-bit PNGs far lower", async () => {
    // 3,000² RGBA: within the pixel limit, but 16-bit costs more than the budget allows.
    const rgba16 = await zeroPng(3000, 3000, 16, 6);
    expect(() => planDecode("image/png", rgba16, THUMBNAIL_LIMITS)).toThrow("too_large");
    const rgba8 = await zeroPng(3000, 3000, 8, 6);
    expect(planDecode("image/png", rgba8, THUMBNAIL_LIMITS).bytes).toBeLessThan(
      DECODE_BUDGET_BYTES,
    );
    // A 7,000² JPEG header (49 MP, within the pixel limit) is over the budget
    // decoded whole; since T-074a it is planned at 1/8 from its DC terms.
    const jpeg7000 = Buffer.from(makeJpeg(8, 8));
    for (let i = 2; i + 9 < jpeg7000.length;) {
      const marker = jpeg7000[i + 1] ?? 0;
      if (marker === 0xc0) {
        jpeg7000.writeUInt16BE(7000, i + 5);
        jpeg7000.writeUInt16BE(7000, i + 7);
        break;
      }
      i += 2 + jpeg7000.readUInt16BE(i + 2);
    }
    const scaled = planDecode("image/jpeg", jpeg7000, THUMBNAIL_LIMITS);
    expect(scaled).toMatchObject({ width: 7000, height: 7000, scale: JPEG_DC_SCALE });
    expect(scaled.bytes).toBeLessThanOrEqual(DECODE_BUDGET_BYTES);
  });

  it("walks JPEG markers as jpeg-js reads them, for thumbnails and the view (review B2a)", () => {
    const tricks = jpegSmuggles(600, 400);
    for (const [name, bytes, code] of [
      ["FF 00 then a fake frame in a comment", tricks.ff00Smuggle, "jpeg_marker"],
      ["a fill byte before a marker", tricks.fill, "jpeg_marker"],
      ["a second frame after the scan", tricks.sofAfterScan, "jpeg_second_frame"],
      ["SOF3", tricks.unknownMarker, "jpeg_marker"],
    ] as const) {
      expect(() => planDecode("image/jpeg", bytes, THUMBNAIL_LIMITS), name).toThrow(code);
    }
    // The view's check of the file's start agrees.
    for (const bytes of [tricks.ff00Smuggle, tricks.fill, tricks.unknownMarker]) {
      expect(viewDimensions("image/jpeg", bytes)).toBeUndefined();
    }
    // A fake frame header inside a well-formed comment is just a comment.
    const real = makeJpeg(600, 400);
    const fake = Buffer.from([
      0xff, 0xc0, 0x00, 0x11, 0x08, 0, 16, 0, 16, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1,
    ]);
    const com = Buffer.concat([Buffer.from([0xff, 0xfe, 0x00, 2 + fake.length]), fake]);
    const honest = Buffer.concat([real.subarray(0, 2), com, real.subarray(2)]);
    expect(planDecode("image/jpeg", honest, THUMBNAIL_LIMITS)).toMatchObject({
      width: 600,
      height: 400,
    });
    expect(decodeImage("image/jpeg", honest, THUMBNAIL_LIMITS)).toMatchObject({
      width: 600,
      height: 400,
    });
  });

  it("plans lossless WebP for the groups its entropy image names, at libwebp's largest tables (B2b, T-072)", () => {
    // The review's file shape: 1,024² with a group per 4 × 4 block (65,536
    // groups in under 300 KB), which grew a decode by about 400 MiB.
    const attack = vp8lManyGroups(1024, 1024);
    expect(attack.length).toBeLessThan(300 * 1024);
    expect(() => planDecode("image/webp", attack, THUMBNAIL_LIMITS)).toThrow("too_large");
    // The groups are read from the stream: 150² of them at 600², each at
    // kTableSize[0] × 4 bytes (no colour cache), and within the budget.
    const groups = 150 * 150;
    const plan = planDecode("image/webp", vp8lManyGroups(600, 600), THUMBNAIL_LIMITS);
    expect(plan.bytes).toBeGreaterThan(groups * vp8lGroupBytes(0));
    expect(plan.bytes).toBeLessThanOrEqual(DECODE_BUDGET_BYTES);
    // A group with colour-cache bits 11 is planned at 20 KB, not 6.5 (finding 2).
    expect(vp8lGroupBytes(11)).toBeGreaterThan(20_000);
    expect(vp8lGroupBytes(0)).toBeGreaterThan(11_800);
    // The server's header check lets it through; the decoder process's plan doesn't.
    const big = vp8lBigTables();
    expect(() => {
      precheckThumbnail("image/webp", big.subarray(0, THUMBNAIL_HEADER_BYTES), THUMBNAIL_LIMITS);
    }).not.toThrow();
    expect(() => planDecode("image/webp", big, THUMBNAIL_LIMITS)).toThrow("too_large");
  });

  it("reads every group's prefix codes and refuses an incomplete one before libwebp sees it (CVE-2023-4863)", async () => {
    const bad = vp8lIncompleteCode();
    expect(() => planDecode("image/webp", bad, THUMBNAIL_LIMITS)).toThrow("webp_lossless");
    await expect(decodeAny("image/webp", bad, THUMBNAIL_LIMITS)).rejects.toThrow("webp_lossless");
    // The same file with every code valid is planned.
    expect(planDecode("image/webp", vp8lManyGroups(64, 64), THUMBNAIL_LIMITS).width).toBe(64);
  });

  it("walks WebP strictly: animation chunks, a second frame, chunks out of order", async () => {
    const lossy = await makeWebp(16, 16);
    const frame = lossy.subarray(12);
    const riffOf = (...parts: Buffer[]) => {
      const body = Buffer.concat([Buffer.from("WEBP"), ...parts]);
      const size = Buffer.alloc(4);
      size.writeUInt32LE(body.length);
      return Buffer.concat([Buffer.from("RIFF"), size, body]);
    };
    const chunkOf = (type: string, data: Buffer) => {
      const size = Buffer.alloc(4);
      size.writeUInt32LE(data.length);
      return Buffer.concat([
        Buffer.from(type),
        size,
        data,
        data.length % 2 ? Buffer.alloc(1) : Buffer.alloc(0),
      ]);
    };
    const vp8x = (flags: number) => {
      const d = Buffer.alloc(10);
      d[0] = flags;
      d.writeUIntLE(15, 4, 3);
      d.writeUIntLE(15, 7, 3);
      return chunkOf("VP8X", d);
    };
    expect(planDecode("image/webp", riffOf(vp8x(0), frame), THUMBNAIL_LIMITS)).toMatchObject({
      width: 16,
    });
    for (const [name, bytes, code] of [
      ["ANIM chunk", riffOf(vp8x(0), chunkOf("ANIM", Buffer.alloc(6)), frame), "webp_animated"],
      ["ANMF chunk", riffOf(vp8x(0), chunkOf("ANMF", Buffer.alloc(16))), "webp_animated"],
      ["second frame", riffOf(vp8x(0), frame, frame), "webp_second_frame"],
      [
        "ALPH after the frame",
        riffOf(vp8x(0x10), frame, chunkOf("ALPH", Buffer.alloc(2))),
        "webp_chunk",
      ],
      ["ALPH in a simple file", riffOf(chunkOf("ALPH", Buffer.alloc(2)), frame), "webp_chunk"],
      ["VP8X not first", riffOf(frame, vp8x(0)), "webp_chunk"],
      ["no frame", riffOf(vp8x(0)), "webp_frame"],
    ] as const) {
      expect(() => planDecode("image/webp", bytes, THUMBNAIL_LIMITS), name).toThrow(code);
    }
  });

  it("finds a GIF's full extent from every frame, for the inline view", () => {
    const gif = makeGif(4, 4);
    expect(gifExtent(gif)).toEqual({ width: 4, height: 4 });
    // A frame placed far outside the 4 × 4 screen widens what the browser draws.
    const wide = Buffer.from(gif);
    const at = wide.indexOf(0x2c, 13 + 12);
    wide.writeUInt16LE(30_000, at + 1);
    expect(viewDimensions("image/gif", wide)).toEqual({ width: 30_004, height: 4 });
    // A GIF cut short is not known.
    expect(gifExtent(gif.subarray(0, gif.length - 4))).toBeUndefined();
  });
});

describe("the inline view's checks (review 2)", () => {
  it("counts a GIF's sub-blocks against a cap", () => {
    // One 1 × 1 frame whose data is split into more 1-byte sub-blocks than the cap.
    const head = Buffer.from([
      ...Buffer.from("GIF89a"),
      1,
      0,
      1,
      0,
      0x80,
      0,
      0,
      0,
      0,
      0,
      255,
      255,
      255,
    ]);
    const frame = Buffer.from([0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0, 2]);
    const many = Buffer.alloc(2 * (GIF_MAX_SUB_BLOCKS + 1), Buffer.from([1, 0]));
    const gif = Buffer.concat([head, frame, many, Buffer.from([0, 0x3b])]);
    expect(gifExtent(gif)).toBeUndefined();
    expect(viewDimensions("image/gif", gif)).toBeUndefined();
    expect(gifExtent(makeGif(30, 20))).toEqual({ width: 30, height: 20 });
  });

  it("sizes a WebP longer than what was read from its first chunk", async () => {
    // A 16 × 16 lossy WebP with 2 MiB of metadata after its frame.
    const small = await makeWebp(16, 16);
    const exif = Buffer.concat([Buffer.from("EXIF"), Buffer.alloc(4), Buffer.alloc(2 * MIB)]);
    exif.writeUInt32LE(2 * MIB, 4);
    const big = Buffer.concat([small, exif]);
    big.writeUInt32LE(big.length - 8, 4);
    expect(viewDimensions("image/webp", big.subarray(0, MIB))).toEqual({ width: 16, height: 16 });
    // Read whole, it is walked strictly (and its metadata is allowed).
    expect(viewDimensions("image/webp", big)).toEqual({ width: 16, height: 16 }); // Never a RIFF larger than the stored file (review 3).
    expect(viewDimensions("image/webp", big.subarray(0, MIB), big.length - 1)).toBeUndefined();
    expect(viewDimensions("image/webp", big.subarray(0, MIB), big.length)).toEqual({
      width: 16,
      height: 16,
    });
    // Never an animated VP8X (review 3).
    const vp8x = Buffer.alloc(18);
    vp8x.write("VP8X", 0, "latin1");
    vp8x.writeUInt32LE(10, 4);
    vp8x[8] = 0x02;
    vp8x.writeUIntLE(15, 12, 3);
    vp8x.writeUIntLE(15, 15, 3);
    const animated = Buffer.concat([small.subarray(0, 12), vp8x, small.subarray(12), exif]);
    animated.writeUInt32LE(animated.length - 8, 4);
    expect(viewDimensions("image/webp", animated.subarray(0, MIB))).toBeUndefined();
    animated[20] = 0;
    expect(viewDimensions("image/webp", animated.subarray(0, MIB))).toEqual({
      width: 16,
      height: 16,
    });
  });
});

describe("scaling", () => {
  it("fits the box and never scales up", () => {
    expect(fitInBox(4000, 3000, 160)).toEqual({ width: 160, height: 120 });
    expect(fitInBox(300, 6000, 480)).toEqual({ width: 24, height: 480 });
    expect(fitInBox(100, 50, 480)).toEqual({ width: 100, height: 50 });
    expect(fitInBox(10_000, 1, 160)).toEqual({ width: 160, height: 1 });
  });

  it("renders a JPEG thumbnail, transparency on white", async () => {
    const thumb = decodeJpeg(await renderThumbnail("image/png", makePng(640, 320, true), 160));
    expect({ width: thumb.width, height: thumb.height }).toEqual({ width: 160, height: 80 });
    // The right edge was fully transparent: near white.
    const i = (40 * 160 + 159) * 4;
    expect(thumb.data[i]).toBeGreaterThan(230);
    expect(thumb.data[i + 1]).toBeGreaterThan(230);
  });
});

/** A level per component and block that changes across the image (T-074a). */
const levels = (k: number, bx: number, by: number): number => (k * 70 + bx * 13 + by * 29) % 256;

/** The byte offset of the first segment with this marker (before the first scan's data). */
function segmentAt(b: Buffer, marker: number, nth = 0): number {
  let seen = 0;
  for (let i = 2; i + 4 <= b.length;) {
    if (b[i + 1] === marker && seen++ === nth) return i;
    if (b[i + 1] === 0xda) {
      // Skip the scan's data to the next marker.
      let j = i + 2 + b.readUInt16BE(i + 2);
      while (!(
        b[j] === 0xff &&
        b[j + 1] !== 0 &&
        ((b[j + 1] ?? 0) < 0xd0 || (b[j + 1] ?? 0) > 0xd7)
      )) {
        j++;
      }
      i = j;
      continue;
    }
    i += 2 + b.readUInt16BE(i + 2);
  }
  throw new Error("no such segment");
}

describe("large baseline JPEGs at 1/4 and 1/2 (T-074b1)", () => {
  /** Each output pixel against the average of the samples it stands for in jpeg-js's full decode. */
  const againstAverages = (
    whole: { width: number; height: number; data: Uint8Array },
    small: { width: number; height: number; data: Uint8Array },
    scale: number,
    channels = 3,
  ): { mean: number; worst: number } => {
    let total = 0;
    let count = 0;
    let worst = 0;
    // Whole groups only: the last line and column may be partial.
    for (let y = 0; y < Math.floor(whole.height / scale); y++) {
      for (let x = 0; x < Math.floor(whole.width / scale); x++) {
        for (let c = 0; c < channels; c++) {
          let sum = 0;
          for (let yy = y * scale; yy < (y + 1) * scale; yy++) {
            for (let xx = x * scale; xx < (x + 1) * scale; xx++) {
              sum += whole.data[(yy * whole.width + xx) * 4 + c] ?? 0;
            }
          }
          const d = Math.abs(
            sum / (scale * scale) - (small.data[(y * small.width + x) * 4 + c] ?? 0),
          );
          total += d;
          count++;
          worst = Math.max(worst, d);
        }
      }
    }
    return { mean: total / count, worst };
  };

  it("decodes a photograph-like JPEG at each scale close to the full decode's averages", () => {
    // Waves and gradients in every channel, encoded by jpeg-js (real AC terms).
    const width = 403;
    const height = 317;
    const data = new Uint8Array(width * height * 4);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = (y * width + x) * 4;
        data[i] = Math.round(128 + 100 * Math.sin(x / 23) * Math.cos(y / 31));
        data[i + 1] = Math.round((y / height) * 255);
        data[i + 2] = Math.round((x / width) * 255);
        data[i + 3] = 255;
      }
    }
    const bytes = encodeJpeg({ width, height, data }, 90);
    const whole = decodeJpeg(bytes);
    for (const scale of [8, 4, 2]) {
      const small = decodeJpegDc(bytes, scale);
      expect({ width: small.width, height: small.height }, String(scale)).toEqual({
        width: Math.ceil(width / scale),
        height: Math.ceil(height / scale),
      });
      const { mean, worst } = againstAverages(whole, small, scale);
      // Measured: a mean of 0.6–0.7 levels and at most 3.2 at every scale.
      expect(mean, String(scale)).toBeLessThan(1.5);
      expect(worst, String(scale)).toBeLessThan(8);
    }
    // 1/8 is the DC decode exactly as before.
    expect(decodeJpegDc(bytes, 8).data).toEqual(decodeJpegDc(bytes).data);
  });

  it("reads subsampled, grey, CMYK and restart-marked baseline files at 1/4 and 1/2 as jpeg-js does", () => {
    const variants: [string, Parameters<typeof blockJpeg>[3], number][] = [
      ["4:4:4", {}, 3],
      [
        "4:2:0",
        {
          sampling: [
            [2, 2],
            [1, 1],
            [1, 1],
          ],
        },
        3,
      ],
      [
        "4:2:2, one scan per component, restarts",
        {
          sampling: [
            [2, 1],
            [1, 1],
            [1, 1],
          ],
          interleaved: false,
          restart: 3,
        },
        3,
      ],
      ["grey", { sampling: [[1, 1]] }, 1],
      [
        "Adobe CMYK",
        {
          sampling: [
            [1, 1],
            [1, 1],
            [1, 1],
            [1, 1],
          ],
          adobe: 0,
        },
        3,
      ],
    ];
    for (const [name, options, channels] of variants) {
      const bytes = blockJpeg(96, 80, levels, options);
      const whole = decodeJpeg(bytes);
      for (const scale of [4, 2]) {
        const small = decodeJpegDc(bytes, scale);
        expect({ width: small.width, height: small.height }, name).toEqual({
          width: 96 / scale,
          height: 80 / scale,
        });
        // Flat blocks: every sample of a block is its level, at any scale.
        const { worst } = againstAverages(whole, small, scale, channels);
        expect(worst, `${name} at 1/${String(scale)}`).toBeLessThanOrEqual(1);
      }
    }
  });

  it("refuses an unknown scale, and decodes a progressive file at 1/4 as at 1/8 (T-074b2)", () => {
    const progressive = blockJpeg(64, 64, levels, { progressive: true });
    expect(() => decodeJpegDc(blockJpeg(64, 64, levels), 3)).toThrow("jpeg_scale");
    expect(() => decodeJpegDc(progressive, 16)).toThrow("jpeg_scale");
    expect(decodeJpegDc(progressive).width).toBe(8);
    expect(decodeJpegDc(progressive, 4).width).toBe(16);
  });

  it("plans the medium box's size, not 1/8, for a large photograph whose 1/8 is smaller than the box", async () => {
    // 3,600² baseline 4:4:4: too large for jpeg-js whole; 1/8 would be 450 pixels.
    const big = blockJpeg(3600, 3600, levels);
    const plan = planDecode("image/jpeg", big, THUMBNAIL_LIMITS);
    expect(plan).toMatchObject({ width: 3600, height: 3600, scale: 4 });
    expect(Math.ceil(3600 / 8)).toBeLessThan(JPEG_SCALED_MIN_SIDE);
    expect(plan.bytes).toBeLessThanOrEqual(DECODE_BUDGET_BYTES);
    const image = decodeImage("image/jpeg", big, THUMBNAIL_LIMITS);
    expect({ width: image.width, height: image.height }).toEqual({ width: 900, height: 900 });
    // The medium thumbnail now fills its box (it was 450² at 1/8).
    const thumb = decodeJpeg(await renderThumbnail("image/jpeg", big, 480));
    expect({ width: thumb.width, height: thumb.height }).toEqual({ width: 480, height: 480 });
    // The same picture, progressive: at 1/4 too (T-074b2).
    const progressive = blockJpeg(3600, 3600, levels, { progressive: true });
    expect(planDecode("image/jpeg", progressive, THUMBNAIL_LIMITS).scale).toBe(4);
    // A photograph large enough at 1/8 stays at 1/8 (the cheapest).
    const larger = blockJpeg(7000, 5000, levels);
    expect(planDecode("image/jpeg", larger, THUMBNAIL_LIMITS).scale).toBe(JPEG_DC_SCALE);
    // A region still never takes a scaled decode (T-074b3).
    const job = { x: 0, y: 0, w: 512, h: 512, width: 512, height: 512 };
    await expect(renderRegion("image/jpeg", big, job)).rejects.toThrow("too_large");
  });
});

describe("JPEGs whose colours are stored as red, green and blue (S-1720)", () => {
  const COLOUR = [200, 30, 90];
  const flat = (k: number): number => COLOUR[k] ?? 0;
  const jfif = Buffer.from([
    0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0,
  ]);
  /** Its components named "R", "G" and "B", in the frame and the scan. */
  const named = (bytes: Buffer): Buffer => {
    const out = Buffer.from(bytes);
    const frame = segmentAt(out, 0xc0);
    const scan = segmentAt(out, 0xda);
    [0x52, 0x47, 0x42].forEach((id, k) => {
      out[frame + 10 + 3 * k] = id;
      out[scan + 5 + 2 * k] = id;
    });
    return out;
  };
  const at = (image: { width: number; data: Uint8Array }): number[] => [
    ...image.data.subarray((3 * image.width + 3) * 4, (3 * image.width + 3) * 4 + 3),
  ];
  // Small enough that the file is decoded at a scale, by our own reader.
  const tight = { ...THUMBNAIL_LIMITS, budgetBytes: 48 * MIB };

  it("shows them in their own colours, whole and at a scale", () => {
    const small = blockJpeg(64, 64, flat, { adobe: 0 });
    const large = blockJpeg(1024, 1024, flat, { adobe: 0 });
    expect(planDecode("image/jpeg", large, tight).scale).toBeDefined();
    for (const [name, image] of [
      ["Adobe, whole", decodeImage("image/jpeg", small, THUMBNAIL_LIMITS)],
      ["Adobe, at a scale", decodeImage("image/jpeg", large, tight)],
      [
        "named R, G, B, whole",
        decodeImage("image/jpeg", named(blockJpeg(64, 64, flat)), THUMBNAIL_LIMITS),
      ],
      [
        "named R, G, B, at a scale",
        decodeImage("image/jpeg", named(blockJpeg(1024, 1024, flat)), tight),
      ],
    ] as const) {
      at(image).forEach((v, k) => {
        expect(Math.abs(v - (COLOUR[k] ?? 0)), name).toBeLessThanOrEqual(1);
      });
    }
  });

  it("still reads every other file's colours as before", () => {
    // YCbCr: no marker, an Adobe transform of 1, and a JFIF file whatever else it says.
    const plain = at(decodeImage("image/jpeg", blockJpeg(64, 64, flat), THUMBNAIL_LIMITS));
    expect(plain).not.toEqual(COLOUR);
    for (const size of [64, 1024]) {
      const limits = size === 64 ? THUMBNAIL_LIMITS : tight;
      const adobe0 = blockJpeg(size, size, flat, { adobe: 0 });
      for (const bytes of [
        blockJpeg(size, size, flat, { adobe: 1 }),
        Buffer.concat([adobe0.subarray(0, 2), jfif, adobe0.subarray(2)]),
      ]) {
        at(decodeImage("image/jpeg", bytes, limits)).forEach((v, k) => {
          expect(Math.abs(v - (plain[k] ?? 0))).toBeLessThanOrEqual(1);
        });
      }
    }
  });
});

describe("large JPEGs from their DC terms, at 1/8 (T-074a)", () => {
  it("reads every block's level as jpeg-js does: baseline, progressive, subsampled, restarts, grey, CMYK", () => {
    const variants: [string, Parameters<typeof blockJpeg>[3]][] = [
      ["baseline 4:4:4", {}],
      [
        "baseline 4:2:0",
        {
          sampling: [
            [2, 2],
            [1, 1],
            [1, 1],
          ],
        },
      ],
      ["baseline, one scan per component, restarts", { interleaved: false, restart: 2 }],
      ["progressive", { progressive: true }],
      [
        "progressive 4:2:2, successive approximation, restarts",
        {
          progressive: true,
          successive: 2,
          sampling: [
            [2, 1],
            [1, 1],
            [1, 1],
          ],
          restart: 3,
        },
      ],
      [
        "progressive, one DC scan per component",
        { progressive: true, successive: 1, interleaved: false },
      ],
      ["grey", { sampling: [[1, 1]] }],
      ["grey with sampling 2 × 2", { sampling: [[2, 2]] }],
      [
        "Adobe CMYK",
        {
          sampling: [
            [1, 1],
            [1, 1],
            [1, 1],
            [1, 1],
          ],
          adobe: 0,
        },
      ],
      [
        "Adobe YCCK",
        {
          sampling: [
            [1, 1],
            [1, 1],
            [1, 1],
            [1, 1],
          ],
          adobe: 2,
        },
      ],
      ["a quantizer of 3", { q0: 3 }],
    ];
    for (const [name, options] of variants) {
      const bytes = blockJpeg(45, 37, levels, options);
      const whole = decodeJpeg(bytes);
      const small = decodeJpegDc(bytes);
      expect({ width: small.width, height: small.height }, name).toEqual({ width: 6, height: 5 });
      let worst = 0;
      for (let y = 0; y < small.height; y++) {
        for (let x = 0; x < small.width; x++) {
          // Each block is flat, so any pixel inside it is its level.
          const wx = Math.min(whole.width - 1, 8 * x + 3);
          const wy = Math.min(whole.height - 1, 8 * y + 3);
          for (let c = 0; c < 4; c++) {
            const a = whole.data[(wy * whole.width + wx) * 4 + c] ?? 0;
            const b = small.data[(y * small.width + x) * 4 + c] ?? 0;
            worst = Math.max(worst, Math.abs(a - b));
          }
        }
      }
      expect(worst, name).toBeLessThanOrEqual(1);
    }
  });

  it("gives each block's average for a real photograph-like JPEG", () => {
    const bytes = makeJpeg(200, 120);
    const whole = decodeJpeg(bytes);
    const small = decodeJpegDc(bytes);
    expect({ width: small.width, height: small.height }).toEqual({ width: 25, height: 15 });
    let total = 0;
    let count = 0;
    for (let y = 0; y < small.height; y++) {
      for (let x = 0; x < small.width; x++) {
        for (let c = 0; c < 3; c++) {
          let sum = 0;
          for (let yy = 8 * y; yy < 8 * y + 8; yy++) {
            for (let xx = 8 * x; xx < 8 * x + 8; xx++) {
              sum += whole.data[(yy * whole.width + xx) * 4 + c] ?? 0;
            }
          }
          total += Math.abs(sum / 64 - (small.data[(y * small.width + x) * 4 + c] ?? 0));
          count++;
        }
      }
    }
    expect(total / count).toBeLessThan(2);
  });

  it("matches libjpeg's own 1/8 decode of files with real AC data (S-093)", () => {
    expect(JPEG_DC_FIXTURES.map((f) => f.name)).toHaveLength(7);
    for (const f of JPEG_DC_FIXTURES) {
      const small = decodeJpegDc(f.jpeg);
      const outW = Math.ceil(f.width / 8);
      const outH = Math.ceil(f.height / 8);
      expect({ width: small.width, height: small.height }, f.name).toEqual({
        width: outW,
        height: outH,
      });
      expect(f.expected.length, f.name).toBe(outW * outH * 3);
      let worst = 0;
      for (let p = 0; p < outW * outH; p++) {
        for (let c = 0; c < 3; c++) {
          const want = f.expected[p * 3 + c] ?? 0;
          const got = small.data[p * 4 + c] ?? 0;
          worst = Math.max(worst, Math.abs(want - got));
        }
        expect(small.data[p * 4 + 3], f.name).toBe(255);
      }
      // libjpeg converts colour in fixed point, jpeg-js's formulas in floating point.
      expect(worst, f.name).toBeLessThanOrEqual(1);
    }
  });

  it("plans a JPEG too large to decode whole at 1/8, and decodes small ones whole as before", () => {
    const big = blockJpeg(7000, 5000, levels, {
      sampling: [
        [2, 2],
        [1, 1],
        [1, 1],
      ],
    });
    const plan = planDecode("image/jpeg", big, THUMBNAIL_LIMITS);
    expect(plan).toMatchObject({ width: 7000, height: 5000, scale: JPEG_DC_SCALE });
    expect(plan.bytes).toBeLessThanOrEqual(DECODE_BUDGET_BYTES);
    const image = decodeImage("image/jpeg", big, THUMBNAIL_LIMITS);
    expect({ width: image.width, height: image.height }).toEqual({ width: 875, height: 625 });
    // Within the budget whole: no scaling, jpeg-js as before.
    expect(planDecode("image/jpeg", makeJpeg(600, 400), THUMBNAIL_LIMITS).scale).toBeUndefined();
    expect(planDecode("image/jpeg", flatJpeg(2480, 2480), THUMBNAIL_LIMITS).scale).toBeUndefined();
    // The pixel limits still hold first: 65,000² is refused, scaled or not.
    expect(() => planDecode("image/jpeg", hugeJpeg(), THUMBNAIL_LIMITS)).toThrow("too_large");
  });

  it("renders a 480-pixel thumbnail of a 7,000² photograph", async () => {
    const thumb = decodeJpeg(await renderThumbnail("image/jpeg", flatJpeg(7000, 7000), 480));
    expect({ width: thumb.width, height: thumb.height }).toEqual({ width: 480, height: 480 });
  });

  it("refuses a region of a JPEG too large to decode whole, rather than reading the 1/8 image (review of T-074a)", async () => {
    // Left half black, right half white. A region's coordinates are the full
    // image's: the 1/8 decode would put the white half inside the first tile.
    const big = blockJpeg(7000, 7000, (k, bx) => (k === 0 ? (bx < 438 ? 0 : 255) : 128));
    expect(planDecode("image/jpeg", big, THUMBNAIL_LIMITS).scale).toBe(JPEG_DC_SCALE);
    const job = { x: 0, y: 0, w: 512, h: 512, width: 512, height: 512 };
    await expect(renderRegion("image/jpeg", big, job)).rejects.toThrow("too_large");
    await expect(renderRegion("image/jpeg", big, { ...job, x: 4096 })).rejects.toThrow("too_large");
    // The thumbnail of the same file is still made from its DC terms.
    const thumb = decodeJpeg(await renderThumbnail("image/jpeg", big, 480));
    expect({ width: thumb.width, height: thumb.height }).toEqual({ width: 480, height: 480 });
    // A JPEG within the budget whole still gives its regions.
    const small = decodeJpeg(await renderRegion("image/jpeg", flatJpeg(2048, 2048), job));
    expect({ width: small.width, height: small.height }).toEqual({ width: 512, height: 512 });
  });

  it("refuses DC scans out of T.81's order, so repeated scans can't multiply the work (review of T-074a)", () => {
    const refused = (name: string, bytes: Buffer): void => {
      expect(planDecode("image/jpeg", bytes, THUMBNAIL_LIMITS).scale, name).toBe(JPEG_DC_SCALE);
      expect(() => decodeImage("image/jpeg", bytes, THUMBNAIL_LIMITS), name).toThrow("jpeg_scan");
    };
    const repeat = (bytes: Buffer, nth: number, times: number): Buffer => {
      const start = segmentAt(bytes, 0xda, nth);
      // The scan runs to the next scan, or to the end of image.
      const next = (): number => {
        try {
          return segmentAt(bytes, 0xda, nth + 1);
        } catch {
          return bytes.length - 2;
        }
      };
      const end = next();
      const scan = bytes.subarray(start, end);
      return Buffer.concat([
        bytes.subarray(0, end),
        ...Array.from({ length: times }, () => scan),
        bytes.subarray(end),
      ]);
    };
    const grey = (options: Parameters<typeof blockJpeg>[3]): Buffer =>
      blockJpeg(4000, 4000, () => 128, { sampling: [[1, 1]], ...options });
    // Progressive, Al 1 then a refinement (Ah 1, Al 0): the refinement again
    // has Ah 1 where the last Al was 0 (T.81 G.1.1.1.2).
    const refined = grey({ progressive: true, successive: 1 });
    expect(decodeImage("image/jpeg", refined, THUMBNAIL_LIMITS).width).toBe(500);
    refused("a DC refinement repeated", repeat(refined, 1, 1));
    refused("a DC refinement repeated many times", repeat(refined, 1, 40));
    // A second DC first scan of the same component.
    refused("a DC first scan repeated", repeat(grey({ progressive: true }), 0, 1));
    // A refinement before any first scan.
    const early = grey({ progressive: true, successive: 1 });
    const first = segmentAt(early, 0xda, 0);
    const second = segmentAt(early, 0xda, 1);
    refused(
      "a refinement before the first scan",
      Buffer.concat([early.subarray(0, first), early.subarray(second)]),
    );
    // Sequential: a component in two scans.
    refused("a sequential scan repeated", repeat(grey({}), 0, 1));
  });

  it("refuses broken tables, codes and data rather than guessing", () => {
    const make = (options: Parameters<typeof blockJpeg>[3] = {}, level = levels): Buffer =>
      blockJpeg(4000, 4000, level, options);
    const refused = (name: string, bytes: Buffer, code: string): void => {
      expect(planDecode("image/jpeg", bytes, THUMBNAIL_LIMITS).scale, name).toBe(JPEG_DC_SCALE);
      expect(() => decodeImage("image/jpeg", bytes, THUMBNAIL_LIMITS), name).toThrow(code);
    };
    // More codes of one length than it holds (3 one-bit codes).
    const oversubscribed = make();
    const dht = segmentAt(oversubscribed, 0xc4);
    oversubscribed[dht + 5] = 3;
    oversubscribed[dht + 6] = 0;
    oversubscribed[dht + 7] = 3;
    refused("an over-full Huffman table", oversubscribed, "jpeg_huffman");
    // Category 0's code now means category 12, past what 8-bit samples allow.
    const category = make({}, () => 128);
    category[segmentAt(category, 0xc4) + 5 + 16] = 12;
    refused("a DC category of 12", category, "jpeg_data");
    // The AC code now means "15 zeros, then a 1-bit value": the run passes the block's end.
    const pastEnd = make({}, () => 128);
    pastEnd[segmentAt(pastEnd, 0xc4, 1) + 5 + 16] = 0xf1;
    refused("an AC run past the 63rd coefficient", pastEnd, "jpeg_data");
    // A scan naming a DC table never defined.
    const noTable = make();
    noTable[segmentAt(noTable, 0xda) + 6] = 0x10;
    refused("an undefined table", noTable, "jpeg_table");
    // A progressive DC scan that claims AC coefficients too.
    const mixed = make({ progressive: true });
    mixed[segmentAt(mixed, 0xda) + 5 + 2 * 3 + 1] = 5;
    refused("a progressive DC scan with Se 5", mixed, "jpeg_scan");
    // Restart markers every 2 MCUs, the DRI saying 3: a marker inside an interval.
    const wrongDri = make({ restart: 2 });
    wrongDri[segmentAt(wrongDri, 0xdd) + 5] = 3;
    refused("a restart marker inside an interval", wrongDri, "jpeg_data");
    // The data cut short: the scan's last half gone.
    const whole = make({ sampling: [[1, 1]] });
    const sos = segmentAt(whole, 0xda);
    let at = sos + 10 + Math.floor((whole.length - sos) / 2);
    while (whole[at - 1] === 0xff) at--;
    const cut = Buffer.concat([whole.subarray(0, at), Buffer.from([0xff, 0xd9])]);
    refused("data that runs out", cut, "jpeg_data");
    // Four components with no Adobe marker (jpeg-js refuses them too).
    refused(
      "CMYK without an Adobe marker",
      make({
        sampling: [
          [1, 1],
          [1, 1],
          [1, 1],
          [1, 1],
        ],
      }),
      "jpeg_header",
    );
  });
});

const sha = (b: Uint8Array): string => createHash("sha256").update(b).digest("hex");

describe("the decoder process", () => {
  it("renders in a process of its own and refuses what the decoder refuses", async () => {
    const renderer = createThumbnailRenderer();
    renderers.push(renderer);
    const ok = await renderer.render("image/jpeg", makeJpeg(300, 200), 160);
    expect(ok.ok).toBe(true);
    if (ok.ok) expect(decodeJpeg(ok.jpeg)).toMatchObject({ width: 160, height: 107 });
    expect(await renderer.render("image/png", makeJpeg(30, 20), 160)).toMatchObject({
      ok: false,
      code: "refused",
    });
    const bombs = await pngBombs(64);
    expect(await renderer.render("image/png", bombs.interlaced, 160)).toMatchObject({
      ok: false,
      code: "refused",
    });
  });

  it("decodes a logo for its watermark cells, transparency kept, fitted to 768 × 192 (T-158d2b2b2)", async () => {
    const renderer = createThumbnailRenderer();
    renderers.push(renderer);
    const answer = await renderer.renderLogo?.("image/png", makeLogoPng(1600, 200));
    if (answer?.ok !== true || answer.pixels === undefined) throw new Error("no pixels");
    expect(answer.jpeg.byteLength).toBe(0);
    expect([answer.pixels.width, answer.pixels.height]).toEqual([768, 96]);
    // A transparent corner and an opaque middle.
    expect(answer.pixels.data[3]).toBe(0);
    expect(answer.pixels.data[(48 * 768 + 384) * 4 + 3]).toBe(255);
    expect(await renderer.renderLogo?.("image/png", makeJpeg(30, 20))).toMatchObject({
      ok: false,
      code: "refused",
    });
  });

  it("starts a fresh process for every job", async () => {
    const renderer = createThumbnailRenderer();
    renderers.push(renderer);
    expect((await renderer.render("image/jpeg", makeJpeg(40, 30), 160)).ok).toBe(true);
    expect((await renderer.render("image/jpeg", jpegSofSlack(), 160)).ok).toBe(false);
    expect((await renderer.render("image/webp", await makeWebp(20, 10), 160)).ok).toBe(true);
    expect((await renderer.render("image/gif", makeGif(20, 10), 160)).ok).toBe(true);
    expect(renderer.processesStarted()).toBe(4);
  });

  it("reads the file from a descriptor it is given, never moved or closed by it", async () => {
    const renderer = createThumbnailRenderer();
    renderers.push(renderer);
    const path = join(tmpdir(), `oculus-thumb-test-${String(process.pid)}.jpg`);
    writeFileSync(path, makeJpeg(200, 100));
    const fd = openSync(path, "r");
    try {
      const first = await renderer.render("image/jpeg", { fd }, 160);
      const second = await renderer.render("image/jpeg", { fd }, 160);
      expect(first.ok && second.ok).toBe(true);
      if (first.ok) expect(decodeJpeg(first.jpeg)).toMatchObject({ width: 160, height: 80 });
      // Still open, at its start: read by position only.
      const probe = Buffer.alloc(2);
      expect(readSync(fd, probe, 0, 2, null)).toBe(2);
      expect([...probe]).toEqual([0xff, 0xd8]);
    } finally {
      closeSync(fd);
      rmSync(path, { force: true });
    }
  });

  it("refuses an image a decoder throws on (a RangeError from pngjs), so it is remembered", async () => {
    expect(() => decodeImage("image/png", pngShortTrns(), THUMBNAIL_LIMITS)).toThrow("decode");
    const renderer = createThumbnailRenderer();
    renderers.push(renderer);
    expect(await renderer.render("image/png", pngShortTrns(), 160)).toMatchObject({
      ok: false,
      code: "refused",
    });
  });

  it("doesn't count a process's start against a job's time limit (review)", async () => {
    const quick = createThumbnailRenderer({ timeoutMs: 400 });
    renderers.push(quick);
    // The first job starts the process, which compiles the WebP decoder first.
    expect((await quick.render("image/webp", await makeWebp(40, 30), 160)).ok).toBe(true);
    expect((await quick.render("image/jpeg", makeJpeg(40, 30), 160)).ok).toBe(true);
    expect(await quick.render("image/webp", vp8lManyGroups(1024, 1024), 160)).toMatchObject({
      ok: false,
      code: "refused",
    });
  });

  it("answers busy past its queue, kills a job past its time limit, and starts again", async () => {
    const renderer = createThumbnailRenderer({ maxQueued: 1, timeoutMs: 1 });
    renderers.push(renderer);
    const big = makeJpeg(1500, 1500);
    const first = renderer.render("image/jpeg", big, 160);
    const second = renderer.render("image/jpeg", big, 160);
    expect(await renderer.render("image/jpeg", big, 160)).toEqual({ ok: false, code: "busy" });
    expect(await first).toEqual({ ok: false, code: "timeout" });
    expect(await second).toEqual({ ok: false, code: "timeout" });
    expect(renderer.processesStarted()).toBe(2);
    const patient = createThumbnailRenderer({ timeoutMs: 20_000 });
    renderers.push(patient);
    expect((await patient.render("image/jpeg", makeJpeg(50, 50), 160)).ok).toBe(true);
    await patient.close();
    expect(await patient.render("image/jpeg", makeJpeg(50, 50), 160)).toEqual({
      ok: false,
      code: "busy",
    });
  });

  it("makes JPEG thumbnails of JPEG, PNG, GIF and WebP (lossy, lossless, alpha), never touching the original", async () => {
    const renderer = createThumbnailRenderer();
    renderers.push(renderer);
    const cases: [string, string, Buffer, number, number][] = [
      ["JPEG", "image/jpeg", makeJpeg(320, 240), 160, 120],
      ["PNG", "image/png", makePng(240, 320), 120, 160],
      ["GIF", "image/gif", makeGif(64, 32), 64, 32],
      ["WebP lossy", "image/webp", await makeWebp(640, 360), 160, 90],
      ["WebP lossless", "image/webp", await makeWebp(300, 300, { lossless: true }), 160, 160],
      ["WebP alpha", "image/webp", await makeWebp(400, 200, { alpha: true }), 160, 80],
    ];
    for (const [name, format, bytes, width, height] of cases) {
      const before = sha(bytes);
      const result = await renderer.render(format, bytes, 160);
      expect(result.ok, name).toBe(true);
      if (!result.ok) continue;
      // A baseline JPEG, whatever the original was.
      expect([...result.jpeg.subarray(0, 3)], name).toEqual([0xff, 0xd8, 0xff]);
      expect(decodeJpeg(result.jpeg), name).toMatchObject({ width, height });
      // The original is unchanged (a WebP stays the WebP it was).
      expect(sha(bytes), name).toBe(before);
    }
    // The alpha WebP's transparent right edge is white in its thumbnail.
    const alpha = await renderer.render("image/webp", await makeWebp(40, 30, { alpha: true }), 160);
    if (alpha.ok) expect(decodeJpeg(alpha.jpeg).data[(10 * 40 + 39) * 4]).toBeGreaterThan(230);
  });
});

const MIB = 1024 * 1024;

/** The four repros of the third review (D-097), built in code. */
async function repros(): Promise<[string, string, Buffer, string][]> {
  return [
    ["A: DRI slack hiding a 3,800² frame", "image/jpeg", jpegDriSlack(), "jpeg_segment"],
    ["B: SOF slack hiding a 5,000² frame", "image/jpeg", jpegSofSlack(), "jpeg_segment"],
    ["C: VP8L, a group a block, cache bits 11", "image/webp", vp8lBigTables(), "too_large"],
    ["D: VP8L-compressed ALPH in lossy WebP", "image/webp", await alphBigTables(), "too_large"],
  ];
}

describe("a decoder process that can't start (review 2, B1)", () => {
  it("answers failed when the spawn throws (ENOMEM), and the next job still runs", async () => {
    let calls = 0;
    const renderer = createThumbnailRenderer({
      spawn: (options) => {
        calls++;
        if (calls === 1) throw Object.assign(new Error("spawn ENOMEM"), { code: "ENOMEM" });
        return spawnDecoder(options);
      },
    });
    renderers.push(renderer);
    // Marked as never started (S-172): the chosen renderer counts these.
    expect(await renderer.render("image/jpeg", makeJpeg(40, 30), 160)).toEqual({
      ok: false,
      code: "failed",
      notStarted: true,
    });
    expect((await renderer.render("image/jpeg", makeJpeg(40, 30), 160)).ok).toBe(true);
  });

  it("marks a child the host refuses before it starts (EAGAIN) as never started (S-172)", async () => {
    const renderer = createThumbnailRenderer({
      spawn: () => {
        const fake = Object.assign(new EventEmitter(), {
          pid: undefined,
          stdio: undefined,
          kill: () => false,
        });
        setImmediate(() =>
          fake.emit("error", Object.assign(new Error("spawn EAGAIN"), { code: "EAGAIN" })),
        );
        return fake as unknown as ReturnType<typeof spawnDecoder>;
      },
    });
    renderers.push(renderer);
    expect(await renderer.render("image/jpeg", makeJpeg(40, 30), 160)).toEqual({
      ok: false,
      code: "failed",
      notStarted: true,
    });
  });

  it("answers failed for a child with no stdio that reports EMFILE, never crashing, then pauses (review 3)", async () => {
    let calls = 0;
    let clock = 1_000_000;
    const renderer = createThumbnailRenderer({
      now: () => clock,
      spawn: (options) => {
        calls++;
        if (calls > 1) return spawnDecoder(options);
        // What Node gives when the spawn fails for want of descriptors:
        // no process ID, no stdio, an 'error' event a moment later.
        const fake = Object.assign(new EventEmitter(), {
          pid: undefined,
          stdio: undefined,
          kill: () => false,
        });
        setImmediate(() =>
          fake.emit("error", Object.assign(new Error("spawn EMFILE"), { code: "EMFILE" })),
        );
        return fake as unknown as ChildProcess;
      },
    });
    renderers.push(renderer);
    expect(await renderer.render("image/png", makePng(20, 20), 160)).toEqual({
      ok: false,
      code: "failed",
    });
    // For a minute no process is started: busy at once.
    clock += DESCRIPTOR_PAUSE_MS - 1;
    expect(await renderer.render("image/png", makePng(20, 20), 160)).toEqual({
      ok: false,
      code: "busy",
    });
    expect(calls).toBe(1);
    clock += 2;
    expect((await renderer.render("image/png", makePng(20, 20), 160)).ok).toBe(true);
    expect(calls).toBe(2);
  });

  it("starts no process with too few descriptors free (review 3)", async () => {
    const renderer = createThumbnailRenderer({ minFreeDescriptors: Number.MAX_SAFE_INTEGER });
    renderers.push(renderer);
    expect(await renderer.render("image/jpeg", makeJpeg(20, 10), 160)).toEqual({
      ok: false,
      code: "busy",
    });
    expect(renderer.processesStarted()).toBe(0);
  });

  it("answers failed, not lost, for a process that dies before its watchdog took the job (review 3)", async () => {
    const renderer = createThumbnailRenderer({
      spawn: (options) => {
        const child = spawnDecoder(options);
        // Killed while still starting (it takes some 300 ms to be ready).
        setTimeout(() => child.kill("SIGKILL"), 30);
        return child;
      },
    });
    renderers.push(renderer);
    expect(await renderer.render("image/jpeg", makeJpeg(20, 10), 160)).toEqual({
      ok: false,
      code: "failed",
    });
  });

  it("answers failed when the bytes can't be written for it, and keeps going", async () => {
    const renderer = createThumbnailRenderer();
    renderers.push(renderer);
    const saved = process.env.TMPDIR;
    process.env.TMPDIR = join(tmpdir(), "no-such-folder-for-oculus");
    try {
      expect(await renderer.render("image/jpeg", makeJpeg(40, 30), 160)).toEqual({
        ok: false,
        code: "failed",
      });
    } finally {
      if (saved === undefined) delete process.env.TMPDIR;
      else process.env.TMPDIR = saved;
    }
    expect((await renderer.render("image/jpeg", makeJpeg(40, 30), 160)).ok).toBe(true);
  });

  it("answers lost, not killed, for a SIGKILL nothing confirmed as the cap (review 2)", async () => {
    let child: ChildProcess | undefined;
    // Whether its watchdog has taken the job: a kill before that is a
    // start-up failure ("failed"), not this case.
    const job = { started: false };
    const renderer = createThumbnailRenderer({
      spawn: (options) => {
        const spawned = spawnDecoder(options);
        spawned.on("message", (message: unknown) => {
          if (typeof message === "object" && message !== null && "started" in message) {
            job.started = true;
          }
        });
        return (child = spawned);
      },
    });
    renderers.push(renderer);
    const pending = renderer.render("image/jpeg", flatJpeg(2480, 2480), 160);
    // Killed from outside (as the system's out-of-memory killer would) once
    // the decode is well under way (100 MiB over its size when it took the job).
    let start: number | undefined;
    for (let k = 0; k < 5000; k++) {
      await new Promise((resolve) => setTimeout(resolve, 2));
      if (!job.started) continue;
      const rss = child?.pid === undefined ? undefined : procMemory(child.pid)?.rss;
      if (rss === undefined) continue;
      start ??= rss;
      if (rss - start > 100 * MIB) break;
    }
    child?.kill("SIGKILL");
    expect(await pending).toMatchObject({ ok: false, code: "lost" });
    // Not retried: only a confirmed kill is.
    expect(renderer.processesStarted()).toBe(1);
  });

  it("ends a job past its deadline from inside the process, without the parent (review 2)", async () => {
    const file = join(tmpdir(), `oculus-deadline-${String(process.pid)}.jpg`);
    writeFileSync(file, flatJpeg(2480, 2480));
    const fd = openSync(file, "r");
    try {
      const child = spawnDecoder({
        fd,
        killAt: DECODE_MEMORY_CAP_BYTES - KILL_HEADROOM_BYTES,
        heapMiB: 384,
      });
      const pipe = (child.stdio as readonly unknown[])[DECODER_MARKER_FD] as NodeJS.ReadableStream;
      let report = "";
      pipe.on("data", (c: Buffer) => {
        report += c.toString();
      });
      let sentAt = 0;
      child.on("message", (message: { ready?: boolean }) => {
        if (message.ready === true) {
          sentAt = Date.now();
          child.send({ id: 1, format: "image/jpeg", box: 160, timeoutMs: 200 });
        }
      });
      const [, signal] = await new Promise<[number | null, string | null]>((resolve) =>
        child.on("close", (code, sig) => {
          resolve([code, sig]);
        }),
      );
      expect(signal).toBe("SIGKILL");
      expect(report.startsWith("timeout")).toBe(true);
      expect(Date.now() - sentAt).toBeLessThan(1000);
    } finally {
      closeSync(fd);
      rmSync(file, { force: true });
    }
  });
});

describe("the third review's repros (T-072)", () => {
  it("refuses each one by its plan, and in the decoder process", { timeout: 120_000 }, async () => {
    const renderer = createThumbnailRenderer();
    renderers.push(renderer);
    for (const [name, format, bytes, code] of await repros()) {
      expect(() => planDecode(format, bytes, THUMBNAIL_LIMITS), name).toThrow(code);
      const result = await renderer.render(format, bytes, 160);
      expect(result, name).toMatchObject({ ok: false, code: "refused" });
      // Refused from the plan: the process barely grew.
      expect(result.peakBytes ?? 0, name).toBeLessThan(64 * MIB);
    }
    // A fresh process after each refusal.
    expect(renderer.processesStarted()).toBe(4);
  });

  it(
    "kills each one under the memory cap when the plan is skipped, the peak within the cap",
    { timeout: 300_000 },
    async () => {
      // One at a time: each would take 550 MiB to 1 GiB uncapped.
      const peaks: string[] = [];
      for (const [name, format, bytes] of await repros()) {
        const renderer = createThumbnailRenderer({ check: "unplanned", timeoutMs: 60_000 });
        renderers.push(renderer);
        const result = await renderer.render(format, bytes, 160);
        expect(result, name).toMatchObject({ ok: false, code: "killed" });
        peaks.push(`${name}: ${String(Math.round((result.peakBytes ?? 0) / MIB))} MiB`);
        expect(result.peakBytes, name).toBeGreaterThan(DECODE_MEMORY_CAP_BYTES / 2);
        expect(result.peakBytes, name).toBeLessThanOrEqual(DECODE_MEMORY_CAP_BYTES);
        // Killed twice (a kill is tried once more in a fresh process before it counts).
        expect(renderer.processesStarted(), name).toBe(2);
        expect((await renderer.render("image/jpeg", makeJpeg(30, 20), 160)).ok, name).toBe(true);
        await renderer.close();
      }
      process.stdout.write(`Killed at: ${peaks.join("; ")}\n`);
    },
  );

  it(
    "holds the cap by the process's own watchdog alone (the parent not watching)",
    { timeout: 300_000 },
    async () => {
      const peaks: string[] = [];
      const all = await repros();
      for (const [name, format, bytes] of [all[0], all[3]].filter((r) => r !== undefined)) {
        const renderer = createThumbnailRenderer({ check: "unplanned", parentWatch: false });
        renderers.push(renderer);
        const result = await renderer.render(format, bytes, 160);
        // The watchdog's own report gives the peak.
        expect(result, name).toMatchObject({ ok: false, code: "killed" });
        peaks.push(`${name}: ${String(Math.round((result.peakBytes ?? 0) / MIB))} MiB`);
        expect(result.peakBytes, name).toBeGreaterThan(DECODE_MEMORY_CAP_BYTES / 2);
        expect(result.peakBytes, name).toBeLessThanOrEqual(DECODE_MEMORY_CAP_BYTES);
        await renderer.close();
      }
      process.stdout.write(`Watchdog alone killed at: ${peaks.join("; ")}\n`);
    },
  );

  it(
    "holds the cap while the server's event loop is blocked for a second at a time (review B1)",
    { timeout: 300_000 },
    async () => {
      const [, format, bytes] = (await repros())[3] ?? [];
      const renderer = createThumbnailRenderer({ check: "unplanned", timeoutMs: 120_000 });
      renderers.push(renderer);
      let done: Awaited<ReturnType<typeof renderer.render>> | undefined;
      void renderer.render(format ?? "", bytes ?? Buffer.alloc(0), 160).then((r) => {
        done = r;
      });
      // The parent's sampler can't run while this loop spins; the watchdog can.
      while (done === undefined) {
        const until = Date.now() + 1000;
        while (Date.now() < until) {
          // Blocked.
        }
        await new Promise((resolve) => setImmediate(resolve));
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
      const result = done;
      process.stdout.write(
        `Parent blocked, killed at: ${String(Math.round((result.peakBytes ?? 0) / MIB))} MiB\n`,
      );
      expect(result).toMatchObject({ ok: false, code: "killed" });
      expect(result.peakBytes).toBeLessThanOrEqual(DECODE_MEMORY_CAP_BYTES);
    },
  );

  it(
    "ends a decoder process whose parent died mid-decode (review B1)",
    { timeout: 120_000 },
    async () => {
      // A stand-in server: starts a decoder on a slow, legal decode, says its
      // process ID once the job is sent, then is killed.
      const dir = tmpdir();
      const file = join(dir, `oculus-orphan-${String(process.pid)}.jpg`);
      writeFileSync(file, flatJpeg(2480, 2480));
      const worker = fileURLToPath(new URL("./thumbnail-worker.ts", import.meta.url));
      const script = `
        const m = await import(${JSON.stringify(worker)});
        const { openSync } = await import("node:fs");
        const child = m.spawnDecoder({ fd: openSync(${JSON.stringify(file)}, "r"), killAt: m.DECODE_MEMORY_CAP_BYTES - m.KILL_HEADROOM_BYTES, heapMiB: 384 });
        child.on("message", (message) => {
          if (message.ready) {
            child.send({ id: 1, format: "image/jpeg", box: 160 });
            process.stdout.write(String(child.pid) + "\\n");
          }
        });
      `;
      const server = spawn(process.execPath, ["--input-type=module", "-e", script], {
        stdio: ["ignore", "pipe", "ignore"],
        env: { PATH: process.env.PATH ?? "" },
      });
      try {
        const pid = await new Promise<number>((resolve, reject) => {
          let out = "";
          server.stdout.on("data", (c: Buffer) => {
            out += c.toString();
            if (out.includes("\n")) resolve(Number(out.trim()));
          });
          server.on("exit", () => {
            reject(new Error("the stand-in server ended first"));
          });
        });
        await new Promise((resolve) => setTimeout(resolve, 150));
        // Alive: there, and not a zombie waiting to be reaped.
        const alive = (): boolean => {
          try {
            return !/^State:\s*Z/m.test(readFileSync(`/proc/${String(pid)}/status`, "latin1"));
          } catch {
            return false;
          }
        };
        expect(alive()).toBe(true);
        server.kill("SIGKILL");
        const killedAt = Date.now();
        while (alive() && Date.now() - killedAt < 5000) {
          await new Promise((resolve) => setTimeout(resolve, 2));
        }
        const gone = Date.now() - killedAt;
        process.stdout.write(`Orphaned decoder gone after ${String(gone)} ms\n`);
        // Its watchdog sees the parent gone within a few milliseconds; the
        // decode alone would take far longer.
        expect(alive()).toBe(false);
        expect(gone).toBeLessThan(500);
      } finally {
        server.kill("SIGKILL");
        rmSync(file, { force: true });
      }
    },
  );
});

describe("walk bombs: the server reads only a header (review of T-072, B2)", () => {
  it(
    "keeps the server's event loop free and its memory flat; each is refused in the decoder process",
    { timeout: 600_000 },
    async () => {
      const cases: [string, string, () => Promise<Buffer> | Buffer, string][] = [
        ["J1: 17 million DRI segments", "image/jpeg", () => jpegManyDri(), "refused"],
        ["P1: 8.7 million empty IDAT chunks", "image/png", () => pngEmptyIdats(), "refused"],
        ["P2: 8.7 million empty tEXt chunks", "image/png", () => pngEmptyTexts(), "refused"],
        ["W1: 13 million unknown WebP chunks", "image/webp", () => webpManyChunks(), "refused"],
        ["G1: 6.6 million 1 × 1 GIF frames", "image/gif", () => gifManyFrames(), "refused"],
      ];
      const lines: string[] = [];
      for (const [name, format, make, code] of cases) {
        const path = join(tmpdir(), `oculus-walk-bomb-${String(process.pid)}`);
        {
          const bytes = await make();
          expect(bytes.length, name).toBeGreaterThan(99 * MIB);
          writeFileSync(path, bytes);
        }
        await new Promise((resolve) => setTimeout(resolve, 50));
        const fd = openSync(path, "r");
        try {
          const before = process.memoryUsage.rss();
          const delay = monitorEventLoopDelay({ resolution: 10 });
          delay.enable();
          // What the server does (files.ts): the header, then the descriptor.
          const head = Buffer.alloc(THUMBNAIL_HEADER_BYTES);
          readSync(fd, head, 0, head.length, 0);
          let result: { ok: boolean; code?: string; peakBytes?: number } | undefined;
          try {
            precheckThumbnail(format, head, THUMBNAIL_LIMITS);
          } catch {
            result = { ok: false, code: "refused" };
          }
          if (result === undefined) {
            const renderer = createThumbnailRenderer();
            renderers.push(renderer);
            result = await renderer.render(format, { fd }, 160);
          }
          delay.disable();
          const grew = process.memoryUsage.rss() - before;
          const worst = delay.max / 1e6;
          lines.push(
            `${name}: ${result.ok ? "made" : String(result.code)}, event loop delay max ${worst.toFixed(0)} ms, server RSS ${grew >= 0 ? "+" : ""}${String(Math.round(grew / MIB))} MiB, decoder ${String(Math.round((result.peakBytes ?? 0) / MIB))} MiB`,
          );
          expect(result, name).toMatchObject({ ok: false, code });
          expect(worst, name).toBeLessThan(100);
          expect(grew, name).toBeLessThan(32 * MIB);
        } finally {
          closeSync(fd);
          rmSync(path, { force: true });
        }
      }
      process.stdout.write(`Walk bombs: ${lines.join("; ")}\n`);
    },
  );

  it("refuses each in the plan as soon as its count passes the limit", async () => {
    for (const [name, format, bytes, code] of [
      ["J1", "image/jpeg", jpegManyDri(1_000_000), "jpeg_segments"],
      ["P1", "image/png", pngEmptyIdats(1_000_000), "png_chunk"],
      ["P2", "image/png", pngEmptyTexts(1_000_000), "png_chunks"],
      ["W1", "image/webp", await webpManyChunks(1_000_000), "webp_chunks"],
      ["G1", "image/gif", gifManyFrames(1_000_000), "gif_blocks"],
    ] as const) {
      expect(() => planDecode(format, bytes, THUMBNAIL_LIMITS), name).toThrow(code);
    }
    // Small ones of the same shapes are real images.
    expect(planDecode("image/png", pngEmptyTexts(4000), THUMBNAIL_LIMITS).width).toBe(8);
    expect(planDecode("image/gif", gifManyFrames(4000), THUMBNAIL_LIMITS).width).toBe(1);
  });
});

describe("peak memory of the largest images accepted (review B2, T-072)", () => {
  it(
    "keeps each decode's peak, measured in the decoder process, under its plan and the cap",
    { timeout: 600_000 },
    async () => {
      const cases: [string, string, () => Promise<Buffer> | Buffer][] = [
        ["JPEG 2,480² (4:4:4)", "image/jpeg", () => flatJpeg(2480, 2480)],
        // Decoded at 1/8 from their DC terms (T-074a).
        ["JPEG 7,000² (4:4:4, at 1/8)", "image/jpeg", () => flatJpeg(7000, 7000)],
        [
          "JPEG 4,000 × 3,000 noise, quality 95 (at 1/8)",
          "image/jpeg",
          () => noiseJpeg(4000, 3000),
        ],
        [
          "JPEG 8,000 × 6,000 progressive 4:2:0 (at 1/8)",
          "image/jpeg",
          () =>
            blockJpeg(8000, 6000, levels, {
              progressive: true,
              successive: 1,
              sampling: [
                [2, 2],
                [1, 1],
                [1, 1],
              ],
            }),
        ],
        // Progressive, at 1/4 with its kept terms and history (T-074b2).
        [
          "JPEG 3,600² progressive 4:4:4 (at 1/4)",
          "image/jpeg",
          () => blockJpeg(3600, 3600, levels, { progressive: true, successive: 1 }),
        ],
        [
          "JPEG 3,800 × 3,600 progressive 4:2:0 (at 1/4)",
          "image/jpeg",
          () =>
            blockJpeg(3800, 3600, levels, {
              progressive: true,
              sampling: [
                [2, 2],
                [1, 1],
                [1, 1],
              ],
            }),
        ],
        ["PNG RGBA16 2,660² (noise)", "image/png", () => noisePng(2660, 2660, 16)],
        ["PNG RGBA8 3,700² (noise)", "image/png", () => noisePng(3700, 3700)],
        ["GIF 5,240²", "image/gif", () => makeGif(5240, 5240)],
        ["WebP lossy 4,650²", "image/webp", () => makeWebp(4650, 4650)],
        ["WebP lossless 2,500²", "image/webp", () => makeWebp(2500, 2500, { lossless: true })],
        // The second review's shape at the largest size accepted: a group per 4 × 4 block.
        ["WebP lossless 616², 23,716 groups", "image/webp", () => vp8lManyGroups(616, 616)],
        // Repros C and D's shapes at the largest sizes accepted.
        ["WebP lossless 476², cache bits 11", "image/webp", () => vp8lBigTables(476)],
        ["WebP lossy 476², VP8L alpha", "image/webp", () => alphBigTables(476)],
      ];
      const peaks: string[] = [];
      for (const [name, format, make] of cases) {
        const bytes = await make();
        const plan = planDecode(format, bytes, THUMBNAIL_LIMITS);
        expect(plan.bytes, name).toBeLessThanOrEqual(DECODE_BUDGET_BYTES);
        // A fresh decoder process for each, so each baseline is its own.
        const renderer = createThumbnailRenderer({ timeoutMs: 120_000 });
        const result = await renderer.render(format, bytes, 160);
        await renderer.close();
        expect(result.ok, name).toBe(true);
        const growth = result.peakBytes ?? Number.NaN;
        peaks.push(
          `${name}: ${String(Math.round(growth / MIB))} MiB (plan ${String(Math.round(plan.bytes / MIB))} MiB)`,
        );
        // The plan is an upper bound, and the cap is never near.
        expect(growth, name).toBeLessThan(plan.bytes);
        expect(growth, name).toBeLessThan(DECODE_MEMORY_CAP_BYTES);
      }
      process.stdout.write(`Peak RSS growth: ${peaks.join("; ")}\n`);
    },
  );
});

describe("a memory reading that can't be real (S-346, the live site)", () => {
  it("is no reading: the guard stands aside rather than killing every image", async () => {
    const { plausibleMemory } = await import("./thumbnail-worker.js");
    const machine = 8 * 1024 ** 3;
    expect(plausibleMemory(120 * 1024 ** 2, machine)).toBe(true);
    // What SiteGround's Node reported, with no /proc: tens of terabytes.
    expect(plausibleMemory(47_852_451_757_285, machine)).toBe(false);
    expect(plausibleMemory(0, machine)).toBe(false);
    expect(plausibleMemory(Number.NaN, machine)).toBe(false);
  });
});
