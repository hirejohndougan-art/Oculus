/**
 * The people a site names in public: archivists, volunteers, staff, board
 * (T-201, D-730). Pure: the types and a profile are checked here, whole;
 * who may change them is the service's, and what of a profile the public
 * sees is the database's (`public_site_personnel`, 0824).
 *
 * Nothing here is a sign-in role, and a profile is not an account: it may
 * be linked to one, and it may be of someone who never had one. A profile
 * holds only what was typed into it. Its name and type show while it is
 * listed; every other field shows only once it is turned on in `show`, and
 * a new profile has them all off.
 *
 * Not `volunteers.ts` (T-142e), the staff-only register of hours. Its own
 * entry point (`@oculus/core/personnel`), so start-up doesn't carry it.
 */
import { normalizeEmail } from "./accounts.js";
import { isPlainObject, issue, type Issue, type Validated } from "./issues.js";
import { IssueList, readPlainData } from "./plain-data.js";
import { isRecordId } from "./record-id-pattern.js";
import { checkPlainText, onlyKeys } from "./site-menus.js";

export const MAX_PERSONNEL_TYPES = 20;
export const MAX_PERSONNEL_PROFILES = 500;
export const MAX_TYPE_NAME = 60;
export const MAX_PERSON_NAME = 200;
export const MAX_PERSON_TITLE = 200;
export const MAX_BIOGRAPHY_PARAGRAPHS = 10;
export const MAX_BIOGRAPHY_PARAGRAPH = 2_000;
export const MAX_EXPERTISE = 20;
export const MAX_EXPERTISE_LENGTH = 100;
export const MAX_PERSON_PHONE = 40;
export const MAX_PERSON_WEBSITE = 500;
export const MAX_PERSON_SLUG = 80;

/** One group people are shown in, in the order the site keeps them. */
export interface PersonnelType {
  /** Made from its first name and kept for its life; what a profile and a page's block name. */
  readonly key: string;
  /** One of them: "Archivist". */
  readonly name: string;
  /** The heading over them all: "Archivists". */
  readonly plural: string;
}

/** What a site has until it changes them. */
export const DEFAULT_PERSONNEL_TYPES: readonly PersonnelType[] = Object.freeze(
  [
    { key: "archivist", name: "Archivist", plural: "Archivists" },
    { key: "staff", name: "Staff", plural: "Staff" },
    { key: "volunteer", name: "Volunteer", plural: "Volunteers" },
    { key: "board", name: "Board member", plural: "Board" },
  ].map((t) => Object.freeze(t)),
);

/** The fields shown only once turned on. The name isn't one: a listed person has a name. */
export const PROFILE_FIELDS = Object.freeze([
  "title",
  "photo",
  "biography",
  "expertise",
  "years",
  "email",
  "phone",
  "website",
] as const);
export type ProfileField = (typeof PROFILE_FIELDS)[number];

export interface PersonnelProfile {
  readonly name: string;
  /** Title or position. */
  readonly title: string;
  readonly biography: readonly string[];
  /** Areas of work or expertise. */
  readonly expertise: readonly string[];
  /** Years of service; `until` null while they still serve, or when it isn't said. */
  readonly since: number | null;
  readonly until: number | null;
  /** The public contact, typed here: never taken from an account. */
  readonly email: string;
  readonly phone: string;
  readonly website: string;
  /** One of the site's own images, with its description there. */
  readonly photoMediaId: string | null;
  /** The fields the public sees. */
  readonly show: readonly ProfileField[];
}

export const PROFILE_KEYS = [
  "name",
  "title",
  "biography",
  "expertise",
  "since",
  "until",
  "email",
  "phone",
  "website",
  "photoMediaId",
  "show",
] as const;

const KEY = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** A type's key: 1 to 40 lower-case letters, digits and single hyphens. */
export function isPersonnelTypeKey(value: unknown): value is string {
  return typeof value === "string" && value.length <= 40 && KEY.test(value);
}

/** Words as an address: lower-case letters, digits and hyphens; "" when none are left. */
export function addressOfWords(words: string, max: number): string {
  return words
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+/, "")
    .slice(0, max)
    .replace(/-+$/, "");
}

/** The first of `base`, `base-2`, `base-3` … that isn't taken. */
export function freeAddress(base: string, taken: ReadonlySet<string>, max: number): string {
  if (!taken.has(base)) return base;
  for (let n = 2; ; n += 1) {
    const end = `-${String(n)}`;
    const next = `${base.slice(0, max - end.length).replace(/-+$/, "")}${end}`;
    if (!taken.has(next)) return next;
  }
}

/** Someone's address under `/profiles/`, from their name now ("person" for a name with no letters a-z). */
export function profileSlug(name: string, taken: ReadonlySet<string>): string {
  return freeAddress(addressOfWords(name, MAX_PERSON_SLUG) || "person", taken, MAX_PERSON_SLUG);
}

export function isProfileSlug(value: unknown): value is string {
  return typeof value === "string" && value.length <= MAX_PERSON_SLUG && KEY.test(value);
}

const LIMITS = {
  maxDepth: 4,
  maxValues: 200,
  maxStringLength: MAX_BIOGRAPHY_PARAGRAPH * 2,
  maxKeyLength: 40,
  maxTotalChars: 60_000,
};

function read(input: unknown, what: string): unknown {
  const issues = new IssueList(20);
  const data = readPlainData(input, [], LIMITS, issues);
  if (data !== undefined) return data;
  throw new Unreadable(
    issues.items.length > 0
      ? [...issues.items]
      : [issue([], "unreadable", `${what} can't be read.`)],
  );
}
class Unreadable extends Error {
  constructor(readonly issues: Issue[]) {
    super("unreadable");
  }
}
function checked<T>(what: string, work: () => Validated<T>): Validated<T> {
  try {
    return work();
  } catch (error) {
    return {
      ok: false,
      issues:
        error instanceof Unreadable
          ? error.issues
          : [issue([], "unreadable", `${what} can't be read.`)],
    };
  }
}

/**
 * Checks a site's types: 1 to 20 `{ key?, name, plural }` in the order they
 * show. One with no key is new and gets one from its name; no two share a
 * key or a name.
 */
export function checkPersonnelTypes(input: unknown): Validated<readonly PersonnelType[]> {
  return checked("The groups", () => {
    const list = read(input, "The groups");
    if (!Array.isArray(list) || list.length < 1 || list.length > MAX_PERSONNEL_TYPES) {
      return {
        ok: false,
        issues: [
          issue(
            ["types"],
            "invalid_types",
            `A site has 1 to ${String(MAX_PERSONNEL_TYPES)} groups of people.`,
          ),
        ],
      };
    }
    const issues: Issue[] = [];
    const keys = new Set<string>();
    list.forEach((row: unknown, i) => {
      if (!isPlainObject(row) || row.key === undefined) return;
      const at = ["types", i, "key"];
      if (!isPersonnelTypeKey(row.key)) {
        issues.push(issue(at, "invalid_key", "A group's key is as the site gave it."));
      } else if (keys.has(row.key)) {
        issues.push(issue(at, "duplicate_key", "Each group is listed once."));
      } else keys.add(row.key);
    });
    const names = new Set<string>();
    const out: PersonnelType[] = [];
    list.forEach((row: unknown, i) => {
      const at = ["types", i];
      if (!isPlainObject(row)) {
        issues.push(issue(at, "not_an_object", "A group is { name, plural }."));
        return;
      }
      onlyKeys(row, ["key", "name", "plural"], at, issues);
      const name = checkPlainText(row.name, MAX_TYPE_NAME, [...at, "name"], issues, "A name");
      const plural = checkPlainText(
        row.plural,
        MAX_TYPE_NAME,
        [...at, "plural"],
        issues,
        "A heading",
      );
      if (name === undefined || plural === undefined) return;
      if (names.has(name.toLowerCase())) {
        issues.push(
          issue([...at, "name"], "duplicate_name", "Two groups can't have the same name."),
        );
        return;
      }
      names.add(name.toLowerCase());
      let key = row.key;
      if (!isPersonnelTypeKey(key)) {
        key = freeAddress(addressOfWords(name, 40) || "group", keys, 40);
        keys.add(key as string);
      }
      out.push(Object.freeze({ key: key as string, name, plural }));
    });
    return issues.length > 0 ? { ok: false, issues } : { ok: true, value: Object.freeze(out) };
  });
}

/** The types as stored, or the ones a site starts with. */
export function personnelTypesOf(stored: unknown): readonly PersonnelType[] {
  const types = checkPersonnelTypes(stored);
  return types.ok ? types.value : DEFAULT_PERSONNEL_TYPES;
}

/** An http(s) address, as `URL` writes it, or undefined. */
function websiteOf(value: string): string | undefined {
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(value) ? value : `https://${value}`);
    const ok =
      (url.protocol === "https:" || url.protocol === "http:") &&
      url.username === "" &&
      url.password === "" &&
      url.hostname.includes(".");
    return ok && url.href.length <= MAX_PERSON_WEBSITE ? url.href : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Checks a profile, every problem found. Only the name is required; a list
 * left out is empty. A field turned on with nothing in it is refused, so
 * what `show` says is what the public sees.
 */
export function checkPersonnelProfile(input: unknown): Validated<PersonnelProfile> {
  return checked("The profile", () => {
    const data = read(input, "The profile");
    if (!isPlainObject(data)) {
      return { ok: false, issues: [issue([], "not_an_object", "A profile is an object.")] };
    }
    const issues: Issue[] = [];
    onlyKeys(data, PROFILE_KEYS, [], issues);
    /** Optional one-line words: "" when left empty. */
    const line = (key: string, max: number, what: string): string => {
      const value = data[key];
      if (value === undefined || value === null) return "";
      if (typeof value === "string" && value.trim() === "") return "";
      return checkPlainText(value, max, [key], issues, what) ?? "";
    };
    const lines = (key: string, most: number, max: number, what: string): readonly string[] => {
      const value = data[key] ?? [];
      if (!Array.isArray(value) || value.length > most) {
        issues.push(issue([key], "invalid_list", `Give at most ${String(most)}, as a list.`));
        return [];
      }
      return Object.freeze(
        value.flatMap((v: unknown, i) => {
          const text = checkPlainText(v, max, [key, i], issues, what);
          return text === undefined ? [] : [text];
        }),
      );
    };
    const year = (key: "since" | "until"): number | null => {
      const value = data[key] ?? null;
      if (value === null) return null;
      if (typeof value === "number" && Number.isInteger(value) && value >= 1800 && value <= 2200) {
        return value;
      }
      issues.push(issue([key], "invalid_year", "A year is written 2019."));
      return null;
    };
    const name = checkPlainText(data.name, MAX_PERSON_NAME, ["name"], issues, "A name");
    const title = line("title", MAX_PERSON_TITLE, "A title");
    const biography = lines(
      "biography",
      MAX_BIOGRAPHY_PARAGRAPHS,
      MAX_BIOGRAPHY_PARAGRAPH,
      "A paragraph",
    );
    const expertise = lines("expertise", MAX_EXPERTISE, MAX_EXPERTISE_LENGTH, "An area of work");
    const since = year("since");
    const until = year("until");
    if (since !== null && until !== null && until < since) {
      issues.push(issue(["until"], "ends_before_start", "The last year is before the first."));
    }
    const typedEmail = line("email", 254, "An email address");
    const email = typedEmail === "" ? "" : normalizeEmail(typedEmail);
    if (email === undefined) {
      issues.push(issue(["email"], "invalid_email", "That isn't an email address."));
    }
    const phone = line("phone", MAX_PERSON_PHONE, "A phone number");
    const typedWebsite = line("website", MAX_PERSON_WEBSITE, "A website");
    const website = typedWebsite === "" ? "" : websiteOf(typedWebsite);
    if (website === undefined) {
      issues.push(
        issue(
          ["website"],
          "invalid_website",
          "A website is an address such as https://example.org.",
        ),
      );
    }
    const photo = data.photoMediaId ?? null;
    if (photo !== null && !isRecordId(photo)) {
      issues.push(issue(["photoMediaId"], "invalid_photo", "Choose one of the site's images."));
    }
    const has: Readonly<Record<ProfileField, boolean>> = {
      title: title !== "",
      photo: photo !== null,
      biography: biography.length > 0,
      expertise: expertise.length > 0,
      years: since !== null || until !== null,
      email: email !== "",
      phone: phone !== "",
      website: website !== "",
    };
    const wanted = data.show ?? [];
    if (
      !Array.isArray(wanted) ||
      !wanted.every((f) => (PROFILE_FIELDS as readonly unknown[]).includes(f))
    ) {
      issues.push(
        issue(["show"], "invalid_field", `Only these can be shown: ${PROFILE_FIELDS.join(", ")}.`),
      );
    } else {
      for (const field of PROFILE_FIELDS) {
        if (wanted.includes(field) && !has[field]) {
          issues.push(
            issue(["show", field], "nothing_to_show", "It is empty: fill it in, or turn it off."),
          );
        }
      }
    }
    if (
      issues.length > 0 ||
      name === undefined ||
      email === undefined ||
      website === undefined ||
      !Array.isArray(wanted)
    ) {
      return { ok: false, issues };
    }
    return {
      ok: true,
      value: Object.freeze({
        name,
        title,
        biography,
        expertise,
        since,
        until,
        email,
        phone,
        website,
        photoMediaId: photo as string | null,
        show: Object.freeze(PROFILE_FIELDS.filter((f) => wanted.includes(f))),
      }),
    };
  });
}

/** One listed person as the public sees them: only what was turned on is there. */
export interface PublicPerson {
  readonly slug: string;
  readonly name: string;
  readonly type: string;
  readonly title?: string;
  readonly photoMediaId?: string;
  readonly biography?: readonly string[];
  readonly expertise?: readonly string[];
  readonly since?: number;
  readonly until?: number;
  readonly email?: string;
  readonly phone?: string;
  readonly website?: string;
}

/**
 * What the public reader answered, checked again before it is drawn: each
 * value by the profile's own rules, and a person who doesn't pass left out.
 */
export function publicPeopleOf(stored: unknown): {
  readonly types: readonly PersonnelType[];
  readonly people: readonly PublicPerson[];
} {
  const answer = isPlainObject(stored) ? stored : {};
  const rows = Array.isArray(answer.people) ? (answer.people as unknown[]) : [];
  const people = rows.flatMap((row): PublicPerson[] => {
    if (!isPlainObject(row)) return [];
    const { slug, type, ...fields } = row;
    const profile = checkPersonnelProfile(fields);
    if (!profile.ok || !isProfileSlug(slug) || !isPersonnelTypeKey(type)) return [];
    const p = profile.value;
    return [
      Object.freeze({
        slug,
        type,
        name: p.name,
        ...(p.title === "" ? {} : { title: p.title }),
        ...(p.photoMediaId === null ? {} : { photoMediaId: p.photoMediaId }),
        ...(p.biography.length === 0 ? {} : { biography: p.biography }),
        ...(p.expertise.length === 0 ? {} : { expertise: p.expertise }),
        ...(p.since === null ? {} : { since: p.since }),
        ...(p.until === null ? {} : { until: p.until }),
        ...(p.email === "" ? {} : { email: p.email }),
        ...(p.phone === "" ? {} : { phone: p.phone }),
        ...(p.website === "" ? {} : { website: p.website }),
      }),
    ];
  });
  return Object.freeze({ types: personnelTypesOf(answer.types), people: Object.freeze(people) });
}

/** People under their types' headings, in the site's order; a type with nobody is left out. */
export function peopleByType(
  types: readonly PersonnelType[],
  people: readonly PublicPerson[],
  only?: string,
): readonly { readonly type: PersonnelType; readonly people: readonly PublicPerson[] }[] {
  const wanted = only?.trim().toLowerCase();
  return types.flatMap((type) => {
    // A block names a group by its key, or as the site writes it.
    const names = [type.key, type.name.toLowerCase(), type.plural.toLowerCase()];
    if (wanted !== undefined && !names.includes(wanted)) return [];
    const own = people.filter((p) => p.type === type.key);
    return own.length === 0 ? [] : [{ type, people: own }];
  });
}
