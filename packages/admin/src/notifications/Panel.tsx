/**
 * The bell's panel (T-202b): the most recent notifications of each group.
 * Its own chunk, loaded when the bell is first opened.
 */
import { useRef } from "react";
import {
  NOTIFICATION_GROUPS,
  isActiveNotification,
  type StaffNotification,
} from "@oculus/core/notifications";
import { Link } from "react-router";
import { problemText } from "../api";
import { t } from "../i18n";
import { Note } from "../components/ui";
import { useMe } from "../frame/useMe";
import { useNotifications } from "./data";
import { NotificationRow } from "./Row";
import { useNotificationActions } from "./useActions";
import styles from "./notifications.module.css";

/** How many of a group the panel shows. */
export const SHOWN_PER_GROUP = 5;

export default function Panel(props: { readonly onClose: () => void }) {
  const list = useNotifications();
  const me = useMe();
  const top = useRef<HTMLHeadingElement>(null);
  const { act, undo, busy, done } = useNotificationActions(() => top.current?.focus());
  const active = (list.data?.notifications ?? []).filter(isActiveNotification);
  const unread = active.filter((n) => !n.read);
  const siteName = (n: StaffNotification) =>
    n.siteId === undefined
      ? undefined
      : me.data?.sites.find((s) => s.siteId === n.siteId)?.siteName;
  return (
    <div className={styles.panel}>
      <div className={styles.head}>
        <h2 slot="title" ref={top} tabIndex={-1} className={styles.title}>
          {t("notifications.title")}
        </h2>
        <button
          type="button"
          className={styles.action}
          disabled={busy || unread.length === 0}
          onClick={() => {
            act("read", unread);
          }}
        >
          {t("notifications.mark_all_read")}
        </button>
        <button type="button" className={styles.action} onClick={props.onClose}>
          {t("notifications.close")}
        </button>
      </div>
      <div className={styles.said} role="status">
        {done === undefined ? null : (
          <>
            <span>{done.said}</span>
            {done.undo === undefined ? null : (
              <button type="button" className={styles.action} disabled={busy} onClick={undo}>
                {t("notifications.undo")}
              </button>
            )}
          </>
        )}
      </div>
      <div className={styles.scroll}>
        {list.data === undefined ? (
          list.error === null ? (
            <p role="status">{t("common.loading")}</p>
          ) : (
            <Note tone="amber" alert>
              {problemText(list.error)}
            </Note>
          )
        ) : (
          <>
            {active.length === 0 ? (
              <p className={styles.none}>{t("notifications.none")}</p>
            ) : (
              NOTIFICATION_GROUPS.map((group) => {
                const all = active.filter((n) => n.group === group);
                if (all.length === 0) return null;
                const clearable = all.filter((n) => !n.urgent);
                const name = t(`notifications.group.${group}`);
                return (
                  <section key={group} aria-labelledby={`notes-${group}`}>
                    <div className={styles.groupHead}>
                      <h3 id={`notes-${group}`}>{name}</h3>
                      {clearable.length === 0 ? null : (
                        <button
                          type="button"
                          className={styles.action}
                          disabled={busy}
                          aria-label={t("notifications.clear_group_named", { group: name })}
                          onClick={() => {
                            act("clear", clearable);
                          }}
                        >
                          {t("notifications.clear_group")}
                        </button>
                      )}
                    </div>
                    <ul className={styles.list}>
                      {all.slice(0, SHOWN_PER_GROUP).map((n) => (
                        <NotificationRow
                          key={n.key}
                          notification={n}
                          siteName={siteName(n)}
                          busy={busy}
                          onOpen={() => {
                            if (!n.read) act("read", [n]);
                            props.onClose();
                          }}
                          onSnooze={(until) => {
                            act("snooze", [n], until);
                          }}
                          onClear={() => {
                            act("clear", [n]);
                          }}
                        />
                      ))}
                    </ul>
                    {all.length > SHOWN_PER_GROUP ? (
                      <p className={styles.quiet}>
                        <Link to={`/notifications?group=${group}`} onClick={props.onClose}>
                          {t("notifications.more_in_group", {
                            count: all.length - SHOWN_PER_GROUP,
                          })}
                        </Link>
                      </p>
                    ) : null}
                  </section>
                );
              })
            )}
            {list.data.missing.length === 0 ? null : (
              <Note tone="amber">
                {t("notifications.missing", {
                  groups: list.data.missing.map((g) => t(`notifications.group.${g}`)).join(", "),
                })}
              </Note>
            )}
          </>
        )}
      </div>
      <div className={styles.foot}>
        <Link to="/notifications" onClick={props.onClose}>
          {t("notifications.view_all")}
        </Link>
      </div>
    </div>
  );
}
