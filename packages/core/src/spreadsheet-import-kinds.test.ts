// Spreadsheet import, ID numbers and more field kinds (T-116, D-497): the
// cell forms for ID numbers, links, numbers, yes or no, coordinates, money,
// measurements, email, phone and durations, and the record check's say on
// what they hold. Everything is invented.
import { describe, expect, it } from "vitest";
import {
  newOrganizationId,
  validateTemplate,
  type FieldTemplate,
  type Validated,
} from "./index.js";
import {
  SHEET_FIELD_KINDS,
  parseCsv,
  planSpreadsheetImport,
  templateSheetHeading,
} from "./spreadsheet-import.js";
import { checkedKindText, type NewFieldKind } from "./field-kinds.js";

const ORG = newOrganizationId();

function ok<T>(r: Validated<T>): T {
  if (!r.ok) throw new Error(JSON.stringify(r.issues));
  return r.value;
}

const field = (key: string, kind: string, extra: Record<string, unknown> = {}) => ({
  key,
  label: key,
  kind,
  required: false,
  repeatable: false,
  visibility: "public",
  inherited: false,
  ...extra,
});

const TEMPLATE: FieldTemplate = ok(
  validateTemplate({
    key: "thing",
    organizationId: ORG,
    label: "Thing",
    appliesTo: ["object"],
    fields: [
      field("accession", "identifier", { identifierTypes: ["accession"] }),
      field("other_ids", "identifier", {
        identifierTypes: ["accession", "donor"],
        repeatable: true,
      }),
      field("website", "link"),
      field("pages", "number", { min: 0, max: 5000 }),
      field("on_loan", "yes_no"),
      field("where", "coordinates"),
      field("worth", "money", { visibility: "staff" }),
      field("size", "measurement"),
      field("contact", "email", { visibility: "staff" }),
      field("phone", "phone", { visibility: "staff" }),
      field("runs", "duration"),
      field("subjects", "controlled_term", { vocabularies: ["lcsh"] }),
    ],
  }),
);

const MAPPING = {
  Title: "title",
  Accession: "accession",
  "Other IDs": "other_ids",
  Website: "website",
  Pages: "pages",
  "On loan": "on_loan",
  Where: "where",
  Worth: "worth",
  Size: "size",
  Contact: "contact",
  Phone: "phone",
  Runs: "runs",
  Subjects: "subjects",
};

function plan(csv: string) {
  const t = ok(parseCsv(csv));
  const mapping = Object.fromEntries(
    Object.entries(MAPPING).filter(([heading]) => t.header.includes(heading)),
  );
  return ok(
    planSpreadsheetImport(t, {
      organizationId: ORG,
      template: TEMPLATE,
      kind: "object",
      mapping,
      now: "2026-12-14T09:00:00.000Z",
    }),
  );
}

describe("spreadsheet cells of the newer kinds (D-497)", () => {
  it("lists them among the kinds a spreadsheet fills, but not rights or groups", () => {
    expect(SHEET_FIELD_KINDS).toContain("identifier");
    // Terms, places and record links are matched by name since T-116's matching part.
    expect(SHEET_FIELD_KINDS).toContain("controlled_term");
    expect(SHEET_FIELD_KINDS).not.toContain("rights");
    expect(SHEET_FIELD_KINDS).not.toContain("group");
    expect(templateSheetHeading(TEMPLATE)).toBe(
      "Title,accession,other_ids (values between |),website,pages,on_loan,where,worth,size,contact,phone,runs,subjects\n",
    );
  });

  it("reads an ID number with its one type left out, or written TYPE: number", () => {
    const p = plan(
      'Title,Accession,Other IDs\nA,1999.4.12,"accession: 7|donor: D-2"\nB,donor: X-1,',
    );
    expect(p.rows[0]?.record?.fields).toMatchObject({
      accession: { type: "accession", value: "1999.4.12" },
      other_ids: [
        { type: "accession", value: "7" },
        { type: "donor", value: "D-2" },
      ],
    });
    // A type the field doesn't take is the record check's to refuse.
    expect(p.rows[1]?.status).toBe("refused");
    expect(p.rows[1]?.problems.join(" ")).toMatch(/identifier type/i);
  });

  it("asks for the type when the field takes several and the cell gives none", () => {
    const p = plan("Title,Other IDs\nA,12345");
    expect(p.rows[0]?.status).toBe("refused");
    expect(p.rows[0]?.problems[0]).toMatch(/TYPE: number/);
    expect(plan("Title,Accession\nA,accession:").rows[0]?.problems[0]).toMatch(/empty/);
  });

  it("reads links with or without a label", () => {
    const p = plan("Title,Website\nA,https://example.org/a\nB,Our page <https://example.org/b>");
    expect(p.rows[0]?.record?.fields.website).toEqual({ url: "https://example.org/a" });
    expect(p.rows[1]?.record?.fields.website).toEqual({
      url: "https://example.org/b",
      label: "Our page",
    });
    // A link that isn't a web address is refused by the record check, not saved.
    expect(plan("Title,Website\nA,javascript:alert(1)").rows[0]?.status).toBe("refused");
  });

  it("reads numbers, yes or no, coordinates, money, measurements, email, phone and durations", () => {
    const p = plan(
      [
        "Title,Pages,On loan,Where,Worth,Size,Contact,Phone,Runs",
        'A,312,YES,"29.46, -95.05",12.50 USD,10 x 20 cm,a@example.org,(555) 010-0199,PT1H30M',
        "B,12.5,no,29.46 -95.05,usd 3,5×5×2 IN,b@example.org,+1 555 010 0100,PT5M",
      ].join("\n"),
    );
    expect(p.rows[0]?.problems).toEqual([]);
    expect(p.rows[0]?.record?.fields).toMatchObject({
      pages: 312,
      on_loan: true,
      where: { lat: 29.46, lon: -95.05 },
      worth: { amount: 12.5, currency: "USD" },
      size: { dimensions: [10, 20], unit: "cm" },
      contact: "a@example.org",
      phone: "(555) 010-0199",
      runs: "PT1H30M",
    });
    expect(p.rows[1]?.record?.fields).toMatchObject({
      pages: 12.5,
      on_loan: false,
      where: { lat: 29.46, lon: -95.05 },
      worth: { amount: 3, currency: "USD" },
      size: { dimensions: [5, 5, 2], unit: "in" },
    });
  });

  it("says in plain words what a cell can't be, and leaves the rest of the checks to the record", () => {
    const bad = (heading: string, cell: string) => plan(`Title,${heading}\nA,"${cell}"`).rows[0];
    expect(bad("Pages", "twelve")?.problems[0]).toMatch(/plain number/);
    expect(bad("Pages", "9999")?.problems.join(" ")).toMatch(/more than 5000/);
    expect(bad("On loan", "maybe")?.problems[0]).toMatch(/yes or no/);
    expect(bad("Where", "29.46")?.problems[0]).toMatch(/latitude and longitude/);
    expect(bad("Where", "95, 200")?.problems.join(" ")).toMatch(/latitude/);
    expect(bad("Worth", "twelve dollars")?.problems[0]).toMatch(/amount and a currency/);
    expect(bad("Size", "big")?.problems[0]).toMatch(/one to three sizes/);
    expect(bad("Size", "10 x 20 parsecs")?.problems.join(" ")).toMatch(/unit/);
    expect(bad("Contact", "not an address")?.problems.join(" ")).toMatch(/email/);
    expect(bad("Phone", "call me")?.problems.join(" ")).toMatch(/phone/);
    expect(bad("Runs", "an hour")?.problems.join(" ")).toMatch(/PT1H30M/);
  });

  it("reads a term column by name now, refusing a name no record uses in an LCSH-only field", () => {
    const p = plan("Title,Subjects\nA,Cats");
    expect(p.skippedColumns).toEqual([]);
    expect(p.rows[0]?.status).toBe("refused");
    expect(p.rows[0]?.problems[0]).toMatch(/lcsh only/);
  });
});

describe("reading back the words Oculus writes (T-192d)", () => {
  it("reads a report's CSV words for every newer kind as the value they came from", () => {
    const values: Record<string, unknown> = {
      pages: 1250.5,
      on_loan: true,
      where: { lat: 29.46, lon: -95.05 },
      worth: { amount: 12500, currency: "USD" },
      size: { dimensions: [8, 10], unit: "in" },
      runs: "PT1H30M5S",
      contact: "someone@example.org",
      phone: "+1 409 555 0100",
    };
    const kinds: Readonly<Record<string, NewFieldKind | undefined>> = {
      pages: "number",
      on_loan: "yes_no",
      where: "coordinates",
      worth: "money",
      size: "measurement",
      runs: "duration",
      contact: "email",
      phone: "phone",
    };
    const heading: Record<string, string> = {
      pages: "Pages",
      on_loan: "On loan",
      where: "Where",
      worth: "Worth",
      size: "Size",
      runs: "Runs",
      contact: "Contact",
      phone: "Phone",
    };
    const keys = Object.keys(values);
    const words = keys.map((k) => checkedKindText(kinds[k] ?? "number", values[k]) ?? "");
    // As the report writes them: grouped numbers, a unit word with the
    // other system of units, a duration in words.
    expect(words).toContain("1,250.5");
    expect(words).toContain("12,500.00 USD");
    expect(words.find((w) => w.startsWith("8 × 10 in."))).toMatch(/\(20\.3 × 25\.4 cm\)$/);
    expect(words).toContain("1 h 30 min 5 s");
    const csv = `Title,${keys.map((k) => heading[k]).join(",")}\nA,${words
      .map((w) => `"${w.replace(/"/g, '""')}"`)
      .join(",")}`;
    const p = plan(csv);
    expect(p.rows[0]?.problems).toEqual([]);
    expect(p.rows[0]?.record?.fields).toMatchObject(values);
  });

  it("reads short durations, zero, and still refuses what isn't one of these forms", () => {
    const p = plan('Title,Runs,Pages,Worth,Size\nA,45 s,"1,234",USD 1.50,10 x 20 cm\nB,0 s,,,');
    expect(p.rows[0]?.record?.fields).toMatchObject({
      runs: "PT45S",
      pages: 1234,
      worth: { amount: 1.5, currency: "USD" },
      size: { dimensions: [10, 20], unit: "cm" },
    });
    expect(p.rows[1]?.record?.fields).toMatchObject({ runs: "PT0S" });
    expect(plan('Title,Pages\nA,"1,25"').rows[0]?.status).toBe("refused");
    expect(plan('Title,Worth\nA,"1,2345.00 USD"').rows[0]?.status).toBe("refused");
    expect(plan("Title,Size\nA,8 x 10 in. (oops").rows[0]?.status).toBe("refused");
    expect(plan("Title,Runs\nA,1 h 75 min").rows[0]?.status).toBe("refused");
  });
});
