/**
 * Messages from the public about an item (T-196a, D-474's T-196 bullets;
 * core: `@oculus/core/item-messages`; storage: migration 0482).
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
 * - **Reading, marking, noting and deleting** are for the site's managers
 *   and system managers (`site.settings` on the site, as Public
 *   submissions, D-173): a site out of reach answers as a missing one.
 *   Urgent messages (harmful content, privacy or takedown) come first.
 *   A sender's contact details are shown only here, never anywhere public.
 * - **A record's count** (`itemMessageCount`) is over the sites the reader
 *   manages, for the record page.
 *
 * Nothing a visitor sends changes a record by itself.
 */
import { isRecordId, isSiteId, issue, permits } from "@oculus/core";
import type { Access, OrganizationId, RecordId, SiteId, UserId } from "@oculus/core";
import {
  PUBLIC_ITEM_MESSAGE_ACTOR,
  isItemMessageKind,
  isItemMessageState,
  itemMessageUrgent,
  validateItemMessage,
  validateItemMessageNote,
  type ItemMessageKind,
  type ItemMessageState,
} from "@oculus/core/item-messages";
import { siteOfOrganization, spendFormSeal, type Queryable } from "@oculus/db";
import {
  countItemMessagesOfRecord,
  countRecentItemMessages,
  deleteItemMessage,
  insertItemMessage,
  itemMessageRecordTitle,
  listItemMessages,
  lockSiteItemMessages,
  readItemMessage,
  recordPublicOnSite,
  updateItemMessage,
  type ItemMessageCursor,
  type StoredItemMessage,
} from "@oculus/db/on-demand";
import { readAccess, wholeSites } from "./access.js";
import { own, type Runner } from "./admin.js";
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
}

export interface ItemMessageList {
  readonly messages: readonly ItemMessageView[];
  /** Pass as `before` for the next ones; `null` when there are no more. */
  readonly next: ItemMessageCursor | null;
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
  ): Promise<ServiceResult<{ readonly id: string; readonly receivedAt: string }>>;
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
  readItemMessage(
    context: unknown,
    siteId: unknown,
    messageId: unknown,
  ): Promise<ServiceResult<ItemMessageView>>;
  /** `{ state?, note? }`: marks it new, read, answered or closed, and/or sets the note. */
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
  /** A record's messages on the sites the reader manages: all, and those still new. */
  itemMessageCount(
    context: unknown,
    recordId: unknown,
  ): Promise<ServiceResult<{ readonly all: number; readonly unread: number }>>;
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

function view(row: StoredItemMessage): ItemMessageView {
  return Object.freeze({ ...row });
}

/** A listing's time as the store gives it (UTC, microseconds), or `undefined`. */
function cursorTime(value: unknown): string | undefined {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(value)) {
    return undefined;
  }
  return Number.isFinite(Date.parse(value)) ? value : undefined;
}

export function itemMessageOperations(run: Runner, clock: () => Date): ItemMessageOperations {
  /** The site, if it is the organization's and the person may manage it. */
  async function managed(
    tx: Queryable,
    who: { organizationId: OrganizationId; actor: string },
    siteId: unknown,
  ): Promise<{ ok: true; siteId: SiteId; access: Access; userId: UserId } | ServiceRefusal> {
    const access = await readAccess(tx, who.organizationId, who.actor);
    if (!access.ok) return access;
    if (!isSiteId(siteId) || !(await siteOfOrganization(tx, who.organizationId, siteId))) {
      return UNKNOWN_SITE();
    }
    // One the person can't manage answers like a missing one.
    if (!permits(access.value, "site.settings", { on: "site", siteId })) return UNKNOWN_SITE();
    return { ok: true, siteId, access: access.value, userId: access.userId };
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

    receiveItemMessage(context, siteId, recordId, message, sealNonce) {
      return run("receiveItemMessage", context, async (tx, who) => {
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
        const taken = await insertItemMessage(tx, who.organizationId, {
          siteId: item.siteId,
          recordId: item.recordId,
          message: checked.value,
          urgent: itemMessageUrgent(checked.value.kind),
        });
        return { ok: true, value: taken };
      });
    },

    listItemMessages(context, siteId, options) {
      return run("listItemMessages", context, async (tx, who) => {
        const site = await managed(tx, who, siteId);
        if (!site.ok) return site;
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
        const rows = await listItemMessages(tx, who.organizationId, site.siteId, {
          ...(state === undefined ? {} : { state }),
          ...(kind === undefined ? {} : { kind }),
          ...(recordId === undefined ? {} : { recordId }),
          ...(cursor === undefined ? {} : { before: cursor }),
          limit: limit + 1,
        });
        const shown = rows.slice(0, limit);
        const last = shown.at(-1);
        return {
          ok: true,
          value: Object.freeze({
            messages: Object.freeze(shown.map(view)),
            next:
              rows.length > limit && last !== undefined
                ? Object.freeze({ urgent: last.urgent, receivedAt: last.receivedAt, id: last.id })
                : null,
          }),
        };
      });
    },

    readItemMessage(context, siteId, messageId) {
      return run("readItemMessage", context, async (tx, who) => {
        const site = await managed(tx, who, siteId);
        if (!site.ok) return site;
        const row = await readItemMessage(tx, who.organizationId, site.siteId, String(messageId));
        if (row === undefined) return UNKNOWN_MESSAGE();
        return { ok: true, value: view(row) };
      });
    },

    updateItemMessage(context, siteId, messageId, change) {
      return run("updateItemMessage", context, async (tx, who) => {
        const site = await managed(tx, who, siteId);
        if (!site.ok) return site;
        if (typeof change !== "object" || change === null || Array.isArray(change)) {
          return refusal([], "invalid_change", "A change is { state?, note? }.");
        }
        const keys = Object.keys(change);
        if (keys.length === 0 || keys.some((k) => k !== "state" && k !== "note")) {
          return refusal([], "invalid_change", "A change is { state?, note? }.");
        }
        const state = own(change, "state");
        if (state !== undefined && !isItemMessageState(state)) {
          return refusal(["state"], "invalid_state", "A message is new, read, answered or closed.");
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
        return { ok: true, value: view(changed) };
      });
    },

    deleteItemMessage(context, siteId, messageId) {
      return run("deleteItemMessage", context, async (tx, who) => {
        const site = await managed(tx, who, siteId);
        if (!site.ok) return site;
        const gone = await deleteItemMessage(
          tx,
          who.organizationId,
          site.siteId,
          String(messageId),
        );
        if (!gone) return UNKNOWN_MESSAGE();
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
        const sites = await wholeSites(tx, who.organizationId, access.value, "site.settings");
        const counted = await countItemMessagesOfRecord(tx, who.organizationId, recordId, sites);
        return { ok: true, value: Object.freeze(counted) };
      });
    },
  };
}
