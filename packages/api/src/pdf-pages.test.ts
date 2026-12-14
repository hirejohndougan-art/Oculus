// A PDF's pages for OCR (T-117f, D-442): its own text layer page by page,
// and for a page with none, its picture written out for the OCR engine.
// Every PDF here is made by the test, with invented words.
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { LEDGER } from "./ocr.fixtures.js";
import { readPdfPages } from "./pdf-pages.js";
import {
  decodeShown,
  eachOperator,
  pngOf,
  readPdf,
  readToUnicode,
  tiffOfG4,
  type Token,
} from "./pdf-pages-worker.js";

const limits = { maxPages: 1000, maxSide: 20_000, maxPixels: 80_000_000 };
let dir: string;

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "oculus-pdf-"));
});
afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

/** A PDF: a page of typed words, then a page that is only a picture. */
async function invented(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const first = doc.addPage([400, 300]);
  first.drawText("Invented minutes of the river society", { x: 20, y: 250, size: 14, font });
  first.drawText("Second line, 1907", { x: 20, y: 220, size: 14, font });
  const second = doc.addPage([520, 70]);
  const picture = await doc.embedPng(LEDGER);
  second.drawImage(picture, { x: 0, y: 0, width: 520, height: 70 });
  doc.addPage([100, 100]); // an empty page
  return doc.save();
}

describe("a PDF's own text (T-117f)", () => {
  it("reads each page's text layer line by line, and writes out a picture page", async () => {
    const out = mkdtempSync(join(dir, "a-"));
    const read = await readPdf(await invented(), { outDir: out, limits });
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(read.pages.map((p) => p.page)).toEqual([1, 2, 3]);
    expect(read.pages[0]?.text).toBe("Invented minutes of the river society\nSecond line, 1907");
    expect(read.pages[0]?.image).toBeUndefined();
    expect(read.pages[1]?.text).toBe("");
    expect(read.pages[1]?.image).toMatch(/page-2\.png$/);
    const png = readFileSync(read.pages[1]?.image ?? "");
    expect([...png.subarray(1, 4)]).toEqual([0x50, 0x4e, 0x47]);
    expect(read.pages[2]).toEqual({ page: 3, text: "" });
    expect(readdirSync(out)).toEqual(["page-2.png"]);
  });

  it("calls what isn't a PDF unreadable, and refuses too many pages", async () => {
    expect(await readPdf(new TextEncoder().encode("not a pdf"), { outDir: dir, limits })).toEqual({
      ok: false,
      code: "unreadable",
    });
    expect(
      await readPdf(await invented(), {
        outDir: mkdtempSync(join(dir, "b-")),
        limits: { ...limits, maxPages: 2 },
      }),
    ).toEqual({ ok: false, code: "too_large" });
  });

  it("refuses a picture past the limits", async () => {
    const read = await readPdf(await invented(), {
      outDir: mkdtempSync(join(dir, "c-")),
      limits: { ...limits, maxPixels: 1000 },
    });
    expect(read).toEqual({ ok: false, code: "too_large" });
  });

  it("puts shown strings together: TJ's gaps, new lines, octal and nested brackets", () => {
    const seen: [string, Token[]][] = [];
    const content = new TextEncoder().encode(
      "BT /F1 12 Tf (A \\(nested\\) \\101) Tj [(Wor) -50 (d) -400 (two)] TJ 0 -14 Td <48690a> Tj ET % comment\nBI /W 1 ID \x00EI\x01 EI Q",
    );
    eachOperator(content, (op, args) => seen.push([op, args]), { left: 100 });
    expect(seen.map(([op]) => op)).toEqual(["BT", "Tf", "Tj", "TJ", "Td", "Tj", "ET", "BI", "Q"]);
    const font = { width: 1 as const, unicode: undefined };
    const tj = seen[2]?.[1][0];
    expect(tj?.t === "str" && decodeShown(tj.v, font)).toBe("A (nested) A");
    expect(() => {
      eachOperator(content, () => undefined, { left: 2 });
    }).toThrow(RangeError);
  });

  it("reads a composite font's codes through its ToUnicode map", () => {
    const map = readToUnicode(
      "begincmap 1 begincodespacerange <0000> <FFFF> endcodespacerange\n" +
        "2 beginbfchar <0003> <0020> <0024> <0041> endbfchar\n" +
        "1 beginbfrange <0010> <0012> <0061> endbfrange\n" +
        "1 beginbfrange <0020> <0021> [<00DF> <D83DDE00>] endbfrange endcmap",
    );
    const font = { width: 2 as const, unicode: map };
    expect(decodeShown(Uint8Array.from([0, 0x24, 0, 3, 0, 0x10, 0, 0x12, 0, 0x20]), font)).toBe(
      "A acß",
    );
    expect(map.get(0x21)).toBe("\u{1F600}");
    // Without a map a composite font's codes say nothing.
    expect(decodeShown(Uint8Array.from([0, 0x24]), { width: 2, unicode: undefined })).toBe("");
  });

  it("makes a PNG of grey rows and a TIFF around Group 4 data", () => {
    const png = pngOf(3, 2, 8, 1, Uint8Array.from([0, 128, 255, 255, 128, 0]));
    expect(png?.subarray(0, 8)).toEqual(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]));
    expect(pngOf(3, 2, 8, 1, Uint8Array.from([1, 2]))).toBeUndefined();
    const tiff = tiffOfG4(10, 5, Uint8Array.from([1, 2, 3]), false);
    expect([...tiff.subarray(0, 4)]).toEqual([0x49, 0x49, 42, 0]);
    expect([...tiff.subarray(-3)]).toEqual([1, 2, 3]);
  });
});

describe("reading a PDF in a worker (T-117f)", () => {
  it("reads the pages in a worker thread", async () => {
    const out = mkdtempSync(join(dir, "w-"));
    const path = join(out, "copy");
    writeFileSync(path, await invented());
    const read = await readPdfPages({}, path, out, limits);
    expect(
      read.ok && read.pages.map((p) => [p.page, p.text !== "", p.image !== undefined]),
    ).toEqual([
      [1, true, false],
      [2, false, true],
      [3, false, false],
    ]);
  }, 60_000);

  it("stops one that takes too long or too much memory", async () => {
    const out = mkdtempSync(join(dir, "x-"));
    const path = join(out, "copy");
    writeFileSync(path, await invented());
    expect(await readPdfPages({}, path, out, limits, { timeoutMs: 1 })).toEqual({
      ok: false,
      code: "timeout",
    });
    let rss = 0;
    expect(
      await readPdfPages({ OCULUS_OCR_MEMORY_MB: "128" }, path, out, limits, {
        rss: () => (rss += 512 * 1024 * 1024),
        // Looked at at once: a fast machine reads this small file within
        // the usual 250 ms, before memory was ever looked at (train M3).
        watchMs: 1,
      }),
    ).toEqual({ ok: false, code: "too_large" });
  }, 60_000);
});
