/**
 * System settings › Health (T-111c, D-238): what this host lets Oculus do.
 * For each feature, the way in use, what fell back and why, and a plain
 * fix — from the host check (T-111a), which tries each thing for real.
 * System managers only. Opening the screen checks; "Check again" repeats.
 */
import { useQuery } from "@tanstack/react-query";
import { api } from "../api";
import { Button, Note } from "../components/ui";
import records from "../records/Records.module.css";
import { Problems as Refusals } from "./Settings";
import styles from "./Settings.module.css";

export type HostStatus = "ok" | "fallback" | "warning" | "stop";

export interface HostProbe {
  readonly feature: string;
  readonly label: string;
  readonly status: HostStatus;
  readonly using: string;
  readonly detail: string;
  readonly fix?: string;
}

const KEY = ["system-health"] as const;

const STATUS: Readonly<
  Record<HostStatus, { readonly word: string; readonly tone: "green" | "blue" | "amber" }>
> = {
  ok: { word: "Works", tone: "green" },
  fallback: { word: "Works another way", tone: "blue" },
  warning: { word: "Something is missing", tone: "amber" },
  stop: { word: "Can't work here", tone: "amber" },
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
      text: `${String(stops)} ${stops === 1 ? "thing stops" : "things stop"} Oculus from working fully here. Fix ${stops === 1 ? "it" : "them"} first.`,
    };
  }
  if (warnings > 0) {
    return {
      tone: "amber",
      text: `Oculus works here; ${String(warnings)} ${warnings === 1 ? "thing is" : "things are"} missing.`,
    };
  }
  return { tone: "green", text: "Everything Oculus needs works here." };
}

export function SystemHealth() {
  const health = useQuery({
    queryKey: KEY,
    queryFn: () =>
      api<{ probes: readonly HostProbe[]; checkedAt: string }>("/api/system/health", {
        method: "POST",
      }),
    staleTime: 60_000,
    refetchOnWindowFocus: false,
    retry: false,
  });
  const probes = [...(health.data?.probes ?? [])].sort((a, b) => ORDER[a.status] - ORDER[b.status]);
  const summary = health.data === undefined ? undefined : summaryOf(health.data.probes);
  return (
    <section className={records.panel} aria-labelledby="health-title" aria-busy={health.isFetching}>
      <h2 id="health-title" className={records.sectionTitle}>
        Health
      </h2>
      <p className={records.lead}>
        What this server lets Oculus do. Oculus tries each thing for real and says which way it
        works here, what is missing and how to fix it. Nothing is changed, and no setting&apos;s
        value is shown.
      </p>
      <div className={records.actions}>
        <Button
          variant="secondary"
          isDisabled={health.isFetching}
          onPress={() => {
            void health.refetch();
          }}
        >
          {health.isFetching ? "Checking…" : "Check again"}
        </Button>
        {health.data === undefined ? null : (
          <span className={records.lead}>
            Checked {new Date(health.data.checkedAt).toLocaleString()}
          </span>
        )}
      </div>
      {health.data === undefined ? (
        health.error === null ? (
          <p role="status">Checking… this can take up to half a minute.</p>
        ) : (
          <Refusals error={health.error} />
        )
      ) : (
        <>
          {summary === undefined ? null : (
            <div role="status">
              <Note tone={summary.tone}>{summary.text}</Note>
            </div>
          )}
          <ul className={styles.fieldList} aria-label="Each feature">
            {probes.map((p) => (
              <li key={p.feature + p.label}>
                <h3 className={records.sectionTitle}>{p.label}</h3>
                <Note tone={STATUS[p.status].tone}>
                  <strong>{STATUS[p.status].word}.</strong>{" "}
                  {p.using === "none" ? null : <>In use: {p.using}. </>}
                  {p.detail}
                </Note>
                {p.fix === undefined || p.status === "ok" ? null : (
                  <p>
                    <strong>{p.status === "fallback" ? "To do better: " : "How to fix: "}</strong>
                    {p.fix}
                  </p>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
