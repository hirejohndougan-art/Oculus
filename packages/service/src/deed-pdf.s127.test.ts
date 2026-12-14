// The paper deed form in more scripts (S-127a, D-536): Noto Sans Hebrew and
// Noto Sans Thai bundled beside Noto Sans, checked against FONTS.json; a
// line with Hebrew drawn in visual order by the Unicode Bidirectional
// Algorithm, right to left in a template written in Hebrew; and a line with
// no right-to-left letter in a left-to-right form drawn exactly as before.
// Every name is invented.
import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import {
  blankDeedPdf,
  directionOf,
  facesFor,
  fontMatches,
  notoFile,
  runsOf,
  visualRuns,
} from "./deed-pdf.js";

function template(language: string, title: string, text: string) {
  return {
    format: "oculus-deed-template",
    formatVersion: 1,
    title,
    language,
    sections: [
      {
        id: "you",
        title: "About you",
        blocks: [
          { id: "gift", type: "text", text },
          { id: "name", type: "name", label: "Your name", required: true },
        ],
      },
    ],
  };
}

async function faceFor(text: string) {
  const doc = await PDFDocument.create();
  const needed = new Set(Array.from(text, (c) => c.codePointAt(0) ?? 0x3f));
  return (await facesFor(doc, needed)).regular;
}

describe("Hebrew and Thai on the paper form (S-127a)", () => {
  it("bundles the fonts as FONTS.json lists them", () => {
    for (const subset of ["hebrew", "thai"]) {
      for (const weight of [400, 700] as const) {
        expect(
          fontMatches(
            `noto-sans-${subset}-${String(weight)}-normal.woff`,
            notoFile(subset, weight),
          ),
        ).toBe(true);
      }
    }
  });

  it("prints Hebrew and Thai with no character replaced", async () => {
    for (const [language, title, text] of [
      ["he", "שטר מתנה", "אני נותן את החומרים האלה (מכתבים, 1901) למוזיאון."],
      ["th", "หนังสือมอบของขวัญ", "ข้าพเจ้าขอมอบเอกสารเหล่านี้ให้แก่พิพิธภัณฑ์ น้ำ ผู้ใหญ่"],
    ]) {
      const r = await blankDeedPdf(template(language ?? "", title ?? "", text ?? ""));
      if (!r.ok) throw new Error(JSON.stringify(r.issues));
      expect([r.value.font, r.value.replaced, r.value.unprintable]).toEqual(["noto-sans", 0, []]);
    }
  });

  it("knows which languages are written right to left", () => {
    expect(directionOf("he")).toBe("rtl");
    expect(directionOf("ar-EG")).toBe("rtl");
    expect(directionOf("yi")).toBe("rtl");
    expect(directionOf("en-US")).toBe("ltr");
    expect(directionOf("th")).toBe("ltr");
  });

  it("orders a left-to-right line with Hebrew words in it as it is read", async () => {
    const line = "By Ruth: שלום עולם, then English.";
    const face = await faceFor(line);
    const runs = visualRuns(face, line, "ltr").map((r) => r.text);
    // Left to right on the page: the second Hebrew word first (each Hebrew
    // run given in reading order: fontkit lays it out right to left).
    expect(runs.join("|")).toBe("By Ruth: |עולם| |שלום|, then English.");
  });

  it("orders a right-to-left line with English and numbers in it, brackets mirrored", async () => {
    const line = "אני נותן (מכתבים, 1901) Invented Society";
    const face = await faceFor(line);
    const runs = visualRuns(face, line, "rtl").map((r) => r.text);
    // Left to right on the page: the English (its own level) first, the
    // brackets turned round, the number left to right.
    expect(runs.join("|")).toBe("Invented Society| (|1901| ,|מכתבים|) |נותן| |אני");
  });

  it("draws a line with no right-to-left letter in a left-to-right form as before", async () => {
    const line = "Ωmega and Ж together";
    const face = await faceFor(line);
    expect(visualRuns(face, line, "ltr")).toEqual(runsOf(face, line));
  });
});
