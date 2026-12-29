/**
 * The record editor's Text tab (S-624, D-625, D-626): the page text of a
 * digital asset's page images and PDFs, and volunteer transcription for
 * the other kinds of record.
 *
 * - Each file that has pages, with its state in words (not read, waiting,
 *   read by machine, checked, problem), from one read of
 *   `GET /api/records/:id/text`. Its name opens its text beside its
 *   picture (T-117d's TextPanel: Read the text, Save as checked,
 *   Publish); the open file is in the address (`?tab=text&file=`).
 * - "Read the text of every file here" (`POST /api/records/:id/text/read`):
 *   the server queues the unread files for the background job, a limited
 *   number a press, and says how many more wait.
 *
 * Its own chunk, loaded when the tab first opens. Who may do what is the
 * server's: a refusal is shown as it says.
 */
import { Suspense, useState } from "react";
import { Link } from "react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, problemText } from "../api";
import { Button, Note } from "../components/ui";
import { t } from "../i18n";
import { servable, type FileListReply } from "./FilesPanel";
import type { Reading } from "./TextPanel";
import { TranscriptionPanel } from "./TranscriptionPanel";
import { filesKey, hasPages } from "./queries";
import styles from "./Records.module.css";
import { lazyPart } from "../lazyScreen";

const TextPanel = lazyPart(() => import("./TextPanel"));

/** One file's state as the server lists it. */
export interface FileTextState {
  readonly fileId: string;
  readonly pages: number;
  readonly checked: number;
  readonly reading: Reading | null;
}

export type TextState = "not_read" | "waiting" | "machine" | "checked" | "problem";

/** A file's state at a glance: a note that waits or failed first, then its pages' text. */
export function textState(state: FileTextState | undefined): TextState {
  if (state === undefined) return "not_read";
  if (state.reading !== null) return state.reading.problem === null ? "waiting" : "problem";
  if (state.pages === 0) return "not_read";
  return state.checked >= state.pages ? "checked" : "machine";
}

const TONES: Readonly<Record<TextState, "gray" | "blue" | "amber" | "green">> = {
  not_read: "gray",
  waiting: "blue",
  machine: "amber",
  checked: "green",
  problem: "amber",
};

function stateLabel(state: TextState): string {
  switch (state) {
    case "not_read":
      return t("records.text.state.not_read");
    case "waiting":
      return t("records.text.state.waiting");
    case "machine":
      return t("records.text.state.machine");
    case "checked":
      return t("records.text.state.checked");
    case "problem":
      return t("records.text.state.problem");
  }
}

export const textStatesKey = (recordId: string) => ["record", recordId, "text-states"] as const;

interface Props {
  readonly siteId: string;
  readonly recordId: string;
  readonly kind: string;
  readonly canEdit: boolean;
  readonly canPublish: boolean;
  /** The file whose text is open (from the address). */
  readonly fileId: string | undefined;
  /** The address of this tab with a file open, or none. */
  readonly fileHref: (fileId: string | undefined) => string;
  readonly onCloseFile: () => void;
  /** Whether text was typed and not saved, so leaving asks first (S-1696). */
  readonly onUnsaved?: (unsaved: boolean) => void;
}

export default function TextTab(props: Props) {
  if (props.kind !== "digital_asset") {
    return (
      <TranscriptionPanel
        key={`${props.recordId}-transcription`}
        siteId={props.siteId}
        recordId={props.recordId}
      />
    );
  }
  return <PageTexts {...props} />;
}

function PageTexts(props: Props) {
  const { siteId, recordId } = props;
  const queries = useQueryClient();
  const files = useQuery({
    queryKey: filesKey(recordId),
    queryFn: () =>
      api<FileListReply>(`/api/records/${encodeURIComponent(recordId)}/files`, { site: siteId }),
    refetchOnWindowFocus: false,
  });
  const states = useQuery({
    queryKey: textStatesKey(recordId),
    queryFn: () =>
      api<{ files: readonly FileTextState[] }>(
        `/api/records/${encodeURIComponent(recordId)}/text`,
        { site: siteId },
      ),
    refetchOnWindowFocus: false,
  });
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ tone: "amber" | "blue"; text: string }>();
  const paged = (files.data?.files ?? []).filter(
    (f) => hasPages(f.mediaType) && f.nagpraKept !== true,
  );
  const stateOf = new Map((states.data?.files ?? []).map((s) => [s.fileId, s]));
  const open = paged.find((f) => f.id === props.fileId);
  const refreshStates = () => {
    void queries.invalidateQueries({ queryKey: textStatesKey(recordId) });
  };

  async function readAll() {
    setBusy(true);
    setNotice(undefined);
    try {
      const reply = await api<{ queued: number; left: number }>(
        `/api/records/${encodeURIComponent(recordId)}/text/read`,
        { method: "POST", site: siteId, body: {} },
      );
      setNotice({
        tone: "blue",
        text:
          reply.queued === 0
            ? t("records.text.read_all.none")
            : reply.left === 0
              ? t("records.text.read_all.asked", { count: reply.queued })
              : t("records.text.read_all.more", { count: reply.queued, left: reply.left }),
      });
      refreshStates();
    } catch (error) {
      setNotice({ tone: "amber", text: problemText(error) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <section className={styles.panel} aria-labelledby="text-files-title">
        <h2 id="text-files-title" className={styles.sectionTitle}>
          {t("records.text.title")}
        </h2>
        {props.canEdit ? (
          <div className={styles.actions}>
            <Button variant="secondary" isDisabled={busy} onPress={() => void readAll()}>
              {t("records.text.read_all")}
            </Button>
          </div>
        ) : null}
        <div aria-live="polite">
          {notice === undefined ? null : (
            <Note tone={notice.tone} alert={notice.tone === "amber"}>
              {notice.text}
            </Note>
          )}
        </div>
        {states.data === undefined && states.isError ? (
          <Note tone="amber" alert>
            {problemText(states.error)}
          </Note>
        ) : null}
        {files.isPending ? (
          <p role="status">{t("common.loading")}</p>
        ) : files.isError ? (
          <Note tone="amber" alert>
            {problemText(files.error)}
          </Note>
        ) : paged.length === 0 ? (
          <p className={styles.meta}>{t("records.text.no_files")}</p>
        ) : (
          <ul className={styles.textFiles} aria-label={t("records.text.files")}>
            {paged.map((f) => {
              const state = textState(stateOf.get(f.id));
              return (
                <li key={f.id}>
                  <Link
                    to={props.fileHref(f.id)}
                    replace
                    preventScrollReset
                    {...(f.id === props.fileId ? { "aria-current": "true" as const } : {})}
                  >
                    {f.name}
                  </Link>{" "}
                  {/* Not known isn't "Not read" (S-1697). */}
                  {states.data === undefined && !states.isPending ? null : (
                    <span className={`${styles.pill} ${styles[TONES[state]]}`}>
                      {states.isPending ? t("common.loading") : stateLabel(state)}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
      {open === undefined ? null : (
        <Suspense fallback={<p role="status">{t("text_panel.loading")}</p>}>
          <TextPanel
            key={open.id}
            siteId={siteId}
            recordId={recordId}
            file={open}
            canChange={props.canEdit}
            canPublish={props.canPublish}
            showImage={servable(open)}
            onClose={props.onCloseFile}
            onChanged={refreshStates}
            {...(props.onUnsaved === undefined ? {} : { onUnsaved: props.onUnsaved })}
          />
        </Suspense>
      )}
    </>
  );
}
