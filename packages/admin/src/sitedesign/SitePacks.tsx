/**
 * Which installed packs this site's page builder offers (S-520, D-283), on
 * the Themes tab for the site's managers: each pack with a box to tick,
 * saved together (`PUT /api/sites/:id/packs`). A pack's sections are copied
 * into a page when someone uses them, so unticking one changes no page.
 * Nothing at all while no pack is installed. Names are shown as text.
 */
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckboxButton, CheckboxField } from "react-aria-components";
import { api } from "../api";
import { Button, Note } from "../components/ui";
import { t } from "../i18n";
import records from "../records/Records.module.css";
import { Problems } from "../settings/Settings";
import settings from "../settings/Settings.module.css";

interface SitePack {
  readonly key: string;
  readonly name: string;
  readonly version: string;
  readonly description?: string;
  readonly count: number;
  readonly offered: boolean;
}

export function SitePacks(props: { readonly siteId: string }) {
  const queries = useQueryClient();
  const path = `/api/sites/${encodeURIComponent(props.siteId)}/packs`;
  // Beside "packs", so installing or removing one asks again.
  const key = ["packs", "site", props.siteId];
  const packs = useQuery({
    queryKey: key,
    queryFn: async () => (await api<{ packs: SitePack[] }>(path)).packs,
  });
  const [picked, setPicked] = useState<ReadonlySet<string>>();
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<unknown>();
  // A list that can't be read is said quietly: the tab's own work goes on.
  if (packs.error !== null) return <p className={records.meta}>{t("site_packs.unread")}</p>;
  if (packs.data === undefined || packs.data.length === 0) return null;
  const chosen = picked ?? new Set(packs.data.filter((p) => p.offered).map((p) => p.key));

  async function save() {
    setBusy(true);
    setDone(false);
    setError(undefined);
    try {
      const saved = await api<{ packs: SitePack[] }>(path, {
        method: "PUT",
        // One removed since it was ticked is no longer there to offer.
        body: { offered: [...chosen].filter((k) => packs.data?.some((p) => p.key === k)) },
      });
      queries.setQueryData(key, saved.packs);
      setPicked(undefined);
      setDone(true);
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={records.panel} aria-labelledby="site-packs-title">
      <h2 id="site-packs-title" className={records.sectionTitle}>
        {t("site_packs.title")}
      </h2>
      <p className={records.meta}>{t("site_packs.lead")}</p>
      {packs.data.map((p) => (
        <div key={p.key}>
          <CheckboxField
            isSelected={chosen.has(p.key)}
            onChange={(on) => {
              const next = new Set(chosen);
              if (on) next.add(p.key);
              else next.delete(p.key);
              setDone(false);
              setPicked(next);
            }}
          >
            <CheckboxButton className={settings.check}>
              <span className={settings.box} aria-hidden="true" />
              {p.name}
            </CheckboxButton>
          </CheckboxField>
          <p className={records.meta}>
            {t("packs.version", { version: p.version, count: p.count })}
            {p.description === undefined ? null : `. ${p.description}`}
          </p>
        </div>
      ))}
      <div className={settings.row}>
        <Button
          variant="primary"
          isDisabled={busy || picked === undefined}
          onPress={() => void save()}
        >
          {t("site_packs.save")}
        </Button>
      </div>
      <Problems error={error} />
      <div aria-live="polite">
        {done ? <Note tone="green">{t("site_packs.saved")}</Note> : null}
      </div>
    </section>
  );
}
