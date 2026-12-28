// The paper deed form in Arabic, and right-to-left forms aligned right
// (S-127b, D-537): Noto Sans Arabic bundled and checked against FONTS.json,
// embedded whole as TrueType (fontkit's subsetting damages its joined
// forms), every glyph's width written, each glyph placed where fontkit's
// layout puts it, and the line's own text kept for reading aloud and
// copying. Every name is invented.
import { describe, expect, it } from "vitest";
import fontkit from "@pdf-lib/fontkit";
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRawStream, decodePDFRawStream } from "pdf-lib";
import {
  MARGIN,
  PAGE_WIDTH,
  Writer,
  blankDeedPdf,
  drawLine,
  facesFor,
  fontMatches,
  isShaped,
  notoFile,
  shaperFor,
  widthOf,
} from "./deed-pdf.js";
import { woffToSfnt } from "./woff.js";

const ARABIC_TEXT = "أنا أهدي هذه المواد (رسائل، 1901) إلى المتحف. مرحبا بالعالم";

function template(language: string, title: string, text: string) {
  return {
    format: "oculus-deed-template",
    formatVersion: 1,
    title,
    language,
    sections: [
      {
        id: "you",
        title: "عنك",
        blocks: [
          { id: "gift", type: "text", text },
          { id: "name", type: "name", label: "اسمك", required: true },
        ],
      },
    ],
  };
}

async function arabicPdf(): Promise<PDFDocument> {
  const r = await blankDeedPdf(template("ar", "سند هبة", ARABIC_TEXT));
  if (!r.ok) throw new Error(JSON.stringify(r.issues));
  expect([r.value.font, r.value.replaced, r.value.unprintable]).toEqual(["noto-sans", 0, []]);
  return PDFDocument.load(r.value.pdf);
}

function contentText(doc: PDFDocument): string {
  let out = "";
  for (const page of doc.getPages()) {
    const contents = page.node.Contents();
    const streams =
      contents instanceof PDFArray
        ? contents.asArray().map((ref) => doc.context.lookup(ref))
        : [contents];
    for (const stream of streams) {
      if (stream instanceof PDFRawStream) {
        out += Buffer.from(decodePDFRawStream(stream).decode()).toString("latin1");
      }
    }
  }
  return out;
}

describe("Arabic on the paper form (S-127b)", () => {
  it("bundles the font as FONTS.json lists it", () => {
    for (const weight of [400, 700] as const) {
      expect(
        fontMatches(`noto-sans-arabic-${String(weight)}-normal.woff`, notoFile("arabic", weight)),
      ).toBe(true);
    }
  });

  it("turns a WOFF file back into the TrueType font it holds, and refuses anything else", () => {
    const woff = notoFile("arabic", 400);
    const sfnt = woffToSfnt(woff);
    expect(new DataView(sfnt.buffer).getUint32(0)).toBe(0x00010000);
    const fromWoff = fontkit.create(woff);
    const fromSfnt = fontkit.create(sfnt);
    expect(fromSfnt.numGlyphs).toBe(fromWoff.numGlyphs);
    expect(fromSfnt.layout("السلام").glyphs.map((g) => g.id)).toEqual(
      fromWoff.layout("السلام").glyphs.map((g) => g.id),
    );
    expect(() => woffToSfnt(sfnt)).toThrow(/Not a WOFF/);
    expect(() => woffToSfnt(woff.subarray(0, 60))).toThrow(/damaged/);
  });

  it("prints an Arabic form with nothing replaced, the font whole with every glyph's width", async () => {
    const doc = await arabicPdf();
    const arabic = [...doc.context.enumerateIndirectObjects()]
      .map(([, object]) => object)
      .filter(
        (object): object is PDFDict =>
          object instanceof PDFDict &&
          object.get(PDFName.of("Subtype"))?.toString() === "/CIDFontType2" &&
          (object.get(PDFName.of("BaseFont"))?.toString() ?? "").includes("arabic"),
      );
    expect(arabic.length).toBeGreaterThan(0);
    const numGlyphs = fontkit.create(woffToSfnt(notoFile("arabic", 400))).numGlyphs;
    for (const font of arabic) {
      const widths = font.lookup(PDFName.of("W"), PDFArray);
      expect(widths.size()).toBe(2);
      expect(widths.lookup(1, PDFArray).size()).toBe(numGlyphs);
    }
  });

  it("keeps each Arabic line's own text with it, for reading aloud and copying", async () => {
    const content = contentText(await arabicPdf());
    // The title's line: its text as UTF-16 hex, in reading order.
    const hex = Buffer.from("﻿سند هبة", "utf16le").swap16().toString("hex").toUpperCase();
    expect(content).toContain(`/ActualText <${hex}>`);
  });

  it("measures Arabic joined, as it is drawn", async () => {
    const doc = await PDFDocument.create();
    const needed = new Set(Array.from("السلام", (c) => c.codePointAt(0) ?? 0x3f));
    const face = (await facesFor(doc, needed)).regular;
    const font = face.pick("س".codePointAt(0) ?? 0);
    expect(font !== undefined && isShaped(font)).toBe(true);
    const shaper = fontkit.create(woffToSfnt(notoFile("arabic", 400)));
    const run = shaper.layout("السلام");
    const units = run.positions.reduce((sum, p) => sum + p.xAdvance, 0);
    expect(widthOf(face, "السلام", 10)).toBeCloseTo((units * 10) / shaper.unitsPerEm, 6);
  });

  it("puts a right-to-left form's lines, boxes and tables from the right margin", async () => {
    const doc = await PDFDocument.create();
    const faces = await facesFor(doc, new Set([0x5d0]));
    const w = new Writer(doc, faces.regular, faces.bold);
    expect(w.place(MARGIN, 100)).toBe(MARGIN);
    w.direction = "rtl";
    expect(w.place(MARGIN, 100)).toBe(PAGE_WIDTH - MARGIN - 100);
    expect(w.place(MARGIN + 18, 0)).toBe(PAGE_WIDTH - MARGIN - 18);
  });

  it("gives the same bytes for the same Arabic template", async () => {
    const one = await blankDeedPdf(template("ar", "سند هبة", ARABIC_TEXT));
    const two = await blankDeedPdf(template("ar", "سند هبة", ARABIC_TEXT));
    if (!one.ok || !two.ok) throw new Error("refused");
    expect(Buffer.from(one.value.pdf).equals(Buffer.from(two.value.pdf))).toBe(true);
  });
});

describe("Arabic and Persian digits (S-1710)", () => {
  it.each(["۱۴۰۲", "١٤٠٢"])("prints %s in its own order, from left to right", async (year) => {
    const doc = await PDFDocument.create();
    const line = `سنة ${year}`;
    const faces = await facesFor(doc, new Set(Array.from(line, (c) => c.codePointAt(0) ?? 0)));
    drawLine(doc.addPage(), faces.regular, line, 72, 700, 12);
    const shaper = shaperFor(woffToSfnt(notoFile("arabic", 400)));
    const digits = Array.from(year, (c) => shaper.layout(c).glyphs[0]?.id ?? -1);
    // Each glyph is drawn at a place of its own: read them from left to right.
    const drawn = [
      ...contentText(await PDFDocument.load(await doc.save())).matchAll(
        /1 0 0 1 (-?[\d.]+) \S+ Tm\s*<([0-9A-Fa-f]{4})>/g,
      ),
    ]
      .sort((a, b) => Number(a[1]) - Number(b[1]))
      .map((m) => Number.parseInt(m[2] ?? "", 16))
      .filter((id) => digits.includes(id));
    expect(drawn).toEqual(digits);
  });
});
