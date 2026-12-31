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
import { ApiError, api, problemText, serverWords } from "../api";
import { Button, Field, Note } from "../components/ui";
import { t } from "../i18n";
import { SettingsTitle } from "./SettingsTitle";
import { useMe } from "../frame/useMe";
import { useReauthenticated } from "../people/Reauth";
import styles from "../people/People.module.css";
import { OmekaCopies } from "./OmekaCopies";
import { OmekaDryRunReport, type DryRun } from "./OmekaDryRunReport";
import { ImportBackground, importEvery } from "./ImportBackground";
import { OmekaUpload, uploadProblem } from "./OmekaUpload";

export const OMEKA_IMPORT_KEY = ["omeka-import"] as const;

export interface OmekaJob {
  readonly kind: "read" | "upload" | "import";
  readonly state: "running" | "done" | "stopped" | "failed";
  readonly stopping: boolean;
  /** Done by the web host's background job, a part at a time (S-1468). */
  readonly background?: boolean;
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
  | {
      readonly to: "field";
      readonly field?: string;
      readonly uriField?: string;
      readonly resourceField?: string;
    };

interface Mapping {
  readonly templateKey: string;
  readonly properties: Readonly<Record<string, Target>>;
}

/** Why a read ended early, in words, for the codes a person can do something about (T-100). */
const READ_WORDS: Readonly<Record<string, string>> = {
  not_allowed: "omeka_report.read.not_allowed",
  key_incomplete: "omeka_report.read.key_incomplete",
  bad_url: "omeka_report.read.not_omeka",
  not_omeka: "omeka_report.read.not_omeka",
  not_json: "omeka_report.read.not_omeka",
  not_public: "omeka_report.read.not_public",
  redirected_away: "omeka_report.read.redirected_away",
  unreachable: "omeka_report.read.unreachable",
  other_source: "omeka_report.read.other_source",
  unreadable_snapshot: "omeka_report.read.unreadable_snapshot",
  disk_full: "omeka_report.read.disk_full",
};

function failed(job: OmekaJob): string {
  const code = job.code ?? "error";
  if (code === "cut_off") return t("import.cut_off");
  const key = job.kind === "read" && Object.hasOwn(READ_WORDS, code) ? READ_WORDS[code] : undefined;
  return key === undefined ? t("omeka_import.job.failed", { code }) : t(key);
}

interface Report {
  readonly result: Readonly<Record<string, number | boolean | string | unknown[]>>;
}

const n = (value: unknown): number => (typeof value === "number" ? value : 0);

function targetText(target: Target): string {
  if (target.to === "title") return t("omeka_import.mapping.title_target");
  if (target.to === "rights") return t("omeka_import.mapping.rights_target");
  // Words, addresses and links to other items may each have a field of their own.
  const fields = [target.field, target.uriField, target.resourceField].filter(
    (f) => f !== undefined,
  );
  return t("omeka_import.mapping.field_target", { field: fields.join(", ") });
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
        <ImportBackground job={job} />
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
          : job.code === "cut_off"
            ? t("import.cut_off")
            : (uploadProblem(job.code ?? "") ?? t("omeka_import.upload.not_whole"))
        : job.state === "stopped"
          ? t(job.code === "lock_lost" ? "import.lock_lost" : "omeka_import.job.stopped")
          : failed(job);
  return (
    <Note tone={job.state === "done" ? "green" : "amber"}>
      {what}: {outcome}
    </Note>
  );
}

export function OmekaImport() {
  const queries = useQueryClient();
  const me = useMe();
  const [siteId, setSiteId] = useState("");
  const reauth = useReauthenticated(t("omeka_import.reauth"));
  const [address, setAddress] = useState("");
  const [identity, setIdentity] = useState("");
  const [credential, setCredential] = useState("");
  const [allowPrivate, setAllowPrivate] = useState(false);
  const [startOver, setStartOver] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [mappingText, setMappingText] = useState<string>();
  const [mappingNote, setMappingNote] = useState<string>();
  const [dry, setDry] = useState<DryRun>();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);

  const status = useQuery({
    queryKey: OMEKA_IMPORT_KEY,
    queryFn: () => api<OmekaStatus>("/api/omeka-import"),
    refetchInterval: (query) =>
      query.state.data?.job?.state === "running" ? importEvery(query.state.data.job) : false,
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

  const title = (
    <SettingsTitle className={styles.panelTitle}>{t("omeka_import.title")}</SettingsTitle>
  );
  if (status.error instanceof ApiError && status.error.code === "not_permitted") {
    return (
      <>
        {title}
        <Note tone="amber">{t("omeka_import.not_permitted")}</Note>
      </>
    );
  }
  // One answer missed while an import runs doesn't take the screen away (S-1845).
  if (status.error !== null && s === undefined) {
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
                : error instanceof ApiError && error.code === "copies_unanswered"
                  ? t("omeka_copies.unanswered")
                  : serverWords(error),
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

  // System settings belong to no site, so the one the archive comes into is chosen here (T-100).
  const sites = (me.data?.sites ?? []).filter(
    (site) => site.organizationId === me.data?.organizationId,
  );
  const only = sites.length === 1 ? sites[0]?.siteId : undefined;
  const chosen = siteId === "" ? (only ?? "") : siteId;
  const siteName = sites.find((site) => site.siteId === chosen)?.siteName ?? "";

  /** A choice changed: what waits for the password was for the ones before, so it is dropped (S-1843). */
  const typed =
    <T,>(set: (value: T) => void) =>
    (value: T) => {
      reauth.cancel();
      set(value);
    };

  const startRead = () =>
    act(async () => {
      await api("/api/omeka-import/read", {
        body: {
          address,
          ...(identity === "" ? {} : { keyIdentity: identity }),
          ...(credential === "" ? {} : { keyCredential: credential }),
          ...(allowPrivate ? { allowPrivate: true } : {}),
          // A finished read is only ever read again from the start (T-100).
          ...(snap !== null && (startOver || snap.finishedAt !== null) ? { fresh: true } : {}),
        },
      });
      setCredential("");
      setIdentity("");
      setStartOver(false);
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
      await api("/api/omeka-import/run", { body: {}, site: chosen });
    });
  const saveMapping = () =>
    act(async () => {
      // "Saved" said of an earlier save isn't left beside one that was refused.
      setMappingNote(undefined);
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
    setProblem(undefined);
    let body: unknown;
    try {
      body = await api<unknown>("/api/omeka-import/report");
    } catch (error) {
      setProblem(problemText(error));
      return;
    }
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
      {status.error === null ? null : <Note tone="amber">{problemText(status.error)}</Note>}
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
          onChange={typed(setAddress)}
          maxLength={2000}
        />
        <Field
          label={t("omeka_import.read.key_identity")}
          name="omeka-key-identity"
          value={identity}
          onChange={typed(setIdentity)}
          autoComplete="off"
          maxLength={200}
          help={t("omeka_import.read.key_help")}
        />
        <Field
          label={t("omeka_import.read.key_credential")}
          name="omeka-key-credential"
          type="password"
          value={credential}
          onChange={typed(setCredential)}
          autoComplete="off"
          maxLength={200}
        />
        <label>
          <input
            type="checkbox"
            checked={allowPrivate}
            onChange={(e) => {
              typed(setAllowPrivate)(e.target.checked);
            }}
          />{" "}
          {t("omeka_import.read.private")}
        </label>
        {snap !== null && snap.finishedAt === null ? (
          <label>
            <input
              type="checkbox"
              checked={startOver}
              onChange={(e) => {
                typed(setStartOver)(e.target.checked);
              }}
            />{" "}
            {t("omeka_report.fresh")}
          </label>
        ) : null}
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
          onChange={reauth.cancel}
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
            <>
              <OmekaDryRunReport dry={dry} />
              <OmekaCopies
                copies={dry.copies ?? []}
                onAnswered={(copies) => {
                  setDry({ ...dry, copies });
                }}
              />
            </>
          )}
        </section>
      ) : null}

      {ready ? (
        <section aria-labelledby="omeka-run">
          <h3 id="omeka-run">{t("omeka_import.run.title")}</h3>
          <p>{t("omeka_import.run.lead")}</p>
          <p>
            <label>
              {t("omeka_import.run.into")}{" "}
              <select
                value={chosen}
                disabled={busy || confirming}
                onChange={(e) => {
                  typed(setSiteId)(e.target.value);
                }}
              >
                {only === undefined ? (
                  <option value="">{t("omeka_import.run.choose")}</option>
                ) : null}
                {sites.map((site) => (
                  <option key={site.siteId} value={site.siteId}>
                    {site.siteName}
                  </option>
                ))}
              </select>
            </label>
          </p>
          {confirming ? (
            <>
              <Note tone="amber">{t("omeka_import.run.are_you_sure", { site: siteName })}</Note>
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
                isDisabled={busy || chosen === "" || snap?.finishedAt === null}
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
          {n(result.alreadyHere) === 0 ? null : (
            <p>{t("omeka_copies.result", { count: n(result.alreadyHere) })}</p>
          )}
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
