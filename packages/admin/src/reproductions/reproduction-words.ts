/**
 * Reproductions in the admin (S-630, D-711): the shapes the server sends and
 * what the forms send back. No words here: the screens take theirs from the
 * catalog.
 */
import type { Picked } from "../records/RecordPicker";

export const PURPOSES = [
  "private_study",
  "education",
  "publication",
  "exhibition",
  "broadcast",
  "website",
  "commercial",
  "in_house",
  "other",
] as const;
export const METHODS = [
  "scan",
  "photograph",
  "photocopy",
  "microfilm",
  "audio",
  "video",
  "three_d",
  "replica",
  "other",
] as const;

export interface RequestSummary {
  readonly id: string;
  readonly siteId: string;
  readonly status: string;
  readonly requester: string;
  readonly purpose: string;
  readonly askedOn: string;
  readonly neededBy: string | null;
  readonly items: number;
  readonly open: boolean;
  readonly late: boolean;
  readonly unpaid: boolean;
}

export interface Copy {
  readonly assetId: string | null;
  readonly reference: string;
  readonly note: string;
}

export interface Request {
  readonly status: string;
  readonly askedOn: string;
  readonly requester: string;
  readonly requesterId: string | null;
  readonly purpose: string;
  readonly details: string;
  readonly items: readonly { readonly recordId: string; readonly what: string }[];
  readonly neededBy: string | null;
  readonly decidedOn: string | null;
  readonly decision: string;
  readonly fee: { readonly amount: string; readonly currency: string } | null;
  readonly feePaidOn: string | null;
  readonly rightsId: string | null;
  readonly credit: string;
  readonly deliveredOn: string | null;
  readonly deliveredHow: string;
  readonly copies: readonly Copy[];
  readonly note: string;
}

export interface RequestView {
  readonly id: string;
  readonly siteId: string;
  readonly request: Request;
  readonly open: boolean;
  readonly version: number;
  readonly mayEdit: boolean;
  readonly mayDecide: boolean;
  readonly titles: Readonly<Record<string, string>>;
  readonly rights: readonly {
    readonly id: string;
    readonly siteId: string;
    readonly kind: string;
    readonly party: string;
    readonly holder: string;
    readonly state: string;
    readonly recordIds: readonly string[];
  }[];
  readonly history: readonly {
    readonly version: number;
    readonly savedBy: string;
    readonly savedAt: string;
  }[];
}

export interface CopyDetails {
  readonly maker: string;
  readonly makerId: string | null;
  readonly capturedOn: string | null;
  readonly method: string | null;
  readonly reference: string;
  readonly rightsHolder: string;
  readonly rightsNote: string;
  readonly note: string;
}

export interface CopyView {
  readonly reproduction: CopyDetails;
  readonly version: number;
  readonly mayEdit: boolean;
  readonly makerTitle: string | null;
  readonly history: readonly unknown[];
}

export const REQUESTS_KEY = ["reproduction-requests"] as const;

/** A request's own facts as the form holds them; its answer and copies have forms of their own. */
export interface RequestForm {
  readonly askedOn: string;
  readonly requester: string;
  readonly requesterRecord: Picked | undefined;
  readonly purpose: string;
  readonly details: string;
  readonly items: readonly (Picked & { readonly what: string })[];
  readonly neededBy: string;
  readonly amount: string;
  readonly currency: string;
  readonly feePaidOn: string;
  readonly rightsId: string;
  readonly credit: string;
  readonly note: string;
}

export const emptyRequest = (today: string): RequestForm => ({
  askedOn: today,
  requester: "",
  requesterRecord: undefined,
  purpose: "publication",
  details: "",
  items: [],
  neededBy: "",
  amount: "",
  currency: "USD",
  feePaidOn: "",
  rightsId: "",
  credit: "",
  note: "",
});

export function formOfRequest(view: RequestView, unseen: string): RequestForm {
  const r = view.request;
  const titleOf = (id: string) => view.titles[id] ?? unseen;
  return {
    askedOn: r.askedOn,
    requester: r.requester,
    requesterRecord:
      r.requesterId === null ? undefined : { id: r.requesterId, title: titleOf(r.requesterId) },
    purpose: r.purpose,
    details: r.details,
    items: r.items.map((i) => ({ id: i.recordId, title: titleOf(i.recordId), what: i.what })),
    neededBy: r.neededBy ?? "",
    amount: r.fee?.amount ?? "",
    currency: r.fee?.currency ?? "USD",
    feePaidOn: r.feePaidOn ?? "",
    rightsId: r.rightsId ?? "",
    credit: r.credit,
    note: r.note,
  };
}

const day = (text: string): string | null => (text.trim() === "" ? null : text.trim());

/** The form as the server takes it, over what the request already says. */
export function requestBody(form: RequestForm, before?: Request): Record<string, unknown> {
  const free = form.amount.trim() === "";
  return {
    ...before,
    askedOn: form.askedOn.trim(),
    requester: form.requester,
    requesterId: form.requesterRecord?.id ?? null,
    purpose: form.purpose,
    details: form.details,
    items: form.items.map((i) => ({ recordId: i.id, what: i.what })),
    neededBy: day(form.neededBy),
    fee: free ? null : { amount: form.amount.trim(), currency: form.currency.trim().toUpperCase() },
    feePaidOn: free ? null : day(form.feePaidOn),
    rightsId: form.rightsId === "" ? null : form.rightsId,
    credit: form.credit,
    note: form.note,
  };
}
