/**
 * The banner above every screen (T-202d, D-820): only what is urgent, which
 * stays until it is fixed or snoozed, or the person answers for it (S-2200). Everything else is in the bell. Its
 * own chunk, loaded when there is something to say.
 */
import { Link } from "react-router";
import { useQueryClient } from "@tanstack/react-query";
import { isClearableKind, type StaffNotification } from "@oculus/core/notifications";
import { problemText } from "../api";
import { t } from "../i18n";
import { changeNotifications } from "./data";
import styles from "./urgent.module.css";
import { notificationText } from "./words";
import { useState } from "react";

export default function UrgentBanner(props: { readonly urgent: readonly StaffNotification[] }) {
  const queries = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  async function away(n: StaffNotification, action: "snooze" | "clear") {
    setBusy(true);
    setProblem(undefined);
    try {
      await changeNotifications(queries, action, [n], action === "snooze" ? "tomorrow" : undefined);
      // The banner goes with its button: keep the keyboard in the page.
      document.getElementById("main")?.focus();
    } catch (error) {
      setProblem(problemText(error));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className={styles.banner} aria-label={t("notifications.banner")}>
      {props.urgent.map((n) => {
        const text = notificationText(n);
        return (
          <div key={n.key} className={styles.one}>
            <p>{text}</p>
            <div className={styles.actions}>
              <Link to={n.link} aria-label={t("notifications.look_at", { what: text })}>
                {t("notifications.look")}
              </Link>
              {isClearableKind(n.kind) ? (
                <button
                  type="button"
                  disabled={busy}
                  aria-label={t("notifications.was_me_one", { what: text })}
                  onClick={() => void away(n, "clear")}
                >
                  {t("notifications.was_me")}
                </button>
              ) : null}
              <button
                type="button"
                disabled={busy}
                aria-label={t("notifications.snooze_tomorrow_one", { what: text })}
                onClick={() => void away(n, "snooze")}
              >
                {t("notifications.snooze_tomorrow")}
              </button>
            </div>
          </div>
        );
      })}
      {problem === undefined ? null : <p role="alert">{problem}</p>}
    </section>
  );
}
