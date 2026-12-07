/**
 * The authorized form of a name from its parts (T-138b1, D-295): what the
 * name composer gives an agent record's title (DACS 10.1, ISAAR(CPF) 5.1.2).
 *
 * DACS 10.1.1 asks for the name "in accordance with standardized
 * vocabularies (e.g., LCNAF) or with rules for formulating standardized
 * names such as those found in AACR2, RDA, or ISAAR(CPF)", with dates,
 * place, jurisdiction, occupation, epithet or other qualifiers. The composer
 * follows the order LCNAF headings use under RDA:
 *
 * - **person:** `Surname, Forenames (Fuller form), Title or epithet, Dates`,
 *   e.g. `Cadell, T. (Thomas), 1742-1802`, `Haworth, Kent MacLean, 1946-`;
 *   a name with no surname (`Plato`) is given as `name` alone.
 * - **family:** `Surname (Family : Dates : Place : Prominent member)`, e.g.
 *   `Smith (Family : 1850-1950 : Dickinson, Tex.)`; every qualifier is
 *   optional, `Smith (Family)` at the least.
 * - **organization:** `Name. Subordinate unit. Subordinate unit (Place :
 *   Dates)`, e.g. `Dickinson Historical Society (Dickinson, Tex.)`.
 *
 * Dates are words as staff want them shown (`1742-1802`, `1946-`, `active
 * 1890`); an EDTF interval (`1742/1802`, `1946/..`) is written with a hyphen.
 * Every part is trimmed; a part with control or direction-changing
 * characters, or a name longer than a record title may be, is refused.
 * **The result is a title, and a published record's title is public.** A
 * family's place and prominent member, and a person's dates, go into it:
 * the editor (T-138b2) says so beside those parts, as the `places` and
 * `dates_of_existence` fields start staff-only (D-295). Parts are not
 * checked for the separators the composer adds (`, ` ` : ` parentheses).
 *
 * Pure, never throws.
 */
import { types } from "node:util";
import { issue, isPlainObject, type Issue, type Validated } from "./issues.js";
import { textProblem } from "./plain-data.js";
import { AGENT_TYPES, MAX_TITLE_LENGTH, type AgentType } from "./records.js";

/** The longest one part may be, in characters. */
export const MAX_NAME_PART_LENGTH = 300;

export interface PersonNameParts {
  readonly type: "person";
  /** The surname, or the whole name of someone known by one name. */
  readonly name: string;
  readonly forenames?: string;
  /** The fuller form of initials, e.g. `Thomas` for `T.` */
  readonly fullerForm?: string;
  /** A title or epithet, e.g. `King of England`, `Jr.` */
  readonly title?: string;
  readonly dates?: string;
}

export interface FamilyNameParts {
  readonly type: "family";
  readonly name: string;
  readonly dates?: string;
  readonly place?: string;
  readonly prominentMember?: string;
}

export interface OrganizationNameParts {
  readonly type: "organization";
  readonly name: string;
  /** Subordinate units, from the highest down. */
  readonly subordinate?: readonly string[];
  readonly place?: string;
  readonly dates?: string;
}

export type AuthorityNameParts = PersonNameParts | FamilyNameParts | OrganizationNameParts;

const KEYS: Readonly<Record<AgentType, readonly string[]>> = {
  person: ["type", "name", "forenames", "fullerForm", "title", "dates"],
  family: ["type", "name", "dates", "place", "prominentMember"],
  organization: ["type", "name", "subordinate", "place", "dates"],
};

/** An EDTF year interval written as LCNAF writes dates. */
function shownDates(text: string): string {
  const m = /^(-?\d{1,4}|\.\.)?\/(-?\d{1,4}|\.\.)?$/.exec(text);
  if (m === null) return text;
  const from = m[1] === undefined || m[1] === ".." ? "" : m[1];
  const to = m[2] === undefined || m[2] === ".." ? "" : m[2];
  return from === "" && to === "" ? text : `${from}-${to}`;
}

/**
 * The authorized form of the name from its parts, or the problems with
 * them (each issue names the part, never quotes it).
 */
export function composeAuthorizedName(input: unknown): Validated<string> {
  try {
    return compose(input);
  } catch {
    return { ok: false, issues: [issue([], "unreadable", "These name parts could not be read.")] };
  }
}

function compose(input: unknown): Validated<string> {
  const issues: Issue[] = [];
  if (!isPlainObject(input)) {
    return {
      ok: false,
      issues: [issue([], "not_an_object", "Name parts are { type, name, … }.")],
    };
  }
  const type = Object.getOwnPropertyDescriptor(input, "type")?.value as unknown;
  if (typeof type !== "string" || !(AGENT_TYPES as readonly string[]).includes(type)) {
    return {
      ok: false,
      issues: [issue(["type"], "invalid_type", "The type is person, family or organization.")],
    };
  }
  const allowed = KEYS[type as AgentType];
  for (const key of Object.keys(input)) {
    if (!allowed.includes(key))
      issues.push(issue([key], "unknown_part", "There is no such name part."));
  }
  const part = (key: string): string | undefined => {
    const slot = Object.getOwnPropertyDescriptor(input, key);
    if (slot === undefined) return undefined;
    if (!("value" in slot) || typeof slot.value !== "string") {
      issues.push(issue([key], "not_text", "This part is text."));
      return undefined;
    }
    return checked(slot.value, [key]);
  };
  const checked = (raw: string, path: (string | number)[]): string | undefined => {
    const text = raw.trim().replace(/\s+/g, " ");
    if (text.length > MAX_NAME_PART_LENGTH) {
      issues.push(
        issue(path, "too_long", `A part is at most ${String(MAX_NAME_PART_LENGTH)} characters.`),
      );
      return undefined;
    }
    if (/[\p{Cc}]/u.test(raw.replace(/[\t\n\r ]/g, "")) || textProblem(text) !== undefined) {
      issues.push(issue(path, "bad_text", "This part has characters a name can't hold."));
      return undefined;
    }
    return text === "" ? undefined : text;
  };
  const name = part("name");
  if (name === undefined && !issues.some((i) => i.path[0] === "name")) {
    issues.push(issue(["name"], "name_required", "The name is needed."));
  }
  let composed: string;
  if (type === "person") {
    const forenames = part("forenames");
    const fuller = part("fullerForm");
    const title = part("title");
    const dates = part("dates");
    composed = [
      [name, forenames].filter((x) => x !== undefined).join(", ") +
        (fuller === undefined ? "" : ` (${fuller})`),
      title,
      dates === undefined ? undefined : shownDates(dates),
    ]
      .filter((x) => x !== undefined && x !== "")
      .join(", ");
  } else if (type === "family") {
    const dates = part("dates");
    const place = part("place");
    const member = part("prominentMember");
    const qualifiers = [
      "Family",
      dates === undefined ? undefined : shownDates(dates),
      place,
      member,
    ].filter((x) => x !== undefined);
    composed = `${name ?? ""} (${qualifiers.join(" : ")})`;
  } else {
    const units: string[] = [];
    const slot = Object.getOwnPropertyDescriptor(input, "subordinate");
    if (slot !== undefined) {
      const list = "value" in slot ? (slot.value as unknown) : undefined;
      if (!Array.isArray(list) || types.isProxy(list) || list.length > 20) {
        issues.push(
          issue(["subordinate"], "not_a_list", "Subordinate units are a list of at most 20."),
        );
      } else {
        for (let i = 0; i < list.length; i++) {
          // By descriptor, so no index getter runs.
          const item = Object.getOwnPropertyDescriptor(list, i);
          const unit: unknown = item !== undefined && "value" in item ? item.value : undefined;
          if (typeof unit !== "string") {
            issues.push(issue(["subordinate", i], "not_text", "This part is text."));
            continue;
          }
          const text = checked(unit, ["subordinate", i]);
          if (text !== undefined) units.push(text);
        }
      }
    }
    const place = part("place");
    const dates = part("dates");
    const qualifiers = [place, dates === undefined ? undefined : shownDates(dates)].filter(
      (x) => x !== undefined,
    );
    const joined = [name ?? "", ...units]
      .map((u, i, all) => (i < all.length - 1 && !/[.!?]$/.test(u) ? `${u}.` : u))
      .join(" ");
    composed = qualifiers.length === 0 ? joined : `${joined} (${qualifiers.join(" : ")})`;
  }
  if (issues.length > 0) return { ok: false, issues };
  if (composed.length > MAX_TITLE_LENGTH) {
    return {
      ok: false,
      issues: [
        issue([], "too_long", `The whole name is at most ${String(MAX_TITLE_LENGTH)} characters.`),
      ],
    };
  }
  return { ok: true, value: composed };
}
