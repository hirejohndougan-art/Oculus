// A deed template as a blank printable PDF (T-069g, D-143): every donor-side
// section and block drawn with room to write, staff-only sections left out,
// merge fields filled or blank, wording as text, characters the standard
// fonts lack counted, and an invalid template refused. Every name is
// invented.
import { inflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { PDFDocument, StandardFonts, type PDFFont } from "pdf-lib";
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

/** Every piece of text drawn, in order, with where it starts (points from the bottom left). */
function placed(
  pdf: Uint8Array,
): { text: string; x: number; y: number; size: number; bold: boolean }[] {
  const raw = Buffer.from(pdf).toString("latin1");
  const out: { text: string; x: number; y: number; size: number; bold: boolean }[] = [];
  for (const m of raw.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)) {
    const body = Buffer.from(m[1] ?? "", "latin1");
    let text: string;
    try {
      text = inflateSync(body).toString("latin1");
    } catch {
      text = body.toString("latin1");
    }
    const shown = [...text.matchAll(/<([0-9A-Fa-f]+)>\s*Tj/g)].length;
    const found = [
      ...text.matchAll(
        /\/(\S+) ([\d.]+) Tf[\s\S]*?1 0 -?0 1 (-?[\d.]+) (-?[\d.]+) Tm\s+<([0-9A-Fa-f]+)>\s*Tj/g,
      ),
    ];
    // Every drawn text was read with its place, or this helper is wrong.
    expect(found.length).toBe(shown);
    for (const f of found) {
      out.push({
        bold: (f[1] ?? "").includes("Bold"),
        size: Number(f[2]),
        x: Number(f[3]),
        y: Number(f[4]),
        text: new TextDecoder("windows-1252").decode(Buffer.from(f[5] ?? "", "hex")),
      });
    }
  }
  return out;
}

/** A drawn line's width: viewers draw these strings without kerning, so characters are added up. */
function drawnWidth(font: PDFFont, text: string, size: number): number {
  let total = 0;
  for (const char of text) total += font.widthOfTextAtSize(char, size);
  return total;
}

/** Fails if any text starts or ends outside the one-inch margins (page numbers sit below, at 36). */
async function expectOnThePage(pdf: Uint8Array): Promise<void> {
  const doc = await PDFDocument.create();
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const plain = await doc.embedFont(StandardFonts.Helvetica);
  const all = placed(pdf);
  expect(all.length).toBeGreaterThan(0);
  for (const t of all) {
    expect(t.y, t.text).toBeGreaterThanOrEqual(36);
    expect(t.y, t.text).toBeLessThanOrEqual(792 - 72);
    expect(t.x, t.text).toBeGreaterThanOrEqual(72);
    const width = drawnWidth(t.bold ? bold : plain, t.text, t.size);
    expect(t.x + width, t.text).toBeLessThanOrEqual(612 - 72 + 0.5);
  }
}

function one(blocks: Json[], more: Json[] = []): Json {
  return {
    format: "oculus-deed-template",
    formatVersion: 1,
    title: "Invented deed",
    language: "en",
    sections: [{ id: "only", title: "The form", blocks }, ...more],
  };
}

const WORDS = "the donor gives and the society accepts these invented materials ";

describe("blankDeedPdf: nothing is lost off the page (T-069g's review)", () => {
  it("runs a long agreement on to the next pages", async () => {
    const text = WORDS.repeat(150).trim();
    const r = await blankDeedPdf(one([{ id: "a", type: "agreement", text, required: true }]));
    if (!r.ok) throw new Error(JSON.stringify(r.issues));
    expect(r.value.pages).toBeGreaterThan(2);
    await expectOnThePage(r.value.pdf);
    // Every word is there.
    const drawn = textOf(r.value.pdf).replace(/\n/g, " ");
    expect(drawn.split("invented materials").length - 1).toBe(150);
  });

  it("cuts a word of the longest allowed length quickly, inside the margins", async () => {
    const started = Date.now();
    const r = await blankDeedPdf(
      one([
        { id: "a", type: "text", text: "x".repeat(10_000) },
        { id: "b", type: "agreement", text: "W".repeat(10_000) },
      ]),
    );
    if (!r.ok) throw new Error(JSON.stringify(r.issues));
    // The first build's cut loop took minutes for this; now it is milliseconds.
    expect(Date.now() - started).toBeLessThan(20_000);
    await expectOnThePage(r.value.pdf);
    const lines = textOf(r.value.pdf).split("\n");
    expect(lines.filter((l) => /^x+$/.test(l)).join("")).toHaveLength(10_000);
    expect(lines.filter((l) => /^W+$/.test(l)).join("")).toHaveLength(10_000);
  });

  it("keeps kerned pairs inside the margin (they are drawn without kerning)", async () => {
    const r = await blankDeedPdf(
      one([
        { id: "a", type: "text", text: "P.".repeat(2_000) },
        { id: "b", type: "text", text: "AVATAR TAVERN WAVE LYRIC TYPE ".repeat(60) },
        { id: "c", type: "shortAnswer", label: "P.".repeat(40) },
      ]),
    );
    if (!r.ok) throw new Error(JSON.stringify(r.issues));
    await expectOnThePage(r.value.pdf);
  });

  it("draws every character it lets through, without refusing any", async () => {
    // Printable ASCII, Latin-1 and Windows-1252's extra characters, then two the fonts lack.
    let all = "";
    for (let code = 0x20; code <= 0xff; code += 1) {
      if (code >= 0x7f && code < 0xa0) continue;
      all += String.fromCodePoint(code);
      if (code % 16 === 0) all += " ";
    }
    all += " € ‚ ƒ „ … † ‡ ˆ ‰ Š ‹ Œ Ž ‘ ’ “ ” • – — ˜ ™ š › œ ž Ÿ 你好";
    const r = await blankDeedPdf(one([{ id: "a", type: "text", text: all }]));
    if (!r.ok) throw new Error(JSON.stringify(r.issues));
    await expectOnThePage(r.value.pdf);
    const text = textOf(r.value.pdf);
    for (const kept of ["é", "ñ", "¿", "€", "—", "’", "™"]) expect(text, kept).toContain(kept);
    expect(r.value.replaced).toBe(2);
  });

  it("keeps an item list's label on the page with its table", async () => {
    // Enough lines above that the table no longer fits on the first page.
    const blocks: Json[] = [];
    for (let i = 0; i < 16; i += 1) {
      blocks.push({ id: `l${String(i)}`, type: "shortAnswer", label: `Line ${String(i)}` });
    }
    blocks.push({
      id: "items",
      type: "itemList",
      label: "The invented items",
      columns: ["description"],
    });
    const r = await blankDeedPdf(one(blocks));
    if (!r.ok) throw new Error(JSON.stringify(r.issues));
    expect(r.value.pages).toBe(2);
    const all = placed(r.value.pdf);
    const label = all.findIndex((t) => t.text === "The invented items");
    const head = all.findIndex((t) => t.text === "Description");
    const firstPageNumber = all.findIndex((t) => t.text === "Page 1 of 2");
    expect(label).toBeGreaterThan(-1);
    expect(head).toBe(label + 1);
    // Both are just below the top of a page: the label moved with its table.
    expect(all[label]?.y ?? 0).toBeGreaterThan(650);
    expect(firstPageNumber).toBeGreaterThan(-1);
  });

  it("puts a label too long for its answer line above the line", async () => {
    const label = "Please print the full legal name of the person giving ".repeat(4).slice(0, 200);
    const r = await blankDeedPdf(
      one([
        { id: "a", type: "shortAnswer", label },
        { id: "b", type: "date", label: label.slice(0, 60) },
        { id: "c", type: "initials", label: label.slice(0, 60) },
        { id: "d", type: "name", label: "Name" },
      ]),
    );
    if (!r.ok) throw new Error(JSON.stringify(r.issues));
    await expectOnThePage(r.value.pdf);
    const drawn = textOf(r.value.pdf).replace(/\n/g, " ");
    expect(drawn).toContain("Name:");
    expect(drawn.split("Please print the full legal").length - 1).toBe(4 + 2);
  });

  it("fits all eight item columns, each with its heading", async () => {
    const columns = [
      "description",
      "format",
      "quantity",
      "date",
      "dateRange",
      "condition",
      "creator",
      "notes",
    ];
    const r = await blankDeedPdf(one([{ id: "a", type: "itemList", label: "Items", columns }]));
    if (!r.ok) throw new Error(JSON.stringify(r.issues));
    await expectOnThePage(r.value.pdf);
    const doc = await PDFDocument.create();
    const bold = await doc.embedFont(StandardFonts.HelveticaBold);
    const heads = placed(r.value.pdf).filter((t) =>
      [
        "Description",
        "Format",
        "Quantity",
        "Date",
        "Date range",
        "Condition",
        "Creator",
        "Notes",
      ].includes(t.text),
    );
    expect(heads.map((h) => h.text)).toEqual([
      "Description",
      "Format",
      "Quantity",
      "Date",
      "Date range",
      "Condition",
      "Creator",
      "Notes",
    ]);
    // No heading reaches the next column's.
    heads.forEach((h, i) => {
      const next = heads[i + 1];
      if (next) expect(h.x + drawnWidth(bold, h.text, h.size)).toBeLessThan(next.x);
    });
  });

  it("adds no empty page for a break with nothing after it, and no note for a conditional break", async () => {
    const r = await blankDeedPdf(
      one(
        [
          {
            id: "pick",
            type: "singleChoice",
            label: "Pick",
            options: [
              { id: "y", label: "Yes" },
              { id: "n", label: "No" },
            ],
          },
          { id: "b1", type: "pageBreak", showIf: { block: "pick", is: ["y"] } },
          { id: "t", type: "text", text: "Second page." },
          { id: "b2", type: "pageBreak" },
          { id: "b3", type: "pageBreak" },
        ],
        [
          {
            id: "office",
            title: "For office use",
            staffOnly: true,
            blocks: [{ id: "o", type: "text", text: "Staff wording." }],
          },
        ],
      ),
    );
    if (!r.ok) throw new Error(JSON.stringify(r.issues));
    expect(r.value.pages).toBe(2);
    const text = textOf(r.value.pdf);
    expect(text).toContain("Page 2 of 2");
    expect(text).not.toContain("Only if");
    expect(text).not.toContain("Staff wording");
  });
});

describe("blankDeedPdf: wording everywhere (T-069g's review)", () => {
  it("fills merge fields and prints links in labels, options, section titles and the file's title", async () => {
    const t = one([
      {
        id: "pick",
        type: "singleChoice",
        label: "Gift to {{organization.name}}",
        options: [
          { id: "y", label: "Yes, to {{organization.name}} ([terms](https://example.org/t))" },
          { id: "n", label: "No" },
        ],
      },
      {
        id: "why",
        type: "shortAnswer",
        label: "Why {{organization.name}}",
        showIf: { block: "pick", is: ["y"] },
      },
      { id: "s", type: "signature", label: "For {{organization.name}}", signer: "donor" },
    ]);
    t.title = "Deed for {{organization.name}}";
    const first = (t.sections as Json[])[0];
    if (first) first.title = "About {{organization.name}}";
    const r = await blankDeedPdf(t, { "organization.name": "Invented Society" });
    if (!r.ok) throw new Error(JSON.stringify(r.issues));
    const text = textOf(r.value.pdf);
    expect(text).not.toContain("{{");
    expect(text).not.toContain("](");
    for (const expected of [
      "Deed for Invented Society",
      "About Invented Society",
      "Gift to Invented Society (tick one)",
      "Yes, to Invented Society (terms (https://example.org/t))",
      "Why Invented Society:",
      "For Invented Society (Donor)",
    ]) {
      expect(text, expected).toContain(expected);
    }
    expect(text.replace(/\n/g, " ")).toContain(
      'Only if you chose "Yes, to Invented Society (terms (https://example.org/t))" for "Gift to Invented Society" above.',
    );
    const loaded = await PDFDocument.load(r.value.pdf);
    expect(loaded.getTitle()).toBe("Deed for Invented Society");
  });

  it("takes links as core does, before values are filled: a value never becomes one", async () => {
    const r = await blankDeedPdf(
      one([
        {
          id: "a",
          type: "text",
          text: "See [1] and [our policy](https://example.org/p) {{organization.name}} then {{site.name}}.",
        },
      ]),
      { "organization.name": "[x](https://evil.example/)", "site.name": "{{donor.name}}" },
    );
    if (!r.ok) throw new Error(JSON.stringify(r.issues));
    const text = textOf(r.value.pdf).replace(/\n/g, " ");
    // The value is printed exactly as given, and not filled a second time.
    expect(text).toContain(
      "See [1] and our policy (https://example.org/p) [x](https://evil.example/) then {{donor.name}}.",
    );
  });

  it("leaves a blank for a value that isn't text, and cuts a very long one", async () => {
    const r = await blankDeedPdf(
      one([{ id: "a", type: "text", text: "To {{organization.name}} at {{site.name}}." }]),
      { "organization.name": 7, "site.name": "s".repeat(5_000) } as never,
    );
    if (!r.ok) throw new Error(JSON.stringify(r.issues));
    const text = textOf(r.value.pdf).replace(/\n/g, "");
    expect(text).toContain("__________ (organization)");
    expect(text.match(/s{400,}/g)?.join("").length ?? 0).toBeLessThanOrEqual(500);
    await expectOnThePage(r.value.pdf);
  });

  it("keeps the wording's line breaks as paragraphs", async () => {
    const r = await blankDeedPdf(
      one([
        { id: "a", type: "text", text: "1. First clause.\n\n2. Second clause.\n3. Third." },
        { id: "b", type: "agreement", text: "I agree:\n(a) to this;\n(b) to that." },
      ]),
    );
    if (!r.ok) throw new Error(JSON.stringify(r.issues));
    const lines = textOf(r.value.pdf).split("\n");
    for (const line of [
      "1. First clause.",
      "2. Second clause.",
      "3. Third.",
      "I agree:",
      "(a) to this;",
      "(b) to that.",
    ]) {
      expect(lines, line).toContain(line);
    }
  });

  it("prints decomposed accents as the composed letters", async () => {
    const t = one([{ id: "a", type: "text", text: "Donacio\u0301n del sen\u0303or" }]);
    const r = await blankDeedPdf(t);
    if (!r.ok) throw new Error(JSON.stringify(r.issues));
    expect(textOf(r.value.pdf)).toContain("Donación del señor");
    expect(r.value.replaced).toBe(0);
  });

  it("never draws staff-only wording, options or values, and holds nothing but text and lines", async () => {
    const r = await blankDeedPdf(
      one(
        [{ id: "a", type: "text", text: "Donor wording with [a link](https://example.org/x)." }],
        [
          {
            id: "office",
            title: "Office title",
            staffOnly: true,
            blocks: [
              {
                id: "st",
                type: "singleChoice",
                label: "Office choice",
                options: [
                  { id: "p", label: "Office option one" },
                  { id: "q", label: "Office option two" },
                ],
              },
              { id: "n", type: "text", text: "Number {{accession.number}}." },
            ],
          },
        ],
      ),
      { "accession.number": "2026.999-SECRET", "organization.name": "Invented Society" },
    );
    if (!r.ok) throw new Error(JSON.stringify(r.issues));
    const text = textOf(r.value.pdf);
    for (const hidden of ["Office", "2026.999-SECRET", "Number"]) {
      expect(text, hidden).not.toContain(hidden);
    }
    const raw = Buffer.from(r.value.pdf).toString("latin1");
    for (const marker of [
      "/URI",
      "/Link",
      "/OpenAction",
      "/AA",
      "/JavaScript",
      "/JS",
      "/AcroForm",
      "/EmbeddedFile",
      "/Launch",
    ]) {
      expect(raw, marker).not.toContain(marker);
    }
    // pdf-lib gives every page an annotation list: it is always empty.
    expect(raw).toContain("/Annots [ ]");
    expect(/\/Annots(?! \[ \])/.test(raw)).toBe(false);
  });
});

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
    expect(r.value.unprintable).toEqual(["你", "好"]);
    expect(r.value.font).toBe("standard");
  });

  it("lists each character it left out once, in order, at most 20, however often it is met (S-123)", async () => {
    // 25 different characters no bundled font has, the first one again, and
    // Greek and a long Cyrillic word, which the bundled Noto Sans prints
    // since S-090 (so they are neither counted nor listed).
    const many = Array.from({ length: 25 }, (_, i) => String.fromCodePoint(0x4e00 + i)).join(" ");
    const r = await blankDeedPdf(
      one([{ id: "a", type: "text", text: `${many} \u4e00 Ω ${"ж".repeat(300)}` }]),
    );
    if (!r.ok) throw new Error("refused");
    expect(r.value.unprintable).toHaveLength(20);
    expect(r.value.unprintable[0]).toBe("\u4e00");
    expect(new Set(r.value.unprintable).size).toBe(20);
    expect(r.value.unprintable).not.toContain("Ω");
    expect(r.value.unprintable).not.toContain("ж");
    expect(r.value.replaced).toBe(25 + 1);
    expect(r.value.font).toBe("noto-sans");
  });

  it("lists nothing when every character prints (S-123)", async () => {
    const r = await blankDeedPdf(deed());
    if (!r.ok) throw new Error("refused");
    expect([r.value.replaced, r.value.unprintable]).toEqual([0, []]);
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
