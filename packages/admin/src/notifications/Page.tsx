/**
 * Every notification (T-202c, D-820): in groups that open and shut, with
 * filters, search, several done at once, and each person's own choice of
 * groups. The list is bounded by the server, so filtering and searching are
 * done here, on the words the person reads.
 */
import { useId, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  NOTIFICATION_GROUPS,
  isActiveNotification,
  isNotificationGroup,
  type NotificationGroup,
  type StaffNotification,
} from "@oculus/core/notifications";
import { api, problemText } from "../api";
import { Note } from "../components/ui";
import frame from "../frame/Frame.module.css";
import { useMe } from "../frame/useMe";
import { t } from "../i18n";
import { LIST_KEY, useNotifications } from "./data";
import { NotificationRow, SnoozeChoices } from "./Row";
import { useNotificationActions } from "./useActions";
import styles from "./notifications.module.css";
import { groupsOf, notificationText } from "./words";

/** How many of a group are shown at first, and added by "Show more". */
export const PAGE = 20;

const VIEWS = ["now", "unread", "snoozed", "cleared"] as const;
type View = (typeof VIEWS)[number];

function inView(n: StaffNotification, view: View): boolean {
  if (view === "cleared") return n.cleared;
  if (view === "snoozed") return n.snoozedUntil !== null;
  return isActiveNotification(n) && (view === "now" || !n.read);
}

function Choices(props: { readonly muted: readonly NotificationGroup[] }) {
  const queries = useQueryClient();
  const save = useMutation({
    mutationFn: (muted: readonly NotificationGroup[]) =>
      api("/api/notifications/choices", { method: "PUT", body: { muted } }),
    onSuccess: () => queries.invalidateQueries({ queryKey: LIST_KEY }),
  });
  const muted = save.isPending ? save.variables : props.muted;
  return (
    <fieldset className={styles.choices}>
      <legend>{t("notifications.choices")}</legend>
      <p className={styles.quiet}>{t("notifications.choices_help")}</p>
      {NOTIFICATION_GROUPS.map((group) => (
        <label key={group} className={styles.check}>
          <input
            type="checkbox"
            checked={!muted.includes(group)}
            disabled={save.isPending}
            onChange={(e) => {
              save.mutate(
                NOTIFICATION_GROUPS.filter((g) =>
                  g === group ? !e.target.checked : muted.includes(g),
                ),
              );
            }}
          />
          {t(`notifications.group.${group}`)}
        </label>
      ))}
      <div role="status">
        {save.isSuccess ? <p className={styles.quiet}>{t("notifications.choices_saved")}</p> : null}
      </div>
      {save.isError ? (
        <Note tone="amber" alert>
          {problemText(save.error)}
        </Note>
      ) : null}
    </fieldset>
  );
}

export default function NotificationsPage() {
  const id = useId();
  const list = useNotifications();
  const me = useMe();
  const [params, setParams] = useSearchParams();
  const asked = params.get("group");
  const group = isNotificationGroup(asked) ? asked : "";
  const [view, setView] = useState<View>("now");
  const [site, setSite] = useState("");
  const [words, setWords] = useState("");
  const [shut, setShut] = useState<ReadonlySet<string>>(new Set());
  const [shown, setShown] = useState<Readonly<Record<string, number>>>({});
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [snoozing, setSnoozing] = useState(false);
  const top = useRef<HTMLHeadingElement>(null);
  const { act, undo, busy, done } = useNotificationActions(() => top.current?.focus());

  const all = list.data?.notifications;
  const sites = me.data?.sites ?? [];
  const siteName = (n: StaffNotification) => sites.find((s) => s.siteId === n.siteId)?.siteName;
  const sitesHere = sites.filter((s) => all?.some((n) => n.siteId === s.siteId));
  const wanted = words.trim().toLocaleLowerCase();
  const found = useMemo(
    () =>
      (all ?? []).filter(
        (n) =>
          inView(n, view) &&
          (group === "" || n.group === group) &&
          (site === "" || n.siteId === site) &&
          (wanted === "" || notificationText(n).toLocaleLowerCase().includes(wanted)),
      ),
    [all, view, group, site, wanted],
  );
  const groups = groupsOf(found);
  // Only what is on the screen is ever done at once.
  const onScreen = groups.flatMap((g) =>
    shut.has(g.group) ? [] : g.items.slice(0, shown[g.group] ?? PAGE),
  );
  const chosen = onScreen.filter((n) => picked.has(n.key));
  const clearable = chosen.filter((n) => !n.urgent && !n.cleared);
  const away = chosen.filter((n) => !isActiveNotification(n));
  const filtered = view !== "now" || group !== "" || site !== "" || wanted !== "";

  function doAll(...change: Parameters<typeof act>) {
    // What couldn't be done stays picked, to try again (S-2005).
    void act(...change).then((did) => {
      if (did) setPicked(new Set());
    });
    setSnoozing(false);
  }

  return (
    <>
      <div>
        <h1 ref={top} tabIndex={-1} className={`${frame.pageTitle} ${styles.pageTop}`}>
          {t("notifications.title")}
        </h1>
        <p className={frame.lead}>{t("notifications.lead")}</p>
      </div>
      <div className={styles.filters} role="search" aria-label={t("notifications.filter")}>
        <div className={styles.filter}>
          <label htmlFor={`${id}v`}>{t("notifications.show")}</label>
          <select
            id={`${id}v`}
            value={view}
            onChange={(e) => {
              setView(VIEWS.find((v) => v === e.target.value) ?? "now");
            }}
          >
            {VIEWS.map((v) => (
              <option key={v} value={v}>
                {t(`notifications.view.${v}`)}
              </option>
            ))}
          </select>
        </div>
        <div className={styles.filter}>
          <label htmlFor={`${id}g`}>{t("notifications.group")}</label>
          <select
            id={`${id}g`}
            value={group}
            onChange={(e) => {
              setParams(e.target.value === "" ? {} : { group: e.target.value }, { replace: true });
            }}
          >
            <option value="">{t("notifications.every_group")}</option>
            {NOTIFICATION_GROUPS.map((g) => (
              <option key={g} value={g}>
                {t(`notifications.group.${g}`)}
              </option>
            ))}
          </select>
        </div>
        {sitesHere.length < 2 ? null : (
          <div className={styles.filter}>
            <label htmlFor={`${id}s`}>{t("notifications.site")}</label>
            <select
              id={`${id}s`}
              value={site}
              onChange={(e) => {
                setSite(e.target.value);
              }}
            >
              <option value="">{t("notifications.every_site")}</option>
              {sitesHere.map((s) => (
                <option key={s.siteId} value={s.siteId}>
                  {s.siteName}
                </option>
              ))}
            </select>
          </div>
        )}
        <div className={styles.filter}>
          <label htmlFor={`${id}q`}>{t("notifications.search")}</label>
          <input
            id={`${id}q`}
            type="search"
            value={words}
            maxLength={200}
            onChange={(e) => {
              setWords(e.target.value);
            }}
          />
        </div>
      </div>
      <div className={styles.bulk}>
        <label className={styles.check}>
          <input
            type="checkbox"
            checked={onScreen.length > 0 && chosen.length === onScreen.length}
            disabled={onScreen.length === 0}
            onChange={(e) => {
              setPicked(new Set(e.target.checked ? onScreen.map((n) => n.key) : []));
            }}
          />
          {t("notifications.select_all")}
        </label>
        <span className={styles.quiet} aria-live="polite">
          {t("notifications.selected", { count: chosen.length })}
        </span>
        <button
          type="button"
          className={styles.action}
          disabled={busy || chosen.every((n) => n.read)}
          onClick={() => {
            doAll(
              "read",
              chosen.filter((n) => !n.read),
            );
          }}
        >
          {t("notifications.mark_read")}
        </button>
        <button
          type="button"
          className={styles.action}
          aria-expanded={snoozing}
          disabled={busy || chosen.length === 0}
          onClick={() => {
            setSnoozing((open) => !open);
          }}
        >
          {t("notifications.snooze")}
        </button>
        <button
          type="button"
          className={styles.action}
          disabled={busy || clearable.length === 0}
          onClick={() => {
            doAll("clear", clearable);
          }}
        >
          {t("notifications.clear")}
        </button>
        <button
          type="button"
          className={styles.action}
          disabled={busy || away.length === 0}
          onClick={() => {
            doAll("restore", away);
          }}
        >
          {t("notifications.restore")}
        </button>
      </div>
      {chosen.some((n) => n.urgent) ? (
        <p className={styles.quiet}>{t("notifications.urgent_stay")}</p>
      ) : null}
      {snoozing && chosen.length > 0 ? (
        <SnoozeChoices
          onChoose={(until) => {
            doAll("snooze", chosen, until);
          }}
          onClose={() => {
            setSnoozing(false);
          }}
        />
      ) : null}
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
          {groups.length === 0 ? (
            <p className={styles.none}>
              {t(filtered ? "notifications.none_match" : "notifications.none")}
            </p>
          ) : null}
          {groups.map(({ group: g, items }) => {
            const open = !shut.has(g);
            const upTo = shown[g] ?? PAGE;
            return (
              <section key={g} className={styles.card}>
                <h2 className={styles.fold}>
                  <button
                    type="button"
                    aria-expanded={open}
                    aria-controls={`${id}-${g}`}
                    onClick={() => {
                      const next = new Set(shut);
                      if (open) next.add(g);
                      else next.delete(g);
                      setShut(next);
                    }}
                  >
                    <span className={styles.chevron} aria-hidden="true" />
                    {t(`notifications.group.${g}`)}
                    <span className={styles.total}>{items.length}</span>
                  </button>
                </h2>
                <div id={`${id}-${g}`} hidden={!open}>
                  <ul className={styles.list}>
                    {items.slice(0, upTo).map((n) => (
                      <NotificationRow
                        key={n.key}
                        notification={n}
                        siteName={siteName(n)}
                        busy={busy}
                        onOpen={() => {
                          if (!n.read) void act("read", [n]);
                        }}
                        onSnooze={(until) => {
                          void act("snooze", [n], until);
                        }}
                        onClear={() => {
                          void act("clear", [n]);
                        }}
                        onRestore={() => {
                          void act("restore", [n]);
                        }}
                      >
                        <label className={styles.pickOne}>
                          <input
                            type="checkbox"
                            aria-label={t("notifications.select", { what: notificationText(n) })}
                            checked={picked.has(n.key)}
                            onChange={(e) => {
                              const next = new Set(picked);
                              if (e.target.checked) next.add(n.key);
                              else next.delete(n.key);
                              setPicked(next);
                            }}
                          />
                        </label>
                      </NotificationRow>
                    ))}
                  </ul>
                  {items.length > upTo ? (
                    <button
                      type="button"
                      className={styles.action}
                      onClick={() => {
                        setShown({ ...shown, [g]: upTo + PAGE });
                      }}
                    >
                      {t("notifications.show_more", { count: items.length - upTo })}
                    </button>
                  ) : null}
                </div>
              </section>
            );
          })}
          {list.data.missing.length === 0 ? null : (
            <Note tone="amber">
              {t("notifications.missing", {
                groups: list.data.missing.map((g) => t(`notifications.group.${g}`)).join(", "),
              })}
            </Note>
          )}
          <Choices muted={list.data.muted} />
          <p>
            <Link to="/">{t("notifications.home")}</Link>
          </p>
        </>
      )}
    </>
  );
}
