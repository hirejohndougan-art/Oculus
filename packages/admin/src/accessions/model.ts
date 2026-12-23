/**
 * Accessions and donors in the admin (T-073b, D-156): the shapes the staff
 * API answers with, the words for methods and deed statuses, and the form's
 * draft and its conversion to the accession the server takes (without `id`
 * and `organizationId`, which the server sets). Everything here is staff
 * only (D-036): none of it is ever shown on a public site.
 */
import type { Issue } from "../records/model";
import { t } from "../i18n";

export const METHODS = [
  "gift",
  "purchase",
  "bequest",
  "transfer",
  "field_collection",
  "found_in_collection",
  "other",
] as const;
export type Method = (typeof METHODS)[number];

export const METHOD_LABELS: Readonly<Record<string, string>> = {
  get gift() {
    return t("admin.accessions.model.gift");
  },
  get purchase() {
    return t("admin.accessions.model.purchase");
  },
  get bequest() {
    return t("admin.accessions.model.bequest");
  },
  get transfer() {
    return t("admin.accessions.model.transfer");
  },
  get field_collection() {
    return t("admin.accessions.model.field_collection");
  },
  get found_in_collection() {
    return t("admin.accessions.model.found_in_the_collection");
  },
  get other() {
    return t("admin.accessions.model.other");
  },
};

export const DEED_STATUSES = ["missing", "sent", "signed", "not_needed"] as const;
export type DeedStatus = (typeof DEED_STATUSES)[number];

/** The mockup's words (Accessions, Deeds). */
export const DEED_LABELS: Readonly<Record<string, string>> = {
  get missing() {
    return t("admin.accessions.model.deed_missing");
  },
  get sent() {
    return t("admin.accessions.model.sent_for_signature");
  },
  get signed() {
    return t("admin.accessions.model.signed");
  },
  get not_needed() {
    return t("admin.accessions.model.not_needed");
  },
};

/** DESIGN.md's pill tones: amber waits on someone, green is done, gray is nothing to do. */
export const DEED_TONES: Readonly<Record<string, "amber" | "blue" | "green" | "gray">> = {
  missing: "amber",
  sent: "blue",
  signed: "green",
  not_needed: "gray",
};

/** Deed statuses that hold the accession's records back from the public (D-114). */
export function deedHolds(status: string): boolean {
  return status === "missing" || status === "sent";
}

export interface AccessionLink {
  readonly recordId: string;
  readonly label: string;
}

export type AccessRestriction =
  | { readonly kind: "closed_until"; readonly until: string }
  | { readonly kind: "staff_and_researchers" };

/** An accession as the server holds it (core's `Accession`). */
export interface Accession {
  readonly id: string;
  readonly organizationId: string;
  readonly number: { readonly type: string; readonly value: string };
  readonly sourceAgent: AccessionLink;
  readonly receivedOn: string;
  readonly method: string;
  readonly materials: string;
  readonly restrictions?: string;
  readonly accessRestriction?: AccessRestriction;
  readonly deedStatus: string;
  readonly deedSignedOn?: string;
  /** Who authorised the acquisition, when, and where its money came from (S-634). */
  readonly authorisedBy?: string;
  readonly authorisedOn?: string;
  readonly funding?: string;
  readonly records: readonly AccessionLink[];
  readonly note?: string;
}

export interface AccessionView {
  readonly accession: Accession;
  readonly version: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

/** A save's reply: `nowHeld` names the published records it holds back (D-156). */
export interface SavedAccession extends AccessionView {
  readonly nowHeld: readonly string[];
}

export interface AccessionPage {
  readonly accessions: readonly AccessionView[];
  readonly next: string | null;
}

export interface DonorContact {
  readonly email?: string;
  readonly phone?: string;
  readonly address?: string;
  readonly note?: string;
}

export interface ContactView {
  readonly contact: DonorContact & { readonly agentId: string };
  readonly version: number;
  readonly updatedAt: string;
}

/** One of an accession's files (T-066a), with its virus scan. */
export interface AccessionFileEntry {
  readonly id: string;
  readonly name: string;
  readonly size: number;
  readonly mediaType: string;
  readonly createdAt: string;
  readonly scan?:
    | "pending"
    | "not_yet_scanned"
    | "too_large_to_scan"
    | "clean"
    | "infected"
    | "failed"
    | "not_scanned";
  readonly scanQueued?: boolean;
  readonly scanStalled?: boolean;
}

/** What an item's "Deed of gift" panel reads (T-066a, T-066c). */
export interface DeedOfGiftReply {
  readonly accession: {
    readonly id: string;
    readonly deedStatus: string | null;
    /** While the deed is signed: the day it was signed, if given. */
    readonly signing?: { readonly signedOn: string | null } | null;
    readonly files: readonly AccessionFileEntry[];
  } | null;
}

/** One change of the deed (T-066c). */
export interface DeedEvent {
  readonly accessionVersion: number;
  readonly fromStatus: string | null;
  readonly toStatus: string;
  readonly signedOn: string | null;
  readonly recordedBy: string;
  readonly recordedByName: string;
  readonly recordedAt: string;
}

/** The form's values: plain strings, as typed. */
export interface AccessionDraft {
  readonly numberType: string;
  readonly numberValue: string;
  readonly sourceId: string;
  readonly sourceLabel: string;
  readonly receivedOn: string;
  readonly method: string;
  readonly materials: string;
  readonly restrictionKind: "" | "closed_until" | "staff_and_researchers";
  readonly closedUntil: string;
  readonly restrictions: string;
  readonly deedStatus: string;
  readonly deedSignedOn: string;
  readonly authorisedBy: string;
  readonly authorisedOn: string;
  readonly funding: string;
  readonly records: readonly AccessionLink[];
  readonly note: string;
}

export function emptyDraft(numberType: string): AccessionDraft {
  return {
    numberType,
    numberValue: "",
    sourceId: "",
    sourceLabel: "",
    receivedOn: "",
    method: "gift",
    materials: "",
    restrictionKind: "",
    closedUntil: "",
    restrictions: "",
    deedStatus: "missing",
    deedSignedOn: "",
    authorisedBy: "",
    authorisedOn: "",
    funding: "",
    records: [],
    note: "",
  };
}

export function draftOf(accession: Accession): AccessionDraft {
  const restriction = accession.accessRestriction;
  return {
    numberType: accession.number.type,
    numberValue: accession.number.value,
    sourceId: accession.sourceAgent.recordId,
    sourceLabel: accession.sourceAgent.label,
    receivedOn: accession.receivedOn,
    method: accession.method,
    materials: accession.materials,
    restrictionKind: restriction?.kind ?? "",
    closedUntil: restriction?.kind === "closed_until" ? restriction.until : "",
    restrictions: accession.restrictions ?? "",
    deedStatus: accession.deedStatus,
    deedSignedOn: accession.deedSignedOn ?? "",
    authorisedBy: accession.authorisedBy ?? "",
    authorisedOn: accession.authorisedOn ?? "",
    funding: accession.funding ?? "",
    records: accession.records,
    note: accession.note ?? "",
  };
}

/**
 * The accession to send: the whole of it (a PUT replaces it), without `id`
 * and `organizationId`. Empty optional text is left out; a signing day only
 * with a signed deed; rows of produced records left wholly empty are
 * dropped. The server checks everything again.
 */
export function accessionInput(draft: AccessionDraft): Record<string, unknown> {
  const out: Record<string, unknown> = {
    number: { type: draft.numberType.trim(), value: draft.numberValue.trim() },
    sourceAgent: { recordId: draft.sourceId.trim(), label: draft.sourceLabel.trim() },
    receivedOn: draft.receivedOn.trim(),
    method: draft.method,
    materials: draft.materials,
    deedStatus: draft.deedStatus,
    records: draft.records
      .map((r) => ({ recordId: r.recordId.trim(), label: r.label.trim() }))
      .filter((r) => r.recordId !== "" || r.label !== ""),
  };
  if (draft.restrictions.trim() !== "") out.restrictions = draft.restrictions;
  if (draft.note.trim() !== "") out.note = draft.note;
  if (draft.authorisedBy.trim() !== "") out.authorisedBy = draft.authorisedBy.trim();
  if (draft.authorisedOn.trim() !== "") out.authorisedOn = draft.authorisedOn.trim();
  if (draft.funding.trim() !== "") out.funding = draft.funding.trim();
  if (draft.deedStatus === "signed" && draft.deedSignedOn.trim() !== "") {
    out.deedSignedOn = draft.deedSignedOn.trim();
  }
  if (draft.restrictionKind === "closed_until") {
    out.accessRestriction = { kind: "closed_until", until: draft.closedUntil.trim() };
  } else if (draft.restrictionKind === "staff_and_researchers") {
    out.accessRestriction = { kind: "staff_and_researchers" };
  }
  return out;
}

/** The form's fields that the server's problems are shown beside. */
export type FieldKey =
  | "number"
  | "source"
  | "sourceLabel"
  | "receivedOn"
  | "method"
  | "materials"
  | "restriction"
  | "restrictions"
  | "deedStatus"
  | "deedSignedOn"
  | "authorisedBy"
  | "authorisedOn"
  | "funding"
  | "records"
  | "note";

const FIELD_OF_PATH: Readonly<Record<string, FieldKey>> = {
  number: "number",
  sourceAgent: "source",
  receivedOn: "receivedOn",
  method: "method",
  materials: "materials",
  accessRestriction: "restriction",
  restrictions: "restrictions",
  deedStatus: "deedStatus",
  deedSignedOn: "deedSignedOn",
  authorisedBy: "authorisedBy",
  authorisedOn: "authorisedOn",
  funding: "funding",
  records: "records",
  note: "note",
};

/** The field a problem belongs to, or undefined for one about the whole accession. */
export function fieldOf(issue: Issue): FieldKey | undefined {
  const first = issue.path[0];
  if (first === "sourceAgent" && issue.path[1] === "label") return "sourceLabel";
  return typeof first === "string" ? FIELD_OF_PATH[first] : undefined;
}

/** The problems by field. */
export function errorsByField(issues: readonly Issue[]): Partial<Record<FieldKey, string[]>> {
  const out: Partial<Record<FieldKey, string[]>> = {};
  for (const i of issues) {
    const key = fieldOf(i);
    if (key === undefined) continue;
    (out[key] ??= []).push(i.message);
  }
  return out;
}

/** A day `YYYY-MM-DD` as the reader's locale writes it, or the text as given. */
export function dayText(day: string | undefined | null): string {
  if (day === undefined || day === null || day === "") return "";
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (m === null) return day;
  const date = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return date.toLocaleDateString(undefined, { dateStyle: "medium", timeZone: "UTC" });
}

/** One donor from `GET /api/donors` (T-073c1). */
export interface DonorListEntry {
  readonly agentId: string;
  readonly label: string;
  /** How many of their accessions the person may see. */
  readonly accessions: number;
  readonly lastReceivedOn: string | null;
  readonly hasContact: boolean;
}

export interface DonorList {
  readonly donors: readonly DonorListEntry[];
  /** False when the organization has more accessions than the server reads at once. */
  readonly complete: boolean;
}

/** A donor, gathered from the accessions they made. */
export interface DonorSummary {
  readonly agentId: string;
  readonly label: string;
  readonly accessions: readonly AccessionView[];
  /** The latest day anything of theirs was received. */
  readonly lastReceived: string;
}

/** The donors (source agents) of the accessions given, newest gift first. */
export function donorsOf(accessions: readonly AccessionView[]): DonorSummary[] {
  const byAgent = new Map<string, { label: string; list: AccessionView[]; last: string }>();
  for (const view of accessions) {
    const source = view.accession.sourceAgent;
    const entry = byAgent.get(source.recordId);
    if (entry === undefined) {
      byAgent.set(source.recordId, {
        label: source.label,
        list: [view],
        last: view.accession.receivedOn,
      });
    } else {
      entry.list.push(view);
      if (view.accession.receivedOn > entry.last) entry.last = view.accession.receivedOn;
    }
  }
  return [...byAgent.entries()]
    .map(([agentId, e]) => ({
      agentId,
      label: e.label,
      accessions: e.list,
      lastReceived: e.last,
    }))
    .sort((a, b) =>
      a.lastReceived === b.lastReceived
        ? a.label.localeCompare(b.label)
        : a.lastReceived < b.lastReceived
          ? 1
          : -1,
    );
}
