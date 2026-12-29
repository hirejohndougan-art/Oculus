// Forms on a site's pages and what visitors send (T-088h1, D-173): each
// kind's fixed fields, answers checked and tidied, every problem by field,
// nothing but plain text kept. Every name and address here is invented.
import { describe, expect, it } from "vitest";
import {
  FORM_FIELDS,
  FORM_KINDS,
  MAX_FORM_ANSWERS_CHARS,
  isFormKind,
  validateFormAnswers,
} from "./site-forms.js";
import { validateSiteHeaderFooter } from "./site-header-footer.js";
import { pageForm, validateSitePages } from "./site-pages.js";
import { newRecordId } from "./record-id.js";

const problems = (kind: unknown, answers: unknown) => {
  const result = validateFormAnswers(kind, answers);
  return result.ok ? [] : result.issues.map((i) => `${i.path.join(".")}:${i.code}`);
};

const CONTACT = { name: "Invented Visitor", email: "visitor@example.org", message: "Hello." };

describe("form kinds and their fields", () => {
  it("are three, each asking for a name and an email address first", () => {
    expect(FORM_KINDS).toEqual(["contact", "research_request", "donation_offer"]);
    for (const kind of FORM_KINDS) {
      const fields = FORM_FIELDS[kind];
      expect(fields.slice(0, 2).map((f) => [f.key, f.required])).toEqual([
        ["name", true],
        ["email", true],
      ]);
      expect(new Set(fields.map((f) => f.key)).size).toBe(fields.length);
      expect(Object.isFrozen(fields)).toBe(true);
    }
    expect(isFormKind("contact")).toBe(true);
    expect(isFormKind("survey")).toBe(false);
    expect(isFormKind(undefined)).toBe(false);
  });
});

describe("a visitor's answers", () => {
  it("are kept trimmed and in NFC, empty optional fields left out", () => {
    const result = validateFormAnswers("contact", {
      name: "  Inés Invented ",
      email: " visitor@example.org ",
      phone: "",
      message: "Line one.  \r\nLine two.\r\n\r\n\r\n\r\nLast.\n",
    });
    expect(result).toEqual({
      ok: true,
      value: {
        name: "Inés Invented",
        email: "visitor@example.org",
        message: "Line one.\nLine two.\n\nLast.",
      },
    });
    expect(result.ok && Object.isFrozen(result.value)).toBe(true);
  });

  it("need every required field, and only the kind's own", () => {
    expect(problems("contact", {})).toEqual([
      "name:required",
      "email:required",
      "message:required",
    ]);
    expect(problems("contact", { ...CONTACT, topic: "x", website: "" })).toEqual([
      "topic:unknown_field",
      "website:unknown_field",
    ]);
    expect(
      problems("research_request", {
        ...CONTACT,
        message: undefined,
        topic: "Mills",
        details: "?",
      }),
    ).toEqual(["message:unknown_field"]);
    expect(
      problems("donation_offer", { name: "A", email: "a@example.org", items: "Letters." }),
    ).toEqual([]);
    expect(problems("survey", CONTACT)).toEqual(["kind:unknown_form"]);
    expect(problems("contact", "name=x")).toEqual([":not_an_object"]);
    expect(problems("contact", ["x"])).toEqual([":not_an_object"]);
  });

  it("refuse markup-free but broken text: line breaks in one-line fields, controls, lone surrogates", () => {
    expect(problems("contact", { ...CONTACT, name: "Two\nlines" })).toEqual(["name:invalid_text"]);
    expect(problems("contact", { ...CONTACT, name: "Tab\there" })).toEqual(["name:invalid_text"]);
    expect(problems("contact", { ...CONTACT, message: "Bell\u0007" })).toEqual([
      "message:invalid_text",
    ]);
    expect(problems("contact", { ...CONTACT, message: "Right‮to left" })).toEqual([
      "message:invalid_text",
    ]);
    expect(problems("contact", { ...CONTACT, message: "Half \ud800 a pair" })).toEqual([
      "message:invalid_text",
    ]);
    expect(problems("contact", { ...CONTACT, message: 42 })).toEqual(["message:not_text"]);
    // Tabs inside a message are kept; markup is only text.
    const kept = validateFormAnswers("contact", { ...CONTACT, message: "a\tb <b>c</b>" });
    expect(kept.ok && kept.value.message).toBe("a\tb <b>c</b>");
  });

  it("keep an emoji's joiners and drop what no one can see, but refuse a direction override (S-1744)", () => {
    const sent = (over: Record<string, string>) => {
      const r = validateFormAnswers("contact", { ...CONTACT, ...over });
      return r.ok ? r.value : r.issues.map((i) => `${i.path.join(".")}:${i.code}`);
    };
    const shrug = "\u{1f937}\u200d\u2640\ufe0f";
    const scotland = "\u{1f3f4}\u{e0067}\u{e0062}\u{e0073}\u{e0063}\u{e0074}\u{e007f}";
    const persian = "\u0645\u06cc\u200c\u062e\u0648\u0627\u0647\u0645";
    expect(sent({ message: `Not sure ${shrug} ${scotland} ${persian}` })).toMatchObject({
      message: `Not sure ${shrug} ${scotland} ${persian}`,
    });
    // Pasted from a web page or a document: gone, and nothing refused.
    expect(
      sent({ name: "\ufeffAda Exam\u00adple", message: "Two\u200b words\u2060\u200e" }),
    ).toMatchObject({ name: "Ada Example", message: "Two words" });
    // A phone's contacts put marks around the number.
    expect(sent({ phone: "\u202a+1 (555) 010-0199\u202c" })).toMatchObject({
      phone: "+1 (555) 010-0199",
    });
    expect(sent({ email: "ada\u200b@example.org" })).toMatchObject({ email: "ada@example.org" });
    expect(sent({ message: "\u200b\ufeff" })).toEqual(["message:required"]);
    expect(sent({ message: "a\u202eb" })).toEqual(["message:invalid_text"]);
    expect(sent({ name: "a\u2066b" })).toEqual(["name:invalid_text"]);
    // What is kept passes again when it is read.
    const kept = validateFormAnswers("contact", { ...CONTACT, message: `${shrug}\u200b!` });
    expect(kept.ok && validateFormAnswers("contact", kept.value)).toEqual(kept);
  });

  it("check emails, phone numbers and lengths", () => {
    for (const email of [
      "visitor",
      "visitor@",
      "@example.org",
      "a b@example.org",
      "a@b",
      "a@-b.org",
    ]) {
      expect([email, problems("contact", { ...CONTACT, email })]).toEqual([
        email,
        ["email:invalid_email"],
      ]);
    }
    expect(problems("contact", { ...CONTACT, email: "first.last+tag@mail.example.co.uk" })).toEqual(
      [],
    );
    expect(problems("contact", { ...CONTACT, phone: "+1 (555) 010-0199" })).toEqual([]);
    expect(problems("contact", { ...CONTACT, phone: "call me" })).toEqual(["phone:invalid_phone"]);
    expect(problems("contact", { ...CONTACT, name: "x".repeat(201) })).toEqual(["name:too_long"]);
    // Characters, not UTF-16 units.
    expect(problems("contact", { ...CONTACT, name: "\u{1f4dc}".repeat(200) })).toEqual([]);
    expect(
      problems("contact", { ...CONTACT, message: "x".repeat(MAX_FORM_ANSWERS_CHARS) }),
    ).toEqual([":too_long"]);
  });

  it("never throw", () => {
    const hostile = new Proxy(
      {},
      {
        ownKeys() {
          throw new Error("no");
        },
      },
    );
    expect(problems("contact", hostile)).toEqual([":unreadable"]);
  });
});

describe("form blocks on pages", () => {
  const page = (blocks: unknown[]) => ({
    pages: [{ id: newRecordId(), title: "Contact", address: "/contact", blocks }],
  });

  it("hold a kind and an optional plain introduction, one form a page", () => {
    const result = validateSitePages(
      page([
        { type: "heading", level: 2, text: "Write" },
        { type: "form", kind: "contact", intro: "We reply." },
      ]),
    );
    expect(result.ok).toBe(true);
    const first = result.ok ? result.value.pages[0] : undefined;
    expect(first === undefined ? undefined : pageForm(first)).toEqual({
      type: "form",
      kind: "contact",
      intro: "We reply.",
    });
    const codes = (blocks: unknown[]) => {
      const r = validateSitePages(page(blocks));
      return r.ok ? [] : r.issues.map((i) => i.code);
    };
    expect(codes([{ type: "form", kind: "survey" }])).toEqual(["unknown_form"]);
    expect(codes([{ type: "form", kind: "contact", fields: [] }])).toEqual(["unknown_key"]);
    expect(codes([{ type: "form", kind: "contact", intro: "x".repeat(1001) }])).toEqual([
      "too_long",
    ]);
    expect(
      codes([
        { type: "form", kind: "contact" },
        { type: "form", kind: "donation_offer" },
      ]),
    ).toEqual(["one_form"]);
  });

  it("never go in a header or footer", () => {
    const result = validateSiteHeaderFooter({
      header: { blocks: [{ type: "form", kind: "contact" }] },
      footer: { blocks: [] },
    });
    expect(result.ok ? [] : result.issues.map((i) => i.code)).toEqual(["not_here"]);
  });
});
