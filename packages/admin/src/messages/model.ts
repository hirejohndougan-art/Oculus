/** Messages between the people who sign in (S-3300): what the server sends. */
import type { ItemMessage } from "../itemmessages/model";
import { t } from "../i18n";

export interface Someone {
  readonly userId: string;
  readonly displayName: string;
  readonly photo: string | null;
  readonly readThrough: number;
}
export interface Conversation {
  readonly id: string;
  readonly name: string;
  readonly people: readonly Someone[];
  readonly lastAt: string;
  readonly last: {
    readonly author: string;
    readonly body: string;
    readonly attached: number;
  } | null;
  readonly unread: number;
}
export interface Message {
  readonly seq: number;
  readonly author: string;
  readonly body: string;
  readonly records: readonly { readonly recordId: string; readonly siteId: string | null }[];
  readonly files: readonly { readonly id: string; readonly name: string; readonly size: number }[];
  readonly sentAt: string;
}
export interface Inbox {
  readonly conversations: readonly Conversation[];
  readonly mail: { readonly messages: boolean; readonly tickets: boolean };
}
export interface Opened {
  readonly conversation: Conversation & { readonly open: boolean };
  readonly messages: readonly Message[];
  readonly more: boolean;
}

export const MESSAGES = "/api/staff-messages";
export const INBOX_KEY = ["staff-messages"] as const;
export const conversationKey = (id: string) => [...INBOX_KEY, "one", id] as const;
/** How often an open page asks for what is new. */
export const ASK_EVERY_MS = 20_000;

/** The others in a conversation; oneself alone when nobody else is left. */
export function others(c: Conversation, me: string): readonly Someone[] {
  const found = c.people.filter((p) => p.userId !== me);
  return found.length === 0 ? c.people : found;
}

/** A group's name, or the others' names. */
export const nameOf = (c: Conversation, me: string): string =>
  c.name === ""
    ? others(c, me)
        .map((p) => p.displayName)
        .join(", ")
    : c.name;

const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name;

/** "You: …", or in a group who said it. */
export function lastWords(c: Conversation, me: string): string {
  if (c.last === null) return "";
  const said =
    c.last.body === "" ? t("messages.attached", { count: c.last.attached }) : c.last.body;
  if (c.last.author === me) return t("messages.said", { name: t("messages.you"), said });
  if (c.people.length <= 2) return said;
  const author = c.people.find((p) => p.userId === c.last?.author);
  return t("messages.said", { name: firstName(author?.displayName ?? ""), said });
}

/** "120 KB". */
export function sizeText(bytes: number): string {
  return bytes < 1024 * 1024
    ? t("messages.kb", { size: Math.max(1, Math.round(bytes / 1024)) })
    : t("messages.mb", { size: (bytes / 1024 / 1024).toFixed(1) });
}

/** What visitors sent about items, on every site the person reads (S-3360). */
export interface VisitorInbox {
  readonly sites: readonly { readonly siteId: string; readonly manage: boolean }[];
  readonly messages: readonly ItemMessage[];
  readonly next: {
    readonly urgent: boolean;
    readonly receivedAt: string;
    readonly id: string;
  } | null;
  readonly unread: number;
  readonly junk: number;
  readonly urgentJunk: number;
  /** Whether a reply can be emailed. */
  readonly mail: boolean;
}
export interface VisitorMessage extends ItemMessage {
  readonly replies: readonly {
    readonly id: string;
    readonly author: string;
    readonly body: string;
    readonly sentAt: string;
  }[];
}
export const VISITOR_MESSAGES = "/api/item-messages";
export const VISITORS_KEY = ["visitor-messages"] as const;
export const visitorMessagePath = (siteId: string, id: string): string =>
  `/api/sites/${encodeURIComponent(siteId)}/item-messages/${encodeURIComponent(id)}`;
