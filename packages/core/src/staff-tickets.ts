/**
 * Tickets (S-3310, D-1502): what someone who signs in tells the system
 * managers. Pure, and with nothing of Node's, so the browser uses it too. Its
 * own entry point (`@oculus/core/staff-tickets`).
 */

/** What a ticket is about. */
export const TICKET_KINDS = Object.freeze(["broken", "idea", "record", "access", "other"] as const);
export type TicketKind = (typeof TICKET_KINDS)[number];

/** The kinds everyone who signs in may read; the others are between the person and the system managers. */
export const SHARED_TICKET_KINDS: readonly TicketKind[] = Object.freeze(["broken", "idea"]);

export const TICKET_STATES = Object.freeze([
  "new",
  "looking",
  "waiting",
  "planned",
  "done",
  "declined",
] as const);
export type TicketState = (typeof TICKET_STATES)[number];
export const FINISHED_TICKET_STATES: readonly TicketState[] = Object.freeze(["done", "declined"]);

/** How much something broken is in the way. */
export const TICKET_WEIGHTS = Object.freeze(["stops", "slows", "small"] as const);
export type TicketWeight = (typeof TICKET_WEIGHTS)[number];

export const MAX_TICKET_TITLE = 150;
export const MAX_TICKET_WHERE = 200;
export const MAX_TICKET_TECHNICAL = 500;

/** The beginnings of a title's longer words, so "label" finds "labels". */
export function wordStarts(text: string): ReadonlySet<string> {
  const plain = text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  return new Set((plain.match(/[\p{L}\p{N}]{4,}/gu) ?? []).map((w) => w.slice(0, 5)));
}

/** The titles most like the words typed, best first: those with at least half of their longer words. */
export function similarTitles<T extends { readonly title: string }>(
  typed: string,
  tickets: readonly T[],
  most: number,
): readonly T[] {
  const words = wordStarts(typed);
  if (words.size === 0) return [];
  return tickets
    .map((ticket) => {
      const has = wordStarts(ticket.title);
      return { ticket, shared: [...words].filter((w) => has.has(w)).length };
    })
    .filter((x) => x.shared * 2 >= words.size)
    .sort((a, b) => b.shared - a.shared)
    .slice(0, most)
    .map((x) => x.ticket);
}
