/**
 * System settings: the install-wide settings only system managers read or
 * change (D-019, D-025, D-072).
 *
 * Today they hold the sign-in rules that exist: how long a session lasts
 * (30 minutes idle, John's answer to Q-8 in T-062 and D-098, and D-052's 12
 * hours absolute by default, within the bounds
 * D-069 lets a session be made with: idle 5 minutes to 12 hours, absolute 1
 * to 24 hours, idle no longer than absolute). Sites are System settings too,
 * kept in their own table. Email, backups, updates and site passwords join
 * as their tasks build them (T-040, T-051, T-019d, T-048a), each with its
 * own checked key; an unknown key is refused, never kept. **No secret
 * (an email password, a backup key, a site password or its hash) goes in
 * this document:** every change of it is copied for good into the
 * append-only change log (migration 0058, D-117). Secrets get a table of
 * their own.
 *
 * `mapTiles` (T-086b1, D-179) is an optional key: the map tile
 * provider (map-tiles.ts). Left out, OpenStreetMap's own tiles
 * (`DEFAULT_MAP_TILES`); `null`, no maps. `secondStepMethods` (T-104a,
 * D-215) is the other: which two-step methods people may set up, `either`
 * when left out. Since S-309 (D-342) it may also be a list of the sign-in
 * methods allowed, any of `password` (the password alone), `email` and
 * `authenticator`, at least one; the three older words stay readable
 * (`authenticator`, `email`, `either` = both codes, no password alone).
 */
import { types } from "node:util";
import { issue, isPlainObject, type Issue, type Validated } from "./issues.js";
import { checkMapTiles, DEFAULT_MAP_TILES, type MapTiles } from "./map-tiles.js";

export interface SystemSettings {
  /** Minutes a session may sit unused before it ends. */
  readonly sessionIdleMinutes: number;
  /** Minutes from sign-in after which a session ends whatever happens. */
  readonly sessionAbsoluteMinutes: number;
  /** The map tile provider (T-086b1); left out, the default; `null`, no maps. */
  readonly mapTiles?: MapTiles | null;
  /**
   * Which sign-in methods are allowed (T-104a, D-215; S-309, D-342): the
   * older words (an authenticator app, an emailed code, or either, each
   * person picks), or a list of `password`, `email` and `authenticator`.
   * Left out, `either`. With `password` in the list, someone with no second
   * step set up signs in with the password alone.
   */
  readonly secondStepMethods?: SecondStepRule;
  /**
   * Whether someone who lost their two-step code may start over by an
   * emailed link (S-422, D-414). Left out, on (John's default); the
   * database reads the stored value again (0567).
   */
  readonly lostCodeByEmail?: boolean;
  /**
   * Days a deleted record stays in the Deleted list and can be restored
   * (S-556a, D-586), 1 to 365. Left out, 30; the database reads the stored
   * value itself (0586's `deleted_record_days`).
   */
  readonly deletedRecordDays?: number;
  /**
   * Whether the background job reads the words on scanned pages and in PDFs
   * (S-1002). Left out, on. `OCULUS_OCR=off` on the server turns it off too.
   */
  readonly readPageText?: boolean;
}

/** The two-step rule's older words (T-104a, D-215), still read and written. */
export type SecondStepMethods = "authenticator" | "email" | "either";

/** One way of signing in the rule may allow (S-309, D-342). */
export type SignInMethod = "password" | "email" | "authenticator";

/** Every sign-in method, in the order they are stored and shown. */
export const SIGN_IN_METHODS: readonly SignInMethod[] = Object.freeze([
  "password",
  "email",
  "authenticator",
]);

/** The stored rule: an older word, or the list of allowed methods (S-309, D-342). */
export type SecondStepRule = SecondStepMethods | readonly SignInMethod[];

/** Every value `secondStepMethods` may take. */
export const SECOND_STEP_METHODS: readonly SecondStepMethods[] = Object.freeze([
  "authenticator",
  "email",
  "either",
]);

/** The two-step rule the settings choose: `either` when they don't say. */
export function secondStepMethodsOf(settings: SystemSettings): SecondStepRule {
  return settings.secondStepMethods ?? "either";
}

/**
 * The sign-in methods a rule allows, as a list in `SIGN_IN_METHODS`' order
 * (S-309, D-342). The older words never allow the password alone:
 * `authenticator`, `email`, and `either` (both codes). Anything else (a rule
 * core can't read) is `either`'s, so a broken rule never lets the password
 * alone in.
 */
export function signInMethodsOf(rule: SecondStepRule): readonly SignInMethod[] {
  if (rule === "authenticator") return Object.freeze(["authenticator"] as const);
  if (rule === "email") return Object.freeze(["email"] as const);
  if (!Array.isArray(rule)) return Object.freeze(["email", "authenticator"] as const);
  const listed = rule as readonly unknown[];
  const methods = SIGN_IN_METHODS.filter((m) => listed.includes(m));
  return Object.freeze(methods.length === 0 ? (["email", "authenticator"] as const) : methods);
}

/**
 * Whether the rule lets someone with no second step set up sign in with the
 * password alone (S-309, D-342; John, 2026-12-07: "just the password should
 * be an option in sign in rules"). The database checks the stored rule
 * again in the transaction that makes the session full (0363).
 */
export function passwordOnlyAllowed(rule: SecondStepRule): boolean {
  return signInMethodsOf(rule).includes("password");
}

/**
 * Whether someone signs in with the password alone under `rule` (S-366,
 * D-342's amendment; John, 2026-12-07: "Choosing password alone should let
 * me in when I change to that option in settings"): the rule allows the
 * password alone, and they have no set-up in use or the method of theirs
 * (`authenticator` for an app, `email` for emailed codes) is no longer
 * allowed. While their method is still allowed they keep using it. The
 * database decides again when the pass is written (0403).
 */
export function passwordOnlyForSetUp(
  rule: SecondStepRule,
  setUp: "authenticator" | "email" | null,
): boolean {
  const methods = signInMethodsOf(rule);
  return methods.includes("password") && (setUp === null || !methods.includes(setUp));
}

/**
 * Whether the rule allows emailed codes and nothing else (no password
 * alone, no authenticator): refused while Oculus's email isn't set up
 * (T-104b), since then nobody could set up.
 */
export function onlyEmailedCodes(rule: SecondStepRule): boolean {
  const methods = signInMethodsOf(rule);
  return methods.length === 1 && methods[0] === "email";
}

/**
 * The two-step methods a person may set up now, from the rule and whether
 * email can be sent (T-104a, D-215): emailed codes need working mail. While
 * the rule doesn't allow the password alone, it can never leave no method,
 * so while mail isn't set up an authenticator is allowed even under "email
 * only": then never empty. With the password alone allowed (S-309, D-342),
 * only the codes the rule names that can work are offered, which may be
 * none.
 */
export function allowedSecondStepMethods(
  rule: SecondStepRule,
  mailAvailable: boolean,
): readonly ("authenticator" | "email")[] {
  const methods = signInMethodsOf(rule);
  const email = mailAvailable && methods.includes("email");
  const authenticator =
    methods.includes("authenticator") || (!email && !methods.includes("password"));
  return Object.freeze([
    ...(authenticator ? (["authenticator"] as const) : []),
    ...(email ? (["email"] as const) : []),
  ]);
}

/** Whether the settings allow resetting a lost code by email link (S-422): on unless `false`. */
export function lostCodeByEmailOf(settings: SystemSettings): boolean {
  return settings.lostCodeByEmail !== false;
}

/** The days a deletion can be undone (S-556a). */
export const DEFAULT_DELETED_RECORD_DAYS = 30;
export const MAX_DELETED_RECORD_DAYS = 365;

/** The days a deleted record can be restored, as the settings say (S-556a): 30 unless set. */
export function deletedRecordDaysOf(settings: SystemSettings): number {
  return settings.deletedRecordDays ?? DEFAULT_DELETED_RECORD_DAYS;
}

/** Whether scanned pages and PDFs are read by machine (S-1002): yes unless turned off. */
export function readsPageText(settings: SystemSettings): boolean {
  return settings.readPageText !== false;
}

/** The map tile provider the settings choose: the default when they don't say, `null` for none. */
export function mapTilesOf(settings: SystemSettings): MapTiles | null {
  return settings.mapTiles === undefined ? DEFAULT_MAP_TILES : settings.mapTiles;
}

export const DEFAULT_SYSTEM_SETTINGS: SystemSettings = Object.freeze({
  sessionIdleMinutes: 30,
  sessionAbsoluteMinutes: 720,
});

/** The bounds of each number, inclusive. */
export const SYSTEM_SETTING_BOUNDS: Readonly<
  Record<
    "sessionIdleMinutes" | "sessionAbsoluteMinutes",
    { readonly min: number; readonly max: number }
  >
> = Object.freeze({
  sessionIdleMinutes: Object.freeze({ min: 5, max: 720 }),
  sessionAbsoluteMinutes: Object.freeze({ min: 60, max: 1440 }),
});

const KEYS = Object.keys(DEFAULT_SYSTEM_SETTINGS) as (
  "sessionIdleMinutes" | "sessionAbsoluteMinutes"
)[];

/**
 * Checks a whole settings document from untrusted input: every key present,
 * no others, each a whole number within its bounds, and idle no longer than
 * absolute. Own data properties only (no getters run). A fresh frozen copy,
 * or every problem.
 */
export function validateSystemSettings(input: unknown): Validated<SystemSettings> {
  if (types.isProxy(input) || !isPlainObject(input)) {
    return {
      ok: false,
      issues: [issue([], "not_an_object", "System settings are a plain object.")],
    };
  }
  const issues: Issue[] = [];
  let keys: (string | symbol)[];
  try {
    keys = Reflect.ownKeys(input);
  } catch {
    return { ok: false, issues: [issue([], "unreadable", "The settings could not be read.")] };
  }
  for (const key of keys) {
    if (
      typeof key !== "string" ||
      (!(KEYS as string[]).includes(key) &&
        key !== "mapTiles" &&
        key !== "secondStepMethods" &&
        key !== "lostCodeByEmail" &&
        key !== "deletedRecordDays" &&
        key !== "readPageText")
    ) {
      issues.push(issue([String(key)], "unknown_setting", "There is no such system setting."));
    }
  }
  const copy: Record<string, number> = {};
  for (const key of KEYS) {
    const slot = Object.getOwnPropertyDescriptor(input, key);
    const value: unknown = slot !== undefined && "value" in slot ? slot.value : undefined;
    const { min, max } = SYSTEM_SETTING_BOUNDS[key];
    if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) {
      issues.push(
        issue(
          [key],
          "invalid_setting",
          `This is a whole number of minutes from ${String(min)} to ${String(max)}.`,
        ),
      );
    } else {
      copy[key] = value;
    }
  }
  if (issues.length === 0 && (copy.sessionIdleMinutes ?? 0) > (copy.sessionAbsoluteMinutes ?? 0)) {
    issues.push(
      issue(
        ["sessionIdleMinutes"],
        "idle_longer_than_absolute",
        "A session can't stay unused for longer than it may last at all.",
      ),
    );
  }
  // The optional map provider (T-086b1).
  let mapTiles: MapTiles | null | undefined;
  const mapSlot = Object.getOwnPropertyDescriptor(input, "mapTiles");
  if (mapSlot !== undefined) {
    const value: unknown = "value" in mapSlot ? mapSlot.value : undefined;
    // Read leniently (S-399): the origin rule is checked when saved.
    mapTiles = value === null ? null : checkMapTiles(value, ["mapTiles"], issues, false);
  }
  // The two-step rule (T-104a): one of a closed list of words, or (S-309)
  // a list of allowed methods, never empty.
  let secondStepMethods: SecondStepRule | undefined;
  const methodsSlot = Object.getOwnPropertyDescriptor(input, "secondStepMethods");
  if (methodsSlot !== undefined) {
    const value: unknown = "value" in methodsSlot ? methodsSlot.value : undefined;
    if (typeof value === "string" && (SECOND_STEP_METHODS as readonly string[]).includes(value)) {
      secondStepMethods = value as SecondStepMethods;
    } else {
      const methods = methodList(value);
      if (methods === undefined) {
        issues.push(
          issue(
            ["secondStepMethods"],
            "invalid_setting",
            'This is a list of one or more of "password", "email" and "authenticator", each once (or "authenticator", "email" or "either").',
          ),
        );
      } else {
        secondStepMethods = methods;
      }
    }
  }
  // S-422: resetting a lost code by email link, a plain true or false.
  let lostCodeByEmail: boolean | undefined;
  const lostSlot = Object.getOwnPropertyDescriptor(input, "lostCodeByEmail");
  if (lostSlot !== undefined) {
    const value: unknown = "value" in lostSlot ? lostSlot.value : undefined;
    if (typeof value === "boolean") {
      lostCodeByEmail = value;
    } else {
      issues.push(issue(["lostCodeByEmail"], "invalid_setting", "This is true or false."));
    }
  }
  // S-556a: the days a deletion can be undone, a whole number from 1 to 365.
  let deletedRecordDays: number | undefined;
  const daysSlot = Object.getOwnPropertyDescriptor(input, "deletedRecordDays");
  if (daysSlot !== undefined) {
    const value: unknown = "value" in daysSlot ? daysSlot.value : undefined;
    if (
      typeof value === "number" &&
      Number.isInteger(value) &&
      value >= 1 &&
      value <= MAX_DELETED_RECORD_DAYS
    ) {
      deletedRecordDays = value;
    } else {
      issues.push(
        issue(
          ["deletedRecordDays"],
          "invalid_setting",
          `This is a whole number of days from 1 to ${String(MAX_DELETED_RECORD_DAYS)}.`,
        ),
      );
    }
  }
  // S-1002: reading page text by machine, a plain true or false.
  let readPageText: boolean | undefined;
  const readSlot = Object.getOwnPropertyDescriptor(input, "readPageText");
  if (readSlot !== undefined) {
    const value: unknown = "value" in readSlot ? readSlot.value : undefined;
    if (typeof value === "boolean") {
      readPageText = value;
    } else {
      issues.push(issue(["readPageText"], "invalid_setting", "This is true or false."));
    }
  }
  if (issues.length > 0) return { ok: false, issues };
  return {
    ok: true,
    value: Object.freeze({
      ...copy,
      ...(mapTiles === undefined ? {} : { mapTiles }),
      ...(secondStepMethods === undefined ? {} : { secondStepMethods }),
      ...(lostCodeByEmail === undefined ? {} : { lostCodeByEmail }),
      ...(deletedRecordDays === undefined ? {} : { deletedRecordDays }),
      ...(readPageText === undefined ? {} : { readPageText }),
    }) as unknown as SystemSettings,
  };
}

/**
 * A list of sign-in methods from untrusted input (S-309): a plain array of
 * 1 to 3 strings from `SIGN_IN_METHODS`, each once, read without running
 * any getter; a fresh frozen copy in `SIGN_IN_METHODS`' order, or
 * `undefined`.
 */
function methodList(value: unknown): readonly SignInMethod[] | undefined {
  if (!Array.isArray(value) || types.isProxy(value)) return undefined;
  let keys: (string | symbol)[];
  try {
    keys = Reflect.ownKeys(value);
  } catch {
    return undefined;
  }
  const length = Object.getOwnPropertyDescriptor(value, "length")?.value as unknown;
  if (typeof length !== "number" || length < 1 || length > SIGN_IN_METHODS.length) {
    return undefined;
  }
  if (keys.length !== length + 1) return undefined;
  const seen = new Set<SignInMethod>();
  for (let i = 0; i < length; i += 1) {
    const slot = Object.getOwnPropertyDescriptor(value, String(i));
    const item: unknown = slot !== undefined && "value" in slot ? slot.value : undefined;
    if (typeof item !== "string" || !(SIGN_IN_METHODS as readonly string[]).includes(item)) {
      return undefined;
    }
    if (seen.has(item as SignInMethod)) return undefined;
    seen.add(item as SignInMethod);
  }
  return Object.freeze(SIGN_IN_METHODS.filter((m) => seen.has(m)));
}
