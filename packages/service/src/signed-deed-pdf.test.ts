// The fixed PDF of a signed deed form (T-067e, D-154): what the donor saw
// with their answers and signatures, never a staff-only section, the
// consent agreed to and the digest on it, the same bytes every time. The
// form is the standard deed starter; every answer is invented.
import { inflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { PDFDict, PDFDocument, PDFName } from "pdf-lib";
import { STARTER_DEED_TEMPLATES, validateDeedTemplate, type DeedAnswers } from "@oculus/core";
import { signedDeedPdf, type SignedDeedSource } from "./signed-deed-pdf.js";

const template = (() => {
  const checked = validateDeedTemplate(
    STARTER_DEED_TEMPLATES.find((s) => s.key === "standard-deed")?.template,
  );
  if (!checked.ok) throw new Error("fixture");
  return checked.value;
})();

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

const answers: DeedAnswers = {
  "donor-name": "Invented Ada Example",
  "donor-address": "1 Invented Lane",
  items: [{ description: "Invented family letters", quantity: "40" }],
  restriction: "closed-until",
  "closed-until-date": "2040-01-01",
  disposal: "return",
  ownership: true,
  "electronic-signature-consent": true,
  "donor-signature": {
    kind: "drawn",
    width: 600,
    height: 200,
    strokes: [[10, 100, 40, 80, 90, 120]],
  },
  "second-donor-signature": { kind: "typed", name: "Invented Ben Example" },
};

const source: SignedDeedSource = {
  id: "00000000-0000-4000-8000-0000000000a1",
  templateId: "00000000-0000-4000-8000-0000000000f1",
  templateVersion: 2,
  template,
  merged: {
    "organization.name": "Invented Historical Society",
    "donor.name": "Invented Ada Example",
  },
  answers,
  consentText:
    "I agree to sign this form electronically. I can ask Invented Historical Society for a paper copy at any time.",
  signedAt: "2026-11-30T10:00:00.123Z",
  digest: "ab".repeat(32),
};

describe("signedDeedPdf (T-067e)", () => {
  it("prints what the donor saw with their answers, the consent and the digest", async () => {
    const made = await signedDeedPdf(source);
    const doc = await PDFDocument.load(made.pdf);
    expect(doc.getPageCount()).toBe(made.pages);
    expect(made.pages).toBeGreaterThanOrEqual(2);
    expect(made.replaced).toBe(0);
    const text = textOf(made.pdf);
    for (const expected of [
      "Deed of gift (gift and copyright)",
      "Signed online on 2026-11-30 10:00:00.123 (UTC).",
      "Invented Ada Example",
      "1. Description: Invented family letters; How many: 40",
      "Closed to the public until a date",
      "2040-01-01",
      "/s/ Invented Ben Example (typed)",
      "To be signed by staff:",
      "Electronic signature consent agreed to",
      "SHA-256 digest of what was signed:",
      "ab".repeat(32),
    ]) {
      expect([expected, text.includes(expected)]).toEqual([expected, true]);
    }
    expect(text).toContain("I, Invented Ada Example, give to Invented Historical Society");
    // Never the staff-only section, nor wording for a question not shown.
    expect(text).not.toContain("Accession number");
    expect(text).not.toContain("Received by");
  });

  it("gives the same bytes for the same submission", async () => {
    const a = await signedDeedPdf(source);
    const b = await signedDeedPdf(source);
    expect(Buffer.from(a.pdf).equals(Buffer.from(b.pdf))).toBe(true);
    const other = await signedDeedPdf({ ...source, digest: "cd".repeat(32) });
    expect(Buffer.from(a.pdf).equals(Buffer.from(other.pdf))).toBe(false);
  });

  it("is tagged as the blank form is: a structure tree, every mark content or artifact (S-164)", async () => {
    const r = await signedDeedPdf(source);
    const raw = Buffer.from(r.pdf).toString("latin1");
    const contents: string[] = [];
    for (const m of raw.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)) {
      const body = Buffer.from(m[1] ?? "", "latin1");
      try {
        contents.push(inflateSync(body).toString("latin1"));
      } catch {
        contents.push(body.toString("latin1"));
      }
    }
    const content = contents.filter((c) => /\bBT\b|\bS\b/.test(c)).join("\n");
    // Nothing drawn outside marked content: text inside tagged content, the
    // drawn signature's strokes, lines and the footer inside artifacts.
    const outside = content
      .replace(/\/Artifact BMC[\s\S]*?\bEMC\b/g, "")
      .replace(/BDC[\s\S]*?\bEMC\b/g, "");
    expect(outside).not.toMatch(/\bBT\b/);
    expect(outside).not.toMatch(/\bl\b/);
    // The strokes of the drawn signature are an artifact.
    const artifacts = [...content.matchAll(/\/Artifact BMC([\s\S]*?)\bEMC\b/g)].map((m) => m[1]);
    expect(artifacts.some((a) => (a?.match(/\bl\b/g) ?? []).length >= 3)).toBe(true);
    // The footer is an artifact, and no text is read twice.
    expect(artifacts.some((a) => /\bTj\b/.test(a ?? ""))).toBe(true);

    const doc = await PDFDocument.load(r.pdf);
    const catalog = doc.catalog;
    expect(catalog.get(PDFName.of("StructTreeRoot"))).toBeDefined();
    expect(
      catalog.lookup(PDFName.of("MarkInfo"), PDFDict).get(PDFName.of("Marked"))?.toString(),
    ).toBe("true");
    expect(catalog.get(PDFName.of("Lang"))?.toString()).toContain("en");
    const roles = [...raw.matchAll(/\/S \/(\w+)/g)].map((m) => m[1]);
    expect(roles[0] === "Document" || roles.includes("Document")).toBe(true);
    for (const role of ["H1", "H2", "Sect", "P"]) expect(roles, role).toContain(role);
    // Still no object numbers set aside and left unused (S-090's review).
    const numbers = [...raw.matchAll(/^(\d+) 0 obj/gm)].map((m) => Number(m[1]));
    const size = Number(/\/Size (\d+)/.exec(raw)?.[1]);
    expect(size).toBe(Math.max(...numbers) + 1);
    expect(new Set(numbers).size).toBe(numbers.length);
    expect(numbers.length).toBe(size - 1);
  });
});
