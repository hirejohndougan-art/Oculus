// The paper deed form in Hindi and the other languages written in
// Devanagari (S-127c, D-538): Noto Sans Devanagari bundled and checked
// against FONTS.json, embedded whole as TrueType and shaped by fontkit's
// Indic shaper (vowel signs moved before their consonant, conjuncts
// joined), which needs the global `regeneratorRuntime` set first. Every
// name is invented.
import { describe, expect, it } from "vitest";
import fontkit from "@pdf-lib/fontkit";
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRawStream, decodePDFRawStream } from "pdf-lib";
import {
  blankDeedPdf,
  facesFor,
  fontMatches,
  isShaped,
  notoFile,
  readyIndicShaping,
  widthOf,
} from "./deed-pdf.js";
import { woffToSfnt } from "./woff.js";

const HINDI_TEXT = "मैं ये पत्र (1901) संग्रहालय को दान करता हूँ। हिन्दी में धन्यवाद";

function template(title: string, text: string) {
  return {
    format: "oculus-deed-template",
    formatVersion: 1,
    title,
    language: "hi",
    sections: [
      {
        id: "you",
        title: "आपके बारे में",
        blocks: [
          { id: "gift", type: "text", text },
          { id: "name", type: "name", label: "आपका नाम", required: true },
        ],
      },
    ],
  };
}

async function hindiPdf(): Promise<PDFDocument> {
  const r = await blankDeedPdf(template("दान पत्र", HINDI_TEXT));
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

function devanagariShaper() {
  return fontkit.create(woffToSfnt(notoFile("devanagari", 400)));
}

describe("Devanagari on the paper form (S-127c)", () => {
  it("bundles the font as FONTS.json lists it", () => {
    for (const weight of [400, 700] as const) {
      expect(
        fontMatches(
          `noto-sans-devanagari-${String(weight)}-normal.woff`,
          notoFile("devanagari", weight),
        ),
      ).toBe(true);
    }
  });

  it("sets up what fontkit's Indic shaper needs, then shapes: the i sign before its consonant", () => {
    readyIndicShaping();
    readyIndicShaping();
    const shaper = devanagariShaper();
    // "कि" is KA then the vowel sign I, drawn before it.
    const ki = shaper.layout("कि").glyphs.map((g) => g.id);
    const ka = shaper.glyphForCodePoint(0x915).id;
    expect(ki).toHaveLength(2);
    expect(ki[1]).toBe(ka);
    expect(ki[0]).not.toBe(ka);
    // "न्द" (NA, virama, DA) joins into fewer glyphs than its three characters.
    expect(shaper.layout("न्द").glyphs.length).toBeLessThan(3);
  });

  it("prints a Hindi form with nothing replaced, the font whole with every glyph's width", async () => {
    const doc = await hindiPdf();
    const fonts = [...doc.context.enumerateIndirectObjects()]
      .map(([, object]) => object)
      .filter(
        (object): object is PDFDict =>
          object instanceof PDFDict &&
          object.get(PDFName.of("Subtype"))?.toString() === "/CIDFontType2" &&
          (object.get(PDFName.of("BaseFont"))?.toString() ?? "").includes("devanagari"),
      );
    expect(fonts.length).toBeGreaterThan(0);
    const numGlyphs = devanagariShaper().numGlyphs;
    for (const font of fonts) {
      const widths = font.lookup(PDFName.of("W"), PDFArray);
      expect(widths.lookup(1, PDFArray).size()).toBe(numGlyphs);
    }
  });

  it("keeps each Hindi line's own text with it, for reading aloud and copying", async () => {
    const content = contentText(await hindiPdf());
    const hex = Buffer.from("﻿दान पत्र", "utf16le").swap16().toString("hex").toUpperCase();
    expect(content).toContain(`/ActualText <${hex}>`);
  });

  it("measures Devanagari shaped, as it is drawn", async () => {
    const doc = await PDFDocument.create();
    const word = "हिन्दी";
    const needed = new Set(Array.from(word, (c) => c.codePointAt(0) ?? 0x3f));
    const face = (await facesFor(doc, needed)).regular;
    const font = face.pick("ह".codePointAt(0) ?? 0);
    expect(font !== undefined && isShaped(font)).toBe(true);
    const shaper = devanagariShaper();
    const units = shaper.layout(word).positions.reduce((sum, p) => sum + p.xAdvance, 0);
    expect(widthOf(face, word, 10)).toBeCloseTo((units * 10) / shaper.unitsPerEm, 6);
  });

  it("gives the same bytes for the same Hindi template", async () => {
    const one = await blankDeedPdf(template("दान पत्र", HINDI_TEXT));
    const two = await blankDeedPdf(template("दान पत्र", HINDI_TEXT));
    if (!one.ok || !two.ok) throw new Error("refused");
    expect(Buffer.from(one.value.pdf).equals(Buffer.from(two.value.pdf))).toBe(true);
  });
});
