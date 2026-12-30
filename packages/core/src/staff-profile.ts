/**
 * A signed-in person's own profile, for the people they work with (S-3170,
 * D-1500). Pure: a profile is checked here, whole; who may read or change one
 * is the service's.
 *
 * Not `personnel.ts` (T-201), which is what a site tells the public about
 * someone: nothing here is ever public. Each way of reaching a person says
 * who sees it: everyone who signs in, or system managers alone. Its own entry
 * point (`@oculus/core/staff-profile`), so start-up doesn't carry it.
 */
import { normalizeEmail } from "./accounts.js";
import { isPlainObject, issue, type Issue, type Validated } from "./issues.js";
import { IssueList, readPlainData } from "./plain-data.js";
import {
  MAX_STAFF_TITLE,
  MAX_STAFF_ABOUT,
  MAX_STAFF_SUBJECTS,
  MAX_STAFF_SUBJECT,
  MAX_STAFF_PHONE,
  MAX_STAFF_ADDRESS,
  MAX_STAFF_PHOTO_BYTES,
  STAFF_DAYS,
  STAFF_REACH,
  type StaffReach,
  STAFF_CONTACTS,
  type StaffProfile,
  EMPTY_STAFF_PROFILE,
} from "./staff-profile-parts.js";
import { checkPlainText, onlyKeys } from "./site-menus.js";

export * from "./staff-profile-parts.js";

const KEYS = Object.keys(EMPTY_STAFF_PROFILE);
const LIMITS = {
  maxDepth: 3,
  maxValues: 100,
  maxStringLength: MAX_STAFF_ABOUT * 2,
  maxKeyLength: 40,
  maxTotalChars: 10_000,
};

/** The members of `all` that `value` lists, in `all`'s order; undefined when it lists anything else. */
function chosen<T extends string>(value: unknown, all: readonly T[]): readonly T[] | undefined {
  if (!Array.isArray(value)) return undefined;
  if (!value.every((v) => (all as readonly unknown[]).includes(v))) return undefined;
  return Object.freeze(all.filter((v) => value.includes(v)));
}

/** Checks a profile, every problem found. Nothing is required; what is left out is empty. */
export function checkStaffProfile(input: unknown): Validated<StaffProfile> {
  const found = new IssueList(20);
  const data = readPlainData(input, [], LIMITS, found);
  if (!isPlainObject(data)) {
    const issues =
      found.items.length > 0
        ? [...found.items]
        : [issue([], "not_an_object", "A profile is an object.")];
    return { ok: false, issues };
  }
  const issues: Issue[] = [];
  onlyKeys(data, KEYS, [], issues);
  const blank = (value: unknown) =>
    value === undefined || value === null || (typeof value === "string" && value.trim() === "");
  const line = (key: string, max: number, what: string): string =>
    blank(data[key]) ? "" : (checkPlainText(data[key], max, [key], issues, what) ?? "");

  const title = line("title", MAX_STAFF_TITLE, "A job or role");
  const phone = line("phone", MAX_STAFF_PHONE, "A phone number");
  const mobile = line("mobile", MAX_STAFF_PHONE, "A phone number");
  const address = line("address", MAX_STAFF_ADDRESS, "An address");
  const typed = line("email", 254, "An email address");
  const email = typed === "" ? "" : normalizeEmail(typed);
  if (email === undefined) {
    issues.push(issue(["email"], "invalid_email", "That isn't an email address."));
  }
  // Typed in a tall box: a line break is a space.
  const words = data.about;
  const about = blank(words)
    ? ""
    : (checkPlainText(
        typeof words === "string" ? words.replace(/\s*\n\s*/g, " ") : words,
        MAX_STAFF_ABOUT,
        ["about"],
        issues,
        "Words about someone",
      ) ?? "");
  const listed = data.subjects ?? [];
  let subjects: readonly string[] = [];
  if (!Array.isArray(listed) || listed.length > MAX_STAFF_SUBJECTS) {
    issues.push(
      issue(
        ["subjects"],
        "invalid_list",
        `Give at most ${String(MAX_STAFF_SUBJECTS)} subjects, as a list.`,
      ),
    );
  } else {
    subjects = Object.freeze(
      listed.flatMap((v: unknown, i) => {
        const text = checkPlainText(v, MAX_STAFF_SUBJECT, ["subjects", i], issues, "A subject");
        return text === undefined ? [] : [text];
      }),
    );
  }
  const hidden = chosen(data.private ?? EMPTY_STAFF_PROFILE.private, STAFF_CONTACTS);
  if (hidden === undefined) {
    issues.push(
      issue(["private"], "invalid_choice", `Only these can be: ${STAFF_CONTACTS.join(", ")}.`),
    );
  }
  const days = chosen(data.days ?? [], STAFF_DAYS);
  if (days === undefined) {
    issues.push(issue(["days"], "invalid_choice", `Days are ${STAFF_DAYS.join(", ")}.`));
  }
  const reach = data.reach ?? null;
  if (reach !== null && !(STAFF_REACH as readonly unknown[]).includes(reach)) {
    issues.push(issue(["reach"], "invalid_choice", `One of ${STAFF_REACH.join(", ")}.`));
  }
  if (issues.length > 0 || email === undefined || hidden === undefined || days === undefined) {
    return { ok: false, issues };
  }
  return {
    ok: true,
    value: Object.freeze({
      title,
      about,
      subjects,
      email,
      phone,
      mobile,
      address,
      private: hidden,
      reach: reach as StaffReach | null,
      days,
    }),
  };
}

/** The profile as someone else sees it: a private contact is empty unless they manage the system. */
export function staffProfileFor(profile: StaffProfile, viewer: "manager" | "anyone"): StaffProfile {
  if (viewer === "manager") return profile;
  const without = Object.fromEntries(profile.private.map((key) => [key, ""]));
  const open: StaffProfile = { ...profile, ...without };
  // That something is kept back isn't said either, by "Best reached by phone" too (S-2046).
  const kept =
    profile.private.length > 0 &&
    ((profile.reach === "email" && open.email === "") ||
      (profile.reach === "phone" && open.phone === "" && open.mobile === ""));
  return Object.freeze({
    ...open,
    reach: kept ? null : profile.reach,
    private: Object.freeze([]),
  });
}

/** Whether bytes are a JPEG that can be kept as a photo. */
export function isStaffPhoto(bytes: Uint8Array): boolean {
  return (
    bytes.length > 100 &&
    bytes.length <= MAX_STAFF_PHOTO_BYTES &&
    bytes[0] === 0xff &&
    bytes[1] === 0xd8 &&
    bytes[2] === 0xff &&
    (bytes[3] === 0xe0 || bytes[3] === 0xdb) &&
    bytes[bytes.length - 2] === 0xff &&
    bytes[bytes.length - 1] === 0xd9
  );
}
