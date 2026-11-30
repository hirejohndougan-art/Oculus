// A deed template as a blank printable PDF (T-069g, D-143): every donor-side
// section and block drawn with room to write, staff-only sections left out,
// merge fields filled or blank, wording as text, characters the standard
// fonts lack counted, and an invalid template refused. Every name is
// invented.
import { inflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { blankDeedPdf } from "./deed-pdf.js";

type Json = Record<string, unknown>;

function deed(): Json {
  return {
    format: "oculus-deed-template",
    formatVersion: 1,
    title: "Invented standard deed of gift",
    language: "en",
    sections: [
      {
        id: "about-you",
        title: "About you",
        blocks: [
          {
            id: "donor-name",
            type: "name",
            label: "Your name",
            required: true,
            linkTo: "donor.name",
          },
          { id: "donor-address", type: "address", label: "Mailing address" },
          { id: "donor-phone", type: "phone", label: "Phone", phoneFormat: "us" },
        ],
      },
      {
        id: "the-gift",
        title: "What you're giving",
        blocks: [
          {
            id: "items",
            type: "itemList",
            label: "The items",
            required: true,
            columns: ["description", "quantity", "date"],
          },
          {
            id: "gift",
            type: "text",
            text: "I, {{donor.name}}, give to {{organization.name}} all my rights in the materials described above. See [our policy](https://example.org/policy).",
          },
          {
            id: "restriction",
            type: "singleChoice",
            label: "Restrictions",
            required: true,
            options: [
              { id: "none", label: "No restrictions" },
              { id: "closed", label: "Closed to the public until a date" },
            ],
          },
          {
            id: "closed-until",
            type: "date",
            label: "Closed until",
            showIf: { block: "restriction", is: ["closed"] },
          },
          { id: "break", type: "pageBreak" },
          {
            id: "consent",
            type: "agreement",
            text: "I agree to sign this form.",
            required: true,
          },
          {
            id: "donor-sign",
            type: "signature",
            label: "Donor's signature",
            signer: "donor",
            allowTyped: true,
          },
          {
            id: "org-sign",
            type: "signature",
            label: "Accepted for the organization",
            signer: "representative",
            allowTyped: true,
          },
        ],
      },
      {
        id: "office",
        title: "For office use",
        staffOnly: true,
        blocks: [
          { id: "office-note", type: "text", text: "Accession {{accession.number}} — staff only." },
        ],
      },
    ],
  };
}

/** The text drawn on the pages: every content stream inflated, its hex strings decoded. */
function textOf(pdf: Uint8Array): string {
  const raw = Buffer.from(pdf).toString("latin1");
  const out: string[] = [];
  const stream = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  for (const m of raw.matchAll(stream)) {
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

describe("blankDeedPdf", () => {
  it("draws the donor's form with room to write, and leaves staff-only sections out", async () => {
    const r = await blankDeedPdf(deed(), { "organization.name": "Invented Historical Society" });
    if (!r.ok) throw new Error(JSON.stringify(r.issues));
    expect(Buffer.from(r.value.pdf.slice(0, 5)).toString("latin1")).toBe("%PDF-");
    const loaded = await PDFDocument.load(r.value.pdf);
    expect(loaded.getPageCount()).toBe(r.value.pages);
    expect(r.value.pages).toBeGreaterThanOrEqual(2);
    expect(loaded.getTitle()).toBe("Invented standard deed of gift");
    const text = textOf(r.value.pdf);
    for (const expected of [
      "Invented standard deed of gift",
      "About you",
      "Your name (required):",
      "Mailing address",
      "Description",
      "Restrictions (required) (tick one)",
      "No restrictions",
      'Only if you chose "Closed to the public until a date" for "Restrictions" above.',
      "Signature:",
      "Printed name:",
      "Accepted for the organization (For the organization)",
      `Page 1 of ${String(r.value.pages)}`,
    ]) {
      expect(text, expected).toContain(expected);
    }
    // Merge fields: filled when known, else a labelled blank; links as text.
    expect(text).toContain("Invented Historical Society all my rights");
    expect(text).toContain("__________ (your name)");
    expect(text).toContain("our policy (https://example.org/policy)");
    // Never the staff-only section or its merge field.
    expect(text).not.toContain("For office use");
    expect(text).not.toContain("accession");
    expect(text).not.toContain("staff only");
    expect(r.value.replaced).toBe(0);
  });

  it("holds no links, forms, scripts or embedded files", async () => {
    const r = await blankDeedPdf(deed());
    if (!r.ok) throw new Error("refused");
    const raw = Buffer.from(r.value.pdf).toString("latin1");
    for (const marker of ["/URI", "/JavaScript", "/JS", "/AcroForm", "/EmbeddedFile", "/Launch"]) {
      expect(raw, marker).not.toContain(marker);
    }
  });

  it("prints Spanish as it is and counts characters the fonts lack", async () => {
    const t = deed();
    t.title = "Escritura de donación — señor Núñez 你好";
    const r = await blankDeedPdf(t);
    if (!r.ok) throw new Error("refused");
    expect(textOf(r.value.pdf)).toContain("Escritura de donación — señor Núñez ??");
    expect(r.value.replaced).toBe(2);
  });

  it("is the same file for the same template", async () => {
    const a = await blankDeedPdf(deed());
    const b = await blankDeedPdf(deed());
    if (!a.ok || !b.ok) throw new Error("refused");
    expect(Buffer.from(a.value.pdf).equals(Buffer.from(b.value.pdf))).toBe(true);
  });

  it("refuses a template that isn't valid, without drawing it", async () => {
    const r = await blankDeedPdf({ ...deed(), format: "something-else" });
    expect(r.ok).toBe(false);
    const s = await blankDeedPdf({ ...deed(), sections: "nope" });
    expect(s.ok).toBe(false);
  });

  it("wraps a very long word instead of running off the page", async () => {
    const t = deed();
    const sections = t.sections as { blocks: Json[] }[];
    sections[1]?.blocks.push({ id: "long", type: "text", text: "x".repeat(600) });
    const r = await blankDeedPdf(t);
    if (!r.ok) throw new Error("refused");
    const lines = textOf(r.value.pdf)
      .split("\n")
      .filter((l) => /^x+$/.test(l));
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.join("")).toHaveLength(600);
  });
});
