/**
 * "Already booked on these days" (S-634, D-694): what the objects chosen on
 * a form are already used, shown, lent or asked for on its days, from the one
 * check every screen shares (`GET /api/bookings`). A warning only: the form
 * still saves. A booking the person may not open is listed with its kind and
 * days, never its number or name.
 */
import { useQuery } from "@tanstack/react-query";
import { api } from "../api";
import { Note, TextLink } from "../components/ui";
import { t } from "../i18n";
import styles from "../records/Records.module.css";

export type BookingKind = "use" | "exhibition" | "loan" | "reading_room";

export interface Booking {
  readonly recordId: string;
  readonly kind: BookingKind;
  readonly from: string | null;
  readonly until: string | null;
  readonly useKind?: string;
  readonly detail: {
    readonly id: string;
    readonly number?: string;
    readonly title?: string;
  } | null;
}

export interface BookedNoteProps {
  readonly recordIds: readonly string[];
  /** The form's first and last day, `YYYY-MM-DD`; anything else asks nothing. */
  readonly from: string;
  readonly to: string;
  /** The booking being changed, left out of its own warning. */
  readonly except?: { readonly kind: BookingKind; readonly id: string } | undefined;
  /** A kind the screen already warns about itself. */
  readonly without?: BookingKind;
  readonly nameOf: (recordId: string) => string;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** The server's limit for one check. */
const AT_ONCE = 100;

export async function readBookings(
  recordIds: readonly string[],
  from: string,
  to: string,
  except?: BookedNoteProps["except"],
): Promise<readonly Booking[]> {
  const out: Booking[] = [];
  for (let i = 0; i < recordIds.length; i += AT_ONCE) {
    const query = new URLSearchParams({
      recordIds: recordIds.slice(i, i + AT_ONCE).join(","),
      from,
      to,
      ...(except === undefined ? {} : { except: `${except.kind}:${except.id}` }),
    });
    const reply = await api<{ bookings: readonly Booking[] }>(`/api/bookings?${query.toString()}`);
    out.push(...reply.bookings);
  }
  return out;
}

/** Where a booking opens, for one the person may open. */
function linkOf(b: Booking): string | undefined {
  if (b.detail === null) return undefined;
  if (b.kind === "loan") return `/loans/${b.detail.id}`;
  if (b.kind === "exhibition") return `/exhibitions/${b.detail.id}`;
  return undefined;
}

export function BookedNote(props: BookedNoteProps) {
  const ids = [...new Set(props.recordIds)].sort();
  const from = props.from.trim();
  const to = props.to.trim();
  const ready = ids.length > 0 && DAY.test(from) && DAY.test(to) && from <= to;
  const found = useQuery({
    queryKey: ["bookings", ids, from, to, props.except?.kind, props.except?.id],
    queryFn: () => readBookings(ids, from, to, props.except),
    enabled: ready,
    retry: false,
  });
  if (!ready) return null;
  if (found.error !== null) {
    return <p className={styles.meta}>{t("bookings.unchecked")}</p>;
  }
  const bookings = (found.data ?? []).filter((b) => b.kind !== props.without);
  if (bookings.length === 0) return null;
  return (
    <div role="status">
      <Note tone="amber">
        <strong>{t("bookings.title")}</strong>
        <ul>
          {bookings.map((b, i) => {
            const href = linkOf(b);
            const name = [b.detail?.number, b.detail?.title].filter((x) => x !== undefined);
            return (
              <li key={i}>
                {t("bookings.line", {
                  object: props.nameOf(b.recordId),
                  what: t(`bookings.kind.${b.kind}`),
                  days:
                    b.from === null
                      ? t("bookings.until", { until: b.until ?? "" })
                      : b.until === null
                        ? t("bookings.open", { from: b.from })
                        : b.until === b.from
                          ? b.from
                          : t("bookings.days", { from: b.from, until: b.until }),
                })}{" "}
                {href === undefined ? null : <TextLink href={href}>{name.join(" ")}</TextLink>}
              </li>
            );
          })}
        </ul>
        <p>{t("bookings.lead")}</p>
      </Note>
    </div>
  );
}
