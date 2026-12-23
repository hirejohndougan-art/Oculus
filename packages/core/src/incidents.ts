/**
 * Damage and loss (S-628, D-673; the Collections Trust's Spectrum 5.1 "Damage
 * and loss", no text copied): the pure rules for an incident that hurt or
 * took objects, and for describing a stolen one to the police. No reading,
 * no clock, no outside service.
 *
 * - **An incident** (`checkIncident`): damage, loss or theft; when, who
 *   reported it and how it was found; the objects and what became of each;
 *   the cause, what was done and what was learned; and who has to be told
 *   (owners, lenders, insurers, police), each with the day they were. It
 *   closes only when everyone listed has been told.
 * - **A description for the police** (`checkObjectDescription`), under the
 *   headings of Object ID, the international standard for describing
 *   cultural objects (created by the J. Paul Getty Trust, now ICOM's).
 *
 * STAFF ONLY. Its own entry point (`@oculus/core/incidents`), so start-up and
 * the admin do not carry it.
 */
import { careText, isCareDay } from "./care-tasks.js";
import { isPlainObject, issue, type Issue, type Validated } from "./issues.js";

export const INCIDENT_KINDS = ["damage", "loss", "theft"] as const;
export type IncidentKind = (typeof INCIDENT_KINDS)[number];
export const INCIDENT_STATUSES = ["open", "closed"] as const;
export type IncidentStatus = (typeof INCIDENT_STATUSES)[number];
/** What became of an object. */
export const OBJECT_OUTCOMES = [
  "damaged",
  "destroyed",
  "missing",
  "recovered",
  "unharmed",
] as const;
export type ObjectOutcome = (typeof OBJECT_OUTCOMES)[number];
/** Who is told. */
export const TOLD_AS = ["owner", "lender", "insurer", "police", "other"] as const;
export type ToldAs = (typeof TOLD_AS)[number];

export const MAX_INCIDENT_OBJECTS = 200;
export const MAX_INCIDENT_TOLD = 50;
export const MAX_INCIDENT_LINE = 200;
export const MAX_INCIDENT_TEXT = 5_000;
/** The most pictures one object's condition report in an incident has. */
export const MAX_INCIDENT_PHOTOS = 20;

export interface IncidentObject {
  readonly recordId: string;
  readonly outcome: ObjectOutcome;
  readonly note: string;
}
export interface IncidentTold {
  readonly name: string;
  readonly as: ToldAs;
  /** The loan of theirs it is about, or null. */
  readonly loanId: string | null;
  /** The day they were told, or null while they haven't been. */
  readonly toldOn: string | null;
  /** How, by whom, a case or claim number. */
  readonly note: string;
}
export interface Incident {
  readonly kind: IncidentKind;
  readonly status: IncidentStatus;
  /** One line saying what happened. */
  readonly summary: string;
  /** The day it happened, or was found, `YYYY-MM-DD`. */
  readonly happenedOn: string;
  readonly reportedBy: string;
  readonly howFound: string;
  readonly objects: readonly IncidentObject[];
  readonly cause: string;
  readonly done: string;
  readonly lessons: string;
  readonly told: readonly IncidentTold[];
}

export const INCIDENT_KEYS = [
  "kind",
  "status",
  "summary",
  "happenedOn",
  "reportedBy",
  "howFound",
  "objects",
  "cause",
  "done",
  "lessons",
  "told",
] as const;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

function lineOf(value: unknown, path: string, what: string, issues: Issue[]): string {
  const text = careText(value, path, what, MAX_INCIDENT_LINE, issues);
  if (text.includes("\n")) issues.push(issue([path], "line_break", `The ${what} is one line.`));
  return text;
}

/** A list's rows, each checked alone; its problems are put under the list and row. */
function rows<T>(
  input: unknown,
  list: string,
  max: number,
  keys: readonly string[],
  issues: Issue[],
  read: (row: Readonly<Record<string, unknown>>, found: Issue[]) => T,
): T[] {
  if (input === undefined) return [];
  if (!Array.isArray(input) || input.length > max) {
    issues.push(issue([list], "invalid_list", `${list} is a list of at most ${String(max)}.`));
    return [];
  }
  const out: T[] = [];
  input.forEach((row: unknown, i) => {
    const found: Issue[] = [];
    if (!isPlainObject(row) || Object.keys(row).some((k) => !keys.includes(k))) {
      found.push(issue([], "invalid_row", `Each is given as ${keys.join(", ")}.`));
    } else {
      out.push(read(row, found));
    }
    for (const f of found) issues.push(issue([list, i, ...f.path], f.code, f.message));
  });
  return out;
}

const choice = <T extends string>(
  value: unknown,
  known: readonly T[],
  path: string,
  issues: Issue[],
): T => {
  if (!(known as readonly unknown[]).includes(value)) {
    issues.push(issue([path], "invalid_choice", `${path} is one of: ${known.join(", ")}.`));
  }
  return value as T;
};

/** Checks an incident as a person sends it, seen on `today`; every problem found. */
export function checkIncident(
  input: Readonly<Record<string, unknown>>,
  today: string,
): Validated<Incident> {
  const issues: Issue[] = [];
  const kind = choice(input.kind, INCIDENT_KINDS, "kind", issues);
  const status = choice(input.status ?? "open", INCIDENT_STATUSES, "status", issues);
  const summary = lineOf(input.summary, "summary", "line saying what happened", issues);
  if (summary === "") issues.push(issue(["summary"], "required", "Say in a line what happened."));
  const happenedOn = input.happenedOn;
  if (!isCareDay(happenedOn) || happenedOn > today) {
    issues.push(
      issue(
        ["happenedOn"],
        "invalid_date",
        "The day it happened or was found is today or earlier, written YYYY-MM-DD.",
      ),
    );
  }
  const reportedBy = lineOf(input.reportedBy, "reportedBy", "name of who reported it", issues);
  if (reportedBy === "") issues.push(issue(["reportedBy"], "required", "Say who reported it."));
  const text = (key: string, what: string) =>
    careText(input[key], key, what, MAX_INCIDENT_TEXT, issues);
  const howFound = text("howFound", "account of how it was found");
  const cause = text("cause", "cause");
  const done = text("done", "account of what was done");
  const lessons = text("lessons", "lessons");
  const objects = rows<IncidentObject>(
    input.objects,
    "objects",
    MAX_INCIDENT_OBJECTS,
    ["recordId", "outcome", "note"],
    issues,
    (row, found) => {
      const recordId = row.recordId;
      if (typeof recordId !== "string" || !UUID.test(recordId)) {
        found.push(issue(["recordId"], "invalid_id", "Each object is a record's ID."));
      }
      return Object.freeze({
        recordId: String(recordId),
        outcome: choice(row.outcome, OBJECT_OUTCOMES, "outcome", found),
        note: careText(row.note, "note", "object's note", 1_000, found),
      });
    },
  );
  if (objects.length === 0 && issues.every((i) => i.path[0] !== "objects")) {
    issues.push(issue(["objects"], "required", "Name at least one object."));
  }
  if (new Set(objects.map((o) => o.recordId)).size !== objects.length) {
    issues.push(issue(["objects"], "duplicate", "Each object is named once."));
  }
  const told = rows<IncidentTold>(
    input.told,
    "told",
    MAX_INCIDENT_TOLD,
    ["name", "as", "loanId", "toldOn", "note"],
    issues,
    (row, found) => {
      const name = lineOf(row.name, "name", "name of who is told", found);
      if (name === "") found.push(issue(["name"], "required", "Say who is to be told."));
      const loanId = row.loanId ?? null;
      if (loanId !== null && (typeof loanId !== "string" || !UUID.test(loanId))) {
        found.push(issue(["loanId"], "invalid_id", "loanId is a loan's ID."));
      }
      const toldOn = row.toldOn ?? null;
      if (toldOn !== null && (!isCareDay(toldOn) || toldOn > today)) {
        found.push(
          issue(
            ["toldOn"],
            "invalid_date",
            "The day they were told is today or earlier, YYYY-MM-DD, or left out until then.",
          ),
        );
      }
      return Object.freeze({
        name,
        as: choice(row.as, TOLD_AS, "as", found),
        loanId: loanId as string | null,
        toldOn: toldOn as string | null,
        note: careText(row.note, "note", "note", 1_000, found),
      });
    },
  );
  if (status === "closed" && told.some((p) => p.toldOn === null)) {
    issues.push(
      issue(["status"], "untold", "Someone listed hasn't been told yet: tell them, then close it."),
    );
  }
  if (issues.length > 0) return { ok: false, issues };
  return {
    ok: true,
    value: Object.freeze({
      kind,
      status,
      summary,
      happenedOn: happenedOn as string,
      reportedBy,
      howFound,
      objects: Object.freeze(objects),
      cause,
      done,
      lessons,
      told: Object.freeze(told),
    }),
  };
}

/** Object ID's headings, in its order (photographs apart). */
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
export type ObjectIdKey = (typeof OBJECT_ID_KEYS)[number];
export type ObjectDescription = Readonly<Record<ObjectIdKey, string>>;

/** The headings in the English of the printed description. */
export const OBJECT_ID_WORDS: Readonly<Record<ObjectIdKey, string>> = Object.freeze({
  type: "Type of object",
  materials: "Materials and techniques",
  measurements: "Measurements",
  inscriptions: "Inscriptions and markings",
  distinguishing: "Distinguishing features",
  title: "Title",
  subject: "Subject",
  date: "Date or period",
  maker: "Maker",
  description: "Description",
});

/** The record fields each heading is first filled from, the first one a record has. */
export const OBJECT_ID_FIELDS: Readonly<Record<Exclude<ObjectIdKey, "title">, readonly string[]>> =
  Object.freeze({
    type: ["object_name", "object_type", "genre", "type", "classification"],
    materials: ["materials", "material", "medium", "techniques", "technique"],
    measurements: ["dimensions", "measurements", "dimension", "size", "extent"],
    inscriptions: ["inscriptions", "inscription", "marks"],
    distinguishing: ["distinguishing_features", "condition_notes"],
    subject: ["subjects", "subject", "depicts"],
    date: ["date", "production_date", "date_made", "date_created"],
    maker: ["makers", "maker", "creators", "creator", "artist"],
    description: ["description", "physical_description", "brief_description"],
  });

/** Checks a description for the police as a person sends it. */
export function checkObjectDescription(
  input: Readonly<Record<string, unknown>>,
): Validated<ObjectDescription> {
  const issues: Issue[] = [];
  const out = Object.fromEntries(
    OBJECT_ID_KEYS.map((key) => [
      key,
      careText(input[key], key, OBJECT_ID_WORDS[key].toLowerCase(), MAX_INCIDENT_TEXT, issues),
    ]),
  ) as Record<ObjectIdKey, string>;
  if (issues.length > 0) return { ok: false, issues };
  return { ok: true, value: Object.freeze(out) };
}
