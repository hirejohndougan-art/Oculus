/**
 * A site's "Shown across sites" screen (S-231, D-288): for the site's
 * managers and whole-site publishers, the site's own records shown on other
 * sites of the organization, and other sites' records shown on this one,
 * each with Stop showing (asked first). Both lists come from
 * `GET /api/sites/:id/showings`; the server decides who may read them (any
 * refusal is a 404 there, said here in words) and who may stop a showing.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, api, problemText } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import { t } from "../i18n";
import { ConfirmPanel } from "../records/controls";
import { whenText } from "../records/model";
import styles from "../records/Records.module.css";
import { isId } from "./model";

export interface SiteShowingEntry {
  readonly recordId: string;
  readonly title: string;
  readonly homeSiteId: string;
  readonly homeSiteName: string;
  readonly siteId: string;
  readonly siteName: string;
  readonly shownAt: string;
}

interface SiteShowings {
  readonly elsewhere: readonly SiteShowingEntry[];
  readonly here: readonly SiteShowingEntry[];
  readonly more: boolean;
}

/** The most entries a list holds (`MAX_SHOWINGS_LIST` on the server). */
const MAX_LIST = 200;

export const siteShowingsKey = (siteId: string) => ["site", siteId, "showings"] as const;

function ShowingsTable(props: {
  readonly caption: string;
  readonly rows: readonly SiteShowingEntry[];
  /** The other site's column: where it shows (own records) or its home (others'). */
  readonly other: "on" | "home";
  readonly link?: (row: SiteShowingEntry) => string | undefined;
  readonly actions?: (row: SiteShowingEntry) => ReactNode;
}) {
  return (
    <div className={styles.tableWrap}>
      <table className={styles.table}>
        <caption>{props.caption}</caption>
        <thead>
          <tr>
            <th scope="col">{t("showings.column.title")}</th>
            <th scope="col">
              {props.other === "on" ? t("showings.column.on") : t("showings.column.home")}
            </th>
            <th scope="col">{t("showings.column.since")}</th>
            {props.actions === undefined ? null : (
              <th scope="col">{t("showings.column.actions")}</th>
            )}
          </tr>
        </thead>
        <tbody>
          {props.rows.map((row) => {
            const href = props.link?.(row);
            return (
              <tr key={`${row.recordId}:${row.siteId}`}>
                <td>
                  {href === undefined ? row.title : <TextLink href={href}>{row.title}</TextLink>}
                </td>
                <td>{props.other === "on" ? row.siteName : row.homeSiteName}</td>
                <td>{whenText(row.shownAt)}</td>
                {props.actions === undefined ? null : (
                  <td className={styles.actions}>{props.actions(row)}</td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** `/sites/:siteId/showings`. */
export function SiteShowingsScreen(props: { readonly siteId: string; readonly siteName: string }) {
  const queries = useQueryClient();
  const lists = useQuery({
    queryKey: siteShowingsKey(props.siteId),
    queryFn: () =>
      api<SiteShowings>(`/api/sites/${encodeURIComponent(props.siteId)}/showings`, {
        site: props.siteId,
      }),
    retry: false,
  });
  const [status, setStatus] = useState<{ tone: "green" | "amber"; text: string }>();
  const [busy, setBusy] = useState(false);
  const [stopping, setStopping] = useState<SiteShowingEntry>();
  // A ref, not only state: a second press before the re-render must not send twice.
  const sending = useRef(false);
  const statusRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // The pressed button's row is gone: focus the result.
    if (status !== undefined) statusRef.current?.focus();
  }, [status]);

  async function stop(row: SiteShowingEntry) {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    let result: { tone: "green" | "amber"; text: string };
    try {
      await api(
        `/api/records/${encodeURIComponent(row.recordId)}/sites/${encodeURIComponent(props.siteId)}`,
        { method: "DELETE", site: props.siteId },
      );
      result = { tone: "green", text: t("showings.stopped", { title: row.title }) };
    } catch (error) {
      result = {
        tone: "amber",
        text:
          error instanceof ApiError && error.status === 404
            ? t("showings.already_gone")
            : problemText(error),
      };
    }
    // Buttons stay disabled until the list shows the change.
    await queries.invalidateQueries({ queryKey: siteShowingsKey(props.siteId) });
    setStopping(undefined);
    setStatus(result);
    setBusy(false);
    sending.current = false;
  }

  let body: ReactNode;
  if (lists.isPending) {
    body = <p role="status">{t("showings.loading")}</p>;
  } else if (lists.isError) {
    body =
      lists.error instanceof ApiError &&
      (lists.error.status === 404 || lists.error.status === 403) ? (
        <Note tone="blue">{t("showings.not_available")}</Note>
      ) : (
        <div className={styles.actions}>
          <Note tone="amber" alert>
            {t("showings.load_failed", { problem: problemText(lists.error) })}
          </Note>
          <Button variant="secondary" onPress={() => void lists.refetch()}>
            {t("showings.load_again")}
          </Button>
        </div>
      );
  } else {
    const { here, elsewhere, more } = lists.data;
    body = (
      <>
        {more ? <Note tone="blue">{t("showings.more", { count: MAX_LIST })}</Note> : null}
        <section className={styles.panel} aria-labelledby="showings-here-title">
          <h2 id="showings-here-title" className={styles.sectionTitle}>
            {t("showings.here.title")}
          </h2>
          {here.length === 0 ? (
            <p>{t("showings.here.none")}</p>
          ) : (
            <>
              <p className={styles.meta}>{t("showings.here.lead", { site: props.siteName })}</p>
              <ShowingsTable
                caption={t("showings.here.caption")}
                rows={here}
                other="home"
                actions={(row) => (
                  <Button
                    variant="link"
                    isDisabled={busy}
                    onPress={() => {
                      setStopping(row);
                    }}
                  >
                    {t("showings.stop", { title: row.title })}
                  </Button>
                )}
              />
            </>
          )}
        </section>
        <section className={styles.panel} aria-labelledby="showings-elsewhere-title">
          <h2 id="showings-elsewhere-title" className={styles.sectionTitle}>
            {t("showings.elsewhere.title")}
          </h2>
          {elsewhere.length === 0 ? (
            <p>{t("showings.elsewhere.none")}</p>
          ) : (
            <>
              <p className={styles.meta}>{t("showings.elsewhere.lead")}</p>
              <ShowingsTable
                caption={t("showings.elsewhere.caption")}
                rows={elsewhere}
                other="on"
                link={(row) =>
                  isId(props.siteId) && isId(row.recordId)
                    ? `/sites/${props.siteId}/records/${row.recordId}`
                    : undefined
                }
              />
            </>
          )}
        </section>
      </>
    );
  }

  return (
    <>
      <div>
        <h1 className={styles.pageTitle}>{t("showings.title")}</h1>
        <p className={styles.lead}>{t("showings.lead", { site: props.siteName })}</p>
      </div>
      <div ref={statusRef} tabIndex={-1} aria-live="polite" aria-atomic="true">
        {status === undefined ? null : <Note tone={status.tone}>{status.text}</Note>}
      </div>
      <ConfirmPanel
        key={stopping === undefined ? "closed" : `${stopping.recordId}:${stopping.siteId}`}
        isOpen={stopping !== undefined}
        title={t("showings.confirm.title")}
        confirmLabel={t("showings.confirm.yes")}
        danger
        busy={busy}
        onCancel={() => {
          setStopping(undefined);
        }}
        onConfirm={() => {
          if (stopping !== undefined) void stop(stopping);
        }}
      >
        <p>
          {stopping === undefined
            ? null
            : t("showings.confirm.body", {
                title: stopping.title,
                site: props.siteName,
                home: stopping.homeSiteName,
              })}
        </p>
      </ConfirmPanel>
      <div className={styles.stack} aria-busy={lists.isFetching}>
        {body}
      </div>
    </>
  );
}
