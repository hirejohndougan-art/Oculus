/**
 * Sites › Transcriptions (T-140d2, D-504, D-509): the pages volunteers typed
 * up on the site's public pages, waiting, approved or rejected, newest
 * first. A waiting one shows the volunteer's text (or their rows as a
 * table, T-140b) and is approved, its text then the page's text (shown on
 * the public site or not), or rejected, each with an optional note. The
 * server decides who reviews (anyone else's list is 404, and the screen
 * says so) and gives a volunteer's email address to the site's managers
 * only. Loaded when opened, outside the admin's first load.
 */
import { useState } from "react";
import { useParams, useOutletContext } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, api, problemText } from "../api";
import { Button, Note } from "../components/ui";
import type { FrameContext } from "../frame/Frame";
import { t } from "../i18n";
import records from "../records/Records.module.css";
import { whenText } from "../records/model";
import styles from "../submissions/Submissions.module.css";

type State = "pending" | "approved" | "rejected";
const STATES: readonly State[] = ["pending", "approved", "rejected"];

export interface Transcription {
  readonly id: string;
  readonly recordId: string;
  readonly recordTitle: string;
  readonly fileId: string;
  readonly page: number;
  readonly text: string;
  readonly volunteerName: string;
  readonly volunteerEmail: string | null;
  readonly credit: boolean;
  readonly receivedAt: string;
  readonly state: State;
  readonly reviewNote: string | null;
  readonly table: {
    readonly columns: readonly string[];
    readonly rows: readonly (readonly string[])[];
  } | null;
}

export const transcriptionsKey = (siteId: string, state: State) =>
  ["site", siteId, "transcriptions", state] as const;

export function SiteTranscriptions() {
  const { me } = useOutletContext<FrameContext>();
  const { siteId = "" } = useParams();
  const site = me.sites.find((s) => s.siteId === siteId);
  const [state, setState] = useState<State>("pending");
  const [announced, setAnnounced] = useState<string>();
  const list = useQuery({
    queryKey: transcriptionsKey(siteId, state),
    queryFn: () =>
      api<{ transcriptions: Transcription[] }>(
        `/api/sites/${encodeURIComponent(siteId)}/transcriptions?state=${state}`,
        { site: siteId },
      ),
    retry: false,
  });
  const heading = (
    <div>
      <h1 className={records.pageTitle}>
        {t("transcribe.queue.title")}
        {site === undefined ? "" : `: ${site.siteName}`}
      </h1>
      <p className={records.lead}>{t("transcribe.queue.lead")}</p>
    </div>
  );
  if (list.error instanceof ApiError && list.error.status === 404) {
    return (
      <>
        {heading}
        <Note tone="blue">{t("transcribe.queue.not_yours")}</Note>
      </>
    );
  }
  return (
    <>
      {heading}
      <div role="group" aria-label={t("transcribe.queue.which")}>
        <ul className={styles.filters}>
          {STATES.map((s) => (
            <li key={s}>
              <button
                type="button"
                className={styles.filter}
                aria-pressed={state === s}
                onClick={() => {
                  setState(s);
                  setAnnounced(undefined);
                }}
              >
                {t(`transcribe.state.${s}`)}
              </button>
            </li>
          ))}
        </ul>
      </div>
      <div aria-live="polite">
        {announced === undefined ? null : <Note tone="green">{announced}</Note>}
      </div>
      {list.data === undefined ? (
        list.error === null ? (
          <p role="status">{t("common.loading")}</p>
        ) : (
          <Note tone="amber" alert>
            {problemText(list.error)}
          </Note>
        )
      ) : list.data.transcriptions.length === 0 ? (
        <p className={records.meta}>{t("transcribe.queue.none")}</p>
      ) : (
        <ul className={styles.list}>
          {list.data.transcriptions.map((one) => (
            <TranscriptionCard
              key={one.id}
              siteId={siteId}
              transcription={one}
              onDone={setAnnounced}
            />
          ))}
        </ul>
      )}
    </>
  );
}

function TranscriptionCard(props: {
  readonly siteId: string;
  readonly transcription: Transcription;
  readonly onDone: (text: string) => void;
}) {
  const { siteId, transcription: one } = props;
  const queries = useQueryClient();
  const [note, setNote] = useState("");
  const [shown, setShown] = useState(true);
  const review = useMutation({
    mutationFn: (verdict: "approve" | "reject") => {
      const body: Record<string, unknown> = verdict === "approve" ? { public: shown } : {};
      if (note.trim() !== "") body.note = note.trim();
      return api<{ transcription: Transcription }>(
        `/api/transcriptions/${encodeURIComponent(one.id)}/${verdict}`,
        { method: "POST", body, site: siteId },
      );
    },
    onSuccess: async (reply) => {
      props.onDone(
        t(
          reply.transcription.state === "approved"
            ? "transcribe.card.approved"
            : "transcribe.card.rejected",
        ),
      );
      await queries.invalidateQueries({ queryKey: ["site", siteId, "transcriptions"] });
      await queries.invalidateQueries({ queryKey: ["record", one.recordId, "transcription"] });
    },
  });
  const headingId = `transcription-${one.id}`;
  return (
    <li className={records.panel} aria-labelledby={headingId}>
      <h2 id={headingId} className={records.sectionTitle}>
        {t("transcribe.card.page", { title: one.recordTitle, page: String(one.page) })}
      </h2>
      <p className={records.meta}>
        {t("transcribe.card.from", {
          name:
            one.volunteerEmail === null
              ? one.volunteerName
              : `${one.volunteerName} <${one.volunteerEmail}>`,
          when: whenText(one.receivedAt),
        })}
      </p>
      {one.table === null ? (
        <p className={styles.text}>{one.text}</p>
      ) : (
        <table>
          <thead>
            <tr>
              {one.table.columns.map((c, i) => (
                <th key={i} scope="col">
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {one.table.rows.map((row, r) => (
              <tr key={r}>
                {row.map((cell, i) => (
                  <td key={i}>{cell}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {one.reviewNote === null ? null : <p className={records.meta}>{one.reviewNote}</p>}
      {one.state !== "pending" ? null : (
        <>
          <label>
            {t("transcribe.card.note")}{" "}
            <input
              name="note"
              value={note}
              maxLength={2000}
              disabled={review.isPending}
              onChange={(event) => {
                setNote(event.currentTarget.value);
              }}
            />
          </label>
          <label>
            <input
              type="checkbox"
              name="public"
              checked={shown}
              disabled={review.isPending}
              onChange={(event) => {
                setShown(event.currentTarget.checked);
              }}
            />{" "}
            {t("transcribe.card.public")}
          </label>
          <div className={records.actions}>
            <Button
              variant="primary"
              isDisabled={review.isPending}
              onPress={() => {
                review.mutate("approve");
              }}
            >
              {t("transcribe.card.approve")}
            </Button>
            <Button
              variant="secondary"
              isDisabled={review.isPending}
              onPress={() => {
                review.mutate("reject");
              }}
            >
              {t("transcribe.card.reject")}
            </Button>
          </div>
          {review.isError ? <Note tone="amber">{problemText(review.error)}</Note> : null}
        </>
      )}
    </li>
  );
}
