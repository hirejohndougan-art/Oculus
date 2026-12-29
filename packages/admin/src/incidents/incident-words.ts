/**
 * Damage and loss in the admin (S-628, D-673): the shapes the server sends
 * and the incident's form. No words here: the screens take theirs from the
 * catalog.
 */
import type { Picked } from "../records/RecordPicker";

export const KINDS = ["damage", "loss", "theft"] as const;
export const STATUSES = ["open", "closed"] as const;
export const OUTCOMES = ["damaged", "destroyed", "missing", "recovered", "unharmed"] as const;
export const TOLD_AS = ["owner", "lender", "insurer", "police", "other"] as const;
export const OBJECT_ID_KEYS = [
  "type",
  "materials",
  "measurements",
  "inscriptions",
  "distinguishing",
  "title",
  "subject",
  "date",
  "maker",
  "description",
] as const;
/** The most pictures one condition report names (core's `MAX_INCIDENT_PHOTOS`). */
export const MAX_CHOSEN = 20;
/** The most pictures one PDF draws (the server's limit). */
export const MAX_DRAWN = 10;

type Kind = (typeof KINDS)[number];
type Status = (typeof STATUSES)[number];

export interface IncidentSummary {
  readonly id: string;
  readonly siteId: string;
  readonly kind: Kind;
  readonly status: Status;
  readonly summary: string;
  readonly happenedOn: string;
  readonly objects: number;
  readonly untold: number;
}

export interface Told {
  readonly name: string;
  readonly as: string;
  readonly loanId: string | null;
  readonly toldOn: string | null;
  readonly note: string;
}

export interface Incident {
  readonly kind: Kind;
  readonly status: Status;
  readonly summary: string;
  readonly happenedOn: string;
  readonly reportedBy: string;
  readonly howFound: string;
  readonly objects: readonly {
    readonly recordId: string;
    readonly outcome: string;
    readonly note: string;
  }[];
  readonly cause: string;
  readonly done: string;
  readonly lessons: string;
  readonly told: readonly Told[];
}

export interface IncidentView {
  readonly id: string;
  readonly siteId: string;
  readonly incident: Incident;
  readonly version: number;
  readonly mayEdit: boolean;
  readonly titles: Readonly<Record<string, string>>;
  readonly reports: readonly {
    readonly recordId: string;
    readonly check: {
      readonly checkedOn: string;
      readonly checkedBy: string;
      readonly condition: string;
      readonly fitToMove?: boolean;
      readonly note?: string;
    };
    readonly photos: readonly { readonly id: string; readonly title: string }[];
  }[];
  readonly lenders: readonly {
    readonly loanId: string;
    readonly number: string;
    readonly lender: string;
  }[];
  readonly history: readonly {
    readonly version: number;
    readonly savedBy: string;
    readonly savedAt: string;
  }[];
}

export const INCIDENTS_KEY = ["incidents"] as const;

/** An incident as the form holds it: objects with their titles, days as text. */
export interface IncidentForm {
  readonly kind: string;
  readonly status: string;
  readonly summary: string;
  readonly happenedOn: string;
  readonly reportedBy: string;
  readonly howFound: string;
  readonly cause: string;
  readonly done: string;
  readonly lessons: string;
  readonly objects: readonly (Picked & { readonly outcome: string; readonly note: string })[];
  readonly told: readonly {
    readonly name: string;
    readonly as: string;
    readonly loanId: string | null;
    readonly toldOn: string;
    readonly note: string;
  }[];
}

export const emptyIncident = (today: string): IncidentForm => ({
  kind: "damage",
  status: "open",
  summary: "",
  happenedOn: today,
  reportedBy: "",
  howFound: "",
  cause: "",
  done: "",
  lessons: "",
  objects: [],
  told: [],
});

export function formOfIncident(view: IncidentView, unseen: string): IncidentForm {
  const i = view.incident;
  return {
    ...i,
    objects: i.objects.map((o) => ({
      id: o.recordId,
      title: view.titles[o.recordId] ?? unseen,
      outcome: o.outcome,
      note: o.note,
    })),
    told: i.told.map((p) => ({ ...p, toldOn: p.toldOn ?? "" })),
  };
}

/** The form as the server takes it. */
export function incidentBody(form: IncidentForm): Record<string, unknown> {
  return {
    ...form,
    happenedOn: form.happenedOn.trim(),
    objects: form.objects.map((o) => ({ recordId: o.id, outcome: o.outcome, note: o.note })),
    told: form.told.map((p) => ({ ...p, toldOn: p.toldOn.trim() === "" ? null : p.toldOn.trim() })),
  };
}
