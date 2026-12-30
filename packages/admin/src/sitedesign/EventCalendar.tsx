/**
 * A month of a site's events (S-2850), by this computer's clocks as the rest
 * of the screen: each event on every day it runs, opened by pressing it. On
 * a phone a day's events are marks, with their names for a screen reader;
 * the list under the calendar has them in full.
 */
import { useState } from "react";
import { Button } from "../components/ui";
import { t } from "../i18n";
import styles from "./News.module.css";

export interface CalendarEvent {
  readonly id: string;
  readonly title: string;
  readonly startsAt: string;
  readonly endsAt: string;
}

const lang = () => document.documentElement.lang || "en";
const dayOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

/** The month's days in weeks from Sunday; undefined before its first and after its last. */
export function weeksOf(year: number, month: number): readonly (readonly (number | undefined)[])[] {
  const before = new Date(year, month, 1).getDay();
  const days = new Date(year, month + 1, 0).getDate();
  return Array.from({ length: Math.ceil((before + days) / 7) }, (_, week) =>
    Array.from({ length: 7 }, (_, at) => {
      const day = week * 7 + at - before + 1;
      return day >= 1 && day <= days ? day : undefined;
    }),
  );
}

/** Whether an event runs on this day; one that ends at midnight isn't on the next. */
export function runsOn(event: Pick<CalendarEvent, "startsAt" | "endsAt">, day: Date): boolean {
  const start = new Date(event.startsAt);
  const last = new Date(Math.max(start.getTime(), new Date(event.endsAt).getTime() - 1));
  return dayOf(start) <= dayOf(day) && dayOf(day) <= dayOf(last);
}

export function EventCalendar(props: {
  readonly events: readonly CalendarEvent[];
  readonly onOpen: (id: string) => void;
  /** One is being written: another isn't opened over it. */
  readonly disabled?: boolean;
  readonly today?: Date;
}) {
  const today = props.today ?? new Date();
  const [shown, setShown] = useState({ year: today.getFullYear(), month: today.getMonth() });
  const { year, month } = shown;
  const move = (by: number) => {
    const to = new Date(year, month + by, 1);
    setShown({ year: to.getFullYear(), month: to.getMonth() });
  };
  const name = new Date(year, month, 1).toLocaleDateString(lang(), {
    month: "long",
    year: "numeric",
  });
  // January 2, 2000 was a Sunday.
  const weekdays = Array.from({ length: 7 }, (_, n) => {
    const day = new Date(2000, 0, 2 + n);
    return {
      short: day.toLocaleDateString(lang(), { weekday: "short" }),
      long: day.toLocaleDateString(lang(), { weekday: "long" }),
    };
  });
  return (
    <div>
      <div className={styles.months}>
        <Button
          variant="secondary"
          onPress={() => {
            move(-1);
          }}
        >
          {t("events.month_before")}
        </Button>
        <Button
          variant="secondary"
          onPress={() => {
            move(1);
          }}
        >
          {t("events.next_month")}
        </Button>
        <h3 aria-live="polite" className={styles.month}>
          {name}
        </h3>
      </div>
      <table className={styles.calendar} aria-label={t("events.calendar", { month: name })}>
        <thead>
          <tr>
            {weekdays.map((day) => (
              <th key={day.long} scope="col" abbr={day.long}>
                {day.short}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {weeksOf(year, month).map((week, n) => (
            <tr key={n}>
              {week.map((day, at) => {
                if (day === undefined) return <td key={at} className={styles.outside} />;
                const date = new Date(year, month, day);
                const on = props.events.filter((e) => runsOn(e, date));
                return (
                  <td
                    key={at}
                    {...(dayOf(date) === dayOf(today) ? { "aria-current": "date" } : {})}
                  >
                    <span className={styles.day}>{day}</span>
                    {on.map((e) => {
                      const start = new Date(e.startsAt);
                      const time =
                        dayOf(start) === dayOf(date)
                          ? start.toLocaleTimeString(lang(), { timeStyle: "short" })
                          : t("events.goes_on");
                      return (
                        <button
                          key={e.id}
                          type="button"
                          className={styles.event}
                          disabled={props.disabled ?? false}
                          aria-label={t("events.open", { name: e.title, time })}
                          onClick={() => {
                            props.onOpen(e.id);
                          }}
                        >
                          <span aria-hidden="true">
                            {e.title}
                            <br />
                            {time}
                          </span>
                        </button>
                      );
                    })}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
