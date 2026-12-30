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
import { monthName, pt } from "./public-words.js";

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
  | "staff_messages"
  | "staff_tickets"
  | "visitor_code"
  | "visitor_message_code"
  | "visitor_reply";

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
  /** Where an answer goes (a reply to a visitor only, S-3360): the staff member's address. */
  readonly replyTo?: string;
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

/** Gives an email's words in the reader's language (S-467), and that language. */
interface MailSay {
  (key: string, values?: Readonly<Record<string, string | number>>): string;
  readonly language: string;
  /** `17:35 UTC on 24 November 2026`, in the language. */
  readonly when: (at: number) => string;
}

/**
 * An email's words. `loadPublicWords` (public-words.ts) must have loaded the
 * language's catalog; the mailer does it before it builds a message.
 */
function mailSay(language = "en"): MailSay {
  const say = (key: string, values?: Readonly<Record<string, string | number>>) =>
    pt(language, key, values);
  return Object.assign(say, { language, when: (at: number) => expiryText(at, language) });
}

/** `17:35 UTC on 24 November 2026`: the time zone said, since the server's isn't the reader's. */
export function expiryText(at: number, language?: string): string {
  const d = new Date(at);
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  return pt(language, "mail.when", {
    time: `${hh}:${mm}`,
    day: String(d.getUTCDate()),
    month: monthName(d.getUTCMonth() + 1, language),
    year: String(d.getUTCFullYear()),
  });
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
  language = "en",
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
    `<!DOCTYPE html>\n<html lang="${escapeHtml(language)}">\n<head>\n<meta charset="utf-8">\n` +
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
export function renderPasswordReset(
  input: PasswordResetMailInput,
  origin: string,
  language?: string,
): RenderedMail {
  const say = mailSay(language);
  const { when } = say;
  const to = checkAddress(input.email);
  const token = checkToken(input.token);
  const at = checkExpiry(input.expiresAt);
  const by: unknown = input.requestedBy;
  if (by !== "self" && by !== "system_admin") throw new MailContentError("bad_value");
  const link = `${origin}/reset#${token}`;
  const opening = by === "self" ? say("mail.reset.self") : say("mail.reset.admin");
  return build(
    "password_reset",
    to,
    say("mail.reset.subject"),
    [
      { text: opening },
      { link },
      {
        text: say("mail.reset.once", { when: when(at) }),
      },
      {
        text: by === "self" ? say("mail.reset.ignore_self") : say("mail.reset.ignore_admin"),
      },
    ],
    [token],
    at,
    say.language,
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
export function renderTwoStepSetup(
  input: TwoStepSetupMailInput,
  origin: string,
  language?: string,
): RenderedMail {
  const say = mailSay(language);
  const { when } = say;
  const to = checkAddress(input.email);
  const token = checkToken(input.token);
  const at = checkExpiry(input.expiresAt);
  return build(
    "two_step_setup",
    to,
    say("mail.setup.subject"),
    [
      {
        text: say("mail.setup.lead"),
      },
      { text: token },
      {
        text: say("mail.setup.once", { when: when(at) }),
      },
      { link: `${origin}/sign-in` },
      {
        text: say("mail.setup.unexpected"),
      },
    ],
    [token],
    at,
    say.language,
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

/** What a code may be for (`mail.code.for_*` says each). */
const CODE_PURPOSES: ReadonlySet<string> = new Set([
  "sign_in",
  "reauth",
  "recovery_codes",
  "admin_reset",
  "move",
  "enrol",
] satisfies TwoStepCodeMailInput["purpose"][]);

/**
 * An emailed two-step code (T-104b, D-215): what it is, what it is for, how
 * long it lasts, and that nobody from the organization will ask for it. The
 * code is shown as text to type, never put in a link.
 */
export function renderTwoStepCode(
  input: TwoStepCodeMailInput,
  origin: string,
  language?: string,
): RenderedMail {
  const say = mailSay(language);
  const { when } = say;
  const to = checkAddress(input.email);
  if (typeof input.code !== "string" || !EMAIL_CODE.test(input.code)) {
    throw new MailContentError("bad_token");
  }
  const code = input.code;
  const at = checkExpiry(input.expiresAt);
  if (!CODE_PURPOSES.has(input.purpose)) throw new MailContentError("bad_token");
  return build(
    "two_step_code",
    to,
    say("mail.code.subject"),
    [
      { text: say(`mail.code.for_${input.purpose}`) },
      { text: code },
      {
        text: say("mail.code.once", { when: when(at) }),
      },
      {
        text: say("mail.code.never"),
      },
      { link: `${origin}/sign-in` },
    ],
    [code],
    at,
    say.language,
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
  /** The language of the page they asked on (S-467); English when left out. */
  readonly language?: string;
}

const VISITOR_CODE = /^[0-9]{8}$/;

/**
 * A visitor's code for signing in to a public site (T-172c): the same
 * message for every address, whoever asked. It holds no link, so no one
 * learns to follow one, and never names the staff's side of Oculus.
 */
export function renderVisitorCode(input: VisitorCodeMailInput, language?: string): RenderedMail {
  const say = mailSay(language);
  const { when } = say;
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
    say("mail.visitor.subject", { site }),
    [
      { text: say("mail.visitor.lead", { site }) },
      { text: shown },
      {
        text: say("mail.visitor.once", { when: when(at) }),
      },
      {
        text: say("mail.visitor.never"),
      },
    ],
    [input.code, shown],
    at,
    say.language,
  );
}

/** What `renderVisitorMessageCode` needs (S-3360): the service's `ItemMessageCode`. */
export interface VisitorMessageCodeMailInput {
  /** The address a visitor gave with their message. */
  readonly email: string;
  /** The 6 digits. In this message only. */
  readonly code: string;
  readonly expiresAt: string;
  readonly siteName: string;
  /** The language of the page they wrote on; English when left out. */
  readonly language?: string | undefined;
}

/** A visitor's code for a message with a web link (S-3360): no link in it, and nothing they wrote. */
export function renderVisitorMessageCode(input: VisitorMessageCodeMailInput): RenderedMail {
  const say = mailSay(input.language);
  const to = checkAddress(input.email);
  if (typeof input.code !== "string" || !/^[0-9]{6}$/.test(input.code)) {
    throw new MailContentError("bad_token");
  }
  const at = checkExpiry(input.expiresAt);
  const site = checkName(input.siteName);
  const shown = `${input.code.slice(0, 3)} ${input.code.slice(3)}`;
  return build(
    "visitor_message_code",
    to,
    say("mail.visitor.subject", { site }),
    [
      { text: say("mail.visitor_message.lead", { site }) },
      { text: shown },
      { text: say("mail.visitor_message.once", { when: say.when(at) }) },
      { text: say("mail.visitor_message.never") },
    ],
    [input.code, shown],
    at,
    say.language,
  );
}

/** What `renderVisitorReply` needs (S-3360): the service's `ItemMessageReplyMail`. */
export interface VisitorReplyMailInput {
  readonly email: string;
  /** The staff member's own address: the visitor's answer goes there. */
  readonly replyTo: string;
  readonly staffName: string;
  readonly siteName: string;
  readonly itemTitle: string;
  readonly body: string;
  /** What the visitor wrote, put under the reply. */
  readonly wrote: string;
  /** The language of the page they wrote on; English when it wasn't kept. */
  readonly language: string | null;
}

/** The most of a visitor's own words put under a reply. */
const MAX_WROTE_IN_MAIL = 1_000;

/** Lines of text as paragraphs, without the characters a mail can't hold. */
const linesInMail = (text: string): Part[] =>
  text
    .split(/\n+/)
    .map((line) => line.replace(new RegExp(TEXT_REFUSED.source, "gu"), " ").trim())
    .filter((line) => line !== "")
    .map((line) => ({ text: line }));

/** Staff's answer to a visitor (S-3360), as they wrote it. */
export function renderVisitorReply(input: VisitorReplyMailInput): RenderedMail {
  const say = mailSay(input.language ?? undefined);
  const to = checkAddress(input.email);
  const replyTo = checkAddress(input.replyTo);
  const site = checkName(input.siteName);
  const name = titleInMail(input.staffName, say);
  const item = titleInMail(input.itemTitle, say);
  const words = linesInMail(input.body);
  if (words.length === 0) throw new MailContentError("bad_value");
  return Object.freeze({
    ...build(
      "visitor_reply",
      to,
      say("mail.visitor_reply.subject", { item }),
      [
        { text: say("mail.visitor_reply.lead", { name, site, item }) },
        ...words,
        { text: say("mail.visitor_reply.answer", { name, email: replyTo }) },
        { text: say("mail.visitor_reply.wrote") },
        ...linesInMail(shortened(input.wrote, MAX_WROTE_IN_MAIL)),
      ],
      [],
      Date.now() + NOTICE_LIFE_MS,
      say.language,
    ),
    replyTo,
  });
}

/** What `renderInvitation` needs: D-068's `InvitationMessage`. */
export interface InvitationMailInput {
  readonly email: string;
  readonly organizationName: string;
  readonly token: string;
  readonly expiresAt: string;
}

/** An invitation (D-068): `<origin>/invitation#<token>`. */
export function renderInvitation(
  input: InvitationMailInput,
  origin: string,
  language?: string,
): RenderedMail {
  const say = mailSay(language);
  const { when } = say;
  const to = checkAddress(input.email);
  const token = checkToken(input.token);
  const at = checkExpiry(input.expiresAt);
  const organization = checkName(input.organizationName);
  return build(
    "invitation",
    to,
    say("mail.invitation.subject"),
    [
      {
        text: say("mail.invitation.lead", { organization }),
      },
      { link: `${origin}/invitation#${token}` },
      {
        text: say("mail.invitation.once", { when: when(at) }),
      },
      { text: say("mail.invitation.ignore") },
    ],
    [token],
    at,
    say.language,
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
export function renderTwoStepChanged(
  input: TwoStepChangedMailInput,
  origin: string,
  language?: string,
): RenderedMail {
  const say = mailSay(language);
  const { when } = say;
  const to = checkAddress(input.email);
  const at = checkExpiry(input.changedAt);
  if (input.change === "set_up") {
    // S-318 (D-380): set up from the signed-in account.
    return build(
      "two_step_changed",
      to,
      say("mail.two_step.set_up_subject"),
      [
        {
          text: say("mail.two_step.set_up", { when: when(at) }),
        },
        { text: say("mail.nothing_more") },
        { link: `${origin}/sign-in` },
        {
          text: say("mail.two_step.not_you"),
        },
      ],
      [],
      at + NOTICE_LIFE_MS,
      say.language,
    );
  }
  return build(
    "two_step_changed",
    to,
    say("mail.two_step.app_subject"),
    [
      {
        text: say("mail.two_step.app", { when: when(at) }),
      },
      { text: say("mail.nothing_more") },
      { link: `${origin}/sign-in` },
      {
        text: say("mail.two_step.not_you"),
      },
    ],
    [],
    at + NOTICE_LIFE_MS,
    say.language,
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
export function renderLostCodeLink(
  input: LostCodeLinkMailInput,
  origin: string,
  language?: string,
): RenderedMail {
  const say = mailSay(language);
  const { when } = say;
  const to = checkAddress(input.email);
  const token = checkToken(input.token);
  const at = checkExpiry(input.expiresAt);
  return build(
    "two_step_lost_code",
    to,
    say("mail.lost_code.subject"),
    [
      {
        text: say("mail.lost_code.lead"),
      },
      { link: `${origin}/lost-code#${token}` },
      {
        text: say("mail.lost_code.once", { when: when(at) }),
      },
      {
        text: say("mail.lost_code.not_you"),
      },
    ],
    [token],
    at,
    say.language,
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
export function renderLostCodeReset(
  input: LostCodeResetMailInput,
  origin: string,
  language?: string,
): RenderedMail {
  const say = mailSay(language);
  const { when } = say;
  const to = checkAddress(input.email);
  const at = checkExpiry(input.at);
  if (input.to === "person") {
    return build(
      "two_step_reset_by_link",
      to,
      say("mail.lost_reset.subject"),
      [
        {
          text: say("mail.lost_reset.person", { when: when(at) }),
        },
        { text: say("mail.lost_reset.was_you") },
        { link: `${origin}/sign-in` },
        {
          text: say("mail.lost_reset.not_you"),
        },
      ],
      [],
      at + NOTICE_LIFE_MS,
      say.language,
    );
  }
  if ((input.to as unknown) !== "system_admin") throw new MailContentError("bad_value");
  const person = checkAddress(input.person);
  return build(
    "two_step_reset_by_link",
    to,
    say("mail.lost_reset.admin_subject"),
    [
      {
        text: say("mail.lost_reset.admin", { when: when(at), person }),
      },
      {
        text: say("mail.lost_reset.admin_check"),
      },
      { link: `${origin}/sign-in` },
    ],
    [],
    at + NOTICE_LIFE_MS,
    say.language,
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
  language?: string,
): RenderedMail {
  const say = mailSay(language);
  const { when } = say;
  const to = checkAddress(input.email);
  const at = checkExpiry(input.at);
  if (!VERSION_TEXT.test(input.version) || !VERSION_TEXT.test(input.to)) {
    throw new MailContentError("bad_value");
  }
  return build(
    "update_rolled_back",
    to,
    say("mail.rolled_back.subject"),
    [
      {
        text: say("mail.rolled_back.what", {
          when: when(at),
          version: input.version,
          to: input.to,
        }),
      },
      {
        text: say("mail.rolled_back.next", { version: input.version }),
      },
      { link: `${origin}/sign-in` },
    ],
    [],
    at + NOTICE_LIFE_MS,
    say.language,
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
  language?: string,
): RenderedMail {
  const say = mailSay(language);
  const { when } = say;
  const to = checkAddress(input.email);
  let what: string;
  if (input.reason === "stale") {
    const last = checkExpiry(input.lastRun);
    what = say("mail.job_stopped.stale", { when: when(last) });
  } else if (input.reason === "never_run") {
    what = say("mail.job_stopped.never");
  } else {
    what = say("mail.job_stopped.unreadable");
  }
  return build(
    "update_job_stopped",
    to,
    say("mail.job_stopped.subject"),
    [
      { text: what },
      { text: say("mail.job_stopped.fix") },
      {
        text: say("mail.job_stopped.daily"),
      },
      { link: `${origin}/sign-in` },
    ],
    [],
    Date.now() + NOTICE_LIFE_MS,
    say.language,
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
const FIXITY_OUTCOMES: ReadonlySet<string> = new Set(["mismatch", "missing", "unreadable"]);

/**
 * Stored files whose fixity check failed (S-596), to one system manager,
 * once for each failure: the file, its record and when it last checked good.
 */
export function renderFixityFailed(
  input: FixityFailedMailInput,
  origin: string,
  language?: string,
): RenderedMail {
  const say = mailSay(language);
  const { when } = say;
  const to = checkAddress(input.email);
  const organization = checkName(input.organizationName);
  const count = countOf(input.count);
  const { files } = input;
  if (files.length === 0 || count < files.length) throw new MailContentError("bad_value");
  const lines = files.slice(0, MAX_FIXITY_LINES).map((f) => {
    if (!FIXITY_OUTCOMES.has(f.outcome)) throw new MailContentError("bad_value");
    const what = say(`mail.fixity.outcome.${f.outcome}`);
    const name =
      f.fileName === null ? say("mail.fixity.unnamed") : `"${titleInMail(f.fileName, say)}"`;
    const record =
      f.recordTitle === null
        ? ""
        : say("mail.fixity.in_record", { title: titleInMail(f.recordTitle, say) });
    const where = f.location === "second" ? say("mail.fixity.second_copy") : "";
    const good =
      f.goodAt === null ? "" : say("mail.fixity.good_at", { when: when(checkExpiry(f.goodAt)) });
    return { text: `${name}${record}${where} ${what}.${good}` };
  });
  const more = count - lines.length;
  return build(
    "fixity_failed",
    to,
    count === 1 ? say("mail.fixity.subject_one") : say("mail.fixity.subject_many", { count }),
    [
      {
        text: say(count === 1 ? "mail.fixity.lead_one" : "mail.fixity.lead_many", { organization }),
      },
      ...lines,
      ...(more > 0 ? [{ text: say("mail.fixity.more", { count: more }) }] : []),
      { text: say("mail.fixity.fix") },
      { link: `${origin}/settings/fixity` },
      { text: say("mail.fixity.once") },
    ],
    [],
    Date.now() + NOTICE_LIFE_MS,
    say.language,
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
  language?: string,
): RenderedMail {
  const say = mailSay(language);
  const { when } = say;
  const to = checkAddress(input.email);
  const at = checkExpiry(input.changedAt);
  return build(
    "password_changed",
    to,
    say("mail.changed.subject"),
    [
      {
        text: say("mail.changed.what", { when: when(at) }),
      },
      { text: say("mail.nothing_more") },
      { link: `${origin}/sign-in` },
      {
        text: say("mail.changed.not_you"),
      },
    ],
    [],
    at + NOTICE_LIFE_MS,
    say.language,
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

/**
 * "Someone is guessing your two-step codes" (D-077): to the person, or one
 * summary to a system admin listing the people by address only (never the
 * self-chosen display name, review L1), at most 50 lines and "and N more".
 * No token; the only link is the sign-in page.
 */
export function renderSecondStepAlert(
  input: SecondStepAlertMailInput,
  origin: string,
  language?: string,
): RenderedMail {
  const say = mailSay(language);
  const { when } = say;
  const to = checkAddress(input.email);
  if (input.to === "person") {
    const failures = checkCount(input.failures);
    const at = checkExpiry(input.at);
    const codesAt = codesTime(input.codesAt, at);
    return build(
      "two_step_alert",
      to,
      say("mail.alert.subject"),
      [
        {
          text: say("mail.alert.what", { failures, when: when(codesAt) }),
        },
        {
          text: say("mail.alert.not_you"),
        },
        { link: `${origin}/sign-in` },
        {
          text: say("mail.alert.was_you"),
        },
      ],
      [],
      at + NOTICE_LIFE_MS,
      say.language,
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
    return { text: say("mail.alert.line", { address, failures, when: when(codesAt) }) };
  });
  const count = people.length + more;
  return build(
    "two_step_alert",
    to,
    say("mail.alert.admin_subject"),
    [
      {
        text: say("mail.alert.admin", { count }),
      },
      ...lines,
      ...(more > 0 ? [{ text: say("mail.alert.more", { more }) }] : []),
      {
        text: say("mail.alert.admin_check"),
      },
      { link: `${origin}/sign-in` },
      { text: say("mail.alert.daily") },
    ],
    [],
    newest + NOTICE_LIFE_MS,
    say.language,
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
/** Direction marks: invisible, and part of what is copied from a phone's contacts (S-2004). */
const DIRECTION_MARKS = /[\u202a-\u202e\u2066-\u2069]/g;

/** The sender's own words as plain paragraphs, without direction marks; control characters refused. */
function noteParts(note: unknown): Part[] {
  if (note === undefined) return [];
  if (typeof note !== "string" || note.length > MAX_REMINDER_NOTE) {
    throw new MailContentError("bad_value");
  }
  return note
    .replace(DIRECTION_MARKS, "")
    .split(/\r?\n\s*\r?\n/)
    .flatMap((paragraph) => {
      const text = paragraph.replace(/\s+/g, " ").trim();
      if (TEXT_REFUSED.test(text)) throw new MailContentError("bad_value");
      return text === "" ? [] : [{ text }];
    });
}

/** `text` in at most `max` characters, never cut inside one (an emoji is two units). */
function shortened(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1).replace(/[\ud800-\udbff]$/, "")}…` : text;
}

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
  parts.push(...noteParts(input.note));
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
export function renderPolicyReminder(
  input: PolicyReminderMailInput,
  origin: string,
  language?: string,
): RenderedMail {
  const say = mailSay(language);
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
    return { text: say("mail.policy.line", { insurer, number, endsOn: p.endsOn }) };
  });
  const parts: Part[] = [
    {
      text: say("mail.policy.lead", { count: lines.length, organization }),
    },
    ...lines,
  ];
  parts.push(...noteParts(input.note));
  parts.push({
    text: say("mail.policy.last"),
  });
  parts.push({ link: `${origin}/sign-in` });
  return build(
    "policy_reminder",
    to,
    say("mail.policy.subject", { count: lines.length }),
    parts,
    [],
    Date.now() + 7 * 24 * 60 * 60 * 1000,
    say.language,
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
  return shortened(text, 200);
}

/** What a list of dates is about: its subject, first line and closing words are `mail.<about>.*`. */
interface DueWords {
  readonly kind: "care_reminder" | "date_reminder";
  readonly about: "care" | "rights" | "returns";
}

/**
 * Dates staff are reminded of, to one of them: what is due on what and when,
 * the sender's own words as plain paragraphs, then a link to sign in.
 * Control characters refused.
 */
function renderDue(
  input: CareReminderMailInput,
  origin: string,
  words: DueWords,
  language?: string,
): RenderedMail {
  const say = mailSay(language);
  const to = checkAddress(input.email);
  const organization = checkName(input.organizationName);
  const list: unknown = input.lines;
  if (!Array.isArray(list) || list.length < 1 || list.length > MAX_CARE_REMINDER_LINES) {
    throw new MailContentError("bad_value");
  }
  const parts: Part[] = [
    { text: say(`mail.${words.about}.lead`, { organization }) },
    ...input.lines.map((l) => {
      if (typeof l.dueOn !== "string" || !DAY.test(l.dueOn)) {
        throw new MailContentError("bad_value");
      }
      return { text: `${l.dueOn}: ${careLine(l.what)} (${careLine(l.target)})` };
    }),
  ];
  parts.push(...noteParts(input.note));
  parts.push({ text: say(`mail.${words.about}.last`) });
  parts.push({ link: `${origin}/sign-in` });
  return build(
    words.kind,
    to,
    say(`mail.${words.about}.subject`),
    parts,
    [],
    Date.now() + 7 * 24 * 60 * 60 * 1000,
    say.language,
  );
}

/** Collections care that is due (S-555), to one member of staff who may do it. */
export function renderCareReminder(
  input: CareReminderMailInput,
  origin: string,
  language?: string,
): RenderedMail {
  return renderDue(
    input,
    origin,
    {
      kind: "care_reminder",
      about: "care",
    },
    language,
  );
}

/** Other dates staff are reminded of, by what they are about (S-629). */
export const DATE_REMINDERS = Object.freeze(["rights", "returns"] as const);

/** What `renderDateReminder` needs (S-629, D-710). */
export interface DateReminderMailInput extends CareReminderMailInput {
  readonly about: (typeof DATE_REMINDERS)[number];
}

/** Dates coming up, or gone by, to one member of staff who may act on them (S-629). */
export function renderDateReminder(
  input: DateReminderMailInput,
  origin: string,
  language?: string,
): RenderedMail {
  if (!DATE_REMINDERS.includes(input.about)) throw new MailContentError("bad_value");
  return renderDue(input, origin, { kind: "date_reminder", about: input.about }, language);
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
export function renderLoanReminder(
  input: LoanReminderMailInput,
  origin: string,
  language?: string,
): RenderedMail {
  const say = mailSay(language);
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
    return {
      text: say(l.direction === "out" ? "mail.loan.out" : "mail.loan.in", {
        number,
        owed: l.owed,
        endOn: l.endOn,
      }),
    };
  });
  const parts: Part[] = [
    {
      text: say("mail.loan.lead", { count: lines.length, organization }),
    },
    ...lines,
  ];
  parts.push(...noteParts(input.note));
  parts.push({
    text: say("mail.loan.last"),
  });
  parts.push({ link: `${origin}/sign-in` });
  return build(
    "loan_reminder",
    to,
    say("mail.loan.subject", { count: lines.length }),
    parts,
    [],
    Date.now() + 7 * 24 * 60 * 60 * 1000,
    say.language,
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
  language?: string,
): RenderedMail {
  const say = mailSay(language);
  const { when } = say;
  const to = checkAddress(input.email);
  const at = checkExpiry(input.at);
  const subject = checkName(input.subjectName);
  const by = checkName(input.byName);
  let title: string;
  let what: string;
  if (input.what === "made") {
    title = say("mail.manager.made_subject");
    what = say("mail.manager.made", { when: when(at), by, subject });
  } else if (input.what === "grant_asked") {
    title = say("mail.manager.asked_subject");
    what = say("mail.manager.asked", { when: when(at), by, subject });
  } else {
    title = say("mail.manager.removal_subject");
    what = say("mail.manager.removal", {
      when: when(at),
      by,
      subject,
      action: input.action ?? "demote",
    });
  }
  return build(
    "system_manager_notice",
    to,
    title,
    [
      { text: what },
      {
        text: say("mail.manager.check"),
      },
      { link: `${origin}/sign-in` },
    ],
    [],
    at + NOTICE_LIFE_MS,
    say.language,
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
export function renderSetupTest(
  input: SetupTestMailInput,
  origin: string,
  language?: string,
): RenderedMail {
  const say = mailSay(language);
  const { when } = say;
  const to = checkAddress(input.email);
  const at = checkExpiry(input.at);
  return build(
    "setup_test",
    to,
    say("mail.test.subject"),
    [
      {
        text: say("mail.test.what", { when: when(at) }),
      },
      { text: say("mail.test.not_you") },
      { link: `${origin}/sign-in` },
    ],
    [],
    at + NOTICE_LIFE_MS,
    say.language,
  );
}

/** What `renderStaffMessages` needs (S-3300): who wrote, never what. */
export interface StaffMessagesMailInput {
  readonly email: string;
  /** The names of those who wrote. */
  readonly from: readonly string[];
  readonly count: number;
}

/** The most people named in one email about messages. */
const MAX_FROM_IN_MAIL = 5;

/** "Someone wrote to you in Oculus" (S-3300, D-1501), with a link to the messages. */
export function renderStaffMessages(
  input: StaffMessagesMailInput,
  origin: string,
  language?: string,
): RenderedMail {
  const say = mailSay(language);
  const to = checkAddress(input.email);
  const count = countOf(input.count);
  if (count === 0 || !Array.isArray(input.from) || input.from.length === 0) {
    throw new MailContentError("bad_value");
  }
  const from = input.from.slice(0, MAX_FROM_IN_MAIL).map((name) => titleInMail(name, say));
  const more = input.from.length - from.length;
  return build(
    "staff_messages",
    to,
    say("mail.staff_messages.subject", { count }),
    [
      { text: say("mail.staff_messages.lead", { count, from: from.join(", "), more }) },
      { link: `${origin}/messages` },
      { text: say("mail.staff_messages.off") },
    ],
    [],
    Date.now() + NOTICE_LIFE_MS,
    say.language,
  );
}

/** What `renderStaffTickets` needs (S-3310): numbers, never a title or a word of a ticket. */
export interface StaffTicketsMailInput {
  readonly email: string;
  /** The person's own tickets with something new in them. */
  readonly answered: readonly number[];
  /** How many tickets came in, for a system manager. */
  readonly fresh: number;
}

/** "Your ticket has an answer", or "a ticket came in" (S-3310, D-1502), with links. */
export function renderStaffTickets(
  input: StaffTicketsMailInput,
  origin: string,
  language?: string,
): RenderedMail {
  const say = mailSay(language);
  const to = checkAddress(input.email);
  const fresh = countOf(input.fresh);
  const numbers = input.answered.map(countOf);
  if (fresh + numbers.length === 0) throw new MailContentError("bad_value");
  const parts: Part[] = [];
  for (const number of numbers.slice(0, 10)) {
    parts.push({ text: say("mail.staff_tickets.answered", { number: String(number) }) });
    parts.push({ link: `${origin}/tickets/${String(number)}` });
  }
  if (fresh > 0 || numbers.length > 10) {
    parts.push({
      text: say(fresh > 0 ? "mail.staff_tickets.fresh" : "mail.staff_tickets.more", {
        count: fresh > 0 ? fresh : numbers.length - 10,
      }),
    });
    parts.push({ link: `${origin}/tickets` });
  }
  parts.push({ text: say("mail.staff_tickets.off") });
  return build(
    "staff_tickets",
    to,
    say(
      numbers.length === 0 ? "mail.staff_tickets.subject_fresh" : "mail.staff_tickets.subject",
      numbers.length === 0 ? { count: fresh } : { count: numbers.length },
    ),
    parts,
    [],
    Date.now() + NOTICE_LIFE_MS,
    say.language,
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

const ITEM_MESSAGE_KINDS: readonly ItemMessageMailKind[] = [
  "privacy",
  "harmful",
  "wrong",
  "broken",
  "know_more",
];

const SITE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const MAX_TITLE_IN_MAIL = 120;
const MAX_ITEMS_IN_MAIL = 10;

/** An item's title as the email names it: one line, no controls, shortened. */
function titleInMail(value: unknown, say: MailSay): string {
  if (typeof value !== "string") throw new MailContentError("bad_value");
  const flat = value
    .replace(new RegExp(TEXT_REFUSED.source, "gu"), " ")
    .replace(/\s+/g, " ")
    .trim();
  if (flat === "") return say("mail.messages.untitled");
  return shortened(flat, MAX_TITLE_IN_MAIL);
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
export function renderItemMessages(
  input: ItemMessagesMailInput,
  origin: string,
  language?: string,
): RenderedMail {
  const say = mailSay(language);
  const to = checkAddress(input.email);
  const site = checkName(input.siteName);
  if (typeof input.siteId !== "string" || !SITE_ID.test(input.siteId)) {
    throw new MailContentError("bad_value");
  }
  const urgent = countOf(input.urgent);
  const itemCount = countOf(input.itemCount);
  const counted = ITEM_MESSAGE_KINDS.map(
    (kind) => [say(`mail.messages.kind_${kind}`), countOf(input.kinds[kind] ?? 0)] as const,
  ).filter(([, n]) => n > 0);
  const total = counted.reduce((sum, [, n]) => sum + n, 0);
  if (total === 0 || urgent > total || !Array.isArray(input.items)) {
    throw new MailContentError("bad_value");
  }
  const named = input.items.slice(0, MAX_ITEMS_IN_MAIL).map((title) => titleInMail(title, say));
  const more = Math.max(0, itemCount - named.length);
  const parts: Part[] = [
    {
      text: say("mail.messages.lead", { total, site }),
    },
    { text: counted.map(([words, n]) => `${words}: ${String(n)}`).join(". ") + "." },
  ];
  if (urgent > 0) {
    parts.push({
      text: say("mail.messages.urgent", { urgent }),
    });
  }
  parts.push({
    text: say("mail.messages.about", { items: named.join("; "), more }),
  });
  parts.push({
    text: say("mail.messages.where"),
  });
  parts.push({ link: `${origin}/sites/${input.siteId}/item-messages` });
  parts.push({
    text: say("mail.messages.off"),
  });
  return build(
    "item_messages",
    to,
    say("mail.messages.subject", { urgent, site }),
    parts,
    [],
    Date.now() + NOTICE_LIFE_MS,
    say.language,
  );
}
