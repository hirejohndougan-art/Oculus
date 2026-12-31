/**
 * System settings › Portal (T-161b, D-489): which of the organization's
 * sites are in the install's portal, the public site that searches the
 * published records of every organization that joins it. Putting a site in
 * is asked first (the portal names the organization and the site beside
 * their records); taking it out isn't. System managers only, after a recent
 * sign-in; the server checks every step.
 */
import { CardTable } from "../components/CardTable";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, api, problemText } from "../api";
import { Button, Note } from "../components/ui";
import { t } from "../i18n";
import { SettingsTitle } from "./SettingsTitle";
import { useReauthenticated } from "../people/Reauth";
import { ConfirmPanel } from "../records/controls";
import records from "../records/Records.module.css";

interface PortalSite {
  readonly siteId: string;
  readonly name: string;
  readonly inPortal: boolean;
  readonly joinedAt: string | null;
}

const KEY = ["system", "portal"] as const;

export function PortalSettings() {
  const queries = useQueryClient();
  const list = useQuery({
    queryKey: KEY,
    queryFn: () => api<{ sites: PortalSite[] }>("/api/system/portal"),
  });
  const reauth = useReauthenticated(t("portal.settings.reauth"));
  const [asking, setAsking] = useState<PortalSite>();
  const [status, setStatus] = useState<string>();
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function change(site: PortalSite, inPortal: boolean) {
    setBusy(true);
    setProblem(undefined);
    setStatus(undefined);
    try {
      await reauth.run(async () => {
        try {
          await api(`/api/system/portal/sites/${encodeURIComponent(site.siteId)}`, {
            method: "POST",
            body: inPortal ? { inPortal: true, confirm: true } : { inPortal: false },
          });
          setStatus(
            t(inPortal ? "portal.settings.joined" : "portal.settings.left", { site: site.name }),
          );
        } catch (error) {
          if (error instanceof ApiError && error.code === "reauthentication_required") throw error;
          setProblem(problemText(error));
        } finally {
          await queries.invalidateQueries({ queryKey: KEY });
        }
      });
    } finally {
      setAsking(undefined);
      setBusy(false);
    }
  }

  return (
    <>
      <SettingsTitle>{t("portal.settings.title")}</SettingsTitle>
      <p>{t("portal.settings.lead")}</p>
      <ConfirmPanel
        key={asking?.siteId ?? "closed"}
        isOpen={asking !== undefined}
        title={t("portal.settings.confirm.title")}
        confirmLabel={t("portal.settings.confirm.yes")}
        busy={busy}
        onCancel={() => {
          setAsking(undefined);
        }}
        onConfirm={() => {
          if (asking !== undefined) void change(asking, true);
        }}
      >
        <p>
          {asking === undefined ? null : t("portal.settings.confirm.body", { site: asking.name })}
        </p>
      </ConfirmPanel>
      {list.isPending ? (
        <p role="status">{t("portal.settings.loading")}</p>
      ) : list.isError ? (
        <Note tone="amber" alert>
          {t("portal.settings.load_failed", { problem: problemText(list.error) })}
        </Note>
      ) : (
        <div className={records.tableWrap}>
          <CardTable className={records.table}>
            <caption>{t("portal.settings.caption")}</caption>
            <thead>
              <tr>
                <th scope="col">{t("portal.settings.column.site")}</th>
                <th scope="col">{t("portal.settings.column.state")}</th>
                <th scope="col">{t("portal.settings.column.actions")}</th>
              </tr>
            </thead>
            <tbody>
              {list.data.sites.map((site) => (
                <tr key={site.siteId}>
                  <td>{site.name}</td>
                  <td>
                    {site.inPortal
                      ? t("portal.settings.in", { since: (site.joinedAt ?? "").slice(0, 10) })
                      : t("portal.settings.out")}
                  </td>
                  <td>
                    {site.inPortal ? (
                      <Button
                        variant="secondary"
                        isDisabled={busy}
                        onPress={() => void change(site, false)}
                      >
                        {t("portal.settings.leave", { site: site.name })}
                      </Button>
                    ) : (
                      <Button
                        variant="secondary"
                        isDisabled={busy}
                        onPress={() => {
                          setAsking(site);
                        }}
                      >
                        {t("portal.settings.join", { site: site.name })}
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </CardTable>
        </div>
      )}
      <div role="status">{status === undefined ? null : <Note tone="green">{status}</Note>}</div>
      <div role="alert">{problem === undefined ? null : <Note tone="amber">{problem}</Note>}</div>
      {reauth.form}
    </>
  );
}
