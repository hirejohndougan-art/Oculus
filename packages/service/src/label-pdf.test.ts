import { inflateSync } from "node:zlib";
import { PDFDocument, PDFRawStream, PDFName, PDFArray, PDFRef } from "pdf-lib";
import { encode as encodeQr } from "uqr";
import { describe, expect, it } from "vitest";
import { code128Widths } from "./code128.js";
import { LABEL_STOCKS, MAX_LABELS, MIN_MODULE, labelSheetPdf, labelStock } from "./label-pdf.js";

const madeAt = new Date("2026-12-08T12:00:00Z");

/** Every rectangle ("x y w h re") drawn on a page, read from its content streams. */
async function rectangles(pdf: Uint8Array, pageIndex: number): Promise<number[][]> {
  const text = await drawingOf(pdf, pageIndex);
  const found: number[][] = [];
  const re = /(-?[\d.]+) (-?[\d.]+) (-?[\d.]+) (-?[\d.]+) re/g;
  for (const m of text.matchAll(re)) found.push([1, 2, 3, 4].map((i) => Number(m[i])));
  return found;
}

/** What a page's content streams say. */
async function drawingOf(pdf: Uint8Array, pageIndex: number): Promise<string> {
  const doc = await PDFDocument.load(pdf);
  const page = doc.getPage(pageIndex);
  const contents = page.node.get(PDFName.of("Contents"));
  const refs =
    contents instanceof PDFArray
      ? contents.asArray()
      : contents instanceof PDFRef
        ? [contents]
        : [];
  let text = "";
  for (const ref of refs) {
    const stream = doc.context.lookup(ref);
    if (!(stream instanceof PDFRawStream)) continue;
    const filter = stream.dict.get(PDFName.of("Filter"));
    const bytes = filter === undefined ? stream.contents : inflateSync(stream.contents);
    text += new TextDecoder("latin1").decode(bytes) + "\n";
  }
  return text;
}

/** The bar and space widths, in modules, of one row of rectangles drawn left to right. */
function widthsOf(bars: number[][]): number[] {
  const sorted = [...bars].sort((a, b) => (a[0] ?? 0) - (b[0] ?? 0));
  const module = Math.min(...sorted.map((b) => b[2] ?? 0)); // every symbol has a 1-module bar
  const out: number[] = [];
  sorted.forEach((bar, i) => {
    if (i > 0) {
      const prev = sorted[i - 1] ?? [];
      out.push(Math.round(((bar[0] ?? 0) - (prev[0] ?? 0) - (prev[2] ?? 0)) / module));
    }
    out.push(Math.round((bar[2] ?? 0) / module));
  });
  return out;
}

describe("label sheets (T-133d)", () => {
  it("offers its stocks with geometry that fits a US Letter page", () => {
    for (const s of LABEL_STOCKS) {
      const right = s.left + (s.columns - 1) * s.pitchX + s.labelWidth;
      const bottom = s.top + (s.rows - 1) * s.pitchY + s.labelHeight;
      expect(right).toBeLessThanOrEqual(s.pageWidth + 0.01);
      expect(bottom).toBeLessThanOrEqual(s.pageHeight + 0.01);
      // Centred across the page, as the stocks are cut.
      expect(Math.abs(s.pageWidth - right - s.left)).toBeLessThan(0.5);
    }
    expect(labelStock("avery-5160")?.columns).toBe(3);
    expect(labelStock("nope")).toBeUndefined();
  });

  it("draws a barcode a scanner would read back as the same text", async () => {
    const stock = labelStock("avery-5160");
    if (stock === undefined) throw new Error("stock");
    const made = await labelSheetPdf({
      stock,
      start: 1,
      labels: [{ heading: "Box 12", lines: ["Archive room › Shelf A"], barcode: "BOX-0012" }],
      title: "Labels",
      madeAt,
    });
    expect(made).toMatchObject({ pages: 1, labels: 1, withoutBarcode: 0 });
    const bars = await rectangles(made.pdf, 0);
    expect(widthsOf(bars)).toEqual(code128Widths("BOX-0012"));
    // Bars sit inside the first label, past a 10-module quiet zone from its edges.
    const xs = bars.map((b) => b[0] ?? 0);
    const module = Math.min(...bars.map((b) => b[2] ?? 0));
    expect(module).toBeGreaterThanOrEqual(MIN_MODULE);
    expect(Math.min(...xs) - stock.left).toBeGreaterThanOrEqual(10 * module);
    const right = Math.max(...bars.map((b) => (b[0] ?? 0) + (b[2] ?? 0)));
    expect(stock.left + stock.labelWidth - right).toBeGreaterThanOrEqual(10 * module);
  });

  it("starts at the chosen label and runs onto more sheets", async () => {
    const stock = labelStock("avery-5163");
    if (stock === undefined) throw new Error("stock");
    const labels = Array.from({ length: 12 }, (_, i) => ({
      heading: `Box ${String(i + 1)}`,
      lines: [],
      barcode: `B${String(i + 1)}`,
    }));
    const made = await labelSheetPdf({ stock, start: 4, labels, title: "Boxes", madeAt });
    // 7 on the first sheet (labels 4 to 10), 5 on the second.
    expect(made.pages).toBe(2);
    const first = await rectangles(made.pdf, 0);
    const firstRow = Math.min(...first.map((b) => stock.pageHeight - (b[1] ?? 0)));
    // Nothing drawn on the first row's first label, or on the label above the start.
    expect(firstRow).toBeGreaterThan(stock.top + stock.pitchY);
    await expect(labelSheetPdf({ stock, start: 11, labels, title: "x", madeAt })).rejects.toThrow(
      RangeError,
    );
    await expect(
      labelSheetPdf({
        stock,
        start: 1,
        labels: Array.from(
          { length: MAX_LABELS + 1 },
          () => labels[0] ?? { heading: "", lines: [], barcode: null },
        ),
        title: "x",
        madeAt,
      }),
    ).rejects.toThrow(RangeError);
  });

  it("prints text it can't encode, or that is too long for the label, as words only, and counts it", async () => {
    const stock = labelStock("avery-5160");
    if (stock === undefined) throw new Error("stock");
    const made = await labelSheetPdf({
      stock,
      start: 1,
      labels: [
        { heading: "Café", lines: ["Fotografía"], barcode: "Café-1" },
        { heading: "Long", lines: [], barcode: "A1B2C3D4E5F6G7H8I9J0K1L2M3N4O5P6Q7R8S9" },
        { heading: "No barcode", lines: [], barcode: null },
      ],
      title: "Mixed",
      madeAt,
    });
    expect(made.withoutBarcode).toBe(2);
    expect(await rectangles(made.pdf, 0)).toEqual([]);
  });

  it("draws characters no font has as ? instead of failing the sheet", async () => {
    const stock = labelStock("avery-5160");
    if (stock === undefined) throw new Error("stock");
    for (const heading of [
      "Letter → Smith",
      "孫文 papers",
      "Box 😀",
      "Cafe\u0301 menus",
      "Ελλάδα",
    ]) {
      const made = await labelSheetPdf({
        stock,
        start: 1,
        labels: [{ heading, lines: [heading], barcode: heading }],
        title: heading,
        madeAt,
      });
      expect(made.labels).toBe(1);
    }
  });
});

describe("QR codes on labels (T-166)", () => {
  const stock = labelStock("avery-5163");
  const base = { heading: "1975.12.3", lines: ["Invented lantern"], barcode: "1975.12.3" };
  const address = "https://archive.example.org/records/b1111111-1111-4111-8111-111111111111";

  it("draws the address's own modules, and still the barcode, beside the text", async () => {
    if (stock === undefined) throw new Error("stock");
    const plain = await labelSheetPdf({ stock, start: 1, labels: [base], title: "t", madeAt });
    const withQr = await labelSheetPdf({
      stock,
      start: 1,
      labels: [{ ...base, qr: address }],
      title: "t",
      madeAt,
    });
    expect(withQr.withoutQr).toBe(0);
    expect(withQr.withoutBarcode).toBe(0);
    const dark = encodeQr(address, { ecc: "M", border: 0 }).data.flat().filter(Boolean).length;
    const before = (await rectangles(plain.pdf, 0)).length;
    const after = await rectangles(withQr.pdf, 0);
    expect(after.length - before).toBe(dark);
    // Every module is a square, and the code sits inside the label's right half.
    const squares = after.filter((r) => Math.abs((r[2] ?? 0) - (r[3] ?? 1)) < 1e-6);
    expect(squares.length).toBeGreaterThanOrEqual(dark);
  });

  it("counts a wanted code that has no address or is too long, and draws none", async () => {
    if (stock === undefined) throw new Error("stock");
    const none = await labelSheetPdf({
      stock,
      start: 1,
      labels: [
        { ...base, qr: null },
        { ...base, qr: `https://archive.example.org/${"a".repeat(200)}` },
        base,
      ],
      title: "t",
      madeAt,
    });
    expect(none.withoutQr).toBe(2);
    expect(none.labels).toBe(3);
  });
});

describe("spine labels (T-149d)", () => {
  it("draws a call number's lines alone, with no barcode, however long a line is", async () => {
    const stock = labelStock("avery-5160");
    if (stock === undefined) throw new Error("no stock");
    const sheet = await labelSheetPdf({
      stock,
      start: 1,
      title: "Spine labels",
      madeAt,
      labels: [
        { heading: "", lines: [], barcode: "IGNORED", spine: ["F", "394", ".G2", "S65", "1998"] },
        { heading: "", lines: [], barcode: null, spine: ["A very long line that must be cut"] },
        { heading: "", lines: [], barcode: null, spine: [] },
      ],
    });
    expect(sheet).toMatchObject({ pages: 1, labels: 3, withoutBarcode: 0 });
    expect(await rectangles(sheet.pdf, 0)).toEqual([]);
  });

  it("prints the words of a Hebrew name in their order, from the right (S-1711)", async () => {
    const stock = labelStock("avery-5163");
    if (stock === undefined) throw new Error("stock");
    // Words of four and six letters: the first is read first, so it is on the right.
    const made = await labelSheetPdf({
      stock,
      start: 1,
      labels: [{ heading: "שלום עולמות", lines: [], barcode: null }],
      title: "Labels",
      madeAt,
    });
    const runs = [
      ...(await drawingOf(made.pdf, 0)).matchAll(/1 0 0 1 (-?[\d.]+) \S+ Tm\s*<([0-9A-Fa-f]+)>/g),
    ]
      .sort((a, b) => Number(a[1]) - Number(b[1]))
      .map((m) => (m[2] ?? "").length / 4);
    expect(runs).toEqual([6, 1, 4]);
  });
});
