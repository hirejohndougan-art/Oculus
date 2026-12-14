// The paper deed form's follow-ups (S-090, D-143): the organization's
// signature when a template keeps it in a staff-only section, a tagged PDF
// (headings, paragraphs and a table in reading order, lines and page
// numbers as artifacts), and the bundled Noto Sans for Greek, Cyrillic,
// Vietnamese and other Latin letters, with what no font has counted and
// named. Every name is invented.
import { describe, expect, it } from "vitest";
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFRef,
  PDFRawStream,
  decodePDFRawStream,
} from "pdf-lib";
import { blankDeedPdf, fontMatches, notoFile } from "./deed-pdf.js";

type Json = Record<string, unknown>;

function template(overrides: Json = {}, office: Json[] = []): Json {
  return {
    format: "oculus-deed-template",
    formatVersion: 1,
    title: "Invented deed of gift",
    language: "en",
    sections: [
      {
        id: "you",
        title: "About you",
        blocks: [
          { id: "name", type: "name", label: "Your name", required: true },
          { id: "gift", type: "text", text: "I give these invented materials." },
          {
            id: "items",
            type: "itemList",
            label: "The items",
            columns: ["description", "quantity"],
          },
          { id: "pb", type: "pageBreak" },
          {
            id: "sign",
            type: "signature",
            label: "Donor's signature",
            signer: "donor",
            required: true,
            allowTyped: true,
          },
        ],
      },
      { id: "office", title: "For office use", staffOnly: true, blocks: office },
    ],
    ...overrides,
  };
}

const ORG_SIGNATURE: Json = {
  id: "org-sign",
  type: "signature",
  label: "Internal curator approval {{accession.number}} (secret)",
  signer: "representative",
  allowTyped: true,
};

async function pdfOf(input: Json, values = {}) {
  const r = await blankDeedPdf(input, values);
  if (!r.ok) throw new Error(JSON.stringify(r.issues));
  return r.value;
}

/** Each page's content as text, decoded by pdf-lib. */
async function contents(pdf: Uint8Array): Promise<string[]> {
  const doc = await PDFDocument.load(pdf);
  return doc.getPages().map((page) => {
    const found = page.node.Contents();
    const streams =
      found instanceof PDFArray
        ? found.asArray().map((ref) => doc.context.lookup(ref))
        : found === undefined
          ? []
          : [found];
    return streams
      .map((s) => Buffer.from(decodePDFRawStream(s as PDFRawStream).decode()).toString("latin1"))
      .join("\n");
  });
}

/** Text shown, as the glyph strings' hex (enough to compare with the tagged text). */
function hexTexts(content: string): string[] {
  return [...content.matchAll(/<([0-9A-Fa-f]+)>\s*Tj/g)].map((m) => m[1] ?? "");
}

describe("S-090 (2): a tagged PDF", () => {
  it("marks the catalog as tagged, with a language, a title shown and a structure tree", async () => {
    const r = await pdfOf(template({}, [ORG_SIGNATURE]));
    const doc = await PDFDocument.load(r.pdf);
    const catalog = doc.catalog;
    const mark = catalog.lookup(PDFName.of("MarkInfo"), PDFDict);
    expect(mark.get(PDFName.of("Marked"))?.toString()).toBe("true");
    expect(String(catalog.lookup(PDFName.of("Lang")))).toContain("en");
    const prefs = catalog.lookup(PDFName.of("ViewerPreferences"), PDFDict);
    expect(prefs.get(PDFName.of("DisplayDocTitle"))?.toString()).toBe("true");
    const root = catalog.lookup(PDFName.of("StructTreeRoot"), PDFDict);
    expect(root.get(PDFName.of("Type"))?.toString()).toBe("/StructTreeRoot");
    expect(root.lookup(PDFName.of("ParentTreeNextKey"), PDFNumber).asNumber()).toBe(r.pages);
  });

  it("puts every drawn text and mark inside marked content, text as content and the rest as artifacts", async () => {
    const r = await pdfOf(template({}, [ORG_SIGNATURE]));
    expect(r.pages).toBe(2);
    for (const content of await contents(r.pdf)) {
      let depth = 0;
      let marks = 0;
      for (const line of content.split(/\r?\n/)) {
        const opens = (line.match(/\b(BDC|BMC)\b/g) ?? []).length;
        const closes = (line.match(/\bEMC\b/g) ?? []).length;
        depth += opens - closes;
        marks += opens;
        const draws = /(\bTj|\bTJ|\bre|\bS|\bf|\bB|\bl)\s*$/.test(line.trim());
        if (draws && opens === 0) expect(depth, line).toBeGreaterThan(0);
        expect(depth).toBeGreaterThanOrEqual(0);
      }
      expect(depth).toBe(0);
      expect(marks).toBeGreaterThan(0);
      // Page numbers are artifacts: marked, but not content.
      expect(content).toMatch(/\/Artifact BMC/);
    }
  });

  it("numbers each page's marked content from 0 and lists its owners in the parent tree", async () => {
    const r = await pdfOf(template({}, [ORG_SIGNATURE]));
    const doc = await PDFDocument.load(r.pdf);
    const root = doc.catalog.lookup(PDFName.of("StructTreeRoot"), PDFDict);
    const tree = root.lookup(PDFName.of("ParentTree"), PDFDict);
    const nums = tree.lookup(PDFName.of("Nums"), PDFArray);
    const pages = await contents(r.pdf);
    expect(nums.size()).toBe(pages.length * 2);
    pages.forEach((content, index) => {
      const ids = [...content.matchAll(/\/\w+\s*<<\s*\/MCID\s+(\d+)\s*>>\s*BDC/g)].map((m) =>
        Number(m[1]),
      );
      expect(ids).toEqual(ids.map((_, i) => i));
      expect(nums.lookup(index * 2, PDFNumber).asNumber()).toBe(index);
      const owners = nums.lookup(index * 2 + 1, PDFArray);
      expect(owners.size()).toBe(ids.length);
      // The page points at its entry.
      expect(
        doc.getPage(index).node.lookup(PDFName.of("StructParents"), PDFNumber).asNumber(),
      ).toBe(index);
    });
  });

  it("builds headings, paragraphs and a table, every kid of a parent that names it", async () => {
    const r = await pdfOf(template({}, [ORG_SIGNATURE]));
    const doc = await PDFDocument.load(r.pdf);
    const root = doc.catalog.lookup(PDFName.of("StructTreeRoot"), PDFDict);
    const roles: string[] = [];
    const walk = (ref: PDFRef, parent: PDFRef | undefined): void => {
      const node = doc.context.lookup(ref, PDFDict);
      roles.push(node.get(PDFName.of("S"))?.toString() ?? "");
      if (parent !== undefined) {
        expect(node.get(PDFName.of("P")), "parent").toBe(parent);
      }
      const kids = node.lookup(PDFName.of("K"), PDFArray);
      for (let i = 0; i < kids.size(); i += 1) {
        const kid = kids.get(i);
        if (kid instanceof PDFRef) walk(kid, ref);
        else {
          const mcr = doc.context.lookup(kid, PDFDict);
          expect(mcr.get(PDFName.of("Type"))?.toString()).toBe("/MCR");
          expect(mcr.get(PDFName.of("Pg"))).toBeInstanceOf(PDFRef);
        }
      }
    };
    const tops = root.lookup(PDFName.of("K"), PDFArray);
    const top = tops.get(0);
    if (!(top instanceof PDFRef)) throw new Error("the document element isn't a reference");
    walk(top, undefined);
    expect(roles[0]).toBe("/Document");
    // Reading order: the title, then the section's heading, then what is in it.
    expect(roles.indexOf("/H1")).toBeLessThan(roles.indexOf("/H2"));
    expect(roles).toContain("/Sect");
    expect(roles).toContain("/P");
    expect(roles).toContain("/Table");
    expect(roles).toContain("/TR");
    expect(roles).toContain("/TH");
    expect(roles.filter((x) => x === "/H1")).toHaveLength(1);
    // Nothing is left with no content (empty elements were pruned).
    expect(roles.filter((x) => x === "").length).toBe(0);
  });

  it("tags the text a reader hears as content, in the order it is drawn", async () => {
    const r = await pdfOf(template({}, [ORG_SIGNATURE]));
    const [first] = await contents(r.pdf);
    // The first marked sequence on the first page holds the title.
    const firstText = hexTexts(first ?? "")[0] ?? "";
    expect(Buffer.from(firstText, "hex").toString("latin1")).toContain("Invented deed of gift");
    expect(first).toMatch(/\/H1\s*<<\s*\/MCID\s+0\s*>>\s*BDC/);
  });

  it("is the same file for the same template (the tags hold no random parts)", async () => {
    const a = await pdfOf(template({}, [ORG_SIGNATURE]));
    const b = await pdfOf(template({}, [ORG_SIGNATURE]));
    expect(Buffer.from(a.pdf).equals(Buffer.from(b.pdf))).toBe(true);
  });
});

describe("S-090 (1): the organization's signature on paper", () => {
  it("prints a plain block for a signature kept in a staff-only section, and nothing else of that section", async () => {
    const office: Json[] = [
      ORG_SIGNATURE,
      { id: "note", type: "text", text: "Staff note: donor is difficult" },
    ];
    const r = await pdfOf(template({}, office), { "organization.name": "Invented Society" });
    const text = (await contents(r.pdf)).join("\n");
    const shown = hexTexts(text).map((h) => Buffer.from(h, "hex").toString("latin1"));
    expect(shown).toContain("Accepted for the organization");
    expect(shown.filter((t) => t === "Signature:")).toHaveLength(2);
    expect(shown.filter((t) => t === "Printed name:")).toHaveLength(2);
    // Never the block's own label, the section's title or its other wording.
    const all = shown.join("|");
    expect(all).not.toContain("Internal curator");
    expect(all).not.toContain("secret");
    expect(all).not.toContain("For office use");
    expect(all).not.toContain("Staff note");
    expect(all).not.toContain("accession");
  });

  it("takes its heading from the caller, in the template's language (S-152)", async () => {
    const asked: string[] = [];
    const r = await blankDeedPdf(
      template({ language: "es" }, [ORG_SIGNATURE]),
      {},
      {
        acceptedForOrganization: (language) => {
          asked.push(language);
          return "Aceptado en nombre de la organización";
        },
      },
    );
    if (!r.ok) throw new Error("refused");
    expect(asked).toEqual(["es"]);
    const shown = hexTexts((await contents(r.value.pdf)).join("\n")).map((h) =>
      Buffer.from(h, "hex").toString("latin1"),
    );
    expect(shown).toContain("Aceptado en nombre de la organización");
    expect(shown).not.toContain("Accepted for the organization");
  });

  it("falls back to English when the caller's heading is empty or not one short line", async () => {
    for (const given of ["", "   ", "x".repeat(201)]) {
      const r = await blankDeedPdf(
        template({}, [ORG_SIGNATURE]),
        {},
        {
          acceptedForOrganization: () => given,
        },
      );
      if (!r.ok) throw new Error("refused");
      const shown = hexTexts((await contents(r.value.pdf)).join("\n")).map((h) =>
        Buffer.from(h, "hex").toString("latin1"),
      );
      expect(shown).toContain("Accepted for the organization");
    }
  });

  it("chooses the font with the heading too: a heading in Greek is drawn, not replaced", async () => {
    const r = await blankDeedPdf(
      template({}, [ORG_SIGNATURE]),
      {},
      {
        acceptedForOrganization: () => "Αποδεκτό",
      },
    );
    if (!r.ok) throw new Error("refused");
    expect([r.value.font, r.value.replaced]).toEqual(["noto-sans", 0]);
  });

  it("puts the block after the donor's sections, on the page it fits", async () => {
    const r = await pdfOf(template({}, [ORG_SIGNATURE]));
    const pages = await contents(r.pdf);
    const last = hexTexts(pages.at(-1) ?? "").map((h) => Buffer.from(h, "hex").toString("latin1"));
    const donor = last.findIndex((t) => t.startsWith("Donor's signature"));
    const accepted = last.indexOf("Accepted for the organization");
    expect(donor).toBeGreaterThanOrEqual(0);
    expect(accepted).toBeGreaterThan(donor);
  });

  it("prints it once however many staff-only signatures there are", async () => {
    const r = await pdfOf(template({}, [ORG_SIGNATURE, { ...ORG_SIGNATURE, id: "second" }]));
    const shown = hexTexts((await contents(r.pdf)).join("\n")).map((h) =>
      Buffer.from(h, "hex").toString("latin1"),
    );
    expect(shown.filter((t) => t === "Accepted for the organization")).toHaveLength(1);
  });

  it("adds nothing when the organization's signature is already on the donor's form", async () => {
    const visible = template();
    const sections = visible.sections as { blocks: Json[] }[];
    sections[0]?.blocks.push({
      id: "visible-org",
      type: "signature",
      label: "Received for the society",
      signer: "representative",
      allowTyped: true,
    });
    const r = await pdfOf(visible, {});
    const shown = hexTexts((await contents(r.pdf)).join("\n")).map((h) =>
      Buffer.from(h, "hex").toString("latin1"),
    );
    expect(shown).not.toContain("Accepted for the organization");
    expect(shown.some((t) => t.startsWith("Received for the society"))).toBe(true);
  });

  it("prints the plain block when the donor's form shows the organization's signature only for some answers (S-164)", async () => {
    const conditional = (withStaffOnly: boolean): Json => {
      const t = template({}, withStaffOnly ? [ORG_SIGNATURE] : []);
      const sections = t.sections as { blocks: Json[] }[];
      sections[0]?.blocks.push(
        {
          id: "pick",
          type: "singleChoice",
          label: "Invented choice",
          options: [
            { id: "y", label: "Yes" },
            { id: "n", label: "No" },
          ],
        },
        {
          id: "visible-org",
          type: "signature",
          label: "Received for the society",
          signer: "representative",
          allowTyped: true,
          showIf: { block: "pick", is: ["y"] },
        },
      );
      return t;
    };
    const shownIn = async (t: Json) =>
      hexTexts((await contents((await pdfOf(t)).pdf)).join("\n")).map((h) =>
        Buffer.from(h, "hex").toString("latin1"),
      );
    // A staff-only one beside it: the plain block, once.
    const both = await shownIn(conditional(true));
    expect(both.filter((t) => t === "Accepted for the organization")).toHaveLength(1);
    expect(both.some((t) => t.startsWith("Received for the society"))).toBe(true);
    // Only the conditional one (no staff-only signature): as before, nothing added.
    expect(await shownIn(conditional(false))).not.toContain("Accepted for the organization");
  });

  it("adds nothing when staff-only sections hold no organization signature", async () => {
    const r = await pdfOf(template({}, [{ id: "n", type: "text", text: "Staff only." }]));
    const shown = hexTexts((await contents(r.pdf)).join("\n")).map((h) =>
      Buffer.from(h, "hex").toString("latin1"),
    );
    expect(shown).not.toContain("Accepted for the organization");
  });
});

describe("S-090 (3): letters the standard fonts lack", () => {
  it("draws English and Spanish with the standard fonts, as before", async () => {
    const r = await pdfOf(template({ title: "Escritura de donación — señor Núñez" }));
    expect(r.font).toBe("standard");
    expect(r.replaced).toBe(0);
    expect(r.unprintable).toEqual([]);
  });

  it("never lets a value the donor's form doesn't print choose the font (S-090's review)", async () => {
    // The accession number is staff-only and the representative's title
    // isn't used here: neither may change the donor's form, not even the
    // font names inside the file.
    const r = await pdfOf(template(), {
      "organization.name": "Invented Society",
      "accession.number": "№ 2026-Δ-001",
      "representative.title": "Директор",
    });
    expect(r.font).toBe("standard");
    const raw = Buffer.from(r.pdf).toString("latin1");
    expect(raw).not.toContain("NotoSans");
  });

  it("chooses the font from a value the donor's form does print", async () => {
    const t = template();
    const sections = t.sections as { blocks: Json[] }[];
    sections[0]?.blocks.push({ id: "org", type: "text", text: "Given to {{organization.name}}." });
    const r = await pdfOf(t, { "organization.name": "Общество" });
    expect(r.font).toBe("noto-sans");
    expect(r.replaced).toBe(0);
  });

  it('prints invisible format characters as "?", counted, in either font (S-090\'s review)', async () => {
    // Core refuses them in a template's wording, so they can come only in a merge value.
    const name = { "organization.name": "Invented\u200bSociety" };
    const plain = await pdfOf(template(), name);
    expect([plain.font, plain.replaced, plain.unprintable]).toEqual(["standard", 1, ["\u200b"]]);
    const greek = await pdfOf(template({ title: "Δωρεά" }), name);
    expect([greek.font, greek.replaced, greek.unprintable]).toEqual(["noto-sans", 1, ["\u200b"]]);
  });

  it("draws Greek, Cyrillic and Vietnamese with the bundled Noto Sans, nothing replaced", async () => {
    const t = template({ title: "Δωρεά — Дарение — Quà tặng Nguyễn" }, []);
    const sections = t.sections as { blocks: Json[] }[];
    sections[0]?.blocks.push({ id: "w", type: "text", text: "Ευχαριστούμε. Спасибо. Cảm ơn." });
    const r = await pdfOf(t);
    expect(r.font).toBe("noto-sans");
    expect(r.replaced).toBe(0);
    expect(r.unprintable).toEqual([]);
    const doc = await PDFDocument.load(r.pdf);
    expect(doc.getTitle()).toBe("Δωρεά — Дарение — Quà tặng Nguyễn");
    const raw = Buffer.from(r.pdf).toString("latin1");
    // The fonts are named (not random), embedded as subsets, with a text map for extraction.
    expect(raw).toContain("NotoSans-greek-400");
    expect(raw).toContain("NotoSans-cyrillic-400");
    expect(raw).toContain("NotoSans-vietnamese-400");
    expect(raw).toContain("/ToUnicode");
    expect(raw).not.toContain("/Helvetica");
  });

  it("keeps the letters in a text a person can copy out (the text map holds them)", async () => {
    const r = await pdfOf(template({ title: "Дарение" }));
    const doc = await PDFDocument.load(r.pdf);
    const maps: string[] = [];
    for (const [, object] of doc.context.enumerateIndirectObjects()) {
      if (!(object instanceof PDFRawStream)) continue;
      const text = Buffer.from(decodePDFRawStream(object).decode()).toString("latin1");
      if (text.includes("begincmap")) maps.push(text);
    }
    expect(maps.length).toBeGreaterThan(0);
    // Cyrillic "Д" is U+0414.
    expect(maps.join("\n")).toMatch(/0414/i);
  });

  it("keeps every line inside the margins in the bundled font, long words cut", async () => {
    const t = template({ title: "Дарение" });
    const sections = t.sections as { blocks: Json[] }[];
    sections[0]?.blocks.push({
      id: "long",
      type: "text",
      text: `${"Благодарим вас ".repeat(30)}${"я".repeat(500)}`,
    });
    const r = await pdfOf(t);
    expect(r.replaced).toBe(0);
    for (const content of await contents(r.pdf)) {
      for (const m of content.matchAll(/1 0 -?0 1 (-?[\d.]+) (-?[\d.]+) Tm/g)) {
        expect(Number(m[1])).toBeGreaterThanOrEqual(72 - 0.01);
        expect(Number(m[1])).toBeLessThan(612 - 72);
      }
    }
  });

  it("is the same file for the same template in the bundled font too", async () => {
    const a = await pdfOf(template({ title: "Δωρεά" }));
    const b = await pdfOf(template({ title: "Δωρεά" }));
    expect(Buffer.from(a.pdf).equals(Buffer.from(b.pdf))).toBe(true);
  });

  it("counts and names what no bundled font has, each character once, at most twenty", async () => {
    const hanzi = Array.from({ length: 30 }, (_, i) => String.fromCodePoint(0x4e00 + i)).join("");
    const r = await pdfOf(template({ title: `Δωρεά ${hanzi} ${hanzi}` }));
    expect(r.font).toBe("noto-sans");
    expect(r.replaced).toBe(60);
    expect(r.unprintable).toHaveLength(20);
    expect(new Set(r.unprintable).size).toBe(20);
    expect(r.unprintable[0]).toBe("一");
  });

  it("names the characters it replaced in the standard fonts too (a form that is only Chinese)", async () => {
    const r = await pdfOf(template({ title: "你好 deed" }));
    expect(r.font).toBe("standard");
    expect(r.replaced).toBe(2);
    expect(r.unprintable).toEqual(["你", "好"]);
  });

  it("chooses the font from the donor's form only: Greek in a staff-only section changes nothing", async () => {
    const r = await pdfOf(
      template({}, [{ id: "n", type: "text", text: "Σημείωση για το προσωπικό" }]),
    );
    expect(r.font).toBe("standard");
    expect(r.replaced).toBe(0);
  });

  it("draws a merge value in another script the same way", async () => {
    const r = await pdfOf(template(), { "organization.name": "Историческое общество" });
    expect(r.font).toBe("noto-sans");
    expect(r.replaced).toBe(0);
  });
});

describe("S-164 (3): the bundled fonts are checked against FONTS.json", () => {
  it("reads every listed font file, each matching its SHA-256", () => {
    for (const subset of ["latin", "latin-ext", "greek", "cyrillic", "vietnamese"]) {
      for (const weight of [400, 700] as const) {
        expect(notoFile(subset, weight).byteLength, `${subset} ${String(weight)}`).toBeGreaterThan(
          1000,
        );
      }
    }
  });

  it("refuses a changed font file and one FONTS.json doesn't list", () => {
    const name = "noto-sans-latin-400-normal.woff";
    const bytes = notoFile("latin", 400);
    expect(fontMatches(name, bytes)).toBe(true);
    const changed = new Uint8Array(bytes);
    changed[changed.length - 1] = (changed[changed.length - 1] ?? 0) ^ 1;
    expect(fontMatches(name, changed)).toBe(false);
    expect(fontMatches("noto-sans-greek-400-normal.woff", bytes)).toBe(false);
    expect(fontMatches("noto-sans-devanagari-400-normal.woff", bytes)).toBe(false);
    expect(() => notoFile("devanagari", 400)).toThrow();
  });
});
