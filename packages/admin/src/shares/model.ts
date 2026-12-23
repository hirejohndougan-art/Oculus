/**
 * Sharing items between sites in the admin (T-041e, D-094): the shapes the
 * share routes answer with, and plain words for them. A shared item's view
 * is what its home organization's public site shows, never more: the fields
 * its home Dublin Core mapping publishes, with its home template's labels
 * (S-036a). Lists come a page at a time (`SHARE_PAGE`).
 */

/** The most shares one list page holds (the server's `MAX_SHARE_PAGE`). */
import { t } from "../i18n";
export const SHARE_PAGE = 50;

export type ShareState =
  "offered" | "accepted" | "declined" | "withdrawn" | "removed" | "deleted" | "moved";

export const SHARE_STATE_LABELS: Readonly<Record<ShareState, string>> = {
  get offered() {
    return t("admin.shares.model.offered_waiting_for_an_answer");
  },
  get accepted() {
    return t("admin.shares.model.shared");
  },
  get declined() {
    return t("admin.shares.model.declined");
  },
  get withdrawn() {
    return t("admin.shares.model.withdrawn");
  },
  get removed() {
    return t("admin.shares.model.removed_by_the_other_site");
  },
  get deleted() {
    return t("admin.shares.model.ended_the_item_was_deleted");
  },
  get moved() {
    return t("admin.shares.model.ended_the_item_moved_to_that");
  },
};

export interface ShareSummary {
  readonly id: string;
  readonly state: ShareState;
  readonly recordId: string;
  readonly targetOrganizationId: string;
  readonly targetSiteId: string;
  readonly offeredAt: string;
  readonly decidedAt: string | null;
  readonly endedAt: string | null;
}

export interface SharedItemView {
  readonly title: string;
  readonly kind: string;
  readonly fields: Readonly<Record<string, unknown>>;
  /** Each field's label in its home template. */
  readonly labels?: Readonly<Record<string, string>>;
  readonly homeSite: string | null;
  readonly homeOrganization: string;
}

export interface IncomingShare extends ShareSummary {
  /** `null` (in the site manager's list only) while the public can't see the item. */
  readonly item: SharedItemView | null;
}

/** A shared item's title, or words for one the public can't see right now. */
export function itemTitle(share: IncomingShare): string {
  return share.item?.title ?? t("admin.shares.model.an_item_not_shown_to_the");
}

/** A field's name: its home template's label, else made readable from its key. */
export function viewLabel(item: SharedItemView, key: string): string {
  const label =
    item.labels !== undefined && Object.hasOwn(item.labels, key) ? item.labels[key] : undefined;
  return typeof label === "string" && label !== "" ? label : fieldLabel(key);
}

/** A share that can still be ended: offered or accepted. */
export function isLive(state: ShareState): boolean {
  return state === "offered" || state === "accepted";
}

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** A well-formed ID (a share's, a site's or an organization's), lower case. */
export function isId(value: unknown): value is string {
  return typeof value === "string" && ID.test(value);
}

/** An ID as typed or pasted: trimmed and lower-cased. */
export function cleanId(text: string): string {
  return text.trim().toLowerCase();
}

/** "date_made" or "dateMade" → "Date made". */
export function fieldLabel(key: string): string {
  const words = key
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .trim()
    .toLowerCase();
  return words === "" ? key : words.charAt(0).toUpperCase() + words.slice(1);
}

/** Where a shared item comes from, in words. */
export function homeText(item: SharedItemView): string {
  return item.homeSite === null
    ? item.homeOrganization
    : `${item.homeSite}, ${item.homeOrganization}`;
}
