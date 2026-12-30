/** Tickets (S-3310): what the server sends, and the words for where one stands. */
import type { TicketKind, TicketState, TicketWeight } from "@oculus/core/staff-tickets";
import { t } from "../i18n";
import type { Message } from "../messages/model";
import records from "../records/Records.module.css";

export interface Person {
  readonly userId: string;
  readonly displayName: string;
  readonly photo: string | null;
}
export interface Ticket {
  readonly number: number;
  readonly kind: TicketKind;
  readonly title: string;
  readonly state: TicketState;
  readonly weight: TicketWeight | null;
  readonly place: string;
  readonly technical: string;
  readonly reporter: Person;
  readonly handler: Person | null;
  readonly changedAt: string;
  readonly joined: readonly Person[];
  readonly mine: boolean;
  readonly wanted: boolean;
}
export interface Post extends Pick<Message, "seq" | "body" | "records" | "files"> {
  readonly author: Person;
  readonly kind: "words" | "note" | "state" | "handler" | "passed";
  readonly value: string;
  readonly postedAt: string;
}
export interface Opened {
  readonly ticket: Ticket;
  readonly posts: readonly Post[];
  readonly manager: boolean;
  readonly mayAnswer: boolean;
  readonly mayJoin: boolean;
  readonly handlers: readonly Pick<Person, "userId" | "displayName">[];
}

export const TICKETS = "/api/staff-tickets";
export const TICKETS_KEY = ["staff-tickets"] as const;
export const ticketKey = (number: string) => [...TICKETS_KEY, "one", number] as const;

const TONES: Readonly<Record<TicketState, "blue" | "amber" | "red" | "gray" | "green">> = {
  new: "blue",
  looking: "amber",
  waiting: "red",
  planned: "gray",
  done: "green",
  declined: "gray",
};

/** Where a ticket stands, in words, with a colour beside them. */
export function StatePill(props: { readonly state: TicketState }) {
  return (
    <span className={`${records.pill} ${records[TONES[props.state]]}`}>
      {t(`tickets.state.${props.state}`)}
    </span>
  );
}

/** The issue a system manager sends to Oculus's makers: what they read and changed, nothing else. */
export function issueLink(title: string, body: string): string {
  const url = new URL("https://github.com/hirejohndougan-art/Oculus/issues/new");
  url.searchParams.set("title", title);
  url.searchParams.set("body", body);
  return url.href;
}
