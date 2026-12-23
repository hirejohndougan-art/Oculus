/**
 * Import from Omeka S (T-099c, D-526, D-528; system managers): read the
 * Omeka site into a snapshot, or upload an offline export of one (S-525), check the mapping, a dry run, then the import,
 * with progress, a stop, and the last import's report to download. The
 * server decides everything (`/api/omeka-import…`); this screen shows its
 * answers and polls the status while a read or an import runs. The API key
 * is typed here, sent once in the read's body, and cleared from the form.
 */
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, api, problemText } from "../api";
import { Button, Field, Note } from "../components/ui";
import { t } from "../i18n";
import { useReauthenticated } from "../people/Reauth";
import styles from "../people/People.module.css";
import { OmekaUpload, uploadProblem } from "./OmekaUpload";

export const OMEKA_IMPORT_KEY = ["omeka-import"] as const;

export interface OmekaJob {
  readonly kind: "read" | "upload" | "import";
  readonly state: "running" | "done" | "stopped" | "failed";
  readonly stopping: boolean;
  readonly done: number;
  readonly total: number;
  readonly code: string | null;
}

export interface OmekaStatus {
  readonly configured: boolean;
  readonly folderProblem?: "in_files";
  readonly snapshot: {
    readonly source: string;
    readonly finishedAt: string | null;
    readonly counts: Readonly<Record<string, number>>;
    readonly files: number;
    readonly problemCount: number;
  } | null;
  readonly mappingSaved: boolean;
  readonly reportKept: boolean;
  readonly job: OmekaJob | null;
}

type Target =
  | { readonly to: "title" }
  | { readonly to: "rights" }
  | { readonly to: "field"; readonly field: string };

interface Mapping {
  readonly templateKey: string;
  readonly properties: Readonly<Record<string, Target>>;
}

interface DryRun {
  readonly report: {
    readonly counts: Readonly<Record<string, number>>;
    readonly unmappedProperties: readonly { readonly term: string }[];
    readonly cannotPublishCount: number;
    readonly rightsNotes: number;
    readonly lostFileCount: number;
    readonly tooMany?: string;
  };
  readonly snapshotFinished: boolean;
}

interface Report {
  readonly result: Readonly<Record<string, number | boolean | string | unknown[]>>;
}

const n = (value: unknown): number => (typeof value === "number" ? value : 0);

function targetText(target: Target): string {
  if (target.to === "title") return t("omeka_import.mapping.title_target");
  if (target.to === "rights") return t("omeka_import.mapping.rights_target");
  return t("omeka_import.mapping.field_target", { field: target.field });
}

function JobLine(props: { readonly job: OmekaJob; readonly onStop: () => void }) {
  const { job } = props;
  const what =
    job.kind === "read"
      ? t("omeka_import.job.read")
      : job.kind === "upload"
        ? t("omeka_import.job.upload")
        : t("omeka_import.job.import");
  const counted = job.kind !== "read" && job.total > 0;
  if (job.state === "running") {
    return (
      <div role="status">
        <p>
          {what}:{" "}
          {counted
            ? t("omeka_import.job.progress", { done: job.done, total: job.total })
            : job.kind === "upload"
              ? t("omeka_import.job.receiving")
              : t("omeka_import.job.steps", { done: job.done })}
        </p>
        {counted ? <progress value={job.done} max={job.total} aria-label={what} /> : null}
        <div className={styles.actions}>
          <Button variant="secondary" isDisabled={job.stopping} onPress={props.onStop}>
            {job.stopping ? t("omeka_import.job.stopping") : t("omeka_import.job.stop")}
          </Button>
        </div>
      </div>
    );
  }
  const outcome =
    job.state === "done"
      ? t("omeka_import.job.done")
      : job.kind === "upload"
        ? job.state === "stopped"
          ? t("omeka_import.upload.stopped")
          : (uploadProblem(job.code ?? "") ?? t("omeka_import.upload.not_whole"))
        : job.state === "stopped"
          ? t(job.code === "lock_lost" ? "import.lock_lost" : "omeka_import.job.stopped")
          : t("omeka_import.job.failed", { code: job.code ?? "error" });
  return (
    <Note tone={job.state === "done" ? "green" : "amber"}>
      {what}: {outcome}
    </Note>
  );
}

export function OmekaImport() {
  const queries = useQueryClient();
  const reauth = useReauthenticated(t("omeka_import.reauth"));
  const [address, setAddress] = useState("");
  const [identity, setIdentity] = useState("");
  const [credential, setCredential] = useState("");
  const [allowPrivate, setAllowPrivate] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [mappingText, setMappingText] = useState<string>();
  const [mappingNote, setMappingNote] = useState<string>();
  const [dry, setDry] = useState<DryRun>();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);

  const status = useQuery({
    queryKey: OMEKA_IMPORT_KEY,
    queryFn: () => api<OmekaStatus>("/api/omeka-import"),
    refetchInterval: (query) => (query.state.data?.job?.state === "running" ? 2000 : false),
  });
  const s = status.data;
  const ready = s?.configured === true && s.snapshot !== null && s.job?.state !== "running";
  const mapping = useQuery({
    queryKey: [...OMEKA_IMPORT_KEY, "mapping", s?.snapshot?.finishedAt ?? null],
    queryFn: () => api<Mapping>("/api/omeka-import/mapping"),
    enabled: ready,
  });
  const report = useQuery({
    queryKey: [...OMEKA_IMPORT_KEY, "report", s?.job?.state ?? null],
    queryFn: () => api<Report>("/api/omeka-import/report"),
    enabled: s?.reportKept === true && s.job?.state !== "running",
  });

  const title = <h2 className={styles.panelTitle}>{t("omeka_import.title")}</h2>;
  if (status.error instanceof ApiError && status.error.code === "not_permitted") {
    return (
      <>
        {title}
        <Note tone="amber">{t("omeka_import.not_permitted")}</Note>
      </>
    );
  }
  if (status.error !== null) {
    return (
      <>
        {title}
        <Note tone="amber" alert>
          {problemText(status.error)}
        </Note>
      </>
    );
  }
  if (s === undefined) {
    return (
      <>
        {title}
        <p className={styles.muted}>{t("omeka_import.loading")}</p>
      </>
    );
  }
  if (!s.configured) {
    return (
      <>
        {title}
        {s.folderProblem === undefined ? (
          <Note tone="blue">{t("omeka_import.not_configured")}</Note>
        ) : (
          <Note tone="amber">{t("omeka_import.folder_in_files")}</Note>
        )}
      </>
    );
  }

  async function act(work: () => Promise<void>, again = true): Promise<void> {
    setBusy(true);
    setProblem(undefined);
    try {
      const attempt = async (): Promise<void> => {
        try {
          await work();
        } catch (error) {
          if (again && error instanceof ApiError && error.code === "reauthentication_required") {
            throw error;
          }
          setProblem(
            error instanceof ApiError && error.code === "site_required"
              ? t("omeka_import.run.site_required")
              : error instanceof ApiError && error.code === "running_elsewhere"
                ? t("import.running_elsewhere")
                : problemText(error),
          );
        } finally {
          await queries.invalidateQueries({ queryKey: OMEKA_IMPORT_KEY });
        }
      };
      await reauth.run(attempt);
    } finally {
      setBusy(false);
    }
  }

  const startRead = () =>
    act(async () => {
      await api("/api/omeka-import/read", {
        body: {
          address,
          ...(identity === "" ? {} : { keyIdentity: identity }),
          ...(credential === "" ? {} : { keyCredential: credential }),
          ...(allowPrivate ? { allowPrivate: true } : {}),
        },
      });
      setCredential("");
      setIdentity("");
      setDry(undefined);
    });
  const stop = () =>
    act(async () => {
      await api("/api/omeka-import/stop", { body: {} });
    }, false);
  const dryRun = () =>
    act(async () => {
      setDry(await api<DryRun>("/api/omeka-import/dry-run", { body: {} }));
    }, false);
  const runImport = () =>
    act(async () => {
      setConfirming(false);
      await api("/api/omeka-import/run", { body: {} });
    });
  const saveMapping = () =>
    act(async () => {
      let parsed: unknown;
      try {
        parsed = JSON.parse(mappingText ?? "");
      } catch {
        setMappingNote(t("omeka_import.mapping.not_json"));
        return;
      }
      await api("/api/omeka-import/mapping", { method: "PUT", body: { mapping: parsed } });
      setMappingNote(t("omeka_import.mapping.saved"));
      setDry(undefined);
      await queries.invalidateQueries({ queryKey: [...OMEKA_IMPORT_KEY, "mapping"] });
    }, false);
  async function download(): Promise<void> {
    const body = await api<unknown>("/api/omeka-import/report");
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(body, null, 2)], { type: "application/json" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = "omeka-import-report.json";
    link.click();
    URL.revokeObjectURL(url);
  }

  const snap = s.snapshot;
  const running = s.job?.state === "running";
  const result = report.data?.result;
  return (
    <>
      <div>
        {title}
        <p>{t("omeka_import.lead")}</p>
      </div>
      {reauth.form}
      {problem === undefined ? null : (
        <Note tone="amber" alert>
          {problem}
        </Note>
      )}
      {s.job === null ? null : <JobLine job={s.job} onStop={() => void stop()} />}

      <section aria-labelledby="omeka-read">
        <h3 id="omeka-read">{t("omeka_import.read.title")}</h3>
        <p>{t("omeka_import.read.lead")}</p>
        {snap === null ? (
          <p className={styles.muted}>{t("omeka_import.snapshot.none")}</p>
        ) : (
          <>
            <p>{t("omeka_import.snapshot.from", { source: snap.source })}</p>
            <p>
              {t("omeka_import.snapshot.counts", {
                items: snap.counts.items ?? 0,
                sets: snap.counts.item_sets ?? 0,
                media: snap.counts.media ?? 0,
                files: snap.files,
              })}
            </p>
            <p>
              {snap.finishedAt === null
                ? t("omeka_import.snapshot.unfinished")
                : t("omeka_import.snapshot.finished", {
                    when: new Date(snap.finishedAt).toLocaleString(),
                  })}
            </p>
            {snap.problemCount > 0 ? (
              <Note tone="blue">
                {t("omeka_import.snapshot.problems", { count: snap.problemCount })}
              </Note>
            ) : null}
          </>
        )}
        <Field
          label={t("omeka_import.read.address")}
          name="omeka-address"
          value={address}
          onChange={setAddress}
          maxLength={2000}
        />
        <Field
          label={t("omeka_import.read.key_identity")}
          name="omeka-key-identity"
          value={identity}
          onChange={setIdentity}
          autoComplete="off"
          maxLength={200}
          help={t("omeka_import.read.key_help")}
        />
        <Field
          label={t("omeka_import.read.key_credential")}
          name="omeka-key-credential"
          type="password"
          value={credential}
          onChange={setCredential}
          autoComplete="off"
          maxLength={200}
        />
        <label>
          <input
            type="checkbox"
            checked={allowPrivate}
            onChange={(e) => {
              setAllowPrivate(e.target.checked);
            }}
          />{" "}
          {t("omeka_import.read.private")}
        </label>
        <div className={styles.actions}>
          <Button
            variant="primary"
            isDisabled={busy || running || address.trim() === ""}
            onPress={() => void startRead()}
          >
            {snap === null
              ? t("omeka_import.read.start")
              : snap.finishedAt === null
                ? t("omeka_import.read.resume")
                : t("omeka_import.read.again")}
          </Button>
        </div>
        <OmekaUpload
          hasSnapshot={snap !== null}
          isDisabled={busy || running}
          run={(work) =>
            act(async () => {
              await work();
              setDry(undefined);
            })
          }
        />
      </section>

      {ready ? (
        <section aria-labelledby="omeka-mapping">
          <h3 id="omeka-mapping">{t("omeka_import.mapping.title")}</h3>
          <p>{t("omeka_import.mapping.lead")}</p>
          {mapping.error === null ? null : <Note tone="amber">{problemText(mapping.error)}</Note>}
          {mapping.data === undefined ? null : (
            <>
              <p>{t("omeka_import.mapping.template", { template: mapping.data.templateKey })}</p>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th scope="col">{t("omeka_import.mapping.property")}</th>
                    <th scope="col">{t("omeka_import.mapping.target")}</th>
                  </tr>
                </thead>
                <tbody>
                  {Object.entries(mapping.data.properties).map(([term, target]) => (
                    <tr key={term}>
                      <td>{term}</td>
                      <td>{targetText(target)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {mappingText === undefined ? (
                <Button
                  variant="link"
                  onPress={() => {
                    setMappingText(JSON.stringify(mapping.data, null, 2));
                    setMappingNote(undefined);
                  }}
                >
                  {t("omeka_import.mapping.edit")}
                </Button>
              ) : (
                <>
                  <label>
                    {t("omeka_import.mapping.text")}
                    <textarea
                      rows={16}
                      spellCheck={false}
                      value={mappingText}
                      onChange={(e) => {
                        setMappingText(e.target.value);
                      }}
                    />
                  </label>
                  <div className={styles.actions}>
                    <Button
                      variant="secondary"
                      isDisabled={busy}
                      onPress={() => void saveMapping()}
                    >
                      {t("omeka_import.mapping.save")}
                    </Button>
                  </div>
                  {mappingNote === undefined ? null : <p role="status">{mappingNote}</p>}
                </>
              )}
            </>
          )}
        </section>
      ) : null}

      {ready ? (
        <section aria-labelledby="omeka-dry">
          <h3 id="omeka-dry">{t("omeka_import.dry.title")}</h3>
          <p>{t("omeka_import.dry.lead")}</p>
          <div className={styles.actions}>
            <Button variant="secondary" isDisabled={busy} onPress={() => void dryRun()}>
              {t("omeka_import.dry.run")}
            </Button>
          </div>
          {dry === undefined ? null : (
            <div role="status">
              {dry.snapshotFinished ? null : (
                <Note tone="amber">{t("omeka_import.dry.unfinished")}</Note>
              )}
              {dry.report.tooMany === undefined ? null : (
                <Note tone="amber">{t("omeka_import.dry.too_many")}</Note>
              )}
              <p>
                {t("omeka_import.dry.counts", {
                  items: n(dry.report.counts.items),
                  sets: n(dry.report.counts.itemSets),
                  assets: n(dry.report.counts.assets),
                  published: n(dry.report.counts.published),
                  drafts: n(dry.report.counts.drafts),
                })}
              </p>
              {dry.report.unmappedProperties.length === 0 ? null : (
                <p>
                  {t("omeka_import.dry.unmapped", {
                    terms: dry.report.unmappedProperties.map((u) => u.term).join(", "),
                  })}
                </p>
              )}
              {dry.report.cannotPublishCount === 0 ? null : (
                <p>
                  {t("omeka_import.dry.cannot_publish", { count: dry.report.cannotPublishCount })}
                </p>
              )}
              {dry.report.rightsNotes === 0 ? null : (
                <p>{t("omeka_import.dry.rights_notes", { count: dry.report.rightsNotes })}</p>
              )}
              {dry.report.lostFileCount === 0 ? null : (
                <p>{t("omeka_import.dry.lost_files", { count: dry.report.lostFileCount })}</p>
              )}
            </div>
          )}
        </section>
      ) : null}

      {ready ? (
        <section aria-labelledby="omeka-run">
          <h3 id="omeka-run">{t("omeka_import.run.title")}</h3>
          <p>{t("omeka_import.run.lead")}</p>
          {confirming ? (
            <>
              <Note tone="amber">{t("omeka_import.run.are_you_sure")}</Note>
              <div className={styles.actions}>
                <Button variant="primary" isDisabled={busy} onPress={() => void runImport()}>
                  {t("omeka_import.run.confirm")}
                </Button>
                <Button
                  variant="secondary"
                  onPress={() => {
                    setConfirming(false);
                  }}
                >
                  {t("common.cancel")}
                </Button>
              </div>
            </>
          ) : (
            <div className={styles.actions}>
              <Button
                variant="primary"
                isDisabled={busy || snap?.finishedAt === null}
                onPress={() => {
                  setConfirming(true);
                }}
              >
                {t("omeka_import.run.start")}
              </Button>
            </div>
          )}
        </section>
      ) : null}

      {result === undefined ? null : (
        <section aria-labelledby="omeka-report">
          <h3 id="omeka-report">{t("omeka_import.report.title")}</h3>
          <p>
            {t("omeka_import.report.summary", {
              created: n(result.created),
              updated: n(result.updated),
              unchanged: n(result.unchanged),
              files: n(result.filesAttached),
              published: n(result.published),
              redirects: n(result.redirects),
              failures: n(result.failureCount),
            })}
          </p>
          <div className={styles.actions}>
            <Button variant="secondary" onPress={() => void download()}>
              {t("omeka_import.report.download")}
            </Button>
          </div>
        </section>
      )}
    </>
  );
}
