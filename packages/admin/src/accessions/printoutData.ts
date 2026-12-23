/**
 * The accession printouts (T-073c3a, D-165): the accession register (every
 * accession in the order received, with its deed of gift) and a thank-you
 * letter to the donor. Both are drawn in the browser from what the staff
 * API already gives people with Donor relations; nothing is stored and no
 * new route exists. Everything here is staff only (D-036): the register
 * names donors, so it is never part of a public site.
 */
import { DEED_LABELS, METHOD_LABELS, type Accession, type AccessionView } from "./model";

/** The register's rows: oldest first, by the day received, then by number. */
export function registerOrder(rows: readonly AccessionView[]): Accession[] {
  return rows
    .map((v) => v.accession)
    .slice()
    .sort((a, b) =>
      a.receivedOn === b.receivedOn
        ? a.number.value.localeCompare(b.number.value, undefined, { numeric: true })
        : a.receivedOn < b.receivedOn
          ? -1
          : 1,
    );
}

/**
 * The accessions received between `from` and `to` (`YYYY-MM-DD`, both
 * included; an empty end is open). A malformed end is ignored rather than
 * hiding everything.
 */
export function receivedBetween(rows: readonly Accession[], from: string, to: string): Accession[] {
  const day = /^\d{4}-\d{2}-\d{2}$/;
  const lo = day.test(from.trim()) ? from.trim() : "";
  const hi = day.test(to.trim()) ? to.trim() : "";
  return rows.filter((a) => (lo === "" || a.receivedOn >= lo) && (hi === "" || a.receivedOn <= hi));
}

/** The deed of gift in words, with the day it was signed when known. */
export function deedText(accession: Accession): string {
  const label = DEED_LABELS[accession.deedStatus] ?? accession.deedStatus;
  return accession.deedStatus === "signed" && accession.deedSignedOn !== undefined
    ? `${label} ${accession.deedSignedOn}`
    : label;
}

export const REGISTER_COLUMNS = [
  "Accession",
  "Received",
  "Donor or source",
  "Method",
  "Materials",
  "Deed of gift",
  "Records",
  "Deaccessioned",
] as const;

/** What the register needs of a deaccession (S-634). */
export interface RegisterDeaccession {
  readonly number: string;
  readonly status: string;
  readonly recordIds: readonly string[];
  readonly completedOn?: string;
}

/**
 * What of an accession was deaccessioned, in words (S-634): each completed
 * deaccession naming any of its records, with its day and how many of them;
 * an approved one not yet carried out says so. Proposed, rejected and
 * cancelled ones change nothing, so they aren't in the register.
 */
export function deaccessionText(
  accession: Accession,
  deaccessions: readonly RegisterDeaccession[],
): string {
  const ids = new Set(accession.records.map((r) => r.recordId));
  const total = String(ids.size);
  return deaccessions
    .flatMap((d) => {
      if (d.status !== "completed" && d.status !== "approved") return [];
      const n = new Set(d.recordIds.filter((id) => ids.has(id))).size;
      if (n === 0) return [];
      const what = `${d.number}: ${String(n)} of ${total}`;
      if (d.status === "approved") return [`${what}, approved, not yet carried out`];
      return [d.completedOn === undefined ? what : `${what}, ${d.completedOn}`];
    })
    .join("; ");
}

/** One register row as text, in REGISTER_COLUMNS' order. */
export function registerRow(
  accession: Accession,
  deaccessions: readonly RegisterDeaccession[] = [],
): string[] {
  return [
    accession.number.value,
    accession.receivedOn,
    accession.sourceAgent.label,
    METHOD_LABELS[accession.method] ?? accession.method,
    accession.materials,
    deedText(accession),
    String(accession.records.length),
    deaccessionText(accession, deaccessions),
  ];
}

/**
 * One CSV cell (RFC 4180): quoted when it holds a comma, quote or line
 * break. A cell a spreadsheet would read as a formula (starting with `=`,
 * `+`, `-`, `@`, a tab or a carriage return) gets a leading `'` first, so
 * a donor's name or a materials note can't run as one when the file is
 * opened (OWASP, "CSV Injection").
 */
export function csvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** The register as CSV, with a header row and CRLF line ends. */
export function registerCsv(
  rows: readonly Accession[],
  deaccessions: readonly RegisterDeaccession[] = [],
): string {
  const lines = [[...REGISTER_COLUMNS], ...rows.map((a) => registerRow(a, deaccessions))];
  return lines.map((cells) => cells.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

/** The CSV's file name: the organization's name made safe, and the day. */
export function registerFileName(organizationName: string, today: string): string {
  const slug = organizationName
    .normalize("NFKD")
    .replace(/[^A-Za-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase()
    .slice(0, 60);
  return `${slug === "" ? "accession" : slug}-register-${today}.csv`;
}

/** Today as `YYYY-MM-DD` in the reader's own time zone. */
export function localDay(now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${String(now.getFullYear())}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** The letter's editable parts. Nothing of it is saved. */
export interface LetterDraft {
  readonly date: string;
  readonly address: string;
  readonly salutation: string;
  readonly body: string;
  readonly closing: string;
  readonly signer: string;
  readonly signerTitle: string;
}

/**
 * The letter Oculus starts from: the donor's saved address (if any), and a
 * few plain sentences naming what was received, when, and its accession
 * number. Staff change any of it before printing.
 */
export function defaultLetter(input: {
  readonly accession: Accession;
  readonly organizationName: string;
  readonly signer: string;
  readonly address: string | undefined;
  readonly dateText: string;
  readonly receivedText: string;
}): LetterDraft {
  const { accession } = input;
  const what = accession.materials.trim() === "" ? "the materials" : accession.materials.trim();
  const opening =
    accession.method === "gift"
      ? `On behalf of ${input.organizationName}, thank you for your generous gift of ${what}`
      : accession.method === "bequest"
        ? `On behalf of ${input.organizationName}, thank you for your part in the bequest of ${what}`
        : `On behalf of ${input.organizationName}, thank you for entrusting us with ${what}`;
  const received = input.receivedText === "" ? "" : `, received on ${input.receivedText}`;
  return {
    date: input.dateText,
    address: [accession.sourceAgent.label, input.address?.trim() ?? ""]
      .filter((l) => l !== "")
      .join("\n"),
    salutation: `Dear ${accession.sourceAgent.label},`,
    body:
      `${opening}${received}. ` +
      `It is now part of our collection as accession ${accession.number.value}.\n\n` +
      "Gifts like yours keep this history safe for the people who come after us. " +
      "We are grateful for your trust and your generosity.",
    closing: "With thanks,",
    signer: input.signer,
    signerTitle: "",
  };
}

/** The letter's text split into paragraphs at blank lines. */
export function paragraphs(text: string): string[] {
  return text
    .split(/\r?\n\s*\r?\n/)
    .map((p) => p.trim())
    .filter((p) => p !== "");
}
