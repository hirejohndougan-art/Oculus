/**
 * System settings › Problems (T-107d, D-212): what Oculus found wrong with
 * itself — server errors, failed requests, the admin's own errors, failed
 * checks — with where, the error's name, how often, and code locations.
 * Nothing private is ever in them. A system manager runs the checks, marks
 * each problem, asks Claude to diagnose it, or opens a ready-written GitHub
 * issue for a bug in Oculus's code, which they read and send themselves.
 */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import { Button, Note } from "../components/ui";
import { Choice } from "../records/controls";
import records from "../records/Records.module.css";
import { openClaude } from "../assistant/ClaudePanel";
import { Problems as Refusals } from "./Settings";
import styles from "./Settings.module.css";
import { t } from "../i18n";

interface Problem {
  readonly id: string;
  readonly source: string;
  readonly place: string;
  readonly errorName: string | null;
  readonly errorCode: string | null;
  readonly frames: readonly string[];
  readonly occurrences: number;
  readonly firstSeen: string;
  readonly lastSeen: string;
  readonly state: "open" | "diagnosed" | "fixed" | "ignored";
  readonly note: string | null;
  readonly version: number;
}

interface Check {
  readonly check: string;
  readonly ok: boolean;
  readonly detail: string;
}

const KEY = ["system-problems"] as const;
const SOURCES: Readonly<Record<string, string>> = {
  get server() {
    return t("admin.settings.system_problems.server");
  },
  get request() {
    return t("admin.settings.system_problems.a_request");
  },
  get admin() {
    return t("admin.settings.system_problems.the_admin_in_a_browser");
  },
  get job() {
    return t("admin.settings.system_problems.a_background_job");
  },
  get check() {
    return t("admin.settings.system_problems.a_check");
  },
};
const STATES = [
  {
    id: "open",
    get label() {
      return t("admin.settings.system_problems.open");
    },
  },
  {
    id: "diagnosed",
    get label() {
      return t("admin.settings.system_problems.diagnosed");
    },
  },
  {
    id: "fixed",
    get label() {
      return t("admin.settings.system_problems.fixed");
    },
  },
  {
    id: "ignored",
    get label() {
      return t("admin.settings.system_problems.ignored");
    },
  },
];

export function SystemProblems() {
  const [filter, setFilter] = useState("");
  const queries = useQueryClient();
  const list = useQuery({
    queryKey: [...KEY, filter],
    queryFn: () =>
      api<{ problems: readonly Problem[] }>(
        `/api/system/problems${filter === "" ? "" : `?state=${filter}`}`,
      ),
  });
  const checks = useMutation({
    mutationFn: () =>
      api<{ checks: readonly Check[] }>("/api/system/problems/checks", { method: "POST" }),
    onSuccess: () => {
      void queries.invalidateQueries({ queryKey: KEY });
    },
  });
  return (
    <section className={records.panel} aria-labelledby="problems-title">
      <h2 id="problems-title" className={records.sectionTitle}>
        {t("admin.settings.system_problems.problems")}
      </h2>
      <p className={records.lead}>
        {t("admin.settings.system_problems.errors_and_failed_checks_oculus")}
      </p>
      <div className={records.actions}>
        <Button
          variant="secondary"
          isDisabled={checks.isPending}
          onPress={() => {
            checks.mutate();
          }}
        >
          {t("admin.settings.system_problems.run_the_checks_now")}
        </Button>
        <Choice
          label={t("admin.settings.system_problems.show")}
          value={filter}
          options={[
            { id: "", label: t("admin.settings.system_problems.all_but_ignored") },
            ...STATES,
            { id: "all", label: t("admin.settings.system_problems.everything") },
          ]}
          onChange={setFilter}
        />
      </div>
      {checks.data === undefined ? null : (
        <ul aria-label={t("admin.settings.system_problems.check_results")}>
          {checks.data.checks.map((c) => (
            <li key={c.check}>
              <Note tone={c.ok ? "green" : "amber"}>
                <strong>{c.check}:</strong> {c.detail}
              </Note>
            </li>
          ))}
        </ul>
      )}
      <Refusals error={checks.error} />
      {list.data === undefined ? (
        list.error === null ? (
          <p role="status">{t("admin.settings.system_problems.loading")}</p>
        ) : (
          <Refusals error={list.error} />
        )
      ) : list.data.problems.length === 0 ? (
        <Note tone="green">{t("admin.settings.system_problems.no_problems_recorded")}</Note>
      ) : (
        <ul className={styles.fieldList}>
          {list.data.problems.map((p) => (
            <ProblemCard key={`${p.id}:${String(p.version)}`} problem={p} />
          ))}
        </ul>
      )}
    </section>
  );
}

function ProblemCard(props: { readonly problem: Problem }) {
  const { problem } = props;
  const queries = useQueryClient();
  const [state, setState] = useState<string>(problem.state);
  const [note, setNote] = useState(problem.note ?? "");
  const [open, setOpen] = useState(false);
  const save = useMutation({
    mutationFn: () =>
      api(`/api/system/problems/${problem.id}`, {
        method: "PUT",
        body: { state, note },
        ifMatch: problem.version,
      }),
    onSuccess: () => {
      void queries.invalidateQueries({ queryKey: KEY });
    },
  });
  const report = useQuery({
    queryKey: [...KEY, "report", problem.id, problem.version],
    queryFn: () => api<{ report: { url: string } }>(`/api/system/problems/${problem.id}`),
    enabled: open,
  });
  const diagnose = useMutation({
    mutationFn: () =>
      api<{ conversationId: string }>(`/api/system/problems/${problem.id}/diagnose`, {
        method: "POST",
      }),
    onSuccess: (turn) => {
      openClaude(turn.conversationId);
    },
  });
  const what = problem.errorName ?? problem.errorCode ?? "error";
  return (
    <li className={styles.fieldCard}>
      <div className={styles.fieldHead}>
        <span className={styles.fieldName}>
          {problem.place} — {what}
        </span>
        <span className={styles.muted}>
          {t("admin.settings.system_problems.source_n_times_last_problem_state", {
            source: SOURCES[problem.source] ?? problem.source,
            occurrences: problem.occurrences,
            problem: new Date(problem.lastSeen).toLocaleString(),
            state: STATES.find((s) => s.id === problem.state)?.label ?? problem.state,
          })}
        </span>
      </div>
      <Button
        variant="link"
        expanded={open}
        onPress={() => {
          setOpen((o) => !o);
        }}
      >
        {open
          ? t("admin.settings.system_problems.hide_details")
          : t("admin.settings.system_problems.details")}
      </Button>
      {open ? (
        <div>
          <p className={records.meta}>
            {t("admin.settings.system_problems.first_seen_problem_what", {
              problem: new Date(problem.firstSeen).toLocaleString(),
              what:
                problem.errorCode === null
                  ? ""
                  : ` ${t("admin.settings.system_problems.code_error_code", { errorCode: problem.errorCode })}`,
            })}
          </p>
          {problem.frames.length === 0 ? null : (
            <ul aria-label={t("admin.settings.system_problems.code_locations")}>
              {problem.frames.map((f) => (
                <li key={f}>
                  <code>{f}</code>
                </li>
              ))}
            </ul>
          )}
          <div className={records.grid}>
            <Choice
              label={t("admin.settings.system_problems.state")}
              value={state}
              options={STATES}
              onChange={setState}
            />
            <label className={records.legend}>
              {t("admin.settings.system_problems.note")}
              <textarea
                className={records.textarea}
                value={note}
                maxLength={8000}
                onChange={(e) => {
                  setNote(e.target.value);
                }}
              />
            </label>
          </div>
          <Refusals error={save.error ?? diagnose.error} />
          <div className={records.actions}>
            <Button
              variant="secondary"
              isDisabled={save.isPending}
              onPress={() => {
                save.mutate();
              }}
            >
              {t("admin.settings.system_problems.save")}
            </Button>
            <Button
              variant="secondary"
              isDisabled={diagnose.isPending}
              onPress={() => {
                diagnose.mutate();
              }}
            >
              {t("admin.settings.system_problems.ask_claude_to_diagnose")}
            </Button>
            {report.data === undefined ? null : (
              <a href={report.data.report.url} target="_blank" rel="noopener noreferrer">
                {t("admin.settings.system_problems.report_to_oculus_developers_opens")}
              </a>
            )}
          </div>
        </div>
      ) : null}
    </li>
  );
}
