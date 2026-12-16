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
