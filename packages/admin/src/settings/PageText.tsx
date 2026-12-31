/**
 * Settings › Page text (S-619, D-721; system managers): how much of the
 * page images' and PDFs' text has been read, what waits, what stopped and
 * why, and "Read the text of every file not read yet", for every site or
 * one, saying first how many files and about how long. The background job
 * reads them a few at a time, after any page someone asks for by itself.
 * Reading itself can be turned off and on here (S-1002, System settings'
 * `readPageText`). The server decides everything; this screen shows its
 * answers.
 */
import { useState, type SubmitEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, api, problemText } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import { useMe } from "../frame/useMe";
import { t } from "../i18n";
import { SettingsTitle } from "./SettingsTitle";
import { useReauthenticated } from "../people/Reauth";
import { Choice } from "../records/controls";
import { recordPath } from "../records/model";
import styles from "../people/People.module.css";

const KEY = ["system", "page-text"] as const;
/** How often the numbers are read again while files wait. */
const REFRESH_MS = 60_000;

interface Backlog {
  readonly read: number;
  readonly waiting: number;
  readonly unread: number;
  readonly notClean: number;
  readonly stopped: Readonly<Record<string, number>>;
  readonly stoppedFiles: readonly {
    readonly recordId: string;
    readonly siteId: string | null;
    readonly fileName: string;
    readonly problem: string;
  }[];
  /** How many files the background job reads each time, and how often. */
  readonly pace: { readonly files: number; readonly minutes: number };
  /** Reading is off on the server itself, whatever System settings say (S-1002). */
  readonly serverOff?: boolean;
}

interface StoredSettings {
  readonly settings: Record<string, unknown>;
  readonly version: number;
}
const SETTINGS_KEY = ["system-settings"] as const;

/** The switch for reading by machine (S-1002): every other setting goes back as read. */
function ReadingSwitch(props: {
  readonly stored: StoredSettings;
  readonly justSaved: boolean;
  readonly onSaved: (version: number) => void;
}) {
  const { stored } = props;
  const queries = useQueryClient();
  const [on, setOn] = useState(stored.settings.readPageText !== false);
  const [saved, setSaved] = useState(props.justSaved);
  const save = useMutation({
    mutationFn: () =>
      api<StoredSettings>("/api/system-settings", {
        method: "PUT",
        body: { settings: { ...stored.settings, readPageText: on } },
        ...(stored.version === 0 ? { ifNoneMatch: true } : { ifMatch: stored.version }),
      }),
    onSuccess: (reply) => {
      props.onSaved(reply.version);
      queries.setQueryData(SETTINGS_KEY, reply);
    },
  });
  const reauth = useReauthenticated(t("deleted.days_reauth"));
  const conflict = save.error instanceof ApiError && save.error.status === 412;
  const asksAgain =
    save.error instanceof ApiError && save.error.code === "reauthentication_required";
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
      <form className={styles.panel} aria-labelledby="page-text-switch" onSubmit={submit}>
        <h3 id="page-text-switch">{t("page_text.switch_title")}</h3>
        <p>
          <label>
            <input
              type="checkbox"
              checked={on}
              onChange={(event) => {
                setSaved(false);
                setOn(event.currentTarget.checked);
              }}
            />{" "}
            {t("page_text.switch")}
          </label>
        </p>
        <p className={styles.muted}>{t("page_text.switch_help")}</p>
        {save.error === null || asksAgain ? null : (
          <Note tone="amber" alert>
            {conflict ? t("deleted.days_conflict") : problemText(save.error)}
          </Note>
        )}
        <div aria-live="polite">
          {saved ? <Note tone="green">{t("page_text.switch_saved")}</Note> : null}
        </div>
        <div>
          <Button type="submit" variant="primary" isDisabled={save.isPending}>
            {t("page_text.switch_save")}
          </Button>
        </div>
      </form>
      {reauth.form}
    </>
  );
}

/** About how long so many files take at the job's pace, in plain words. */
export function readingTime(files: number, pace: Backlog["pace"]): string {
  const minutes = Math.ceil(files / Math.max(1, pace.files)) * pace.minutes;
  if (minutes < 90) return t("page_text.time.minutes", { count: minutes });
  const hours = Math.round(minutes / 60);
  if (hours < 48) return t("page_text.time.hours", { count: hours });
  return t("page_text.time.days", { count: Math.round(hours / 24) });
}

export function PageText() {
  const queries = useQueryClient();
  const me = useMe();
  const [siteId, setSiteId] = useState("");
  const [stopped, setStopped] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "green" | "amber"; text: string }>();
  const query = useQuery({
    queryKey: [...KEY, siteId],
    queryFn: () =>
      api<Backlog>(
        `/api/system/page-text${siteId === "" ? "" : `?site=${encodeURIComponent(siteId)}`}`,
      ),
    retry: false,
    refetchInterval: (q) => ((q.state.data?.waiting ?? 0) > 0 ? REFRESH_MS : false),
  });
  const settings = useQuery({
    queryKey: SETTINGS_KEY,
    queryFn: () => api<StoredSettings>("/api/system-settings"),
    retry: false,
    refetchOnReconnect: false,
  });
  // The switch starts fresh for each version, so "Saved" is kept here.
  const [savedVersion, setSavedVersion] = useState<number>();
  const title = <SettingsTitle className={styles.panelTitle}>{t("page_text.title")}</SettingsTitle>;
  if (query.error !== null) {
    const denied = query.error instanceof ApiError && query.error.code === "not_permitted";
    return (
      <>
        {title}
        <Note tone="amber" alert={!denied}>
          {denied ? t("page_text.not_permitted") : problemText(query.error)}
        </Note>
      </>
    );
  }
  const sites = (me.data?.sites ?? []).filter((s) => s.organizationId === me.data?.organizationId);
  const b = query.data;
  const problems = Object.entries(b?.stopped ?? {});
  const stoppedCount = problems.reduce((n, [, count]) => n + count, 0);
  const asking = (b?.unread ?? 0) + (stopped ? stoppedCount : 0);

  async function readAll() {
    setBusy(true);
    setMessage(undefined);
    try {
      const done = await api<Backlog & { queued: number }>("/api/system/page-text/read", {
        body: { ...(siteId === "" ? {} : { siteId }), stopped },
      });
      setMessage({
        tone: "green",
        text: t("page_text.asked", {
          count: done.queued,
          time: readingTime(done.waiting, done.pace),
        }),
      });
      setStopped(false);
    } catch (error) {
      setMessage({ tone: "amber", text: problemText(error) });
    } finally {
      setBusy(false);
      await queries.invalidateQueries({ queryKey: KEY });
    }
  }

  return (
    <>
      {title}
      <p>{t("page_text.lead")}</p>
      {settings.data === undefined ? null : (
        <ReadingSwitch
          key={settings.data.version}
          stored={settings.data}
          justSaved={savedVersion === settings.data.version}
          onSaved={setSavedVersion}
        />
      )}
      {b?.serverOff === true ? (
        <Note tone="amber">{t("page_text.server_off")}</Note>
      ) : settings.data?.settings.readPageText === false ? (
        <Note tone="amber">{t("page_text.off")}</Note>
      ) : null}
      {sites.length < 2 ? null : (
        <Choice
          label={t("page_text.site")}
          value={siteId}
          options={[
            { id: "", label: t("page_text.every_site") },
            ...sites.map((s) => ({ id: s.siteId, label: s.siteName })),
          ]}
          isDisabled={busy}
          onChange={(v) => {
            setSiteId(v);
            setStopped(false);
            setMessage(undefined);
          }}
        />
      )}
      {b === undefined ? (
        <p className={styles.muted} role="status">
          {t("common.loading")}
        </p>
      ) : (
        <>
          <ul aria-label={t("page_text.progress")}>
            <li>{t("page_text.read", { count: b.read })}</li>
            <li>
              {b.waiting === 0
                ? t("page_text.waiting_none")
                : t("page_text.waiting", {
                    count: b.waiting,
                    time: readingTime(b.waiting, b.pace),
                  })}
            </li>
            <li>{t("page_text.unread", { count: b.unread })}</li>
            {b.notClean === 0 ? null : <li>{t("page_text.not_clean", { count: b.notClean })}</li>}
            {problems.map(([problem, count]) => (
              <li key={problem}>{t(`page_text.stopped.${problem}`, { count })}</li>
            ))}
          </ul>
          {stoppedCount === 0 ? null : (
            <>
              <details>
                <summary>{t("page_text.stopped_files", { count: stoppedCount })}</summary>
                <ul aria-label={t("page_text.stopped_files", { count: stoppedCount })}>
                  {b.stoppedFiles.map((f, i) => {
                    const href = f.siteId === null ? undefined : recordPath(f.siteId, f.recordId);
                    return (
                      <li key={`${f.recordId} ${String(i)}`}>
                        {href === undefined ? (
                          f.fileName
                        ) : (
                          <TextLink href={href}>{f.fileName}</TextLink>
                        )}
                        {": "}
                        {t(`page_text.why.${f.problem}`)}
                      </li>
                    );
                  })}
                </ul>
                {b.stoppedFiles.length < stoppedCount ? (
                  <p className={styles.muted}>
                    {t("page_text.stopped_more", { count: b.stoppedFiles.length })}
                  </p>
                ) : null}
              </details>
              <p>
                <label>
                  <input
                    type="checkbox"
                    checked={stopped}
                    disabled={busy}
                    onChange={(event) => {
                      setStopped(event.currentTarget.checked);
                    }}
                  />{" "}
                  {t("page_text.include_stopped")}
                </label>
              </p>
            </>
          )}
          <p>
            {asking === 0
              ? t("page_text.nothing")
              : t("page_text.would", {
                  count: asking,
                  time: readingTime(asking + b.waiting, b.pace),
                })}
          </p>
          <p>
            <Button
              variant="secondary"
              isDisabled={busy || asking === 0}
              onPress={() => void readAll()}
            >
              {t("page_text.button")}
            </Button>
          </p>
        </>
      )}
      <div aria-live="polite">
        {message === undefined ? null : <Note tone={message.tone}>{message.text}</Note>}
      </div>
    </>
  );
}
