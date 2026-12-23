/**
 * The NAGPRA mark on records (T-171b1, D-602; D-503's design, research in
 * docs/reports/2026-12-14-nagpra.md). Pure: the service stores it.
 *
 * A record may be marked **possibly NAGPRA-related**, with a category from
 * 43 CFR Part 10: human remains, an associated or unassociated funerary
 * object, a sacred object, an object of cultural patrimony, or undetermined.
 * A marked record, and every scan of it, is never public; its handling
 * instructions (storage, treatment, handling, from consultation) are shown
 * with it. Seeing the mark takes `nagpra.view`, changing it `nagpra.edit`.
 *
 * This is not legal advice: a museum's staff and the consulting parties
 * decide what the law requires; Oculus keeps the records and enforces the
 * restrictions staff set.
 */
import { isPlainObject, issue, type Issue, type Validated } from "./issues.js";

export const NAGPRA_CATEGORIES = [
  "human_remains",
  "associated_funerary_object",
  "unassociated_funerary_object",
  "sacred_object",
  "cultural_patrimony",
  "undetermined",
] as const;
export type NagpraCategory = (typeof NAGPRA_CATEGORIES)[number];

export function isNagpraCategory(value: unknown): value is NagpraCategory {
  return typeof value === "string" && (NAGPRA_CATEGORIES as readonly string[]).includes(value);
}

/** A note or handling instructions: at most this many characters. */
export const MAX_NAGPRA_TEXT = 4_000;

export interface NagpraMarkInput {
  readonly category: NagpraCategory;
  /** A staff note (where the identification came from, who to consult); empty for none. */
  readonly note: string;
  /** Storage, treatment and handling instructions from consultation; empty for none. */
  readonly handling: string;
}

/** C0 and C1 control characters and DEL, but newlines and tabs. */
function hasControl(text: string): boolean {
  for (const ch of text) {
    if (ch === "\n" || ch === "\r" || ch === "\t") continue;
    const code = ch.codePointAt(0) ?? 0;
    if (code < 0x20 || (code >= 0x7f && code <= 0x9f)) return true;
  }
  return false;
}

/** A mark as sent (untrusted): `{ category, note?, handling? }`, checked and normalized. */
export function validateNagpraMark(value: unknown): Validated<NagpraMarkInput> {
  if (!isPlainObject(value)) {
    return {
      ok: false,
      issues: [issue([], "invalid_mark", "A mark is { category, note?, handling? }.")],
    };
  }
  const issues: Issue[] = [];
  for (const key of Object.keys(value)) {
    if (!["category", "note", "handling"].includes(key)) {
      issues.push(issue([key], "unknown_field", "Only category, note and handling are given."));
    }
  }
  if (!isNagpraCategory(value.category)) {
    issues.push(
      issue(
        ["category"],
        "invalid_category",
        "The category is human remains, an associated or unassociated funerary object, a sacred object, an object of cultural patrimony, or undetermined.",
      ),
    );
  }
  const text = (key: "note" | "handling"): string => {
    const v = value[key];
    if (v === undefined || v === null) return "";
    if (typeof v !== "string" || hasControl(v)) {
      issues.push(issue([key], "invalid_text", `The ${key} is plain text.`));
      return "";
    }
    const t = v.normalize("NFC").replace(/\r\n?/gu, "\n").trim();
    if (Array.from(t).length > MAX_NAGPRA_TEXT) {
      issues.push(
        issue(
          [key],
          "too_long",
          `The ${key} is at most ${MAX_NAGPRA_TEXT.toLocaleString("en-US")} characters.`,
        ),
      );
      return "";
    }
    return t;
  };
  const note = text("note");
  const handling = text("handling");
  if (issues.length > 0) return { ok: false, issues };
  return {
    ok: true,
    value: Object.freeze({ category: value.category as NagpraCategory, note, handling }),
  };
}

// ---------------------------------------------------------------------------
// Consent (T-171b2, D-603)

/**
 * What a consent may allow. The law's three (43 CFR 10.1(d): exhibition,
 * access, research), with lending out and photography named on their own
 * (D-603): an outgoing loan needs `loan`; image requests `photography`.
 */
export const NAGPRA_CONSENT_USES = [
  "exhibition",
  "loan",
  "access",
  "research",
  "photography",
] as const;
export type NagpraConsentUse = (typeof NAGPRA_CONSENT_USES)[number];

export function isNagpraConsentUse(value: unknown): value is NagpraConsentUse {
  return typeof value === "string" && (NAGPRA_CONSENT_USES as readonly string[]).includes(value);
}

/** At most this many consulting parties named on one consent. */
export const MAX_CONSENT_PARTIES = 20;
/** A party's name: at most this many characters. */
export const MAX_CONSENT_PARTY = 200;
/** A withdrawal's reason: at most this many characters. */
export const MAX_CONSENT_REASON = 1_000;

export interface NagpraConsentInput {
  /** The consulting parties who gave it (Tribes, Native Hawaiian organizations, lineal descendants). */
  readonly parties: readonly string[];
  /** The day it was given, `YYYY-MM-DD`. */
  readonly givenOn: string;
  /** What it allows: one or more of `NAGPRA_CONSENT_USES`, in that order. */
  readonly uses: readonly NagpraConsentUse[];
  /** Its conditions (who may handle, how long, what may be shown); empty for none. */
  readonly conditions: string;
  /** The last day it allows anything, `YYYY-MM-DD`, or null for no end. */
  readonly endsOn: string | null;
}

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/u;

/** A real calendar day `YYYY-MM-DD`, years 1000 to 9999 (so days compare as text). */
export function isConsentDay(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const m = DAY.exec(value);
  if (m === null) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (y < 1000 || mo < 1 || mo > 12 || d < 1) return false;
  return d <= new Date(Date.UTC(y, mo, 0)).getUTCDate();
}

/** Text as sent, checked and normalized; "" for none (shared with nagpra-requests.ts). */
export function nagpraText(
  v: unknown,
  path: (string | number)[],
  max: number,
  issues: Issue[],
  oneLine: boolean,
): string {
  return plain(v, path, max, issues, oneLine);
}

function plain(
  v: unknown,
  path: (string | number)[],
  max: number,
  issues: Issue[],
  oneLine: boolean,
): string {
  if (v === undefined || v === null) return "";
  if (typeof v !== "string" || hasControl(v) || (oneLine && /[\r\n\t]/u.test(v))) {
    issues.push(issue(path, "invalid_text", oneLine ? "Plain text on one line." : "Plain text."));
    return "";
  }
  const t = v.normalize("NFC").replace(/\r\n?/gu, "\n").trim();
  if (Array.from(t).length > max) {
    issues.push(issue(path, "too_long", `At most ${max.toLocaleString("en-US")} characters.`));
    return "";
  }
  return t;
}

/**
 * A consent as sent (untrusted): `{ parties, givenOn, uses, conditions?,
 * endsOn? }`, checked and normalized. Not legal advice: staff record what
 * the consulting parties agreed; Oculus enforces it.
 */
export function validateNagpraConsent(value: unknown): Validated<NagpraConsentInput> {
  if (!isPlainObject(value)) {
    return {
      ok: false,
      issues: [
        issue(
          [],
          "invalid_consent",
          "A consent is { parties, givenOn, uses, conditions?, endsOn? }.",
        ),
      ],
    };
  }
  const issues: Issue[] = [];
  for (const key of Object.keys(value)) {
    if (!["parties", "givenOn", "uses", "conditions", "endsOn"].includes(key)) {
      issues.push(
        issue(
          [key],
          "unknown_field",
          "Only parties, givenOn, uses, conditions and endsOn are given.",
        ),
      );
    }
  }
  const parties: string[] = [];
  if (
    !Array.isArray(value.parties) ||
    value.parties.length < 1 ||
    value.parties.length > MAX_CONSENT_PARTIES
  ) {
    issues.push(
      issue(
        ["parties"],
        "invalid_parties",
        `Name the consulting parties who gave it: 1 to ${String(MAX_CONSENT_PARTIES)}.`,
      ),
    );
  } else {
    const seen = new Set<string>();
    value.parties.forEach((p: unknown, i: number) => {
      if (typeof p !== "string") {
        issues.push(issue(["parties", i], "invalid_text", "A party's name is plain text."));
        return;
      }
      const before = issues.length;
      const name = plain(p, ["parties", i], MAX_CONSENT_PARTY, issues, true);
      if (issues.length > before) return;
      if (name === "") {
        issues.push(issue(["parties", i], "empty", "A party has a name."));
        return;
      }
      const key = name.toLocaleLowerCase("en-US");
      if (seen.has(key)) {
        issues.push(issue(["parties", i], "duplicate", "Each party is named once."));
        return;
      }
      seen.add(key);
      parties.push(name);
    });
  }
  if (!isConsentDay(value.givenOn)) {
    issues.push(issue(["givenOn"], "invalid_day", "The day it was given, as YYYY-MM-DD."));
  }
  let uses: NagpraConsentUse[] = [];
  if (!Array.isArray(value.uses) || value.uses.length < 1) {
    issues.push(
      issue(
        ["uses"],
        "invalid_uses",
        "Say what it allows: exhibition, loan, access, research or photography.",
      ),
    );
  } else if (!value.uses.every(isNagpraConsentUse)) {
    issues.push(
      issue(
        ["uses"],
        "invalid_uses",
        "The uses are exhibition, loan, access, research and photography.",
      ),
    );
  } else {
    const given = new Set<string>(value.uses as string[]);
    uses = NAGPRA_CONSENT_USES.filter((u) => given.has(u));
  }
  const conditions = plain(value.conditions, ["conditions"], MAX_NAGPRA_TEXT, issues, false);
  let endsOn: string | null = null;
  if (value.endsOn !== undefined && value.endsOn !== null) {
    if (!isConsentDay(value.endsOn)) {
      issues.push(
        issue(["endsOn"], "invalid_day", "The last day it allows anything, as YYYY-MM-DD."),
      );
    } else if (isConsentDay(value.givenOn) && value.endsOn < value.givenOn) {
      issues.push(issue(["endsOn"], "ends_before_given", "It can't end before it was given."));
    } else {
      endsOn = value.endsOn;
    }
  }
  if (issues.length > 0) return { ok: false, issues };
  return {
    ok: true,
    value: Object.freeze({
      parties: Object.freeze(parties),
      givenOn: value.givenOn as string,
      uses: Object.freeze(uses),
      conditions,
      endsOn,
    }),
  };
}

/** A withdrawal's reason as sent (untrusted): plain text, 1 to `MAX_CONSENT_REASON` characters. */
export function validateConsentWithdrawal(value: unknown): Validated<{ readonly reason: string }> {
  const issues: Issue[] = [];
  if (!isPlainObject(value) || Object.keys(value).some((k) => k !== "reason")) {
    return { ok: false, issues: [issue([], "invalid_request", "Give { reason }.")] };
  }
  const reason = plain(value.reason, ["reason"], MAX_CONSENT_REASON, issues, false);
  if (issues.length === 0 && reason === "") {
    issues.push(issue(["reason"], "empty", "Say why it is withdrawn."));
  }
  if (issues.length > 0) return { ok: false, issues };
  return { ok: true, value: Object.freeze({ reason }) };
}

/**
 * Whether a consent allows `use` on `day` (`YYYY-MM-DD`): given on or before
 * that day, not ended before it, not withdrawn, and naming that use.
 */
export function consentAllows(
  consent: {
    readonly givenOn: string;
    readonly endsOn: string | null;
    readonly uses: readonly string[];
    readonly withdrawnAt: string | null;
  },
  use: NagpraConsentUse,
  day: string,
): boolean {
  return (
    consent.withdrawnAt === null &&
    consent.uses.includes(use) &&
    consent.givenOn <= day &&
    (consent.endsOn === null || consent.endsOn >= day)
  );
}

// ---------------------------------------------------------------------------
// Federal business days (43 CFR 10.1(f), T-171c, D-607)

/** `YYYY-MM-DD` of a UTC date. */
function dayText(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function utc(year: number, month: number, day: number): Date {
  return new Date(Date.UTC(year, month - 1, day));
}

/** The `nth` (1-based) `weekday` (0 Sunday) of a month, or the last when `nth` is -1. */
function nthWeekday(year: number, month: number, weekday: number, nth: number): Date {
  if (nth === -1) {
    const last = utc(year, month + 1, 0);
    const back = (last.getUTCDay() - weekday + 7) % 7;
    return utc(year, month, last.getUTCDate() - back);
  }
  const first = utc(year, month, 1);
  const ahead = (weekday - first.getUTCDay() + 7) % 7;
  return utc(year, month, 1 + ahead + (nth - 1) * 7);
}

/** A fixed-date holiday's observed day: Saturday's on the Friday before, Sunday's on the Monday after (5 U.S.C. 6103(b)). */
function observed(date: Date): Date {
  const wd = date.getUTCDay();
  if (wd === 6) return new Date(date.getTime() - 86_400_000);
  if (wd === 0) return new Date(date.getTime() + 86_400_000);
  return date;
}

/**
 * The Federal holidays (5 U.S.C. 6103(a)) observed in `year`, `YYYY-MM-DD`,
 * in order: New Year's Day, Birthday of Martin Luther King Jr. (from 1986),
 * Washington's Birthday, Memorial Day, Juneteenth (from 2021), Independence
 * Day, Labor Day, Columbus Day, Veterans Day, Thanksgiving and Christmas.
 * A next New Year's Day on a Saturday is observed on 31 December of this
 * year. Inauguration Day (only around Washington, D.C.) is left out.
 * The rules as they stand since 1971 (Monday holidays); earlier years are
 * worked out by the same rules.
 */
export function federalHolidays(year: number): readonly string[] {
  if (!Number.isInteger(year) || year < 1000 || year > 9999) return [];
  const days: Date[] = [];
  const jan1 = utc(year, 1, 1);
  // A Saturday New Year's Day is observed in the year before.
  if (jan1.getUTCDay() !== 6) days.push(observed(jan1));
  if (year >= 1986) days.push(nthWeekday(year, 1, 1, 3));
  days.push(nthWeekday(year, 2, 1, 3));
  days.push(nthWeekday(year, 5, 1, -1));
  if (year >= 2021) days.push(observed(utc(year, 6, 19)));
  days.push(observed(utc(year, 7, 4)));
  days.push(nthWeekday(year, 9, 1, 1));
  days.push(nthWeekday(year, 10, 1, 2));
  days.push(observed(utc(year, 11, 11)));
  days.push(nthWeekday(year, 11, 4, 4));
  days.push(observed(utc(year, 12, 25)));
  if (year < 9999 && utc(year + 1, 1, 1).getUTCDay() === 6) days.push(utc(year, 12, 31));
  return Object.freeze(days.map(dayText).sort());
}

/** Whether `day` (`YYYY-MM-DD`) is a Saturday, a Sunday or an observed Federal holiday. */
export function isFederalNonBusinessDay(day: string): boolean {
  if (!isConsentDay(day)) return false;
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  const wd = utc(y, m, d).getUTCDay();
  if (wd === 0 || wd === 6) return true;
  return federalHolidays(y).includes(day);
}

/**
 * `day`, or the next business day when it falls on a weekend or a Federal
 * holiday (43 CFR 10.1(f): a deadline on such a day moves to the next
 * business day).
 */
export function nextFederalBusinessDay(day: string): string {
  if (!isConsentDay(day)) throw new TypeError("not a day");
  let at = day;
  // At most a weekend and a holiday in a row: never more than a few steps.
  for (let i = 0; i < 10 && isFederalNonBusinessDay(at); i += 1) at = addDays(at, 1);
  return at;
}

/** `day` plus `days` calendar days. */
export function addDays(day: string, days: number): string {
  if (!isConsentDay(day) || !Number.isInteger(days)) throw new TypeError("not a day");
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  const out = dayText(new Date(utc(y, m, d).getTime() + days * 86_400_000));
  if (!isConsentDay(out)) throw new TypeError("out of range");
  return out;
}

/** `day` plus `months` months, the day kept or, past the month's end, its last day (31 Aug + 6 months = 28 or 29 Feb). */
export function addMonths(day: string, months: number): string {
  if (!isConsentDay(day) || !Number.isInteger(months)) throw new TypeError("not a day");
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  const index = y * 12 + (m - 1) + months;
  const year = Math.floor(index / 12);
  if (year < 1000 || year > 9999) throw new TypeError("out of range");
  const month = (index % 12) + 1;
  const last = utc(year, month + 1, 0).getUTCDate();
  return dayText(utc(year, month, Math.min(d, last)));
}

// ---------------------------------------------------------------------------
// Summaries and inventories (43 CFR 10.9, 10.10; T-171c, D-607)

/** A summary (10.9: unassociated funerary objects, sacred objects, cultural patrimony) or an inventory (10.10: human remains and associated funerary objects). */
export const NAGPRA_DOCUMENT_KINDS = ["summary", "inventory"] as const;
export type NagpraDocumentKind = (typeof NAGPRA_DOCUMENT_KINDS)[number];

/**
 * What starts the clock: acquiring possession or control (a transfer
 * included), locating items thought lost, or first receiving Federal funds;
 * for an inventory, also one submitted before the rule whose notice of
 * inventory completion wasn't published by 12 January 2024.
 */
export const NAGPRA_SITUATIONS = [
  "acquired",
  "located",
  "federal_funds",
  "submitted_before_2024",
] as const;
export type NagpraSituation = (typeof NAGPRA_SITUATIONS)[number];

/** An inventory entry's determination (10.10(c)). */
export const NAGPRA_DETERMINATIONS = [
  "lineal_descendant",
  "clearly_identified",
  "reasonably_identified",
  "none",
] as const;
export type NagpraDetermination = (typeof NAGPRA_DETERMINATIONS)[number];

/** The mark categories each kind lists (an undetermined mark fits either). */
export const NAGPRA_DOCUMENT_CATEGORIES: Readonly<
  Record<NagpraDocumentKind, readonly NagpraCategory[]>
> = Object.freeze({
  summary: Object.freeze([
    "unassociated_funerary_object",
    "sacred_object",
    "cultural_patrimony",
    "undetermined",
  ] as NagpraCategory[]),
  inventory: Object.freeze([
    "human_remains",
    "associated_funerary_object",
    "undetermined",
  ] as NagpraCategory[]),
});

/** The fixed deadline for an inventory submitted before the rule without a published notice. */
export const NAGPRA_PRE_2024_INVENTORY_DUE = "2029-01-10";

/** The months each situation allows (10.9(c), 10.10(d)). */
const DEADLINE_MONTHS: Readonly<
  Record<NagpraDocumentKind, Partial<Record<NagpraSituation, number>>>
> = {
  summary: { acquired: 6, located: 6, federal_funds: 36 },
  inventory: { acquired: 24, located: 24, federal_funds: 60 },
};

export function isNagpraSituationFor(kind: NagpraDocumentKind, situation: unknown): boolean {
  if (typeof situation !== "string") return false;
  if (situation === "submitted_before_2024") return kind === "inventory";
  return (NAGPRA_SITUATIONS as readonly string[]).includes(situation);
}

/**
 * The deadline Oculus works out (the staff may set another): for a summary,
 * 6 months after acquiring or locating, 3 years after first Federal funds;
 * for an inventory, 2 years, 5 years, or 10 January 2029 for one submitted
 * before the rule; then moved past a weekend or Federal holiday (10.1(f)).
 * Not legal advice: the staff check it against the rule.
 */
export function nagpraDueDay(
  kind: NagpraDocumentKind,
  situation: NagpraSituation,
  situationOn: string | null,
): string {
  return nextFederalBusinessDay(nagpraDeadlineDay(kind, situation, situationOn));
}

/**
 * The deadline's own day, before 10.1(f) moves it past a weekend or Federal
 * holiday: a request that comes before a summary's deadline is dated that day
 * (10.9(d)(1), T-171e).
 */
export function nagpraDeadlineDay(
  kind: NagpraDocumentKind,
  situation: NagpraSituation,
  situationOn: string | null,
): string {
  if (situation === "submitted_before_2024") {
    if (kind !== "inventory") throw new TypeError("only an inventory");
    return NAGPRA_PRE_2024_INVENTORY_DUE;
  }
  const months = DEADLINE_MONTHS[kind][situation];
  if (months === undefined || situationOn === null) throw new TypeError("no deadline");
  return addMonths(situationOn, months);
}

/** The notice of inventory completion's deadline: 6 months after the inventory is completed (10.10(e)). */
export function noticeOfCompletionDue(completedOn: string): string {
  return nextFederalBusinessDay(addMonths(completedOn, 6));
}

export const MAX_NAGPRA_DOCUMENT_TITLE = 300;
/** At most this many entries in one summary or inventory. */
export const MAX_NAGPRA_DOCUMENT_ITEMS = 5_000;
/** A count of individuals or objects: at most this. */
export const MAX_NAGPRA_COUNT = 1_000_000;
/** Parties agreeing to an extension: at most this many. */
export const MAX_EXTENSION_PARTIES = 50;

export interface NagpraDocumentInput {
  readonly title: string;
  readonly situation: NagpraSituation;
  /** The day the clock started; null only for `submitted_before_2024`. */
  readonly situationOn: string | null;
  /** The estimated number and a description (a summary), or an overview (an inventory). */
  readonly description: string;
  /** The geographical location (provenience). */
  readonly location: string;
  /** The acquisition history (provenance). */
  readonly acquisition: string;
  /** Any hazardous substance treatment. */
  readonly hazards: string;
  /** Other information. */
  readonly other: string;
}

const DOCUMENT_TEXTS = ["description", "location", "acquisition", "hazards", "other"] as const;

/**
 * A summary's or inventory's own fields as sent (untrusted), checked for
 * `kind`: `{ title, situation, situationOn?, description?, location?,
 * acquisition?, hazards?, other? }`.
 */
export function validateNagpraDocument(
  kind: NagpraDocumentKind,
  value: unknown,
): Validated<NagpraDocumentInput> {
  if (!isPlainObject(value)) {
    return {
      ok: false,
      issues: [issue([], "invalid_document", "Give the title, situation and its day.")],
    };
  }
  const issues: Issue[] = [];
  const allowed = ["title", "situation", "situationOn", ...DOCUMENT_TEXTS];
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) {
      issues.push(issue([key], "unknown_field", `Only ${allowed.join(", ")} are given.`));
    }
  }
  const before = issues.length;
  const title = plain(value.title, ["title"], MAX_NAGPRA_DOCUMENT_TITLE, issues, true);
  if (issues.length === before && title === "") {
    issues.push(issue(["title"], "empty", "Give it a title."));
  }
  let situation: NagpraSituation = "acquired";
  if (!isNagpraSituationFor(kind, value.situation)) {
    issues.push(
      issue(
        ["situation"],
        "invalid_situation",
        kind === "inventory"
          ? "What started the clock: acquired, located, federal_funds or submitted_before_2024."
          : "What started the clock: acquired, located or federal_funds.",
      ),
    );
  } else {
    situation = value.situation as NagpraSituation;
  }
  let situationOn: string | null = null;
  if (situation === "submitted_before_2024") {
    if (value.situationOn !== undefined && value.situationOn !== null) {
      issues.push(
        issue(["situationOn"], "not_needed", "An inventory submitted before 2024 has no day."),
      );
    }
  } else if (!isConsentDay(value.situationOn)) {
    issues.push(issue(["situationOn"], "invalid_day", "The day the clock started, as YYYY-MM-DD."));
  } else {
    situationOn = value.situationOn;
  }
  const texts: Record<string, string> = {};
  for (const key of DOCUMENT_TEXTS) {
    texts[key] = plain(value[key], [key], MAX_NAGPRA_TEXT, issues, false);
  }
  if (issues.length > 0) return { ok: false, issues };
  return {
    ok: true,
    value: Object.freeze({
      title,
      situation,
      situationOn,
      description: texts.description ?? "",
      location: texts.location ?? "",
      acquisition: texts.acquisition ?? "",
      hazards: texts.hazards ?? "",
      other: texts.other ?? "",
    }),
  };
}

export interface NagpraDocumentItemInput {
  /** Individuals (an inventory's entry); null for a summary's. */
  readonly individuals: number | null;
  /** Objects: associated funerary objects (an inventory), or the estimated number (a summary). */
  readonly objects: number;
  /** An inventory entry's determination, or null while not made (always null for a summary). */
  readonly determination: NagpraDetermination | null;
  readonly note: string;
}

function count(v: unknown, path: string, issues: Issue[]): number {
  if (v === undefined || v === null) return 0;
  if (typeof v !== "number" || !Number.isInteger(v) || v < 0 || v > MAX_NAGPRA_COUNT) {
    issues.push(
      issue(
        [path],
        "invalid_count",
        `A whole number from 0 to ${MAX_NAGPRA_COUNT.toLocaleString("en-US")}.`,
      ),
    );
    return 0;
  }
  return v;
}

/** An entry's details as sent (untrusted): `{ individuals?, objects?, determination?, note? }`. */
export function validateNagpraDocumentItem(
  kind: NagpraDocumentKind,
  value: unknown,
): Validated<NagpraDocumentItemInput> {
  if (!isPlainObject(value)) {
    return { ok: false, issues: [issue([], "invalid_item", "Give the entry's counts.")] };
  }
  const issues: Issue[] = [];
  const allowed =
    kind === "inventory"
      ? ["individuals", "objects", "determination", "note"]
      : ["objects", "note"];
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) {
      issues.push(
        issue(
          [key],
          "unknown_field",
          kind === "inventory"
            ? "Only individuals, objects, determination and note are given."
            : "A summary's entry has only objects and note.",
        ),
      );
    }
  }
  const individuals = kind === "inventory" ? count(value.individuals, "individuals", issues) : null;
  const objects = count(value.objects, "objects", issues);
  let determination: NagpraDetermination | null = null;
  if (kind === "inventory" && value.determination !== undefined && value.determination !== null) {
    if (
      typeof value.determination !== "string" ||
      !(NAGPRA_DETERMINATIONS as readonly string[]).includes(value.determination)
    ) {
      issues.push(
        issue(
          ["determination"],
          "invalid_determination",
          "The determination is lineal_descendant, clearly_identified, reasonably_identified or none.",
        ),
      );
    } else {
      determination = value.determination as NagpraDetermination;
    }
  }
  const note = plain(value.note, ["note"], MAX_NAGPRA_TEXT, issues, false);
  if (issues.length > 0) return { ok: false, issues };
  return { ok: true, value: Object.freeze({ individuals, objects, determination, note }) };
}

export const NAGPRA_EXTENSION_OUTCOMES = ["requested", "granted", "denied"] as const;
export type NagpraExtensionOutcome = (typeof NAGPRA_EXTENSION_OUTCOMES)[number];

export interface NagpraExtensionInput {
  /** The day it was asked for: before the deadline (10.9(c), 10.10(d)). */
  readonly requestedOn: string;
  /** The consulting parties who agreed in writing (a majority is needed; T-171d names them). */
  readonly agreedBy: readonly string[];
  /** The plan to finish. */
  readonly plan: string;
  /** The funding proposal. */
  readonly funding: string;
}

/** An extension's request as sent (untrusted): `{ requestedOn, agreedBy, plan, funding? }`. */
export function validateNagpraExtension(value: unknown): Validated<NagpraExtensionInput> {
  if (!isPlainObject(value)) {
    return {
      ok: false,
      issues: [issue([], "invalid_extension", "Give requestedOn, agreedBy, plan and funding.")],
    };
  }
  const issues: Issue[] = [];
  for (const key of Object.keys(value)) {
    if (!["requestedOn", "agreedBy", "plan", "funding"].includes(key)) {
      issues.push(
        issue([key], "unknown_field", "Only requestedOn, agreedBy, plan and funding are given."),
      );
    }
  }
  if (!isConsentDay(value.requestedOn)) {
    issues.push(issue(["requestedOn"], "invalid_day", "The day it was asked for, as YYYY-MM-DD."));
  }
  const agreedBy: string[] = [];
  if (
    !Array.isArray(value.agreedBy) ||
    value.agreedBy.length < 1 ||
    value.agreedBy.length > MAX_EXTENSION_PARTIES
  ) {
    issues.push(
      issue(
        ["agreedBy"],
        "invalid_parties",
        `Name the consulting parties who agreed in writing: 1 to ${String(MAX_EXTENSION_PARTIES)}.`,
      ),
    );
  } else {
    const seen = new Set<string>();
    value.agreedBy.forEach((p: unknown, i: number) => {
      const before = issues.length;
      if (typeof p !== "string") {
        issues.push(issue(["agreedBy", i], "invalid_text", "A party's name is plain text."));
        return;
      }
      const name = plain(p, ["agreedBy", i], MAX_CONSENT_PARTY, issues, true);
      if (issues.length > before) return;
      if (name === "") {
        issues.push(issue(["agreedBy", i], "empty", "A party has a name."));
        return;
      }
      const key = name.toLocaleLowerCase("en-US");
      if (seen.has(key)) {
        issues.push(issue(["agreedBy", i], "duplicate", "Each party is named once."));
        return;
      }
      seen.add(key);
      agreedBy.push(name);
    });
  }
  const before = issues.length;
  const plan = plain(value.plan, ["plan"], MAX_NAGPRA_TEXT, issues, false);
  if (issues.length === before && plan === "") {
    issues.push(issue(["plan"], "empty", "An extension needs a plan to finish."));
  }
  const funding = plain(value.funding, ["funding"], MAX_NAGPRA_TEXT, issues, false);
  if (issues.length > 0) return { ok: false, issues };
  return {
    ok: true,
    value: Object.freeze({
      requestedOn: value.requestedOn as string,
      agreedBy: Object.freeze(agreedBy),
      plan,
      funding,
    }),
  };
}

// ---------------------------------------------------------------------------
// Reminders and drafted notices (T-171c2). Nothing is sent (D-004): staff see
// the reminders in the admin and copy the drafts into their own notices.

/** How near a deadline is, on the organization's day (D-103). */
export type NagpraReminder = "overdue" | "within_30_days" | "within_90_days";

/** The days ahead of a deadline the reminders start: 90 days, then 30. */
export const NAGPRA_REMINDER_DAYS = Object.freeze([90, 30] as const);

/** Whole days from `from` to `to` (negative when `to` is earlier). */
export function daysFrom(from: string, to: string): number {
  if (!isConsentDay(from) || !isConsentDay(to)) throw new TypeError("not a day");
  const ms = (day: string) => {
    const [y, m, d] = day.split("-").map(Number) as [number, number, number];
    return utc(y, m, d).getTime();
  };
  return Math.round((ms(to) - ms(from)) / 86_400_000);
}

/**
 * The reminder for a deadline on `today`: overdue once the day has passed,
 * then within 30 days, within 90 days, or none. A deadline met (`done`) has none.
 */
export function nagpraReminder(dueOn: string, today: string, done = false): NagpraReminder | null {
  if (done) return null;
  const left = daysFrom(today, dueOn);
  if (left < 0) return "overdue";
  if (left <= NAGPRA_REMINDER_DAYS[1]) return "within_30_days";
  if (left <= NAGPRA_REMINDER_DAYS[0]) return "within_90_days";
  return null;
}

/** What a drafted notice is made from: the document as the staff API shows it. */
export interface NagpraNoticeSource {
  readonly kind: NagpraDocumentKind;
  readonly title: string;
  readonly description: string;
  readonly location: string;
  readonly acquisition: string;
  readonly hazards: string;
  readonly entries: readonly {
    readonly title: string | null;
    readonly individuals: number | null;
    readonly objects: number;
    readonly determination: string | null;
  }[];
  /** The museum or institution's name. */
  readonly institution: string;
  /** Who to write to: a name, address, phone and email, as staff give it. */
  readonly contact: string;
  /** Who it is repatriated to (10.9(f)(2)(iii), T-171e); left out: staff fill it in. */
  readonly requestors?: string;
}

/** What staff still have to write is marked like this in a draft. */
export const NAGPRA_DRAFT_GAP = "[to be completed by staff]";

const DETERMINATION_WORDS: Readonly<Record<NagpraDetermination, string>> = {
  lineal_descendant: "a lineal descendant has been identified",
  clearly_identified: "cultural affiliation is clearly identified",
  reasonably_identified: "cultural affiliation is reasonably identified",
  none: "no lineal descendant or culturally affiliated group could be identified",
};

function filled(text: string): string {
  const out = text.trim();
  return out === "" ? NAGPRA_DRAFT_GAP : out;
}

function amount(n: number, one: string, many: string): string {
  return `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
}

function totalsOf(source: NagpraNoticeSource): { individuals: number; objects: number } {
  let individuals = 0;
  let objects = 0;
  for (const e of source.entries) {
    individuals += e.individuals ?? 0;
    objects += e.objects;
  }
  return { individuals, objects };
}

function determinationLines(source: NagpraNoticeSource): string[] {
  const lines: string[] = [];
  for (const e of source.entries) {
    const what =
      e.determination !== null && e.determination in DETERMINATION_WORDS
        ? DETERMINATION_WORDS[e.determination as NagpraDetermination]
        : `no determination made yet ${NAGPRA_DRAFT_GAP}`;
    const given = e.title?.trim() ?? "";
    const name = given === "" ? "An item not shown here" : given;
    const counts =
      source.kind === "inventory"
        ? `${amount(e.individuals ?? 0, "individual", "individuals")}, ${amount(e.objects, "associated funerary object", "associated funerary objects")}`
        : amount(e.objects, "object", "objects");
    lines.push(`- ${name} (${counts}): ${what}.`);
  }
  if (lines.length === 0) lines.push(`- ${NAGPRA_DRAFT_GAP}`);
  return lines;
}

/**
 * A draft of the notice of inventory completion (43 CFR 10.10(e)) for staff
 * to edit: the abstract, the determinations, the totals and the contact.
 * Plain text; not legal advice, and nothing is sent or published by Oculus.
 */
export function draftNoticeOfInventoryCompletion(source: NagpraNoticeSource): string {
  const totals = totalsOf(source);
  return [
    `Notice of Inventory Completion: ${filled(source.institution)}`,
    "",
    "SUMMARY",
    `${filled(source.institution)} has completed an inventory of human remains and associated funerary objects ("${filled(source.title)}") and has determined the cultural affiliation set out below.`,
    "",
    "ABSTRACT OF INFORMATION AVAILABLE",
    `Where they were removed: ${filled(source.location)}`,
    `How they were acquired: ${filled(source.acquisition)}`,
    `Hazardous substances known to have been used to treat them: ${filled(source.hazards)}`,
    "",
    "DETERMINATIONS",
    ...determinationLines(source),
    "",
    `In all: ${amount(totals.individuals, "individual", "individuals")} of Native American ancestry and ${amount(totals.objects, "associated funerary object", "associated funerary objects")}.`,
    "",
    "REQUESTS FOR REPATRIATION",
    `Written requests for repatriation may be sent to the contact below. Repatriation may occur on or after ${NAGPRA_DRAFT_GAP} (30 days after this notice is published).`,
    "",
    "CONTACT",
    filled(source.contact),
  ].join("\n");
}

/**
 * A draft of the notice of intended repatriation (43 CFR 10.9(f)) for staff
 * to edit, as above.
 */
export function draftNoticeOfIntendedRepatriation(source: NagpraNoticeSource): string {
  const totals = totalsOf(source);
  const what =
    source.kind === "inventory"
      ? `${amount(totals.individuals, "individual", "individuals")} of Native American ancestry and ${amount(totals.objects, "associated funerary object", "associated funerary objects")}`
      : `${amount(totals.objects, "cultural item", "cultural items")} (unassociated funerary objects, sacred objects or objects of cultural patrimony)`;
  return [
    `Notice of Intended Repatriation: ${filled(source.institution)}`,
    "",
    "SUMMARY",
    `${filled(source.institution)} intends to repatriate ${what} listed in "${filled(source.title)}" to ${filled(source.requestors ?? "")}.`,
    "",
    "ABSTRACT OF INFORMATION AVAILABLE",
    filled(source.description),
    `Where they were removed: ${filled(source.location)}`,
    `How they were acquired: ${filled(source.acquisition)}`,
    `Hazardous substances known to have been used to treat them: ${filled(source.hazards)}`,
    "",
    "DETERMINATIONS",
    ...determinationLines(source),
    "",
    "REQUESTS FOR REPATRIATION",
    `Additional written requests may be sent to the contact below. Repatriation may occur on or after ${NAGPRA_DRAFT_GAP} (30 days after this notice is published).`,
    "",
    "CONTACT",
    filled(source.contact),
  ].join("\n");
}

// ---------------------------------------------------------------------------
// Consultation (43 CFR 10.1(f), 10.9(b), 10.10(b); T-171d1, D-635)

/** A consulting party's kind: an Indian Tribe, a Native Hawaiian organization or a lineal descendant. */
export const NAGPRA_PARTY_KINDS = [
  "indian_tribe",
  "native_hawaiian_organization",
  "lineal_descendant",
] as const;
export type NagpraPartyKind = (typeof NAGPRA_PARTY_KINDS)[number];

export function isNagpraPartyKind(value: unknown): value is NagpraPartyKind {
  return typeof value === "string" && (NAGPRA_PARTY_KINDS as readonly string[]).includes(value);
}

/**
 * How a communication went or a consultation was held. The first four are
 * the written ways 10.1(e) names (email with proof of receipt, personal
 * delivery, a private delivery service, certified mail).
 */
export const NAGPRA_CONSULTATION_METHODS = [
  "email",
  "personal_delivery",
  "delivery_service",
  "certified_mail",
  "meeting",
  "phone",
  "video",
  "other",
] as const;
export type NagpraConsultationMethod = (typeof NAGPRA_CONSULTATION_METHODS)[number];

/** What came of it, as the record of consultation keeps it: concurrence, disagreement or nonresponse, or not yet known. */
export const NAGPRA_CONSULTATION_OUTCOMES = [
  "pending",
  "concurrence",
  "disagreement",
  "nonresponse",
] as const;
export type NagpraConsultationOutcome = (typeof NAGPRA_CONSULTATION_OUTCOMES)[number];

/** At most this many parties named by one consultation. */
export const MAX_CONSULTATION_PARTIES = 50;
/** A consultation's subject, one line. */
export const MAX_CONSULTATION_SUBJECT = 300;
/** The proof of receipt (a tracking number, a read receipt, a signature). */
export const MAX_CONSULTATION_PROOF = 1_000;
/** The most days given for an answer. */
export const MAX_RESPONSE_DAYS = 365;

export interface NagpraConsultationInput {
  /** The day it was sent or held, `YYYY-MM-DD`. */
  readonly heldOn: string;
  readonly method: NagpraConsultationMethod;
  readonly subject: string;
  /** The consulting parties' record IDs (the service checks they are the document's parties). */
  readonly parties: readonly string[];
  /** Who was present (a meeting or call); empty for none. */
  readonly present: string;
  /** The proof of receipt; empty for none yet. */
  readonly proof: string;
  /** The day it was received, or null. */
  readonly receivedOn: string | null;
  /** The days given for an answer, or null for none asked. */
  readonly responseDays: number | null;
  readonly outcome: NagpraConsultationOutcome;
  readonly notes: string;
}

const UUID_V4_TEXT = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;

/**
 * An answer's due day: `days` calendar days counted from the day sent, then
 * moved past a weekend or observed Federal holiday (10.1(f): a deadline
 * counts by the date sent; one on such a day moves to the next business day).
 */
export function nagpraResponseDue(sentOn: string, days: number): string {
  if (!Number.isInteger(days) || days < 1 || days > MAX_RESPONSE_DAYS) {
    throw new TypeError("not a number of days");
  }
  return nextFederalBusinessDay(addDays(sentOn, days));
}

const CONSULTATION_KEYS = [
  "heldOn",
  "method",
  "subject",
  "parties",
  "present",
  "proof",
  "receivedOn",
  "responseDays",
  "outcome",
  "notes",
] as const;

/**
 * A consultation as sent (untrusted): `{ heldOn, method, subject, parties,
 * present?, proof?, receivedOn?, responseDays?, outcome?, notes? }`, checked
 * and normalized. Not legal advice: staff record what happened.
 */
export function validateNagpraConsultation(value: unknown): Validated<NagpraConsultationInput> {
  if (!isPlainObject(value)) {
    return {
      ok: false,
      issues: [
        issue([], "invalid_consultation", "Give heldOn, method, subject and parties at least."),
      ],
    };
  }
  const issues: Issue[] = [];
  for (const key of Object.keys(value)) {
    if (!(CONSULTATION_KEYS as readonly string[]).includes(key)) {
      issues.push(issue([key], "unknown_field", `Only ${CONSULTATION_KEYS.join(", ")} are given.`));
    }
  }
  if (!isConsentDay(value.heldOn)) {
    issues.push(issue(["heldOn"], "invalid_day", "The day it was sent or held, as YYYY-MM-DD."));
  }
  const method = value.method;
  if (
    typeof method !== "string" ||
    !(NAGPRA_CONSULTATION_METHODS as readonly string[]).includes(method)
  ) {
    issues.push(
      issue(
        ["method"],
        "invalid_method",
        `The method is one of ${NAGPRA_CONSULTATION_METHODS.join(", ")}.`,
      ),
    );
  }
  const before = issues.length;
  const subject = plain(value.subject, ["subject"], MAX_CONSULTATION_SUBJECT, issues, true);
  if (issues.length === before && subject === "") {
    issues.push(issue(["subject"], "empty", "Say what it was about."));
  }
  const parties: string[] = [];
  if (
    !Array.isArray(value.parties) ||
    value.parties.length < 1 ||
    value.parties.length > MAX_CONSULTATION_PARTIES
  ) {
    issues.push(
      issue(
        ["parties"],
        "invalid_parties",
        `Pick the consulting parties it was with: 1 to ${String(MAX_CONSULTATION_PARTIES)}.`,
      ),
    );
  } else {
    value.parties.forEach((p: unknown, i: number) => {
      if (typeof p !== "string" || !UUID_V4_TEXT.test(p)) {
        issues.push(issue(["parties", i], "invalid_id", "A party is a record ID."));
      } else if (parties.includes(p)) {
        issues.push(issue(["parties", i], "duplicate", "Each party is picked once."));
      } else parties.push(p);
    });
  }
  const present = plain(value.present, ["present"], MAX_NAGPRA_TEXT, issues, false);
  const proof = plain(value.proof, ["proof"], MAX_CONSULTATION_PROOF, issues, false);
  const receivedOn = value.receivedOn ?? null;
  if (receivedOn !== null && !isConsentDay(receivedOn)) {
    issues.push(issue(["receivedOn"], "invalid_day", "The day it was received, as YYYY-MM-DD."));
  } else if (receivedOn !== null && isConsentDay(value.heldOn) && receivedOn < value.heldOn) {
    issues.push(issue(["receivedOn"], "before_sent", "It was received on or after the day sent."));
  }
  const responseDays = value.responseDays ?? null;
  if (
    responseDays !== null &&
    (typeof responseDays !== "number" ||
      !Number.isInteger(responseDays) ||
      responseDays < 1 ||
      responseDays > MAX_RESPONSE_DAYS)
  ) {
    issues.push(
      issue(
        ["responseDays"],
        "invalid_days",
        `The days given for an answer: 1 to ${String(MAX_RESPONSE_DAYS)}, or none.`,
      ),
    );
  }
  const outcome = value.outcome ?? "pending";
  if (
    typeof outcome !== "string" ||
    !(NAGPRA_CONSULTATION_OUTCOMES as readonly string[]).includes(outcome)
  ) {
    issues.push(
      issue(
        ["outcome"],
        "invalid_outcome",
        `The outcome is one of ${NAGPRA_CONSULTATION_OUTCOMES.join(", ")}.`,
      ),
    );
  }
  const notes = plain(value.notes, ["notes"], MAX_NAGPRA_TEXT, issues, false);
  if (issues.length > 0) return { ok: false, issues };
  return {
    ok: true,
    value: Object.freeze({
      heldOn: value.heldOn as string,
      method: method as NagpraConsultationMethod,
      subject,
      parties: Object.freeze(parties),
      present,
      proof,
      receivedOn: receivedOn as string | null,
      responseDays: responseDays as number | null,
      outcome: outcome as NagpraConsultationOutcome,
      notes,
    }),
  };
}
