/**
 * Tickets (S-3310, D-1502; core: `@oculus/core/staff-tickets`; db:
 * staff-tickets.ts). Loaded on first use.
 *
 * **Who reads one.** System managers, all of it. Whoever sent it, all but the
 * managers' notes. Everyone who signs in reads one about something broken, or
 * an idea, so nobody reports what is known: its title, words and state, but
 * not where it happened, its technical details or its files, which can name a
 * record. Any other ticket isn't there for them.
 *
 * **Who does what.** Everyone may send one, say "me too" of one everybody
 * reads, and answer one that is theirs or that they joined. Only system
 * managers change where it stands, who handles it, or write a note.
 */
import { isUserId, issue, type Issue, type OrganizationId, type UserId } from "@oculus/core";
import { checkStaffText, checkStaffWords } from "@oculus/core/staff-messages";
import {
  FINISHED_TICKET_STATES,
  MAX_TICKET_TECHNICAL,
  MAX_TICKET_TITLE,
  MAX_TICKET_WHERE,
  SHARED_TICKET_KINDS,
  TICKET_KINDS,
  TICKET_STATES,
  TICKET_WEIGHTS,
  similarTitles,
  type TicketState,
  type TicketWeight,
} from "@oculus/core/staff-tickets";
import type { Queryable } from "@oculus/db";
import {
  changeTicket,
  dropTicketPerson,
  insertTicket,
  insertTicketPost,
  listStaffDirectory,
  listTickets,
  markTicketRead,
  putTicketPerson,
  readTicketPosts,
  type TicketPostRow,
  type TicketRow,
} from "@oculus/db/on-demand";
import { notPermitted } from "./access.js";
import { hasOnly, own, type Runner } from "./admin.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";
import { signedIn } from "./staff-directory.js";
import { takeFiles } from "./staff-messages.js";

export interface StaffTicket extends TicketRow {
  /** It is the person's own. */
  readonly mine: boolean;
  /** They said "me too". */
  readonly wanted: boolean;
}

export interface OpenedTicket {
  readonly ticket: StaffTicket;
  readonly posts: readonly TicketPostRow[];
  readonly manager: boolean;
  readonly mayAnswer: boolean;
  readonly mayJoin: boolean;
  /** Who may handle it, for a system manager. */
  readonly handlers: readonly { readonly userId: string; readonly displayName: string }[];
}

export type TicketView = "everyone" | "mine" | "ideas";

export interface StaffTicketOperations {
  staffTickets(
    context: unknown,
    view: unknown,
  ): Promise<
    ServiceResult<{ readonly tickets: readonly StaffTicket[]; readonly manager: boolean }>
  >;
  /** Up to three that everyone reads and that sound like this. */
  similarTickets(
    context: unknown,
    words: unknown,
  ): Promise<ServiceResult<readonly { readonly number: number; readonly title: string }[]>>;
  /** `{ kind, title, body, weight?, place?, technical?, records?, files? }`. */
  sendTicket(context: unknown, input: unknown): Promise<ServiceResult<{ readonly number: number }>>;
  /** Opens one, which marks it read. */
  staffTicket(context: unknown, number: unknown): Promise<ServiceResult<OpenedTicket>>;
  /** `{ body, records?, files?, note? }`. */
  answerTicket(
    context: unknown,
    number: unknown,
    input: unknown,
  ): Promise<ServiceResult<OpenedTicket>>;
  /** `{ state }`, `{ handler }` (null: nobody) or `{ passed: true }`: system managers. */
  changeTicketOf(
    context: unknown,
    number: unknown,
    change: unknown,
  ): Promise<ServiceResult<OpenedTicket>>;
  /** "Me too", or no longer. */
  joinTicket(
    context: unknown,
    number: unknown,
    joined: unknown,
  ): Promise<ServiceResult<OpenedTicket>>;
}

function refusal(path: (string | number)[], code: string, message: string): ServiceRefusal {
  return { ok: false, issues: [issue(path, code, message)] };
}
const UNKNOWN = () => refusal(["number"], "unknown_ticket", "There is no such ticket.");

interface Me {
  readonly userId: UserId;
  readonly manager: boolean;
}

const isOneOf = <T extends string>(value: unknown, all: readonly T[]): value is T =>
  (all as readonly unknown[]).includes(value);

const isTheirs = (ticket: TicketRow, me: Me): boolean =>
  me.manager || ticket.reporter.userId === me.userId;
const isShared = (ticket: TicketRow): boolean => SHARED_TICKET_KINDS.includes(ticket.kind);

/** A ticket as this person may see it. */
function seenBy(ticket: TicketRow, me: Me): StaffTicket {
  return Object.freeze({
    ...ticket,
    ...(isTheirs(ticket, me) ? {} : { place: "", technical: "" }),
    mine: ticket.reporter.userId === me.userId,
    wanted: ticket.joined.some((p) => p.userId === me.userId),
  });
}

function postsFor(
  posts: readonly TicketPostRow[],
  ticket: TicketRow,
  me: Me,
): readonly TicketPostRow[] {
  if (me.manager) return posts;
  const shown = posts.filter((p) => p.kind !== "note" && p.kind !== "passed");
  return isTheirs(ticket, me) ? shown : shown.map((p) => ({ ...p, records: [], files: [] }));
}

export function staffTicketOperations(run: Runner): StaffTicketOperations {
  /** The ticket, when this person may read it. */
  async function find(
    tx: Queryable,
    org: OrganizationId,
    me: Me,
    number: unknown,
  ): Promise<TicketRow | undefined> {
    if (!Number.isSafeInteger(number) || Number(number) < 1 || Number(number) > 2e9) {
      return undefined;
    }
    const [ticket] = await listTickets(tx, org, me.userId, { number: Number(number) });
    return ticket !== undefined && (isTheirs(ticket, me) || isShared(ticket)) ? ticket : undefined;
  }

  const mayAnswer = (ticket: TicketRow, me: Me) =>
    isTheirs(ticket, me) || ticket.joined.some((p) => p.userId === me.userId);

  async function opened(
    tx: Queryable,
    org: OrganizationId,
    me: Me,
    number: number,
  ): Promise<ServiceResult<OpenedTicket>> {
    const ticket = await find(tx, org, me, number);
    if (ticket === undefined) return UNKNOWN();
    const posts = await readTicketPosts(tx, org, number);
    const handlers = me.manager
      ? (await listStaffDirectory(tx, org)).people
          .filter((p) => p.systemManager)
          .map((p) => ({ userId: p.userId, displayName: p.displayName }))
      : [];
    return {
      ok: true,
      value: Object.freeze({
        ticket: seenBy(ticket, me),
        posts: postsFor(posts, ticket, me),
        manager: me.manager,
        mayAnswer: mayAnswer(ticket, me),
        mayJoin: isShared(ticket) && ticket.reporter.userId !== me.userId,
        handlers,
      }),
    };
  }

  /** One line of what someone typed; "" when there is nothing. */
  function line(value: unknown, max: number, key: string, issues: Issue[], what: string): string {
    if (value === undefined || value === null) return "";
    if (typeof value === "string" && value.trim() === "") return "";
    return checkStaffText(value, max, [key], issues, what)?.replace(/\s+/g, " ").trim() ?? "";
  }

  return {
    staffTickets(context, view) {
      return run("staffTickets", context, async (tx, who) => {
        const me = await signedIn(tx, who);
        if (!me.ok) return me;
        if (view === "everyone" && !me.manager) return notPermitted();
        if (!isOneOf(view, ["everyone", "mine", "ideas"] as const)) {
          return refusal(["view"], "invalid_request", "One of everyone, mine or ideas.");
        }
        const tickets = await listTickets(
          tx,
          who.organizationId,
          me.userId,
          view === "mine" ? { mine: true } : view === "ideas" ? { kinds: ["idea"] } : {},
        );
        return {
          ok: true,
          value: Object.freeze({
            // One someone handled as a system manager may no longer be theirs to read.
            tickets: tickets
              .filter((t) => isTheirs(t, me) || isShared(t))
              .map((t) => seenBy(t, me)),
            manager: me.manager,
          }),
        };
      });
    },

    similarTickets(context, words) {
      return run("similarTickets", context, async (tx, who) => {
        const me = await signedIn(tx, who);
        if (!me.ok) return me;
        const typed = typeof words === "string" ? words.slice(0, MAX_TICKET_TITLE) : "";
        const open = await listTickets(tx, who.organizationId, me.userId, {
          kinds: SHARED_TICKET_KINDS,
          states: TICKET_STATES.filter((s) => !FINISHED_TICKET_STATES.includes(s)),
        });
        return {
          ok: true,
          value: similarTitles(typed, open, 3).map((t) => ({ number: t.number, title: t.title })),
        };
      });
    },

    sendTicket(context, input) {
      return run("sendTicket", context, async (tx, who) => {
        const org = who.organizationId;
        const me = await signedIn(tx, who);
        if (!me.ok) return me;
        const KEYS = ["kind", "title", "body", "weight", "place", "technical", "records", "files"];
        if (!hasOnly(input, KEYS)) {
          return refusal([], "invalid_request", "Send what it is about and what to say.");
        }
        const kind = own(input, "kind");
        const weight = own(input, "weight") ?? null;
        const issues: Issue[] = [];
        if (!isOneOf(kind, TICKET_KINDS)) {
          return refusal(["kind"], "invalid_kind", "Choose what it is about.");
        }
        if (weight !== null && (kind !== "broken" || !isOneOf(weight, TICKET_WEIGHTS))) {
          return refusal(["weight"], "invalid_weight", "Say how much it is in your way.");
        }
        const typed = own(input, "title");
        const title = checkStaffText(typed, MAX_TICKET_TITLE, ["title"], issues, "The first line")
          ?.replace(/\s+/g, " ")
          .trim();
        const place = line(own(input, "place"), MAX_TICKET_WHERE, "place", issues, "Where it is");
        const technical = line(
          own(input, "technical"),
          MAX_TICKET_TECHNICAL,
          "technical",
          issues,
          "The technical details",
        );
        const words = checkStaffWords({
          body: own(input, "body"),
          records: own(input, "records") ?? [],
          files: own(input, "files") ?? [],
        });
        if (!words.ok) issues.push(...words.issues);
        if (title === undefined || !words.ok || issues.length > 0) return { ok: false, issues };
        const missing = await takeFiles(tx, org, me.userId, words.value);
        if (missing !== undefined) return missing;
        const number = await insertTicket(tx, org, me.userId, {
          kind,
          title,
          weight: weight as TicketWeight | null,
          place,
          technical,
        });
        await insertTicketPost(tx, org, number, me.userId, { kind: "words", ...words.value });
        return { ok: true, value: Object.freeze({ number }) };
      });
    },

    staffTicket(context, number) {
      return run("staffTicket", context, async (tx, who) => {
        const me = await signedIn(tx, who);
        if (!me.ok) return me;
        const ticket = await find(tx, who.organizationId, me, number);
        if (ticket === undefined) return UNKNOWN();
        await markTicketRead(tx, who.organizationId, ticket.number, me.userId);
        return opened(tx, who.organizationId, me, ticket.number);
      });
    },

    answerTicket(context, number, input) {
      return run("answerTicket", context, async (tx, who) => {
        const org = who.organizationId;
        const me = await signedIn(tx, who);
        if (!me.ok) return me;
        const ticket = await find(tx, org, me, number);
        if (ticket === undefined) return UNKNOWN();
        const note = own(input, "note") === true;
        if (!mayAnswer(ticket, me) || (note && !me.manager)) return notPermitted();
        if (!hasOnly(input, ["body", "records", "files", "note"])) {
          return refusal([], "invalid_request", "Send what to say.");
        }
        const words = checkStaffWords({
          body: own(input, "body"),
          records: own(input, "records") ?? [],
          files: own(input, "files") ?? [],
        });
        if (!words.ok) return words;
        const missing = await takeFiles(tx, org, me.userId, words.value);
        if (missing !== undefined) return missing;
        await insertTicketPost(tx, org, ticket.number, me.userId, {
          kind: note ? "note" : "words",
          ...words.value,
        });
        // What was asked of whoever sent it has been answered.
        if (ticket.state === "waiting" && ticket.reporter.userId === me.userId && !note) {
          await changeTicket(tx, org, ticket.number, { state: "looking" });
          await insertTicketPost(tx, org, ticket.number, me.userId, {
            kind: "state",
            value: "looking",
          });
        }
        return opened(tx, org, me, ticket.number);
      });
    },

    changeTicketOf(context, number, change) {
      return run("changeTicketOf", context, async (tx, who) => {
        const org = who.organizationId;
        const me = await signedIn(tx, who);
        if (!me.ok) return me;
        const ticket = await find(tx, org, me, number);
        if (ticket === undefined) return UNKNOWN();
        if (!me.manager) return notPermitted();
        if (!hasOnly(change, ["state", "handler", "passed"])) {
          return refusal([], "invalid_request", "Send state, handler or passed.");
        }
        const state = own(change, "state");
        const handler = own(change, "handler");
        if (state !== undefined && !isOneOf(state, TICKET_STATES)) {
          return refusal(["state"], "invalid_state", "Choose where it stands.");
        }
        if (handler !== undefined && handler !== null) {
          const [person] = isUserId(handler)
            ? (await listStaffDirectory(tx, org, { userId: handler })).people
            : [];
          if (person?.systemManager !== true) {
            return refusal(["handler"], "unknown_person", "Choose a system manager.");
          }
        }
        if (state !== undefined && state !== ticket.state) {
          await changeTicket(tx, org, ticket.number, { state: state as TicketState });
          await insertTicketPost(tx, org, ticket.number, me.userId, {
            kind: "state",
            value: state,
          });
        }
        if (handler !== undefined && handler !== (ticket.handler?.userId ?? null)) {
          const to = handler as UserId | null;
          // First, so what follows is news to them.
          if (to !== null) await putTicketPerson(tx, org, ticket.number, to);
          await changeTicket(tx, org, ticket.number, { handler: to });
          await insertTicketPost(tx, org, ticket.number, me.userId, {
            kind: "handler",
            value: to ?? "",
          });
        }
        if (own(change, "passed") === true) {
          await insertTicketPost(tx, org, ticket.number, me.userId, { kind: "passed" });
        }
        return opened(tx, org, me, ticket.number);
      });
    },

    joinTicket(context, number, joined) {
      return run("joinTicket", context, async (tx, who) => {
        const org = who.organizationId;
        const me = await signedIn(tx, who);
        if (!me.ok) return me;
        const ticket = await find(tx, org, me, number);
        if (ticket === undefined) return UNKNOWN();
        if (typeof joined !== "boolean") {
          return refusal(["joined"], "invalid_request", "Send joined: true or false.");
        }
        if (!isShared(ticket) || ticket.reporter.userId === me.userId) return notPermitted();
        if (joined) await putTicketPerson(tx, org, ticket.number, me.userId, true);
        else if (ticket.handler?.userId === me.userId) {
          await putTicketPerson(tx, org, ticket.number, me.userId, false);
        } else await dropTicketPerson(tx, org, ticket.number, me.userId);
        return opened(tx, org, me, ticket.number);
      });
    },
  };
}
