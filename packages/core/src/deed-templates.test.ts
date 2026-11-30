// Deed of gift templates (T-069a, D-139; docs/DEED_TEMPLATES.md): the shape
// any draft must have, and the checks before approval. The wording is from
// the brief's starter clauses; every name is invented.
import { describe, expect, it } from "vitest";
import {
  deedApprovalProblems,
  deedLinksIn,
  mergeFieldsIn,
  validateDeedTemplate,
  type DeedTemplate,
} from "./deed-templates.js";
import type { Validated } from "./issues.js";

type Json = Record<string, unknown>;

/** A small template that passes the approval checks. */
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
          {
            id: "donor-email",
            type: "email",
            label: "Email",
            required: false,
            linkTo: "donor.email",
          },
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
            columns: ["description", "quantity", "date", "condition"],
            linkTo: "accession.materials",
          },
          {
            id: "gift",
            type: "text",
            text: "I, {{donor.name}}, give to {{organization.name}} all my rights, title and interest in the materials described above.",
          },
          {
            id: "restriction",
            type: "singleChoice",
            label: "Restrictions",
            required: true,
            clause: "restrictions",
            linkTo: "accession.restriction",
            options: [
              { id: "none", label: "No restrictions" },
              { id: "closed", label: "Closed to the public until a date" },
              { id: "staff", label: "Available to staff and researchers only" },
            ],
          },
          {
            id: "closed-until",
            type: "date",
            label: "Closed until",
            required: true,
            showIf: { block: "restriction", is: ["closed"] },
            linkTo: "accession.closedUntil",
          },
          {
            id: "taxes",
            type: "text",
            clause: "appraisal-and-taxes",
            text: "{{organization.name}} cannot appraise gifts or give tax advice. See [the IRS](https://www.irs.gov/pub/irs-pdf/i8283.pdf).",
          },
        ],
      },
      {
        id: "signing",
        title: "Signatures",
        blocks: [
          {
            id: "ownership",
            type: "agreement",
            clause: "ownership",
            required: true,
            text: "I own the materials described in this form, or I am authorized to give them.",
          },
          {
            id: "consent",
            type: "agreement",
            clause: "electronic-signature-consent",
            required: true,
            text: "I agree to sign this form electronically. I can ask {{organization.name}} for a paper copy at any time.",
          },
          {
            id: "donor-signs",
            type: "signature",
            label: "Donor's signature",
            signer: "donor",
            required: true,
            allowTyped: true,
          },
          {
            id: "accepted",
            type: "signature",
            label: "Accepted for {{organization.name}}",
            signer: "representative",
            required: false,
            allowTyped: true,
            clause: "acceptance",
          },
        ],
      },
      {
        id: "staff",
        title: "Staff only",
        staffOnly: true,
        blocks: [
          { id: "received-by", type: "shortAnswer", label: "Received by", maxLength: 200 },
          { id: "staff-note", type: "text", text: "Accession {{accession.number}}." },
        ],
      },
    ],
  };
}

/** One of a list's items, or a thrown error (a mistake in the test). */
function item(list: unknown, index: number): Json {
  const value = (list as Json[])[index];
  if (value === undefined) throw new Error(`no item ${String(index)}`);
  return value;
}
const section = (template: Json, s: number): Json => item(template.sections, s);
const at = (template: Json, s: number, b: number): Json => item(section(template, s).blocks, b);

function codes(result: Validated<unknown>): string[] {
  return result.ok ? [] : result.issues.map((i) => i.code);
}

function valid(input: Json): DeedTemplate {
  const result = validateDeedTemplate(input);
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return result.value;
}

const problems = (input: Json): string[] => deedApprovalProblems(valid(input)).map((p) => p.code);

describe("validateDeedTemplate (T-069a, D-139)", () => {
  it("accepts a whole template and returns a copy", () => {
    const input = deed();
    const value = valid(input);
    expect(value).toEqual(input);
    expect(value).not.toBe(input);
    expect(deedApprovalProblems(value)).toEqual([]);
  });

  it("refuses another kind of file and a newer format with that reason only", () => {
    expect(codes(validateDeedTemplate({ ...deed(), format: "oculus-theme" }))).toEqual([
      "not_a_deed_template",
    ]);
    expect(codes(validateDeedTemplate({ ...deed(), formatVersion: 2 }))).toEqual(["newer_format"]);
    expect(codes(validateDeedTemplate("deed"))).toEqual(["not_an_object"]);
  });

  it("takes blocks only of the known types, with only their own properties", () => {
    const t = deed();
    at(t, 0, 0).type = "script";
    at(t, 0, 1).onClick = "alert(1)";
    at(t, 0, 2).options = [];
    expect(codes(validateDeedTemplate(t)).sort()).toEqual(
      ["invalid_type", "unknown_key", "unknown_key"].sort(),
    );
  });

  it("needs unique ids, labels on answers, and well-formed choices and item lists", () => {
    const t = deed();
    at(t, 0, 1).id = "donor-name";
    delete at(t, 0, 2).label;
    at(t, 1, 0).columns = ["quantity"];
    at(t, 1, 2).options = [{ id: "none", label: "No restrictions" }];
    at(t, 2, 2).signer = "anyone";
    section(t, 0).id = "Bad Id";
    t.language = "English";
    expect(new Set(codes(validateDeedTemplate(t)))).toEqual(
      new Set([
        "duplicate_id",
        "invalid_text",
        "invalid_columns",
        "invalid_options",
        "not_a_choice",
        "invalid_id",
        "invalid_language",
        // The condition on the option the choice no longer has.
        "invalid_condition",
      ]),
    );
  });

  it("knows its merge fields, and keeps staff-only ones in staff-only sections", () => {
    expect(mergeFieldsIn("I, {{donor.name}}, give to {{ organization.name }}.")).toEqual([
      "donor.name",
      "organization.name",
    ]);
    const unknown = deed();
    at(unknown, 1, 1).text = "Dear {{donor.nickname}}";
    expect(codes(validateDeedTemplate(unknown))).toEqual(["unknown_merge_field"]);
    const stray = deed();
    at(stray, 1, 1).text = "Dear {{donor.name}";
    expect(codes(validateDeedTemplate(stray))).toEqual(["unknown_merge_field"]);
    const leak = deed();
    at(leak, 1, 1).text = "Your accession number is {{accession.number}}.";
    expect(codes(validateDeedTemplate(leak))).toEqual(["staff_merge_field"]);
    // In labels and option labels too.
    const label = deed();
    at(label, 2, 3).label = "Accepted for {{organization.nickname}}";
    expect(codes(validateDeedTemplate(label))).toEqual(["unknown_merge_field"]);
    // In option labels too.
    const option = deed();
    item(at(option, 1, 2).options, 0).label = "None, {{accession.number}}";
    expect(codes(validateDeedTemplate(option))).toEqual(["staff_merge_field"]);
  });

  it("allows links in wording to https addresses only", () => {
    for (const url of [
      "javascript:alert(1)",
      "http://example.org/",
      "https://user:pw@example.org/",
      "data:text/html,x",
    ]) {
      const t = deed();
      at(t, 1, 4).text = `See [this](${url}).`;
      expect([url, codes(validateDeedTemplate(t))]).toEqual([url, ["invalid_link_url"]]);
    }
  });

  // Review (W11): labels and titles are wording too, so the same rules hold.
  it("holds labels and titles to the merge-field and link rules", () => {
    const label = deed();
    at(label, 0, 0).label = "Your number is {{accession.number}}";
    expect(codes(validateDeedTemplate(label))).toEqual(["staff_merge_field"]);
    const unknown = deed();
    at(unknown, 0, 0).label = "Dear {{donor.nickname}}";
    expect(codes(validateDeedTemplate(unknown))).toEqual(["unknown_merge_field"]);
    const stray = deed();
    at(stray, 2, 2).label = "Signed by {{donor.name}";
    expect(codes(validateDeedTemplate(stray))).toEqual(["unknown_merge_field"]);
    const link = deed();
    at(link, 0, 0).label = "Your [name](javascript:alert(1))";
    expect(codes(validateDeedTemplate(link))).toContain("invalid_link_url");
    const sectionTitle = deed();
    section(sectionTitle, 0).title = "About you, {{accession.number}}";
    expect(codes(validateDeedTemplate(sectionTitle))).toEqual(["staff_merge_field"]);
    const title = deed();
    title.title = "Deed {{accession.number}}";
    expect(codes(validateDeedTemplate(title))).toEqual(["staff_merge_field"]);
    // A staff-only section's own labels and title may name it.
    const staff = deed();
    at(staff, 3, 0).label = "Received by, for {{accession.number}}";
    section(staff, 3).title = "Staff only: {{accession.number}}";
    expect(codes(validateDeedTemplate(staff))).toEqual([]);
  });

  // Review (W11): a link the check doesn't recognize must not be one a renderer might.
  it("refuses a link written any way but [words](https://address)", () => {
    for (const text of [
      "See [a[b]](javascript:alert(1)).",
      "See [a\\]](javascript:alert(1)).",
      "See [a\nb](javascript:alert(1)).",
      "See [x]( javascript:alert(1)).",
      "See [x](<javascript:alert(1)>).",
      "See ![a picture](https://tracker.example/p.gif).",
      "See [x](https:evil.example).",
      "See [x](HTTPS://example.org/).",
      'See [x](https://example.org/"onmouseover="alert(1)).',
      "See [x](https://example.org/<b>).",
      // Cut short at the first ")" before; now refused, to be written with %28 and %29.
      "See [wiki](https://en.wikipedia.org/wiki/Deed_(law)) now.",
      // A link with no words has no name for a screen reader.
      "See [](https://example.org/).",
      "See [ ](https://example.org/).",
      // Not a link, but too close to one: a space keeps it text.
      "Section 170[f](8) of the Code.",
    ]) {
      const t = deed();
      at(t, 1, 4).text = text;
      expect([text, codes(validateDeedTemplate(t))]).toEqual([text, ["invalid_link_url"]]);
    }
    const fine = deed();
    at(fine, 1, 4).text =
      "See [the IRS](https://www.irs.gov/pub/irs-pdf/i8283.pdf) and [Form 8283](https://www.irs.gov/forms-pubs/about-form-8283?x=1#top). [Attorney: check this] (really). Section 170[f] (8); [wiki](https://en.wikipedia.org/wiki/Deed_%28law%29).";
    expect(codes(validateDeedTemplate(fine))).toEqual([]);
  });

  it("refuses a merge field inside a link's address, so no answer chooses where a link goes", () => {
    for (const url of [
      "https://{{donor.name}}",
      "https://{{site.name}}/p",
      "https://example.org/{{donor.email}}",
    ]) {
      const t = deed();
      at(t, 1, 4).text = `See [this](${url}).`;
      expect([url, codes(validateDeedTemplate(t))]).toEqual([url, ["invalid_link_url"]]);
    }
  });

  it("lists a wording's links for the renderers, by the same rule the check uses", () => {
    const text = "See [the IRS](https://www.irs.gov/a) or [b](https://example.org/b).";
    const links = deedLinksIn(text);
    expect(links.map((l) => [text.slice(l.index, l.index + l.length), l.text, l.url])).toEqual([
      ["[the IRS](https://www.irs.gov/a)", "the IRS", "https://www.irs.gov/a"],
      ["[b](https://example.org/b)", "b", "https://example.org/b"],
    ]);
    // Only links that pass the check are links: the rest is text to a renderer.
    expect(deedLinksIn("[x](javascript:alert(1)) and [y](http://example.org/)")).toEqual([]);
  });

  // Review (W11): the merge-field pattern took minutes on "{{" and 10,000
  // spaces (three overlapping quantifiers); each text is now read in one pass.
  it("checks the longest hostile wording quickly", () => {
    const t = deed();
    const blocks = section(t, 1).blocks as Json[];
    for (let i = 0; i < 15; i += 1) {
      blocks.push({ id: `spaces-${String(i)}`, type: "text", text: `{{${" ".repeat(9_998)}` });
      blocks.push({ id: `brackets-${String(i)}`, type: "text", text: "[".repeat(10_000) });
    }
    // (This one took about 70 ms a text while an address could run to the end of the text.)
    for (let i = 0; i < 9; i += 1)
      blocks.push({ id: `openings-${String(i)}`, type: "text", text: "![](".repeat(2_500) });
    const started = performance.now();
    const result = validateDeedTemplate(t);
    const took = performance.now() - started;
    expect(new Set(codes(result))).toEqual(new Set(["unknown_merge_field", "invalid_link_url"]));
    expect(took).toBeLessThan(500);
    const again = performance.now();
    expect(mergeFieldsIn(`{{${" ".repeat(9_998)}`)).toEqual([]);
    expect(performance.now() - again).toBeLessThan(500);
  });

  it("shortens what it quotes from the input in a message", () => {
    const t = deed();
    at(t, 1, 1).text = `Dear {{${"x".repeat(9_000)}}}`;
    const result = validateDeedTemplate(t);
    expect(codes(result)).toEqual(["unknown_merge_field"]);
    expect(result.ok ? 0 : (result.issues[0]?.message.length ?? 0)).toBeLessThan(200);
  });

  it("allows conditions only on an earlier choice's own options, never a donor block on a staff answer", () => {
    const later = deed();
    at(later, 0, 0).showIf = { block: "restriction", is: ["closed"] };
    expect(codes(validateDeedTemplate(later))).toEqual(["condition_not_earlier"]);
    const notChoice = deed();
    at(notChoice, 1, 3).showIf = { block: "items", is: ["closed"] };
    expect(codes(validateDeedTemplate(notChoice))).toEqual(["condition_not_earlier"]);
    const self = deed();
    at(self, 1, 2).showIf = { block: "restriction", is: ["closed"] };
    expect(codes(validateDeedTemplate(self))).toEqual(["condition_not_earlier"]);
    const otherOption = deed();
    at(otherOption, 1, 3).showIf = { block: "restriction", is: ["later"] };
    expect(codes(validateDeedTemplate(otherOption))).toEqual(["invalid_condition"]);
    const shape = deed();
    at(shape, 1, 3).showIf = { block: "restriction", equals: "closed" };
    expect(codes(validateDeedTemplate(shape))).toEqual(["invalid_condition"]);
    const onStaff = deed();
    (onStaff.sections as Json[]).splice(1, 0, {
      id: "staff-first",
      title: "Staff",
      staffOnly: true,
      blocks: [
        {
          id: "staff-pick",
          type: "singleChoice",
          label: "Pick",
          options: [
            { id: "a", label: "A" },
            { id: "b", label: "B" },
          ],
        },
      ],
    });
    at(onStaff, 2, 1).showIf = { block: "staff-pick", is: ["a"] };
    expect(codes(validateDeedTemplate(onStaff))).toEqual(["condition_on_staff_block"]);
  });

  it("links each accession field from one block of a type that can fill it", () => {
    const wrongType = deed();
    at(wrongType, 0, 2).linkTo = "donor.email";
    expect(codes(validateDeedTemplate(wrongType))).toEqual(["invalid_link"]);
    const twice = deed();
    at(twice, 0, 1).linkTo = "donor.name";
    expect(new Set(codes(validateDeedTemplate(twice)))).toEqual(new Set(["invalid_link"]));
    const again = deed();
    section(again, 0).blocks = [
      ...(section(again, 0).blocks as Json[]),
      { id: "other-email", type: "email", label: "Other email", linkTo: "donor.email" },
    ];
    expect(codes(validateDeedTemplate(again))).toEqual(["linked_twice"]);
    const unknown = deed();
    at(unknown, 0, 0).linkTo = "records.title";
    expect(codes(validateDeedTemplate(unknown))).toEqual(["invalid_link"]);
    const proto = deed();
    at(proto, 0, 0).linkTo = "toString";
    expect(codes(validateDeedTemplate(proto))).toEqual(["invalid_link"]);
  });

  // Review of T-067a (W11): answers are keyed by block ID, and these can never be keys.
  it("refuses a block or section named like a prototype key", () => {
    for (const id of ["constructor", "prototype"]) {
      const t = deed();
      at(t, 0, 2).id = id;
      expect([id, codes(validateDeedTemplate(t))]).toEqual([id, ["invalid_id"]]);
      const s = deed();
      section(s, 0).id = id;
      expect([id, codes(validateDeedTemplate(s))]).toEqual([id, ["invalid_id"]]);
    }
  });

  it("never throws on hostile input", () => {
    for (const value of [
      null,
      [],
      { ...deed(), sections: "x" },
      { ...deed(), sections: [null] },
      { ...deed(), sections: [{ id: "a", title: "A", blocks: [null, 7, { id: "b" }] }] },
      new Proxy(
        {},
        {
          ownKeys: () => {
            throw new Error("x");
          },
        },
      ),
    ]) {
      expect(() => validateDeedTemplate(value)).not.toThrow();
      expect(validateDeedTemplate(value).ok).toBe(false);
    }
  });
});

describe("deedApprovalProblems (T-069a, D-139)", () => {
  it("needs a donor's signature every donor sees, and the receiving organization's", () => {
    const noDonor = deed();
    at(noDonor, 2, 2).signer = "secondDonor";
    expect(problems(noDonor)).toEqual(["no_donor_signature"]);
    const optional = deed();
    at(optional, 2, 2).required = false;
    expect(problems(optional)).toEqual(["no_donor_signature"]);
    const conditional = deed();
    at(conditional, 2, 2).showIf = { block: "restriction", is: ["none"] };
    expect(problems(conditional)).toEqual(["no_donor_signature"]);
    const noOrg = deed();
    (section(noOrg, 2).blocks as Json[]).pop();
    expect(problems(noOrg)).toEqual(["no_receiving_signature"]);
  });

  it("needs the typed-signature choice on every signature block", () => {
    const t = deed();
    at(t, 2, 3).allowTyped = false;
    expect(problems(t)).toEqual(["no_typed_signature"]);
  });

  it("needs the electronic-signature consent, required and always shown, unless paper only", () => {
    const missing = deed();
    (section(missing, 2).blocks as Json[]).splice(1, 1);
    expect(problems(missing)).toEqual(["no_signature_consent"]);
    expect(problems({ ...missing, paperOnly: true })).toEqual([]);
    const optional = deed();
    at(optional, 2, 1).required = false;
    expect(problems(optional)).toEqual(["no_signature_consent"]);
    const hidden = deed();
    at(hidden, 2, 1).showIf = { block: "restriction", isNot: ["none"] };
    expect(problems(hidden)).toEqual(["no_signature_consent"]);
  });

  // Review (W11): only the first consent block was looked at.
  it("accepts the consent when an earlier, optional copy of it comes first", () => {
    const two = deed();
    (section(two, 2).blocks as Json[]).splice(1, 0, {
      id: "consent-optional",
      type: "agreement",
      clause: "electronic-signature-consent",
      required: false,
      text: "I may also sign on paper.",
    });
    expect(problems(two)).toEqual([]);
  });

  it("refuses a required block no answers can show", () => {
    const never = deed();
    at(never, 1, 3).showIf = { block: "restriction", isNot: ["none", "closed", "staff"] };
    expect(problems(never)).toEqual(["unreachable_required"]);
    // Optional, it may be unreachable (a mistake, but not one that stops a donor).
    at(never, 1, 3).required = false;
    expect(problems(never)).toEqual([]);
    // Behind an unreachable choice, a required block is unreachable too.
    const chain = deed();
    section(chain, 1).blocks = [
      ...(section(chain, 1).blocks as Json[]),
      {
        id: "more",
        type: "singleChoice",
        label: "More?",
        showIf: { block: "restriction", isNot: ["none", "closed", "staff"] },
        options: [
          { id: "yes", label: "Yes" },
          { id: "no", label: "No" },
        ],
      },
      {
        id: "more-detail",
        type: "longAnswer",
        label: "Tell us",
        required: true,
        showIf: { block: "more", is: ["yes"] },
      },
    ];
    expect(problems(chain)).toEqual(["unreachable_required"]);
  });
});
