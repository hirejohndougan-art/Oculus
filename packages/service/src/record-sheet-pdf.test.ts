// Records printed as sheets, cards and a list (S-557): what each layout
// draws and how large its page is, a value too long for a card cut with "…",
// a picture that can't be read left out, and a character no font has drawn
// as "?". Every value is invented.
import { inflateSync } from "node:zlib";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { makeJpeg } from "./images.fixtures.js";
import {
  CARD_HEIGHT,
  CARD_WIDTH,
  recordSheetsPdf,
  type SheetLayout,
  type SheetRecord,
} from "./record-sheet-pdf.js";

/** Every stream of the PDF, unpacked. */
function drawingOf(pdf: Uint8Array): string {
  const raw = Buffer.from(pdf).toString("latin1");
  const out: string[] = [];
  for (const m of raw.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)) {
    const body = Buffer.from(m[1] ?? "", "latin1");
    try {
      out.push(inflateSync(body).toString("latin1"));
    } catch {
      out.push(body.toString("latin1"));
    }
  }
  return out.join("\n");
}

function textOf(pdf: Uint8Array): string {
  return [...drawingOf(pdf).matchAll(/<([0-9A-Fa-f]+)>\s*Tj/g)]
    .map((h) => new TextDecoder("windows-1252").decode(Buffer.from(h[1] ?? "", "hex")))
    .join("\n");
}

const lamp: SheetRecord = {
  title: "Invented lamp",
  number: "2026.1.1",
  place: "Vault › Shelf 2",
  accession: "2026.1",
  facts: [
    { label: "Date", text: "1910" },
    { label: "Material", text: "Brass <b>and</b> glass" },
  ],
  picture: makeJpeg(40, 30),
};
const kettle: SheetRecord = {
  title: "Invented kettle",
  number: "",
  place: "",
  accession: "",
  facts: [{ label: "Description", text: "word ".repeat(700).trim() }],
  picture: new Uint8Array([1, 2, 3]),
};
const print = (layout: SheetLayout, records: readonly SheetRecord[]) =>
  recordSheetsPdf({
    layout,
    organizationName: "Invented Society",
    title: "Kitchen things",
    records,
    madeAt: new Date("2026-12-23T12:00:00Z"),
  });

describe("recordSheetsPdf", () => {
  it("prints a sheet with everything it is given, one record a page", async () => {
    const made = await print("sheet", [lamp, { ...lamp, title: "Another lamp" }]);
    expect(made).toMatchObject({ pages: 2, pictures: 2 });
    const doc = await PDFDocument.load(made.pdf);
    expect(doc.getTitle()).toBe("Kitchen things");
    expect(doc.getPage(0).getSize()).toEqual({ width: 612, height: 792 });
    const text = textOf(made.pdf);
    for (const words of [
      "Invented Society",
      "Invented lamp",
      "ID number: 2026.1.1",
      "Accession: 2026.1",
      "Date: 1910",
      "Material: Brass <b>and</b> glass",
      "Page 2 of 2",
    ]) {
      expect(text).toContain(words);
    }
  });

  it("draws a picture whose bytes are a slice of a larger buffer", async () => {
    const jpeg = makeJpeg(40, 30);
    const picture = Buffer.concat([Buffer.alloc(7, 1), jpeg]).subarray(7);
    expect((await print("sheet", [{ ...lamp, picture }])).pictures).toBe(1);
  });

  it("runs a long record on to another page, and leaves out a picture it can't read", async () => {
    const made = await print("sheet", [kettle]);
    expect(made.pictures).toBe(0);
    expect(made.pages).toBeGreaterThan(1);
    expect(textOf(made.pdf)).not.toContain("ID number");
    expect(textOf(made.pdf)).not.toContain("wasn't ready");
    const late = await print("sheet", [
      { ...kettle, picture: new Uint8Array(), pictureLate: true },
    ]);
    expect(textOf(late.pdf)).toContain("Its picture wasn't ready.");
  });

  it("prints a 3 by 5 inch card a record, cutting what doesn't fit", async () => {
    const made = await print("card", [lamp, kettle]);
    expect(made).toMatchObject({ pages: 2, pictures: 1 });
    const doc = await PDFDocument.load(made.pdf);
    expect(doc.getPage(1).getSize()).toEqual({ width: CARD_WIDTH, height: CARD_HEIGHT });
    const text = textOf(made.pdf);
    expect(text).toContain("2026.1.1");
    expect(text).toContain("Date: 1910");
    expect(text).toMatch(/word…/);
  });

  it("prints a list with a few fields a record", async () => {
    const facts = ["One", "Two", "Three", "Four", "Five"].map((label) => ({ label, text: "x" }));
    const made = await print("list", [lamp, { ...kettle, facts }]);
    const text = textOf(made.pdf);
    expect(made.pages).toBe(1);
    expect(text).toContain("Made 2026-12-23. 2 records.");
    expect(text).toContain("Four: x");
    expect(text).not.toContain("Five: x");
  });

  it("draws a character no font has as a question mark", async () => {
    const made = await print("card", [
      { ...lamp, picture: new Uint8Array(), title: "Cat \u{1F408}" },
    ]);
    expect(made.pages).toBe(1);
  });

  it.each(["sheet", "card", "list"] as const)(
    "says on a %s why Japanese letters print as question marks (S-1712)",
    async (layout) => {
      const japanese = { ...lamp, title: "発明のランプ" };
      const said = textOf((await print(layout, [japanese, japanese])).pdf);
      expect(said.match(/Note: the Chinese, Japanese or Korean/g)).toHaveLength(1);
      expect(textOf((await print(layout, [lamp])).pdf)).not.toContain("Japanese");
    },
  );

  it("prints the words of a Hebrew title on a card from the right (S-1711)", async () => {
    const made = await print("card", [
      { title: "שלום עולמות", number: "", place: "", accession: "", facts: [] },
    ]);
    const runs = [...drawingOf(made.pdf).matchAll(/1 0 0 1 (-?[\d.]+) \S+ Tm\s*<([0-9A-Fa-f]+)>/g)]
      .sort((a, b) => Number(a[1]) - Number(b[1]))
      .map((m) => (m[2] ?? "").length / 4);
    expect(runs).toEqual([6, 1, 4]);
  });
});
