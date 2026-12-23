/**
 * "Show on these sites" (T-122, D-288), on a record's screen for people who
 * may edit or publish it: the organization's sites the published record
 * shows on, its home site always ticked. Ticking a site shows the record
 * there at once, exactly as its home site shows it to the public (never
 * staff-only fields); unticking takes it off that site. Only sites the
 * person may tick or untick are offered (publishing both the record and the
 * other site); others are listed only while the record shows there.
 * Withdrawing the record takes it off every site, and publishing it again
 * shows it on its home site only. The server decides every permission.
 */
import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckboxButton, CheckboxField } from "react-aria-components";
import { ApiError, api, problemText } from "../api";
import { Note } from "../components/ui";
import settings from "../settings/Settings.module.css";
import { issuesIn, whenText } from "../records/model";
import styles from "../records/Records.module.css";
import { t } from "../i18n";

interface SiteChoice {
  readonly siteId: string;
  readonly name: string;
  readonly shown: boolean;
  readonly home: boolean;
  readonly shownAt: string | null;
  readonly canChange: boolean;
}

interface RecordSites {
  readonly recordId: string;
  readonly published: boolean;
  readonly sites: readonly SiteChoice[];
}

export const recordSitesKey = (recordId: string) => ["record", recordId, "sites"] as const;

const PROBLEMS: Readonly<Record<string, string>> = {
  get not_published() {
    return t("admin.shares.site_showings_panel.only_a_published_record_is");
  },
  get home_site() {
    return t("admin.shares.site_showings_panel.a_published_record_always_shows_on");
  },
};

export function SiteShowingsPanel(props: {
  readonly siteId: string;
  readonly recordId: string;
  /** The record's state on screen; the list is read again when it changes. */
  readonly published: boolean;
}) {
  const queries = useQueryClient();
  const sites = useQuery({
    queryKey: [...recordSitesKey(props.recordId), props.published],
    queryFn: () =>
      api<RecordSites>(`/api/records/${encodeURIComponent(props.recordId)}/sites`, {
        site: props.siteId,
      }),
    // 403: the person may only view the record; the panel then stays away.
    retry: false,
  });
  const [status, setStatus] = useState<{ tone: "green" | "amber"; text: string }>();
  const [busy, setBusy] = useState(false);
  // A ref, not only state: a second press before the re-render must not send twice.
  const sending = useRef(false);
  const statusRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (status !== undefined) statusRef.current?.focus();
  }, [status]);

  async function change(site: SiteChoice, show: boolean) {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    let result: { tone: "green" | "amber"; text: string };
    try {
      const path = `/api/records/${encodeURIComponent(props.recordId)}/sites`;
      if (show) {
        await api(path, { method: "POST", body: { siteId: site.siteId }, site: props.siteId });
      } else {
        await api(`${path}/${encodeURIComponent(site.siteId)}`, {
          method: "DELETE",
          site: props.siteId,
        });
      }
      result = {
        tone: "green",
        text: show
          ? t("admin.shares.site_showings_panel.shown_on_site_its_visitors_see", {
              site: site.name,
            })
          : t("admin.shares.site_showings_panel.no_longer_shown_on_site", { site: site.name }),
      };
    } catch (error) {
      const code =
        error instanceof ApiError && error.status === 422
          ? issuesIn(error.body)[0]?.code
          : undefined;
      result = {
        tone: "amber",
        text:
          (code !== undefined && Object.hasOwn(PROBLEMS, code) ? PROBLEMS[code] : undefined) ??
          problemText(error),
      };
    }
    await queries.invalidateQueries({ queryKey: recordSitesKey(props.recordId) });
    setStatus(result);
    setBusy(false);
    sending.current = false;
  }

  // Someone who may only view the record: nothing to show or change here.
  if (sites.isError && sites.error instanceof ApiError && sites.error.status === 403) return null;

  return (
    <section className={styles.panel} aria-labelledby="site-showings-title">
      <h2 id="site-showings-title" className={styles.sectionTitle}>
        {t("admin.shares.site_showings_panel.show_on_these_sites")}
      </h2>
      <p className={styles.meta}>
        {t("admin.shares.site_showings_panel.a_published_record_always_shows")}
      </p>
      <div ref={statusRef} tabIndex={-1} aria-live="polite" aria-atomic="true">
        {status === undefined ? null : <Note tone={status.tone}>{status.text}</Note>}
      </div>
      {sites.isPending ? (
        <p role="status">{t("admin.shares.site_showings_panel.loading_the_sites_it_shows")}</p>
      ) : sites.isError ? (
        <Note tone="amber" alert>
          {t("admin.shares.site_showings_panel.the_list_of_sites_couldn_t", {
            problem: problemText(sites.error),
          })}
        </Note>
      ) : !sites.data.published ? (
        <p>{t("admin.shares.site_showings_panel.only_a_published_record_is")}</p>
      ) : (
        <ul
          className={styles.versions}
          aria-label={t("admin.shares.site_showings_panel.sites_this_record_shows_on")}
        >
          {sites.data.sites.map((site) => (
            <li key={site.siteId} className={styles.version}>
              <CheckboxField
                isSelected={site.shown}
                isDisabled={!site.canChange || busy}
                onChange={(show) => void change(site, show)}
              >
                <CheckboxButton className={settings.check}>
                  <span className={settings.box} aria-hidden="true" />
                  {site.name}
                  {site.home ? t("admin.shares.site_showings_panel.home_site_always_shown") : ""}
                </CheckboxButton>
              </CheckboxField>
              {site.shownAt === null ? null : (
                <span>
                  {t("admin.shares.site_showings_panel.shown_since_shown_at", {
                    shownAt: whenText(site.shownAt),
                  })}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
