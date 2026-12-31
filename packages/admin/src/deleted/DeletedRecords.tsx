/**
 * The Deleted list (S-556b, D-586): deleted records the person may restore,
 * newest deletion first, each with who deleted it, why and until when it
 * can come back. Restore asks first, says what the restore would drop (the
 * server tries it and undoes it, `check: true`), then puts the record back
 * as a draft and says which links to records deleted since were dropped. A
 * system manager also sets here how many days a deletion can be undone
 * (`deletedRecordDays`, 1 to 365), as System settings keep it.
 *
 * Loaded when opened (its own chunk). The server decides who sees what:
 * every title and name is shown as text.
 */
import { CardTable } from "../components/CardTable";
import { useState, type SubmitEvent } from "react";
import { useOutletContext } from "react-router";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, api, problemText } from "../api";
import { Button, Field, Note, TextLink } from "../components/ui";
import type { FrameContext } from "../frame/Frame";
import frame from "../frame/Frame.module.css";
import styles from "../people/People.module.css";
import { useReauthenticated } from "../people/Reauth";
import { when } from "../people/types";
import { KIND_LABELS, recordPath } from "../records/model";
import { t } from "../i18n";

export interface DeletedEntry {
  readonly recordId: string;
  readonly title: string;
  readonly kind: string;
  readonly siteId: string | null;
  readonly version: number;
  readonly deletedBy: string;
  readonly reason?: string;
  readonly deletedAt: string;
  readonly restoreUntil: string;
  /** Deleted with it, and back with it (S-929). */
  readonly scans?: number;
  readonly files?: number;
}

export interface DeletedPage {
  readonly records: readonly DeletedEntry[];
  readonly days: number;
  readonly next: string | null;
}

export interface Restored {
  readonly recordId: string;
  readonly version: number;
  readonly title: string;
  readonly droppedLinks: readonly { readonly field: string; readonly count: number }[];
  readonly scans?: number;
  readonly files?: number;
  /** Files whose copies are gone from the server. */
  readonly missingFiles?: readonly string[];
  readonly checked?: true;
}

/** Whether scans or files go with it. */
const withIt = (e: { readonly scans?: number; readonly files?: number }) =>
  (e.scans ?? 0) > 0 || (e.files ?? 0) > 0;
const counts = (e: { readonly scans?: number; readonly files?: number }) => ({
  scans: e.scans ?? 0,
  files: e.files ?? 0,
});

export const DELETED_KEY = ["deleted-records"] as const;

function listPath(before: string | null): string {
  return before === null
    ? "/api/deleted-records"
    : `/api/deleted-records?${new URLSearchParams({ before }).toString()}`;
}

function dropped(links: Restored["droppedLinks"]): string {
  return links
    .map((l) => t("deleted.dropped_field", { field: l.field, count: l.count }))
    .join("; ");
}

export function DeletedRecords() {
  const list = useInfiniteQuery({
    queryKey: DELETED_KEY,
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => api<DeletedPage>(listPath(pageParam)),
    getNextPageParam: (last) => last.next,
  });
  const queries = useQueryClient();
  const [asking, setAsking] = useState<{ entry: DeletedEntry; check: Restored } | undefined>();
  const [done, setDone] = useState<{ entry: DeletedEntry; restored: Restored } | undefined>();
  const [problem, setProblem] = useState<string | undefined>();
  const [busy, setBusy] = useState<string | undefined>();

  async function ask(entry: DeletedEntry) {
    setProblem(undefined);
    setDone(undefined);
    setBusy(entry.recordId);
    try {
      const check = await api<Restored>(`/api/deleted-records/${entry.recordId}/restore`, {
        method: "POST",
        body: { check: true },
      });
      setAsking({ entry, check });
    } catch (error) {
      setProblem(problemText(error));
    } finally {
      setBusy(undefined);
    }
  }

  async function restore(entry: DeletedEntry) {
    setProblem(undefined);
    setBusy(entry.recordId);
    try {
      const restored = await api<Restored>(`/api/deleted-records/${entry.recordId}/restore`, {
        method: "POST",
        body: {},
      });
      setAsking(undefined);
      setDone({ entry, restored });
      await queries.invalidateQueries({ queryKey: DELETED_KEY });
    } catch (error) {
      setProblem(problemText(error));
    } finally {
      setBusy(undefined);
    }
  }

  const heading = (
    <div>
      <h1 className={frame.pageTitle}>{t("deleted.title")}</h1>
      <p className={frame.lead}>{t("deleted.lead")}</p>
    </div>
  );
  if (list.data === undefined) {
    return (
      <>
        {heading}
        {list.error === null ? (
          <p role="status">{t("common.loading")}</p>
        ) : (
          <Note tone="amber">{problemText(list.error)}</Note>
        )}
      </>
    );
  }
  const entries = list.data.pages.flatMap((p) => p.records);
  const days = list.data.pages[0]?.days ?? 30;
  const doneLink =
    done?.entry.siteId === undefined || done.entry.siteId === null
      ? undefined
      : recordPath(done.entry.siteId, done.restored.recordId);
  return (
    <>
      {heading}
      <p className={styles.muted}>{t("deleted.days_line", { days })}</p>
      {done === undefined ? null : (
        <div aria-live="polite">
          <Note tone="green">
            {t("deleted.restored", { title: done.restored.title })}{" "}
            {withIt(done.restored) ? (
              <>{t("deleted.restored_with", counts(done.restored))} </>
            ) : null}
            {(done.restored.missingFiles?.length ?? 0) === 0 ? null : (
              <>
                {t("deleted.confirm_missing", {
                  files: done.restored.missingFiles?.join(", ") ?? "",
                })}{" "}
              </>
            )}
            {done.restored.droppedLinks.length === 0
              ? null
              : t("deleted.restored_dropped", { links: dropped(done.restored.droppedLinks) })}{" "}
            {doneLink === undefined ? null : (
              <TextLink href={doneLink}>{t("deleted.open_record")}</TextLink>
            )}
          </Note>
          {done.entry.kind === "digital_asset" ? (
            <ReturnableFiles recordId={done.restored.recordId} version={done.restored.version} />
          ) : null}
        </div>
      )}
      {problem === undefined ? null : (
        <Note tone="amber" alert>
          {problem}
        </Note>
      )}
      {entries.length === 0 ? (
        <p>{t("deleted.none")}</p>
      ) : (
        <CardTable className={styles.table}>
          <caption className={styles.muted}>{t("deleted.caption")}</caption>
          <thead>
            <tr>
              <th scope="col">{t("deleted.col_record")}</th>
              <th scope="col">{t("deleted.col_deleted")}</th>
              <th scope="col">{t("deleted.col_until")}</th>
              <th scope="col">
                <span className={styles.muted}>{t("deleted.col_action")}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {entries.map((e) => (
              <tr key={e.recordId}>
                <td>
                  {e.title}
                  <br />
                  <span className={styles.muted}>{KIND_LABELS[e.kind] ?? e.kind}</span>
                  {withIt(e) ? (
                    <>
                      <br />
                      <span className={styles.muted}>{t("deleted.with", counts(e))}</span>
                    </>
                  ) : null}
                </td>
                <td>
                  {t("deleted.by_line", { when: when(e.deletedAt), who: e.deletedBy })}
                  {e.reason === undefined ? null : (
                    <>
                      <br />
                      <span className={styles.muted}>
                        {t("deleted.reason", { reason: e.reason })}
                      </span>
                    </>
                  )}
                </td>
                <td>{when(e.restoreUntil)}</td>
                <td>
                  {asking?.entry.recordId === e.recordId ? (
                    <div role="group" aria-label={t("deleted.confirm_label", { title: e.title })}>
                      <p>
                        {t("deleted.confirm")}{" "}
                        {withIt(asking.check) ? (
                          <>{t("deleted.confirm_with", counts(asking.check))} </>
                        ) : null}
                        {(asking.check.missingFiles?.length ?? 0) === 0 ? null : (
                          <>
                            {t("deleted.confirm_missing", {
                              files: asking.check.missingFiles?.join(", ") ?? "",
                            })}{" "}
                          </>
                        )}
                        {asking.check.droppedLinks.length === 0
                          ? t("deleted.confirm_no_links")
                          : t("deleted.confirm_links", {
                              links: dropped(asking.check.droppedLinks),
                            })}{" "}
                        {t("deleted.confirm_not_back")}
                      </p>
                      <Button
                        variant="primary"
                        isDisabled={busy !== undefined}
                        onPress={() => {
                          void restore(e);
                        }}
                      >
                        {t("deleted.restore_now")}
                      </Button>{" "}
                      <Button
                        variant="secondary"
                        onPress={() => {
                          setAsking(undefined);
                        }}
                      >
                        {t("deleted.cancel")}
                      </Button>
                    </div>
                  ) : (
                    <Button
                      variant="secondary"
                      isDisabled={busy !== undefined}
                      aria-label={t("deleted.restore_label", { title: e.title })}
                      onPress={() => {
                        void ask(e);
                      }}
                    >
                      {t("deleted.restore")}
                    </Button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </CardTable>
      )}
      {list.hasNextPage ? (
        <div>
          <Button
            variant="secondary"
            isDisabled={list.isFetchingNextPage}
            onPress={() => {
              void list.fetchNextPage();
            }}
          >
            {t("deleted.more")}
          </Button>
        </div>
      ) : null}
      {list.isFetchNextPageError ? (
        <Note tone="amber" alert>
          {problemText(list.error)}
        </Note>
      ) : null}
      <DaysSetting />
    </>
  );
}

interface StoredSettings {
  readonly settings: Record<string, unknown>;
  readonly version: number;
}

const SETTINGS_KEY = ["system-settings"] as const;

/**
 * The days a deletion can be undone, for a system manager (the one who may
 * read System settings): every other setting is sent back as read.
 */
function DaysSetting() {
  const { me } = useOutletContext<FrameContext>();
  const read = useQuery({
    queryKey: SETTINGS_KEY,
    enabled: me.systemAdmin,
    queryFn: () => api<StoredSettings>("/api/system-settings"),
    retry: false,
    refetchOnReconnect: false,
  });
  // The form starts fresh for each version, so "Saved" is kept here.
  const [savedVersion, setSavedVersion] = useState<number>();
  if (read.data === undefined) return null;
  return (
    <DaysForm
      key={read.data.version}
      stored={read.data}
      justSaved={savedVersion === read.data.version}
      onSaved={setSavedVersion}
    />
  );
}

function DaysForm(props: {
  readonly stored: StoredSettings;
  readonly justSaved: boolean;
  readonly onSaved: (version: number) => void;
}) {
  const { stored } = props;
  const queries = useQueryClient();
  const current = stored.settings.deletedRecordDays;
  const [days, setDays] = useState(typeof current === "number" ? String(current) : "30");
  const [saved, setSaved] = useState(props.justSaved);
  const save = useMutation({
    mutationFn: () => {
      const typed = days.trim();
      const body = {
        settings: {
          ...stored.settings,
          // A whole number as a number; anything else as typed, so the server says what's wrong.
          deletedRecordDays: /^[0-9]{1,4}$/.test(typed) ? Number(typed) : typed,
        },
      };
      return stored.version === 0
        ? api<StoredSettings>("/api/system-settings", {
            method: "PUT",
            body,
            ifNoneMatch: true,
          })
        : api<StoredSettings>("/api/system-settings", {
            method: "PUT",
            body,
            ifMatch: stored.version,
          });
    },
    onSuccess: async (reply) => {
      props.onSaved(reply.version);
      queries.setQueryData(SETTINGS_KEY, reply);
      setSaved(true);
      await queries.invalidateQueries({ queryKey: DELETED_KEY });
    },
  });
  const reauth = useReauthenticated(t("deleted.days_reauth"));
  const conflict = save.error instanceof ApiError && save.error.status === 412;
  function submit(event: SubmitEvent) {
    event.preventDefault();
    setSaved(false);
    void reauth
      .run(async () => {
        await save.mutateAsync();
      })
      .catch(() => undefined);
  }
  return (
    <>
      <form
        className={`${styles.panel} ${styles.form}`}
        aria-labelledby="deleted-days"
        onSubmit={submit}
      >
        <h2 id="deleted-days">{t("deleted.days_title")}</h2>
        <Field
          label={t("deleted.days_label")}
          name="deletedRecordDays"
          value={days}
          inputMode="numeric"
          onChange={(value) => {
            setSaved(false);
            setDays(value);
          }}
          help={t("deleted.days_help")}
        />
        {conflict ? (
          <Note tone="amber" alert>
            {t("deleted.days_conflict")}
          </Note>
        ) : save.error === null ? null : (
          <Note tone="amber" alert>
            {problemText(save.error)}
          </Note>
        )}
        {saved ? (
          <div aria-live="polite">
            <Note tone="green">{t("deleted.days_saved")}</Note>
          </div>
        ) : null}
        <div>
          <Button type="submit" variant="primary" isDisabled={save.isPending}>
            {t("deleted.days_save")}
          </Button>
        </div>
      </form>
      {reauth.form}
    </>
  );
}

interface ReturnableFile {
  readonly fileId: string;
  readonly name: string;
  readonly size: number;
  readonly mediaType: string;
  readonly removedAt: string;
}

/**
 * The files removed from a restored asset in the days before its deletion
 * (S-582, D-591), offered back: all ticked; Bring back attaches again those
 * whose copies are still on the server, and says which are gone.
 */
function ReturnableFiles(props: { readonly recordId: string; readonly version: number }) {
  const offered = useQuery({
    queryKey: ["returnable-files", props.recordId],
    queryFn: () =>
      api<{ files: readonly ReturnableFile[] }>(`/api/records/${props.recordId}/returnable-files`),
  });
  const [unticked, setUnticked] = useState<ReadonlySet<string>>(new Set());
  const take = useMutation({
    mutationFn: (fileIds: readonly string[]) =>
      api<{ returned: readonly { readonly held: boolean }[]; gone: readonly string[] }>(
        `/api/records/${props.recordId}/returnable-files`,
        { method: "POST", body: { fileIds }, ifMatch: props.version },
      ),
  });
  const files = offered.data?.files ?? [];
  if (files.length === 0) return null;
  const chosen = files.filter((f) => !unticked.has(f.fileId)).map((f) => f.fileId);
  if (take.data !== undefined) {
    return (
      <Note tone={take.data.gone.length === 0 ? "green" : "amber"}>
        {t("deleted.files_back", { count: take.data.returned.length })}
        {take.data.gone.length === 0
          ? null
          : ` ${t("deleted.files_gone", { count: take.data.gone.length })}`}
        {take.data.returned.some((r) => r.held) ? ` ${t("deleted.files_held")}` : null}
      </Note>
    );
  }
  return (
    <section aria-labelledby="returnable-files-title">
      <h2 id="returnable-files-title">{t("deleted.files_title")}</h2>
      <p className={styles.muted}>{t("deleted.files_lead")}</p>
      <ul>
        {files.map((f) => (
          <li key={f.fileId}>
            <label>
              <input
                type="checkbox"
                checked={!unticked.has(f.fileId)}
                disabled={take.isPending}
                onChange={(e) => {
                  const next = new Set(unticked);
                  if (e.target.checked) next.delete(f.fileId);
                  else next.add(f.fileId);
                  setUnticked(next);
                }}
              />{" "}
              {f.name}
            </label>{" "}
            <span className={styles.muted}>
              {t("deleted.file_removed", { when: when(f.removedAt) })}
            </span>
          </li>
        ))}
      </ul>
      {take.error === null ? null : (
        <Note tone="amber" alert>
          {problemText(take.error)}
        </Note>
      )}
      <Button
        isDisabled={chosen.length === 0 || take.isPending}
        onPress={() => {
          take.mutate(chosen);
        }}
      >
        {t("deleted.files_bring_back")}
      </Button>
    </section>
  );
}
