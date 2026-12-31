/**
 * Settings › Fixity checks (T-144b2, D-544; system managers): how many
 * stored files the background job has read again and found unchanged within
 * the cycle, how many are overdue, and the files whose last check failed,
 * by name, with when each was last found right. The server decides
 * everything; this screen shows its answers. It never says a file is
 * "preserved" or "safe" (D-542): only what was checked, and when. Nothing
 * here repairs a file: that is a person's job, from a copy known to be good.
 *
 * The second storage location (T-144b7, D-549): whether one is set (a
 * warning until it is, John's answer 1), how many files are copied there,
 * waiting or failing, and for each failing copy what the other copy was
 * last found to be, so a person knows which copy is good.
 *
 * Putting a damaged copy back (S-542, D-623): when the other copy was last
 * found unchanged and the second location is ready, "Put back from the
 * other copy" (a confirm, and a recent sign-in) asks the server to read
 * that copy again and write it over the damaged one only if it is still
 * unchanged.
 */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, api, problemText } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import { t } from "../i18n";
import { SettingsTitle } from "./SettingsTitle";
import { useReauthenticated } from "../people/Reauth";
import { ConfirmPanel } from "../records/controls";
import { recordPath } from "../records/model";
import { readAgain } from "../notifications/data";
import styles from "../people/People.module.css";

export const FIXITY_KEY = ["system", "preservation", "fixity"] as const;

type Failure = "mismatch" | "missing" | "unreadable";

interface FailingFile {
  readonly sha256: string;
  /** Which copy failed (T-144b7); older servers send none: the files folder's. */
  readonly location?: "primary" | "second";
  readonly outcome: Failure;
  /** What the other copy was last found to be, or null when none is known. */
  readonly otherOutcome?: "ok" | Failure | null;
  readonly otherOkAt?: string | null;
  readonly checkedAt: string;
  readonly lastOkAt: string;
  readonly failures: number;
  readonly recordId: string | null;
  readonly siteId: string | null;
  readonly fileName: string | null;
  readonly files: number;
}

export interface FixityReport {
  readonly contents: number;
  readonly current: number;
  readonly neverChecked: number;
  readonly overdue: number;
  readonly failing: number;
  readonly lastCheckedAt: string | null;
  readonly cycleDays: number;
  readonly failingFiles: readonly FailingFile[];
  /** The second location's copies (T-144b7). */
  readonly second?: {
    readonly copied: number;
    readonly waiting: number;
    readonly failing: number;
    readonly lastCheckedAt: string | null;
  };
  /** The second location as the server finds it now (never its path). */
  readonly secondLocation?:
    | { readonly state: "not_set" }
    | { readonly state: "problem"; readonly problem: string }
    | { readonly state: "ready"; readonly sameDisk: boolean };
  /** The failures nobody has looked at (S-596), as `<sha256>:<location>`. */
  readonly unseen?: {
    readonly count: number;
    readonly newest: string | null;
    readonly keys: readonly string[];
  };
  /** Whether this server sends email. */
  readonly mailAvailable?: boolean;
}

/** The most files the server lists by name (MAX_FIXITY_LIST). */
const LISTED = 200;

/** The server's own words for a refusal (S-542), else the usual ones. */
function refusalText(error: unknown): string {
  if (error instanceof ApiError && Array.isArray(error.body.issues)) {
    const first = (error.body.issues as { message?: unknown }[])[0]?.message;
    if (typeof first === "string" && first !== "") return first;
  }
  return problemText(error);
}

export function PreservationFixity() {
  const queries = useQueryClient();
  const report = useQuery({
    queryKey: FIXITY_KEY,
    queryFn: () => api<FixityReport>("/api/system/preservation/fixity"),
    retry: false,
  });
  /** The row asked about, with its name, while the confirm is open. */
  const [asking, setAsking] = useState<{ file: FailingFile; name: string }>();
  const [repaired, setRepaired] = useState<{ location: string; name: string }>();
  const repair = useMutation({
    mutationFn: (f: FailingFile) =>
      api<{ repaired: string }>("/api/system/preservation/fixity/repair", {
        method: "POST",
        body: { sha256: f.sha256, damaged: f.location ?? "primary" },
      }),
    onSettled: async () => {
      await queries.invalidateQueries({ queryKey: FIXITY_KEY });
    },
  });
  const reauth = useReauthenticated(t("preservation.fixity.repair_reauth"));

  const title = (
    <SettingsTitle className={styles.panelTitle}>{t("preservation.fixity.title")}</SettingsTitle>
  );
  if (report.error instanceof ApiError && report.error.code === "not_permitted") {
    return (
      <>
        {title}
        <Note tone="amber">{t("preservation.fixity.not_permitted")}</Note>
      </>
    );
  }
  if (report.error !== null) {
    return (
      <>
        {title}
        <Note tone="amber" alert>
          {t("preservation.fixity.unreadable", { problem: problemText(report.error) })}
        </Note>
      </>
    );
  }
  const r = report.data;
  if (r === undefined) {
    return (
      <>
        {title}
        <p className={styles.muted} role="status">
          {t("common.loading")}
        </p>
      </>
    );
  }

  return (
    <>
      {title}
      <p>{t("preservation.fixity.lead", { days: r.cycleDays })}</p>
      {r.failing > 0 ? (
        <Note tone="amber" alert>
          {t("preservation.fixity.failing", { count: r.failing })}
        </Note>
      ) : null}
      {r.overdue > 0 ? (
        <Note tone="amber">
          {t("preservation.fixity.overdue", { count: r.overdue, days: r.cycleDays })}
        </Note>
      ) : null}
      <ul>
        <li>{t("preservation.fixity.contents", { count: r.contents })}</li>
        <li>{t("preservation.fixity.current", { count: r.current, days: r.cycleDays })}</li>
        <li>{t("preservation.fixity.never_checked", { count: r.neverChecked })}</li>
      </ul>
      <p className={styles.muted}>
        {r.lastCheckedAt === null
          ? t("preservation.fixity.never")
          : t("preservation.fixity.last", { when: new Date(r.lastCheckedAt) })}
      </p>
      <SecondLocation report={r} />
      <h3>{t("preservation.fixity.failing_title")}</h3>
      <NewFailures report={r} />
      {r.failingFiles.length === 0 ? (
        <p>{t("preservation.fixity.failing_none")}</p>
      ) : (
        <>
          <ul>
            {r.failingFiles.map((f) => {
              const href =
                f.siteId === null || f.recordId === null
                  ? undefined
                  : recordPath(f.siteId, f.recordId);
              const name =
                f.fileName ??
                t("preservation.fixity.other_file", { content: f.sha256.slice(0, 12) });
              return (
                <li key={`${f.sha256}:${f.location ?? "primary"}`}>
                  {r.unseen?.keys.includes(`${f.sha256}:${f.location ?? "primary"}`) === true ? (
                    <strong>{t("preservation.fixity.new")} </strong>
                  ) : null}
                  {r.secondLocation?.state === "ready" || f.location === "second"
                    ? `${t("preservation.fixity.where", { location: f.location ?? "primary" })} `
                    : ""}
                  {href === undefined ? name : <TextLink href={href}>{name}</TextLink>}
                  {": "}
                  {t("preservation.fixity.row", {
                    failure: f.outcome,
                    when: new Date(f.checkedAt),
                    ok: new Date(f.lastOkAt),
                  })}
                  {f.files > 1 ? ` ${t("preservation.fixity.held_by", { count: f.files })}` : ""}
                  {f.failures > 1
                    ? ` ${t("preservation.fixity.failures", { count: f.failures })}`
                    : ""}
                  {f.otherOutcome === undefined ||
                  (f.otherOutcome === null && r.secondLocation?.state !== "ready")
                    ? ""
                    : ` ${t("preservation.fixity.other_copy", {
                        other:
                          f.otherOutcome === "ok" && (f.otherOkAt ?? null) === null
                            ? "none"
                            : (f.otherOutcome ?? "none"),
                        ok: new Date(f.otherOkAt ?? 0),
                      })}`}
                  {r.secondLocation?.state === "ready" &&
                  f.otherOutcome === "ok" &&
                  (f.otherOkAt ?? null) !== null ? (
                    <>
                      {" "}
                      <Button
                        variant="secondary"
                        isDisabled={repair.isPending || asking !== undefined}
                        onPress={() => {
                          setRepaired(undefined);
                          repair.reset();
                          setAsking({ file: f, name });
                        }}
                      >
                        {t("preservation.fixity.repair_button")}
                      </Button>
                    </>
                  ) : null}
                </li>
              );
            })}
          </ul>
          {r.failingFiles.length >= LISTED ? (
            <p className={styles.muted}>
              {t("preservation.fixity.failing_more", { count: LISTED })}
            </p>
          ) : null}
          <p className={styles.muted}>{t("preservation.fixity.repair_help")}</p>
          {r.secondLocation?.state === "ready" ? (
            <p className={styles.muted}>{t("preservation.fixity.repair_second")}</p>
          ) : null}
        </>
      )}
      {repaired !== undefined ? (
        <Note tone="green">
          <span role="status">
            {t("preservation.fixity.repaired", {
              location: repaired.location,
              name: repaired.name,
            })}
          </span>
        </Note>
      ) : null}
      {repair.error !== null &&
      !(repair.error instanceof ApiError && repair.error.code === "reauthentication_required") ? (
        <Note tone="amber" alert>
          {t("preservation.fixity.repair_refused", { problem: refusalText(repair.error) })}
        </Note>
      ) : null}
      <ConfirmPanel
        isOpen={asking !== undefined}
        title={t("preservation.fixity.repair_confirm_title")}
        confirmLabel={t("preservation.fixity.repair_confirm_label")}
        busy={repair.isPending}
        onCancel={() => {
          setAsking(undefined);
        }}
        onConfirm={() => {
          const chosen = asking;
          setAsking(undefined);
          if (chosen === undefined) return;
          void reauth
            .run(async () => {
              await repair.mutateAsync(chosen.file);
              setRepaired({ location: chosen.file.location ?? "primary", name: chosen.name });
            })
            .catch(() => undefined);
        }}
      >
        <p>
          {asking === undefined
            ? ""
            : t("preservation.fixity.repair_confirm", {
                location: asking.file.location ?? "primary",
                name: asking.name,
              })}
        </p>
      </ConfirmPanel>
      {reauth.form}
    </>
  );
}

/** The failures nobody has looked at yet (S-596): saying so takes the banner down for everyone. */
function NewFailures(props: { readonly report: FixityReport }) {
  const { unseen, mailAvailable } = props.report;
  const queries = useQueryClient();
  const seen = useMutation({
    mutationFn: (until: string) =>
      api<{ seen: number }>("/api/system/preservation/fixity/seen", { body: { until } }),
    onSuccess: async () => {
      await queries.invalidateQueries({ queryKey: FIXITY_KEY });
      await readAgain(queries);
    },
  });
  const newest = unseen?.newest ?? null;
  return (
    <div aria-live="polite">
      {unseen === undefined || newest === null ? (
        seen.isSuccess ? (
          <Note tone="green">{t("preservation.fixity.seen_done")}</Note>
        ) : null
      ) : (
        <Note tone="amber">
          <p>
            {t("preservation.fixity.unseen", { count: unseen.count })}{" "}
            {mailAvailable === false
              ? t("preservation.fixity.no_email")
              : t("preservation.fixity.emailed")}
          </p>
          <Button
            isDisabled={seen.isPending}
            onPress={() => {
              seen.mutate(newest);
            }}
          >
            {t("preservation.fixity.seen_button")}
          </Button>
          {seen.error === null ? null : <p>{problemText(seen.error)}</p>}
        </Note>
      )}
    </div>
  );
}

/** The second storage location: set or not, usable or not, and its counts (T-144b7). */
function SecondLocation(props: { readonly report: FixityReport }) {
  const { secondLocation: place, second } = props.report;
  if (place === undefined) return null;
  return (
    <>
      <h3>{t("preservation.fixity.second_title")}</h3>
      {place.state === "not_set" ? (
        <Note tone="amber">{t("preservation.fixity.second_not_set")}</Note>
      ) : place.state === "problem" ? (
        <Note tone="amber" alert>
          {t("preservation.fixity.second_problem", { problem: place.problem })}
        </Note>
      ) : (
        <>
          {place.sameDisk ? (
            <Note tone="amber">{t("preservation.fixity.second_same_disk")}</Note>
          ) : null}
          <p>{t("preservation.fixity.second_ready")}</p>
        </>
      )}
      {second === undefined || place.state === "not_set" ? null : (
        <ul>
          <li>{t("preservation.fixity.second_copied", { count: second.copied })}</li>
          <li>{t("preservation.fixity.second_waiting", { count: second.waiting })}</li>
          {second.failing > 0 ? (
            <li>{t("preservation.fixity.second_failing", { count: second.failing })}</li>
          ) : null}
        </ul>
      )}
    </>
  );
}
