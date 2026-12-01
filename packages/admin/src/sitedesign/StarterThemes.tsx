/**
 * The starter themes a system manager hasn't installed yet (T-081c), on the
 * Themes tab: each installed with one click (`POST
 * /api/themes/starters/:key`), through the same checks and permission as
 * any theme file, after entering the password again when the sign-in isn't
 * recent. Names and descriptions are shown as text.
 */
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import { Button, Note } from "../components/ui";
import { useReauthenticated } from "../people/Reauth";
import records from "../records/Records.module.css";
import { Problems } from "../settings/Settings";
import settings from "../settings/Settings.module.css";
import styles from "./SiteDesign.module.css";

interface Starter {
  readonly key: string;
  readonly name: string;
  readonly description?: string;
}

export function StarterThemes() {
  const queries = useQueryClient();
  const reauth = useReauthenticated("To install a theme");
  const [done, setDone] = useState<string>();
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  const starters = useQuery({
    queryKey: ["themes", "starters"],
    queryFn: async () => (await api<{ starters: Starter[] }>("/api/themes/starters")).starters,
  });
  const list = starters.data ?? [];
  if (list.length === 0 && done === undefined) return null;

  async function install(starter: Starter) {
    setDone(undefined);
    setError(undefined);
    setBusy(true);
    try {
      await reauth.run(async () => {
        await api(`/api/themes/starters/${encodeURIComponent(starter.key)}`, { body: {} });
        setDone(`${starter.name} is installed. Sites can choose it now.`);
        await queries.invalidateQueries({ queryKey: ["themes"] });
      });
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={records.panel} aria-labelledby="starters-title">
      <h2 id="starters-title" className={records.sectionTitle}>
        Starter themes
      </h2>
      <p className={records.meta}>
        Themes that come with Oculus and aren&apos;t installed yet. Installing one lets every site
        choose it.
      </p>
      <ul className={styles.themeList}>
        {list.map((starter) => (
          <li key={starter.key} className={styles.themeCard}>
            <span className={styles.themeName}>{starter.name}</span>
            {starter.description === undefined ? null : (
              <p className={records.meta}>{starter.description}</p>
            )}
            <div className={settings.row}>
              <Button
                variant="secondary"
                isDisabled={busy}
                onPress={() => {
                  void install(starter);
                }}
              >
                {`Install ${starter.name}`}
              </Button>
            </div>
          </li>
        ))}
      </ul>
      {reauth.form}
      <Problems error={error} />
      {done === undefined ? null : (
        <div aria-live="polite">
          <Note tone="green">{done}</Note>
        </div>
      )}
    </section>
  );
}
