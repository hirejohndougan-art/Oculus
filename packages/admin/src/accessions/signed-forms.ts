/**
 * Signed deed forms as the Signed forms screen shows them (T-067f3, on the staff
 * routes of T-067f2, D-157): the server's shapes, and each answer in plain
 * words under its question. Everything a donor typed is shown as text only.
 */

export type SubmissionState = "waiting_review" | "reviewed" | "rejected";

export const STATE_LABELS: Readonly<Record<SubmissionState, string>> = {
  waiting_review: "Waiting for review",
  reviewed: "Reviewed",
  rejected: "Rejected",
};

export interface SubmissionSummary {
  readonly id: string;
  readonly siteId: string;
  readonly templateId: string;
  readonly templateVersion: number;
  readonly signedAt: string;
  readonly state: SubmissionState;
  readonly accessionId: string | null;
  readonly donorName: string;
}

interface Option {
  readonly id: string;
  readonly label: string;
}

export interface FormBlock {
  readonly id: string;
  readonly type: string;
  readonly label?: string;
  readonly text?: string;
  readonly options?: readonly Option[];
}

export interface FormSection {
  readonly id: string;
  readonly title: string;
  readonly staffOnly?: boolean;
  readonly blocks: readonly FormBlock[];
}

export interface FormTemplate {
  readonly title: string;
  readonly language: string;
  readonly sections: readonly FormSection[];
}

export type Filing =
  | { readonly ok: true; readonly fileId: string; readonly created: boolean }
  | { readonly ok: false; readonly code: string };

export interface SubmissionView extends SubmissionSummary {
  readonly template: FormTemplate | null;
  readonly merged: Readonly<Record<string, string>>;
  readonly answers: Readonly<Record<string, unknown>>;
  readonly consentText: string;
  readonly clientAddress: string | null;
  readonly userAgent: string | null;
  readonly digest: string;
  readonly digestMatches: boolean;
  readonly linked: Readonly<Record<string, unknown>>;
  /** The accession the donor's link was made for (S-617). */
  readonly linkAccessionId?: string | null;
  /** Only in a review's reply. */
  readonly filing?: Filing;
}

/** Blocks shown with an answer; the rest (text, page breaks) are wording. */
const ANSWERED = new Set([
  "shortAnswer",
  "longAnswer",
  "name",
  "email",
  "phone",
  "address",
  "date",
  "singleChoice",
  "multipleChoice",
  "agreement",
  "itemList",
  "file",
  "initials",
  "signature",
]);

const textOf = (value: unknown): string =>
  typeof value === "string" ? value : typeof value === "number" ? String(value) : "";

function optionLabel(block: FormBlock, id: unknown): string {
  const found = block.options?.find((o) => o.id === id);
  return found?.label ?? textOf(id);
}

/** One answer in plain words; "" when there is none. */
export function answerText(block: FormBlock, value: unknown): string {
  if (value === undefined || value === null) return "";
  switch (block.type) {
    case "agreement":
      return value === true ? "Agreed" : "Not agreed";
    case "singleChoice":
      return optionLabel(block, value);
    case "multipleChoice":
      return Array.isArray(value) ? value.map((v) => optionLabel(block, v)).join("; ") : "";
    case "itemList": {
      if (!Array.isArray(value)) return "";
      return value
        .map((row, i) => {
          const cells =
            typeof row === "object" && row !== null
              ? Object.values(row as Record<string, unknown>)
                  .map(textOf)
                  .filter((c) => c !== "")
              : [];
          return `${String(i + 1)}. ${cells.join(", ")}`;
        })
        .join("\n");
    }
    case "file":
      return Array.isArray(value)
        ? value.length === 1
          ? "1 file"
          : `${String(value.length)} files`
        : "";
    case "signature":
    case "initials": {
      if (typeof value === "string") return value;
      if (typeof value !== "object") return "";
      const v = value as { kind?: unknown; name?: unknown };
      if (v.kind === "typed") return `/s/ ${textOf(v.name)} (typed)`;
      if (v.kind === "drawn") return "Drawn signature (in the PDF)";
      return "";
    }
    default:
      return textOf(value);
  }
}

/** The questions the donor saw, each with its answer, section by section. */
export function answeredSections(
  view: Pick<SubmissionView, "template" | "answers">,
): { readonly title: string; readonly rows: { label: string; answer: string }[] }[] {
  if (view.template === null) return [];
  return view.template.sections
    .filter((s) => s.staffOnly !== true)
    .map((s) => ({
      title: s.title,
      rows: s.blocks
        .filter((b) => ANSWERED.has(b.type))
        .map((b) => ({
          label: b.label ?? b.text ?? b.id,
          answer: answerText(b, view.answers[b.id]),
        })),
    }))
    .filter((s) => s.rows.length > 0);
}

/** Plain words for why the PDF wasn't filed on the accession. */
export function filingProblem(code: string): string {
  switch (code) {
    case "files_unavailable":
      return "This server doesn't keep files, so the signed PDF wasn't filed on the accession. Download it and keep it with the accession's papers.";
    case "quota_exceeded":
      return "The organization's file space is full, so the signed PDF wasn't filed. Free some space and file it again.";
    case "disk_full":
      return "The server's disk is too full to keep the signed PDF. Ask whoever runs the server, then file it again.";
    case "too_large_to_scan":
    case "file_too_large":
      return "The signed PDF is larger than the server takes, so it wasn't filed. Download it and keep it with the accession's papers.";
    case "too_many_files":
      return "The accession already has as many files as it can keep, so the signed PDF wasn't filed.";
    case "digest_mismatch":
      return "This form no longer matches what was signed, so no copy of it was filed.";
    default:
      return "The signed PDF wasn't filed on the accession. Try filing it again.";
  }
}
