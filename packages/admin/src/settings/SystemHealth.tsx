/**
 * System settings › Health (T-111c, D-238): what this host lets Oculus do.
 * For each feature, the way in use, what fell back and why, and a plain
 * fix — from the host check (T-111a), which tries each thing for real.
 * System managers only. It shows the last saved check (T-111d: Oculus checks
 * at start when a day has passed or after an update, and on asking), with
 * what changed since the one before; with none saved yet it checks at once.
 * "Check now" checks again. A compact list since S-3150, with the server's
 * own settings (the secret key, the public reader) in it.
 */
import { useEffect } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import { Button, Note } from "../components/ui";
import records from "../records/Records.module.css";
import { CheckRows, type CheckRow } from "./CheckRows";
import { Problems as Refusals } from "./Settings";
import { factChecks, type SetupFacts } from "./setupFacts";
import { t } from "../i18n";
import { SettingsTitle } from "./SettingsTitle";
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

export const HEALTH_KEY = ["system-health"] as const;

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

const TONE_ORDER: Readonly<Record<CheckRow["tone"], number>> = { amber: 0, blue: 1, green: 2 };

export function summaryOf(
  probes: readonly HostProbe[],
  facts?: SetupFacts,
): {
  readonly tone: "green" | "amber";
  readonly text: string;
} {
  const stops = probes.filter((p) => p.status === "stop").length;
  const own = facts === undefined ? [] : factChecks(facts).filter((c) => c.key !== "email");
  const warnings =
    probes.filter((p) => p.status === "warning").length +
    own.filter((c) => c.state !== "passed").length;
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
    queryKey: HEALTH_KEY,
    queryFn: () => api<{ checks: readonly SavedHostCheck[] }>("/api/system/health"),
    retry: false,
  });
  const check = useMutation({
    mutationFn: () =>
      api<{ checks: readonly SavedHostCheck[] }>("/api/system/health", { method: "POST" }),
    onSuccess: (data) => {
      queries.setQueryData(HEALTH_KEY, data);
    },
  });
  // The server's own settings, in the same list (they were step 3 of "Check my setup").
  const facts = useQuery({
    queryKey: ["system-setup"],
    queryFn: () => api<SetupFacts>("/api/system/setup"),
  });
  const test = useMutation({
    mutationFn: () => api("/api/system/setup/test-email", { method: "POST", body: {} }),
  });
  // Nothing saved yet (a new install): check at once.
  const none = saved.data?.checks.length === 0;
  const { mutate, isIdle } = check;
  useEffect(() => {
    if (none && isIdle) mutate();
  }, [none, isIdle, mutate]);
  const checks = saved.data?.checks ?? [];
  const probes = [...checks].sort((a, b) => ORDER[a.status] - ORDER[b.status]);
  /** The host check tries email for real, so the bare fact is left to it. */
  const own: readonly CheckRow[] = (facts.data === undefined ? [] : factChecks(facts.data))
    .filter((c) => c.key !== "email")
    .map((c) => ({
      key: c.key,
      label: c.label,
      word: c.state === "passed" ? STATUS.ok.word : STATUS.warning.word,
      tone: c.state === "passed" ? "green" : "amber",
      body: <p>{c.detail}</p>,
    }));
  const probeRow = (p: SavedHostCheck): CheckRow => ({
    key: p.feature + p.label,
    label: p.label,
    word: STATUS[p.status].word,
    tone: STATUS[p.status].tone,
    body: (
      <>
        <p>
          {p.using === "none" ? null : (
            <>{t("admin.settings.system_health.in_use_using", { using: p.using })} </>
          )}
          {p.detail}
        </p>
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
        {p.feature === "email" && facts.data?.mailAvailable === true ? (
          <Button
            variant="secondary"
            isDisabled={test.isPending}
            onPress={() => {
              test.mutate();
            }}
          >
            {t("setup.email_send")}
          </Button>
        ) : null}
      </>
    ),
  });
  const summary = checks.length === 0 ? undefined : summaryOf(checks, facts.data);
  const last = checks[0];
  const busy = check.isPending;
  return (
    <section className={records.panel} aria-labelledby="health-title" aria-busy={busy}>
      <SettingsTitle id="health-title" className={records.sectionTitle}>
        {t("admin.settings.system_health.health")}
      </SettingsTitle>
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
          <CheckRows
            label={t("admin.settings.system_health.each_feature")}
            rows={[...own, ...probes.map(probeRow)].sort(
              (a, b) => TONE_ORDER[a.tone] - TONE_ORDER[b.tone],
            )}
          />
          {test.isSuccess ? <p role="status">{t("setup.email_sent")}</p> : null}
          <Refusals error={test.error} />
        </>
      )}
    </section>
  );
}
