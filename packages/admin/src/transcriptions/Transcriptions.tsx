/**
 * Sites › Transcriptions (T-140d2, D-504, D-509): the pages volunteers typed
 * up on the site's public pages, waiting, approved or rejected, newest
 * first, 25 at a time with "Show more" (S-1755). A waiting one shows the volunteer's text (or their rows as a
 * table, T-140b) and is approved, its text then the page's text (shown on
 * the public site or not), or rejected, each with an optional note. The
 * server decides who reviews (anyone else's list is 404, and the screen
 * says so) and gives a volunteer's email address to the site's managers
 * only. Loaded when opened, outside the admin's first load.
 *
 * A waiting card also shows the page beside the volunteer's text (T-140d3):
 * the page image and the page's current text (T-117a's), both read through
 * the record the file belongs to (the record, or the scan that represents
 * it), and the screen lists the site's credited volunteers.
 *
 * At the foot, the site's managers erase a volunteer's email address on
 * request (S-563, D-562): typed, confirmed, then how many pages it was
 * taken from. The text, the name and the credit stay. The server refuses
 * anyone else.
 */
import { useState, type ReactNode } from "react";
import { Link, useParams, useOutletContext } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, api, problemText } from "../api";
import { Button, Field, Note } from "../components/ui";
import type { FrameContext } from "../frame/Frame";
import { t } from "../i18n";
import records from "../records/Records.module.css";
import { fileUrl } from "../records/FileViewer";
import { whenText } from "../records/model";
import { useMorePages } from "../shares/paging";
import { ShowMore } from "../shares/ShowMore";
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
  /** The record the file belongs to (the record, or its scan), its type and name (T-140d3). */
  readonly fileRecordId?: string | null;
  readonly fileMediaType?: string | null;
  readonly fileName?: string | null;
}

/** A credited volunteer and their approved pages (no email address). */
export interface Credit {
  readonly name: string;
  readonly pages: number;
}

/** The images the browser shows itself; others (TIFF) as their preview. */
const SHOWN = new Set(["image/jpeg", "image/png", "image/gif", "image/webp"]);

interface TranscriptionPage {
  readonly transcriptions: readonly Transcription[];
  readonly next?: string | null;
}

export const transcriptionsKey = (siteId: string, state: State) =>
  ["site", siteId, "transcriptions", state] as const;

export function SiteTranscriptions() {
  const { me } = useOutletContext<FrameContext>();
  const { siteId = "" } = useParams();
  const site = me.sites.find((s) => s.siteId === siteId);
  const [state, setState] = useState<State>("pending");
  const [announced, setAnnounced] = useState<string>();
  const path = `/api/sites/${encodeURIComponent(siteId)}/transcriptions?state=${state}`;
  const page = (reply: TranscriptionPage) => ({
    shares: reply.transcriptions,
    next: reply.next ?? null,
  });
  const list = useQuery({
    queryKey: transcriptionsKey(siteId, state),
    queryFn: () => api<TranscriptionPage>(path, { site: siteId }),
    retry: false,
  });
  const pages = useMorePages(
    list.data === undefined ? undefined : page(list.data),
    list.dataUpdatedAt,
    async (after) =>
      page(
        await api<TranscriptionPage>(`${path}&after=${encodeURIComponent(after)}`, {
          site: siteId,
        }),
      ),
  );
  const heading = (
    <div>
      <h1 className={records.pageTitle}>
        {t("transcribe.queue.title")}
        {site === undefined ? "" : `: ${site.siteName}`}
      </h1>
      <p className={records.lead}>{t("transcribe.queue.lead")}</p>
      <p>
        <Link to={`/sites/${siteId}/transcriptions/handwriting`}>{t("handwriting.link")}</Link>
      </p>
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
      ) : (
        <>
          {pages.rows.length === 0 ? (
            pages.next === null ? (
              <p className={records.meta}>{t("transcribe.queue.none")}</p>
            ) : null
          ) : (
            <ul className={styles.list}>
              {pages.rows.map((one) => (
                <TranscriptionCard
                  key={one.id}
                  siteId={siteId}
                  transcription={one}
                  onDone={setAnnounced}
                />
              ))}
            </ul>
          )}
          <ShowMore key={state} pages={pages} what={t("transcribe.queue.what")} />
        </>
      )}
      <Credits siteId={siteId} />
      <EraseEmail siteId={siteId} />
    </>
  );
}

/** Erasing a volunteer's email address at their request (S-563): managers only. */
function EraseEmail(props: { readonly siteId: string }) {
  const queries = useQueryClient();
  const [email, setEmail] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [outcome, setOutcome] = useState<{ tone: "green" | "amber"; text: string }>();
  const erase = useMutation({
    mutationFn: (address: string) =>
      api<{ erased: number }>(
        `/api/sites/${encodeURIComponent(props.siteId)}/transcriptions/erase-email`,
        { body: { email: address }, site: props.siteId },
      ),
    onSuccess: async (answer) => {
      setConfirming(false);
      setEmail("");
      setOutcome({
        tone: "green",
        text: t("transcribe.erase.done", { count: answer.erased }),
      });
      await queries.invalidateQueries({ queryKey: ["site", props.siteId, "transcriptions"] });
    },
    onError: (error) => {
      setConfirming(false);
      setOutcome({
        tone: "amber",
        text:
          error instanceof ApiError && (error.code === "not_permitted" || error.status === 403)
            ? t("transcribe.erase.not_permitted")
            : problemText(error),
      });
    },
  });
  const typed = email.trim();
  return (
    <details className={records.panel}>
      <summary>{t("transcribe.erase.title")}</summary>
      <p className={records.meta}>{t("transcribe.erase.lead")}</p>
      <Field
        label={t("transcribe.erase.email")}
        name="erase-volunteer-email"
        type="email"
        value={email}
        onChange={(value) => {
          setEmail(value);
          setConfirming(false);
        }}
        autoComplete="off"
        maxLength={320}
      />
      {confirming ? (
        <div role="group" aria-label={t("transcribe.erase.title")}>
          <p>{t("transcribe.erase.are_you_sure", { email: typed })}</p>
          <Button
            isDisabled={erase.isPending}
            onPress={() => {
              erase.mutate(typed);
            }}
          >
            {t("transcribe.erase.confirm")}
          </Button>{" "}
          <Button
            variant="secondary"
            onPress={() => {
              setConfirming(false);
            }}
          >
            {t("transcribe.erase.cancel")}
          </Button>
        </div>
      ) : (
        <Button
          variant="secondary"
          isDisabled={typed === ""}
          onPress={() => {
            setOutcome(undefined);
            setConfirming(true);
          }}
        >
          {t("transcribe.erase.start")}
        </Button>
      )}
      <div aria-live="polite">
        {outcome === undefined ? null : <Note tone={outcome.tone}>{outcome.text}</Note>}
      </div>
    </details>
  );
}

/** The site's credited volunteers, most pages first (T-140d3). */
function Credits(props: { readonly siteId: string }) {
  const credits = useQuery({
    queryKey: ["site", props.siteId, "transcriptions", "credits"] as const,
    queryFn: () =>
      api<{ credits: Credit[] }>(
        `/api/sites/${encodeURIComponent(props.siteId)}/transcription-credits`,
        { site: props.siteId },
      ),
    retry: false,
  });
  if (credits.data === undefined) return null;
  return (
    <section aria-labelledby="transcription-credits" className={records.panel}>
      <h2 id="transcription-credits" className={records.sectionTitle}>
        {t("transcribe.credits.title")}
      </h2>
      {credits.data.credits.length === 0 ? (
        <p className={records.meta}>{t("transcribe.credits.none")}</p>
      ) : (
        <ul>
          {credits.data.credits.map((c) => (
            <li key={c.name}>
              {t("transcribe.credits.one", { name: c.name, pages: String(c.pages) })}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/**
 * The page as it stands, beside what the volunteer sent (T-140d3): its
 * image and its current text, read through the record the file belongs to.
 * Text is shown as text, never as markup.
 */
function PageAsItStands(props: {
  readonly siteId: string;
  readonly transcription: Transcription;
  readonly children: ReactNode;
}) {
  const { transcription: one } = props;
  const owner = one.fileRecordId ?? one.recordId;
  const current = useQuery({
    queryKey: ["record", owner, "file", one.fileId, "text", one.page] as const,
    queryFn: () =>
      api<{ page: { text: string } }>(
        `/api/records/${encodeURIComponent(owner)}/files/${encodeURIComponent(
          one.fileId,
        )}/text/${String(one.page)}`,
        { site: props.siteId },
      ),
    retry: false,
  });
  const type = one.fileMediaType ?? "";
  const name = one.fileName ?? one.recordTitle;
  return (
    <>
      <div>
        <h3 className={records.meta}>{t("transcribe.card.image")}</h3>
        {type.startsWith("image/") ? (
          <img
            className={records.pageImage}
            loading="lazy"
            src={
              SHOWN.has(type)
                ? fileUrl(owner, one.fileId, "view")
                : `${fileUrl(owner, one.fileId, "thumbnail")}?size=medium`
            }
            alt={t("text_panel.image_alt", { name })}
          />
        ) : (
          <p className={records.meta}>
            <a href={fileUrl(owner, one.fileId, "content")}>
              {t("transcribe.card.open_file", { name, page: String(one.page) })}
            </a>
          </p>
        )}
      </div>
      <div className={records.pageText}>
        <div>
          <h3 className={records.meta}>{t("transcribe.card.current")}</h3>
          {current.data !== undefined ? (
            <p className={styles.text}>{current.data.page.text}</p>
          ) : current.error instanceof ApiError && current.error.status === 404 ? (
            <p className={records.meta}>{t("transcribe.card.no_text")}</p>
          ) : current.error === null ? (
            <p role="status">{t("common.loading")}</p>
          ) : (
            <Note tone="amber">{problemText(current.error)}</Note>
          )}
        </div>
        <div>{props.children}</div>
      </div>
    </>
  );
}

/** What the volunteer sent: text as text, or their rows as a table (T-140b). */
function Sent(props: { readonly transcription: Transcription }) {
  const one = props.transcription;
  return one.table === null ? (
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
      await queries.invalidateQueries({
        queryKey: ["record", one.fileRecordId ?? one.recordId, "file", one.fileId, "text"],
      });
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
      {one.state === "pending" ? (
        <PageAsItStands siteId={siteId} transcription={one}>
          <h3 className={records.meta}>{t("transcribe.card.sent")}</h3>
          <Sent transcription={one} />
        </PageAsItStands>
      ) : (
        <Sent transcription={one} />
      )}
      {one.reviewNote === null ? null : <p className={records.meta}>{one.reviewNote}</p>}
      {one.state !== "pending" ? null : (
        <>
          <label>
            {t("transcribe.card.note")}{" "}
            <input
              name="note"
              value={note}
              maxLength={1000}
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
