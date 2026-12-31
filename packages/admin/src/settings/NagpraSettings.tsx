/**
 * Settings › NAGPRA tools (T-171b3, D-602; system managers turn them on):
 * whether the organization offers the NAGPRA mark and consents. Off by
 * default. Turning them off hides the tools, never a marked record: a mark
 * keeps a record from the public whatever this says. The server decides
 * who may change it. Fetched when opened (the admin's first-load budget).
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, problemText } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import { t } from "../i18n";
import { SettingsTitle } from "./SettingsTitle";
import records from "../records/Records.module.css";

export const NAGPRA_SETTINGS_KEY = ["nagpra", "settings"] as const;

export interface NagpraSettingsView {
  readonly enabled: boolean;
  readonly canChange: boolean;
}

export function NagpraSettings() {
  const queries = useQueryClient();
  const read = useQuery({
    queryKey: NAGPRA_SETTINGS_KEY,
    queryFn: () => api<NagpraSettingsView>("/api/nagpra/settings"),
    retry: false,
  });
  const change = useMutation({
    mutationFn: (enabled: boolean) =>
      api<NagpraSettingsView>("/api/nagpra/settings", { method: "PUT", body: { enabled } }),
    onSuccess: (reply) => {
      queries.setQueryData(NAGPRA_SETTINGS_KEY, reply);
    },
  });
  const view = read.data;
  return (
    <section className={records.panel} aria-labelledby="nagpra-settings-title">
      <SettingsTitle id="nagpra-settings-title" className={records.sectionTitle}>
        {t("nagpra.settings.title")}
      </SettingsTitle>
      <p className={records.meta}>{t("nagpra.settings.help")}</p>
      {view === undefined ? (
        read.isError ? (
          <Note tone="amber" alert>
            {problemText(read.error)}
          </Note>
        ) : (
          <p role="status">{t("common.loading")}</p>
        )
      ) : (
        <>
          <div aria-live="polite">
            <Note tone="blue">
              {view.enabled ? t("nagpra.settings.on") : t("nagpra.settings.off")}
            </Note>
          </div>
          <p className={records.meta}>{t("nagpra.settings.marks_stay")}</p>
          {view.enabled ? (
            <p>
              <TextLink href="/nagpra/documents">{t("nagpra.docs.title")}</TextLink>
            </p>
          ) : null}
          {view.canChange ? (
            <div className={records.actions}>
              <Button
                variant="secondary"
                isDisabled={change.isPending}
                onPress={() => {
                  change.mutate(!view.enabled);
                }}
              >
                {view.enabled ? t("nagpra.settings.turn_off") : t("nagpra.settings.turn_on")}
              </Button>
            </div>
          ) : (
            <p className={records.meta}>{t("nagpra.settings.system_managers")}</p>
          )}
          {change.isError ? (
            <Note tone="amber" alert>
              {problemText(change.error)}
            </Note>
          ) : null}
        </>
      )}
    </section>
  );
}
