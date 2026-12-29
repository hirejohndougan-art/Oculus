/**
 * The messages icon beside the bell (S-3300): how many messages from others
 * wait, read with the bell's own count so a page load asks once.
 */
import { Link } from "react-router";
import { t } from "../i18n";
import { useNotificationCount } from "../notifications/data";
import styles from "../notifications/bell.module.css";

export function MessagesIcon() {
  const waiting = useNotificationCount().data?.messages ?? 0;
  return (
    <Link
      className={styles.bell}
      to="/messages"
      aria-label={t("messages.icon", { count: waiting })}
      title={t("messages.title")}
    >
      <svg className={styles.icon} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <path d="M4 3h16a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H9.5L5 22v-4H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Zm3 4.5v2h10v-2H7Zm0 4v2h7v-2H7Z" />
      </svg>
      {waiting === 0 ? null : (
        <span className={styles.badge} aria-hidden="true">
          {waiting > 99 ? "99+" : waiting}
        </span>
      )}
    </Link>
  );
}
