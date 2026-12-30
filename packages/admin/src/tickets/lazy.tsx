/** Tickets (S-3310), each screen fetched when it is first opened. */
import { Suspense } from "react";
import { t } from "../i18n";
import { lazyPart } from "../lazyScreen";

const List = lazyPart(() => import("./Tickets"));
const Fresh = lazyPart(() => import("./NewTicket"));
const One = lazyPart(() => import("./Ticket"));

const loading = () => <p role="status">{t("common.loading")}</p>;

/** `/tickets`. */
export function TicketsLazy() {
  return (
    <Suspense fallback={loading()}>
      <List />
    </Suspense>
  );
}

/** `/tickets/new`. */
export function NewTicketLazy() {
  return (
    <Suspense fallback={loading()}>
      <Fresh />
    </Suspense>
  );
}

/** `/tickets/:number`. */
export function TicketLazy() {
  return (
    <Suspense fallback={loading()}>
      <One />
    </Suspense>
  );
}
