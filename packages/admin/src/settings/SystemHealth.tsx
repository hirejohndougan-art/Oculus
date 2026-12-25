/**
 * System settings › Health (T-111c, D-238): what this host lets Oculus do.
 * For each feature, the way in use, what fell back and why, and a plain
 * fix — from the host check (T-111a), which tries each thing for real.
 * System managers only. It shows the last saved check (T-111d: Oculus checks
 * at start when a day has passed or after an update, and on asking), with
 * what changed since the one before; with none saved yet it checks at once.
 * "Check now" checks again.
 */
import { useEffect } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import { Button, Note } from "../components/ui";
import records from "../records/Records.module.css";
import { SavedPages } from "./SavedPages";
import { Problems as Refusals } from "./Settings";
import styles from "./Settings.module.css";
import { t } from "../i18n";
import { tx } from "../tx";

export type HostStatus = "ok" | "fallback" | "warning" | "stop";

export interface HostProbe {
  readonly feature: string;
  readonly label: string;
  readonly status: HostStatus;
  readonly using: string;
  readonly detail: string;
  readonly fix?: string;
}

/** A saved result (T-111d). */
export interface SavedHostCheck extends HostProbe {
  readonly previous?: { readonly status: HostStatus; readonly using: string; readonly at: string };
  readonly checkedAt: string;
  readonly version: string;
}

const KEY = ["system-health"] as const;

const STATUS: Readonly<
  Record<HostStatus, { readonly word: string; readonly tone: "green" | "blue" | "amber" }>
> = {
  ok: {
    get word() {
      return t("admin.settings.system_health.works");
    },
    tone: "green",
  },
  fallback: {
    get word() {
      return t("admin.settings.system_health.works_another_way");
    },
    tone: "blue",
  },
  warning: {
    get word() {
      return t("admin.settings.system_health.something_is_missing");
    },
    tone: "amber",
  },
  stop: {
    get word() {
      return t("admin.settings.system_health.can_t_work_here");
    },
    tone: "amber",
  },
};

/** The order a person reads them in: what stops Oculus first. */
const ORDER: Readonly<Record<HostStatus, number>> = { stop: 0, warning: 1, fallback: 2, ok: 3 };

export function summaryOf(probes: readonly HostProbe[]): {
  readonly tone: "green" | "amber";
  readonly text: string;
} {
  const stops = probes.filter((p) => p.status === "stop").length;
  const warnings = probes.filter((p) => p.status === "warning").length;
  if (stops > 0) {
    return {
      tone: "amber",
      text: t("admin.settings.system_health.n_things_stop_oculus_from_working", { stops }),
    };
  }
  if (warnings > 0) {
    return {
      tone: "amber",
      text: t("admin.settings.system_health.oculus_works_here_n_things_are", { warnings }),
    };
  }
  return {
    tone: "green",
    text: t("admin.settings.system_health.everything_oculus_needs_works_here"),
  };
}

export function SystemHealth() {
  const queries = useQueryClient();
  const saved = useQuery({
    queryKey: KEY,
    queryFn: () => api<{ checks: readonly SavedHostCheck[] }>("/api/system/health"),
    retry: false,
  });
  const check = useMutation({
    mutationFn: () =>
      api<{ checks: readonly SavedHostCheck[] }>("/api/system/health", { method: "POST" }),
    onSuccess: (data) => {
      queries.setQueryData(KEY, data);
    },
  });
  // Nothing saved yet (a new install): check at once.
  const none = saved.data?.checks.length === 0;
  const { mutate, isIdle } = check;
  useEffect(() => {
    if (none && isIdle) mutate();
  }, [none, isIdle, mutate]);
  const checks = saved.data?.checks ?? [];
  const probes = [...checks].sort((a, b) => ORDER[a.status] - ORDER[b.status]);
  const summary = checks.length === 0 ? undefined : summaryOf(checks);
  const last = checks[0];
  const busy = check.isPending;
  return (
    <>
      <section className={records.panel} aria-labelledby="health-title" aria-busy={busy}>
        <h2 id="health-title" className={records.sectionTitle}>
          {t("admin.settings.system_health.health")}
        </h2>
        <p className={records.lead}>
          {t("admin.settings.system_health.what_this_server_lets_oculus")}
        </p>
        <div className={records.actions}>
          <Button
            variant="secondary"
            isDisabled={busy}
            onPress={() => {
              check.mutate();
            }}
          >
            {busy
              ? t("admin.settings.system_health.checking")
              : t("admin.settings.system_health.check_now")}
          </Button>
          {last === undefined ? null : (
            <span className={records.lead}>
              {t("admin.settings.system_health.last_checked_value_oculus_version", {
                value: new Date(last.checkedAt).toLocaleString(),
                version: last.version,
              })}
            </span>
          )}
        </div>
        <Refusals error={check.error} />
        {saved.data === undefined || (none && checks.length === 0) ? (
          saved.error === null && check.error === null ? (
            <p role="status">{t("admin.settings.system_health.checking_this_can_take_up")}</p>
          ) : (
            <Refusals error={saved.error} />
          )
        ) : (
          <>
            {summary === undefined ? null : (
              <div role="status">
                <Note tone={summary.tone}>{summary.text}</Note>
              </div>
            )}
            <ul
              className={styles.fieldList}
              aria-label={t("admin.settings.system_health.each_feature")}
            >
              {probes.map((p) => (
                <li key={p.feature + p.label}>
                  <h3 className={records.sectionTitle}>{p.label}</h3>
                  <Note tone={STATUS[p.status].tone}>
                    <strong>{STATUS[p.status].word}.</strong>{" "}
                    {p.using === "none" ? null : (
                      <>{t("admin.settings.system_health.in_use_using", { using: p.using })} </>
                    )}
                    {p.detail}
                  </Note>
                  {p.previous === undefined ? null : (
                    <p>
                      {tx("admin.settings.system_health.name_to_locale_date_string_it", {
                        name: <strong>{t("admin.settings.system_health.changed")}</strong>,
                        toLocaleDateString: new Date(p.previous.at).toLocaleDateString(),
                        word: STATUS[p.previous.status].word,
                        using: p.previous.using,
                      })}
                    </p>
                  )}
                  {p.fix === undefined || p.status === "ok" ? null : (
                    <p>
                      <strong>
                        {p.status === "fallback"
                          ? t("admin.settings.system_health.to_do_better")
                          : t("admin.settings.system_health.how_to_fix")}
                      </strong>
                      {p.fix}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
      <SavedPages />
    </>
  );
}
