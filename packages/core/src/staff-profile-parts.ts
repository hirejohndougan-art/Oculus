/**
 * What a staff profile holds (S-3170, D-1500), apart from its checks
 * (staff-profile.ts) so the browser can use it.
 */
export const MAX_STAFF_TITLE = 200;
export const MAX_STAFF_ABOUT = 2_000;
export const MAX_STAFF_SUBJECTS = 20;
export const MAX_STAFF_SUBJECT = 100;
export const MAX_STAFF_PHONE = 40;
export const MAX_STAFF_ADDRESS = 300;
/** A photo is a small JPEG the browser made; the most kept of one. */
export const MAX_STAFF_PHOTO_BYTES = 300 * 1024;

export const STAFF_DAYS = Object.freeze(["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const);
export type StaffDay = (typeof STAFF_DAYS)[number];

export const STAFF_REACH = Object.freeze(["message", "email", "phone"] as const);
export type StaffReach = (typeof STAFF_REACH)[number];

/** The ways of reaching someone, each with who sees it. */
export const STAFF_CONTACTS = Object.freeze(["email", "phone", "mobile", "address"] as const);
export type StaffContact = (typeof STAFF_CONTACTS)[number];
export type StaffAudience = "everyone" | "managers";

export interface StaffProfile {
  /** Their job here. */
  readonly title: string;
  readonly about: string;
  /** What others can ask them about. */
  readonly subjects: readonly string[];
  readonly email: string;
  readonly phone: string;
  readonly mobile: string;
  readonly address: string;
  /** Contacts only system managers see; the others are everyone's. */
  readonly private: readonly StaffContact[];
  /** The best way to reach them, or null when they haven't said. */
  readonly reach: StaffReach | null;
  /** The days they are usually here, Monday first. */
  readonly days: readonly StaffDay[];
}

/** What someone has before they fill anything in: a mobile and an address start private. */
export const EMPTY_STAFF_PROFILE: StaffProfile = Object.freeze({
  title: "",
  about: "",
  subjects: Object.freeze([]),
  email: "",
  phone: "",
  mobile: "",
  address: "",
  private: Object.freeze(["mobile", "address"] as const),
  reach: null,
  days: Object.freeze([]),
});
