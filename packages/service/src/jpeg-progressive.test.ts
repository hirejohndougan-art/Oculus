// Large progressive JPEGs at 1/4 and 1/2 (T-074b2, D-097): the AC scans of
// a progressive file (spectral selection, successive approximation, EOB
// runs) read with only the lowest terms of each block kept and each
// block's nonzero history for the refinement scans; compared with
// libjpeg-turbo's own scaled decode, with the same picture saved as a
// baseline file, and with jpeg-js's full decode; and every way a progressive
// file may be wrong (scans out of order, bands repeated, runs past a band,
// data that runs out, markers inside data) refused with a fixed code.
// Every image is invented (images.fixtures.ts, jpeg-progressive.fixtures.ts).
import { inflateSync } from "node:zlib";
import jpeg from "jpeg-js";
import { describe, expect, it } from "vitest";
import {
  DECODE_BUDGET_BYTES,
  ImageRefused,
  JPEG_AC_WORK_LIMIT,
  THUMBNAIL_LIMITS,
  decodeImage,
  decodeJpegDc,
  planDecode,
  renderThumbnail,
} from "./thumbnail-worker.js";
import {
  blockJpeg,
  decodeJpeg,
  rawAcCode,
  rawBits,
  rawDcCode,
  rawProgressiveJpeg,
  type RawScan,
} from "./images.fixtures.js";
import {
  PROGRESSIVE_JPEGS,
  PROGRESSIVE_REFERENCES,
  PROGRESSIVE_SIZE,
} from "./jpeg-progressive.fixtures.js";

const NAMES = ["c444", "c422", "c420", "grey"] as const;
const file = (name: string): Buffer => Buffer.from(PROGRESSIVE_JPEGS[name] ?? "", "base64");

/** A level per component and block that changes across the image. */
const levels = (k: number, bx: number, by: number): number => (k * 70 + bx * 13 + by * 29) % 256;

/** The scans of a file: [ss, se, ah, al, components] each (they are found by FF DA, which entropy-coded data never holds). */
function scansOf(bytes: Uint8Array): number[][] {
  const out: number[][] = [];
  for (let i = 2; i + 4 < bytes.length; i++) {
    if (bytes[i] === 0xff && bytes[i + 1] === 0xda) {
      const count = bytes[i + 4] ?? 0;
      const tail = i + 5 + 2 * count;
      out.push([
        bytes[tail] ?? 0,
        bytes[tail + 1] ?? 0,
        (bytes[tail + 2] ?? 0) >> 4,
        (bytes[tail + 2] ?? 0) & 15,
        count,
      ]);
    }
  }
  return out;
}

describe("progressive JPEGs at 1/4 and 1/2 against real decoders (T-074b2)", () => {
  it("the files really are progressive: spectral selection, successive approximation, refinements", () => {
    for (const name of NAMES) {
      const scans = scansOf(file(`${name}_prog`));
      expect(scans.length, name).toBeGreaterThanOrEqual(6);
      // A band short of the whole, a first scan that drops bits, a refinement.
      expect(
        scans.some((s) => (s[0] ?? 0) > 0 && (s[1] ?? 0) < 63),
        name,
      ).toBe(true);
      expect(
        scans.some((s) => (s[0] ?? 0) > 0 && (s[3] ?? 0) > 0 && (s[2] ?? 0) === 0),
        name,
      ).toBe(true);
      expect(
        scans.some((s) => (s[0] ?? 0) > 0 && (s[2] ?? 0) > 0),
        name,
      ).toBe(true);
    }
    // And the restart-marked ones carry a restart interval.
    for (const name of NAMES) {
      const bytes = file(`${name}_prog_rst`);
      expect(bytes.includes(Buffer.from([0xff, 0xdd, 0x00, 0x04, 0x00, 0x05])), name).toBe(true);
    }
  });

  it("decodes a progressive file to the very pixels of its baseline twin (same coefficients) at every scale", () => {
    // The same picture, quality and sampling: the same quantized terms, in
    // one scan or in libjpeg's ten. Every term in every scan must land.
    for (const name of NAMES) {
      for (const scale of [2, 4, 8]) {
        const base = decodeJpegDc(file(`${name}_base`), scale);
        expect(base.width, name).toBe(Math.ceil(PROGRESSIVE_SIZE.width / scale));
        for (const kind of ["prog", "prog_rst"]) {
          const prog = decodeJpegDc(file(`${name}_${kind}`), scale);
          expect(
            Buffer.from(prog.data).equals(Buffer.from(base.data)),
            `${name} ${kind} 1/${String(scale)}`,
          ).toBe(true);
          expect({ width: prog.width, height: prog.height }).toEqual({
            width: base.width,
            height: base.height,
          });
        }
      }
    }
  });

  it("is close to libjpeg-turbo's own scaled decode of the progressive file", () => {
    // 4:4:4 and grey go through the same reduced inverse DCT; subsampled
    // chroma differs at the picture's colour edges (libjpeg interpolates it).
    const limits: Record<string, [number, number]> = {
      c444: [2.5, 3],
      grey: [1.6, 1.6],
      c422: [6, 8],
      c420: [7, 12],
    };
    for (const name of NAMES) {
      for (const scale of [2, 4]) {
        const reference = inflateSync(
          Buffer.from(PROGRESSIVE_REFERENCES[`${name}@${String(scale)}`] ?? "", "base64"),
        );
        const ours = decodeJpegDc(file(`${name}_prog`), scale);
        expect(reference.length, name).toBe(ours.width * ours.height * 3);
        let total = 0;
        for (let i = 0; i < ours.width * ours.height; i++) {
          for (let c = 0; c < 3; c++)
            total += Math.abs((ours.data[i * 4 + c] ?? 0) - (reference[i * 3 + c] ?? 0));
        }
        const mean = total / (ours.width * ours.height * 3);
        const limit = (limits[name] ?? [0, 0])[scale === 2 ? 0 : 1];
        expect(mean, `${name} at 1/${String(scale)}`).toBeLessThan(limit);
      }
    }
  });

  it("is close to the averages of jpeg-js's full decode of the progressive file", () => {
    for (const name of ["c444", "grey"]) {
      const bytes = file(`${name}_prog`);
      const whole = jpeg.decode(bytes, { useTArray: true, formatAsRGBA: true });
      for (const scale of [2, 4]) {
        const small = decodeJpegDc(bytes, scale);
        let total = 0;
        let count = 0;
        for (let y = 0; y < Math.floor(whole.height / scale); y++) {
          for (let x = 0; x < Math.floor(whole.width / scale); x++) {
            for (let c = 0; c < 3; c++) {
              let sum = 0;
              for (let yy = y * scale; yy < (y + 1) * scale; yy++) {
                for (let xx = x * scale; xx < (x + 1) * scale; xx++) {
                  sum += whole.data[(yy * whole.width + xx) * 4 + c] ?? 0;
                }
              }
              total += Math.abs(
                sum / (scale * scale) - (small.data[(y * small.width + x) * 4 + c] ?? 0),
              );
              count++;
            }
          }
        }
        // Measured: 1.0 to 1.8 levels (the picture has one-pixel edges and noise).
        expect(total / count, `${name} at 1/${String(scale)}`).toBeLessThan(2.5);
      }
    }
  });
});

/** A grey 16 × 16 picture (four blocks) of hand-written scans, every quantizer 64. */
const dcScan = (blocks: number, restart = false): RawScan => ({
  comps: [0],
  ss: 0,
  se: 0,
  ah: 0,
  al: 0,
  bits: Array.from(
    { length: blocks },
    (_, k) => rawDcCode(0) + (restart && k % 2 === 1 && k < blocks - 1 ? "R" : ""),
  ).join(""),
});
const EOB = rawAcCode(0, 0);
const grey = (scans: readonly RawScan[], restart = 0): Buffer =>
  rawProgressiveJpeg({ width: 16, height: 16, restart, scans });
const ac = (
  ss: number,
  se: number,
  ah: number,
  al: number,
  bits: string,
  comps = [0],
): RawScan => ({
  comps,
  ss,
  se,
  ah,
  al,
  bits,
});

describe("progressive AC scans read term by term (T-074b2)", () => {
  // Block 0 holds the term of zig-zag index 1 (horizontal frequency 1) of 3 and the term of
  // index 10 (row 4: above the lowest four) of -1; the other blocks are flat.
  const oneScan = grey([
    dcScan(4),
    ac(
      1,
      63,
      0,
      0,
      rawAcCode(0, 2) + rawBits(3, 2) + rawAcCode(8, 1) + rawBits(-1, 1) + EOB + EOB.repeat(3),
    ),
  ]);
  // The same terms in two scans: 1 and 0 at the first scan's bit 1, then the refinement.
  const twoScans = grey([
    dcScan(4),
    ac(1, 63, 0, 1, rawAcCode(0, 1) + "1" + EOB + EOB.repeat(3)),
    // New term at index 10 after 8 zeros (the term of index 1 is nonzero), a negative one; then
    // the correction bit of index 1 (3's lowest bit); then EOB.
    ac(1, 63, 1, 0, rawAcCode(8, 1) + "0" + "1" + EOB + EOB.repeat(3)),
  ]);

  it("puts a term where its frequency is, dequantized: a 4-point cosine at 1/2, a 2-point one at 1/4", () => {
    const half = decodeJpegDc(oneScan, 2);
    expect({ width: half.width, height: half.height }).toEqual({ width: 8, height: 8 });
    for (let y = 0; y < 8; y++) {
      for (let x = 0; x < 8; x++) {
        const o = (y * 8 + x) * 4;
        // 128 + 3 × 64 × ½ cos((2x + 1)π / 8) × (1/√2 / 2) in block 0 (the vertical DC basis); flat 128 elsewhere.
        const expected =
          x < 4 && y < 4
            ? Math.round(128 + 96 * (Math.SQRT1_2 / 2) * Math.cos(((2 * x + 1) * Math.PI) / 8))
            : 128;
        expect(
          [half.data[o], half.data[o + 1], half.data[o + 2], half.data[o + 3]],
          `${String(x)},${String(y)}`,
        ).toEqual([expected, expected, expected, 255]);
      }
    }
    const quarter = decodeJpegDc(oneScan, 4);
    expect({ width: quarter.width, height: quarter.height }).toEqual({ width: 4, height: 4 });
    for (let y = 0; y < 4; y++) {
      for (let x = 0; x < 4; x++) {
        const expected =
          x < 2 && y < 2
            ? Math.round(
                128 + 192 * 0.5 * (Math.SQRT1_2 / 2) * Math.cos(((2 * x + 1) * Math.PI) / 4),
              )
            : 128;
        expect(quarter.data[(y * 4 + x) * 4], `${String(x)},${String(y)}`).toBe(expected);
      }
    }
    // At 1/8 the AC term is not read: flat.
    expect(Array.from(decodeJpegDc(oneScan, 8).data.slice(0, 4))).toEqual([128, 128, 128, 255]);
  });

  it("keeps a term the scale drops in its history, so a refinement still passes it (successive approximation)", () => {
    // The refinement above runs over the term of index 10 it has just
    // made (row 4, not kept at 1/2 or 1/4) and index 1: the same file as
    // in one scan, whatever the scale.
    for (const scale of [2, 4]) {
      expect(decodeJpegDc(twoScans, scale), `1/${String(scale)}`).toEqual(
        decodeJpegDc(oneScan, scale),
      );
    }
  });

  it("reads EOB runs across blocks, a long run, and none past a restart", () => {
    // Blocks 1 to 3 as one run of three (EOB1 with its extra bit 1: 2 + 1).
    const run = grey([
      dcScan(4),
      ac(1, 63, 0, 1, rawAcCode(0, 1) + "1" + EOB + rawAcCode(1, 0) + "1"),
      ac(1, 63, 1, 0, rawAcCode(8, 1) + "0" + "1" + EOB + rawAcCode(1, 0) + "1"),
    ]);
    for (const scale of [2, 4])
      expect(decodeJpegDc(run, scale)).toEqual(decodeJpegDc(oneScan, scale));
    // A run of 16,383 + 16,384 blocks (the longest), over four blocks: the rest are flat.
    const long = grey([dcScan(4), ac(1, 63, 0, 0, rawAcCode(14, 0) + "1".repeat(14))]);
    expect(Array.from(decodeJpegDc(long, 2).data.slice(0, 4))).toEqual([128, 128, 128, 255]);
    // Restart intervals of two blocks: each interval's blocks end their own runs.
    const restarted = grey(
      [
        dcScan(4, true),
        ac(1, 63, 0, 1, rawAcCode(0, 1) + "1" + EOB + EOB + "R" + EOB + EOB),
        ac(1, 63, 1, 0, rawAcCode(8, 1) + "0" + "1" + EOB + EOB + "R" + EOB + EOB),
      ],
      2,
    );
    // The first scan above covers blocks 0 and 1 in one interval, 2 and 3 in the next.
    for (const scale of [2, 4]) {
      expect(decodeJpegDc(restarted, scale), `1/${String(scale)}`).toEqual(
        decodeJpegDc(oneScan, scale),
      );
    }
  });

  it("ends an EOB run at a restart marker, even one that says it covers more blocks", () => {
    // Block 0's run says three blocks (0 to 2); the restart after block 1 ends it, so block 2
    // reads its own term. Written out block by block, the same picture.
    const term = rawAcCode(0, 2) + rawBits(3, 2) + EOB;
    const runs = grey(
      [dcScan(4, true), ac(1, 63, 0, 0, rawAcCode(1, 0) + "1" + "R" + term + EOB)],
      2,
    );
    const written = grey([dcScan(4, true), ac(1, 63, 0, 0, EOB + EOB + "R" + term + EOB)], 2);
    for (const scale of [2, 4]) {
      expect(decodeJpegDc(runs, scale), `1/${String(scale)}`).toEqual(decodeJpegDc(written, scale));
    }
    // And block 2's term is there: the picture isn't flat at 1/2.
    expect(decodeJpegDc(runs, 2)).not.toEqual(decodeJpegDc(grey([dcScan(4, true)], 2), 2));
  });

  it("corrects terms already nonzero in the blocks after an EOB run's first (refinement scans' correction bits)", () => {
    // Blocks 0 and 1 both hold index 1 (value 3 at bit 1 as 1): the refinement ends both
    // blocks' bands with one EOB run of two, whose correction bits are 1 (block 0) then 0 (block 1).
    const first = ac(
      1,
      63,
      0,
      1,
      rawAcCode(0, 1) + "1" + EOB + rawAcCode(0, 1) + "1" + EOB + EOB.repeat(2),
    );
    const refine = ac(1, 63, 1, 0, rawAcCode(1, 0) + "0" + "1" + "0" + EOB.repeat(2));
    const direct = ac(
      1,
      63,
      0,
      0,
      rawAcCode(0, 2) + rawBits(3, 2) + EOB + rawAcCode(0, 2) + rawBits(2, 2) + EOB + EOB.repeat(2),
    );
    for (const scale of [2, 4]) {
      expect(decodeJpegDc(grey([dcScan(4), first, refine]), scale), `1/${String(scale)}`).toEqual(
        decodeJpegDc(grey([dcScan(4), direct]), scale),
      );
    }
  });

  it("refines a negative term toward larger magnitude, and a term by successive bits down to bit 0", () => {
    // -7 is -1 at bit 2 (7 >> 2 is 1), refined at bit 1 (a 1) and at bit 0 (a 1).
    const direct = ac(1, 63, 0, 0, rawAcCode(0, 3) + rawBits(-7, 3) + EOB.repeat(4));
    const steps = [
      ac(1, 63, 0, 2, rawAcCode(0, 1) + rawBits(-1, 1) + EOB.repeat(4)),
      // Refinements: bit 1 of 7 is 1, bit 0 is 1. Each: EOB, then the term's correction bit.
      ac(1, 63, 2, 1, EOB + "1" + EOB.repeat(3)),
      ac(1, 63, 1, 0, EOB + "1" + EOB.repeat(3)),
    ];
    for (const scale of [2, 4]) {
      expect(decodeJpegDc(grey([dcScan(4), ...steps]), scale), `1/${String(scale)}`).toEqual(
        decodeJpegDc(grey([dcScan(4), direct]), scale),
      );
    }
  });

  it("reads a ZRL in a first scan and in a refinement scan (sixteen zeros)", () => {
    // A term at index 17 (row 2, column 3: kept at 1/2, not at 1/4) behind a ZRL covering 1 to 16.
    const withZrl = grey([
      dcScan(4),
      ac(1, 63, 0, 0, rawAcCode(15, 0) + rawAcCode(0, 1) + "1" + EOB + EOB.repeat(3)),
    ]);
    // The same in two bands, no ZRL.
    const bands = grey([
      dcScan(4),
      ac(1, 16, 0, 0, EOB.repeat(4)),
      ac(17, 63, 0, 0, rawAcCode(0, 1) + "1" + EOB + EOB.repeat(3)),
    ]);
    // The same as a refinement: nothing at the first scan (bit 1), the term and its ZRL at the refinement.
    const refined = grey([
      dcScan(4),
      ac(1, 63, 0, 1, EOB.repeat(4)),
      ac(1, 63, 1, 0, rawAcCode(15, 0) + rawAcCode(0, 1) + "1" + EOB + EOB.repeat(3)),
    ]);
    for (const scale of [2, 4]) {
      const expected = decodeJpegDc(withZrl, scale);
      expect(decodeJpegDc(bands, scale), `bands 1/${String(scale)}`).toEqual(expected);
      expect(decodeJpegDc(refined, scale), `refined 1/${String(scale)}`).toEqual(expected);
    }
    // The term shows at 1/2 (row 2, column 3 of block 0) and not at 1/4.
    const flat = grey([dcScan(4)]);
    expect(decodeJpegDc(withZrl, 2)).not.toEqual(decodeJpegDc(flat, 2));
    expect(decodeJpegDc(withZrl, 4)).toEqual(decodeJpegDc(flat, 4));
  });
});

describe("what a progressive decode refuses (T-074b2)", () => {
  const eobs = (blocks = 4): string => EOB.repeat(blocks);
  const refused = (bytes: Buffer, code: string, scale = 2): void => {
    expect(() => decodeJpegDc(bytes, scale)).toThrow(new ImageRefused(code));
  };

  it("refuses an AC scan before its component's DC scan", () => {
    refused(grey([ac(1, 63, 0, 0, eobs()), dcScan(4)]), "jpeg_scan");
    refused(grey([ac(1, 63, 0, 0, eobs())]), "jpeg_scan");
  });

  it("refuses an AC scan of several components", () => {
    const bytes = rawProgressiveJpeg({
      width: 8,
      height: 8,
      sampling: [
        [1, 1],
        [1, 1],
        [1, 1],
      ],
      scans: [
        { comps: [0, 1, 2], ss: 0, se: 0, ah: 0, al: 0, bits: rawDcCode(0).repeat(3) },
        ac(1, 63, 0, 0, EOB.repeat(3), [0, 1, 2]),
      ],
    });
    refused(bytes, "jpeg_scan");
  });

  it("refuses a band coded twice, overlapping one, a refinement with no first scan or the wrong bit", () => {
    refused(grey([dcScan(4), ac(1, 63, 0, 0, eobs()), ac(1, 63, 0, 0, eobs())]), "jpeg_scan");
    refused(grey([dcScan(4), ac(1, 5, 0, 0, eobs()), ac(3, 63, 0, 0, eobs())]), "jpeg_scan");
    refused(grey([dcScan(4), ac(1, 63, 1, 0, eobs())]), "jpeg_scan");
    // A first scan at bit 2, a refinement that says it follows bit 3.
    refused(grey([dcScan(4), ac(1, 63, 0, 2, eobs()), ac(1, 63, 4, 3, eobs())]), "jpeg_scan");
    refused(grey([dcScan(4), ac(1, 63, 0, 2, eobs()), ac(1, 63, 1, 0, eobs())]), "jpeg_scan");
    // Refining a band again at the same bit.
    refused(
      grey([dcScan(4), ac(1, 63, 0, 1, eobs()), ac(1, 63, 2, 1, eobs()), ac(1, 63, 2, 1, eobs())]),
      "jpeg_scan",
    );
  });

  it("refuses a band or bit positions a scan can't have", () => {
    refused(grey([dcScan(4), ac(5, 3, 0, 0, eobs())]), "jpeg_scan");
    refused(grey([dcScan(4), ac(1, 64, 0, 0, eobs())]), "jpeg_scan");
    refused(grey([dcScan(4), ac(1, 63, 0, 14, eobs())]), "jpeg_scan");
    refused(grey([dcScan(4), ac(1, 63, 3, 0, eobs())]), "jpeg_scan");
  });

  it("refuses a run that goes past the band's end, in a first scan and a refinement, and a new term there", () => {
    // Run 7 from index 1 is index 8, past the band 1 to 5.
    refused(grey([dcScan(4), ac(1, 5, 0, 0, rawAcCode(7, 1) + "1" + eobs())]), "jpeg_data");
    // Refinement: a new term after 5 zeros in a band of 2 terms.
    refused(
      grey([dcScan(4), ac(1, 2, 0, 1, eobs()), ac(1, 2, 1, 0, rawAcCode(5, 1) + "1" + eobs())]),
      "jpeg_data",
    );
  });

  it("refuses a refinement's term that is not one bit", () => {
    refused(
      grey([dcScan(4), ac(1, 63, 0, 1, eobs()), ac(1, 63, 1, 0, rawAcCode(0, 2) + "11" + eobs())]),
      "jpeg_data",
    );
  });

  it("refuses data that runs out, a marker inside the data and a missing restart marker", () => {
    // Three bytes' worth of EOBs for four blocks.
    refused(grey([dcScan(4), ac(1, 63, 0, 0, eobs(2))]), "jpeg_data");
    // The same with restarts: the marker the interval needs isn't there.
    refused(grey([dcScan(4, true), ac(1, 63, 0, 0, eobs())], 2), "jpeg_data");
    // A marker in the data: a byte of the AC scan's data made FF followed by a marker code.
    const valid = grey([dcScan(4), ac(1, 63, 0, 0, eobs())]);
    const bytes = Buffer.from(valid);
    const second = bytes.indexOf(
      Buffer.from([0xff, 0xda]),
      bytes.indexOf(Buffer.from([0xff, 0xda])) + 2,
    );
    const at = second + 2 + bytes.readUInt16BE(second + 2);
    bytes[at + 1] = 0xff;
    bytes[at + 2] = 0xc4;
    expect(() => decodeJpegDc(bytes, 2)).toThrow(ImageRefused);
  });

  it("refuses an AC scan with no AC table, and reads the same file at 1/8, where AC scans are skipped unread", () => {
    const bytes = rawProgressiveJpeg({
      width: 16,
      height: 16,
      noAcTable: true,
      scans: [dcScan(4), ac(1, 63, 0, 0, eobs())],
    });
    refused(bytes, "jpeg_table");
    refused(bytes, "jpeg_table", 4);
    expect(decodeJpegDc(bytes, 8).width).toBe(2);
  });

  it("holds the steps the AC scans may take: many scans over many blocks are refused by work", () => {
    // 63 scans, one term each, over 4,096 blocks: 63 × 4,096 steps, each a block's EOB.
    const width = 512;
    const blocks = 64 * 64;
    const scans: RawScan[] = [dcScan(blocks)];
    for (let k = 1; k <= 63; k++) scans.push(ac(k, k, 0, 0, EOB.repeat(blocks)));
    const bytes = rawProgressiveJpeg({ width, height: width, scans });
    expect(decodeJpegDc(bytes, 4).width).toBe(128);
    // A small limit refuses it, however far it got.
    refused2(bytes, 4, 100_000);
    expect(JPEG_AC_WORK_LIMIT).toBeGreaterThan(100_000_000);
  });

  it("takes any real progressive file's scans within the work limit", () => {
    for (const name of NAMES) {
      // A few hundred steps a block at most (264 blocks of 4:4:4 at 83 x 61: a limit of 400 a block).
      expect(() => decodeJpegDc(file(`${name}_prog`), 2, 400 * 264)).not.toThrow();
    }
  });
});

function refused2(bytes: Buffer, scale: number, limit: number): void {
  expect(() => decodeJpegDc(bytes, scale, limit)).toThrow(new ImageRefused("jpeg_work"));
}

describe("a progressive file with a flipped, cut or stray byte fails cleanly (T-074b2)", () => {
  /** A seeded stream of numbers (a linear congruential generator). */
  const random = (seed: number): (() => number) => {
    let state = seed;
    return () => {
      state = (Math.imul(state, 1_103_515_245) + 12_345) & 0x7fffffff;
      return state;
    };
  };

  it("returns an image of the right size or throws ImageRefused: never another error, at both scales", () => {
    const next = random(20_261_201);
    let refusals = 0;
    let decoded = 0;
    for (const name of ["c444_prog", "c420_prog_rst", "grey_prog", "c422_prog"]) {
      const original = file(name);
      // Past the frame header: scans, tables and their data (the size is planned before a decode).
      const from =
        original.indexOf(Buffer.from([0xff, 0xc2])) +
        2 +
        original.readUInt16BE(original.indexOf(Buffer.from([0xff, 0xc2])) + 2);
      for (let round = 0; round < 120; round++) {
        const bytes = Buffer.from(original);
        const flips = 1 + (next() % 3);
        for (let k = 0; k < flips; k++)
          bytes[from + (next() % (bytes.length - from))] = next() & 0xff;
        const input =
          round % 7 === 0 ? bytes.subarray(0, from + (next() % (bytes.length - from))) : bytes;
        for (const scale of [2, 4]) {
          try {
            const image = decodeJpegDc(input, scale);
            expect(image.data.length).toBe(image.width * image.height * 4);
            expect(image.width).toBe(Math.ceil(PROGRESSIVE_SIZE.width / scale));
            decoded++;
          } catch (error) {
            expect(error, `${name} round ${String(round)}`).toBeInstanceOf(ImageRefused);
            refusals++;
          }
        }
      }
    }
    // Both outcomes occur (most flips land in data and still decode, as a mis-set term).
    expect(refusals).toBeGreaterThan(20);
    expect(decoded).toBeGreaterThan(20);
  });
});

describe("planning and running large progressive JPEGs (T-074b2)", () => {
  it("plans a large progressive photograph at the scale that fills the medium box, within the budget", async () => {
    const big = blockJpeg(3600, 3600, levels, { progressive: true, successive: 1 });
    const plan = planDecode("image/jpeg", big, THUMBNAIL_LIMITS);
    expect(plan).toMatchObject({ width: 3600, height: 3600, scale: 4 });
    expect(plan.bytes).toBeLessThanOrEqual(DECODE_BUDGET_BYTES);
    // It costs more than the baseline file's plan at that scale: its kept terms and history.
    const baseline = planDecode("image/jpeg", blockJpeg(3600, 3600, levels), THUMBNAIL_LIMITS);
    expect(plan.bytes).toBeGreaterThan(baseline.bytes);
    const image = decodeImage("image/jpeg", big, THUMBNAIL_LIMITS);
    expect({ width: image.width, height: image.height }).toEqual({ width: 900, height: 900 });
    const thumb = decodeJpeg(await renderThumbnail("image/jpeg", big, 480));
    expect({ width: thumb.width, height: thumb.height }).toEqual({ width: 480, height: 480 });
  });

  it("keeps a large progressive photograph at 1/8 when that fills the box", () => {
    const wide = blockJpeg(8000, 6000, levels, { progressive: true });
    expect(planDecode("image/jpeg", wide, THUMBNAIL_LIMITS).scale).toBe(8);
  });
});
