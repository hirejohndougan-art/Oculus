/**
 * Visitor groups and cultural protocols (T-172, D-502). Pure: the service
 * stores them and the database applies them to every public read.
 *
 * A **visitor group** belongs to one site: a family, a community or tribe,
 * the society's members, researchers approved by staff. Its members are
 * signed-in public visitors (T-172c), never staff, and a group grants no
 * staff permission of any kind.
 *
 * A **cultural protocol** (as Mukurtu's) belongs to one site and says who may
 * see a record put under it, on every public read:
 * - `open`: anyone, as an ordinary published record;
 * - `group`: only signed-in visitors who belong to at least one of the
 *   site's visitor groups (the site's own community), never the public;
 * - `strict`: only signed-in visitors who belong to one of the protocol's
 *   named groups (at least one is named).
 * A protocol may also have a **time of year** (`season`, "MM-DD" to
 * "MM-DD", both days included, wrapping past the new year when `from` is
 * after `to`): outside it the record is seen by no one publicly, whatever
 * the access; inside it, by whom the access says. Dates are the
 * organization's own (its time zone, D-103).
 *
 * A record under a protocol other than an in-season `open` one is hidden,
 * as "page not found" (D-133), from everyone outside it, and so are the
 * records filed below it and the digital assets that represent any of
 * them. On a site that doesn't let visitors sign in (T-172c, off until its
 * manager turns it on) that is everyone.
 */
import { isPlainObject, issue, type Issue, type Validated } from "./issues.js";
import { isRecordId } from "./record-id.js";

export const PROTOCOL_ACCESS = ["open", "group", "strict"] as const;
export type ProtocolAccess = (typeof PROTOCOL_ACCESS)[number];

export const VISITOR_GROUP_KINDS = [
  "family",
  "community",
  "members",
  "researchers",
  "other",
] as const;
export type VisitorGroupKind = (typeof VISITOR_GROUP_KINDS)[number];

/** A group's or protocol's name: 1 to 200 characters on one line. */
export const MAX_PROTOCOL_NAME = 200;
/** A group's or protocol's description: at most 2,000 characters. */
export const MAX_PROTOCOL_DESCRIPTION = 2_000;
/** At most this many visitor groups on a site. */
export const MAX_VISITOR_GROUPS = 500;
/** At most this many cultural protocols on a site. */
export const MAX_CULTURAL_PROTOCOLS = 200;
/** At most this many groups named by one strict protocol. */
export const MAX_PROTOCOL_GROUPS = 50;

/** A time of year, both days included: "MM-DD" to "MM-DD". */
export interface ProtocolSeason {
  readonly from: string;
  readonly to: string;
}

export interface VisitorGroupInput {
  readonly name: string;
  readonly kind: VisitorGroupKind;
  readonly description: string;
}

export interface CulturalProtocolInput {
  readonly name: string;
  readonly description: string;
  readonly access: ProtocolAccess;
  /** The groups a strict protocol names (sorted, no repeats); empty otherwise. */
  readonly groupIds: readonly string[];
  readonly season: ProtocolSeason | null;
}

const DAYS_IN_MONTH = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31] as const;

/** Whether `text` is a day of the year as "MM-DD" (02-29 included). */
export function isMonthDay(text: unknown): text is string {
  if (typeof text !== "string" || !/^\d{2}-\d{2}$/u.test(text)) return false;
  const month = Number(text.slice(0, 2));
  const day = Number(text.slice(3, 5));
  const most = DAYS_IN_MONTH[month - 1];
  return most !== undefined && day >= 1 && day <= most;
}

/** Whether `today` ("MM-DD") falls in `season`, both days included, wrapping past the new year. */
export function inSeason(season: ProtocolSeason | null, today: string): boolean {
  if (season === null) return true;
  return season.from <= season.to
    ? today >= season.from && today <= season.to
    : today >= season.from || today <= season.to;
}

/** A control character (C0, DEL or C1). */
function hasControl(text: string, allowNewlines: boolean): boolean {
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    if (allowNewlines && (ch === "\n" || ch === "\r" || ch === "\t")) continue;
    if (code < 0x20 || (code >= 0x7f && code <= 0x9f)) return true;
  }
  return false;
}

function nameOf(value: unknown, issues: Issue[]): string {
  const name = typeof value === "string" ? value.trim().normalize("NFC") : "";
  if (name === "" || Array.from(name).length > MAX_PROTOCOL_NAME || hasControl(name, false)) {
    issues.push(
      issue(
        ["name"],
        "invalid_name",
        `A name is 1 to ${String(MAX_PROTOCOL_NAME)} characters on one line.`,
      ),
    );
  }
  return name;
}

function descriptionOf(value: unknown, issues: Issue[]): string {
  if (value === undefined || value === null) return "";
  const text = typeof value === "string" ? value.trim().normalize("NFC") : undefined;
  if (
    text === undefined ||
    Array.from(text).length > MAX_PROTOCOL_DESCRIPTION ||
    hasControl(text, true)
  ) {
    issues.push(
      issue(
        ["description"],
        "invalid_description",
        `A description is text of at most ${MAX_PROTOCOL_DESCRIPTION.toLocaleString("en-US")} characters.`,
      ),
    );
    return "";
  }
  return text;
}

function unknownKeys(value: Record<string, unknown>, allowed: readonly string[], issues: Issue[]) {
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) {
      issues.push(issue([key], "unknown_field", `Only ${allowed.join(", ")} are given.`));
    }
  }
}

/** A visitor group `{ name, kind, description? }` (untrusted), checked and normalized. */
export function validateVisitorGroup(value: unknown): Validated<VisitorGroupInput> {
  if (!isPlainObject(value)) {
    return {
      ok: false,
      issues: [issue([], "invalid_group", "A visitor group is { name, kind, description }.")],
    };
  }
  const issues: Issue[] = [];
  unknownKeys(value, ["name", "kind", "description"], issues);
  const name = nameOf(value.name, issues);
  const kind = value.kind;
  if (typeof kind !== "string" || !(VISITOR_GROUP_KINDS as readonly string[]).includes(kind)) {
    issues.push(
      issue(
        ["kind"],
        "invalid_kind",
        `A group's kind is one of ${VISITOR_GROUP_KINDS.join(", ")}.`,
      ),
    );
  }
  const description = descriptionOf(value.description, issues);
  if (issues.length > 0) return { ok: false, issues };
  return {
    ok: true,
    value: Object.freeze({ name, kind: kind as VisitorGroupKind, description }),
  };
}

/**
 * A cultural protocol `{ name, access, groupIds?, season?, description? }`
 * (untrusted), checked and normalized. A strict protocol names 1 to 50
 * groups; an open or group protocol names none. Whether the groups are the
 * site's own is the service's check.
 */
export function validateCulturalProtocol(value: unknown): Validated<CulturalProtocolInput> {
  if (!isPlainObject(value)) {
    return {
      ok: false,
      issues: [
        issue(
          [],
          "invalid_protocol",
          "A cultural protocol is { name, access, groupIds, season, description }.",
        ),
      ],
    };
  }
  const issues: Issue[] = [];
  unknownKeys(value, ["name", "description", "access", "groupIds", "season"], issues);
  const name = nameOf(value.name, issues);
  const description = descriptionOf(value.description, issues);
  const access = value.access;
  const knownAccess =
    typeof access === "string" && (PROTOCOL_ACCESS as readonly string[]).includes(access);
  if (!knownAccess) {
    issues.push(
      issue(
        ["access"],
        "invalid_access",
        "Who may see it is open (anyone), group (the site's visitor groups) or strict (only the named groups).",
      ),
    );
  }
  const rawGroups = value.groupIds ?? [];
  let groupIds: string[] = [];
  if (!Array.isArray(rawGroups) || rawGroups.some((g) => !isRecordId(g))) {
    issues.push(issue(["groupIds"], "invalid_groups", "Groups are named by their IDs."));
  } else {
    groupIds = [...new Set(rawGroups as string[])].sort();
    if (access === "strict" && (groupIds.length < 1 || groupIds.length > MAX_PROTOCOL_GROUPS)) {
      issues.push(
        issue(
          ["groupIds"],
          "strict_needs_groups",
          `A strict protocol names 1 to ${String(MAX_PROTOCOL_GROUPS)} visitor groups.`,
        ),
      );
    } else if (knownAccess && access !== "strict" && groupIds.length > 0) {
      issues.push(
        issue(["groupIds"], "groups_only_strict", "Only a strict protocol names groups."),
      );
    }
  }
  let season: ProtocolSeason | null = null;
  const rawSeason = value.season;
  if (rawSeason !== undefined && rawSeason !== null) {
    if (
      !isPlainObject(rawSeason) ||
      Object.keys(rawSeason).some((k) => k !== "from" && k !== "to") ||
      !isMonthDay(rawSeason.from) ||
      !isMonthDay(rawSeason.to)
    ) {
      issues.push(
        issue(
          ["season"],
          "invalid_season",
          'A time of year is { from: "MM-DD", to: "MM-DD" }, such as { from: "11-01", to: "02-28" }.',
        ),
      );
    } else {
      season = Object.freeze({ from: rawSeason.from, to: rawSeason.to });
    }
  }
  if (issues.length > 0) return { ok: false, issues };
  return {
    ok: true,
    value: Object.freeze({
      name,
      description,
      access: access as ProtocolAccess,
      groupIds: Object.freeze(groupIds),
      season,
    }),
  };
}

/** A protocol as the rule reads it. */
export interface ProtocolRule {
  readonly access: ProtocolAccess;
  readonly groupIds: readonly string[];
  readonly season: ProtocolSeason | null;
}

/**
 * Whether a public visitor may see a record under `protocol` today
 * ("MM-DD", the organization's day). `visitor` is `null` for someone not
 * signed in; otherwise the IDs of the site's groups they belong to. The
 * same rule the database applies (migration 0553).
 */
export function protocolAllows(
  protocol: ProtocolRule,
  visitor: { readonly groupIds: ReadonlySet<string> } | null,
  today: string,
): boolean {
  if (!inSeason(protocol.season, today)) return false;
  if (protocol.access === "open") return true;
  if (visitor === null || visitor.groupIds.size === 0) return false;
  if (protocol.access === "group") return true;
  return protocol.groupIds.some((g) => visitor.groupIds.has(g));
}
