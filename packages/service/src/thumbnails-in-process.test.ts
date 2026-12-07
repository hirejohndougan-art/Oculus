// Image work without child processes (T-111f, D-243): thumbnails and zoom
// images made in this process within the smaller limits; hostile and
// oversized images refused or answered `not_here` before they cost more
// than those limits allow; WebP never decoded here; the queue; choosing
// between the decoder process and this process. Every image is invented
// (images.fixtures.ts) and made here.
import { closeSync, ftruncateSync, openSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { monitorEventLoopDelay } from "node:perf_hooks";
import { afterAll, describe, expect, it } from "vitest";
import {
  DECODE_BUDGET_BYTES,
  THUMBNAIL_LIMITS,
  ImageRefused,
  planDecode,
} from "./thumbnail-worker.js";
import {
  IN_PROCESS_LIMITS,
  IN_PROCESS_SOURCE_MAX_BYTES,
  createChosenRenderer,
  createInProcessRenderer,
} from "./thumbnails-in-process.js";
import type { RenderResult, ThumbnailRenderer } from "./thumbnails.js";
import {
  blockJpeg,
  decodeJpeg,
  flatJpeg,
  hugeGif,
  hugeJpeg,
  jpegDriSlack,
  jpegSmuggles,
  makeGif,
  makeJpeg,
  makePng,
  makeWebp,
  pngBombs,
  rawAcCode,
  rawDcCode,
  rawProgressiveJpeg,
  zeroPng,
  type RawScan,
} from "./images.fixtures.js";

const MIB = 1024 * 1024;
const files: string[] = [];
afterAll(() => {
  for (const f of files) rmSync(f, { force: true });
});

/** A file on disk, open for reading (the service hands the renderer a descriptor). */
function onDisk(bytes: Uint8Array | { sparse: number }): number {
  const path = join(tmpdir(), `oculus-in-process-${String(process.pid)}-${String(files.length)}`);
  files.push(path);
  if (bytes instanceof Uint8Array) {
    writeFileSync(path, bytes);
  } else {
    writeFileSync(path, makeJpeg(8, 8));
    const fd = openSync(path, "r+");
    ftruncateSync(fd, bytes.sparse);
    closeSync(fd);
  }
  return openSync(path, "r");
}

/** A JPEG made at 8 × 8 whose frame header claims `width` × `height`. */
function claimingJpeg(width: number, height: number): Buffer {
  const out = Buffer.from(makeJpeg(8, 8));
  for (let i = 2; i + 9 < out.length;) {
    const marker = out[i + 1] ?? 0;
    const length = out.readUInt16BE(i + 2);
    if (marker === 0xc0) {
      out.writeUInt16BE(height, i + 5);
      out.writeUInt16BE(width, i + 7);
      return out;
    }
    i += 2 + length;
  }
  throw new Error("no frame header");
}

const renderers: ThumbnailRenderer[] = [];
const fresh = (options: Parameters<typeof createInProcessRenderer>[0] = {}) => {
  const r = createInProcessRenderer(options);
  renderers.push(r);
  return r;
};
afterAll(async () => {
  for (const r of renderers) await r.close();
});

const codeOf = (r: RenderResult): string => (r.ok ? "ok" : r.code);

describe("the smaller limits (T-111f)", () => {
  it("are smaller than the decoder process's in every way", () => {
    expect(IN_PROCESS_LIMITS.maxPixels).toBeLessThan(THUMBNAIL_LIMITS.maxPixels);
    expect(IN_PROCESS_LIMITS.maxSide).toBeLessThan(THUMBNAIL_LIMITS.maxSide);
    expect(IN_PROCESS_LIMITS.budgetBytes).toBeLessThanOrEqual(DECODE_BUDGET_BYTES / 5);
    expect(IN_PROCESS_SOURCE_MAX_BYTES).toBe(12 * MIB);
  });

  it("hold in the plan: an image the decoder process may decode whole is too large here", async () => {
    // 3,000 × 3,000 RGBA: about 160 MiB to decode, within the process's
    // budget but over the 64 MiB here.
    const png = await zeroPng(3000, 3000);
    expect(planDecode("image/png", png, THUMBNAIL_LIMITS).bytes).toBeLessThan(DECODE_BUDGET_BYTES);
    expect(() => planDecode("image/png", png, IN_PROCESS_LIMITS)).toThrow("too_large");
    expect(codeOf(await fresh().render("image/png", png, 160))).toBe("not_here");
  });

  it("can't be widened by an option or a budget above the process's", async () => {
    const wide = fresh({
      limits: { maxPixels: 1e9, maxSide: 1e6, budgetBytes: 1e12 },
      sourceMaxBytes: 1e12,
    });
    expect(codeOf(await wide.render("image/jpeg", claimingJpeg(4100, 4100), 160))).toBe("not_here");
    expect(() =>
      planDecode("image/png", makePng(8, 8), { ...THUMBNAIL_LIMITS, budgetBytes: 1e15 }),
    ).not.toThrow();
    // A budget of 0, below zero or not a number allows nothing, never the default.
    for (const budgetBytes of [0, -1, Number.NaN]) {
      const none = fresh({ limits: { ...IN_PROCESS_LIMITS, budgetBytes } });
      expect(codeOf(await none.render("image/jpeg", makeJpeg(16, 16), 8))).toBe("not_here");
      expect(() =>
        planDecode("image/png", makePng(8, 8), { ...THUMBNAIL_LIMITS, budgetBytes }),
      ).toThrow("too_large");
    }
    // A budget above the process's is cut to it.
    const bombish = { ...THUMBNAIL_LIMITS, budgetBytes: Number.POSITIVE_INFINITY };
    const big = await zeroPng(6000, 6000);
    expect(() => planDecode("image/png", big, bombish)).toThrow("too_large");
  });

  it("plans every image it makes within the budget here", async () => {
    const images: [string, Uint8Array][] = [
      ["image/jpeg", makeJpeg(640, 480)],
      ["image/png", makePng(640, 480)],
      ["image/gif", makeGif(320, 240)],
      // Large enough that only a scaled decode fits here (12 megapixels).
      ["image/jpeg", flatJpeg(4000, 3000)],
    ];
    const r = fresh();
    for (const [format, bytes] of images) {
      const plan = planDecode(format, bytes, IN_PROCESS_LIMITS);
      expect(plan.bytes).toBeLessThanOrEqual(IN_PROCESS_LIMITS.budgetBytes);
      const result = await r.render(format, bytes, 160);
      expect(result.ok).toBe(true);
      if (result.ok) {
        const out = decodeJpeg(result.jpeg);
        expect(Math.max(out.width, out.height)).toBe(160);
      }
    }
    expect(planDecode("image/jpeg", flatJpeg(4000, 3000), IN_PROCESS_LIMITS).scale).toBeDefined();
    expect(r.processesStarted()).toBe(0);
    expect(await r.where?.()).toBe("in-process");
  });
});

describe("hostile and oversized images, made in process (T-111f)", () => {
  it("refuses decompression bombs before inflating them", async () => {
    const bombs = await pngBombs(64);
    const r = fresh();
    expect(codeOf(await r.render("image/png", bombs.small, 160))).toBe("refused");
    expect(codeOf(await r.render("image/png", bombs.interlaced, 160))).toBe("refused");
    // A header claiming 60,000 × 60,000: never decoded.
    expect(codeOf(await r.render("image/png", bombs.huge, 160))).toBe("not_here");
  });

  it("answers not_here for headers past the limits here, without decoding them", async () => {
    const r = fresh();
    const delay = monitorEventLoopDelay({ resolution: 5 });
    delay.enable();
    for (const bytes of [hugeJpeg(), claimingJpeg(4100, 4100), claimingJpeg(10_001, 100)]) {
      expect(codeOf(await r.render("image/jpeg", bytes, 160))).toBe("not_here");
    }
    expect(codeOf(await r.render("image/gif", hugeGif(), 160))).toBe("not_here");
    delay.disable();
    // Nothing was decoded: the event loop was never held for long.
    expect(delay.max / 1e6).toBeLessThan(500);
  });

  it("never reads a file over 12 MiB (its size is asked first)", async () => {
    const fd = onDisk({ sparse: IN_PROCESS_SOURCE_MAX_BYTES + 1 });
    try {
      expect(codeOf(await fresh().render("image/jpeg", { fd }, 160))).toBe("not_here");
    } finally {
      closeSync(fd);
    }
    // A smaller cap, set for a test, holds the same way.
    const small = onDisk(makeJpeg(64, 64));
    try {
      expect(
        codeOf(await fresh({ sourceMaxBytes: 100 }).render("image/jpeg", { fd: small }, 160)),
      ).toBe("not_here");
    } finally {
      closeSync(small);
    }
  });

  it("makes a thumbnail from a file on a descriptor, as the service hands it", async () => {
    const fd = onDisk(makeJpeg(300, 200));
    try {
      const result = await fresh().render("image/jpeg", { fd }, 160);
      expect(result.ok).toBe(true);
    } finally {
      closeSync(fd);
    }
  });

  it("never decodes WebP here (its decoder is WebAssembly)", async () => {
    const webp = await makeWebp(16, 16);
    expect(codeOf(await fresh().render("image/webp", webp, 160))).toBe("not_here");
  });

  it("refuses smuggled and broken JPEGs as the decoder process does", async () => {
    const r = fresh();
    const smuggled = jpegSmuggles(16, 16);
    for (const bytes of Object.values(smuggled)) {
      expect(["refused", "not_here"]).toContain(codeOf(await r.render("image/jpeg", bytes, 160)));
    }
    // A DRI whose slack hides a 3,800² frame: refused by the strict walk.
    expect(codeOf(await r.render("image/jpeg", jpegDriSlack(), 160))).toBe("refused");
    const junk = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(300, 0x41)]);
    expect(codeOf(await r.render("image/jpeg", junk, 160))).toBe("refused");
    // Not the format named: refused, never guessed.
    expect(codeOf(await r.render("image/png", makeJpeg(16, 16), 160))).toBe("refused");
    expect(codeOf(await r.render("image/tiff", makeJpeg(16, 16), 160))).toBe("not_here");
  });

  it("makes small zoom regions, and answers not_here for ones over the budget here", async () => {
    const r = fresh();
    const jpeg = makeJpeg(400, 300);
    const small = await r.renderRegion?.("image/jpeg", jpeg, {
      x: 0,
      y: 0,
      w: 200,
      h: 150,
      width: 100,
      height: 75,
    });
    expect(small?.ok).toBe(true);
    const big = await r.renderRegion?.("image/png", await zeroPng(3000, 3000), {
      x: 0,
      y: 0,
      w: 3000,
      h: 3000,
      width: 1500,
      height: 1500,
    });
    expect(big === undefined ? "" : codeOf(big)).toBe("not_here");
    // An output over a megapixel isn't made here, whatever the image.
    const wide = await r.renderRegion?.("image/jpeg", jpeg, {
      x: 0,
      y: 0,
      w: 400,
      h: 300,
      width: 1200,
      height: 900,
    });
    expect(wide === undefined ? "" : codeOf(wide)).toBe("not_here");
  });

  it("counts a region's output in the plan of a whole decode here (review: twice the plan)", async () => {
    // 2,000 × 2,000 grey: its decode fits the budget here; a full-size
    // region's scaling and encoding on top don't.
    const png = await zeroPng(2000, 2000, 8, 0);
    const extra = 16 * 512 * 512;
    const alone = planDecode("image/png", png, IN_PROCESS_LIMITS);
    expect(alone.bytes).toBeLessThanOrEqual(IN_PROCESS_LIMITS.budgetBytes);
    const withRegion = planDecode("image/png", png, IN_PROCESS_LIMITS, undefined, extra);
    expect(withRegion.bytes - alone.bytes).toBeGreaterThanOrEqual(extra);
    // A full-size 2,000² region on top is over the budget here.
    expect(() =>
      planDecode("image/png", png, IN_PROCESS_LIMITS, undefined, 16 * 1000 * 1000),
    ).toThrow("too_large");
    // The decoder process's plan is unchanged (its hard cap holds the rest).
    expect(planDecode("image/png", png, THUMBNAIL_LIMITS, undefined, extra).bytes).toBe(
      planDecode("image/png", png, THUMBNAIL_LIMITS).bytes,
    );
  });

  it("makes no zoom regions at all when they are turned off (the public image service)", async () => {
    const r = fresh({ regions: false });
    const region = { x: 0, y: 0, w: 64, h: 64, width: 32, height: 32 };
    const fd = onDisk(makeJpeg(64, 64));
    try {
      const answer = await r.renderRegion?.("image/jpeg", { fd }, region);
      expect(answer === undefined ? "" : codeOf(answer)).toBe("not_here");
    } finally {
      closeSync(fd);
    }
    // Thumbnails are still made.
    expect((await r.render("image/jpeg", makeJpeg(64, 64), 32)).ok).toBe(true);
  });

  it("makes not even the whole image at a listed size with regions off (S-191, D-250)", async () => {
    // S-181 once made this one for visitors; since S-185 the item page shows
    // the original file in process, and a decode in a visitor's request
    // can't be stopped, so nothing is made for them here.
    const r = fresh({ regions: false });
    const whole = { x: 0, y: 0, w: 64, h: 64, width: 64, height: 64 };
    const fd = onDisk(makeJpeg(64, 64));
    try {
      const answer = await r.renderRegion?.("image/jpeg", { fd }, whole);
      expect(answer === undefined ? "" : codeOf(answer)).toBe("not_here");
    } finally {
      closeSync(fd);
    }
    // Staff thumbnails are still made by the same renderer.
    expect((await r.render("image/jpeg", makeJpeg(64, 64), 32)).ok).toBe(true);
  });

  it("decodes nothing more once closed, even a job already started on its way", async () => {
    const r = createInProcessRenderer({ maxQueued: 1 });
    const job = r.render("image/jpeg", makeJpeg(64, 64), 32);
    await r.close();
    expect(codeOf(await job)).toBe("busy");
  });
});

/** An EOB run over `blocks` blocks, in runs of at most 32,767 (T.81 G.1.2.2). */
function eobRun(blocks: number): string {
  let out = "";
  for (let left = blocks; left > 0;) {
    const take = Math.min(left, 32_767);
    const r = Math.floor(Math.log2(take));
    out += rawAcCode(r, 0) + (r === 0 ? "" : (take - (1 << r)).toString(2).padStart(r, "0"));
    left -= take;
  }
  return out;
}

/**
 * A grey progressive JPEG of `side` × `side` built for the slowest decode
 * (S-172): 883 scans, every AC term on its own and refined bit by bit
 * (63 × 14), each scan over every block, all in a few tens of KB.
 */
function manyScans(side: number): Buffer {
  const blocks = Math.ceil(side / 8) ** 2;
  const scans: RawScan[] = [
    { comps: [0], ss: 0, se: 0, ah: 0, al: 0, bits: rawDcCode(0).repeat(blocks) },
  ];
  for (let k = 1; k <= 63; k++) {
    scans.push({ comps: [0], ss: k, se: k, ah: 0, al: 13, bits: eobRun(blocks) });
    for (let al = 12; al >= 0; al--) {
      scans.push({ comps: [0], ss: k, se: k, ah: al + 1, al, bits: eobRun(blocks) });
    }
  }
  return rawProgressiveJpeg({ width: side, height: side, scans });
}

describe("a progressive file's scans in process (S-172, D-251)", () => {
  it("answers not_here for a file of many scans before decoding it, within milliseconds", async () => {
    // 1,400² in 883 scans: about 27 million block visits, about a second of
    // jpeg-js's whole decode (measured 2026-12-07), in under 20 KB.
    const bytes = manyScans(1400);
    expect(bytes.length).toBeLessThan(32 * 1024);
    const started = performance.now();
    expect(codeOf(await fresh().render("image/jpeg", bytes, 480))).toBe("not_here");
    expect(performance.now() - started).toBeLessThan(250);
    // Where a decoder process can start, it is still made (its time limit holds it there).
    expect(() => planDecode("image/jpeg", bytes, THUMBNAIL_LIMITS)).not.toThrow();
  });

  it("weighs each scan by its band: wide refinement scans repeated are refused too (review)", async () => {
    // 720² grey, 990 refinement scans of coefficients 1 to 63 (EOB runs):
    // about 15 KB, and 2.7 s of jpeg-js's whole decode when each scan was
    // counted as one visit a block (the independent review's file).
    const side = 720;
    const blocks = Math.ceil(side / 8) ** 2;
    const scans: RawScan[] = [
      { comps: [0], ss: 0, se: 0, ah: 0, al: 0, bits: rawDcCode(0).repeat(blocks) },
      { comps: [0], ss: 1, se: 63, ah: 0, al: 1, bits: eobRun(blocks) },
    ];
    while (scans.length < 990) {
      scans.push({ comps: [0], ss: 1, se: 63, ah: 1, al: 0, bits: eobRun(blocks) });
    }
    const bytes = rawProgressiveJpeg({ width: side, height: side, scans });
    expect(bytes.length).toBeLessThan(32 * 1024);
    const started = performance.now();
    expect(codeOf(await fresh().render("image/jpeg", bytes, 480))).toBe("not_here");
    expect(performance.now() - started).toBeLessThan(250);
  });

  it("still makes real progressive photographs, whole and scaled", async () => {
    const levels = (k: number, bx: number, by: number): number =>
      (k * 70 + bx * 13 + by * 29) % 256;
    // 3,600² is made at 1/8, which skips the AC scans: never refused for
    // their work (review).
    for (const side of [640, 2000, 3600]) {
      const photo = blockJpeg(side, side, levels, { progressive: true, successive: 1 });
      expect(codeOf(await fresh().render("image/jpeg", photo, 480)), String(side)).toBe("ok");
    }
  });

  it("can't have its scan limit widened, and a limit of 0 or not a number allows nothing", async () => {
    const photo = blockJpeg(64, 64, () => 128, { progressive: true });
    const wide = fresh({ limits: { ...IN_PROCESS_LIMITS, scanWork: 1e15 } });
    expect(codeOf(await wide.render("image/jpeg", manyScans(1400), 480))).toBe("not_here");
    for (const scanWork of [0, -1, Number.NaN]) {
      const none = fresh({ limits: { ...IN_PROCESS_LIMITS, scanWork } });
      expect(codeOf(await none.render("image/jpeg", photo, 32))).toBe("not_here");
    }
  });
});

describe("the queue (T-111f)", () => {
  it("runs one at a time, refuses past the queue, and answers waiting jobs busy when closed", async () => {
    const r = createInProcessRenderer({ maxQueued: 1 });
    const jpeg = makeJpeg(64, 64);
    const first = r.render("image/jpeg", jpeg, 32);
    const second = r.render("image/jpeg", jpeg, 32);
    const third = r.render("image/jpeg", jpeg, 32);
    expect(codeOf(await third)).toBe("busy");
    expect((await first).ok).toBe(true);
    expect((await second).ok).toBe(true);
    const a = r.render("image/jpeg", jpeg, 32);
    const b = r.render("image/jpeg", jpeg, 32);
    await r.close();
    expect(codeOf(await b)).toBe("busy");
    expect(["busy", "ok"]).toContain(codeOf(await a));
    expect(codeOf(await r.render("image/jpeg", jpeg, 32))).toBe("busy");
  });

  it("leaves the queue when a region's client goes", async () => {
    const r = fresh({ maxQueued: 2 });
    const jpeg = makeJpeg(64, 64);
    const region = { x: 0, y: 0, w: 64, h: 64, width: 32, height: 32 };
    const running = r.render("image/jpeg", jpeg, 32);
    const controller = new AbortController();
    const waiting = r.renderRegion?.("image/jpeg", jpeg, region, controller.signal);
    controller.abort();
    expect(waiting === undefined ? "" : codeOf(await waiting)).toBe("busy");
    expect((await running).ok).toBe(true);
  });
});

describe("choosing where images are made (T-111f)", () => {
  /** A renderer that only says which it is. */
  function fake(name: "process" | "in-process") {
    let closed = false;
    const r: ThumbnailRenderer & { closed: () => boolean } = {
      render: () =>
        Promise.resolve({ ok: false, code: name === "process" ? "refused" : "not_here" }),
      renderRegion: () => Promise.resolve({ ok: false, code: "busy" }),
      processesStarted: () => (name === "process" ? 1 : 0),
      close: () => {
        closed = true;
        return Promise.resolve();
      },
      closed: () => closed,
    };
    return r;
  }

  it("follows the choice, asks again when it is old, keeps the last when asking fails", async () => {
    let answer: "process" | "in-process" | Error = "in-process";
    let asked = 0;
    let clock = 0;
    const made = { process: fake("process"), inProcess: fake("in-process") };
    let built = 0;
    const r = createChosenRenderer({
      choose: () => {
        asked++;
        return answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer);
      },
      process: () => {
        built++;
        return made.process;
      },
      inProcess: () => {
        built++;
        return made.inProcess;
      },
      recheckMs: 1000,
      now: () => clock,
    });
    const jpeg = makeJpeg(8, 8);
    expect(codeOf(await r.render("image/jpeg", jpeg, 32))).toBe("not_here");
    expect(await r.where?.()).toBe("in-process");
    await r.render("image/jpeg", jpeg, 32);
    expect(asked).toBe(1);
    clock = 1000;
    answer = "process";
    expect(codeOf(await r.render("image/jpeg", jpeg, 32))).toBe("refused");
    expect(await r.where?.()).toBe("process");
    expect(r.processesStarted()).toBe(1);
    clock = 2000;
    answer = new Error("database down");
    expect(codeOf(await r.render("image/jpeg", jpeg, 32))).toBe("refused");
    expect(asked).toBe(3);
    expect(built).toBe(2);
    await r.close();
    expect(made.process.closed() && made.inProcess.closed()).toBe(true);
    expect(codeOf(await r.render("image/jpeg", jpeg, 32))).toBe("busy");
  });

  it("uses a decoder process when the first choice can't be made", async () => {
    const r = createChosenRenderer({
      choose: () => Promise.reject(new ImageRefused("nope")),
      process: () => fake("process"),
      inProcess: () => fake("in-process"),
    });
    expect(codeOf(await r.render("image/jpeg", makeJpeg(8, 8), 32))).toBe("refused");
    await r.close();
  });
  it("moves this process in process after its own decoder processes are refused twice, whatever the saved check says (S-172)", async () => {
    let clock = 0;
    let refuse = true;
    const process: ThumbnailRenderer = {
      render: () =>
        Promise.resolve(
          refuse ? { ok: false, code: "failed", notStarted: true } : { ok: false, code: "refused" },
        ),
      processesStarted: () => 0,
      close: () => Promise.resolve(),
    };
    const r = createChosenRenderer({
      // Another host's check, saved install-wide: "process".
      choose: () => Promise.resolve("process"),
      process: () => process,
      inProcess: () => fake("in-process"),
      recheckMs: 1000,
      refusedHoldMs: 60_000,
      now: () => clock,
    });
    const jpeg = makeJpeg(8, 8);
    // Once is not enough (a passing failure).
    expect(codeOf(await r.render("image/jpeg", jpeg, 32))).toBe("failed");
    expect(await r.where?.()).toBe("process");
    // Twice in a row: in process here, and said so.
    expect(codeOf(await r.render("image/jpeg", jpeg, 32))).toBe("failed");
    expect(await r.where?.()).toBe("in-process");
    expect(codeOf(await r.render("image/jpeg", jpeg, 32))).toBe("not_here");
    // The saved check asked again meanwhile doesn't undo it.
    clock = 30_000;
    expect(await r.where?.()).toBe("in-process");
    // After the hold, a decoder process is tried again.
    clock = 61_000;
    refuse = false;
    expect(codeOf(await r.render("image/jpeg", jpeg, 32))).toBe("refused");
    expect(await r.where?.()).toBe("process");
    await r.close();
  });

  it("counts only refusals in a row: one that starts in between resets the count", async () => {
    const results: RenderResult[] = [
      { ok: false, code: "failed", notStarted: true },
      { ok: false, code: "refused" },
      { ok: false, code: "failed", notStarted: true },
    ];
    const process: ThumbnailRenderer = {
      render: () => Promise.resolve(results.shift() ?? { ok: false, code: "refused" }),
      processesStarted: () => 0,
      close: () => Promise.resolve(),
    };
    const r = createChosenRenderer({
      choose: () => Promise.resolve("process"),
      process: () => process,
      inProcess: () => fake("in-process"),
    });
    for (let k = 0; k < 3; k++) await r.render("image/jpeg", makeJpeg(8, 8), 32);
    expect(await r.where?.()).toBe("process");
    await r.close();
  });
});
