/**
 * Emailed two-step codes (T-104a, D-215): John's choice (2026-12-01) that
 * an organization may let people sign in with a code sent to their email
 * instead of an authenticator app. The rules here are pure; storing,
 * checking and limiting them is `@oculus/db`'s second-factor.ts and
 * migration 0264.
 *
 * An emailed code is weaker than an authenticator's (D-215): whoever reads
 * the person's mailbox, or holds the database's writer role (which writes
 * the code's hash), can pass it. It is short-lived, single-use, tied to one
 * session and purpose, stored only as a salted hash and limited in how often
 * it is sent, and the same wrong-code limits apply as for authenticator
 * codes.
 */
import { randomInt } from "node:crypto";

/** Digits in an emailed code: the same 6 as an authenticator's, so one input takes both. */
export const EMAIL_CODE_DIGITS = 6;

/** How long an emailed code works: 10 minutes (the database fixes it too). */
export const EMAIL_CODE_SECONDS = 600;

/** At most this many codes for one session in an hour (the database refuses more). */
export const MAX_EMAIL_CODES_PER_SESSION_HOUR = 5;

/** At most this many codes for one person in an hour, all sessions together. */
export const MAX_EMAIL_CODES_PER_PERSON_HOUR = 10;

/** A new code for the same session waits this long after the last one. */
export const EMAIL_CODE_RESEND_SECONDS = 30;

/** A new code: 6 digits from `crypto.randomInt`, every value equally likely. */
export function newEmailCode(): string {
  return randomInt(0, 10 ** EMAIL_CODE_DIGITS)
    .toString()
    .padStart(EMAIL_CODE_DIGITS, "0");
}

/**
 * An address as the code screen shows it: the first character of the name,
 * then "•••", then the whole domain ("j•••@example.org"). Shown only to the
 * person whose session it is.
 */
export function maskEmailAddress(email: string): string {
  const at = email.lastIndexOf("@");
  if (at < 1) return "•••";
  return `${Array.from(email.slice(0, at))[0] ?? ""}•••${email.slice(at)}`;
}
