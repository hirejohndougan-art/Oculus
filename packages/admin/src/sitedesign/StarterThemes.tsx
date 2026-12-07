/**
 * The designed themes that come with Oculus and aren't installed yet
 * (T-081c, T-110c, D-217), on the Themes tab for system managers: each with
 * a preview swatch of its colours, its description and its notes (which
 * Pages-tab block suits it), installed with one click (`POST
 * /api/themes/starters/:key`) or all at once ("Install all", `POST
 * /api/themes/starters`), through the same checks and permission as any
 * theme file, after entering the password again when the sign-in isn't
 * recent. Reading Room is always installed, so it is not listed here.
 * Names, descriptions and notes are shown as text; colours only as checked
 * swatches.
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
import { Swatch } from "./Swatch";
import { ThemePreview } from "./ThemePreview";

interface Starter {
  readonly key: string;
  readonly name: string;
  readonly version?: string;
  readonly description?: string;
  readonly notes?: string;
  readonly colors?: Readonly<Record<string, string>>;
}

/** The colours a swatch shows, as on the installed themes' cards. */
const SWATCH_ROLES = ["page", "surface", "accent", "headerBackground", "text"] as const;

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

  async function install(path: string, message: (installed: number) => string) {
    setDone(undefined);
    setError(undefined);
    setBusy(true);
    try {
      await reauth.run(async () => {
        const reply = await api<{ installed?: string[] }>(path, { body: {} });
        setDone(message(reply.installed?.length ?? 1));
      });
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
      // Also after a refusal: "Install all" may have installed some first.
      await queries.invalidateQueries({ queryKey: ["themes"] });
    }
  }

  const count = list.length;
  return (
    <section className={records.panel} aria-labelledby="starters-title">
      <h2 id="starters-title" className={records.sectionTitle}>
        More themes
      </h2>
      <p className={records.meta}>
        Themes that come with Oculus and aren&apos;t installed yet. Installing one lets every site
        choose it; nothing changes on a site until its managers choose it.
      </p>
      {count > 1 ? (
        <div className={settings.row}>
          <Button
            isDisabled={busy}
            onPress={() => {
              void install(
                "/api/themes/starters",
                (n) =>
                  `${String(n)} theme${n === 1 ? " is" : "s are"} installed. Sites can choose them now.`,
              );
            }}
          >
            {`Install all ${String(count)} themes`}
          </Button>
        </div>
      ) : null}
      <ul className={styles.themeList}>
        {list.map((starter) => (
          <li key={starter.key} className={styles.themeCard}>
            <ThemePreview
              themeKey={starter.key}
              {...(starter.version === undefined ? {} : { version: starter.version })}
            />
            {starter.colors === undefined ? null : (
              <div className={styles.swatches}>
                {SWATCH_ROLES.map((role) => (
                  <Swatch key={role} color={starter.colors?.[role] ?? ""} />
                ))}
              </div>
            )}
            <h3 className={styles.themeName}>{starter.name}</h3>
            {starter.description === undefined ? null : (
              <p className={records.meta}>{starter.description}</p>
            )}
            {starter.notes === undefined || starter.notes === "" ? null : (
              <p className={records.meta}>{starter.notes}</p>
            )}
            <div className={settings.row}>
              <Button
                variant="secondary"
                isDisabled={busy}
                onPress={() => {
                  void install(
                    `/api/themes/starters/${encodeURIComponent(starter.key)}`,
                    () => `${starter.name} is installed. Sites can choose it now.`,
                  );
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
      {/* Always in the page, so the message is announced when it appears. */}
      <div aria-live="polite">{done === undefined ? null : <Note tone="green">{done}</Note>}</div>
    </section>
  );
}
