// A shared report as a PDF (T-176a): the organization, the report's kind and
// title, each fact worded, the photographs drawn with their titles, a broken
// picture listed by its title alone, and nothing the report doesn't carry.
// Every value is invented.
import { inflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { newRecordId } from "@oculus/core";
import type { SharedReport } from "@oculus/core/report-shares";
import { MAX_PDF_PHOTOS, sharedFactText, sharedReportPdf } from "./shared-report-pdf.js";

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

/** A 1 × 1 PNG. */
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

/** A 1 × 1 JPEG. */
const JPEG_BASE64 =
  "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDABALDA4MChAODQ4SERATGCgaGBYWGDEjJR0oOjM9PDkzODdASFxOQERXRTc4UG1RV19iZ2hnPk1xeXBkeFxlZ2P/2wBDARESEhgVGC8aGi9jQjhCY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2P/wAARCAABAAEDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDAooorgPrT/9k=";

const MADE = new Date("2026-12-15T12:00:00Z");
const before = newRecordId();
const after = newRecordId();

const TREATMENT: SharedReport = {
  kind: "treatment",
  organizationName: "Invented Lakeside Society",
  title: "Invented quilt",
  facts: [
    { key: "status", value: "completed" },
    { key: "proposal", value: "Splits along the seams. <script>alert(1)</script>" },
    { key: "completedOn", value: "2026-11-20" },
  ],
  photos: [
    { recordId: before, side: "before", title: "Front, before" },
    { recordId: after, side: "after", title: "Front, after" },
  ],
};

describe("sharedReportPdf", () => {
  it("draws the heading, each fact worded and the photographs with their titles", async () => {
    const made = await sharedReportPdf({
      report: TREATMENT,
      pictures: [
        { recordId: before, format: "png", bytes: PNG },
        { recordId: after, format: "jpeg", bytes: new Uint8Array([1, 2, 3]) },
      ],
      madeAt: MADE,
    });
    const doc = await PDFDocument.load(made.pdf);
    expect(doc.getTitle()).toBe("Conservation treatment report: Invented quilt");
    expect(made.photos).toBe(1);
    const text = textOf(made.pdf);
    expect(text).toContain("Invented Lakeside Society");
    expect(text).toContain("Conservation treatment report: Invented quilt");
    expect(text).toContain("Made 2026-12-15.");
    expect(text).toContain("Status");
    expect(text).toContain("Completed");
    expect(text).toContain("Condition and proposed treatment");
    expect(text).toContain("Splits along the seams. <script>alert(1)</script>");
    expect(text).toContain("Before treatment: Front, before");
    // A picture pdf-lib can't read: its title alone.
    expect(text).toContain("After treatment: Front, after (the picture can't be shown here)");
    expect(text).toContain("Page 1 of");
    // No ID is ever drawn.
    expect(text).not.toContain(before);
  });

  it("draws pictures that are slices of a larger shared buffer (S-667)", async () => {
    // Node reads a small file into a slice of a shared pool: the picture's
    // bytes start part-way into a buffer that holds other bytes first.
    const jpeg = Buffer.from(JPEG_BASE64, "base64");
    const pool = new Uint8Array(4096).fill(0x5a);
    pool.set(PNG, 100);
    pool.set(jpeg, 1000);
    const pngSlice = pool.subarray(100, 100 + PNG.length);
    const jpegSlice = pool.subarray(1000, 1000 + jpeg.length);
    const made = await sharedReportPdf({
      report: TREATMENT,
      pictures: [
        { recordId: before, format: "png", bytes: pngSlice },
        { recordId: after, format: "jpeg", bytes: jpegSlice },
      ],
      madeAt: MADE,
    });
    expect(made.photos).toBe(2);
    expect(textOf(made.pdf)).not.toContain("can't be shown here");
    // The caller's bytes are left as they were.
    expect(pool[0]).toBe(0x5a);
    expect(Buffer.from(pngSlice).equals(PNG)).toBe(true);
  });

  it("draws a condition report and an assessment with their own headings", async () => {
    const check = await sharedReportPdf({
      report: {
        kind: "condition_check",
        organizationName: "Invented Society",
        title: "Invented map",
        facts: [
          { key: "reason", value: "loan_out" },
          { key: "fitToMove", value: "no" },
        ],
        photos: [],
      },
      madeAt: MADE,
    });
    const text = textOf(check.pdf);
    expect(text).toContain("Condition report: Invented map");
    expect(text).toContain("Before a loan out");
    expect(text).toContain("Fit to move");
    expect(text).not.toContain("Photographs");
    const assessment = await sharedReportPdf({
      report: {
        kind: "assessment",
        organizationName: "Invented Society",
        title: "Box 12",
        facts: [{ key: "housing", value: "rehouse, mould" }],
        photos: [],
      },
      madeAt: MADE,
    });
    expect(textOf(assessment.pdf)).toContain("Rehouse, Mould");
  });

  it("draws at most MAX_PDF_PHOTOS pictures and says so", async () => {
    const photos = Array.from({ length: MAX_PDF_PHOTOS + 2 }, (_, i) => ({
      recordId: newRecordId(),
      side: "after" as const,
      title: `Invented view ${String(i + 1)}`,
    }));
    const made = await sharedReportPdf({
      report: { ...TREATMENT, photos },
      pictures: photos.map((p) => ({ recordId: p.recordId, format: "png" as const, bytes: PNG })),
      madeAt: MADE,
    });
    expect(made.photos).toBe(MAX_PDF_PHOTOS);
    expect(made.pages).toBeGreaterThan(1);
    expect(textOf(made.pdf)).toContain(
      `This PDF shows the first ${String(MAX_PDF_PHOTOS)} of ${String(MAX_PDF_PHOTOS + 2)} photographs.`,
    );
  });

  it("draws characters outside Windows-1252 with the bundled fonts", async () => {
    const made = await sharedReportPdf({
      report: { ...TREATMENT, title: "Привет, quilt", photos: [] },
      madeAt: MADE,
    });
    const doc = await PDFDocument.load(made.pdf);
    expect(doc.getTitle()).toBe("Conservation treatment report: Привет, quilt");
  });
});

describe("sharedFactText", () => {
  it("words codes only for coded facts", () => {
    expect(sharedFactText("condition", "needs_conservation")).toBe("Needs conservation");
    expect(sharedFactText("findings", "needs_conservation")).toBe("needs_conservation");
    expect(sharedFactText("processing", "unknown_code")).toBe("unknown_code");
    expect(sharedFactText("methods", "x".repeat(9000))).toHaveLength(8001);
  });
});
