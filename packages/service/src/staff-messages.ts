/**
 * Messages between the people who sign in (S-3300, D-1501; core:
 * `@oculus/core/staff-messages`; db: staff-messages.ts). Loaded on first use.
 *
 * Only the people a conversation was started with read it: a system manager
 * who isn't one of them is told there is no such conversation, as anyone is.
 * One is sent to people who sign in here now; someone turned off since stays
 * named in it, and nobody can write to them alone. What was sent is never
 * changed. An item is sent as its ID: whoever opens it needs their own right
 * to, and its title is asked for as them (`recordTitles`).
 */
import { isUserId, issue, type OrganizationId, type UserId } from "@oculus/core";
import {
  MAX_STAFF_CONVERSATION,
  MAX_STAFF_FILE_BYTES,
  checkConversationName,
  checkStaffWords,
  isStaffFileId,
  type StaffWords,
} from "@oculus/core/staff-messages";
import type { Queryable } from "@oculus/db";
import {
  insertStaffFile,
  insertStaffMessage,
  listConversations,
  listStaffDirectory,
  markConversationRead,
  openConversation,
  readMessages,
  readStaffFile,
  readStaffMailChoices,
  saveStaffMailChoices,
  unreadStaffMessages,
  useStaffFiles,
  type ConversationRow,
  type MessageRow,
  type StaffMailChoices,
} from "@oculus/db/on-demand";
import { hasOnly, own, type Runner } from "./admin.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";
import { signedIn } from "./staff-directory.js";

/** The most files one person may have added and not sent. */
const MAX_WAITING_FILES = 20;

export interface StaffConversation extends ConversationRow {
  /** Whether anyone else in it still signs in here, so a message reaches someone. */
  readonly open: boolean;
}

export interface StaffConversationRead {
  readonly conversation: StaffConversation;
  readonly messages: readonly MessageRow[];
  readonly more: boolean;
}

export interface StaffMessageOperations {
  /** Theirs, newest first, and what they are emailed about; `find` looks in names and words. */
  staffConversations(
    context: unknown,
    find?: unknown,
  ): Promise<
    ServiceResult<{
      readonly conversations: readonly ConversationRow[];
      readonly mail: StaffMailChoices;
    }>
  >;
  staffConversation(
    context: unknown,
    id: unknown,
    before?: unknown,
  ): Promise<ServiceResult<StaffConversationRead>>;
  /** `{ to, name?, body, records?, files? }`: to one person, their one conversation; to several, a new group. */
  startStaffConversation(
    context: unknown,
    input: unknown,
  ): Promise<ServiceResult<{ readonly id: string }>>;
  /** `{ body, records?, files? }`. */
  sendStaffMessage(
    context: unknown,
    id: unknown,
    input: unknown,
  ): Promise<ServiceResult<{ readonly seq: number }>>;
  readStaffConversation(
    context: unknown,
    id: unknown,
    through: unknown,
  ): Promise<ServiceResult<null>>;
  unreadStaffMessages(context: unknown): Promise<ServiceResult<number>>;
  chooseStaffMail(context: unknown, choices: unknown): Promise<ServiceResult<StaffMailChoices>>;
  /** Keeps a file to send; its ID. */
  addStaffFile(
    context: unknown,
    file: { readonly name: string; readonly bytes: Uint8Array },
  ): Promise<ServiceResult<{ readonly id: string }>>;
  staffFile(
    context: unknown,
    id: unknown,
  ): Promise<ServiceResult<{ readonly name: string; readonly bytes: Uint8Array }>>;
}

function refusal(path: (string | number)[], code: string, message: string): ServiceRefusal {
  return { ok: false, issues: [issue(path, code, message)] };
}
const UNKNOWN = () =>
  refusal(["conversationId"], "unknown_conversation", "There is no such conversation.");

/** What was attached is theirs and unsent, or nothing is sent. */
export async function takeFiles(
  tx: Queryable,
  org: OrganizationId,
  userId: UserId,
  words: Pick<StaffWords, "files">,
): Promise<ServiceRefusal | undefined> {
  const taken = await useStaffFiles(tx, org, userId, words.files);
  return taken === words.files.length
    ? undefined
    : refusal(["files"], "unknown_file", "A file is no longer there. Add it again.");
}

export function staffMessageOperations(run: Runner): StaffMessageOperations {
  /** The conversation, when this person is in it. */
  async function theirs(
    tx: Queryable,
    org: OrganizationId,
    userId: UserId,
    id: unknown,
  ): Promise<StaffConversation | undefined> {
    if (!isStaffFileId(id)) return undefined;
    const [row] = await listConversations(tx, org, userId, { id });
    if (row === undefined) return undefined;
    let open = false;
    for (const p of row.people) {
      if (p.userId === userId) continue;
      open ||= (await listStaffDirectory(tx, org, { userId: p.userId })).people.length > 0;
      if (open) break;
    }
    return { ...row, open };
  }

  return {
    staffConversations(context, find) {
      return run("staffConversations", context, async (tx, who) => {
        const me = await signedIn(tx, who);
        if (!me.ok) return me;
        const words = typeof find === "string" ? find.trim().slice(0, 200) : "";
        return {
          ok: true,
          value: Object.freeze({
            conversations: await listConversations(
              tx,
              who.organizationId,
              me.userId,
              words === "" ? {} : { find: words },
            ),
            mail: await readStaffMailChoices(tx, who.organizationId, me.userId),
          }),
        };
      });
    },

    staffConversation(context, id, before) {
      return run("staffConversation", context, async (tx, who) => {
        const me = await signedIn(tx, who);
        if (!me.ok) return me;
        const conversation = await theirs(tx, who.organizationId, me.userId, id);
        if (conversation === undefined) return UNKNOWN();
        if (before !== undefined && !(Number.isSafeInteger(before) && Number(before) > 0)) {
          return refusal(["before"], "invalid_request", "Not a message's number.");
        }
        const { messages, more } = await readMessages(
          tx,
          who.organizationId,
          conversation.id,
          before === undefined ? null : Math.min(Number(before), 2_000_000_000),
        );
        return { ok: true, value: Object.freeze({ conversation, messages, more }) };
      });
    },

    startStaffConversation(context, input) {
      return run("startStaffConversation", context, async (tx, who) => {
        const org = who.organizationId;
        const me = await signedIn(tx, who);
        if (!me.ok) return me;
        if (!hasOnly(input, ["to", "name", "body", "records", "files"])) {
          return refusal([], "invalid_request", "Send who it is to and what to say.");
        }
        const to = own(input, "to");
        const name = checkConversationName(own(input, "name"));
        const words = checkStaffWords({
          body: own(input, "body"),
          records: own(input, "records") ?? [],
          files: own(input, "files") ?? [],
        });
        if (!Array.isArray(to) || to.length === 0 || !to.every(isUserId)) {
          return refusal(["to"], "nobody", "Choose who it is to.");
        }
        const others = [...new Set(to)].filter((id) => id !== me.userId);
        if (others.length === 0) {
          return refusal(["to"], "nobody", "Choose someone other than yourself.");
        }
        if (others.length >= MAX_STAFF_CONVERSATION) {
          return refusal(
            ["to"],
            "too_many",
            `A conversation has at most ${String(MAX_STAFF_CONVERSATION)} people.`,
          );
        }
        if (!name.ok) return name;
        if (!words.ok) return words;
        const here = new Set((await listStaffDirectory(tx, org)).people.map((p) => p.userId));
        if (!others.every((id) => here.has(id))) {
          return refusal(["to"], "unknown_person", "Someone chosen no longer signs in here.");
        }
        const missing = await takeFiles(tx, org, me.userId, words.value);
        if (missing !== undefined) return missing;
        const id = await openConversation(tx, org, [me.userId, ...others], name.value, me.userId);
        await insertStaffMessage(tx, org, id, me.userId, words.value);
        return { ok: true, value: Object.freeze({ id }) };
      });
    },

    sendStaffMessage(context, id, input) {
      return run("sendStaffMessage", context, async (tx, who) => {
        const org = who.organizationId;
        const me = await signedIn(tx, who);
        if (!me.ok) return me;
        const conversation = await theirs(tx, org, me.userId, id);
        if (conversation === undefined) return UNKNOWN();
        if (!conversation.open) {
          return refusal([], "nobody_there", "Nobody else in this conversation signs in now.");
        }
        const words = checkStaffWords(input);
        if (!words.ok) return words;
        const missing = await takeFiles(tx, org, me.userId, words.value);
        if (missing !== undefined) return missing;
        const seq = await insertStaffMessage(tx, org, conversation.id, me.userId, words.value);
        return { ok: true, value: Object.freeze({ seq }) };
      });
    },

    readStaffConversation(context, id, through) {
      return run("readStaffConversation", context, async (tx, who) => {
        const me = await signedIn(tx, who);
        if (!me.ok) return me;
        if (!isStaffFileId(id)) return UNKNOWN();
        if (!Number.isSafeInteger(through) || Number(through) < 0 || Number(through) > 2e9) {
          return refusal(["through"], "invalid_request", "Not a message's number.");
        }
        await markConversationRead(tx, who.organizationId, id, me.userId, Number(through));
        return { ok: true, value: null };
      });
    },

    unreadStaffMessages(context) {
      return run("unreadStaffMessages", context, async (tx, who) => {
        const me = await signedIn(tx, who);
        if (!me.ok) return me;
        return { ok: true, value: await unreadStaffMessages(tx, who.organizationId, me.userId) };
      });
    },

    chooseStaffMail(context, choices) {
      return run("chooseStaffMail", context, async (tx, who) => {
        const me = await signedIn(tx, who);
        if (!me.ok) return me;
        const was = await readStaffMailChoices(tx, who.organizationId, me.userId);
        const messages = own(choices, "messages") ?? was.messages;
        const tickets = own(choices, "tickets") ?? was.tickets;
        if (
          !hasOnly(choices, ["messages", "tickets"]) ||
          typeof messages !== "boolean" ||
          typeof tickets !== "boolean"
        ) {
          return refusal([], "invalid_request", "Send messages and tickets: true or false.");
        }
        const chosen = Object.freeze({ messages, tickets });
        await saveStaffMailChoices(tx, who.organizationId, me.userId, chosen);
        return { ok: true, value: chosen };
      });
    },

    addStaffFile(context, file) {
      return run("addStaffFile", context, async (tx, who) => {
        const me = await signedIn(tx, who);
        if (!me.ok) return me;
        if (file.bytes.byteLength === 0 || file.bytes.byteLength > MAX_STAFF_FILE_BYTES) {
          return refusal(["file"], "too_large", "A file is at most 5 MB, and not empty.");
        }
        const name = Array.from(file.name.replace(/[\p{Cc}\p{Cf}\u2028\u2029/\\]/gu, "").trim())
          .slice(-200)
          .join("");
        const id = await insertStaffFile(
          tx,
          who.organizationId,
          me.userId,
          { name: name === "" ? "file" : name, bytes: file.bytes },
          MAX_WAITING_FILES,
        );
        return id === undefined
          ? refusal(["file"], "too_many", "Too many files wait to be sent. Send some first.")
          : { ok: true, value: Object.freeze({ id }) };
      });
    },

    staffFile(context, id) {
      return run("staffFile", context, async (tx, who) => {
        const me = await signedIn(tx, who);
        if (!me.ok) return me;
        const file = isStaffFileId(id)
          ? await readStaffFile(tx, who.organizationId, me.userId, id)
          : undefined;
        return file === undefined
          ? refusal(["fileId"], "unknown_file", "There is no such file.")
          : { ok: true, value: file };
      });
    },
  };
}
