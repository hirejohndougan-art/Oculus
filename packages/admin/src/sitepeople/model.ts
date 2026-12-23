/** The people a site names in public (T-201, D-730): what the server sends, and the form for one profile. */
import { PROFILE_FIELDS, type PersonnelProfile, type ProfileField } from "@oculus/core/personnel";

export { PROFILE_FIELDS };
export type { ProfileField };

export interface Group {
  readonly key?: string;
  readonly name: string;
  readonly plural: string;
}

export interface ProfileView {
  readonly id: string;
  readonly slug: string;
  readonly type: string;
  readonly userId: string | null;
  readonly userName: string | null;
  readonly listed: boolean;
  readonly profile: PersonnelProfile;
  readonly version: number;
}

export interface SitePeopleView {
  readonly types: readonly (Group & { readonly key: string })[];
  readonly typesVersion: number;
  readonly people: readonly ProfileView[];
}

export interface OwnProfile extends ProfileView {
  readonly siteId: string;
  readonly siteName: string;
  readonly typeName: string;
}

export const sitePeopleKey = (siteId: string) => ["site", siteId, "personnel"] as const;
export const OWN_PROFILES_KEY = ["my-profiles"] as const;
export const sitePeoplePath = (siteId: string) =>
  `/api/sites/${encodeURIComponent(siteId)}/personnel`;

/** A profile as typed: every value a string, lists as lines. */
export interface ProfileForm {
  readonly name: string;
  readonly title: string;
  readonly biography: string;
  readonly expertise: string;
  readonly since: string;
  readonly until: string;
  readonly email: string;
  readonly phone: string;
  readonly website: string;
  readonly photoMediaId: string;
  readonly show: readonly ProfileField[];
}

export function formOf(profile?: PersonnelProfile): ProfileForm {
  return {
    name: profile?.name ?? "",
    title: profile?.title ?? "",
    biography: profile?.biography.join("\n\n") ?? "",
    expertise: profile?.expertise.join("\n") ?? "",
    since: profile?.since == null ? "" : String(profile.since),
    until: profile?.until == null ? "" : String(profile.until),
    email: profile?.email ?? "",
    phone: profile?.phone ?? "",
    website: profile?.website ?? "",
    photoMediaId: profile?.photoMediaId ?? "",
    show: profile?.show ?? [],
  };
}

const partsOf = (text: string, by: RegExp) =>
  text
    .split(by)
    .map((part) => part.replace(/\s*\n\s*/g, " ").trim())
    .filter((part) => part !== "");

/** A typed year as a number; anything else as typed, for the server to refuse in words. */
function yearOf(text: string): number | string | null {
  const typed = text.trim();
  if (typed === "") return null;
  return /^\d{4}$/.test(typed) ? Number(typed) : typed;
}

/** The form as the server takes it. */
export function bodyOf(form: ProfileForm): Record<string, unknown> {
  return {
    name: form.name,
    title: form.title,
    biography: partsOf(form.biography, /\n\s*\n/),
    expertise: partsOf(form.expertise, /\n/),
    since: yearOf(form.since),
    until: yearOf(form.until),
    email: form.email.trim(),
    phone: form.phone,
    website: form.website,
    photoMediaId: form.photoMediaId === "" ? null : form.photoMediaId,
    show: form.show,
  };
}
