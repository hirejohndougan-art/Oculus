/**
 * Changes of a public recording's captions, subtitles, descriptions and
 * chapters waiting for approval (S-523): in the player beside the tracks
 * they would change, and on the review queue below the waiting files. Each
 * says what would change, shows the proposed words on request (as plain
 * text, core `cueText`), and gives Approve and Reject to someone who may
 * publish the record, and Take back to whoever asked. The server decides
 * either way; the public tracks stay as they are until then.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { ApiError, api, apiFile, problemText } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import { t } from "../i18n";
import { clock } from "./moments";
import { recordPath, whenText } from "./model";
import styles from "./Records.module.css";

export interface TrackHoldEntry {
  readonly id: string;
  readonly recordId: string;
  readonly recordTitle: string;
  readonly siteId: string | null;
  readonly fileId: string;
  readonly fileName: string;
  readonly change: "add" | "replace" | "remove";
  readonly kind: "captions" | "subtitles" | "descriptions" | "chapters";
  readonly language: string;
  readonly label: string;
  readonly cueCount: number;
  readonly proposedAt: string;
  readonly own: boolean;
  readonly mayDecide: boolean;
}

interface Page {
  readonly holds: readonly TrackHoldEntry[];
  readonly next: string | null;
}

/** How many pages a site's queue looks through for its own waiting changes. */
const QUEUE_PAGES = 20;

export const trackHoldsKey = ["track-holds"] as const;

const isOf = (hold: TrackHoldEntry, siteId: string): boolean =>
  hold.siteId === siteId || hold.siteId === null;

/** The waiting changes the person may see: one recording's, or (for the queue) all of them. */
export function useTrackHolds(fileId?: string, siteId?: string) {
  return useQuery({
    queryKey: [...trackHoldsKey, fileId ?? "all", siteId ?? ""],
    queryFn: async () => {
      const read = (query: string) =>
        api<Page>(`/api/track-holds${query}`, siteId === undefined ? {} : { site: siteId });
      if (fileId !== undefined) return read(`?file=${encodeURIComponent(fileId)}`);
      // The pages are the organization's: look on past other sites' until this one's are found.
      let page = await read("");
      for (let n = 1; n < QUEUE_PAGES && siteId !== undefined; n += 1) {
        if (page.next === null || page.holds.some((h) => isOf(h, siteId))) break;
        page = await read(`?after=${encodeURIComponent(page.next)}`);
      }
      return page;
    },
  });
}

/** "captions “English” (en)": which track a change is of. */
export function trackName(hold: Pick<TrackHoldEntry, "kind" | "label" | "language">): string {
  const kind = t(`admin.records.track_holds.kind_${hold.kind}`);
  return hold.language === ""
    ? t("admin.records.track_holds.track", { kind, label: hold.label })
    : t("admin.records.track_holds.track_in", { kind, label: hold.label, language: hold.language });
}

type Move = "approve" | "reject" | "withdraw";

function problemOf(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === "not_permitted") return t("admin.records.track_holds.not_permitted");
    if (error.code === "not_pending" || error.code === "not_found") {
      return t("admin.records.track_holds.not_waiting");
    }
  }
  return problemText(error);
}

/** The words a waiting change would show. */
function ProposedWords(props: { readonly holdId: string }) {
  const words = useQuery({
    queryKey: [...trackHoldsKey, "words", props.holdId],
    queryFn: async () => {
      const blob = await apiFile(`/api/track-holds/${encodeURIComponent(props.holdId)}/vtt`);
      // Loaded only when the words are asked for: the queue is in the first load.
      const { cueText, readWebVtt } = await import("@oculus/core/webvtt");
      const read = readWebVtt(await blob.text());
      return (read.ok ? read.cues : []).map((c) => ({
        key: `${String(c.start)}-${String(c.end)}`,
        words: `${clock(c.start / 1000)} ${cueText(c.text)}`,
      }));
    },
  });
  if (words.isError) {
    return (
      <Note tone="amber" alert>
        {problemOf(words.error)}
      </Note>
    );
  }
  return (
    <ol className={styles.cues} aria-label={t("admin.records.track_holds.proposed_words")}>
      {(words.data ?? []).map((c) => (
        <li key={c.key}>{c.words}</li>
      ))}
    </ol>
  );
}

function HoldRow(props: {
  readonly hold: TrackHoldEntry;
  /** On the queue: the record's title, linked, as the row's heading. */
  readonly recordHref?: string | undefined;
  readonly named: boolean;
  readonly onDone: (message: string) => void;
}) {
  const { hold } = props;
  const queries = useQueryClient();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | undefined>();
  const track = trackName(hold);

  const decide = async (move: Move) => {
    setBusy(true);
    setProblem(undefined);
    try {
      await api(`/api/track-holds/${encodeURIComponent(hold.id)}/${move}`, {
        method: "POST",
        ...(hold.siteId === null ? {} : { site: hold.siteId }),
      });
      props.onDone(t(`admin.records.track_holds.done_${move}`, { track }));
      await queries.invalidateQueries({ queryKey: ["tracks", hold.recordId, hold.fileId] });
      await queries.invalidateQueries({ queryKey: ["track-cues", hold.recordId, hold.fileId] });
    } catch (error) {
      setProblem(problemOf(error));
    } finally {
      setBusy(false);
      // Decided here or meanwhile by someone else: read the list again.
      void queries.invalidateQueries({ queryKey: trackHoldsKey });
    }
  };
  const button = (move: Move, variant: "primary" | "secondary") => (
    <Button
      variant={variant}
      isDisabled={busy}
      aria-label={t(`admin.records.track_holds.${move}_named`, { track })}
      onPress={() => void decide(move)}
    >
      {t(`admin.records.track_holds.${move}`)}
    </Button>
  );

  return (
    <li className={styles.proposal}>
      {props.named ? (
        <h3 className={styles.proposalTitle}>
          {props.recordHref === undefined ? (
            hold.recordTitle
          ) : (
            <TextLink href={props.recordHref}>{hold.recordTitle}</TextLink>
          )}
        </h3>
      ) : null}
      <p className={styles.lead}>
        {t(`admin.records.track_holds.asked_${hold.change}`, {
          track,
          file: hold.fileName,
          when: whenText(hold.proposedAt),
        })}
      </p>
      {hold.change === "remove" ? null : (
        <Button
          variant="link"
          aria-expanded={open}
          onPress={() => {
            setOpen(!open);
          }}
        >
          {t(
            open ? "admin.records.track_holds.hide_words" : "admin.records.track_holds.show_words",
          )}
        </Button>
      )}
      {open ? <ProposedWords holdId={hold.id} /> : null}
      <div className={styles.actions}>
        {hold.mayDecide ? (
          <>
            {button("approve", "primary")} {button("reject", "secondary")}
          </>
        ) : null}{" "}
        {hold.own ? button("withdraw", "secondary") : null}
      </div>
      {hold.mayDecide ? null : (
        <p className={styles.meta}>{t("admin.records.track_holds.someone_decides")}</p>
      )}
      {problem === undefined ? null : (
        <Note tone="amber" alert>
          {problem}
        </Note>
      )}
    </li>
  );
}

/** One recording's waiting changes, in the player; nothing when none waits. */
export function RecordingTrackHolds(props: { readonly fileId: string }) {
  const waiting = useTrackHolds(props.fileId);
  const [notice, setNotice] = useState<string | undefined>();
  const heading = useRef<HTMLHeadingElement>(null);
  const holds = waiting.data?.holds ?? [];
  if (holds.length === 0 && notice === undefined) return null;
  return (
    <section aria-labelledby="track-holds-title">
      <h4 id="track-holds-title" className={styles.meta} tabIndex={-1} ref={heading}>
        {t("admin.records.track_holds.title")}
      </h4>
      <div role="status">{notice === undefined ? null : <Note tone="green">{notice}</Note>}</div>
      <ul className={styles.proposals}>
        {holds.map((hold) => (
          <HoldRow
            key={hold.id}
            hold={hold}
            named={false}
            onDone={(message) => {
              setNotice(message);
              heading.current?.focus();
            }}
          />
        ))}
      </ul>
    </section>
  );
}

/** The site's waiting changes, on the review queue; nothing when none waits. */
export function TrackHoldQueue(props: { readonly siteId: string }) {
  const waiting = useTrackHolds(undefined, props.siteId);
  const [notice, setNotice] = useState<string | undefined>();
  const heading = useRef<HTMLHeadingElement>(null);
  const here = (waiting.data?.holds ?? []).filter((h) => isOf(h, props.siteId));
  if (here.length === 0 && notice === undefined) return null;
  return (
    <section aria-labelledby="track-hold-queue-title">
      <h2 id="track-hold-queue-title" className={styles.sectionTitle} tabIndex={-1} ref={heading}>
        {t("admin.records.track_holds.title")}
      </h2>
      <div role="status">{notice === undefined ? null : <Note tone="green">{notice}</Note>}</div>
      <p className={styles.lead}>{t("admin.records.track_holds.lead")}</p>
      {(waiting.data?.next ?? null) === null ? null : (
        <Note tone="blue">{t("admin.records.track_holds.more")}</Note>
      )}
      <ul className={styles.proposals}>
        {here.map((hold) => (
          <HoldRow
            key={hold.id}
            hold={hold}
            named
            recordHref={recordPath(props.siteId, hold.recordId)}
            onDone={(message) => {
              setNotice(message);
              heading.current?.focus();
            }}
          />
        ))}
      </ul>
    </section>
  );
}
