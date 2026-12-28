/**
 * An exhibit's days, chosen on a calendar (S-2960; John, 2026-12-27: "the on
 * view from and until need calendar and date selectors instead of type in
 * boxes"): two buttons that say the days in words, and under them one
 * calendar with its month and year to choose, for whichever is open. No day
 * is asked for: without them it is always on view.
 */
import { useContext, useId, useRef, useState } from "react";
import { parseDate, type CalendarDate } from "@internationalized/date";
import {
  Button as AriaButton,
  Calendar,
  CalendarCell,
  CalendarGrid,
  CalendarStateContext,
} from "react-aria-components";
import { Button } from "../components/ui";
import { t } from "../i18n";
import records from "../records/Records.module.css";
import { dayInWords } from "./exhibitDays";
import styles from "./OnView.module.css";

export interface Days {
  /** `YYYY-MM-DD`, or "" for none. */
  readonly opensOn: string;
  readonly closesOn: string;
}
type Which = keyof Days;

const dateOf = (day: string): CalendarDate | null => {
  try {
    return parseDate(day);
  } catch {
    return null;
  }
};

const LABEL = {
  opensOn: "exhibit.days.from",
  closesOn: "exhibit.days.until",
} as const;

export function OnView(props: {
  readonly days: Days;
  readonly onChange: (days: Days) => void;
  /** Why the server refused either, by the day it is about. */
  readonly errors?: { readonly opensOn?: readonly string[]; readonly closesOn?: readonly string[] };
}) {
  const { days, onChange, errors } = props;
  const [open, setOpen] = useState<Which>();
  const id = useId();
  const buttons = useRef<Partial<Record<Which, HTMLButtonElement | null>>>({});
  const close = (which: Which) => {
    setOpen(undefined);
    // Back where the person was, not at the top of the page.
    buttons.current[which]?.focus();
  };
  const other = open === "closesOn" ? dateOf(days.opensOn) : dateOf(days.closesOn);
  return (
    <>
      <div className={styles.days}>
        {(["opensOn", "closesOn"] as const).map((which) => {
          const day = days[which];
          const said = day === "" ? t("exhibit.days.none") : dayInWords(day);
          const why = errors?.[which] ?? [];
          return (
            <div key={which} className={styles.day}>
              <strong id={`${id}-${which}`}>{t(LABEL[which])}</strong>
              <AriaButton
                ref={(node) => {
                  buttons.current[which] = node;
                }}
                className={styles.pick}
                aria-label={t("exhibit.days.choose", { which: t(LABEL[which]), day: said })}
                aria-expanded={open === which}
                onPress={() => {
                  setOpen(open === which ? undefined : which);
                }}
              >
                {said}
                <svg
                  aria-hidden="true"
                  width="20"
                  height="20"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                >
                  <path d="M4 6h16v14H4zM4 10h16M8 3v5M16 3v5" />
                </svg>
              </AriaButton>
              {why.length === 0 ? null : <p role="alert">{why.join(" ")}</p>}
            </div>
          );
        })}
      </div>
      {open === undefined ? null : (
        <div key={open} className={styles.calendar} role="group" aria-label={t(LABEL[open])}>
          <Calendar
            aria-label={t(LABEL[open])}
            // Where the keyboard goes on as it opens: today, or the day chosen.
            autoFocus
            value={dateOf(days[open])}
            defaultFocusedValue={dateOf(days[open]) ?? other}
            minValue={open === "closesOn" ? other : null}
            maxValue={open === "opensOn" ? other : null}
            onChange={(day) => {
              onChange({ ...days, [open]: day.toString() });
              close(open);
            }}
          >
            <Months />
            <CalendarGrid className={styles.grid} weekdayStyle="short">
              {(date) => <CalendarCell date={date} className={styles.cell ?? ""} />}
            </CalendarGrid>
          </Calendar>
          <div className={records.actions}>
            {days[open] === "" ? null : (
              <Button
                variant="secondary"
                onPress={() => {
                  onChange({ ...days, [open]: "" });
                  close(open);
                }}
              >
                {t("exhibit.days.take_off")}
              </Button>
            )}
            <Button
              variant="secondary"
              onPress={() => {
                close(open);
              }}
            >
              {t("exhibit.days.close")}
            </Button>
          </div>
        </div>
      )}
      <p className={records.meta}>{t("exhibit.days.help")}</p>
    </>
  );
}

const YEARS_EACH_WAY = 20;

/** The month shown, by its name and year, with a step either way. */
function Months() {
  const state = useContext(CalendarStateContext);
  if (state === null) return null;
  const shown = state.focusedDate;
  const language = document.documentElement.lang || "en";
  const named = Array.from({ length: 12 }, (_, i) =>
    new Date(2024, i, 1).toLocaleDateString(language, { month: "long" }),
  );
  const years = Array.from(
    { length: YEARS_EACH_WAY * 2 + 1 },
    (_, i) => shown.year - YEARS_EACH_WAY + i,
  );
  const turn = (slot: "previous" | "next", path: string) => (
    <AriaButton slot={slot} className={styles.turn ?? ""}>
      <svg
        aria-hidden="true"
        width="20"
        height="20"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.5"
      >
        <path d={path} />
      </svg>
    </AriaButton>
  );
  return (
    <div className={styles.months}>
      {turn("previous", "M15 5l-7 7 7 7")}
      <select
        aria-label={t("exhibit.days.month")}
        value={shown.month}
        onChange={(event) => {
          state.setFocusedDate(shown.set({ month: Number(event.target.value) }));
        }}
      >
        {named.map((name, i) => (
          <option key={name} value={i + 1}>
            {name}
          </option>
        ))}
      </select>
      <select
        aria-label={t("exhibit.days.year")}
        value={shown.year}
        onChange={(event) => {
          state.setFocusedDate(shown.set({ year: Number(event.target.value) }));
        }}
      >
        {years.map((year) => (
          <option key={year} value={year}>
            {year}
          </option>
        ))}
      </select>
      {turn("next", "M9 5l7 7-7 7")}
    </div>
  );
}
