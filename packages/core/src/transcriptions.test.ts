// Volunteer transcription (T-140, D-504): what a volunteer sends, and the progress bar.
import { describe, expect, it } from "vitest";
import { transcriptionProgress, validateVolunteerTranscription } from "./transcriptions.js";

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
