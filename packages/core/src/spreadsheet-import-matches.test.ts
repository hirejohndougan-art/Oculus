// Spreadsheet import, terms, places and record links by name (T-116 part):
// which names the service is asked to look up, and how the plan uses what
// it found. Everything is invented.
import { describe, expect, it } from "vitest";
import {
  newOrganizationId,
  validateTemplate,
  type FieldTemplate,
  type Validated,
} from "./index.js";
import { newRecordId } from "./record-id.js";
import {
  MAX_SHEET_MATCH_TEXTS,
  parseCsv,
  planSpreadsheetImport,
  sheetMatchKey,
  sheetMatchNeeds,
  type SheetMatch,
} from "./spreadsheet-import.js";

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
      field("subjects", "controlled_term", { vocabularies: ["lcsh"], repeatable: true }),
      field("tags", "controlled_term"),
      field("where", "place"),
      field("maker", "record_link", { recordKinds: ["agent"] }),
    ],
  }),
);

const MAPPING = {
  Title: "title",
  Subjects: "subjects",
  Tags: "tags",
  Where: "where",
  Maker: "maker",
};

function plan(csv: string, matches: Record<string, ReadonlyMap<string, SheetMatch>> = {}) {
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
      matches,
      now: "2026-12-22T09:00:00.000Z",
    }),
  );
}

describe("names in term, place and record-link columns", () => {
  it("asks for each distinct name once, any case or spacing, split at | where the field repeats", () => {
    const t = ok(
      parseCsv(
        'Title,Subjects,Tags,Where,Maker,Notes\nA,"Houses | Porches",Old,Dickinson,Jane  Doe,x\nB,houses,old,,jane doe,y',
      ),
    );
    const needs = sheetMatchNeeds(t, TEMPLATE, { ...MAPPING, Notes: "" });
    expect(needs).toEqual([
      {
        field: "subjects",
        kind: "controlled_term",
        vocabularies: ["lcsh"],
        texts: ["Houses", "Porches"],
      },
      { field: "tags", kind: "controlled_term", texts: ["Old"] },
      { field: "where", kind: "place", texts: ["Dickinson"] },
      { field: "maker", kind: "record_link", recordKinds: ["agent"], texts: ["Jane Doe"] },
    ]);
    expect(sheetMatchKey("  Jane\u00a0 DOE ")).toBe("jane doe");
  });

  it("asks for no more than the limit of names", () => {
    const rows = Array.from(
      { length: MAX_SHEET_MATCH_TEXTS + 5 },
      (_, i) => `R${String(i)},T${String(i)}`,
    );
    const t = ok(parseCsv(`Title,Tags\n${rows.join("\n")}`));
    const needs = sheetMatchNeeds(t, TEMPLATE, MAPPING);
    expect(needs[0]?.texts).toHaveLength(MAX_SHEET_MATCH_TEXTS);
  });

  it("uses what the service found for each name", () => {
    const agent = newRecordId();
    const place = newRecordId();
    const p = plan("Title,Subjects,Where,Maker\nA,HOUSES,dickinson,jane doe", {
      subjects: new Map([
        [
          "houses",
          {
            value: {
              label: "Houses",
              uri: "http://id.loc.gov/authorities/subjects/sh85062487",
              vocabulary: "lcsh",
            },
          },
        ],
      ]),
      where: new Map([["dickinson", { value: { label: "Dickinson (Tex.)", recordId: place } }]]),
      maker: new Map([["jane doe", { value: { recordId: agent, label: "Jane Doe" } }]]),
    });
    expect(p.rows[0]?.problems).toEqual([]);
    expect(p.rows[0]?.record?.fields).toMatchObject({
      subjects: [{ label: "Houses", vocabulary: "lcsh" }],
      where: { label: "Dickinson (Tex.)", recordId: place },
      maker: { recordId: agent },
    });
  });

  it("keeps an unmatched name as a local term or a place by name, where that is allowed", () => {
    const p = plan("Title,Tags,Where\nA,Old houses,League City");
    expect(p.rows[0]?.status).toBe("create");
    expect(p.rows[0]?.record?.fields).toEqual({
      tags: { label: "Old houses" },
      where: { label: "League City" },
    });
  });

  it("refuses an unmatched term where the field takes only named vocabularies", () => {
    const p = plan("Title,Subjects\nA,Porches");
    expect(p.rows[0]?.status).toBe("refused");
    expect(p.rows[0]?.problems[0]).toMatch(/Porches.*lcsh only/);
  });

  it("never guesses a link to a name nobody matched or several did", () => {
    const unknown = plan("Title,Maker\nA,Nobody Known");
    expect(unknown.rows[0]?.status).toBe("refused");
    expect(unknown.rows[0]?.problems[0]).toMatch(/no record on this site/);
    const twice = plan("Title,Maker\nA,John Smith", {
      maker: new Map([["john smith", { ambiguous: true }]]),
    });
    expect(twice.rows[0]?.status).toBe("refused");
    expect(twice.rows[0]?.problems[0]).toMatch(/more than one record.*record ID/);
  });

  it("ignores matches given for another field, or under an inherited key", () => {
    const p = plan("Title,Maker\nA,Jane Doe", {
      tags: new Map([["jane doe", { value: { recordId: newRecordId() } }]]),
    });
    expect(p.rows[0]?.status).toBe("refused");
    const proto = Object.create({
      maker: new Map([["jane doe", { value: { recordId: newRecordId() } }]]),
    }) as Record<string, ReadonlyMap<string, SheetMatch>>;
    expect(plan("Title,Maker\nA,Jane Doe", proto).rows[0]?.status).toBe("refused");
  });
});
