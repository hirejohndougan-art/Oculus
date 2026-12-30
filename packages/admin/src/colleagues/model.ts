/** The people who sign in, for each other (S-3170): what the server sends, and one's profile as typed. */
import {
  STAFF_DAYS,
  type StaffContact,
  type StaffDay,
  type StaffProfile,
  type StaffReach,
} from "@oculus/core/staff-profile-parts";
import { t } from "../i18n";

export type { StaffProfile };

export interface Colleague {
  readonly userId: string;
  readonly displayName: string;
  readonly systemManager: boolean;
  readonly roles: readonly {
    readonly role: string;
    readonly label: string;
    readonly siteId: string | null;
  }[];
  readonly profile: StaffProfile;
  readonly photo: string | null;
}
export interface SiteName {
  readonly siteId: string;
  readonly name: string;
}
export interface Directory {
  readonly people: readonly Colleague[];
  readonly sites: readonly SiteName[];
  readonly truncated: boolean;
}
export interface OwnColleague extends Colleague {
  readonly filled: boolean;
  readonly version: number;
}

export const DIRECTORY_KEY = ["staff-directory"] as const;
export const personKey = (userId: string) => [...DIRECTORY_KEY, "person", userId] as const;
/** A profile to change: also where the frame finds one's own photo. */
export const profileKey = (userId: string) => [...DIRECTORY_KEY, "profile", userId] as const;
export const directoryPath = (userId: string, rest = "") =>
  `/api/staff-directory/${encodeURIComponent(userId)}${rest}`;

/** "Cataloger, Invented Archive; Reviewer, every site", or that they have none. */
export function rolesText(person: Colleague, sites: readonly SiteName[]): string {
  if (person.systemManager) return t("colleagues.system_manager");
  const names = new Map(sites.map((s) => [s.siteId, s.name]));
  const where = new Map<string, string[]>();
  for (const g of person.roles) {
    const site = g.siteId === null ? t("colleagues.every_site") : (names.get(g.siteId) ?? "");
    where.set(g.label, [...(where.get(g.label) ?? []), site]);
  }
  return where.size === 0
    ? t("colleagues.no_role")
    : [...where]
        .map(([role, on]) => t("colleagues.role_on", { role, sites: [...new Set(on)].join(", ") }))
        .join("; ");
}

export const dayName = (day: StaffDay) => t(`colleagues.day.${day}`);
export const daysText = (days: readonly StaffDay[]) =>
  STAFF_DAYS.filter((d) => days.includes(d))
    .map(dayName)
    .join(", ");

/** Today as one of the week's days, by this computer's clock. */
export function today(now = new Date()): StaffDay {
  return STAFF_DAYS[(now.getDay() + 6) % 7] ?? "mon";
}

export interface ProfileForm {
  readonly displayName: string;
  readonly title: string;
  readonly about: string;
  readonly subjects: string;
  readonly email: string;
  readonly phone: string;
  readonly mobile: string;
  readonly address: string;
  readonly private: readonly StaffContact[];
  readonly reach: StaffReach | null;
  readonly days: readonly StaffDay[];
}

export function formOf(person: OwnColleague): ProfileForm {
  const { subjects, ...rest } = person.profile;
  return { ...rest, displayName: person.displayName, subjects: subjects.join(", ") };
}

export function bodyOf(form: ProfileForm): { displayName: string; profile: StaffProfile } {
  const { displayName, subjects, ...rest } = form;
  return {
    displayName,
    profile: {
      ...rest,
      subjects: subjects
        .split(/[,\n]/)
        .map((s) => s.trim())
        .filter((s) => s !== ""),
    },
  };
}

export interface Filters {
  readonly find: string;
  readonly site: string;
  readonly role: string;
  readonly day: string;
  readonly order: "last" | "first" | "role";
}
export const NO_FILTERS: Filters = { find: "", site: "", role: "", day: "", order: "last" };
/** The role filter's value for system managers, who hold no role of a site. */
export const SYSTEM = "system";

const lastName = (name: string) => name.trim().split(/\s+/).at(-1) ?? "";
const plain = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** The people who pass every filter, in the order asked for. */
export function shownPeople(
  people: readonly Colleague[],
  filters: Filters,
  sites: readonly SiteName[],
): readonly Colleague[] {
  const words = plain(filters.find).split(/\s+/).filter(Boolean);
  const onSite = (g: Colleague["roles"][number]) =>
    filters.site === "" || g.siteId === null || g.siteId === filters.site;
  const kept = people.filter((p) => {
    const text = plain([p.displayName, p.profile.title, ...p.profile.subjects].join(" "));
    if (!words.every((w) => text.includes(w))) return false;
    if (filters.day !== "" && !p.profile.days.includes(filters.day as StaffDay)) return false;
    if (filters.role === SYSTEM) return p.systemManager;
    if (filters.role !== "") return p.roles.some((g) => g.role === filters.role && onSite(g));
    // A system manager works on every site.
    return filters.site === "" || p.systemManager || p.roles.some(onSite);
  });
  const compare = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: "base" });
  const byLast = (a: Colleague, b: Colleague) =>
    compare(lastName(a.displayName), lastName(b.displayName)) ||
    compare(a.displayName, b.displayName);
  return [...kept].sort(
    filters.order === "first"
      ? (a, b) => compare(a.displayName, b.displayName)
      : filters.order === "role"
        ? (a, b) => compare(rolesText(a, sites), rolesText(b, sites)) || byLast(a, b)
        : byLast,
  );
}
