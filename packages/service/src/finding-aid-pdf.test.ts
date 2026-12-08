// A finding aid as a printable PDF (T-152a, D-358): the title page, summary,
// notes in a reader's order and the container list with box and folder
// numbers; a public PDF never draws anything internal, a staff PDF marks it;
// the list is capped with a plain note. Every value is invented.
import { inflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import type { EadUnit, FindingAid } from "@oculus/core";
import { MAX_PDF_CHARACTERS, MAX_PDF_UNITS, findingAidPdf } from "./finding-aid-pdf.js";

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

const unit = (over: Partial<EadUnit>): EadUnit => ({
  level: "file",
  internal: false,
  identifiers: [],
  dates: [],
  extents: [],
  creators: [],
  languages: [],
  containers: [],
  physicalLocations: [],
  abstracts: [],
  notes: [],
  accessPoints: [],
  links: [],
  children: [],
  ...over,
});

const AID: FindingAid = {
  header: { title: "Guide to the Invented Lantern Papers", notes: [] },
  archdesc: unit({
    level: "collection",
    title: "Invented Lantern Papers",
    identifiers: ["MS-001"],
    dates: [{ text: "1901-1935", type: "inclusive" }],
    extents: [{ quantity: "2", unit: "boxes" }],
    creators: [{ element: "persname", label: "Invented Keeper" }],
    repository: "Invented Historical Society",
    notes: [
      { kind: "userestrict", paragraphs: ["Ask before quoting."], internal: false },
      { kind: "scopecontent", paragraphs: ["Letters about lanterns."], internal: false },
      { kind: "processinfo", paragraphs: ["Secret donor remark."], internal: true },
    ],
    links: [{ url: "https://example.org/never-drawn" }],
    children: [
      unit({
        level: "series",
        title: "Correspondence",
        children: [
          unit({
            title: "Letters to the smith",
            containers: [
              { type: "box", value: "1" },
              { type: "folder", value: "3" },
            ],
            dates: [{ text: "1902" }],
          }),
          unit({
            title: "Hidden appraisal file",
            internal: true,
            containers: [{ type: "box", value: "9" }],
            children: [unit({ title: "Inside the hidden file" })],
          }),
        ],
      }),
    ],
  }),
};

const MADE = new Date("2026-12-07T12:00:00Z");

describe("findingAidPdf", () => {
  it("draws a public finding aid without anything internal", async () => {
    const made = await findingAidPdf({ findingAid: AID, audience: "public", madeAt: MADE });
    expect((await PDFDocument.load(made.pdf)).getTitle()).toBe("Invented Lantern Papers");
    expect(made.units).toBe(2);
    expect(made.unitsInAll).toBe(2);
    const text = textOf(made.pdf);
    for (const shown of [
      "Invented Lantern Papers",
      "Invented Historical Society",
      "Printed 2026-12-07.",
      "Identifier: MS-001",
      "Extent: 2 boxes",
      "Scope and contents",
      "Conditions governing use",
      "Container list",
      "Box 1, Folder 3 · Letters to the smith, 1902",
    ]) {
      expect(text).toContain(shown);
    }
    // Scope and contents before the use terms.
    expect(text.indexOf("Scope and contents")).toBeLessThan(
      text.indexOf("Conditions governing use"),
    );
    for (const hidden of [
      "Secret donor remark",
      "Hidden appraisal",
      "Inside the hidden",
      "Staff only",
      "example.org",
    ]) {
      expect(text).not.toContain(hidden);
    }
    const raw = Buffer.from(made.pdf).toString("latin1");
    expect(raw).toContain("/StructTreeRoot");
    expect(raw).not.toMatch(/\/JavaScript|\/URI|\/Launch|\/EmbeddedFile/);
  });

  it("marks staff-only parts in a staff PDF", async () => {
    const made = await findingAidPdf({ findingAid: AID, audience: "staff", madeAt: MADE });
    expect(made.unitsInAll).toBe(4);
    const text = textOf(made.pdf);
    expect(text).toContain("For staff:");
    expect(text).toContain("Processing information (Staff only)");
    expect(text).toContain("Secret donor remark.");
    expect(text).toContain("Box 9 · Hidden appraisal file (Staff only)");
    expect(text).toContain("Inside the hidden file (Staff only)");
  });

  it("refuses a public PDF of a staff-only collection", async () => {
    await expect(
      findingAidPdf({
        findingAid: { ...AID, archdesc: { ...AID.archdesc, internal: true } },
        audience: "public",
        madeAt: MADE,
      }),
    ).rejects.toThrow();
  });

  it("caps the container list and says so", async () => {
    const many = unit({
      level: "collection",
      title: "Invented big collection",
      children: Array.from({ length: MAX_PDF_UNITS + 3 }, (_, i) =>
        unit({ title: `Invented folder ${String(i)}` }),
      ),
    });
    const made = await findingAidPdf({
      findingAid: { header: { notes: [] }, archdesc: many },
      audience: "public",
      madeAt: MADE,
    });
    expect(made.units).toBe(MAX_PDF_UNITS);
    const text = textOf(made.pdf);
    expect(text).toContain("This PDF lists the first 5,000 of 5,003 parts.");
    expect(text).not.toContain(`Invented folder ${String(MAX_PDF_UNITS)}`);
  }, 120_000);

  it("stops at its character budget, however long each unit's notes are", async () => {
    const long = "Invented words ".repeat(260);
    const heavy = unit({
      level: "collection",
      title: "Invented heavy collection",
      notes: Array.from({ length: 30 }, () => ({
        kind: "scopecontent" as const,
        paragraphs: Array.from({ length: 60 }, () => long),
        internal: false,
      })),
      children: Array.from({ length: 1000 }, (_, i) =>
        unit({
          title: `Invented box ${String(i)}`,
          abstracts: [long, long, long, long],
          notes: Array.from({ length: 10 }, () => ({
            kind: "odd" as const,
            paragraphs: [long, long, long],
            internal: false,
          })),
        }),
      ),
    });
    const started = Date.now();
    const made = await findingAidPdf({
      findingAid: { header: { notes: [] }, archdesc: heavy },
      audience: "public",
      madeAt: MADE,
    });
    expect(made.units).toBeLessThan(1000);
    expect(made.units).toBeGreaterThan(0);
    // About MAX_PDF_CHARACTERS drawn: a few hundred pages at most.
    expect(made.pages).toBeLessThan(MAX_PDF_CHARACTERS / 1000);
    expect(made.pdf.byteLength).toBeLessThan(8 * 1024 * 1024);
    expect(Date.now() - started).toBeLessThan(60_000);
    expect(textOf(made.pdf)).toContain("More notes are in the online finding aid.");
  }, 120_000);
});
