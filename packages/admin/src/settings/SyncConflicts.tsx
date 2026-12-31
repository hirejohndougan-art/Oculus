/**
 * System settings › Sync conflicts (T-162d, D-492): the records a sync with
 * another install found changed on both sides since they last agreed. The
 * run holds each one and overwrites neither; here a system manager compares
 * this install's version with the other's (the fields that differ, each
 * side's value) and chooses which to keep, asked first. The choice is
 * carried out by the link's next run, and only while both sides still hold
 * what was compared. Copies that keep failing are listed too, with Try
 * again. Names, titles and values are shown as text. The server checks every
 * step.
 */
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, problemText } from "../api";
import { Button, Note } from "../components/ui";
import { t } from "../i18n";
import { SettingsTitle } from "./SettingsTitle";
import { ConfirmPanel } from "../records/controls";
import records from "../records/Records.module.css";

interface LinkSummary {
  readonly id: string;
  readonly name: string;
  readonly conflicts: number;
}

interface ConflictView {
  readonly recordId: string;
  readonly title: string | null;
  readonly localHash: string;
  readonly remoteHash: string;
  readonly foundAt: string;
  readonly chosen: { readonly keep: "here" | "there"; readonly chosenAt: string } | null;
  /** Where a reviewer rejected the other side's version (S-497). */
  readonly rejected?: "here" | "there" | null;
}

interface ReviewView {
  readonly recordId: string;
  readonly title: string | null;
  readonly side: "here" | "there";
  readonly state: "waiting" | "busy";
  readonly firstAt: string;
}

interface FailureView {
  readonly recordId: string;
  readonly title: string | null;
  readonly failures: number;
  readonly code: string;
  readonly excluded: boolean;
}

interface ConflictList {
  readonly name: string;
  readonly direction: "both" | "pull" | "push";
  readonly conflicts: readonly ConflictView[];
  readonly failures: readonly FailureView[];
  readonly reviews?: readonly ReviewView[];
}

type Side =
  | {
      readonly deleted: false;
      readonly content: Readonly<Record<string, unknown>>;
      readonly changed?: boolean;
    }
  | { readonly deleted: true; readonly changed?: boolean }
  | { readonly unreadable: true }
  | { readonly unavailable: string };

interface ConflictDetail {
  readonly conflict: ConflictView;
  readonly here: Side;
  readonly there: Side;
  readonly differences: readonly string[];
}

/** A field's value as text a person can read (JSON for anything but a string). */
function shown(value: unknown): string {
  if (value === undefined || value === null) return t("sync.conflicts.empty_value");
  if (typeof value === "string") return value;
  return JSON.stringify(value, null, 2);
}

function sideNote(side: Side, who: string): string | undefined {
  if ("unavailable" in side)
    return t("sync.conflicts.unavailable", { who, reason: side.unavailable });
  if ("unreadable" in side) return t("sync.conflicts.unreadable", { who });
  if (side.deleted) return t("sync.conflicts.deleted", { who });
  return undefined;
}

export function SyncConflicts() {
  const queries = useQueryClient();
  const links = useQuery({
    queryKey: ["system", "sync-links"],
    queryFn: () => api<{ links: LinkSummary[] }>("/api/system/sync-links"),
  });
  const [picked, setPicked] = useState<string>();
  const linkId =
    picked ?? links.data?.links.find((l) => l.conflicts > 0)?.id ?? links.data?.links[0]?.id;
  const listKey = ["system", "sync-conflicts", linkId ?? ""] as const;
  const list = useQuery({
    queryKey: listKey,
    enabled: linkId !== undefined,
    queryFn: () =>
      api<ConflictList>(`/api/system/sync-links/${encodeURIComponent(linkId ?? "")}/conflicts`),
  });
  const [open, setOpen] = useState<string>();
  const detail = useQuery({
    queryKey: ["system", "sync-conflict", linkId ?? "", open ?? ""],
    enabled: linkId !== undefined && open !== undefined,
    queryFn: () =>
      api<ConflictDetail>(
        `/api/system/sync-links/${encodeURIComponent(linkId ?? "")}/conflicts/${encodeURIComponent(open ?? "")}`,
      ),
  });
  const [asking, setAsking] = useState<"here" | "there">();
  const [status, setStatus] = useState<string>();
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  const other = list.data?.name ?? "";

  async function keep(which: "here" | "there") {
    const c = detail.data?.conflict;
    if (c === undefined || linkId === undefined) return;
    setBusy(true);
    setProblem(undefined);
    setStatus(undefined);
    try {
      await api(
        `/api/system/sync-links/${encodeURIComponent(linkId)}/conflicts/${encodeURIComponent(c.recordId)}`,
        {
          method: "POST",
          body: { keep: which, localHash: c.localHash, remoteHash: c.remoteHash, confirm: true },
        },
      );
      setStatus(
        t(which === "here" ? "sync.conflicts.kept_here" : "sync.conflicts.kept_there", {
          other,
        }),
      );
      setOpen(undefined);
    } catch (error) {
      setProblem(problemText(error));
    } finally {
      setAsking(undefined);
      setBusy(false);
      await queries.invalidateQueries({ queryKey: ["system", "sync-conflicts"] });
      await queries.invalidateQueries({ queryKey: ["system", "sync-conflict"] });
    }
  }

  async function retry(f: FailureView) {
    if (linkId === undefined) return;
    setBusy(true);
    setProblem(undefined);
    setStatus(undefined);
    try {
      await api(
        `/api/system/sync-links/${encodeURIComponent(linkId)}/failures/${encodeURIComponent(f.recordId)}/retry`,
        { method: "POST", body: {} },
      );
      setStatus(t("sync.conflicts.retried", { record: f.title ?? f.recordId }));
    } catch (error) {
      setProblem(problemText(error));
    } finally {
      setBusy(false);
      await queries.invalidateQueries({ queryKey: ["system", "sync-conflicts"] });
    }
  }

  const direction = list.data?.direction;
  const d = detail.data;

  return (
    <>
      <SettingsTitle>{t("sync.conflicts.title")}</SettingsTitle>
      <p>{t("sync.conflicts.lead")}</p>
      {links.isPending ? (
        <p role="status">{t("sync.conflicts.loading")}</p>
      ) : links.isError ? (
        <Note tone="amber" alert>
          {t("sync.conflicts.load_failed", { problem: problemText(links.error) })}
        </Note>
      ) : links.data.links.length === 0 ? (
        <p>{t("sync.conflicts.no_links")}</p>
      ) : (
        <>
          <label>
            {t("sync.conflicts.link")}{" "}
            <select
              value={linkId ?? ""}
              onChange={(event) => {
                setPicked(event.target.value);
                setOpen(undefined);
              }}
            >
              {links.data.links.map((l) => (
                <option key={l.id} value={l.id}>
                  {t("sync.conflicts.link_option", { name: l.name, count: String(l.conflicts) })}
                </option>
              ))}
            </select>
          </label>
          {list.isPending ? (
            <p role="status">{t("sync.conflicts.loading")}</p>
          ) : list.isError ? (
            <Note tone="amber" alert>
              {t("sync.conflicts.load_failed", { problem: problemText(list.error) })}
            </Note>
          ) : (
            <>
              <h3>{t("sync.conflicts.held", { other })}</h3>
              {list.data.conflicts.length === 0 ? (
                <p>{t("sync.conflicts.none")}</p>
              ) : (
                <div className={records.tableWrap}>
                  <table className={records.table}>
                    <caption>{t("sync.conflicts.caption", { other })}</caption>
                    <thead>
                      <tr>
                        <th scope="col">{t("sync.conflicts.column.record")}</th>
                        <th scope="col">{t("sync.conflicts.column.found")}</th>
                        <th scope="col">{t("sync.conflicts.column.state")}</th>
                        <th scope="col">{t("sync.conflicts.column.actions")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {list.data.conflicts.map((c) => {
                        const name = c.title ?? t("sync.conflicts.no_title", { id: c.recordId });
                        return (
                          <tr key={c.recordId}>
                            <td>{name}</td>
                            <td>{c.foundAt.slice(0, 16).replace("T", " ")}</td>
                            <td>
                              {c.chosen === null
                                ? c.rejected === "here"
                                  ? t("sync.conflicts.rejected_here", { other })
                                  : c.rejected === "there"
                                    ? t("sync.conflicts.rejected_there", { other })
                                    : t("sync.conflicts.needs_choice")
                                : t(
                                    c.chosen.keep === "here"
                                      ? "sync.conflicts.waiting_here"
                                      : "sync.conflicts.waiting_there",
                                    { other },
                                  )}
                            </td>
                            <td>
                              <Button
                                variant="secondary"
                                isDisabled={busy}
                                onPress={() => {
                                  setOpen(c.recordId);
                                  setStatus(undefined);
                                  setProblem(undefined);
                                }}
                              >
                                {t("sync.conflicts.compare", { record: name })}
                              </Button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
              {open === undefined ? null : detail.isPending ? (
                <p role="status">{t("sync.conflicts.loading_versions")}</p>
              ) : detail.isError ? (
                <Note tone="amber" alert>
                  {t("sync.conflicts.load_failed", { problem: problemText(detail.error) })}
                </Note>
              ) : d === undefined ? null : (
                <section aria-labelledby="sync-compare-heading">
                  <h3 id="sync-compare-heading">
                    {t("sync.conflicts.compare_heading", {
                      record: d.conflict.title ?? d.conflict.recordId,
                    })}
                  </h3>
                  {[sideNote(d.here, t("sync.conflicts.this_install")), sideNote(d.there, other)]
                    .filter((n): n is string => n !== undefined)
                    .map((n) => (
                      <Note key={n} tone="amber">
                        {n}
                      </Note>
                    ))}
                  {"changed" in d.there && d.there.changed ? (
                    <Note tone="amber">{t("sync.conflicts.changed_there", { other })}</Note>
                  ) : null}
                  {d.differences.length > 0 ? (
                    <div className={records.tableWrap}>
                      <table className={records.table}>
                        <caption>{t("sync.conflicts.differences")}</caption>
                        <thead>
                          <tr>
                            <th scope="col">{t("sync.conflicts.column.field")}</th>
                            <th scope="col">{t("sync.conflicts.this_install")}</th>
                            <th scope="col">{other}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {d.differences.map((field) => (
                            <tr key={field}>
                              <th scope="row">{field}</th>
                              <td>
                                <pre>{"content" in d.here ? shown(d.here.content[field]) : ""}</pre>
                              </td>
                              <td>
                                <pre>
                                  {"content" in d.there ? shown(d.there.content[field]) : ""}
                                </pre>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : null}
                  <p>
                    <Button
                      variant="secondary"
                      isDisabled={busy || direction === "pull" || d.conflict.rejected === "there"}
                      onPress={() => {
                        setAsking("here");
                      }}
                    >
                      {t("sync.conflicts.keep_here")}
                    </Button>{" "}
                    <Button
                      variant="secondary"
                      isDisabled={busy || direction === "push" || d.conflict.rejected === "here"}
                      onPress={() => {
                        setAsking("there");
                      }}
                    >
                      {t("sync.conflicts.keep_there", { other })}
                    </Button>
                  </p>
                  {d.conflict.rejected === "here" || d.conflict.rejected === "there" ? (
                    <p>
                      {t(
                        d.conflict.rejected === "here"
                          ? "sync.conflicts.why_not_there"
                          : "sync.conflicts.why_not_here",
                        { other },
                      )}
                    </p>
                  ) : null}
                  {direction === "pull" || direction === "push" ? (
                    <p>
                      {t(
                        direction === "pull"
                          ? "sync.conflicts.one_way_pull"
                          : "sync.conflicts.one_way_push",
                        { other },
                      )}
                    </p>
                  ) : null}
                </section>
              )}
              <ConfirmPanel
                key={asking ?? "closed"}
                isOpen={asking !== undefined}
                title={t("sync.conflicts.confirm.title")}
                confirmLabel={t("sync.conflicts.confirm.yes")}
                busy={busy}
                onCancel={() => {
                  setAsking(undefined);
                }}
                onConfirm={() => {
                  if (asking !== undefined) void keep(asking);
                }}
              >
                <p>
                  {asking === undefined
                    ? null
                    : t(
                        asking === "here"
                          ? "sync.conflicts.confirm.here"
                          : "sync.conflicts.confirm.there",
                        { other },
                      )}
                </p>
              </ConfirmPanel>
              <h3>{t("sync.conflicts.reviews")}</h3>
              {(list.data.reviews ?? []).length === 0 ? (
                <p>{t("sync.conflicts.no_reviews")}</p>
              ) : (
                <div className={records.tableWrap}>
                  <table className={records.table}>
                    <caption>{t("sync.conflicts.reviews_caption")}</caption>
                    <thead>
                      <tr>
                        <th scope="col">{t("sync.conflicts.column.record")}</th>
                        <th scope="col">{t("sync.conflicts.column.since")}</th>
                        <th scope="col">{t("sync.conflicts.column.state")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(list.data.reviews ?? []).map((r) => (
                        <tr key={r.recordId}>
                          <td>{r.title ?? t("sync.conflicts.no_title", { id: r.recordId })}</td>
                          <td>{r.firstAt.slice(0, 16).replace("T", " ")}</td>
                          <td>
                            {t(
                              r.state === "busy"
                                ? "sync.conflicts.review_busy"
                                : r.side === "here"
                                  ? "sync.conflicts.review_here"
                                  : "sync.conflicts.review_there",
                              { other },
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <h3>{t("sync.conflicts.failing")}</h3>
              {list.data.failures.length === 0 ? (
                <p>{t("sync.conflicts.no_failures")}</p>
              ) : (
                <div className={records.tableWrap}>
                  <table className={records.table}>
                    <caption>{t("sync.conflicts.failing_caption", { other })}</caption>
                    <thead>
                      <tr>
                        <th scope="col">{t("sync.conflicts.column.record")}</th>
                        <th scope="col">{t("sync.conflicts.column.failures")}</th>
                        <th scope="col">{t("sync.conflicts.column.reason")}</th>
                        <th scope="col">{t("sync.conflicts.column.actions")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {list.data.failures.map((f) => {
                        const name = f.title ?? t("sync.conflicts.no_title", { id: f.recordId });
                        return (
                          <tr key={f.recordId}>
                            <td>{name}</td>
                            <td>
                              {f.excluded
                                ? t("sync.conflicts.failures_excluded", {
                                    count: String(f.failures),
                                  })
                                : String(f.failures)}
                            </td>
                            <td>
                              <code>{f.code}</code>
                            </td>
                            <td>
                              <Button
                                variant="secondary"
                                isDisabled={busy}
                                onPress={() => void retry(f)}
                              >
                                {t("sync.conflicts.retry", { record: name })}
                              </Button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </>
      )}
      <div role="status">{status === undefined ? null : <Note tone="green">{status}</Note>}</div>
      <div role="alert">{problem === undefined ? null : <Note tone="amber">{problem}</Note>}</div>
    </>
  );
}
