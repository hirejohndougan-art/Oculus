// A report as a printable PDF (T-143e, D-327): titled with the report's
// name, the counts and each row drawn as text, values never run, the rows
// capped with a plain note, and characters outside Windows-1252 drawn with
// the bundled fonts. Every value is invented.
import { inflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import type { ReportResult } from "@oculus/core";
import { MAX_PDF_ROWS, reportPdf } from "./report-pdf.js";

function textOf(pdf: Uint8Array): string {
  const raw = Buffer.from(pdf).toString("latin1");
  const out: string[] = [];
  for (const m of raw.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)) {
    const body = Buffer.from(m[1] ?? "", "latin1");
    let text: string;
    try {
      text = inflateSync(body).toString("latin1");
    } catch {
      text = body.toString("latin1");
    }
    for (const h of text.matchAll(/<([0-9A-Fa-f]+)>\s*Tj/g)) {
      out.push(new TextDecoder("windows-1252").decode(Buffer.from(h[1] ?? "", "hex")));
    }
  }
  return out.join("\n");
}

const RESULT: ReportResult = {
  columns: [
    { key: "title", label: "Title" },
    { key: "note", label: "Note" },
  ],
  rows: [
    ["Invented brass lantern", "=SUM(A1:A9) <script>alert(1)</script>"],
    ["Invented tin lantern", ""],
  ],
  groups: [
    { value: "Dented", count: 1 },
    { value: "", count: 1 },
  ],
  total: 2,
  rowsCut: false,
};

const MADE = new Date("2026-12-07T12:00:00Z");

describe("reportPdf", () => {
  it("draws the title, counts and rows as text in a tagged PDF", async () => {
    const made = await reportPdf({ result: RESULT, title: "Invented lanterns", madeAt: MADE });
    const doc = await PDFDocument.load(made.pdf);
    expect(doc.getTitle()).toBe("Invented lanterns");
    expect(made.rows).toBe(2);
    const text = textOf(made.pdf);
    expect(text).toContain("Invented lanterns");
    expect(text).toContain("Made 2026-12-07. 2 records matched.");
    expect(text).toContain("Dented: 1");
    expect(text).toContain("(empty): 1");
    expect(text).toContain("Invented brass lantern");
    expect(text).toContain("Note: =SUM(A1:A9) <script>alert(1)</script>");
    expect(text).not.toContain("Note: \n");
    const raw = Buffer.from(made.pdf).toString("latin1");
    expect(raw).toContain("/StructTreeRoot");
    expect(raw).not.toMatch(/\/JavaScript|\/URI|\/Launch|\/EmbeddedFile/);
  });

  it("caps the rows and says so", async () => {
    const many: ReportResult = {
      columns: [{ key: "title", label: "Title" }],
      rows: Array.from({ length: MAX_PDF_ROWS + 5 }, (_, i) => [`Invented item ${String(i)}`]),
      total: MAX_PDF_ROWS + 5,
      rowsCut: false,
    };
    const made = await reportPdf({ result: many, madeAt: MADE });
    expect(made.rows).toBe(MAX_PDF_ROWS);
    const text = textOf(made.pdf);
    expect(text).toContain("Report");
    expect(text).toContain("This PDF shows the first 1,000 rows.");
    expect(text).not.toContain(`Invented item ${String(MAX_PDF_ROWS)}`);
  }, 60_000);

  it("draws other scripts with the bundled fonts, and says when nothing matched", async () => {
    const greek: ReportResult = {
      columns: [{ key: "title", label: "Title" }],
      rows: [["Λυχνάρι"]],
      total: 1,
      rowsCut: false,
    };
    const made = await reportPdf({ result: greek, title: "Λύχνοι", madeAt: MADE });
    expect((await PDFDocument.load(made.pdf)).getTitle()).toBe("Λύχνοι");
    expect(Buffer.from(made.pdf).toString("latin1")).toContain("NotoSans-greek");
    const none = await reportPdf({
      result: { columns: [{ key: "title", label: "Title" }], rows: [], total: 0, rowsCut: false },
      madeAt: MADE,
    });
    expect(textOf(none.pdf)).toContain("No records matched.");
  });
});
