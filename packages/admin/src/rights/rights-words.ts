/**
 * Rights records in the admin (S-629, D-710): the shapes the server sends
 * and the form's own. No words here: the screens take theirs from the
 * catalog.
 */
import type { Picked } from "../records/RecordPicker";

export const KINDS = ["right", "received", "granted"] as const;
export const STATUSES = ["asked", "active", "refused", "ended"] as const;
export const TYPES = [
  "copyright",
  "moral",
  "performance",
  "recording",
  "database",
  "design",
  "trademark",
  "publicity",
  "cultural",
  "other",
] as const;
export const HOLDERS = ["known", "unknown", "not_found"] as const;

export interface RightsSummary {
  readonly id: string;
  readonly siteId: string;
  readonly kind: string;
  readonly type: string;
  readonly status: string;
  readonly holder: string;
  readonly state: string;
  readonly party: string;
  readonly reference: string;
  readonly endsOn: string | null;
  readonly objects: number;
  readonly remindedAt: string | null;
  readonly mayEdit: boolean;
}

export interface RightsList {
  readonly rights: readonly RightsSummary[];
  readonly mayAdd: boolean;
}

export interface Search {
  readonly on: string;
  readonly where: string;
  readonly result: string;
}

export interface Rights {
  readonly kind: string;
  readonly status: string;
  readonly type: string;
  readonly holder: string;
  readonly party: string;
  readonly partyId: string | null;
  readonly searches: readonly Search[];
  readonly startsOn: string | null;
  readonly endsOn: string | null;
  readonly territory: string;
  readonly covers: string;
  readonly terms: string;
  readonly reference: string;
  readonly fee: { readonly amount: string; readonly currency: string } | null;
  readonly feePaidOn: string | null;
  readonly credit: string;
  readonly note: string;
  readonly remindDays: number;
  readonly objects: readonly string[];
}

export interface RightsView {
  readonly id: string;
  readonly siteId: string;
  readonly rights: Rights;
  readonly state: string;
  readonly version: number;
  readonly mayEdit: boolean;
  readonly titles: Readonly<Record<string, string>>;
  readonly remindedAt: string | null;
  readonly history: readonly {
    readonly version: number;
    readonly savedBy: string;
    readonly savedAt: string;
  }[];
}

export const RIGHTS_KEY = ["rights-records"] as const;

/** Whether one needs someone's attention now. */
export const isDue = (r: { readonly state: string }): boolean =>
  r.state === "ending" || r.state === "expired";

/** A rights record as the form holds it: every value as text, records with their titles. */
export interface RightsForm {
  readonly kind: string;
  readonly status: string;
  readonly type: string;
  readonly holder: string;
  readonly party: string;
  readonly partyRecord: Picked | undefined;
  readonly searches: readonly Search[];
  readonly startsOn: string;
  readonly endsOn: string;
  readonly territory: string;
  readonly covers: string;
  readonly terms: string;
  readonly reference: string;
  readonly amount: string;
  readonly currency: string;
  readonly feePaidOn: string;
  readonly credit: string;
  readonly note: string;
  readonly remindDays: string;
  readonly objects: readonly Picked[];
}

export const emptyRights = (object?: Picked): RightsForm => ({
  kind: "right",
  status: "active",
  type: "copyright",
  holder: "known",
  party: "",
  partyRecord: undefined,
  searches: [],
  startsOn: "",
  endsOn: "",
  territory: "",
  covers: "",
  terms: "",
  reference: "",
  amount: "",
  currency: "USD",
  feePaidOn: "",
  credit: "",
  note: "",
  remindDays: "60",
  objects: object === undefined ? [] : [object],
});

export function formOfRights(view: RightsView, unseen: string): RightsForm {
  const r = view.rights;
  const picked = (id: string): Picked => ({ id, title: view.titles[id] ?? unseen });
  return {
    kind: r.kind,
    status: r.status,
    type: r.type,
    holder: r.holder,
    party: r.party,
    partyRecord: r.partyId === null ? undefined : picked(r.partyId),
    searches: r.searches,
    startsOn: r.startsOn ?? "",
    endsOn: r.endsOn ?? "",
    territory: r.territory,
    covers: r.covers,
    terms: r.terms,
    reference: r.reference,
    amount: r.fee?.amount ?? "",
    currency: r.fee?.currency ?? "USD",
    feePaidOn: r.feePaidOn ?? "",
    credit: r.credit,
    note: r.note,
    remindDays: String(r.remindDays),
    objects: r.objects.map(picked),
  };
}

const day = (text: string): string | null => (text.trim() === "" ? null : text.trim());

/** The form as the server takes it: what doesn't fit the kind is left out. */
export function rightsBody(form: RightsForm): Record<string, unknown> {
  const isRight = form.kind === "right";
  const known = !isRight || form.holder === "known";
  const days = form.remindDays.trim();
  return {
    kind: form.kind,
    status: form.status,
    type: form.type,
    holder: isRight ? form.holder : "known",
    party: known ? form.party : "",
    partyId: known ? (form.partyRecord?.id ?? null) : null,
    searches: form.searches.map((s) => ({ ...s, on: s.on.trim() })),
    startsOn: day(form.startsOn),
    endsOn: day(form.endsOn),
    territory: form.territory,
    covers: form.covers,
    terms: form.terms,
    reference: form.reference,
    fee:
      isRight || form.amount.trim() === ""
        ? null
        : { amount: form.amount.trim(), currency: form.currency.trim().toUpperCase() },
    // Shown only with a fee: a day left behind an emptied fee can't be seen or cleared.
    feePaidOn: isRight || form.amount.trim() === "" ? null : day(form.feePaidOn),
    credit: form.credit,
    note: form.note,
    remindDays: /^\d{1,4}$/.test(days) ? Number(days) : days,
    objects: form.objects.map((o) => o.id),
  };
}
