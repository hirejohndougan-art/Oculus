// Volunteer transcription (T-140, D-504): what a volunteer sends, and the progress bar.
import { describe, expect, it } from "vitest";
import {
  transcriptionProgress,
  transcriptionTableText,
  validateTranscriptionColumns,
  validateVolunteerTranscription,
} from "./transcriptions.js";

const codes = (r: { ok: boolean; issues?: readonly { code: string }[] }) =>
  r.ok ? [] : (r.issues ?? []).map((i) => i.code);

describe("a volunteer's transcription", () => {
  it("takes a name, an email address, the text and the credit choice", () => {
    const r = validateVolunteerTranscription({
      name: " Invented Volunteer ",
      email: " Volunteer@Example.org ",
      text: "Dear Mother,",
      credit: true,
    });
    expect(r).toEqual({
      ok: true,
      value: {
        name: "Invented Volunteer",
        email: "volunteer@example.org",
        text: "Dear Mother,",
        credit: true,
      },
    });
    const quiet = validateVolunteerTranscription({
      name: "A",
      email: "a@example.org",
      text: "x",
    });
    expect(quiet.ok && quiet.value.credit).toBe(false);
  });

  it("refuses what isn't one", () => {
    expect(codes(validateVolunteerTranscription(null))).toEqual(["invalid_transcription"]);
    expect(
      codes(
        validateVolunteerTranscription({
          name: "a\nb",
          email: "nobody",
          text: "  ",
          credit: "yes",
          role: "admin",
        }),
      ),
    ).toEqual(["unknown_field", "invalid_name", "invalid_email", "invalid_text", "invalid_credit"]);
    expect(
      codes(
        validateVolunteerTranscription({
          name: "x".repeat(101),
          email: "a@example.org",
          text: "x",
        }),
      ),
    ).toEqual(["invalid_name"]);
  });

  it("counts progress as pages done over pages, rounded down", () => {
    expect(transcriptionProgress(4, 2)).toBe(50);
    expect(transcriptionProgress(3, 2)).toBe(66);
    expect(transcriptionProgress(3, 5)).toBe(100);
    expect(transcriptionProgress(0, 1)).toBe(0);
    expect(transcriptionProgress(10, -1)).toBe(0);
  });
});

describe("structured transcription (T-140b, D-509)", () => {
  const columns = ["Name", "Age", "Born in"] as const;

  it("checks a record's columns: 1 to 30 names on one line, no two alike", () => {
    expect(validateTranscriptionColumns([" Name ", "Age"])).toEqual({
      ok: true,
      value: ["Name", "Age"],
    });
    for (const bad of [
      [],
      "Name",
      ["Name", "name"],
      [""],
      ["a\tb"],
      ["x".repeat(101)],
      [1],
      Array.from({ length: 31 }, (_, i) => `Column ${String(i)}`),
    ]) {
      expect(codes(validateTranscriptionColumns(bad))).toEqual(["invalid_columns"]);
    }
  });

  it("takes rows, one cell per column, as a table and as tab-separated text", () => {
    const r = validateVolunteerTranscription(
      {
        name: "Invented Volunteer",
        email: "volunteer@example.org",
        rows: [
          ["Invented Person", " 34 ", "Bohemia"],
          ["Another\tInvented\nPerson", "", "Texas"],
        ],
        credit: true,
      },
      columns,
    );
    expect(r.ok && r.value.rows).toEqual([
      ["Invented Person", "34", "Bohemia"],
      ["Another Invented Person", "", "Texas"],
    ]);
    expect(r.ok && r.value.text).toBe(
      "Name\tAge\tBorn in\nInvented Person\t34\tBohemia\nAnother Invented Person\t\tTexas",
    );
    expect(transcriptionTableText(["A"], [["1"], ["2"]])).toBe("A\n1\n2");
  });

  it("refuses free text for a table, and rows that don't fit the columns", () => {
    const base = { name: "A", email: "a@example.org" };
    expect(codes(validateVolunteerTranscription({ ...base, text: "x" }, columns))).toEqual([
      "unknown_field",
      "invalid_rows",
    ]);
    expect(codes(validateVolunteerTranscription({ ...base, rows: [["a"]] }))).toEqual([
      "unknown_field",
      "invalid_text",
    ]);
    expect(codes(validateVolunteerTranscription({ ...base, rows: [["a", "b"]] }, columns))).toEqual(
      ["invalid_row"],
    );
    expect(
      codes(validateVolunteerTranscription({ ...base, rows: [["a", 2, "c"]] }, columns)),
    ).toEqual(["invalid_cell"]);
    expect(
      codes(
        validateVolunteerTranscription({ ...base, rows: [["a", "x".repeat(501), "c"]] }, columns),
      ),
    ).toEqual(["invalid_cell"]);
    expect(
      codes(validateVolunteerTranscription({ ...base, rows: [[" ", "", "\n"]] }, columns)),
    ).toEqual(["empty_row"]);
    expect(codes(validateVolunteerTranscription({ ...base, rows: [] }, columns))).toEqual([
      "invalid_rows",
    ]);
    const many = Array.from({ length: 501 }, () => ["a", "b", "c"]);
    expect(codes(validateVolunteerTranscription({ ...base, rows: many }, columns))).toEqual([
      "invalid_rows",
    ]);
  });
});
