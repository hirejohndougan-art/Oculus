/**
 * Site password rules (T-019d1, D-019, D-052 "Site passwords", D-128).
 * Pure: `packages/db`'s `site-passwords.ts` stores the hash and keeps the
 * counters.
 *
 * - **A new site password** is checked as a person's is (`checkNewPassword`:
 *   NFC, at most 1,024 bytes, not a common password, not mostly context
 *   words), and, because many staff share it, needs at least
 *   `MIN_SITE_PASSWORD_LENGTH` (15) characters (ASVS 5.0 6.2.1's
 *   recommended length), also after its context words (the organization's
 *   and the site's names, and Oculus's own words) are taken out. The
 *   messages never repeat it.
 * - **Throttle** (D-068's counters, `sign_in_throttles`): every attempt to
 *   unlock a site counts on two counters, one for the person on that site
 *   (`siteThrottleUserKey`, the account rule: 5 free, then waits doubling to
 *   15 minutes, forgotten after 24 hours) and one for the site as a whole
 *   (`siteThrottleKey`, `SITE_THROTTLE`: 30 free, waits doubling to 5
 *   minutes, forgotten after an hour), so a whole staff guessing together
 *   gets about as far as one person, and nobody is ever locked out for good.
 *   The per-site wait is shorter than sign-in's address wait: anyone with a
 *   role on the site can push it, and it should never keep colleagues out
 *   for long. A right password gives the site's counter its try back, the
 *   time too (S-091, D-128's amendment), so the wait and the hour run from
 *   the last wrong try, however many people open the site meanwhile.
 */
import { createHash, randomBytes } from "node:crypto";
import { issue, type Issue, type Validated } from "./issues.js";
import { checkNewPassword, passwordContextWords, type PasswordContext } from "./passwords.js";
import { ACCOUNT_THROTTLE, throttleSourceKey, type ThrottleRule } from "./sign-in-throttle.js";

/** The shortest site password, in characters (D-052). */
export const MIN_SITE_PASSWORD_LENGTH = 15;

/** The per-person, per-site counter's rule: sign-in's account rule. */
export const SITE_USER_THROTTLE: ThrottleRule = ACCOUNT_THROTTLE;

/** The whole site's counter's rule (D-128). */
export const SITE_THROTTLE: ThrottleRule = Object.freeze({
  free: 30,
  baseSeconds: 1,
  maxSeconds: 5 * 60,
  resetAfterSeconds: 60 * 60,
});

/** Who and where a new site password is for. */
export interface SitePasswordContext {
  readonly organizationName?: string;
  readonly siteName?: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function characters(text: string): number {
  return Array.from(text).length;
}

/**
 * Checks a new site password: `checkNewPassword`'s rules, then at least
 * `MIN_SITE_PASSWORD_LENGTH` characters, with and without its context
 * words. Returns its NFC form, never trimmed or otherwise changed, or the
 * issues (`not_text`, `invalid_text`, `too_short`, `too_long`,
 * `common_password`, `context_words`).
 */
export function checkNewSitePassword(
  input: unknown,
  context: SitePasswordContext = {},
): Validated<string> {
  const words: PasswordContext = {
    ...(context.organizationName === undefined
      ? {}
      : { organizationName: context.organizationName }),
    words: context.siteName === undefined ? [] : [context.siteName],
  };
  const checked = checkNewPassword(input, words);
  if (!checked.ok) {
    // Not text, broken text or too long: as the person's rule says. Anything
    // else under 15 characters is first of all too short for a site.
    const unusable = checked.issues.some((i) =>
      ["not_text", "invalid_text", "too_long"].includes(i.code),
    );
    if (
      !unusable &&
      typeof input === "string" &&
      characters(input.normalize("NFC")) < MIN_SITE_PASSWORD_LENGTH
    ) {
      return { ok: false, issues: [tooShort()] };
    }
    return checked;
  }
  const password = checked.value;
  const issues: Issue[] = [];
  if (characters(password) < MIN_SITE_PASSWORD_LENGTH) {
    issues.push(tooShort());
  } else {
    let rest = password.toLowerCase();
    const list = passwordContextWords(words).sort((a, b) => b.length - a.length);
    for (const word of list) rest = rest.split(word).join("");
    if (characters(rest) < MIN_SITE_PASSWORD_LENGTH) {
      issues.push(
        issue(
          [],
          "context_words",
          "That password is mostly made of names or words connected with this site. Choose another.",
        ),
      );
    }
  }
  return issues.length > 0 ? { ok: false, issues } : { ok: true, value: password };
}

function tooShort(): Issue {
  return issue(
    [],
    "too_short",
    `A site password is shared by its staff, so it needs at least ${String(MIN_SITE_PASSWORD_LENGTH)} characters.`,
  );
}

/** The whole site's counter: `site:` and the site ID, lower case. */
export function siteThrottleKey(siteId: string): string {
  if (!UUID.test(siteId)) throw new TypeError("siteId is a site ID.");
  return `site:${siteId.toLowerCase()}`;
}

/** The counter for one person on one site: `site-user:<site ID>:<user ID>`. */
export function siteThrottleUserKey(siteId: string, userId: string): string {
  if (!UUID.test(siteId)) throw new TypeError("siteId is a site ID.");
  if (!UUID.test(userId)) throw new TypeError("userId is a user ID.");
  return `site-user:${siteId.toLowerCase()}:${userId.toLowerCase()}`;
}

// ---------------------------------------------------------------------------
// The public side (T-080f2, D-152)

/**
 * A site's public access: `open` (anyone, the default), `password` (visitors
 * enter the site's password, D-128's) or `restricted` (closed to the public).
 */
export const PUBLIC_ACCESS = Object.freeze(["open", "password", "restricted"] as const);
export type PublicAccess = (typeof PUBLIC_ACCESS)[number];

export function isPublicAccess(value: unknown): value is PublicAccess {
  return typeof value === "string" && (PUBLIC_ACCESS as readonly string[]).includes(value);
}

/** How long a visitor's unlock lasts: 7 days (D-152). */
export const VISITOR_UNLOCK_SECONDS = 7 * 24 * 60 * 60;

/** The per-visitor-address counter's rule: sign-in's account rule (D-152). */
export const VISITOR_THROTTLE: ThrottleRule = ACCOUNT_THROTTLE;

/** The whole site's counter for visitors' tries: `SITE_THROTTLE`'s rule under its own key. */
export const SITE_PUBLIC_THROTTLE: ThrottleRule = SITE_THROTTLE;

/** The site's counter for visitors' tries, apart from staff's `site:` (D-152). */
export function siteThrottlePublicKey(siteId: string): string {
  if (!UUID.test(siteId)) throw new TypeError("siteId is a site ID.");
  return `site-public:${siteId.toLowerCase()}`;
}

/**
 * A visitor address's counter for site passwords: `visitor:` and the
 * address's sign-in key (IPv4 per address, IPv6 per /64, unreadable ones
 * shared), kept apart from sign-in's own address counter.
 */
export function visitorThrottleKey(address: unknown): string {
  return `visitor:${throttleSourceKey(address)}`;
}

const VISITOR_TOKEN = /^[A-Za-z0-9_-]{43}$/;

/** A new visitor unlock token: 256 random bits, base64url (43 characters). */
export function newVisitorToken(): string {
  return randomBytes(32).toString("base64url");
}

/** True only for a visitor token in its one canonical spelling. */
export function isVisitorToken(value: unknown): value is string {
  if (typeof value !== "string" || !VISITOR_TOKEN.test(value)) return false;
  return Buffer.from(value, "base64url").toString("base64url") === value;
}

/** The stored form of a visitor token: its SHA-256, 32 bytes. */
export function hashVisitorToken(token: string): Uint8Array {
  return new Uint8Array(createHash("sha256").update(token, "utf8").digest());
}
