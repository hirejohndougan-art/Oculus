/**
 * Messages from the public about an item (T-196, D-474's T-196 bullets).
 * Pure: what a visitor sends from "Do you know more about this item? ·
 * Report a problem", checked before the service stores it for the site's
 * managers.
 *
 * A visitor picks what kind of message it is, gives a name and an email
 * address (a phone number if they like), the message, and optionally how
 * they know. Privacy or takedown requests and reports of harmful or
 * offensive content are **urgent**: listed first, and marked so. Nothing a
 * visitor sends changes a record by itself, and their contact details are
 * staff-only, always: never on a public page, never in an email, never in
 * an export.
 */
import { normalizeEmail, validateDisplayName } from "./accounts.js";
import { isPlainObject, issue, type Issue, type Validated } from "./issues.js";

/** The actor the public host sends messages as (a `system:` job, no person). */
export const PUBLIC_ITEM_MESSAGE_ACTOR = "system:public-item-message";

/** What a message is about, as the visitor picks it. */
export const ITEM_MESSAGE_KINDS = ["know_more", "wrong", "broken", "harmful", "privacy"] as const;
export type ItemMessageKind = (typeof ITEM_MESSAGE_KINDS)[number];

/** The kinds that are urgent: shown first, and marked. */
export const URGENT_ITEM_MESSAGE_KINDS: ReadonlySet<ItemMessageKind> = new Set([
  "harmful",
  "privacy",
]);

/** Where a message stands for staff. */
export const ITEM_MESSAGE_STATES = ["new", "read", "answered", "closed"] as const;
export type ItemMessageState = (typeof ITEM_MESSAGE_STATES)[number];

/**
 * Why a message is in Junk (S-3360): a web link from an address not proved
 * yet, the same words sent about several items, an address staff put in
 * Junk before, or staff's own choice. Junk is erased after
 * `ITEM_MESSAGE_JUNK_DAYS`.
 */
export const ITEM_MESSAGE_JUNK = ["link", "repeated", "sender", "staff"] as const;
export type ItemMessageJunk = (typeof ITEM_MESSAGE_JUNK)[number];
export const ITEM_MESSAGE_JUNK_DAYS = 30;
/** The same words about this many items within `REPEATED_DAYS` are Junk. */
export const REPEATED_ITEMS = 3;
export const REPEATED_DAYS = 7;
/** Shorter words than this are only the same message when one address sent them. */
export const REPEATED_WORDS_FROM_ANYONE = 40;

/** Staff's answer by email: 1 to 5,000 characters. */
export const MAX_ITEM_MESSAGE_REPLY = 5_000;
/** The digits a sender proves their address with, how long and how often they work. */
export const ITEM_MESSAGE_CODE_DIGITS = 6;
export const ITEM_MESSAGE_CODE_MINUTES = 30;
export const ITEM_MESSAGE_CODE_TRIES = 5;
/** How many times a message's code is sent, the first included. */
export const ITEM_MESSAGE_CODES_SENT = 3;

/** A sender's name: 1 to 100 characters on one line. */
export const MAX_SENDER_NAME = 100;
/** A phone number as typed: at most 40 characters. */
export const MAX_SENDER_PHONE = 40;
/** The message: 1 to 5,000 characters. */
export const MAX_ITEM_MESSAGE = 5_000;
/** "How do you know this?": at most 2,000 characters. */
export const MAX_HOW_KNOWN = 2_000;
/** Staff's note on a message: at most 2,000 characters. */
export const MAX_ITEM_MESSAGE_NOTE = 2_000;

export interface ItemMessage {
  readonly kind: ItemMessageKind;
  readonly name: string;
  /** STAFF ONLY. Lower-cased as core's `normalizeEmail` keeps it. */
  readonly email: string;
  /** STAFF ONLY. */
  readonly phone: string | null;
  readonly message: string;
  readonly howKnown: string | null;
}

export function isItemMessageKind(value: unknown): value is ItemMessageKind {
  return typeof value === "string" && (ITEM_MESSAGE_KINDS as readonly string[]).includes(value);
}

export function isItemMessageState(value: unknown): value is ItemMessageState {
  return typeof value === "string" && (ITEM_MESSAGE_STATES as readonly string[]).includes(value);
}

/** Whether a kind of message is urgent. */
export function itemMessageUrgent(kind: ItemMessageKind): boolean {
  return URGENT_ITEM_MESSAGE_KINDS.has(kind);
}

// Control characters other than tab and line feed (a message's lines are kept).
// eslint-disable-next-line no-control-regex
const CONTROL_IN_TEXT = /[\u0000-\u0008\u000b-\u001f\u007f]/;
// eslint-disable-next-line no-control-regex
const CONTROL_ON_LINE = /[\u0000-\u001f\u007f]/;
const PHONE = /^[0-9+().\- ]{3,40}$/;

const EMAIL_IN_TEXT = /[^\s@<>"]+@[^\s@<>"]+/gu;
const LINK_IN_TEXT =
  /\b(?:https?|ftp):|\bwww\.|\b(?:[a-z0-9-]+\.)+(?:com|net|org|info|biz|shop|store|site|online|website|top|xyz|club|link|live|app|dev|io|ru|cn|ly|gl)\b/iu;

/** Whether text holds a web address; an email address isn't one. */
export function holdsWebLink(...texts: readonly (string | null)[]): boolean {
  return texts.some((text) =>
    LINK_IN_TEXT.test((text ?? "").normalize("NFKC").replace(EMAIL_IN_TEXT, " ")),
  );
}

/** A message's words as compared with another's: one case, single spaces. */
export const wordsCompared = (text: string): string =>
  text.normalize("NFKC").toLowerCase().replace(/\s+/gu, " ").trim();

/** Staff's answer (untrusted): 1 to 5,000 characters, lines kept. */
export function validateItemMessageReply(value: unknown): Validated<string> {
  const text = typeof value === "string" ? cleanText(value) : "";
  if (
    text === "" ||
    Array.from(text).length > MAX_ITEM_MESSAGE_REPLY ||
    CONTROL_IN_TEXT.test(text)
  ) {
    return {
      ok: false,
      issues: [
        issue(
          ["body"],
          "invalid_reply",
          `Write your reply: at most ${MAX_ITEM_MESSAGE_REPLY.toLocaleString("en-US")} characters.`,
        ),
      ],
    };
  }
  return { ok: true, value: text };
}

/** Text as kept: NFC, line breaks as `\n`, trimmed. */
function cleanText(value: string): string {
  return value.normalize("NFC").replace(/\r\n?/g, "\n").trim();
}

/**
 * What a visitor sends (untrusted), checked: `{ kind, name, email, phone?,
 * message, howKnown? }`. Empty optional fields are left out. Every problem
 * is named by its field.
 */
export function validateItemMessage(value: unknown): Validated<ItemMessage> {
  if (!isPlainObject(value)) {
    return {
      ok: false,
      issues: [
        issue(
          [],
          "invalid_message",
          "A message is { kind, name, email, phone?, message, howKnown? }.",
        ),
      ],
    };
  }
  const issues: Issue[] = [];
  for (const key of Object.keys(value)) {
    if (!["kind", "name", "email", "phone", "message", "howKnown"].includes(key)) {
      issues.push(
        issue(
          [key],
          "unknown_field",
          "Only kind, name, email, phone, message and howKnown are sent.",
        ),
      );
    }
  }
  const kind = value.kind;
  if (!isItemMessageKind(kind)) {
    issues.push(issue(["kind"], "invalid_kind", "Choose what your message is about."));
  }
  const rawName = typeof value.name === "string" ? value.name.normalize("NFC").trim() : undefined;
  const name = rawName === undefined ? undefined : validateDisplayName(rawName);
  if (
    name === undefined ||
    Array.from(name).length > MAX_SENDER_NAME ||
    CONTROL_ON_LINE.test(name)
  ) {
    issues.push(
      issue(
        ["name"],
        "invalid_name",
        `Your name is 1 to ${String(MAX_SENDER_NAME)} characters on one line.`,
      ),
    );
  }
  const email = typeof value.email === "string" ? normalizeEmail(value.email.trim()) : undefined;
  if (email === undefined) {
    issues.push(
      issue(["email"], "invalid_email", "Give an email address such as name@example.org."),
    );
  }
  let phone: string | null = null;
  if (value.phone !== undefined && value.phone !== null) {
    const raw = typeof value.phone === "string" ? value.phone.trim() : undefined;
    if (raw === undefined || (raw !== "" && !PHONE.test(raw))) {
      issues.push(
        issue(["phone"], "invalid_phone", "A phone number is digits, spaces and + ( ) - . only."),
      );
    } else if (raw !== "") {
      phone = raw;
    }
  }
  const message = typeof value.message === "string" ? cleanText(value.message) : undefined;
  if (
    message === undefined ||
    message === "" ||
    Array.from(message).length > MAX_ITEM_MESSAGE ||
    CONTROL_IN_TEXT.test(message)
  ) {
    issues.push(
      issue(
        ["message"],
        "invalid_message_text",
        `Write your message: at most ${MAX_ITEM_MESSAGE.toLocaleString("en-US")} characters.`,
      ),
    );
  }
  let howKnown: string | null = null;
  if (value.howKnown !== undefined && value.howKnown !== null) {
    const raw = typeof value.howKnown === "string" ? cleanText(value.howKnown) : undefined;
    if (raw === undefined || Array.from(raw).length > MAX_HOW_KNOWN || CONTROL_IN_TEXT.test(raw)) {
      issues.push(
        issue(
          ["howKnown"],
          "invalid_how_known",
          `"How do you know this?" is at most ${MAX_HOW_KNOWN.toLocaleString("en-US")} characters.`,
        ),
      );
    } else if (raw !== "") {
      howKnown = raw;
    }
  }
  if (issues.length > 0 || !isItemMessageKind(kind) || name === undefined || email === undefined) {
    return { ok: false, issues };
  }
  return {
    ok: true,
    value: Object.freeze({
      kind,
      name,
      email,
      phone,
      message: message ?? "",
      howKnown,
    }),
  };
}

/**
 * Staff's note (untrusted): at most 2,000 characters, lines kept; "" or
 * null clears it.
 */
export function validateItemMessageNote(value: unknown): Validated<string | null> {
  if (value === null) return { ok: true, value: null };
  const text = typeof value === "string" ? cleanText(value) : undefined;
  if (
    text === undefined ||
    Array.from(text).length > MAX_ITEM_MESSAGE_NOTE ||
    CONTROL_IN_TEXT.test(text)
  ) {
    return {
      ok: false,
      issues: [
        issue(
          ["note"],
          "invalid_note",
          `A note is at most ${MAX_ITEM_MESSAGE_NOTE.toLocaleString("en-US")} characters.`,
        ),
      ],
    };
  }
  return { ok: true, value: text === "" ? null : text };
}
