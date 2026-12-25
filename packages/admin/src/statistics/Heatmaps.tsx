/**
 * `/sites/:siteId/statistics/heatmaps` (T-203, D-970): the public pages with
 * clicks counted, each opening its click map on the public site (with the
 * edit bar's single-use pass) as seen on a computer, a tablet or a phone.
 *
 * STAFF ONLY. Every value is shown as text.
 */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useParams } from "react-router";
import { ApiError, api, problemText } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import { newTab, passLink } from "../frame/openPublic";
import { t } from "../i18n";
import records from "../records/Records.module.css";
import { StatisticsNav } from "./StatisticsNav";
import { deviceWords } from "./Visitors";
import type { InsightSettingsReply } from "./InsightSettings";

interface HeatPages {
  readonly pages: readonly {
    readonly address: string;
    readonly title: string | null;
    readonly count: number;
  }[];
}

const DEVICES = ["desktop", "tablet", "phone"] as const;

export function Heatmaps() {
  const { siteId = "" } = useParams();
  const [problem, setProblem] = useState<string | null>(null);
  const base = `/api/sites/${encodeURIComponent(siteId)}`;
  const list = useQuery({
    queryKey: ["site", siteId, "heatmaps"],
    queryFn: () => api<HeatPages>(`${base}/heatmaps`, { site: siteId }),
    retry: false,
  });
  const settings = useQuery({
    queryKey: ["site", siteId, "insight-settings"],
    queryFn: () => api<InsightSettingsReply>(`${base}/insight-settings`, { site: siteId }),
    retry: false,
  });

  async function open(address: string, device: string) {
    setProblem(null);
    // Opened now, while the press still counts as the person's own.
    const tab = newTab();
    try {
      const reply = await api<{ url: string }>(`${base}/editor-pass`, {
        method: "POST",
        body: { path: `/site/heatmap/${device}${address}` },
      });
      const link = passLink(reply.url);
      if (link === undefined || tab === undefined) {
        tab?.close();
        setProblem(t("insights.heatmaps.not_opened"));
        return;
      }
      tab.location.href = link;
    } catch (error) {
      tab?.close();
      setProblem(
        error instanceof ApiError && error.code === "no_public_host"
          ? t("admin.sitedesign.open_site.this_site_has_no_public_address")
          : problemText(error),
      );
    }
  }

  if (list.error instanceof ApiError && list.error.status === 404) {
    return (
      <section aria-labelledby="heatmaps-title">
        <h1 id="heatmaps-title">{t("insights.nav.heatmaps")}</h1>
        <Note tone="amber">{t("statistics.not_yours")}</Note>
      </section>
    );
  }
  const site = settings.data?.site;
  const pages = list.data?.pages;
  return (
    <section aria-labelledby="heatmaps-title">
      <h1 id="heatmaps-title">{t("insights.nav.heatmaps")}</h1>
      <StatisticsNav siteId={siteId} />
      <p className={records.meta}>{t("insights.heatmaps.lead")}</p>
      {site !== undefined && !(site.counting && site.heatmaps) ? (
        <Note tone="blue">
          {t("insights.heatmaps.off")}{" "}
          <TextLink href={`/sites/${siteId}/statistics/settings`}>{t("insights.turn_on")}</TextLink>
        </Note>
      ) : null}
      {problem === null && list.error === null ? null : (
        <Note tone="amber" alert>
          {problem ?? problemText(list.error)}
        </Note>
      )}
      {pages === undefined ? null : pages.length === 0 ? (
        <p>{t("insights.heatmaps.none")}</p>
      ) : (
        <div className={records.tableWrap}>
          <table className={records.table}>
            <thead>
              <tr>
                <th scope="col">{t("insights.heatmaps.page")}</th>
                <th scope="col">{t("insights.clicks")}</th>
                <th scope="col">{t("insights.heatmaps.open")}</th>
              </tr>
            </thead>
            <tbody>
              {pages.map((p) => {
                const name = p.address === "/" ? t("statistics.home_page") : (p.title ?? p.address);
                return (
                  <tr key={p.address}>
                    <th scope="row">
                      {name}
                      {name === p.address ? null : <div className={records.meta}>{p.address}</div>}
                    </th>
                    <td>{p.count.toLocaleString()}</td>
                    <td>
                      <div className={records.actions}>
                        {DEVICES.map((device) => (
                          <Button
                            key={device}
                            variant="secondary"
                            aria-label={t("insights.heatmaps.open_one", {
                              page: name,
                              device: deviceWords(device),
                            })}
                            onPress={() => void open(p.address, device)}
                          >
                            {deviceWords(device)}
                          </Button>
                        ))}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
