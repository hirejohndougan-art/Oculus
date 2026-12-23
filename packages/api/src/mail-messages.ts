/**
 * The emails Oculus sends (T-040, D-085): a password reset link (D-078),
 * the one-time set-up code after a system admin resets someone's two-step
 * sign-in (D-077, D-081) and an invitation (D-068). Pure: each function
 * checks its values and returns the message as plain text and simple HTML,
 * or throws a `MailContentError` whose message names the rule, never the
 * value.
 *
 * - **Every value is checked before it is used.** The address must be
 *   exactly core's stored form (`normalizeEmail`: printable ASCII, no
 *   spaces, quotes or angle brackets), the token 32 bytes of base64url in
 *   its one spelling (43 characters), the expiry core's ISO form, the
 *   organization's name free of control characters, line breaks and
 *   direction overrides. **No header value may hold CR, LF or any other
 *   control character** (`checkHeaderValue`), so nothing typed or stored
 *   can add a header (`Bcc:`) or end the headers early.
 * - **Links come only from the configured admin origin**
 *   (`OCULUS_ADMIN_ORIGIN`, checked by `checkAdminOrigin`), never from a
 *   request's `Host`: `<origin>/reset#<token>` (D-081), `<origin>/sign-in`
 *   for the set-up code (the code is typed on the set-up screen, so it is
 *   never in a URL), `<origin>/invitation#<token>`. The token is in the
 *   fragment, which browsers send in no request line or `Referer`.
 * - **The subject holds no token** and nothing about the account: each kind
 *   has one fixed subject.
 * - **Plain text plus simple HTML built from the same paragraphs**, so the
 *   two can't say different things; every value in the HTML is escaped
 *   (`escapeHtml`), the link included. No images, no style sheets, no
 *   tracking pixels, nothing loaded from anywhere.
 * - Nothing about the account beyond the link (ROADMAP T-040): no name, no
 *   organization for a reset; an invitation names the organization the
 *   person is invited to, which the inviter chose.
 */
import { normalizeEmail } from "@oculus/core";
import { CRON_FIX } from "./update-git-status.js";

/** Which message: also the log's `operation` (never the address or token). */
export type MailKind =
  | "password_reset"
  | "password_changed"
  | "two_step_setup"
  | "two_step_code"
  | "two_step_alert"
  | "two_step_changed"
  | "two_step_lost_code"
  | "two_step_reset_by_link"
  | "invitation"
  | "deed_form_link"
  | "community_invitation"
  | "deed_copy"
  | "membership_reminder"
  | "policy_reminder"
  | "care_reminder"
  | "loan_reminder"
  | "date_reminder"
  | "update_rolled_back"
  | "update_job_stopped"
  | "fixity_failed"
  | "system_manager_notice"
  | "setup_test"
  | "item_messages"
  | "visitor_code";

/** A file sent with a message: only the donor's copy of a signed deed (T-067f4a, D-157). */
export interface MailAttachment {
  /** A plain name: lower-case letters, digits, dots and hyphens, ending `.pdf`. */
  readonly fileName: string;
  readonly contentType: "application/pdf";
  readonly content: Uint8Array;
}

/** A message ready to send. */
export interface RenderedMail {
  readonly kind: MailKind;
  /** The account's (or invitee's) own address, in core's stored form. */
  readonly to: string;
  readonly subject: string;
  readonly text: string;
  readonly html: string;
  /**
   * The bearer values in the message (the token). The development sender
   * hides them unless `OCULUS_DEV_MAIL_SHOW_TOKENS=1`; nothing else reads
   * them.
   */
  readonly secrets: readonly string[];
  /** Milliseconds since the epoch after which sending is pointless (the link has expired). */
  readonly notAfter: number;
  /** Files sent with it (the donor's copy only); absent for every other message. */
  readonly attachments?: readonly MailAttachment[];
}

/** Why a message can't be built. The message names the rule, never the value. */
export class MailContentError extends Error {
  override readonly name = "MailContentError";
  constructor(
    readonly code: "bad_address" | "bad_token" | "bad_expiry" | "bad_value" | "bad_origin",
  ) {
    super(`The message can't be built: ${code}.`);
  }
}

// C0 and C1 controls (CR and LF among them), DEL, and the Unicode line and
// paragraph separators: none may appear in a header.
const HEADER_REFUSED = /[\p{Cc}\u2028\u2029]/u;
// The same, plus the direction overrides that can make text read as
// something else (as core's display-name rule).
const TEXT_REFUSED = /[\p{Cc}\u2028\u2029\u202a-\u202e\u2066-\u2069]/u;
/** 32 random bytes as base64url, no padding: the one spelling of every Oculus token. */
const TOKEN = /^[A-Za-z0-9_-]{43}$/;
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const MAX_HEADER_VALUE = 998;
const MAX_ORGANIZATION_NAME = 200;

/**
 * Throws unless `value` is text fit for a header: no CR, LF or other
 * control character, no line or paragraph separator, at most 998
 * characters (RFC 5322 §2.1.1). Returns it unchanged.
 */
export function checkHeaderValue(value: unknown): string {
  if (typeof value !== "string" || value.length > MAX_HEADER_VALUE || HEADER_REFUSED.test(value)) {
    throw new MailContentError("bad_value");
  }
  return value;
}

/** Throws unless `value` is an address exactly in core's stored form. */
export function checkAddress(value: unknown): string {
  const text = checkHeaderValueAs(value, "bad_address");
  if (normalizeEmail(text) !== text) throw new MailContentError("bad_address");
  return text;
}

function checkHeaderValueAs(value: unknown, code: MailContentError["code"]): string {
  try {
    return checkHeaderValue(value);
  } catch {
    throw new MailContentError(code);
  }
}

function checkToken(value: unknown): string {
  if (typeof value !== "string" || !TOKEN.test(value)) throw new MailContentError("bad_token");
  return value;
}

function checkExpiry(value: unknown): number {
  if (typeof value !== "string" || !ISO.test(value)) throw new MailContentError("bad_expiry");
  const at = Date.parse(value);
  if (!Number.isFinite(at) || new Date(at).toISOString() !== value) {
    throw new MailContentError("bad_expiry");
  }
  return at;
}

function checkCount(value: unknown): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > 1_000_000) {
    throw new MailContentError("bad_value");
  }
  return value;
}

/** How long a message without a link is still worth sending (a day). */
const NOTICE_LIFE_MS = 86_400_000;

function checkName(value: unknown): string {
  if (
    typeof value !== "string" ||
    value.trim() === "" ||
    value.length > MAX_ORGANIZATION_NAME ||
    TEXT_REFUSED.test(value)
  ) {
    throw new MailContentError("bad_value");
  }
  return value;
}

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * The admin's origin for links, or a `MailContentError` (`bad_origin`):
 * a bare origin (`https://admin.example.org`, no path, query, fragment or
 * credentials), https only, except `http://localhost` (or 127.0.0.1, [::1])
 * outside production.
 */
export function checkAdminOrigin(value: unknown, production: boolean): string {
  if (typeof value !== "string" || value === "" || HEADER_REFUSED.test(value)) {
    throw new MailContentError("bad_origin");
  }
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new MailContentError("bad_origin");
  }
  if (url.origin !== value) throw new MailContentError("bad_origin");
  if (url.protocol === "https:") return value;
  if (url.protocol === "http:" && !production && LOOPBACK_HOSTS.has(url.hostname)) return value;
  throw new MailContentError("bad_origin");
}

/**
 * A public site's address for a link in a message: an origin as
 * `checkAdminOrigin` takes it, or (D-230, a site at a path on the admin's
 * host) that origin followed by plain path segments, `/archives`, with no
 * trailing slash, query or fragment.
 */
export function checkSiteAddress(value: unknown, production: boolean): string {
  if (typeof value !== "string") throw new MailContentError("bad_origin");
  const path = /^(https?:\/\/[^/?#]+)((?:\/[a-z0-9]+(?:-[a-z0-9]+)*)*)$/.exec(value);
  if (path === null) throw new MailContentError("bad_origin");
  return checkAdminOrigin(path[1], production) + (path[2] ?? "");
}

/** Escapes text for HTML content and double- or single-quoted attributes. */
export function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/** `17:35 UTC on 24 November 2026`: the time zone said, since the server's isn't the reader's. */
export function expiryText(at: number): string {
  const d = new Date(at);
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  return `${hh}:${mm} UTC on ${String(d.getUTCDate())} ${MONTHS[d.getUTCMonth()] ?? ""} ${String(d.getUTCFullYear())}`;
}

/** A paragraph: plain text, or a link shown as its own address. */
type Part = { readonly text: string } | { readonly link: string };

function build(
  kind: MailKind,
  to: string,
  subject: string,
  parts: readonly Part[],
  secrets: readonly string[],
  notAfter: number,
): RenderedMail {
  checkHeaderValue(subject);
  const text = `${parts.map((p) => ("link" in p ? p.link : p.text)).join("\n\n")}\n`;
  const body = parts
    .map((p) =>
      "link" in p
        ? `<p><a href="${escapeHtml(p.link)}">${escapeHtml(p.link)}</a></p>`
        : `<p>${escapeHtml(p.text)}</p>`,
    )
    .join("\n");
  const html =
    `<!DOCTYPE html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n` +
    `<title>${escapeHtml(subject)}</title>\n</head>\n<body>\n${body}\n</body>\n</html>\n`;
  return Object.freeze({
    kind,
    to,
    subject,
    text,
    html,
    secrets: Object.freeze([...secrets]),
    notAfter,
  });
}

/** The largest PDF sent as a donor's copy (bytes): mail servers commonly take 10 MB or more. */
export const MAX_DEED_COPY_BYTES = 5 * 1024 * 1024;
const DEED_COPY_NAME = /^[a-z0-9][a-z0-9.-]{0,95}\.pdf$/;
const DIGEST = /^[0-9a-f]{64}$/;

/** What `renderDeedCopy` needs: the signed form's PDF (D-154) and who to thank. */
export interface DeedCopyMailInput {
  /** The address the donor gave on the form (the answer linked to `donor.email`). */
  readonly email: string;
  readonly organizationName: string;
  /** When the form was received (core's ISO form). */
  readonly signedAt: string;
  /** The SHA-256 digest printed on every page of the PDF. */
  readonly digest: string;
  readonly fileName: string;
  readonly pdf: Uint8Array;
}

/**
 * The donor's copy of the deed they signed online (T-067f4a, D-157): the
 * fixed PDF attached, with nothing in the message a donor didn't see on the
 * form (no staff-only wording, no address or browser). No link: nothing to
 * click, so nothing to imitate.
 */
export function renderDeedCopy(input: DeedCopyMailInput): RenderedMail {
  const to = checkAddress(input.email);
  const organization = checkName(input.organizationName);
  const at = checkExpiry(input.signedAt);
  if (typeof input.digest !== "string" || !DIGEST.test(input.digest)) {
    throw new MailContentError("bad_value");
  }
  if (typeof input.fileName !== "string" || !DEED_COPY_NAME.test(input.fileName)) {
    throw new MailContentError("bad_value");
  }
  const pdf = input.pdf;
  if (
    !(pdf instanceof Uint8Array) ||
    pdf.byteLength < 5 ||
    pdf.byteLength > MAX_DEED_COPY_BYTES ||
    Buffer.from(pdf.buffer, pdf.byteOffset, 5).toString("latin1") !== "%PDF-"
  ) {
    throw new MailContentError("bad_value");
  }
  const mail = build(
    "deed_copy",
    to,
    "Your signed deed of gift",
    [
      {
        text: `Thank you for your gift to ${organization}. Attached is a copy of the deed of gift you signed online, received at ${expiryText(at)}.`,
      },
      {
        text: `Each page of the copy ends with the start of its digest, a fingerprint of what you signed: ${input.digest}. Keep this email with your papers.`,
      },
      {
        text: `If you didn't sign this form, tell ${organization}. Nothing more is needed otherwise.`,
      },
    ],
    [],
    Date.now() + NOTICE_LIFE_MS,
  );
  return Object.freeze({
    ...mail,
    attachments: Object.freeze([
      Object.freeze({
        fileName: input.fileName,
        contentType: "application/pdf" as const,
        content: Uint8Array.from(pdf),
      }),
    ]),
  });
}

/** What `renderPasswordReset` needs: D-078's `PasswordResetMessage`. */
export interface PasswordResetMailInput {
  readonly email: string;
  readonly token: string;
  readonly expiresAt: string;
  readonly requestedBy: "self" | "system_admin";
}

/** The reset link (D-078): `<origin>/reset#<token>`. */
export function renderPasswordReset(input: PasswordResetMailInput, origin: string): RenderedMail {
  const to = checkAddress(input.email);
  const token = checkToken(input.token);
  const at = checkExpiry(input.expiresAt);
  const by: unknown = input.requestedBy;
  if (by !== "self" && by !== "system_admin") throw new MailContentError("bad_value");
  const link = `${origin}/reset#${token}`;
  const opening =
    by === "self"
      ? "Someone asked to reset the password of the Oculus account that uses this email address. If it was you, open this link to choose a new password:"
      : "An Oculus system administrator sent you this link to choose a new password for your account:";
  return build(
    "password_reset",
    to,
    "Reset your Oculus password",
    [
      { text: opening },
      { link },
      {
        text: `The link works once and stops working at ${expiryText(at)}. Choosing a new password signs you out everywhere; your two-step sign-in stays as it is.`,
      },
      {
        text:
          by === "self"
            ? "If you didn't ask for this, ignore this email: your password stays the same."
            : "If you didn't expect this, ignore this email and tell your administrator.",
      },
    ],
    [token],
    at,
  );
}

/** What `renderTwoStepSetup` needs: D-077's `EnrolmentMessage`. */
export interface TwoStepSetupMailInput {
  readonly email: string;
  readonly token: string;
  readonly expiresAt: string;
}

/**
 * The set-up code after a system admin's reset of two-step sign-in (D-077,
 * D-081). The set-up screen asks for it, so it is shown as text to copy,
 * never put in a URL; the link is only to the sign-in page.
 */
export function renderTwoStepSetup(input: TwoStepSetupMailInput, origin: string): RenderedMail {
  const to = checkAddress(input.email);
  const token = checkToken(input.token);
  const at = checkExpiry(input.expiresAt);
  return build(
    "two_step_setup",
    to,
    "Your Oculus set-up code",
    [
      {
        text: "An Oculus system administrator reset the two-step sign-in of your account. Sign in with your password; when Oculus asks for the set-up code from this email, enter this code:",
      },
      { text: token },
      {
        text: `The code works once and stops working at ${expiryText(at)}. Then you set up two-step sign-in again. Sign in here:`,
      },
      { link: `${origin}/sign-in` },
      {
        text: "If you didn't expect this, tell your administrator. Nobody from Oculus will ask you for this code.",
      },
    ],
    [token],
    at,
  );
}

/** What `renderTwoStepCode` needs: `@oculus/db`'s `EmailCodeMessage` (T-104b, D-215). */
export interface TwoStepCodeMailInput {
  readonly email: string;
  /** The 6 digits. Secret to the person: in this message only. */
  readonly code: string;
  readonly expiresAt: string;
  readonly purpose: "sign_in" | "reauth" | "recovery_codes" | "admin_reset" | "move" | "enrol";
}

const EMAIL_CODE = /^[0-9]{6}$/;

/** What each purpose's code is for, in the message. */
const CODE_PURPOSES: Readonly<Record<TwoStepCodeMailInput["purpose"], string>> = {
  sign_in: "to finish signing in to Oculus",
  reauth: "to confirm it's you before a change in Oculus",
  recovery_codes: "to make new recovery codes in Oculus",
  admin_reset: "to reset someone's two-step sign-in in Oculus",
  move: "to start using an authenticator app for Oculus instead of emailed codes",
  enrol: "to set up two-step sign-in for your Oculus account",
};

/**
 * An emailed two-step code (T-104b, D-215): what it is, what it is for, how
 * long it lasts, and that nobody from the organization will ask for it. The
 * code is shown as text to type, never put in a link.
 */
export function renderTwoStepCode(input: TwoStepCodeMailInput, origin: string): RenderedMail {
  const to = checkAddress(input.email);
  if (typeof input.code !== "string" || !EMAIL_CODE.test(input.code)) {
    throw new MailContentError("bad_token");
  }
  const code = input.code;
  const at = checkExpiry(input.expiresAt);
  const purpose = CODE_PURPOSES[input.purpose] as string | undefined;
  if (purpose === undefined) throw new MailContentError("bad_token");
  return build(
    "two_step_code",
    to,
    "Your Oculus code",
    [
      { text: `This is your two-step sign-in code ${purpose}:` },
      { text: code },
      {
        text: `It works once, only on the screen that asked for it, and stops working at ${expiryText(at)} (10 minutes).`,
      },
      {
        text: "Nobody from your organization or from Oculus will ever ask you for this code. If you didn't just sign in or ask for it, someone may know your password: change it, and tell your administrator.",
      },
      { link: `${origin}/sign-in` },
    ],
    [code],
    at,
  );
}

/** What `renderVisitorCode` needs: `@oculus/db`'s `StartedVisitorCode` (T-172c, D-658). */
export interface VisitorCodeMailInput {
  /** The address a visitor typed on a public site: nothing says whether it has an account. */
  readonly email: string;
  /** The 8 digits. In this message only. */
  readonly code: string;
  readonly expiresAt: string;
  /** The public site they are signing in to. */
  readonly siteName: string;
}

const VISITOR_CODE = /^[0-9]{8}$/;

/**
 * A visitor's code for signing in to a public site (T-172c): the same
 * message for every address, whoever asked. It holds no link, so no one
 * learns to follow one, and never names the staff's side of Oculus.
 */
export function renderVisitorCode(input: VisitorCodeMailInput): RenderedMail {
  const to = checkAddress(input.email);
  if (typeof input.code !== "string" || !VISITOR_CODE.test(input.code)) {
    throw new MailContentError("bad_token");
  }
  const at = checkExpiry(input.expiresAt);
  const site = checkName(input.siteName);
  const shown = `${input.code.slice(0, 4)} ${input.code.slice(4)}`;
  return build(
    "visitor_code",
    to,
    `Your code for ${site}`,
    [
      { text: `This is your code for signing in to ${site}:` },
      { text: shown },
      {
        text: `Type it on the page that asked for it. It works once, only in the browser where you asked for it, and stops working at ${expiryText(at)} (10 minutes).`,
      },
      {
        text: `Never give this code to anyone. If you didn't ask for it, ignore this email: nobody can sign in without the code.`,
      },
    ],
    [input.code, shown],
    at,
  );
}

/** What `renderInvitation` needs: D-068's `InvitationMessage`. */
export interface InvitationMailInput {
  readonly email: string;
  readonly organizationName: string;
  readonly token: string;
  readonly expiresAt: string;
}

/** An invitation (D-068): `<origin>/invitation#<token>`. */
export function renderInvitation(input: InvitationMailInput, origin: string): RenderedMail {
  const to = checkAddress(input.email);
  const token = checkToken(input.token);
  const at = checkExpiry(input.expiresAt);
  const organization = checkName(input.organizationName);
  return build(
    "invitation",
    to,
    "You're invited to Oculus",
    [
      {
        text: `You've been invited to join ${organization} in Oculus, its collections system. Open this link to accept and choose your password:`,
      },
      { link: `${origin}/invitation#${token}` },
      {
        text: `The link works once, only for this email address, and stops working at ${expiryText(at)}.`,
      },
      { text: "If you weren't expecting this, ignore this email." },
    ],
    [token],
    at,
  );
}

/** What `renderDeedFormLink` needs (T-067d2): a donor's one-time deed form link. */
export interface DeedFormLinkMailInput {
  readonly email: string;
  readonly token: string;
  /** The site's public origin, where the form opens (never the admin's). */
  readonly siteOrigin: string;
  readonly organizationName: string;
  readonly siteName: string;
  readonly expiresAt: string;
}

/**
 * A donor's deed of gift link (T-067d2, D-160): the site's own address with
 * the one-time secret in the query string, as staff would copy it. Says
 * nothing about the gift itself: the form shows that.
 */
export function renderDeedFormLink(
  input: DeedFormLinkMailInput,
  production: boolean,
): RenderedMail {
  const to = checkAddress(input.email);
  const token = checkToken(input.token);
  const at = checkExpiry(input.expiresAt);
  const organization = checkName(input.organizationName);
  const site = checkName(input.siteName);
  const origin = checkSiteAddress(input.siteOrigin, production);
  return build(
    "deed_form_link",
    to,
    `Your deed of gift for ${organization}`,
    [
      {
        text: `${organization} has asked you to fill in and sign a deed of gift for the materials you are giving. Open this link to read it and sign it online (${site}):`,
      },
      { link: `${origin}/deed-of-gift/link?t=${token}` },
      {
        text: `The link works once and stops working at ${expiryText(at)}. If you would rather sign on paper, or weren't expecting this, contact ${organization}.`,
      },
    ],
    [token],
    at,
  );
}

/** What `renderCommunityInvitation` needs (T-174): a community's one-time link. */
export type CommunityInvitationMailInput = DeedFormLinkMailInput;

/**
 * An invitation to describe an item (T-174, D-661): the site's own address
 * with the one-time secret in the query string, as staff would copy it.
 * Says nothing about the item: the page shows what may be shown.
 */
export function renderCommunityInvitation(
  input: CommunityInvitationMailInput,
  production: boolean,
): RenderedMail {
  const to = checkAddress(input.email);
  const token = checkToken(input.token);
  const at = checkExpiry(input.expiresAt);
  const organization = checkName(input.organizationName);
  const site = checkName(input.siteName);
  const origin = checkSiteAddress(input.siteOrigin, production);
  return build(
    "community_invitation",
    to,
    `${organization} invites you to describe an item`,
    [
      {
        text: `${organization} would like you to describe an item in its collection in your own words, for ${site}. Your description stands beside theirs, credited to you, and nothing is published until they have read it with care. Open this link to write it:`,
      },
      { link: `${origin}/site/community-record?t=${token}` },
      {
        text: `The link works once and stops working at ${expiryText(at)}. If you would rather tell it in person, or weren't expecting this, contact ${organization}.`,
      },
    ],
    [token],
    at,
  );
}

/** What `renderTwoStepChanged` needs: `@oculus/db`'s `TwoStepChangedMessage` (T-104d). */
export interface TwoStepChangedMailInput {
  readonly email: string;
  readonly changedAt: string;
  /** A move to an app (the default), or a set-up from the account (S-318, D-380). */
  readonly change?: "move" | "set_up";
}

/**
 * The notice after someone moved from emailed codes to an authenticator app
 * (T-104d, D-220): no code and no link but the sign-in page.
 */
export function renderTwoStepChanged(input: TwoStepChangedMailInput, origin: string): RenderedMail {
  const to = checkAddress(input.email);
  const at = checkExpiry(input.changedAt);
  if (input.change === "set_up") {
    // S-318 (D-380): set up from the signed-in account.
    return build(
      "two_step_changed",
      to,
      "Two-step sign-in was set up for your Oculus account",
      [
        {
          text: `At ${expiryText(at)}, two-step sign-in was set up for the Oculus account that uses this email address, from a signed-in session. From now on it signs in with its password and a code, and every other session of the account was signed out.`,
        },
        { text: "If that was you, there is nothing more to do. Sign in here:" },
        { link: `${origin}/sign-in` },
        {
          text: "If it wasn't you, tell your administrator at once: they can reset your two-step sign-in.",
        },
      ],
      [],
      at + NOTICE_LIFE_MS,
    );
  }
  return build(
    "two_step_changed",
    to,
    "Your Oculus two-step sign-in now uses an authenticator app",
    [
      {
        text: `At ${expiryText(at)}, the Oculus account that uses this email address started using an authenticator app for two-step sign-in. Emailed codes and the old recovery codes no longer work for it, and every other session of the account was signed out.`,
      },
      { text: "If that was you, there is nothing more to do. Sign in here:" },
      { link: `${origin}/sign-in` },
      {
        text: "If it wasn't you, tell your administrator at once: they can reset your two-step sign-in.",
      },
    ],
    [],
    at + NOTICE_LIFE_MS,
  );
}

/** What `renderLostCodeLink` needs: `@oculus/db`'s `LostCodeLinkMessage` (S-422). */
export interface LostCodeLinkMailInput {
  readonly email: string;
  readonly token: string;
  readonly expiresAt: string;
}

/**
 * "Lost your code?" (S-422, D-414): the single-use link that starts two-step
 * sign-in over, to the account's own address. The token is in the fragment,
 * as a password reset's (D-081); the subject holds nothing about it.
 */
export function renderLostCodeLink(input: LostCodeLinkMailInput, origin: string): RenderedMail {
  const to = checkAddress(input.email);
  const token = checkToken(input.token);
  const at = checkExpiry(input.expiresAt);
  return build(
    "two_step_lost_code",
    to,
    "Start your Oculus two-step sign-in over",
    [
      {
        text: "Someone signed in to the Oculus account that uses this email address with its password and said they lost their two-step sign-in code. If it was you, open this link to set up two-step sign-in again (you type your password again if that browser isn't waiting for your code):",
      },
      { link: `${origin}/lost-code#${token}` },
      {
        text: `The link works once and stops working at ${expiryText(at)}. Opening it stops your old authenticator app or emailed codes and your recovery codes from working, and signs you out everywhere else.`,
      },
      {
        text: "If it wasn't you, don't open the link: someone knows your password. Choose a new password and tell your administrator.",
      },
    ],
    [token],
    at,
  );
}

/** What `renderLostCodeReset` needs: `@oculus/db`'s `LostCodeResetMessage` (S-422). */
export type LostCodeResetMailInput =
  | { readonly to: "person"; readonly email: string; readonly at: string }
  | {
      readonly to: "system_admin";
      readonly email: string;
      readonly at: string;
      readonly person: string;
    };

/**
 * After two-step sign-in was reset by an emailed link (S-422, D-414): to the
 * person, and to each other system manager (naming the account by address
 * only). No token; the only link is the sign-in page.
 */
export function renderLostCodeReset(input: LostCodeResetMailInput, origin: string): RenderedMail {
  const to = checkAddress(input.email);
  const at = checkExpiry(input.at);
  if (input.to === "person") {
    return build(
      "two_step_reset_by_link",
      to,
      "Your Oculus two-step sign-in was reset",
      [
        {
          text: `At ${expiryText(at)}, the two-step sign-in of the Oculus account that uses this email address was reset by the link emailed to it, after its password was typed. The old authenticator app or emailed codes and the old recovery codes no longer work, and every other session of the account was signed out.`,
        },
        { text: "If that was you, finish setting up two-step sign-in. Sign in here:" },
        { link: `${origin}/sign-in` },
        {
          text: "If it wasn't you, someone knows your password and can read your email: choose a new password, secure your email account, and tell your administrator at once.",
        },
      ],
      [],
      at + NOTICE_LIFE_MS,
    );
  }
  if ((input.to as unknown) !== "system_admin") throw new MailContentError("bad_value");
  const person = checkAddress(input.person);
  return build(
    "two_step_reset_by_link",
    to,
    "Oculus: a two-step sign-in was reset by email link",
    [
      {
        text: `At ${expiryText(at)}, ${person} reset their own two-step sign-in with the "Lost your code?" link emailed to them, after typing their password. Their old codes and recovery codes no longer work and their other sessions were signed out; they are setting up again.`,
      },
      {
        text: "If that wasn't expected, confirm with them another way. If it wasn't them, end their sessions and reset their password and two-step sign-in. Resetting by email can be turned off in System settings, Sign-in rules.",
      },
      { link: `${origin}/sign-in` },
    ],
    [],
    at + NOTICE_LIFE_MS,
  );
}

/** What `renderUpdateRolledBack` needs (S-168, D-209's amendment). */
export interface UpdateRolledBackMailInput {
  /** A system manager's address. */
  readonly email: string;
  /** When the server went back. */
  readonly at: string;
  /** The automatic update that didn't start cleanly. */
  readonly version: string;
  /** The version running again. */
  readonly to: string;
}

const VERSION_TEXT = /^\d{1,6}\.\d{1,6}\.\d{1,6}(?:-[0-9A-Za-z.-]{1,40})?$/;

/**
 * The notice to system managers after an automatic update didn't start
 * cleanly and the server went back to the version before it (S-168): the
 * two versions and where to look, no link but the admin's own.
 */
export function renderUpdateRolledBack(
  input: UpdateRolledBackMailInput,
  origin: string,
): RenderedMail {
  const to = checkAddress(input.email);
  const at = checkExpiry(input.at);
  if (!VERSION_TEXT.test(input.version) || !VERSION_TEXT.test(input.to)) {
    throw new MailContentError("bad_value");
  }
  return build(
    "update_rolled_back",
    to,
    "Oculus went back to the previous version after an automatic update",
    [
      {
        text: `At ${expiryText(at)}, Oculus ${input.version}, installed by an automatic update, didn't start cleanly, so the server went back to ${input.to}, the version it ran before. Nothing in the database was changed by that update.`,
      },
      {
        text: `Automatic updates won't install ${input.version} again; they wait for the next release. The Updates tab in System settings shows the history, and the server's log says what went wrong.`,
      },
      { link: `${origin}/sign-in` },
    ],
    [],
    at + NOTICE_LIFE_MS,
  );
}

/** What `renderUpdateJobStopped` needs (T-127b). */
export interface UpdateJobStoppedMailInput {
  /** A system manager's address. */
  readonly email: string;
  /** Why the check on the update job fails. */
  readonly reason: "never_run" | "unreadable" | "stale";
  /** The job's last run, for `stale`. */
  readonly lastRun?: string;
}

/**
 * The daily notice to system managers while the update job has stopped
 * (T-127b): the same fix the Problems screen gives, fixed words only.
 */
export function renderUpdateJobStopped(
  input: UpdateJobStoppedMailInput,
  origin: string,
): RenderedMail {
  const to = checkAddress(input.email);
  let what: string;
  if (input.reason === "stale") {
    const last = checkExpiry(input.lastRun);
    what = `The update job hasn't run since ${expiryText(last)}, so this Oculus site has stopped updating itself.`;
  } else if (input.reason === "never_run") {
    what = "The update job hasn't run yet, so this Oculus site doesn't update itself.";
  } else {
    what =
      "The update job's status file can't be read, so this Oculus site can't tell whether it updates itself.";
  }
  return build(
    "update_job_stopped",
    to,
    "Oculus is no longer updating itself",
    [
      { text: what },
      { text: CRON_FIX },
      {
        text: "The Problems screen shows the same check. This email comes once a day while it fails.",
      },
      { link: `${origin}/sign-in` },
    ],
    [],
    Date.now() + NOTICE_LIFE_MS,
  );
}

/** What `renderFixityFailed` needs (S-596, D-783). */
export interface FixityFailedMailInput {
  /** A system manager's address. */
  readonly email: string;
  readonly organizationName: string;
  /** Every failure told now. */
  readonly count: number;
  /** The first of them. */
  readonly files: readonly {
    readonly location: "primary" | "second";
    readonly outcome: "mismatch" | "missing" | "unreadable";
    /** null when no record holds it, or its record's title isn't for an email. */
    readonly fileName: string | null;
    readonly recordTitle: string | null;
    readonly goodAt: string | null;
  }[];
}

/** The most files one email names. */
const MAX_FIXITY_LINES = 20;
const FIXITY_WORDS: Readonly<Record<string, string>> = {
  mismatch: "has changed",
  missing: "is missing",
  unreadable: "can't be read",
};

/**
 * Stored files whose fixity check failed (S-596), to one system manager,
 * once for each failure: the file, its record and when it last checked good.
 */
export function renderFixityFailed(input: FixityFailedMailInput, origin: string): RenderedMail {
  const to = checkAddress(input.email);
  const organization = checkName(input.organizationName);
  const count = countOf(input.count);
  const { files } = input;
  if (files.length === 0 || count < files.length) throw new MailContentError("bad_value");
  const lines = files.slice(0, MAX_FIXITY_LINES).map((f) => {
    const what = FIXITY_WORDS[f.outcome];
    if (what === undefined) throw new MailContentError("bad_value");
    const name = f.fileName === null ? "A file (see it in Oculus)" : `"${titleInMail(f.fileName)}"`;
    const record = f.recordTitle === null ? "" : ` in "${titleInMail(f.recordTitle)}"`;
    const where = f.location === "second" ? ", its second copy," : "";
    const good =
      f.goodAt === null ? "" : ` Last checked good at ${expiryText(checkExpiry(f.goodAt))}.`;
    return { text: `${name}${record}${where} ${what}.${good}` };
  });
  const more = count - lines.length;
  return build(
    "fixity_failed",
    to,
    count === 1
      ? "A stored file failed its check"
      : `${String(count)} stored files failed their check`,
    [
      {
        text: `Oculus reads each stored file of ${organization} again now and then, to see that it is still what was uploaded. ${count === 1 ? "This one isn't, or couldn't be read:" : "These aren't, or couldn't be read:"}`,
      },
      ...lines,
      ...(more > 0 ? [{ text: `And ${String(more)} more.` }] : []),
      {
        text: "Oculus never repairs a file by itself. The Fixity checks screen says whether another copy is good and can put it back; otherwise use a backup from before that time:",
      },
      { link: `${origin}/settings/fixity` },
      { text: "You are told once about each failure. You were sent this as a system manager." },
    ],
    [],
    Date.now() + NOTICE_LIFE_MS,
  );
}

/** What `renderPasswordChanged` needs: D-085's `PasswordChangedMessage`. */
export interface PasswordChangedMailInput {
  readonly email: string;
  readonly changedAt: string;
}

/**
 * The notice after a reset link was used (OWASP Forgot Password): no token
 * and no link but the sign-in page.
 */
export function renderPasswordChanged(
  input: PasswordChangedMailInput,
  origin: string,
): RenderedMail {
  const to = checkAddress(input.email);
  const at = checkExpiry(input.changedAt);
  return build(
    "password_changed",
    to,
    "Your Oculus password was changed",
    [
      {
        text: `The password of the Oculus account that uses this email address was changed with a reset link at ${expiryText(at)}, and every session of the account was signed out.`,
      },
      { text: "If that was you, there is nothing more to do. Sign in here:" },
      { link: `${origin}/sign-in` },
      {
        text: "If it wasn't you, tell your administrator at once: someone who can read your email may have changed it.",
      },
    ],
    [],
    at + NOTICE_LIFE_MS,
  );
}

function isList(value: unknown): boolean {
  return Array.isArray(value);
}

/** People an admin's summary lists at most (the rest are counted). */
export const ALERT_SUMMARY_MAX_LINES = 50;

/** What `renderSecondStepAlert` needs: D-085's `SecondStepAlertMessage`. */
export type SecondStepAlertMailInput =
  | {
      readonly to: "person";
      readonly email: string;
      readonly failures: number;
      readonly at: string;
      /** When the codes were typed (S-054c), never after `at`; the email gives it. */
      readonly codesAt?: string;
    }
  | {
      readonly to: "system_admin";
      readonly email: string;
      readonly people: readonly {
        readonly email: string;
        readonly failures: number;
        readonly at: string;
        readonly codesAt?: string;
      }[];
      readonly more: number;
    };

/**
 * When the codes were typed (S-054c), for the wording: never after the
 * alert's own time, which the email's life runs from; absent, that time.
 */
function codesTime(codesAt: unknown, at: number): number {
  return codesAt === undefined ? at : Math.min(checkExpiry(codesAt), at);
}

function codesText(failures: number): string {
  return failures === 1 ? "1 wrong code" : `${String(failures)} wrong codes`;
}

/**
 * "Someone is guessing your two-step codes" (D-077): to the person, or one
 * summary to a system admin listing the people by address only (never the
 * self-chosen display name, review L1), at most 50 lines and "and N more".
 * No token; the only link is the sign-in page.
 */
export function renderSecondStepAlert(
  input: SecondStepAlertMailInput,
  origin: string,
): RenderedMail {
  const to = checkAddress(input.email);
  if (input.to === "person") {
    const failures = checkCount(input.failures);
    const at = checkExpiry(input.at);
    const codesAt = codesTime(input.codesAt, at);
    return build(
      "two_step_alert",
      to,
      "Someone may know your Oculus password",
      [
        {
          text: `Someone has been entering wrong two-step sign-in codes for your Oculus account (${codesText(failures)} by ${expiryText(codesAt)}). Codes are asked for only after the right password, so whoever it is probably knows your password. Your two-step sign-in has kept them out.`,
        },
        {
          text: 'If it wasn\'t you, choose a new password now: open the sign-in page and use "Forgot your password?".',
        },
        { link: `${origin}/sign-in` },
        {
          text: "If it was you mistyping codes, you can ignore this email. Your system administrators have been told too. Oculus sends at most one such email a day.",
        },
      ],
      [],
      at + NOTICE_LIFE_MS,
    );
  }
  if ((input.to as unknown) !== "system_admin") throw new MailContentError("bad_value");
  const people: readonly {
    readonly email: unknown;
    readonly failures: unknown;
    readonly at: unknown;
    readonly codesAt?: unknown;
  }[] = input.people;
  if (!isList(input.people) || people.length === 0 || people.length > ALERT_SUMMARY_MAX_LINES) {
    throw new MailContentError("bad_value");
  }
  const more = input.more;
  if (typeof more !== "number" || !Number.isInteger(more) || more < 0 || more > 1_000_000) {
    throw new MailContentError("bad_value");
  }
  let newest = 0;
  const lines = people.map((p) => {
    const address = checkAddress(p.email);
    const failures = checkCount(p.failures);
    const at = checkExpiry(p.at);
    newest = Math.max(newest, at);
    const codesAt = codesTime(p.codesAt, at);
    return { text: `${address}: ${codesText(failures)} by ${expiryText(codesAt)}` };
  });
  const count = people.length + more;
  return build(
    "two_step_alert",
    to,
    "Oculus: someone is guessing two-step codes",
    [
      {
        text: `Someone has been entering wrong two-step sign-in codes for ${count === 1 ? "this Oculus account" : `these ${String(count)} Oculus accounts`}. Codes are asked for only after the right password, so those passwords are probably known to someone else. Two-step sign-in has kept them out.`,
      },
      ...lines,
      ...(more > 0 ? [{ text: `And ${String(more)} more.` }] : []),
      {
        text: "Confirm with each person another way. If it wasn't them, end their sessions and have them choose a new password. They have been told too, and each person's page shows their recent alerts.",
      },
      { link: `${origin}/sign-in` },
      { text: "Oculus sends at most one such email a day about each person." },
    ],
    [],
    newest + NOTICE_LIFE_MS,
  );
}

/** The longest note staff add to a renewal reminder (T-142g2). */
export const MAX_REMINDER_NOTE = 2000;

/** What `renderMembershipReminder` needs (T-142g2, D-338). */
export interface MembershipReminderMailInput {
  /** The member's saved contact address. */
  readonly email: string;
  readonly organizationName: string;
  /** The level's name. */
  readonly levelName: string;
  /** When the membership ends, `YYYY-MM-DD`. */
  readonly expiresOn: string;
  /** What the sender adds (how to renew, say): plain text, blank lines between paragraphs. */
  readonly note?: string;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * A membership renewal reminder (T-142g2): the level and the day it ends,
 * then the sender's own words as plain paragraphs (no links made from them,
 * no amounts unless the sender wrote them). Control characters refused.
 */
export function renderMembershipReminder(input: MembershipReminderMailInput): RenderedMail {
  const to = checkAddress(input.email);
  const organization = checkName(input.organizationName);
  const level = checkName(input.levelName);
  if (typeof input.expiresOn !== "string" || !DAY.test(input.expiresOn)) {
    throw new MailContentError("bad_value");
  }
  const parts: Part[] = [
    {
      text: `Your ${level} membership with ${organization} ends on ${input.expiresOn}. Thank you for your support: we hope you will renew.`,
    },
  ];
  if (input.note !== undefined) {
    if (typeof input.note !== "string" || input.note.length > MAX_REMINDER_NOTE) {
      throw new MailContentError("bad_value");
    }
    for (const paragraph of input.note.split(/\r?\n\s*\r?\n/)) {
      const text = paragraph.replace(/\s+/g, " ").trim();
      if (text === "") continue;
      if (TEXT_REFUSED.test(text)) throw new MailContentError("bad_value");
      parts.push({ text });
    }
  }
  parts.push({ text: `If you have any questions, reply to ${organization}.` });
  return build(
    "membership_reminder",
    to,
    `Your ${organization} membership`,
    parts,
    [],
    Date.now() + 7 * 24 * 60 * 60 * 1000,
  );
}

/** The most policies one staff reminder lists (T-170c2b). */
export const MAX_POLICY_REMINDER_LINES = 100;

/** What `renderPolicyReminder` needs (T-170c2b, D-469). */
export interface PolicyReminderMailInput {
  /** A staff member's own account address. */
  readonly email: string;
  readonly organizationName: string;
  /** The policies in the batch this person may read: never the cover, objects or loans. */
  readonly policies: readonly {
    readonly insurer: string;
    readonly policyNumber: string;
    /** `YYYY-MM-DD`. */
    readonly endsOn: string;
  }[];
  /** What the sender adds: plain text, blank lines between paragraphs. */
  readonly note?: string;
}

/**
 * Insurance policies due for renewal (T-170c2b), to one member of staff who
 * may read every policy listed: each policy's insurer, number and end day,
 * then the sender's own words as plain paragraphs, then a link to sign in.
 * No cover, objects or loans. Control characters refused.
 */
export function renderPolicyReminder(input: PolicyReminderMailInput, origin: string): RenderedMail {
  const to = checkAddress(input.email);
  const organization = checkName(input.organizationName);
  const list: unknown = input.policies;
  if (!Array.isArray(list) || list.length < 1 || list.length > MAX_POLICY_REMINDER_LINES) {
    throw new MailContentError("bad_value");
  }
  const lines = input.policies.map((p) => {
    const insurer = checkName(p.insurer);
    const number = checkName(p.policyNumber);
    if (typeof p.endsOn !== "string" || !DAY.test(p.endsOn)) {
      throw new MailContentError("bad_value");
    }
    return { text: `${insurer}, policy ${number}: ends on ${p.endsOn}.` };
  });
  const one = lines.length === 1;
  const parts: Part[] = [
    {
      text: one
        ? `An insurance policy of ${organization} is due for renewal:`
        : `These insurance policies of ${organization} are due for renewal:`,
    },
    ...lines,
  ];
  if (input.note !== undefined) {
    if (typeof input.note !== "string" || input.note.length > MAX_REMINDER_NOTE) {
      throw new MailContentError("bad_value");
    }
    for (const paragraph of input.note.split(/\r?\n\s*\r?\n/)) {
      const text = paragraph.replace(/\s+/g, " ").trim();
      if (text === "") continue;
      if (TEXT_REFUSED.test(text)) throw new MailContentError("bad_value");
      parts.push({ text });
    }
  }
  parts.push({
    text: "Sign in to Oculus to see the policies (Donors, then Insurance). You were sent this because you may read them.",
  });
  parts.push({ link: `${origin}/sign-in` });
  return build(
    "policy_reminder",
    to,
    one ? "An insurance policy is due for renewal" : "Insurance policies are due for renewal",
    parts,
    [],
    Date.now() + 7 * 24 * 60 * 60 * 1000,
  );
}

/** The most lines one care reminder lists (S-555). */
export const MAX_CARE_REMINDER_LINES = 100;

/** What `renderCareReminder` needs (S-555, D-670). */
export interface CareReminderMailInput {
  /** A staff member's own account address. */
  readonly email: string;
  readonly organizationName: string;
  /** What is due, each on something this person may edit. */
  readonly lines: readonly {
    readonly what: string;
    /** The record's title or the storage place's name. */
    readonly target: string;
    /** `YYYY-MM-DD`. */
    readonly dueOn: string;
  }[];
  /** What the sender adds: plain text, blank lines between paragraphs. */
  readonly note?: string;
}

/** One line of a list made from staff's own words, shortened to fit a line of mail. */
function careLine(value: unknown): string {
  if (typeof value !== "string") throw new MailContentError("bad_value");
  const text = value.replace(/\s+/g, " ").trim();
  if (text === "" || TEXT_REFUSED.test(text)) throw new MailContentError("bad_value");
  return text.length > 200 ? `${text.slice(0, 199)}…` : text;
}

/** What a list of dates is about: its subject, first line and closing words. */
interface DueWords {
  readonly kind: "care_reminder" | "date_reminder";
  readonly subject: string;
  readonly first: (organization: string) => string;
  readonly last: string;
}

/**
 * Dates staff are reminded of, to one of them: what is due on what and when,
 * the sender's own words as plain paragraphs, then a link to sign in.
 * Control characters refused.
 */
function renderDue(input: CareReminderMailInput, origin: string, words: DueWords): RenderedMail {
  const to = checkAddress(input.email);
  const organization = checkName(input.organizationName);
  const list: unknown = input.lines;
  if (!Array.isArray(list) || list.length < 1 || list.length > MAX_CARE_REMINDER_LINES) {
    throw new MailContentError("bad_value");
  }
  const parts: Part[] = [
    { text: words.first(organization) },
    ...input.lines.map((l) => {
      if (typeof l.dueOn !== "string" || !DAY.test(l.dueOn)) {
        throw new MailContentError("bad_value");
      }
      return { text: `${l.dueOn}: ${careLine(l.what)} (${careLine(l.target)})` };
    }),
  ];
  if (input.note !== undefined) {
    if (typeof input.note !== "string" || input.note.length > MAX_REMINDER_NOTE) {
      throw new MailContentError("bad_value");
    }
    for (const paragraph of input.note.split(/\r?\n\s*\r?\n/)) {
      const text = paragraph.replace(/\s+/g, " ").trim();
      if (text === "") continue;
      if (TEXT_REFUSED.test(text)) throw new MailContentError("bad_value");
      parts.push({ text });
    }
  }
  parts.push({ text: words.last });
  parts.push({ link: `${origin}/sign-in` });
  return build(words.kind, to, words.subject, parts, [], Date.now() + 7 * 24 * 60 * 60 * 1000);
}

/** Collections care that is due (S-555), to one member of staff who may do it. */
export function renderCareReminder(input: CareReminderMailInput, origin: string): RenderedMail {
  return renderDue(input, origin, {
    kind: "care_reminder",
    subject: "Collections care is due",
    first: (organization) => `Collections care of ${organization} is due:`,
    last: "Sign in to Oculus to see it and mark it done (Storage, then Care schedule). You were sent this because it names you, or because you may do it.",
  });
}

/** Other dates staff are reminded of, by what they are about (S-629). */
export const DATE_REMINDERS = Object.freeze({
  rights: {
    subject: "Rights or licenses are ending",
    first: (organization: string) =>
      `Rights, permissions or licenses recorded by ${organization} end soon, or have ended:`,
    last: "Sign in to Oculus to renew them or mark them ended (Rights and licenses). You were sent this because you may change them.",
  },
  returns: {
    subject: "Things are due back",
    first: (organization: string) => `Things left with ${organization}, or sent out, are due back:`,
    last: "Sign in to Oculus to arrange each return, or to agree another day (Donors, then Intakes or Exits). You were sent this because you may change them.",
  },
});

/** What `renderDateReminder` needs (S-629, D-710). */
export interface DateReminderMailInput extends CareReminderMailInput {
  readonly about: keyof typeof DATE_REMINDERS;
}

/** Dates coming up, or gone by, to one member of staff who may act on them (S-629). */
export function renderDateReminder(input: DateReminderMailInput, origin: string): RenderedMail {
  if (!Object.hasOwn(DATE_REMINDERS, input.about)) throw new MailContentError("bad_value");
  return renderDue(input, origin, { kind: "date_reminder", ...DATE_REMINDERS[input.about] });
}

/** The most loans one staff reminder lists (S-472). */
export const MAX_LOAN_REMINDER_LINES = 100;

/** What `renderLoanReminder` needs (S-472, D-690). */
export interface LoanReminderMailInput {
  /** A staff member's own account address. */
  readonly email: string;
  readonly organizationName: string;
  /** The loans in the batch this person may change: never who lent or borrowed, or a value. */
  readonly loans: readonly {
    readonly number: string;
    readonly direction: "in" | "out";
    /** `YYYY-MM-DD`. */
    readonly endOn: string;
    /** How many items are still owed. */
    readonly owed: number;
  }[];
  /** What the sender adds: plain text, blank lines between paragraphs. */
  readonly note?: string;
}

/**
 * Loans due back (S-472), to one member of staff who may change every loan
 * listed: its number, which way it went, its end day and how many items are
 * still owed, then the sender's own words, then a link to sign in. Never who
 * lent or borrowed, a value or an item's name (D-196). Control characters
 * refused.
 */
export function renderLoanReminder(input: LoanReminderMailInput, origin: string): RenderedMail {
  const to = checkAddress(input.email);
  const organization = checkName(input.organizationName);
  const list: unknown = input.loans;
  if (!Array.isArray(list) || list.length < 1 || list.length > MAX_LOAN_REMINDER_LINES) {
    throw new MailContentError("bad_value");
  }
  const lines = input.loans.map((l) => {
    const number = checkName(l.number);
    if (typeof l.endOn !== "string" || !DAY.test(l.endOn)) throw new MailContentError("bad_value");
    if (!Number.isSafeInteger(l.owed) || l.owed < 1) throw new MailContentError("bad_value");
    const items = `${String(l.owed)} ${l.owed === 1 ? "item" : "items"}`;
    return {
      text:
        l.direction === "out"
          ? `Loan out ${number}: ${items} due back here by ${l.endOn}.`
          : `Loan in ${number}: ${items} due back to the lender by ${l.endOn}.`,
    };
  });
  const one = lines.length === 1;
  const parts: Part[] = [
    {
      text: one
        ? `A loan of ${organization} is due back:`
        : `These loans of ${organization} are due back:`,
    },
    ...lines,
  ];
  if (input.note !== undefined) {
    if (typeof input.note !== "string" || input.note.length > MAX_REMINDER_NOTE) {
      throw new MailContentError("bad_value");
    }
    for (const paragraph of input.note.split(/\r?\n\s*\r?\n/)) {
      const text = paragraph.replace(/\s+/g, " ").trim();
      if (text === "") continue;
      if (TEXT_REFUSED.test(text)) throw new MailContentError("bad_value");
      parts.push({ text });
    }
  }
  parts.push({
    text: "Sign in to Oculus to see the loans (Loans, then Due back soon). You were sent this because you may change them.",
  });
  parts.push({ link: `${origin}/sign-in` });
  return build(
    "loan_reminder",
    to,
    one ? "A loan is due back" : "Loans are due back",
    parts,
    [],
    Date.now() + 7 * 24 * 60 * 60 * 1000,
  );
}

/** What `renderSystemManagerNotice` needs (S-290, D-388). */
export interface SystemManagerNoticeMailInput {
  /** An active system manager's address. */
  readonly email: string;
  /** What happened. */
  readonly what: "grant_asked" | "made" | "removal_asked";
  /** The person it is about, by name. */
  readonly subjectName: string;
  /** The system manager who did it, by name. */
  readonly byName: string;
  /** For `removal_asked`: demote or disable. */
  readonly action?: "demote" | "disable";
  readonly at: string;
}

/**
 * The notice to every active system manager when one is made, asked to be
 * made, or asked to be demoted or disabled (S-290; John, 2026-12-07): who
 * and by whom, no link but the admin's own.
 */
export function renderSystemManagerNotice(
  input: SystemManagerNoticeMailInput,
  origin: string,
): RenderedMail {
  const to = checkAddress(input.email);
  const at = checkExpiry(input.at);
  const subject = checkName(input.subjectName);
  const by = checkName(input.byName);
  let title: string;
  let what: string;
  if (input.what === "made") {
    title = "Someone was made an Oculus system manager";
    what = `At ${expiryText(at)}, ${by} made ${subject} a system manager. A system manager manages every organization, person and setting on the server.`;
  } else if (input.what === "grant_asked") {
    title = "A system manager asked to make someone a system manager";
    what = `At ${expiryText(at)}, ${by} asked to make ${subject} a system manager. Nothing changes until another system manager confirms it from ${subject}'s page in People, within seven days.`;
  } else {
    title = "A system manager asked to remove a system manager";
    what = `At ${expiryText(at)}, ${by} asked to ${input.action === "disable" ? "disable the account of" : "stop"} ${subject}${input.action === "disable" ? "" : " being a system manager"}. Nothing changes until another system manager confirms it from ${subject}'s page in People, within seven days.`;
  }
  return build(
    "system_manager_notice",
    to,
    title,
    [
      { text: what },
      {
        text: "If you didn't expect this, check it with the other system managers, and cancel an open request from the person's page in People.",
      },
      { link: `${origin}/sign-in` },
    ],
    [],
    at + NOTICE_LIFE_MS,
  );
}

/** What `renderSetupTest` needs (T-189, D-407). */
export interface SetupTestMailInput {
  /** The system manager who asked, their own address. */
  readonly email: string;
  /** When they asked, ISO 8601 UTC. */
  readonly at: string;
}

/**
 * "Check my setup"'s test message (T-189, D-407): sent only to the system
 * manager who asked, fixed words only, so it carries nothing anyone typed.
 */
export function renderSetupTest(input: SetupTestMailInput, origin: string): RenderedMail {
  const to = checkAddress(input.email);
  const at = checkExpiry(input.at);
  return build(
    "setup_test",
    to,
    "Oculus can send email",
    [
      {
        text: `You asked Oculus to send this test message at ${expiryText(at)}, from "Check my setup". It arrived, so Oculus can send sign-in codes, invitations, password resets and notices.`,
      },
      { text: "If you didn't ask for it, tell the other system managers." },
      { link: `${origin}/sign-in` },
    ],
    [],
    at + NOTICE_LIFE_MS,
  );
}

/** What `renderItemMessages` needs (T-196c3): never a message's text or a sender's details. */
export interface ItemMessagesMailInput {
  /** A site manager's address. */
  readonly email: string;
  readonly siteName: string;
  readonly siteId: string;
  /** How many of each kind arrived. */
  readonly kinds: Readonly<Partial<Record<ItemMessageMailKind, number>>>;
  /** How many of them are urgent (harmful content, privacy or takedown). */
  readonly urgent: number;
  /** The items' titles, newest first ("" for an untitled one); at most 10 are named. */
  readonly items: readonly string[];
  /** How many items in all. */
  readonly itemCount: number;
}

export type ItemMessageMailKind = "know_more" | "wrong" | "broken" | "harmful" | "privacy";

const ITEM_MESSAGE_KIND_WORDS: readonly (readonly [ItemMessageMailKind, string])[] = [
  ["privacy", "Privacy or takedown request"],
  ["harmful", "Harmful or offensive content"],
  ["wrong", "Something is wrong"],
  ["broken", "Broken image or link"],
  ["know_more", "Knows more about it"],
];

const SITE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const MAX_TITLE_IN_MAIL = 120;
const MAX_ITEMS_IN_MAIL = 10;

/** An item's title as the email names it: one line, no controls, shortened. */
function titleInMail(value: unknown): string {
  if (typeof value !== "string") throw new MailContentError("bad_value");
  const flat = value
    .replace(new RegExp(TEXT_REFUSED.source, "gu"), " ")
    .replace(/\s+/g, " ")
    .trim();
  if (flat === "") return "Untitled item";
  return flat.length > MAX_TITLE_IN_MAIL ? `${flat.slice(0, MAX_TITLE_IN_MAIL - 1)}…` : flat;
}

function countOf(value: unknown): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    throw new MailContentError("bad_value");
  }
  return value;
}

/**
 * The email to a site's managers when messages from the public arrive
 * (T-196c3): how many of each kind, which items, and a link to the Item
 * messages screen. Never a message's text or a sender's details (D-474's
 * T-196c3 bullet): those are only on that screen.
 */
export function renderItemMessages(input: ItemMessagesMailInput, origin: string): RenderedMail {
  const to = checkAddress(input.email);
  const site = checkName(input.siteName);
  if (typeof input.siteId !== "string" || !SITE_ID.test(input.siteId)) {
    throw new MailContentError("bad_value");
  }
  const urgent = countOf(input.urgent);
  const itemCount = countOf(input.itemCount);
  const counted = ITEM_MESSAGE_KIND_WORDS.map(
    ([kind, words]) => [words, countOf(input.kinds[kind] ?? 0)] as const,
  ).filter(([, n]) => n > 0);
  const total = counted.reduce((sum, [, n]) => sum + n, 0);
  if (total === 0 || urgent > total || !Array.isArray(input.items)) {
    throw new MailContentError("bad_value");
  }
  const named = input.items.slice(0, MAX_ITEMS_IN_MAIL).map(titleInMail);
  const more = Math.max(0, itemCount - named.length);
  const parts: Part[] = [
    {
      text:
        total === 1
          ? `A visitor sent a message about an item on ${site}.`
          : `Visitors sent ${String(total)} messages about items on ${site}.`,
    },
    { text: counted.map(([words, n]) => `${words}: ${String(n)}`).join(". ") + "." },
  ];
  if (urgent > 0) {
    parts.push({
      text: `${urgent === 1 ? "One of them is urgent" : `${String(urgent)} of them are urgent`} (harmful content, or a privacy or takedown request). From the message you can take the item off the public sites while you look into it.`,
    });
  }
  parts.push({
    text: `About: ${named.join("; ")}${more > 0 ? `; and ${String(more)} more` : ""}.`,
  });
  parts.push({
    text: "What they wrote and who they are are only on the site's Item messages screen:",
  });
  parts.push({ link: `${origin}/sites/${input.siteId}/item-messages` });
  parts.push({
    text: "This email holds no message and no sender's details. A site manager can turn these emails off on that screen.",
  });
  return build(
    "item_messages",
    to,
    urgent > 0
      ? `Urgent: a report from the public on ${site}`
      : `New messages from the public on ${site}`,
    parts,
    [],
    Date.now() + NOTICE_LIFE_MS,
  );
}
