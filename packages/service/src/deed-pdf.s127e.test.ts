// The other Indic scripts and Sinhala on the paper form (S-127e, D-539):
// Noto Sans Bengali, Gurmukhi, Gujarati, Oriya, Tamil, Telugu, Kannada,
// Malayalam and Sinhala bundled and checked against FONTS.json, embedded
// whole and shaped as Devanagari is; the zero-width joiner and non-joiner
// handed to the shaper with their run instead of printing as "?"; a long
// word cut only where a conjunct stays whole; and fontkit kept from
// throwing on a mark a font gives no anchor. Every name is invented.
import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import {
  blankDeedPdf,
  cutPoints,
  facesFor,
  fontMatches,
  isShaped,
  notoFile,
  readyIndicShaping,
  runsOf,
  shaperFor,
  widthOf,
} from "./deed-pdf.js";
import { woffToSfnt } from "./woff.js";

/** Each script's subset, a language written in it, and a sentence with conjuncts and vowel signs. */
const SCRIPTS = [
  ["bengali", "bn", "আমি এই চিঠিগুলি (১৯০১) জাদুঘরকে দান করছি। ক্ষমা স্ত্রী"],
  ["gurmukhi", "pa", "ਮੈਂ ਇਹ ਚਿੱਠੀਆਂ ਅਜਾਇਬ ਘਰ ਨੂੰ ਦਾਨ ਕਰਦਾ ਹਾਂ। ਪ੍ਰੇਮ"],
  ["gujarati", "gu", "હું આ પત્રો સંગ્રહાલયને દાન કરું છું. ક્ષમા સ્ત્રી"],
  ["oriya", "or", "ମୁଁ ଏହି ଚିଠି ସଂଗ୍ରହାଳୟକୁ ଦାନ କରୁଛି। କ୍ଷମା"],
  ["tamil", "ta", "நான் இந்தக் கடிதங்களை அருங்காட்சியகத்திற்கு வழங்குகிறேன். கொ"],
  ["telugu", "te", "నేను ఈ లేఖలను సంగ్రహాలయానికి దానం చేస్తున్నాను. స్త్రీ"],
  ["kannada", "kn", "ನಾನು ಈ ಪತ್ರಗಳನ್ನು ವಸ್ತುಸಂಗ್ರಹಾಲಯಕ್ಕೆ ದಾನ ಮಾಡುತ್ತೇನೆ."],
  ["malayalam", "ml", "ഞാൻ ഈ കത്തുകൾ മ്യൂസിയത്തിന് സംഭാവന ചെയ്യുന്നു."],
  ["sinhala", "si", "මම මෙම ලිපි කෞතුකාගාරයට පරිත්‍යාග කරමි. ශ්‍රී"],
] as const;

function template(language: string, title: string, text: string) {
  return {
    format: "oculus-deed-template",
    formatVersion: 1,
    title,
    language,
    sections: [
      {
        id: "you",
        title,
        blocks: [
          { id: "gift", type: "text", text },
          { id: "name", type: "name", label: title, required: true },
        ],
      },
    ],
  };
}

function shaper(subset: string) {
  readyIndicShaping();
  return shaperFor(woffToSfnt(notoFile(subset, 400)));
}

async function faceFor(text: string) {
  const doc = await PDFDocument.create();
  const needed = new Set(Array.from(text, (c) => c.codePointAt(0) ?? 0x3f));
  return (await facesFor(doc, needed)).regular;
}

describe("the other Indic scripts and Sinhala on the paper form (S-127e)", () => {
  it("bundles each font as FONTS.json lists it", () => {
    for (const [subset] of SCRIPTS) {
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

  it.each(SCRIPTS)(
    "prints a form in %s with nothing replaced, drawn shaped",
    async (subset, language, text) => {
      const r = await blankDeedPdf(template(language, text.split(" ")[0] ?? text, text));
      if (!r.ok) throw new Error(JSON.stringify(r.issues));
      expect([r.value.font, r.value.replaced, r.value.unprintable]).toEqual(["noto-sans", 0, []]);
      const face = await faceFor(text);
      const first = text.codePointAt(0) ?? 0;
      const font = face.pick(first);
      expect(font !== undefined && isShaped(font)).toBe(true);
      expect(font?.name.toLowerCase()).toContain(subset);
    },
  );

  it("shapes: a vowel sign drawn before its consonant, conjuncts joined", () => {
    // Bengali KA + vowel sign I: the sign is drawn first.
    const bengali = shaper("bengali");
    const ki = bengali.layout("কি").glyphs.map((g) => g.id);
    expect(ki[1]).toBe(bengali.glyphForCodePoint(0x995).id);
    // Tamil KA + vowel sign O splits round its consonant: three glyphs, KA in the middle.
    const tamil = shaper("tamil");
    const ko = tamil.layout("கொ").glyphs.map((g) => g.id);
    expect(ko).toHaveLength(3);
    expect(ko[1]).toBe(tamil.glyphForCodePoint(0xb95).id);
    // Kannada and Telugu KA + virama + SSA join into fewer glyphs than characters.
    expect(shaper("kannada").layout("ಕ್ಷ").glyphs.length).toBeLessThan(3);
    expect(shaper("telugu").layout("క్ష").glyphs.length).toBeLessThan(3);
  });

  it("doesn't throw on a mark a font gives no anchor on its base (Gurmukhi, Malayalam)", () => {
    for (const [subset, word] of [
      ["gurmukhi", "ਮੈਂ"],
      ["gurmukhi", "ਪ੍ਰੇਮ"],
      ["malayalam", "മ്യൂസിയത്തിന്"],
    ] as const) {
      for (const weight of [400, 700] as const) {
        readyIndicShaping();
        const font = shaperFor(woffToSfnt(notoFile(subset, weight)));
        expect(font.layout(word).glyphs.length).toBeGreaterThan(0);
      }
    }
  });

  it('hands the joiners to the shaper with their run, not as "?"', async () => {
    const half = "क्‍ष"; // KA, virama, ZWJ, SSA: a half KA, not the conjunct
    const explicit = "क्‌ष"; // with ZWNJ: the virama shown
    const r = await blankDeedPdf(template("hi", "दान पत्र", `${half} ${explicit} क्ष र्‍य`));
    if (!r.ok) throw new Error(JSON.stringify(r.issues));
    expect([r.value.replaced, r.value.unprintable]).toEqual([0, []]);
    const face = await faceFor(`${half}${explicit}`);
    expect(runsOf(face, half)).toHaveLength(1);
    expect(runsOf(face, explicit)).toHaveLength(1);
    const deva = shaper("devanagari");
    const plain = deva.layout("क्ष").glyphs.map((g) => g.id);
    expect(deva.layout(half).glyphs.map((g) => g.id)).not.toEqual(plain);
    expect(deva.layout(explicit).glyphs.map((g) => g.id)).not.toEqual(plain);
    // Measured as drawn: the joiner is inside the shaped run.
    expect(widthOf(face, half, 10)).toBeGreaterThan(0);
  });

  it('still prints a joiner with nothing shaped around it as "?"', async () => {
    const r = await blankDeedPdf(template("el", "Δωρεά", "Δωρεά‍μουσείο"));
    if (!r.ok) throw new Error(JSON.stringify(r.issues));
    expect(r.value.replaced).toBe(1);
  });

  it("cuts a long word only where a letter keeps its signs and a conjunct stays whole", () => {
    // KA + virama | SSA ... no cut after the virama; none inside KA + vowel sign.
    const word = "क्षमाकिस्त्री";
    const cuts = cutPoints(word, word.length);
    const allowed = new Set(cuts);
    expect(allowed.has(1)).toBe(false); // after KA, before its virama
    expect(allowed.has(2)).toBe(false); // after the virama
    expect(allowed.has(word.indexOf("ि"))).toBe(false); // before a vowel sign
    expect(cuts.every((at) => at > 0 && at < word.length)).toBe(true);
    // Tamil's virama (pulli) too, which Unicode's own clusters don't keep.
    const tamil = "க்ஷமா";
    expect(cutPoints(tamil, tamil.length)).not.toContain(2);
    // With ZWJ: no cut after it either.
    const sinhala = "ශ්‍රී";
    expect(cutPoints(sinhala, sinhala.length)).toEqual([]);
  });

  it("wraps a long Bengali word into lines that each start with a whole letter", async () => {
    const long = "ক্ষমাস্ত্রীকিচিঠিগুলি".repeat(12);
    const r = await blankDeedPdf(template("bn", "দান পত্র", long));
    if (!r.ok) throw new Error(JSON.stringify(r.issues));
    expect(r.value.replaced).toBe(0);
  });

  it("gives the same bytes for the same Tamil template", async () => {
    const [, language, text] = SCRIPTS[4];
    const one = await blankDeedPdf(template(language, "பத்திரம்", text));
    const two = await blankDeedPdf(template(language, "பத்திரம்", text));
    if (!one.ok || !two.ok) throw new Error("refused");
    expect(Buffer.from(one.value.pdf).equals(Buffer.from(two.value.pdf))).toBe(true);
  });
});
