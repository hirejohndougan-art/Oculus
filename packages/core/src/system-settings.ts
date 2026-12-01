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
 * when left out.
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
   * Which two-step methods people may set up (T-104a, D-215): an
   * authenticator app, an emailed code, or either (each person picks).
   * Left out, `either`. There is no "off" on a server install.
   */
  readonly secondStepMethods?: SecondStepMethods;
}

/** The two-step rule (T-104a, D-215). */
export type SecondStepMethods = "authenticator" | "email" | "either";

/** Every value `secondStepMethods` may take. */
export const SECOND_STEP_METHODS: readonly SecondStepMethods[] = Object.freeze([
  "authenticator",
  "email",
  "either",
]);

/** The two-step rule the settings choose: `either` when they don't say. */
export function secondStepMethodsOf(settings: SystemSettings): SecondStepMethods {
  return settings.secondStepMethods ?? "either";
}

/**
 * The methods a person may set up now, from the rule and whether email can
 * be sent (T-104a, D-215): emailed codes need working mail, and the rule can
 * never leave no method, so while mail isn't set up an authenticator is
 * allowed even under "email only". Never empty.
 */
export function allowedSecondStepMethods(
  rule: SecondStepMethods,
  mailAvailable: boolean,
): readonly ("authenticator" | "email")[] {
  const email = mailAvailable && rule !== "authenticator";
  const authenticator = rule !== "email" || !email;
  return Object.freeze([
    ...(authenticator ? (["authenticator"] as const) : []),
    ...(email ? (["email"] as const) : []),
  ]);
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
      (!(KEYS as string[]).includes(key) && key !== "mapTiles" && key !== "secondStepMethods")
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
    mapTiles = value === null ? null : checkMapTiles(value, ["mapTiles"], issues);
  }
  // The two-step rule (T-104a): one of a closed list, never "off".
  let secondStepMethods: SecondStepMethods | undefined;
  const methodsSlot = Object.getOwnPropertyDescriptor(input, "secondStepMethods");
  if (methodsSlot !== undefined) {
    const value: unknown = "value" in methodsSlot ? methodsSlot.value : undefined;
    if (typeof value === "string" && (SECOND_STEP_METHODS as readonly string[]).includes(value)) {
      secondStepMethods = value as SecondStepMethods;
    } else {
      issues.push(
        issue(
          ["secondStepMethods"],
          "invalid_setting",
          'This is "authenticator", "email" or "either".',
        ),
      );
    }
  }
  if (issues.length > 0) return { ok: false, issues };
  return {
    ok: true,
    value: Object.freeze({
      ...copy,
      ...(mapTiles === undefined ? {} : { mapTiles }),
      ...(secondStepMethods === undefined ? {} : { secondStepMethods }),
    }) as unknown as SystemSettings,
  };
}
