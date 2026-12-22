// TK and BC Labels and Notices (T-173a): the list of kinds, the checks on a
// record's list, and the rights lines exports carry. Every name is invented.
import { describe, expect, it } from "vitest";
import {
  CULTURAL_LABEL_CODES,
  CULTURAL_LABEL_KINDS,
  MAX_RECORD_LABELS,
  culturalLabelKind,
  culturalLabelRightsLines,
  validateRecordLabels,
} from "./cultural-labels.js";

describe("cultural labels (T-173a)", () => {
  it("lists 20 TK Labels, 10 BC Labels and 4 Notices, each code once", () => {
    const by = (family: string) => CULTURAL_LABEL_KINDS.filter((k) => k.family === family).length;
    expect([by("tk"), by("bc"), by("notice")]).toEqual([20, 10, 12]);
    expect(new Set(CULTURAL_LABEL_CODES).size).toBe(CULTURAL_LABEL_CODES.length);
    for (const k of CULTURAL_LABEL_KINDS) {
      expect(k.code).toMatch(/^(tk|bc|notice)_[a-z_]+$/u);
      expect(k.code.startsWith(`${k.family}_`)).toBe(true);
      expect(k.abbreviation === "").toBe(k.family === "notice");
    }
    expect(culturalLabelKind("tk_secret_sacred")?.name).toBe("TK Secret / Sacred");
    expect(culturalLabelKind("tk_nonsense")).toBeUndefined();
    expect(culturalLabelKind(7)).toBeUndefined();
  });

  it("keeps the migration's check in step with the codes", async () => {
    const { readFileSync, readdirSync } = await import("node:fs");
    const { fileURLToPath } = await import("node:url");
    // Found by name, not number: the merge train may renumber them. The
    // latest migration that sets the check holds the list (0572, then 0623).
    const dir = fileURLToPath(new URL("../../db/migrations/", import.meta.url));
    const file = readdirSync(dir)
      .filter((name) => /^\d{4}_(cultural_labels|collections_care_notices)\.sql$/u.test(name))
      .sort()
      .at(-1);
    expect(file).toBeDefined();
    const text = readFileSync(`${dir}${file ?? ""}`, "utf8");
    const listed = [
      ...(/code IN \(([^)]*)\)/u.exec(text)?.[1] ?? "").matchAll(/'([a-z_]+)'/gu),
    ].map((m) => m[1]);
    expect(listed).toEqual([...CULTURAL_LABEL_CODES]);
  });

  it("has Local Contexts' eight Collections Care Notices, needing no community (S-610)", () => {
    const care = CULTURAL_LABEL_CODES.filter((c) => c.startsWith("notice_cc_"));
    expect(care.map((c) => culturalLabelKind(c)?.name)).toEqual([
      "Authorization Notice",
      "Belonging Notice",
      "Caring Notice",
      "Gender Aware Notice",
      "Leave Undisturbed Notice",
      "Safety Notice",
      "Viewing Notice",
      "Withholding Notice",
    ]);
    expect(validateRecordLabels([{ code: "notice_cc_viewing" }]).ok).toBe(true);
  });

  it("normalizes a list and keeps its order", () => {
    const checked = validateRecordLabels([
      { code: "bc_provenance", community: " Invented Bay People ", projectId: "p-1" },
      { code: "notice_tk", community: null, text: "", language: "" },
      {
        code: "tk_attribution",
        community: "Invented Bay People",
        text: " Ours. ",
        language: "haw",
      },
    ]);
    expect(checked.ok).toBe(true);
    if (!checked.ok) return;
    expect(checked.value).toEqual([
      {
        code: "bc_provenance",
        community: "Invented Bay People",
        text: "",
        language: null,
        projectId: "p-1",
      },
      { code: "notice_tk", community: "", text: "", language: null, projectId: null },
      {
        code: "tk_attribution",
        community: "Invented Bay People",
        text: "Ours.",
        language: "haw",
        projectId: null,
      },
    ]);
  });

  it("refuses what doesn't fit", () => {
    const issues = (value: unknown) => {
      const checked = validateRecordLabels(value);
      return checked.ok ? [] : checked.issues.map((i) => `${i.path.join(".")}:${i.code}`);
    };
    expect(issues({})).toEqual([":invalid_labels"]);
    expect(issues(["tk_clan"])).toEqual(["0:invalid_label"]);
    expect(issues([{ code: "tk_clan" }])).toEqual(["0.community:community_required"]);
    expect(issues([{ code: "tk_clan", community: "a\u0007b" }])).toEqual([
      "0.community:invalid_community",
    ]);
    expect(issues([{ code: "tk_clan", community: "x".repeat(201) }])).toEqual([
      "0.community:invalid_community",
    ]);
    expect(issues([{ code: "tk_clan", community: "C", text: "x".repeat(3001) }])).toEqual([
      "0.text:invalid_text",
    ]);
    expect(issues([{ code: "tk_clan", community: "C", text: "t", language: "english!" }])).toEqual([
      "0.language:invalid_language",
    ]);
    expect(issues([{ code: "tk_clan", community: "C", projectId: "-bad" }])).toEqual([
      "0.projectId:invalid_project",
    ]);
    expect(issues([{ code: "notice_bc" }, { code: "notice_bc", community: "" }])).toEqual([
      "1:repeated_label",
    ]);
    const many = Array.from({ length: MAX_RECORD_LABELS + 1 }, () => ({ code: "notice_tk" }));
    expect(issues(many)).toEqual([":too_many_labels"]);
    // Text with line breaks is wording; a community's name is one line.
    expect(issues([{ code: "tk_clan", community: "C", text: "line one\nline two" }])).toEqual([]);
  });

  it("writes rights lines for exports", () => {
    expect(
      culturalLabelRightsLines([
        { code: "tk_seasonal", community: "Invented River People", text: "Winter\n only." },
        { code: "notice_open_to_collaboration", community: "", text: "" },
        { code: "unknown", community: "X", text: "" },
      ]),
    ).toEqual(["TK Seasonal (Invented River People): Winter only.", "Open to Collaborate Notice"]);
  });
});
