/**
 * Settings › Collection profiles (T-177, D-481; system managers): the
 * ready-made starter sets by kind of collection (local history, fine art,
 * anthropology and archaeology, natural history, a small library). Each is
 * a set of templates and record types; choosing one adds what the
 * organization lacks (its ready-made reports among it, S-489) and changes or removes nothing, so a second profile can
 * be added beside the first at any time and no record is touched. The server
 * decides everything and wants a recent sign-in; this screen shows its
 * answers. Fetched when opened (ProfilesLazy.tsx).
 */
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, api, problemText } from "../api";
import { Button, Note } from "../components/ui";
import { t } from "../i18n";
import { SettingsTitle } from "./SettingsTitle";
import { useReauthenticated } from "../people/Reauth";
import styles from "../people/People.module.css";

export const PROFILES_KEY = ["settings", "profiles"] as const;

export type ProfileState = "applied" | "partly" | "not_applied";

export interface ProfileRow {
  readonly key: string;
  readonly label: string;
  readonly description: string;
  readonly state: ProfileState;
  readonly templates: readonly string[];
  readonly recordTypes: readonly { readonly key: string; readonly label: string }[];
  /** The starter working stages it offers (S-483); older servers send none. */
  readonly stageSets?: readonly {
    readonly key: string;
    readonly label: string;
    readonly stages: readonly string[];
    /** The organization has a stage set for its kind already: it isn't added. */
    readonly kindHasSet: boolean;
  }[];
  /** The ready-made reports it brings (S-489); older servers send none. */
  readonly reports?: readonly {
    readonly key: string;
    readonly name: string;
    /** The organization has it already. */
    readonly has: boolean;
  }[];
}

export interface ProfilesView {
  readonly default: string;
  readonly profiles: readonly ProfileRow[];
}

export interface ProfilesApplied {
  readonly createdTemplates: readonly string[];
  readonly keptTemplates: readonly string[];
  readonly createdRecordTypes: readonly string[];
  readonly keptRecordTypes: readonly { readonly key: string; readonly different: boolean }[];
  /** Starter stage sets added (S-483); older servers send none. */
  readonly createdStageSets?: readonly string[];
  /** Ready-made reports added, and those left out for a missing field (S-489). */
  readonly createdReports?: readonly string[];
  readonly unfitReports?: readonly string[];
}

const STATE_KEYS: Readonly<Record<ProfileState, string>> = {
  applied: "admin.settings.profiles.state.applied",
  partly: "admin.settings.profiles.state.partly",
  not_applied: "admin.settings.profiles.state.not_applied",
};

/** The body that applies the profiles chosen, in the order the screen lists them. */
export function applyBody(
  rows: readonly ProfileRow[],
  chosen: ReadonlySet<string>,
): { profiles: string[] } {
  return { profiles: rows.filter((r) => chosen.has(r.key)).map((r) => r.key) };
}

export function Profiles() {
  const queries = useQueryClient();
  const reauth = useReauthenticated(t("admin.settings.profiles.reauth"));
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [done, setDone] = useState<ProfilesApplied>();
  const view = useQuery({
    queryKey: PROFILES_KEY,
    queryFn: () => api<ProfilesView>("/api/profiles"),
    retry: false,
  });
  const title = (
    <SettingsTitle className={styles.panelTitle}>
      {t("admin.settings.profiles.title")}
    </SettingsTitle>
  );
  if (view.error !== null) {
    return (
      <>
        {title}
        <Note tone="amber" alert>
          {t("admin.settings.profiles.unreadable", { problem: problemText(view.error) })}
        </Note>
      </>
    );
  }
  const v = view.data;
  if (v === undefined) {
    return (
      <>
        {title}
        <p className={styles.muted} role="status">
          {t("common.loading")}
        </p>
      </>
    );
  }

  function toggle(key: string, on: boolean) {
    const next = new Set(chosen);
    if (on) next.add(key);
    else next.delete(key);
    setChosen(next);
  }

  async function apply() {
    if (busy || v === undefined || chosen.size === 0) return;
    setBusy(true);
    setProblem(undefined);
    setDone(undefined);
    try {
      await reauth.run(async () => {
        try {
          const reply = await api<ProfilesApplied>("/api/profiles", {
            method: "POST",
            body: applyBody(v.profiles, chosen),
          });
          setDone(reply);
          setChosen(new Set());
          await queries.invalidateQueries({ queryKey: PROFILES_KEY });
          await queries.invalidateQueries({ queryKey: ["templates"] });
          await queries.invalidateQueries({ queryKey: ["record-types"] });
          await queries.invalidateQueries({ queryKey: ["saved-reports"] });
        } catch (error) {
          if (error instanceof ApiError && error.code === "reauthentication_required") throw error;
          setProblem(problemText(error));
        }
      });
    } catch {
      // The sign-in was cancelled; nothing was sent.
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {title}
      <p>{t("admin.settings.profiles.intro")}</p>
      <ul className={styles.list}>
        {v.profiles.map((p) => (
          <li key={p.key}>
            <label>
              <input
                type="checkbox"
                checked={chosen.has(p.key)}
                onChange={(event) => {
                  toggle(p.key, event.currentTarget.checked);
                }}
              />{" "}
              <strong>{p.label}</strong>
              {p.key === v.default ? ` ${t("admin.settings.profiles.default")}` : ""} (
              {t(STATE_KEYS[p.state])})
            </label>
            <p className={styles.muted}>{p.description}</p>
            <p className={styles.muted}>
              {t("admin.settings.profiles.record_types", {
                types: p.recordTypes.map((r) => r.label).join(", "),
              })}
            </p>
            {(p.reports ?? []).length === 0 ? null : (
              <p className={styles.muted}>
                {t("admin.settings.profiles.reports", {
                  reports: (p.reports ?? [])
                    .map((r) =>
                      r.has ? t("admin.settings.profiles.report_has", { name: r.name }) : r.name,
                    )
                    .join(", "),
                })}
              </p>
            )}
            {(p.stageSets ?? []).map((set) => (
              <p key={set.key} className={styles.muted}>
                {t(
                  set.kindHasSet
                    ? "admin.settings.profiles.stage_set_kept"
                    : "admin.settings.profiles.stage_set",
                  { label: set.label, stages: set.stages.join(" → ") },
                )}
              </p>
            ))}
          </li>
        ))}
      </ul>
      <p>
        <Button
          variant="primary"
          isDisabled={busy || chosen.size === 0}
          onPress={() => {
            void apply();
          }}
        >
          {t("admin.settings.profiles.apply")}
        </Button>
      </p>
      {problem === undefined ? null : (
        <Note tone="amber" alert>
          {problem}
        </Note>
      )}
      {done === undefined ? null : (
        <Note tone="green">
          {t("admin.settings.profiles.done", {
            templates: done.createdTemplates.length,
            types: done.createdRecordTypes.length,
            kept: done.keptTemplates.length + done.keptRecordTypes.length,
          })}
          {(done.createdStageSets ?? []).length > 0
            ? ` ${t("admin.settings.profiles.done_stage_sets", {
                count: (done.createdStageSets ?? []).length,
              })}`
            : ""}
          {(done.createdReports ?? []).length > 0
            ? ` ${t("admin.settings.profiles.done_reports", {
                count: (done.createdReports ?? []).length,
              })}`
            : ""}
          {(done.unfitReports ?? []).length > 0
            ? ` ${t("admin.settings.profiles.unfit_reports", {
                count: (done.unfitReports ?? []).length,
              })}`
            : ""}
        </Note>
      )}
      {reauth.form}
    </>
  );
}
