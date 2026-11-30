// A donor's filled-in deed form (T-067a, D-150): answers checked against
// the template version shown (only what the donor sees, required ones
// answered), drawn and typed signatures, the SVG drawn from numbers only,
// and the digest of what was signed. The form is the standard deed starter;
// every answer is invented.
import { describe, expect, it } from "vitest";
import { STARTER_DEED_TEMPLATES } from "./deed-starters.js";
import {
  canonicalJson,
  deedSubmissionDigest,
  signatureSvg,
  validateDeedAnswers,
  type DrawnSignature,
} from "./deed-submissions.js";
import { validateDeedTemplate, type DeedTemplate } from "./deed-templates.js";
import type { Validated } from "./issues.js";
import type { JsonValue } from "./plain-data.js";

const standard = (() => {
  const starter = STARTER_DEED_TEMPLATES.find((s) => s.key === "standard-deed");
  const checked = validateDeedTemplate(starter?.template);
  if (!checked.ok) throw new Error("fixture");
  return checked.value;
})();

const drawn: DrawnSignature = {
  kind: "drawn",
  width: 600,
  height: 200,
  strokes: [
    [10, 100, 40, 80, 90, 120],
    [200, 50, 210, 60],
  ],
};

/** The answers with `over` applied; a key set to undefined is left out (as JSON would). */
function answers(over: Record<string, unknown> = {}): Record<string, JsonValue> {
  const all: Record<string, unknown> = {
    "donor-name": "Invented Ada Example",
    "donor-address": "1 Invented Lane\nDickinson, TX 77539",
    "donor-email": "ada@example.org",
    items: [{ description: "Invented family letters", quantity: "40" }],
    restriction: "none",
    disposal: "return",
    ownership: true,
    "electronic-signature-consent": true,
    "donor-signature": drawn,
    ...over,
  };
  return Object.fromEntries(Object.entries(all).filter(([, v]) => v !== undefined)) as Record<
    string,
    JsonValue
  >;
}

const codes = (r: Validated<unknown>): string[] =>
  r.ok ? [] : r.issues.map((i) => `${i.path.join(".")}:${i.code}`);
const check = (over: Record<string, unknown> = {}, template: DeedTemplate = standard) =>
  validateDeedAnswers(template, answers(over));

describe("validateDeedAnswers (T-067a, D-150)", () => {
  it("accepts a whole form and returns a copy", () => {
    const input = answers();
    const result = validateDeedAnswers(standard, input);
    if (!result.ok) throw new Error(JSON.stringify(result.issues));
    expect(result.value).toEqual(input);
    expect(result.value).not.toBe(input);
  });

  it("needs every required question the donor sees, and required agreements ticked", () => {
    expect(codes(check({ "donor-name": undefined }))).toEqual(["donor-name:required"]);
    expect(codes(check({ "donor-name": "" }))).toEqual(["donor-name:required"]);
    expect(codes(check({ "electronic-signature-consent": false }))).toEqual([
      "electronic-signature-consent:required",
    ]);
    expect(codes(check({ "donor-signature": undefined }))).toEqual(["donor-signature:required"]);
    // Optional ones may be left out.
    expect(codes(check({ "donor-email": undefined, "second-donor-signature": undefined }))).toEqual(
      [],
    );
  });

  it("refuses answers to anything the donor doesn't see: staff-only, the receiving signature, hidden questions, unknown keys", () => {
    expect(codes(check({ "accession-number": "2026.001" }))).toEqual([
      "accession-number:hidden_block",
    ]);
    expect(codes(check({ acceptance: { kind: "typed", name: "Invented Clerk" } }))).toEqual([
      "acceptance:hidden_block",
    ]);
    expect(codes(check({ "closed-until-date": "2040-01-01" }))).toEqual([
      "closed-until-date:hidden_block",
    ]);
    expect(codes(check({ __unknown: 1 }))).toEqual(["__unknown:unknown_block"]);
    expect(codes(check({ gift: "I agree" }))).toEqual(["gift:not_a_question"]);
  });

  it("follows conditions: a shown question becomes required", () => {
    expect(codes(check({ restriction: "closed-until" }))).toEqual(["closed-until-date:required"]);
    expect(
      codes(check({ restriction: "closed-until", "closed-until-date": "2040-01-01" })),
    ).toEqual([]);
    expect(
      codes(check({ restriction: "closed-until", "closed-until-date": "2026-02-30" })),
    ).toEqual(["closed-until-date:invalid_date"]);
    expect(codes(check({ restriction: "later" }))).toEqual(["restriction:not_a_choice"]);
  });

  it("checks each kind of answer", () => {
    expect(codes(check({ "donor-email": "not an email" }))).toEqual(["donor-email:invalid_email"]);
    expect(codes(check({ "donor-phone": "call me" }))).toEqual(["donor-phone:invalid_phone"]);
    expect(codes(check({ "donor-phone": "+1 (409) 555-0100" }))).toEqual([]);
    expect(codes(check({ "donor-name": "Two\nlines" }))).toEqual(["donor-name:invalid_text"]);
    expect(codes(check({ items: [{ quantity: "3" }] }))).toEqual(["items.0.description:required"]);
    expect(codes(check({ items: [{ description: "x", owner: "y" }] }))).toEqual([
      "items.0.owner:unknown_column",
    ]);
    expect(
      codes(check({ items: Array.from({ length: 201 }, () => ({ description: "x" })) })),
    ).toEqual(["items:invalid_rows"]);
    expect(codes(check({ photos: ["not-an-id"] }))).toEqual(["photos:invalid_files"]);
    expect(codes(check({ ownership: "yes" }))).toEqual(["ownership:invalid_agreement"]);
  });

  it("takes typed or drawn signatures within bounds, never taps alone", () => {
    expect(
      codes(check({ "donor-signature": { kind: "typed", name: "Invented Ada Example" } })),
    ).toEqual([]);
    for (const [name, signature, code] of [
      ["outside its box", { ...drawn, strokes: [[10, 10, 700, 10]] }, "invalid_signature"],
      ["not whole numbers", { ...drawn, strokes: [[10.5, 10, 20, 10]] }, "invalid_signature"],
      ["an odd stroke", { ...drawn, strokes: [[10, 10, 20]] }, "invalid_signature"],
      [
        "taps only",
        {
          ...drawn,
          strokes: [
            [10, 10],
            [20, 20],
          ],
        },
        "empty_signature",
      ],
      [
        "too many strokes",
        { ...drawn, strokes: Array.from({ length: 65 }, () => [1, 1, 2, 2]) },
        "invalid_signature",
      ],
      ["a tiny box", { ...drawn, width: 10 }, "invalid_signature"],
      ["extra keys", { ...drawn, image: "data:image/png;base64,AAAA" }, "invalid_signature"],
      [
        "a typed one with markup keys",
        { kind: "typed", name: "x", font: "y" },
        "invalid_signature",
      ],
    ] as const) {
      expect([name, codes(check({ "donor-signature": signature }))]).toEqual([
        name,
        [`donor-signature:${code}`],
      ]);
    }
  });

  // Review (W11): an optional question took "", [] or null whatever its
  // kind, and the wrong-typed value was stored and digested.
  it("takes only a question's own kind of empty answer", () => {
    expect(codes(check({ "donor-email": "", photos: [], "donor-phone": null }))).toEqual([]);
    expect(
      codes(
        check({
          "donor-email": [],
          "second-donor-signature": "",
          photos: "",
          provenance: [],
        }),
      ),
    ).toEqual([
      "donor-email:invalid_email",
      "provenance:invalid_text",
      "photos:invalid_files",
      "second-donor-signature:invalid_signature",
    ]);
    expect(codes(check({ ownership: "" }))).toEqual(["ownership:invalid_agreement"]);
  });

  // Review (W11): text of invisible characters alone passed as an answer.
  it("refuses a name or a signature of invisible characters, and line separators in one line", () => {
    for (const blank of ["\u00ad", "\u3164", "\u2800", " \u00a0\u00ad "]) {
      expect([blank, codes(check({ "donor-name": blank }))]).toEqual([
        blank,
        ["donor-name:invalid_text"],
      ]);
      expect([blank, codes(check({ "donor-signature": { kind: "typed", name: blank } }))]).toEqual([
        blank,
        ["donor-signature.name:invalid_text"],
      ]);
    }
    expect(codes(check({ "donor-name": "Ada\u2028Example" }))).toEqual(["donor-name:invalid_text"]);
  });

  // Review (W11): a typed name was taken where the template doesn't offer one.
  it("takes a typed signature only where the block offers it", () => {
    const drawOnly = structuredClone(standard) as unknown as {
      sections: { blocks: { id: string; allowTyped?: boolean }[] }[];
    };
    for (const section of drawOnly.sections)
      for (const block of section.blocks)
        if (block.id === "donor-signature") block.allowTyped = false;
    const template = drawOnly as unknown as DeedTemplate;
    expect(
      codes(
        check({ "donor-signature": { kind: "typed", name: "Invented Ada Example" } }, template),
      ),
    ).toEqual(["donor-signature:invalid_signature"]);
    expect(codes(check({}, template))).toEqual([]);
  });

  // Review (W11): [[10, 10, 10, 10]] counted as a drawn line.
  it("refuses a drawn signature that never moves", () => {
    expect(codes(check({ "donor-signature": { ...drawn, strokes: [[10, 10, 10, 10]] } }))).toEqual([
      "donor-signature:empty_signature",
    ]);
  });

  // Review (W11): two full signatures were past the reader's value limit.
  it("takes two drawn signatures at the limit of points", () => {
    const full: DrawnSignature = {
      ...drawn,
      strokes: Array.from({ length: 5 }, () =>
        Array.from({ length: 4_000 }, (_, i) => (i % 2 === 0 ? (i / 2) % 600 : 100)),
      ),
    };
    expect(codes(check({ "donor-signature": full, "second-donor-signature": full }))).toEqual([]);
  });

  // Review (W11): answers were looked up through the prototype, so a block
  // called "constructor" always had an "answer" (a function).
  it("looks answers up by their own keys only", () => {
    const odd = structuredClone(standard) as unknown as {
      sections: { blocks: Record<string, unknown>[] }[];
    };
    odd.sections[0]?.blocks.push({
      id: "valueof",
      type: "shortAnswer",
      label: "Anything else?",
    });
    // (IDs are lowercase, so no real prototype name but "constructor" fits, and
    // templates now refuse that one; this checks the lookup itself.)
    const template = odd as unknown as DeedTemplate;
    expect(codes(check({}, template))).toEqual([]);
    const spoofed = structuredClone(standard) as unknown as {
      sections: { blocks: Record<string, unknown>[] }[];
    };
    spoofed.sections[0]?.blocks.push({
      id: "constructor",
      type: "shortAnswer",
      label: "Anything else?",
    });
    expect(codes(check({}, spoofed as unknown as DeedTemplate))).toEqual([]);
  });

  it("takes a US phone number with +1 only", () => {
    const us = structuredClone(standard) as unknown as {
      sections: { blocks: Record<string, unknown>[] }[];
    };
    for (const block of us.sections[0]?.blocks ?? [])
      if (block.id === "donor-phone") block.phoneFormat = "us";
    const template = us as unknown as DeedTemplate;
    expect(codes(check({ "donor-phone": "+1 (281) 555-0100" }, template))).toEqual([]);
    expect(codes(check({ "donor-phone": "281-555-0100" }, template))).toEqual([]);
    expect(codes(check({ "donor-phone": "+2 345 678 901" }, template))).toEqual([
      "donor-phone:invalid_phone",
    ]);
  });

  it("never throws on hostile input", () => {
    for (const value of [
      null,
      [],
      "x",
      new Proxy(
        {},
        {
          ownKeys: () => {
            throw new Error("x");
          },
        },
      ),
    ]) {
      expect(() => validateDeedAnswers(standard, value)).not.toThrow();
      expect(validateDeedAnswers(standard, value).ok).toBe(false);
    }
  });
});

describe("signatures and the digest (T-067a, D-150)", () => {
  it("draws a signature as SVG from its numbers only", () => {
    expect(
      signatureSvg({
        kind: "drawn",
        width: 300,
        height: 100,
        strokes: [
          [1, 2, 3, 4],
          [5, 6, 7, 8],
        ],
      }),
    ).toBe(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 100" width="300" height="100"><path d="M1 2 L3 4 M5 6 L7 8" fill="none" stroke="#111111" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    );
  });

  it("writes the same canonical JSON for the same data, in any key order", () => {
    expect(canonicalJson({ b: 1, a: [{ d: 2, c: "x" }] })).toBe('{"a":[{"c":"x","d":2}],"b":1}');
    expect(canonicalJson({ a: 1, b: 2 })).toBe(canonicalJson({ b: 2, a: 1 }));
    expect(() => canonicalJson({ a: Number.NaN })).toThrow(RangeError);
  });

  // Review (W11): values with no JSON form shared a text, so two contents could share a digest.
  it("refuses to write what JSON can't hold, instead of writing something else", () => {
    expect(() => canonicalJson({ at: new Date(0) })).toThrow(RangeError);
    expect(() => canonicalJson(new Map([["a", 1]]))).toThrow(RangeError);
    expect(() => canonicalJson([undefined])).toThrow(RangeError);
    // eslint-disable-next-line no-sparse-arrays -- a hole is the case
    expect(() => canonicalJson([1, , 2])).toThrow(RangeError);
    expect(() => canonicalJson(10n)).toThrow(RangeError);
    expect(canonicalJson({ a: undefined, b: null, c: -0 })).toBe('{"b":null,"c":0}');
  });

  it("digests exactly what was signed: any change to the wording, answers, consent or time changes it", () => {
    const content = {
      organizationId: "00000000-0000-4000-8000-00000000000a",
      templateId: "00000000-0000-4000-8000-0000000000f1",
      templateVersion: 2,
      template: standard,
      merged: { "organization.name": "Invented Historical Society" },
      answers: answers(),
      consentText: "I agree to sign this form electronically.",
      signedAt: "2026-11-30T10:00:00Z",
    } as const;
    const digest = deedSubmissionDigest(content);
    expect(digest).toMatch(/^[0-9a-f]{64}$/);
    expect(deedSubmissionDigest({ ...content, answers: { ...answers() } })).toBe(digest);
    for (const changed of [
      { ...content, templateVersion: 3 },
      { ...content, answers: answers({ restriction: "staff-and-researchers" }) },
      { ...content, consentText: "I agree." },
      { ...content, signedAt: "2026-11-30T10:00:01Z" },
      { ...content, merged: { "organization.name": "Another Society" } },
      { ...content, template: { ...standard, title: "Changed" } },
    ]) {
      expect(deedSubmissionDigest(changed)).not.toBe(digest);
    }
  });
});
