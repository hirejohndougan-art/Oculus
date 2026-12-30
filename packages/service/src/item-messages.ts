/**
 * Messages from the public about an item (T-196a, D-474's T-196 bullets;
 * core: `@oculus/core/item-messages`; storage: migration 0570).
 *
 * - **Taking one** (`receiveItemMessage`) is for the public host only, as
 *   `PUBLIC_ITEM_MESSAGE_ACTOR` (a `system:` job, no person): the record
 *   must be public on that site now (`record_public_on_site`); anything
 *   else answers as a missing item (D-133). Core checks what was sent. At
 *   most `MAX_ITEM_MESSAGES_PER_SITE_PER_DAY` a site in any 24 hours
 *   (counted under the site's lock). The form's seal is required and spent
 *   with the message (S-399, D-400). The public host adds its own
 *   per-address limits, timing and honeypot, as for forms (D-150, D-173).
 *   The answer says only that it was taken. `itemMessageTarget` tells the
 *   public host whether an item takes messages, and its title, the same way.
 * - **Reading, marking and noting** are for the site's managers and system
 *   managers (`site.settings` on the site, as Public submissions, D-173),
 *   and for the people they choose (T-196c5, migration 0575) while those
 *   still hold a role on the site. **Deleting a message and choosing
 *   readers** are for the managers only. A site out of reach answers as a
 *   missing one. Urgent messages (harmful content, privacy or takedown)
 *   come first. A sender's contact details are shown only here, never
 *   anywhere public.
 * - **The email to the managers** (T-196c3): a site setting, off by
 *   default, that the managers turn on and off here; the admin's
 *   background job sends it (api `item-message-alerts.ts`).
 * - **A record's count** (`itemMessageCount`) is over the sites the person
 *   manages or reads, for the record page.
 *
 * Nothing a visitor sends changes a record by itself.
 */
import { createHash, randomInt, randomUUID } from "node:crypto";
import type { Readable } from "node:stream";
import {
  cleanFileName,
  isRecordId,
  isSiteId,
  isUserId,
  issue,
  permits,
  sniffMediaType,
} from "@oculus/core";
import type { Access, OrganizationId, RecordId, SiteId, UserId } from "@oculus/core";
import {
  ITEM_MESSAGE_CODES_SENT,
  ITEM_MESSAGE_CODE_DIGITS,
  ITEM_MESSAGE_CODE_MINUTES,
  ITEM_MESSAGE_CODE_TRIES,
  PUBLIC_ITEM_MESSAGE_ACTOR,
  REPEATED_DAYS,
  REPEATED_ITEMS,
  REPEATED_WORDS_FROM_ANYONE,
  holdsWebLink,
  isItemMessageKind,
  isItemMessageState,
  itemMessageUrgent,
  validateItemMessage,
  validateItemMessageNote,
  validateItemMessageReply,
  wordsCompared,
  type ItemMessage,
  type ItemMessageJunk,
  type ItemMessageKind,
  type ItemMessageState,
} from "@oculus/core/item-messages";
import {
  insertSystemEvent,
  lockOrganizationFiles,
  organizationFileBytes,
  organizationHasContent,
  organizationSiteIds,
  queueScan,
  readSite,
  scanState,
  scanStates,
  siteOfOrganization,
  spendFormSeal,
  type Queryable,
} from "@oculus/db";
import {
  addItemMessageReader,
  countItemMessageBoxes,
  countItemMessagesOfRecord,
  countRecentItemMessages,
  deleteItemMessage,
  insertItemMessage,
  insertItemMessageReply,
  itemMessageReaderCandidates,
  itemMessageReaderSites,
  itemMessageRecordTitle,
  itemMessageReplier,
  junkSameWords,
  keepItemMessageCode,
  listItemMessageReaders,
  listItemMessageReplies,
  listItemMessages,
  lockSiteItemMessages,
  readItemMessage,
  readItemMessageAlertSetting,
  recordPublicOnSite,
  removeItemMessageReader,
  sameWordsElsewhere,
  saveItemMessageAlertSetting,
  senderInJunk,
  setItemMessageJunk,
  tryItemMessageCode,
  updateItemMessage,
  type ItemMessageAlertSetting,
  type ItemMessageCursor,
  type ItemMessagePerson,
  type StoredItemMessage,
  type StoredItemMessageReply,
  ITEM_MESSAGE_FILE_MAX_BYTES,
  ITEM_MESSAGE_FILE_TYPES,
  insertItemMessageFile,
  insertItemMessageFileEvent,
  isItemMessageFileName,
  readItemMessageFiles,
  type ItemMessageFile,
} from "@oculus/db/on-demand";
import { readAccess, wholeSites } from "./access.js";
import { own, type Runner } from "./admin.js";
import type { FileStore, ReceivedFile } from "./file-store.js";
import type { FileScanQueue } from "./file-scans.js";
import { shownScanState, type FileScanState } from "./files.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

export { PUBLIC_ITEM_MESSAGE_ACTOR };
/** The most messages a site takes in any 24 hours. */
export const MAX_ITEM_MESSAGES_PER_SITE_PER_DAY = 200;
/** The most messages listed at once. */
export const MAX_ITEM_MESSAGES_LISTED = 100;

/** A message as the site's managers see it. */
export interface ItemMessageView {
  readonly id: string;
  readonly siteId: string;
  readonly recordId: string;
  readonly recordTitle: string;
  readonly kind: ItemMessageKind;
  readonly urgent: boolean;
  readonly senderName: string;
  readonly senderEmail: string;
  readonly senderPhone: string | null;
  readonly message: string;
  readonly howKnown: string | null;
  readonly receivedAt: string;
  readonly state: ItemMessageState;
  readonly stateChangedBy: string | null;
  readonly stateChangedAt: string | null;
  readonly note: string | null;
  readonly noteBy: string | null;
  readonly noteAt: string | null;
  /** The language of the page it was written on (S-3360). */
  readonly language: string | null;
  /** When its sender proved their address (S-3360). */
  readonly confirmedAt: string | null;
  /** Why it is in Junk (S-3360); null when it isn't. */
  readonly junk: ItemMessageJunk | null;
  readonly junkAt: string | null;
  /** The photo or document sent with it (T-196c2), staff only. */
  readonly file: ItemMessageFileView | null;
}

/** One message opened: with what staff answered (S-3360). */
export interface ItemMessageOpened extends ItemMessageView {
  readonly replies: readonly StoredItemMessageReply[];
}

/** The six digits to email a sender, so they prove their address (S-3360). In this email only. */
export interface ItemMessageCode {
  readonly email: string;
  readonly code: string;
  readonly expiresAt: string;
  readonly siteName: string;
}

/** What a visitor's message became; `code` when it waits in Junk for its sender to prove their address. */
export interface ItemMessageTaken {
  readonly id: string;
  readonly receivedAt: string;
  readonly code?: ItemMessageCode;
}

/** What the public host says of a message it hands over (S-3360). */
export interface ItemMessageHow {
  /** The page's language. */
  readonly language?: string | undefined;
  /** Whether a code can be emailed. */
  readonly codes?: boolean;
}

/** A reply to email a visitor (S-3360); their answer goes to `replyTo`. */
export interface ItemMessageReplyMail {
  readonly email: string;
  readonly replyTo: string;
  readonly staffName: string;
  readonly siteName: string;
  readonly itemTitle: string;
  readonly body: string;
  /** What they wrote. */
  readonly wrote: string;
  readonly language: string | null;
}

/** The Visitors and Junk lists in Messages (S-3360): every site the person reads. */
export interface VisitorMessages extends ItemMessageList {
  /** The sites, and where the person may also delete. */
  readonly sites: readonly { readonly siteId: string; readonly manage: boolean }[];
  readonly unread: number;
  readonly junk: number;
  readonly urgentJunk: number;
}

/** A file sent with a message, as staff see it (T-196c2): its bytes come from `itemMessageFileContent`. */
export interface ItemMessageFileView {
  /** The name the visitor's browser gave it, as text only. */
  readonly name: string;
  readonly size: number;
  readonly mediaType: string;
  /** Its content's virus scan (D-113): only a clean (or unscanned) file is sent. */
  readonly scan: FileScanState;
}

/** A file's bytes, to download it on the Item messages screen (T-196c2). */
export interface ItemMessageFileContent {
  readonly file: ItemMessageFile;
  readonly open: () => Readable;
}

export interface ItemMessageList {
  readonly messages: readonly ItemMessageView[];
  /** Pass as `before` for the next ones; `null` when there are no more. */
  readonly next: ItemMessageCursor | null;
}

/** The people who read a site's messages besides its managers, and who may be chosen. */
export interface ItemMessageReaders {
  readonly readers: readonly (ItemMessagePerson & { readonly addedAt: string })[];
  /** The organization's members with a role on the site, by name. */
  readonly candidates: readonly ItemMessagePerson[];
}

/** What the person may do with a site's messages (the admin's menu and buttons). */
export interface ItemMessageAccess {
  /** List, read, mark and note. */
  readonly read: boolean;
  /** Delete, and choose readers: the site's managers. */
  readonly manage: boolean;
}

export interface ItemMessageOperations {
  /** Whether an item takes messages on the site, and its title (the public host only). */
  itemMessageTarget(
    context: unknown,
    siteId: unknown,
    recordId: unknown,
  ): Promise<ServiceResult<{ readonly title: string }>>;
  /**
   * Takes what a visitor sent about a record public on the site (the
   * public host only). `sealNonce`, the form's seal's nonce, is spent in
   * the same transaction: a seal spent already is `seal_spent`.
   */
  receiveItemMessage(
    context: unknown,
    siteId: unknown,
    recordId: unknown,
    message: unknown,
    sealNonce: unknown,
    how?: ItemMessageHow,
  ): Promise<ServiceResult<ItemMessageTaken>>;
  /** The code a sender typed (the public host only, S-3360): right or not, never why. */
  confirmItemMessage(
    context: unknown,
    siteId: unknown,
    messageId: unknown,
    code: unknown,
  ): Promise<ServiceResult<{ readonly confirmed: boolean }>>;
  /** Another code for a message that waits for one (the public host only, S-3360). */
  anotherItemMessageCode(
    context: unknown,
    siteId: unknown,
    messageId: unknown,
  ): Promise<ServiceResult<ItemMessageCode>>;
  /**
   * Checked before a byte of a visitor's file is received (the public host
   * only, T-196c2): the item takes messages, files can be kept here, the
   * declared size fits, and the organization has room.
   */
  mayAttachItemMessageFile(
    context: unknown,
    siteId: unknown,
    recordId: unknown,
    check: { readonly declaredBytes?: number },
  ): Promise<ServiceResult<{ readonly maxFileBytes: number }>>;
  /**
   * `receiveItemMessage` with a photo or document (T-196c2, D-610): a JPEG,
   * PNG, WebP or GIF, a PDF or plain text, by its bytes, at most 10 MB, kept
   * staff only with the message and scanned for viruses. `name` is the name
   * the browser gave it. The received copy is discarded either way.
   */
  receiveItemMessageWithFile(
    context: unknown,
    siteId: unknown,
    recordId: unknown,
    message: unknown,
    sealNonce: unknown,
    file: { readonly received: ReceivedFile; readonly name: unknown },
    how?: ItemMessageHow,
  ): Promise<ServiceResult<ItemMessageTaken>>;
  /** A message's file, to download (its readers; a scan the server won't send is refused as files are). */
  itemMessageFileContent(
    context: unknown,
    siteId: unknown,
    messageId: unknown,
  ): Promise<ServiceResult<ItemMessageFileContent>>;
  /** The site's messages, urgent first, then newest, for its managers; by state, kind or record. */
  listItemMessages(
    context: unknown,
    siteId: unknown,
    options?: {
      readonly state?: unknown;
      readonly kind?: unknown;
      readonly recordId?: unknown;
      readonly before?: unknown;
      readonly limit?: unknown;
    },
  ): Promise<ServiceResult<ItemMessageList>>;
  /**
   * The Visitors list in Messages, or Junk (S-3360): every site the person
   * reads, urgent first, then newest. Someone who reads none gets empty lists.
   */
  visitorMessages(
    context: unknown,
    options?: {
      readonly junk?: boolean;
      readonly state?: unknown;
      readonly find?: unknown;
      readonly before?: unknown;
      readonly limit?: unknown;
    },
  ): Promise<ServiceResult<VisitorMessages>>;
  readItemMessage(
    context: unknown,
    siteId: unknown,
    messageId: unknown,
  ): Promise<ServiceResult<ItemMessageOpened>>;
  /**
   * Answers a visitor by email (S-3360): `{ body }`, handed to `send` and
   * then kept with the message, which becomes answered.
   */
  replyToItemMessage(
    context: unknown,
    siteId: unknown,
    messageId: unknown,
    input: unknown,
    send: (mail: ItemMessageReplyMail) => Promise<void>,
  ): Promise<ServiceResult<ItemMessageOpened>>;
  /**
   * `{ state?, note?, junk? }`: marks it new, read, answered or closed, sets
   * the note, and/or puts it in Junk or takes it out (S-3360).
   */
  updateItemMessage(
    context: unknown,
    siteId: unknown,
    messageId: unknown,
    change: unknown,
  ): Promise<ServiceResult<ItemMessageView>>;
  deleteItemMessage(
    context: unknown,
    siteId: unknown,
    messageId: unknown,
  ): Promise<ServiceResult<null>>;
  /** A record's messages on the sites the person manages or reads: all, and those still new. */
  itemMessageCount(
    context: unknown,
    recordId: unknown,
  ): Promise<ServiceResult<{ readonly all: number; readonly unread: number }>>;
  /** Whether the person reads, and manages, the site's messages (never refused for a site of theirs). */
  itemMessageAccess(context: unknown, siteId: unknown): Promise<ServiceResult<ItemMessageAccess>>;
  /** The chosen readers and who may be chosen (the site's managers). */
  listItemMessageReaders(
    context: unknown,
    siteId: unknown,
  ): Promise<ServiceResult<ItemMessageReaders>>;
  /** Chooses a member with a role on the site as a reader (the site's managers). */
  addItemMessageReader(
    context: unknown,
    siteId: unknown,
    userId: unknown,
  ): Promise<ServiceResult<ItemMessageReaders>>;
  /** Removes a chosen reader (the site's managers). */
  removeItemMessageReader(
    context: unknown,
    siteId: unknown,
    userId: unknown,
  ): Promise<ServiceResult<ItemMessageReaders>>;
  /** Whether the site's managers are emailed when messages arrive (T-196c3; the managers). */
  itemMessageAlertSetting(
    context: unknown,
    siteId: unknown,
  ): Promise<ServiceResult<ItemMessageAlertSetting>>;
  /** `{ emailManagers }`: turns the email on or off (the site's managers). */
  setItemMessageAlertSetting(
    context: unknown,
    siteId: unknown,
    change: unknown,
  ): Promise<ServiceResult<ItemMessageAlertSetting>>;
}

/**
 * Whether the person may read the site's messages: they manage it, or were
 * chosen to read them and still hold a role there (T-196c5). For the
 * tagger beside a message (T-196c4).
 */
export async function mayReadItemMessages(
  tx: Queryable,
  organizationId: OrganizationId,
  access: { readonly value: Access; readonly userId: UserId },
  siteId: SiteId,
): Promise<boolean> {
  if (permits(access.value, "site.settings", { on: "site", siteId })) return true;
  if (!access.value.grants.some((g) => g.siteId === null || g.siteId === siteId)) return false;
  return (await itemMessageReaderSites(tx, organizationId, access.userId)).includes(siteId);
}

function refusal(path: (string | number)[], code: string, message: string): ServiceRefusal {
  return { ok: false, issues: [issue(path, code, message)] };
}

const UNKNOWN_SITE = (): ServiceRefusal =>
  refusal(["siteId"], "unknown_site", "There is no such site here.");
const UNKNOWN_ITEM = (): ServiceRefusal =>
  refusal(["recordId"], "unknown_item", "There is no such item on this site.");
const UNKNOWN_MESSAGE = (): ServiceRefusal =>
  refusal(["messageId"], "unknown_message", "There is no such message here.");
const PUBLIC_ONLY = (): ServiceRefusal =>
  refusal(["context", "actor"], "not_permitted", "Only the public site takes what visitors send.");

const NO_STORE = (): ServiceRefusal =>
  refusal(["file"], "files_unavailable", "Files can't be taken here.");
const FILE_TOO_LARGE = (): ServiceRefusal =>
  refusal(["file"], "file_too_large", "A file sent with a message is at most 10 MB.");
const FILE_TYPE = (): ServiceRefusal =>
  refusal(
    ["file"],
    "file_type_refused",
    "Send a photo (JPEG, PNG, WebP or GIF), a PDF or a plain text file.",
  );
const FILE_NAME = (): ServiceRefusal =>
  refusal(["file"], "invalid_file_name", "The file's name can't be read. Rename it and try again.");
const QUOTA = (): ServiceRefusal =>
  refusal(["file"], "quota_exceeded", "This organization can't take more files just now.");
const UNKNOWN_FILE = (): ServiceRefusal =>
  refusal(["messageId"], "unknown_file", "This message has no file.");

const IN_JUNK = (): ServiceRefusal =>
  refusal(["messageId"], "in_junk", "This message is in Junk. Take it out to answer it.");

/** A code as kept: with its message, so it is no other's. */
const codeHash = (messageId: string, code: string): string =>
  createHash("sha256").update(`item-message-code:${messageId}:${code}`).digest("hex");

/** A listing's time as the store gives it (UTC, microseconds), or `undefined`. */
function cursorTime(value: unknown): string | undefined {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(value)) {
    return undefined;
  }
  return Number.isFinite(Date.parse(value)) ? value : undefined;
}

/** A list's options (untrusted), checked. */
function listAsked(options: unknown): ServiceResult<{
  readonly state?: ItemMessageState;
  readonly kind?: ItemMessageKind;
  readonly recordId?: RecordId;
  readonly before?: ItemMessageCursor;
  readonly limit: number;
}> {
  const state = own(options, "state");
  if (state !== undefined && !isItemMessageState(state)) {
    return refusal(["state"], "invalid_state", "A message is new, read, answered or closed.");
  }
  const kind = own(options, "kind");
  if (kind !== undefined && !isItemMessageKind(kind)) {
    return refusal(["kind"], "invalid_kind", "This isn't a kind of message.");
  }
  const recordId = own(options, "recordId");
  if (recordId !== undefined && !isRecordId(recordId)) {
    return refusal(["recordId"], "invalid_record", "This isn't a record's ID.");
  }
  const rawLimit = own(options, "limit");
  const limit =
    rawLimit === undefined
      ? 50
      : typeof rawLimit === "number" &&
          Number.isSafeInteger(rawLimit) &&
          rawLimit >= 1 &&
          rawLimit <= MAX_ITEM_MESSAGES_LISTED
        ? rawLimit
        : undefined;
  if (limit === undefined) {
    return refusal(
      ["limit"],
      "invalid_limit",
      `List 1 to ${String(MAX_ITEM_MESSAGES_LISTED)} at a time.`,
    );
  }
  const before = own(options, "before");
  let cursor: ItemMessageCursor | undefined;
  if (before !== undefined) {
    const urgent = own(before, "urgent");
    const at = cursorTime(own(before, "receivedAt"));
    const id = own(before, "id");
    if (typeof urgent !== "boolean" || at === undefined || !isRecordId(id)) {
      return refusal(["before"], "invalid_cursor", "This isn't where a list goes on from.");
    }
    cursor = { urgent, receivedAt: at, id };
  }
  return {
    ok: true,
    value: {
      ...(state === undefined ? {} : { state }),
      ...(kind === undefined ? {} : { kind }),
      ...(recordId === undefined ? {} : { recordId }),
      ...(cursor === undefined ? {} : { before: cursor }),
      limit,
    },
  };
}

export function itemMessageOperations(
  run: Runner,
  clock: () => Date,
  store?: FileStore,
  scans?: FileScanQueue,
  warn: (code: string) => void = () => undefined,
): ItemMessageOperations {
  const scanning = scans !== undefined && store !== undefined;
  /** The largest file taken: the message limit, the store's and the scanner's. */
  const fileLimit = (): number =>
    Math.min(
      ITEM_MESSAGE_FILE_MAX_BYTES,
      store?.maxFileBytes ?? ITEM_MESSAGE_FILE_MAX_BYTES,
      scanning ? scans.maxBytes : Infinity,
    );
  const untouchable = (touched: "touched" | "missing" | "unchanged"): boolean => {
    if (touched !== "unchanged") return false;
    warn("copy_time_unchanged");
    return true;
  };

  /** Messages as their readers see them, each with its file (T-196c2). */
  async function views(
    tx: Queryable,
    organizationId: OrganizationId,
    rows: readonly StoredItemMessage[],
  ): Promise<readonly ItemMessageView[]> {
    const files = await readItemMessageFiles(
      tx,
      organizationId,
      rows.map((r) => r.id),
    );
    // Every file's scan in one query, not one for each message (S-1447).
    const scansOf = await scanStates(
      tx,
      organizationId,
      [...files.values()].map((f) => f.sha256),
    );
    const out: ItemMessageView[] = [];
    for (const row of rows) {
      const f = files.get(row.id);
      let file: ItemMessageFileView | null = null;
      if (f !== undefined) {
        const stored = scansOf.get(f.sha256);
        file = Object.freeze({
          name: f.originalName,
          size: f.size,
          mediaType: f.mediaType,
          scan: shownScanState(
            scanning,
            stored,
            scanning ? { bytes: f.size, scanLimit: scans.maxBytes } : undefined,
          ),
        });
      }
      out.push(Object.freeze({ ...row, file }));
    }
    return Object.freeze(out);
  }

  async function viewOne(
    tx: Queryable,
    organizationId: OrganizationId,
    row: StoredItemMessage,
  ): Promise<ItemMessageView> {
    const [one] = await views(tx, organizationId, [row]);
    if (one === undefined) throw new Error("The message could not be shown.");
    return one;
  }

  /** One page of a list, and where the next goes on from. */
  async function listed(
    tx: Queryable,
    organizationId: OrganizationId,
    sites: SiteId | readonly SiteId[],
    asked: Parameters<typeof listItemMessages>[3],
  ): Promise<ItemMessageList> {
    const rows = await listItemMessages(tx, organizationId, sites, {
      ...asked,
      limit: asked.limit + 1,
    });
    const shown = rows.slice(0, asked.limit);
    const last = shown.at(-1);
    return Object.freeze({
      messages: await views(tx, organizationId, shown),
      next:
        rows.length > asked.limit && last !== undefined
          ? Object.freeze({ urgent: last.urgent, receivedAt: last.receivedAt, id: last.id })
          : null,
    });
  }

  /** A message opened, with its replies (S-3360). */
  async function opened(
    tx: Queryable,
    organizationId: OrganizationId,
    row: StoredItemMessage,
  ): Promise<ItemMessageOpened> {
    return Object.freeze({
      ...(await viewOne(tx, organizationId, row)),
      replies: await listItemMessageReplies(tx, organizationId, row.id),
    });
  }

  /** Six digits for a message, kept hashed; undefined once it was sent often enough. */
  async function newCode(
    tx: Queryable,
    organizationId: OrganizationId,
    siteId: SiteId,
    messageId: string,
    email: string,
  ): Promise<ItemMessageCode | undefined> {
    const code = String(randomInt(10 ** ITEM_MESSAGE_CODE_DIGITS)).padStart(
      ITEM_MESSAGE_CODE_DIGITS,
      "0",
    );
    const expiresAt = await keepItemMessageCode(tx, organizationId, messageId, {
      hash: codeHash(messageId, code),
      minutes: ITEM_MESSAGE_CODE_MINUTES,
      most: ITEM_MESSAGE_CODES_SENT,
    });
    if (expiresAt === undefined) return undefined;
    const site = await readSite(tx, organizationId, siteId);
    return Object.freeze({ email, code, expiresAt, siteName: site?.name ?? "" });
  }

  /** Why a message goes to Junk as it comes, or undefined (S-3360). */
  async function junkOf(
    tx: Queryable,
    organizationId: OrganizationId,
    item: { readonly siteId: SiteId; readonly recordId: RecordId },
    message: ItemMessage,
    wordsHash: string,
    codes: boolean,
  ): Promise<ItemMessageJunk | undefined> {
    if (await senderInJunk(tx, organizationId, item.siteId, message.email)) return "sender";
    // A few words alike ("Who is this?") are one message only from one address.
    const words = {
      hash: wordsHash,
      days: REPEATED_DAYS,
      ...(wordsCompared(message.message).length >= REPEATED_WORDS_FROM_ANYONE
        ? {}
        : { email: message.email }),
    };
    const same = await sameWordsElsewhere(tx, organizationId, item.siteId, {
      ...words,
      recordId: item.recordId,
    });
    if (same.items >= REPEATED_ITEMS - 1 && !same.cleared) {
      await junkSameWords(tx, organizationId, item.siteId, words);
      return "repeated";
    }
    // A privacy or takedown request often names a page. Where no code can be
    // sent, its sender couldn't take it out of Junk, so it isn't put there.
    return holdsWebLink(message.name, message.message, message.howKnown) &&
      (codes || !itemMessageUrgent(message.kind))
      ? "link"
      : undefined;
  }

  /**
   * Takes a message in the caller's transaction: the item public on the
   * site now, core's checks, the site's daily limit, the seal spent.
   */
  async function take(
    tx: Queryable,
    who: { organizationId: OrganizationId; actor: string },
    siteId: unknown,
    recordId: unknown,
    message: unknown,
    sealNonce: unknown,
    how: ItemMessageHow = {},
    id?: string,
  ): Promise<ServiceResult<ItemMessageTaken>> {
    if (who.actor !== PUBLIC_ITEM_MESSAGE_ACTOR) return PUBLIC_ONLY();
    const item = await publicItem(tx, who.organizationId, siteId, recordId);
    if (!item.ok) return item;
    const checked = validateItemMessage(message);
    if (!checked.ok) return { ok: false, issues: checked.issues };
    await lockSiteItemMessages(tx, who.organizationId, item.siteId);
    const since = new Date(clock().getTime() - 24 * 60 * 60 * 1000);
    if (
      (await countRecentItemMessages(tx, who.organizationId, item.siteId, since)) >=
      MAX_ITEM_MESSAGES_PER_SITE_PER_DAY
    ) {
      return refusal(
        [],
        "too_many_messages",
        "This site has taken as many messages as it can for today. Please try again tomorrow.",
      );
    }
    if (typeof sealNonce !== "string" || !/^[0-9a-f]{32}$/.test(sealNonce)) {
      return refusal(["seal"], "invalid_seal", "This form's seal isn't one.");
    }
    if (!(await spendFormSeal(tx, who.organizationId, "item_message", sealNonce))) {
      return refusal(["seal"], "seal_spent", "This message has been sent already.");
    }
    const wordsHash = createHash("sha256")
      .update(wordsCompared(checked.value.message))
      .digest("hex");
    const codes = how.codes === true;
    const junk = await junkOf(tx, who.organizationId, item, checked.value, wordsHash, codes);
    const taken = await insertItemMessage(tx, who.organizationId, {
      siteId: item.siteId,
      recordId: item.recordId,
      message: checked.value,
      urgent: itemMessageUrgent(checked.value.kind),
      wordsHash,
      ...(typeof how.language === "string" && /^[A-Za-z0-9-]{2,35}$/.test(how.language)
        ? { language: how.language }
        : {}),
      ...(junk === undefined ? {} : { junk }),
      ...(id === undefined ? {} : { id }),
    });
    if (junk !== "link" || !codes) return { ok: true, value: taken };
    const code = await newCode(tx, who.organizationId, item.siteId, taken.id, checked.value.email);
    return { ok: true, value: code === undefined ? taken : Object.freeze({ ...taken, code }) };
  }

  /**
   * The site, if it is the organization's and the person may manage it
   * (`"manage"`), or manage or read it (`"read"`): a chosen reader who
   * still holds a role there (granted on it or on every site).
   */
  async function reach(
    tx: Queryable,
    who: { organizationId: OrganizationId; actor: string },
    siteId: unknown,
    need: "read" | "manage",
  ): Promise<
    { ok: true; siteId: SiteId; access: Access; userId: UserId; manages: boolean } | ServiceRefusal
  > {
    const access = await readAccess(tx, who.organizationId, who.actor);
    if (!access.ok) return access;
    if (!isSiteId(siteId) || !(await siteOfOrganization(tx, who.organizationId, siteId))) {
      return UNKNOWN_SITE();
    }
    const manages = permits(access.value, "site.settings", { on: "site", siteId });
    if (!manages) {
      // One the person can't reach answers like a missing one.
      if (need === "manage" || !(await chosenReader(tx, who.organizationId, access, siteId))) {
        return UNKNOWN_SITE();
      }
    }
    return { ok: true, siteId, access: access.value, userId: access.userId, manages };
  }

  /** Whether the person was chosen to read the site's messages and still holds a role there. */
  async function chosenReader(
    tx: Queryable,
    organizationId: OrganizationId,
    access: { readonly value: Access; readonly userId: UserId },
    siteId: SiteId,
  ): Promise<boolean> {
    if (!access.value.grants.some((g) => g.siteId === null || g.siteId === siteId)) return false;
    return (await itemMessageReaderSites(tx, organizationId, access.userId)).includes(siteId);
  }

  async function readersOf(
    tx: Queryable,
    organizationId: OrganizationId,
    siteId: SiteId,
  ): Promise<ItemMessageReaders> {
    const [readers, candidates] = [
      await listItemMessageReaders(tx, organizationId, siteId),
      await itemMessageReaderCandidates(tx, organizationId, siteId),
    ];
    return Object.freeze({ readers, candidates });
  }

  /** The record, when it is public on the organization's site now. */
  async function publicItem(
    tx: Queryable,
    organizationId: OrganizationId,
    siteId: unknown,
    recordId: unknown,
  ): Promise<{ ok: true; siteId: SiteId; recordId: RecordId } | ServiceRefusal> {
    if (!isSiteId(siteId) || !(await siteOfOrganization(tx, organizationId, siteId))) {
      return UNKNOWN_SITE();
    }
    if (
      !isRecordId(recordId) ||
      !(await recordPublicOnSite(tx, organizationId, siteId, recordId))
    ) {
      return UNKNOWN_ITEM();
    }
    return { ok: true, siteId, recordId };
  }

  return {
    itemMessageTarget(context, siteId, recordId) {
      return run("itemMessageTarget", context, async (tx, who) => {
        if (who.actor !== PUBLIC_ITEM_MESSAGE_ACTOR) return PUBLIC_ONLY();
        const item = await publicItem(tx, who.organizationId, siteId, recordId);
        if (!item.ok) return item;
        const title = await itemMessageRecordTitle(tx, who.organizationId, item.recordId);
        return { ok: true, value: Object.freeze({ title }) };
      });
    },

    receiveItemMessage(context, siteId, recordId, message, sealNonce, how) {
      return run("receiveItemMessage", context, (tx, who) =>
        take(tx, who, siteId, recordId, message, sealNonce, how),
      );
    },

    confirmItemMessage(context, siteId, messageId, code) {
      return run("confirmItemMessage", context, async (tx, who) => {
        if (who.actor !== PUBLIC_ITEM_MESSAGE_ACTOR) return PUBLIC_ONLY();
        if (!isSiteId(siteId) || !isRecordId(messageId)) return UNKNOWN_MESSAGE();
        const digits = typeof code === "string" ? code.replace(/[\s\u00a0-]/gu, "") : "";
        // Any answer keeps the try it counted (a refusal would undo it).
        const confirmed = await tryItemMessageCode(
          tx,
          who.organizationId,
          siteId,
          messageId,
          codeHash(messageId, /^[0-9]{6}$/.test(digits) ? digits : "none"),
          ITEM_MESSAGE_CODE_TRIES,
        );
        return { ok: true, value: Object.freeze({ confirmed }) };
      });
    },

    anotherItemMessageCode(context, siteId, messageId) {
      return run("anotherItemMessageCode", context, async (tx, who) => {
        if (who.actor !== PUBLIC_ITEM_MESSAGE_ACTOR) return PUBLIC_ONLY();
        if (!isSiteId(siteId)) return UNKNOWN_MESSAGE();
        const row = await readItemMessage(tx, who.organizationId, siteId, String(messageId), {
          lock: true,
        });
        if (row?.junk !== "link" || row.confirmedAt !== null) return UNKNOWN_MESSAGE();
        const code = await newCode(tx, who.organizationId, siteId, row.id, row.senderEmail);
        return code === undefined
          ? refusal(["messageId"], "no_more_codes", "No more codes are sent for this message.")
          : { ok: true, value: code };
      });
    },

    mayAttachItemMessageFile(context, siteId, recordId, check) {
      return run("mayAttachItemMessageFile", context, async (tx, who) => {
        if (who.actor !== PUBLIC_ITEM_MESSAGE_ACTOR) return PUBLIC_ONLY();
        if (store === undefined) return NO_STORE();
        const item = await publicItem(tx, who.organizationId, siteId, recordId);
        if (!item.ok) return item;
        const declared = own(check, "declaredBytes");
        if (declared !== undefined) {
          if (typeof declared !== "number" || !Number.isSafeInteger(declared) || declared < 0) {
            return FILE_TOO_LARGE();
          }
          if (declared > fileLimit()) return FILE_TOO_LARGE();
          const used = await organizationFileBytes(tx, who.organizationId);
          if (used + declared > store.maxOrganizationBytes) return QUOTA();
        }
        if (await store.lowOnSpace(typeof declared === "number" ? declared : 0)) {
          return refusal(["file"], "disk_full", "Files can't be taken here just now.");
        }
        return { ok: true, value: Object.freeze({ maxFileBytes: fileLimit() }) };
      });
    },

    async receiveItemMessageWithFile(context, siteId, recordId, message, sealNonce, file, how) {
      const received = file.received;
      try {
        if (store === undefined) return NO_STORE();
        // What was sent first, before any copy is logged.
        const checked = validateItemMessage(message);
        if (!checked.ok) return { ok: false, issues: checked.issues };
        if (received.size < 1 || received.size > fileLimit()) return FILE_TOO_LARGE();
        // By the bytes only (D-086), never the name or what the browser said.
        const mediaType = sniffMediaType(received.head);
        if (!ITEM_MESSAGE_FILE_TYPES.has(mediaType)) return FILE_TYPE();
        const name = typeof file.name === "string" ? cleanFileName(file.name) : undefined;
        if (!isItemMessageFileName(name)) return FILE_NAME();
        const messageId = randomUUID();
        const wrongOrganization = (): ServiceRefusal =>
          refusal(
            ["file"],
            "wrong_organization",
            "The file was received for another organization.",
          );
        // The intent, committed before any copy is placed, as site media's.
        const intent = await run(
          "itemMessageFileIntent",
          context,
          async (tx, who): Promise<ServiceResult<true>> => {
            if (who.actor !== PUBLIC_ITEM_MESSAGE_ACTOR) return PUBLIC_ONLY();
            if (received.organizationId !== who.organizationId) return wrongOrganization();
            const item = await publicItem(tx, who.organizationId, siteId, recordId);
            if (!item.ok) return item;
            const touched = await store.touch(who.organizationId, received.sha256);
            await insertItemMessageFileEvent(
              tx,
              who.organizationId,
              "placing",
              { messageId, sha256: received.sha256, size: received.size },
              who.actor,
              undefined,
              untouchable(touched),
            );
            return { ok: true, value: true };
          },
        );
        if (!intent.ok) return intent;
        const prior = await store.inspect(received).catch(() => undefined);
        const taken = await run(
          "receiveItemMessageWithFile",
          context,
          async (tx, who): Promise<ServiceResult<ItemMessageTaken>> => {
            if (received.organizationId !== who.organizationId) return wrongOrganization();
            const message = await take(
              tx,
              who,
              siteId,
              recordId,
              checked.value,
              sealNonce,
              how,
              messageId,
            );
            if (!message.ok) return message;
            await lockOrganizationFiles(tx, who.organizationId);
            const back = await store.restoreFromTrash(who.organizationId, received.sha256);
            if (back !== "none") {
              await insertSystemEvent(tx, {
                actorId: null,
                kind: "files_restored",
                files: 1,
                bytes: received.size,
              });
            }
            if (!(await organizationHasContent(tx, who.organizationId, received.sha256))) {
              const used = await organizationFileBytes(tx, who.organizationId);
              if (used + received.size > store.maxOrganizationBytes) return QUOTA();
            }
            const kept = await insertItemMessageFile(tx, who.organizationId, {
              messageId,
              sha256: received.sha256,
              size: received.size,
              mediaType,
              originalName: name,
            });
            if (scanning) await queueScan(tx, who.organizationId, received.sha256);
            await store.place(received, prior);
            const touched = await store.touch(who.organizationId, received.sha256);
            await insertItemMessageFileEvent(
              tx,
              who.organizationId,
              "attached",
              kept,
              who.actor,
              undefined,
              untouchable(touched),
            );
            return message;
          },
        );
        if (taken.ok) scans?.kick();
        return taken;
      } finally {
        await store?.discard(received).catch(() => undefined);
      }
    },

    async itemMessageFileContent(context, siteId, messageId) {
      if (store === undefined) return NO_STORE();
      const found = await run(
        "itemMessageFileContent",
        context,
        async (tx, who): Promise<ServiceResult<{ file: ItemMessageFile; org: OrganizationId }>> => {
          const site = await reach(tx, who, siteId, "read");
          if (!site.ok) return site;
          const row = await readItemMessage(tx, who.organizationId, site.siteId, String(messageId));
          if (row === undefined) return UNKNOWN_MESSAGE();
          const file = (await readItemMessageFiles(tx, who.organizationId, [row.id])).get(row.id);
          if (file === undefined) return UNKNOWN_FILE();
          const shown = shownScanState(
            scanning,
            await scanState(tx, who.organizationId, file.sha256),
            scanning ? { bytes: file.size, scanLimit: scans.maxBytes } : undefined,
          );
          if (shown === "infected") {
            return refusal(
              ["messageId"],
              "quarantined",
              "A virus was found in this file. It is quarantined.",
            );
          }
          if (shown === "pending") {
            return refusal(["messageId"], "scan_pending", "The file is being scanned for viruses.");
          }
          if (shown === "failed") {
            return refusal(
              ["messageId"],
              "scan_failed",
              "The file couldn't be scanned for viruses yet.",
            );
          }
          return { ok: true, value: { file, org: who.organizationId } };
        },
      );
      if (!found.ok) return found;
      const open = await store.openContent(
        found.value.org,
        found.value.file.sha256,
        found.value.file.size,
      );
      if (open === undefined) {
        return refusal(["files"], "internal_error", "The file's stored copy can't be read.");
      }
      return { ok: true, value: Object.freeze({ file: found.value.file, open }) };
    },

    listItemMessages(context, siteId, options) {
      return run("listItemMessages", context, async (tx, who) => {
        const site = await reach(tx, who, siteId, "read");
        if (!site.ok) return site;
        const asked = listAsked(options);
        if (!asked.ok) return asked;
        return {
          ok: true,
          value: await listed(tx, who.organizationId, site.siteId, asked.value),
        };
      });
    },

    visitorMessages(context, options) {
      return run("visitorMessages", context, async (tx, who) => {
        const access = await readAccess(tx, who.organizationId, who.actor);
        if (!access.ok) return access;
        const { junk, find } = { junk: own(options, "junk"), find: own(options, "find") };
        const asked = listAsked(options);
        if (!asked.ok) return asked;
        if (find !== undefined && (typeof find !== "string" || find.length > 200)) {
          return refusal(["find"], "invalid_find", "Look for at most 200 characters.");
        }
        const wholly = await wholeSites(tx, who.organizationId, access.value, "site.settings");
        const managed = (
          wholly === "all" ? await organizationSiteIds(tx, who.organizationId) : wholly
        ) as readonly SiteId[];
        const chosen = (await itemMessageReaderSites(tx, who.organizationId, access.userId)).filter(
          (s) => access.value.grants.some((g) => g.siteId === null || g.siteId === s),
        );
        const sites = [...new Set([...managed, ...chosen])];
        const list = await listed(tx, who.organizationId, sites, {
          ...asked.value,
          junk: junk === true,
          ...(typeof find === "string" ? { find: find.trim() } : {}),
        });
        const counted = await countItemMessageBoxes(tx, who.organizationId, sites);
        return {
          ok: true,
          value: Object.freeze({
            ...list,
            ...counted,
            sites: sites.map((siteId) => ({ siteId, manage: managed.includes(siteId) })),
          }),
        };
      });
    },

    readItemMessage(context, siteId, messageId) {
      return run("readItemMessage", context, async (tx, who) => {
        const site = await reach(tx, who, siteId, "read");
        if (!site.ok) return site;
        const row = await readItemMessage(tx, who.organizationId, site.siteId, String(messageId));
        if (row === undefined) return UNKNOWN_MESSAGE();
        return { ok: true, value: await opened(tx, who.organizationId, row) };
      });
    },

    async replyToItemMessage(context, siteId, messageId, input, send) {
      const checked = validateItemMessageReply(own(input, "body"));
      if (!checked.ok) return { ok: false, issues: checked.issues };
      const id = String(messageId);
      const ready = await run(
        "itemMessageReply",
        context,
        async (tx, who): Promise<ServiceResult<ItemMessageReplyMail>> => {
          const site = await reach(tx, who, siteId, "read");
          if (!site.ok) return site;
          const row = await readItemMessage(tx, who.organizationId, site.siteId, id);
          if (row === undefined) return UNKNOWN_MESSAGE();
          if (row.junk !== null) return IN_JUNK();
          const from = await itemMessageReplier(tx, site.userId);
          if (from === undefined) return UNKNOWN_SITE();
          return {
            ok: true,
            value: Object.freeze({
              email: row.senderEmail,
              replyTo: from.email,
              staffName: from.name,
              siteName: (await readSite(tx, who.organizationId, site.siteId))?.name ?? "",
              itemTitle: row.recordTitle,
              body: checked.value,
              wrote: row.message,
              language: row.language,
            }),
          };
        },
      );
      if (!ready.ok) return ready;
      // Outside a transaction: one tried again would send it twice.
      await send(ready.value);
      return run("replyToItemMessage", context, async (tx, who) => {
        const site = await reach(tx, who, siteId, "read");
        if (!site.ok) return site;
        const row = await readItemMessage(tx, who.organizationId, site.siteId, id, { lock: true });
        if (row === undefined) return UNKNOWN_MESSAGE();
        await insertItemMessageReply(tx, who.organizationId, id, site.userId, checked.value);
        const answered = await updateItemMessage(
          tx,
          who.organizationId,
          site.siteId,
          id,
          { state: "answered" },
          site.userId,
        );
        if (answered === undefined) return UNKNOWN_MESSAGE();
        return { ok: true, value: await opened(tx, who.organizationId, answered) };
      });
    },

    updateItemMessage(context, siteId, messageId, change) {
      return run("updateItemMessage", context, async (tx, who) => {
        const site = await reach(tx, who, siteId, "read");
        if (!site.ok) return site;
        if (typeof change !== "object" || change === null || Array.isArray(change)) {
          return refusal([], "invalid_change", "A change is { state?, note?, junk? }.");
        }
        const keys = Object.keys(change);
        if (keys.length === 0 || keys.some((k) => !["state", "note", "junk"].includes(k))) {
          return refusal([], "invalid_change", "A change is { state?, note?, junk? }.");
        }
        const state = own(change, "state");
        if (state !== undefined && !isItemMessageState(state)) {
          return refusal(["state"], "invalid_state", "A message is new, read, answered or closed.");
        }
        const junk = own(change, "junk");
        if (junk !== undefined && typeof junk !== "boolean") {
          return refusal(["junk"], "invalid_change", "A message is in Junk or it isn't.");
        }
        let note: string | null | undefined;
        if (keys.includes("note")) {
          const checked = validateItemMessageNote(own(change, "note"));
          if (!checked.ok) return { ok: false, issues: checked.issues };
          note = checked.value;
        }
        const id = String(messageId);
        const row = await readItemMessage(tx, who.organizationId, site.siteId, id, { lock: true });
        if (row === undefined) return UNKNOWN_MESSAGE();
        if (junk !== undefined && junk !== (row.junk !== null)) {
          await setItemMessageJunk(tx, who.organizationId, site.siteId, id, junk, site.userId);
        }
        const changed = await updateItemMessage(
          tx,
          who.organizationId,
          site.siteId,
          id,
          {
            ...(state === undefined ? {} : { state }),
            ...(note === undefined ? {} : { note }),
          },
          site.userId,
        );
        if (changed === undefined) return UNKNOWN_MESSAGE();
        return { ok: true, value: await viewOne(tx, who.organizationId, changed) };
      });
    },

    deleteItemMessage(context, siteId, messageId) {
      return run("deleteItemMessage", context, async (tx, who) => {
        const site = await reach(tx, who, siteId, "manage");
        if (!site.ok) return site;
        // Its file goes with it (T-196c2): the removal logged, so the purge can free the copy.
        await lockOrganizationFiles(tx, who.organizationId);
        const file = (await readItemMessageFiles(tx, who.organizationId, [String(messageId)])).get(
          String(messageId),
        );
        const gone = await deleteItemMessage(
          tx,
          who.organizationId,
          site.siteId,
          String(messageId),
        );
        if (!gone) return UNKNOWN_MESSAGE();
        if (file !== undefined) {
          const stamp = await store?.copyStamp(who.organizationId, file.sha256);
          const mtime = stamp !== undefined && stamp.mtimeNs >= 0n ? stamp.mtimeNs : undefined;
          await insertItemMessageFileEvent(
            tx,
            who.organizationId,
            "removed",
            file,
            who.actor,
            mtime,
          );
        }
        return { ok: true, value: null };
      });
    },

    itemMessageCount(context, recordId) {
      return run("itemMessageCount", context, async (tx, who) => {
        const access = await readAccess(tx, who.organizationId, who.actor);
        if (!access.ok) return access;
        if (!isRecordId(recordId)) {
          return refusal(["recordId"], "invalid_record", "This isn't a record's ID.");
        }
        const managedSites = await wholeSites(
          tx,
          who.organizationId,
          access.value,
          "site.settings",
        );
        let sites: "all" | readonly string[] = managedSites;
        if (managedSites !== "all") {
          // And the sites the person was chosen to read, while they hold a role there.
          const chosen = (
            await itemMessageReaderSites(tx, who.organizationId, access.userId)
          ).filter((s) => access.value.grants.some((g) => g.siteId === null || g.siteId === s));
          sites = [...new Set([...managedSites, ...chosen])];
        }
        const counted = await countItemMessagesOfRecord(tx, who.organizationId, recordId, sites);
        return { ok: true, value: Object.freeze(counted) };
      });
    },

    itemMessageAccess(context, siteId) {
      return run("itemMessageAccess", context, async (tx, who) => {
        const access = await readAccess(tx, who.organizationId, who.actor);
        if (!access.ok) return access;
        if (!isSiteId(siteId) || !(await siteOfOrganization(tx, who.organizationId, siteId))) {
          return UNKNOWN_SITE();
        }
        const manage = permits(access.value, "site.settings", { on: "site", siteId });
        const read = manage || (await chosenReader(tx, who.organizationId, access, siteId));
        return { ok: true, value: Object.freeze({ read, manage }) };
      });
    },

    listItemMessageReaders(context, siteId) {
      return run("listItemMessageReaders", context, async (tx, who) => {
        const site = await reach(tx, who, siteId, "manage");
        if (!site.ok) return site;
        return { ok: true, value: await readersOf(tx, who.organizationId, site.siteId) };
      });
    },

    addItemMessageReader(context, siteId, userId) {
      return run("addItemMessageReader", context, async (tx, who) => {
        const site = await reach(tx, who, siteId, "manage");
        if (!site.ok) return site;
        const candidates = await itemMessageReaderCandidates(tx, who.organizationId, site.siteId);
        if (!isUserId(userId) || !candidates.some((c) => c.userId === userId)) {
          return refusal(
            ["userId"],
            "not_on_site",
            "Only someone with a role on this site can be chosen to read its messages.",
          );
        }
        await addItemMessageReader(tx, who.organizationId, site.siteId, userId, site.userId);
        return { ok: true, value: await readersOf(tx, who.organizationId, site.siteId) };
      });
    },

    itemMessageAlertSetting(context, siteId) {
      return run("itemMessageAlertSetting", context, async (tx, who) => {
        const site = await reach(tx, who, siteId, "manage");
        if (!site.ok) return site;
        return {
          ok: true,
          value: await readItemMessageAlertSetting(tx, who.organizationId, site.siteId),
        };
      });
    },

    setItemMessageAlertSetting(context, siteId, change) {
      return run("setItemMessageAlertSetting", context, async (tx, who) => {
        const site = await reach(tx, who, siteId, "manage");
        if (!site.ok) return site;
        const emailManagers = own(change, "emailManagers");
        if (
          typeof change !== "object" ||
          change === null ||
          Object.keys(change).some((k) => k !== "emailManagers") ||
          typeof emailManagers !== "boolean"
        ) {
          return refusal(["emailManagers"], "invalid_change", "A change is { emailManagers }.");
        }
        return {
          ok: true,
          value: await saveItemMessageAlertSetting(
            tx,
            who.organizationId,
            site.siteId,
            emailManagers,
            site.userId,
          ),
        };
      });
    },

    removeItemMessageReader(context, siteId, userId) {
      return run("removeItemMessageReader", context, async (tx, who) => {
        const site = await reach(tx, who, siteId, "manage");
        if (!site.ok) return site;
        if (!isUserId(userId)) {
          return refusal(["userId"], "unknown_reader", "This person isn't a chosen reader here.");
        }
        if (!(await removeItemMessageReader(tx, who.organizationId, site.siteId, userId))) {
          return refusal(["userId"], "unknown_reader", "This person isn't a chosen reader here.");
        }
        return { ok: true, value: await readersOf(tx, who.organizationId, site.siteId) };
      });
    },
  };
}
