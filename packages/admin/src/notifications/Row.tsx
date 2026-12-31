/**
 * One notification (T-202b), in the bell's panel and on the page: what it
 * says, as a link to the thing, its site and time, and Snooze and Clear.
 * Snooze opens its choices in place, so they work the same with a finger, a
 * mouse or the keyboard; Escape shuts them before it shuts the panel.
 */
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router";
import {
  SNOOZE_CHOICES,
  isAnswerableKind,
  snoozeUntil,
  type StaffNotification,
} from "@oculus/core/notifications";
import { t } from "../i18n";
import styles from "./notifications.module.css";
import { notificationText, timeText } from "./words";

export function SnoozeChoices(props: {
  readonly onChoose: (until: string) => void;
  readonly onClose: () => void;
}) {
  const id = useId();
  const [day, setDay] = useState("");
  const box = useRef<HTMLDivElement>(null);
  // Opened near the panel's lower edge, all of its choices still show.
  useEffect(() => {
    // (jsdom, where the tests run, can't scroll.)
    if (box.current !== null && "scrollIntoView" in box.current) {
      box.current.scrollIntoView({ block: "nearest" });
    }
  }, []);
  const now = new Date();
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const onDay = snoozeUntil(day, now, zone);
  return (
    <div
      ref={box}
      className={styles.snooze}
      role="group"
      aria-label={t("notifications.snooze_until")}
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.stopPropagation();
        props.onClose();
      }}
    >
      {SNOOZE_CHOICES.map((choice) => {
        const at = snoozeUntil(choice, now, zone);
        return at === undefined ? null : (
          <button
            key={choice}
            type="button"
            className={styles.choice}
            onClick={() => {
              props.onChoose(choice);
            }}
          >
            {t(`notifications.snooze.${choice}`)}
            <span className={styles.choiceTime}>{timeText(at.toISOString())}</span>
          </button>
        );
      })}
      <div className={styles.pick}>
        <label htmlFor={id}>{t("notifications.snooze.pick")}</label>
        <input
          id={id}
          type="date"
          value={day}
          onChange={(e) => {
            setDay(e.target.value);
          }}
        />
        <button
          type="button"
          className={styles.action}
          disabled={onDay === undefined}
          onClick={() => {
            props.onChoose(day);
          }}
        >
          {t("notifications.snooze.set")}
        </button>
      </div>
      {day !== "" && onDay === undefined ? (
        <p className={styles.quiet} role="alert">
          {t("notifications.snooze.not_a_day")}
        </p>
      ) : null}
    </div>
  );
}

export function NotificationRow(props: {
  readonly notification: StaffNotification;
  readonly siteName?: string | undefined;
  /** Following the link: the panel closes. */
  readonly onOpen: () => void;
  readonly onSnooze: (until: string) => void;
  readonly onClear: () => void;
  readonly onRestore?: () => void;
  readonly busy: boolean;
  /** Before the words: the page's checkbox. */
  readonly children?: ReactNode;
}) {
  const n = props.notification;
  const [snoozing, setSnoozing] = useState(false);
  const snoozeButton = useRef<HTMLButtonElement>(null);
  const text = notificationText(n);
  const away = n.cleared || n.snoozedUntil !== null;
  const about = [
    props.siteName,
    // A due day is in the words already.
    n.on !== undefined || n.at === null ? undefined : timeText(n.at),
    n.snoozedUntil === null
      ? undefined
      : t("notifications.snoozed_until", { when: timeText(n.snoozedUntil) }),
    n.cleared ? t("notifications.cleared") : undefined,
  ].filter((part) => part !== undefined);
  return (
    <li className={styles.row} data-unread={!n.read && !away} data-urgent={n.urgent}>
      {props.children}
      <div className={styles.what}>
        <Link className={styles.text} to={n.link} onClick={props.onOpen}>
          {n.read || away ? null : (
            <span className="visually-hidden">{t("notifications.new")} </span>
          )}
          {n.urgent ? <span className={styles.urgent}>{t("notifications.urgent")}</span> : null}
          {text}
        </Link>
        {about.length === 0 ? null : <p className={styles.quiet}>{about.join(" · ")}</p>}
        <div className={styles.actions}>
          {away && props.onRestore !== undefined ? (
            <button
              type="button"
              className={styles.action}
              disabled={props.busy}
              aria-label={t("notifications.restore_one", { what: text })}
              onClick={props.onRestore}
            >
              {t("notifications.restore")}
            </button>
          ) : (
            <>
              <button
                type="button"
                ref={snoozeButton}
                className={styles.action}
                disabled={props.busy}
                aria-expanded={snoozing}
                aria-label={t("notifications.snooze_one", { what: text })}
                onClick={() => {
                  setSnoozing((open) => !open);
                }}
              >
                {t("notifications.snooze")}
              </button>
              <button
                type="button"
                className={styles.action}
                disabled={props.busy}
                aria-label={t(
                  isAnswerableKind(n.kind) ? "notifications.was_me_one" : "notifications.clear_one",
                  {
                    what: text,
                  },
                )}
                onClick={props.onClear}
              >
                {t(isAnswerableKind(n.kind) ? "notifications.was_me" : "notifications.clear")}
              </button>
            </>
          )}
        </div>
        {snoozing && !away ? (
          <SnoozeChoices
            onChoose={(until) => {
              setSnoozing(false);
              props.onSnooze(until);
            }}
            onClose={() => {
              setSnoozing(false);
              snoozeButton.current?.focus();
            }}
          />
        ) : null}
      </div>
    </li>
  );
}
