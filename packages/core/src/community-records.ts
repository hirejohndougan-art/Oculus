/**
 * Community records (T-174, D-661): other people's descriptions of one
 * item, as Mukurtu's community records. Pure: the service stores them and
 * the database (0665) decides which the public reads.
 *
 * A **community record** is a description of a record by, or taken down
 * from, a community, a family or a person: its own title, description,
 * dates, names, language and author, and who it is credited to. It stands
 * beside the record's own description and is never merged into it: none of
 * it reaches the record's fields or its Dublin Core, OAI-PMH, EAD or
 * JSON-LD.
 *
 * It has its **own review**: `draft`, then `review`, then `published`.
 * Only words in review are published, and changing published words takes
 * them off the public and back to review. It has its **own cultural
 * protocol** (`@oculus/core/cultural-protocols`), beside the record's.
 *
 * An **invitation** is a one-time link staff make so a community, family or
 * person can write theirs without an account; what they send waits in
 * review.
 */
import { isPlainObject, issue, type Issue, type Validated } from "./issues.js";
import { normalizeEmail } from "./accounts.js";

export const COMMUNITY_VOICES = ["community", "family", "person"] as const;
export type CommunityVoice = (typeof COMMUNITY_VOICES)[number];

export const COMMUNITY_RECORD_STATES = ["draft", "review", "published", "withdrawn"] as const;
export type CommunityRecordState = (typeof COMMUNITY_RECORD_STATES)[number];

/** What moves a community record on; `return` sends it back from review with a reason. */
export const COMMUNITY_RECORD_ACTIONS = ["submit", "publish", "return", "withdraw"] as const;
export type CommunityRecordAction = (typeof COMMUNITY_RECORD_ACTIONS)[number];

/** The actor the public host takes an invited community's description as. */
export const PUBLIC_COMMUNITY_RECORD_ACTOR = "system:community-record";

export const MAX_COMMUNITY_CREDIT = 200;
export const MAX_COMMUNITY_TITLE = 300;
export const MAX_COMMUNITY_DESCRIPTION = 20_000;
export const MAX_COMMUNITY_DATES = 200;
/** At most this many names, each at most `MAX_COMMUNITY_NAME` characters. */
export const MAX_COMMUNITY_NAMES = 50;
export const MAX_COMMUNITY_NAME = 200;
/** Staff's note, an invitation's message or a reason: at most 2,000 characters. */
export const MAX_COMMUNITY_NOTE = 2_000;
/** At most this many community records beside one record. */
export const MAX_COMMUNITY_RECORDS = 50;
/** At most this many open invitations for one record. */
export const MAX_COMMUNITY_INVITATIONS = 20;
/** How long an invitation stays open. */
export const COMMUNITY_INVITATION_DAYS = Object.freeze({ default: 30, max: 90 });

/** The words of a community record: all of it is public once published. */
export interface CommunityWords {
  readonly voice: CommunityVoice;
  /** The community, family or person it is credited to. */
  readonly credit: string;
  /** Who wrote it down; empty for none given. */
  readonly author: string;
  readonly title: string;
  readonly description: string;
  /** Dates in their own words; empty for none. */
  readonly dates: string;
  /** The people, places or things it names. */
  readonly names: readonly string[];
  /** The language it is written in (`es`, `haw`), or null. */
  readonly language: string | null;
}

export interface CommunityRecordInput extends CommunityWords {
  /** STAFF ONLY: how to reach whoever told it, or null. */
  readonly contactEmail: string | null;
  /** STAFF ONLY: what staff should know (who may see it, what was agreed). */
  readonly staffNote: string;
}

export interface CommunityInvitationInput {
  readonly voice: CommunityVoice;
  /** Who is invited: the credit the form starts with. */
  readonly invited: string;
  readonly message: string;
  readonly days: number;
}

const LANGUAGE_TAG = /^[A-Za-z]{2,3}(-[A-Za-z0-9]{1,8}){0,4}$/u;
// Control characters: any on one line; other than tab and line feed in text.
// eslint-disable-next-line no-control-regex
const CONTROL_ON_LINE = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/u;
// eslint-disable-next-line no-control-regex
const CONTROL_IN_TEXT = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/u;

const length = (text: string): number => Array.from(text).length;
const given = (value: unknown): unknown => value ?? "";

function lineOf(
  value: Record<string, unknown>,
  key: string,
  max: number,
  required: boolean,
  what: string,
  issues: Issue[],
): string {
  const raw = given(value[key]);
  const text = typeof raw === "string" ? raw.normalize("NFC").trim() : undefined;
  if (
    text === undefined ||
    (required && text === "") ||
    length(text) > max ||
    CONTROL_ON_LINE.test(text)
  ) {
    issues.push(
      issue(
        [key],
        `invalid_${key}`,
        `${what} is ${required ? "1 to" : "at most"} ${String(max)} characters on one line.`,
      ),
    );
    return "";
  }
  return text;
}

function textOf(
  value: Record<string, unknown>,
  key: string,
  code: string,
  max: number,
  required: boolean,
  what: string,
  issues: Issue[],
): string {
  const raw = given(value[key]);
  const text =
    typeof raw === "string" ? raw.normalize("NFC").replace(/\r\n?/gu, "\n").trim() : undefined;
  if (
    text === undefined ||
    (required && text === "") ||
    length(text) > max ||
    CONTROL_IN_TEXT.test(text)
  ) {
    issues.push(
      issue(
        [key],
        code,
        `${what} is ${required ? "1 to" : "at most"} ${max.toLocaleString("en-US")} characters.`,
      ),
    );
    return "";
  }
  return text;
}

function unknownKeys(value: Record<string, unknown>, allowed: readonly string[], issues: Issue[]) {
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) {
      issues.push(issue([key], "unknown_field", `Only ${allowed.join(", ")} are given.`));
    }
  }
}

function voiceOf(value: unknown, issues: Issue[]): CommunityVoice {
  const found = COMMUNITY_VOICES.find((v) => v === value);
  if (found === undefined) {
    issues.push(
      issue(["voice"], "invalid_voice", `Whose it is: one of ${COMMUNITY_VOICES.join(", ")}.`),
    );
  }
  return found ?? "community";
}

function namesOf(value: unknown, issues: Issue[]): readonly string[] {
  const list = value ?? [];
  if (Array.isArray(list) && list.every((n): n is string => typeof n === "string")) {
    const names = [...new Set(list.map((n) => n.normalize("NFC").trim()).filter((n) => n !== ""))];
    if (
      names.length <= MAX_COMMUNITY_NAMES &&
      names.every((n) => length(n) <= MAX_COMMUNITY_NAME && !CONTROL_ON_LINE.test(n))
    ) {
      return Object.freeze(names);
    }
  }
  issues.push(
    issue(
      ["names"],
      "invalid_names",
      `Names are a list of at most ${String(MAX_COMMUNITY_NAMES)}, each at most ${String(MAX_COMMUNITY_NAME)} characters on one line.`,
    ),
  );
  return [];
}

const WORDS = [
  "voice",
  "credit",
  "author",
  "title",
  "description",
  "dates",
  "names",
  "language",
] as const;

/** A community record (untrusted), checked and normalized. Every problem is named by its field. */
export function validateCommunityRecord(value: unknown): Validated<CommunityRecordInput> {
  if (!isPlainObject(value)) {
    return {
      ok: false,
      issues: [
        issue([], "invalid_community_record", `A community record is { ${WORDS.join(", ")} }.`),
      ],
    };
  }
  const issues: Issue[] = [];
  unknownKeys(value, [...WORDS, "contactEmail", "staffNote"], issues);
  const voice = voiceOf(value.voice, issues);
  const credit = lineOf(
    value,
    "credit",
    MAX_COMMUNITY_CREDIT,
    true,
    "Who it is credited to",
    issues,
  );
  const author = lineOf(value, "author", MAX_COMMUNITY_CREDIT, false, "Who wrote it", issues);
  const title = lineOf(value, "title", MAX_COMMUNITY_TITLE, true, "A title", issues);
  const description = textOf(
    value,
    "description",
    "invalid_description",
    MAX_COMMUNITY_DESCRIPTION,
    true,
    "A description",
    issues,
  );
  const dates = lineOf(value, "dates", MAX_COMMUNITY_DATES, false, "Its dates", issues);
  const names = namesOf(value.names, issues);
  let language: string | null = null;
  if (value.language !== undefined && value.language !== null && value.language !== "") {
    if (typeof value.language === "string" && LANGUAGE_TAG.test(value.language.trim())) {
      language = value.language.trim();
    } else {
      issues.push(
        issue(["language"], "invalid_language", "A language is a tag such as en, es or haw."),
      );
    }
  }
  let contactEmail: string | null = null;
  if (
    value.contactEmail !== undefined &&
    value.contactEmail !== null &&
    value.contactEmail !== ""
  ) {
    const email =
      typeof value.contactEmail === "string"
        ? normalizeEmail(value.contactEmail.trim())
        : undefined;
    if (email === undefined) {
      issues.push(
        issue(["contactEmail"], "invalid_email", "Give an email address such as name@example.org."),
      );
    } else {
      contactEmail = email;
    }
  }
  const staffNote = textOf(
    value,
    "staffNote",
    "invalid_note",
    MAX_COMMUNITY_NOTE,
    false,
    "A note",
    issues,
  );
  if (issues.length > 0) return { ok: false, issues };
  return {
    ok: true,
    value: Object.freeze({
      voice,
      credit,
      author,
      title,
      description,
      dates,
      names,
      language,
      contactEmail,
      staffNote,
    }),
  };
}

/** An invitation `{ voice, invited, message?, days? }` (untrusted), checked and normalized. */
export function validateCommunityInvitation(value: unknown): Validated<CommunityInvitationInput> {
  if (!isPlainObject(value)) {
    return {
      ok: false,
      issues: [
        issue([], "invalid_invitation", "An invitation is { voice, invited, message, days }."),
      ],
    };
  }
  const issues: Issue[] = [];
  unknownKeys(value, ["voice", "invited", "message", "days"], issues);
  const voice = voiceOf(value.voice, issues);
  const invited = lineOf(value, "invited", MAX_COMMUNITY_CREDIT, true, "Who is invited", issues);
  const message = textOf(
    value,
    "message",
    "invalid_message",
    MAX_COMMUNITY_NOTE,
    false,
    "A message",
    issues,
  );
  const days = value.days ?? COMMUNITY_INVITATION_DAYS.default;
  if (
    typeof days !== "number" ||
    !Number.isInteger(days) ||
    days < 1 ||
    days > COMMUNITY_INVITATION_DAYS.max
  ) {
    issues.push(
      issue(
        ["days"],
        "invalid_days",
        `An invitation stays open for 1 to ${String(COMMUNITY_INVITATION_DAYS.max)} days.`,
      ),
    );
  }
  if (issues.length > 0) return { ok: false, issues };
  return { ok: true, value: Object.freeze({ voice, invited, message, days: days as number }) };
}

/** A reason or note given with an action (untrusted): at most 2,000 characters, or none. */
export function validateCommunityNote(value: unknown): Validated<string> {
  const issues: Issue[] = [];
  const note = textOf(
    { note: value },
    "note",
    "invalid_note",
    MAX_COMMUNITY_NOTE,
    false,
    "A note",
    issues,
  );
  return issues.length > 0 ? { ok: false, issues } : { ok: true, value: note };
}

const MOVES: Readonly<
  Record<
    CommunityRecordAction,
    { readonly from: readonly CommunityRecordState[]; readonly to: CommunityRecordState }
  >
> = Object.freeze({
  submit: { from: ["draft", "withdrawn"], to: "review" },
  publish: { from: ["review"], to: "published" },
  return: { from: ["review"], to: "draft" },
  withdraw: { from: ["published"], to: "withdrawn" },
});

/** Where `action` takes a community record in `state`, or undefined when it can't be done. */
export function communityRecordMove(
  state: CommunityRecordState,
  action: CommunityRecordAction,
): CommunityRecordState | undefined {
  const move = MOVES[action];
  return move.from.includes(state) ? move.to : undefined;
}

const wordsKey = (w: CommunityWords): string =>
  JSON.stringify([
    w.voice,
    w.credit,
    w.author,
    w.title,
    w.description,
    w.dates,
    w.names,
    w.language,
  ]);

/** Whether two community records read the same to the public (staff's note and the contact aside). */
export function sameCommunityWords(a: CommunityWords, b: CommunityWords): boolean {
  return wordsKey(a) === wordsKey(b);
}

/** The state new words leave a community record in: published words go back to review. */
export function communityStateAfterEdit(state: CommunityRecordState): CommunityRecordState {
  if (state === "published") return "review";
  return state === "withdrawn" ? "draft" : state;
}

/** A published community record as the public reads it (0665's `public_community_records`). */
export interface PublicCommunityRecord extends CommunityWords {
  readonly id: string;
  /** Read by a signed-in member of the groups its own protocol asks for (S-658): others don't see it. */
  readonly membersOnly?: true;
}
