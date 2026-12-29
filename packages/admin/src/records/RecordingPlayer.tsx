/**
 * The player for a recording on a record (T-141d, D-363): the browser's own
 * `<video>` or `<audio>` with its keyboard controls, playing the file from
 * the play route (T-141a: byte ranges, so it starts at once and seeks), its
 * captions, subtitles and descriptions as `<track>`s (T-141c: WebVTT Oculus
 * wrote out), a transcript beside it from the captions that follows the
 * playback and can be searched, its chapters, and a link to a moment
 * (`#play=<file>&t=<seconds>` on the record's page). People who may change
 * the record add, replace and remove tracks here; the server decides, and
 * holds the change for approval on a public recording while the approval
 * step is on (S-523; TrackHolds.tsx).
 *
 * Loaded only when a recording is played (its own chunk). Cue text is shown
 * as plain text (core `cueText`), never as markup.
 */
import { useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { cueText, readWebVtt, type Cue } from "@oculus/core/webvtt";
import { api, apiFile, problemText } from "../api";
import { Button, Note } from "../components/ui";
import { Choice, ConfirmPanel, TextInput } from "./controls";
import type { StoredFileEntry } from "./FilesPanel";
import { clock } from "./moments";
import styles from "./Records.module.css";
import { t as tr } from "../i18n";
import { RecordingTrackHolds, trackHoldsKey } from "./TrackHolds";

export interface TrackSummary {
  readonly id: string;
  readonly kind: "captions" | "subtitles" | "descriptions" | "chapters";
  readonly language: string;
  readonly label: string;
  readonly cueCount: number;
}

const KIND_WORDS: Readonly<Record<TrackSummary["kind"], string>> = {
  get captions() {
    return tr("admin.records.recording_player.captions");
  },
  get subtitles() {
    return tr("admin.records.recording_player.subtitles");
  },
  get descriptions() {
    return tr("admin.records.recording_player.audio_descriptions");
  },
  get chapters() {
    return tr("admin.records.recording_player.chapters");
  },
};

const base = (recordId: string, fileId: string) =>
  `/api/records/${encodeURIComponent(recordId)}/files/${encodeURIComponent(fileId)}`;

/**
 * A caption file's words: UTF-8, else what older Windows programs write
 * (UTF-16 with its mark, or Windows-1252), so an accent never becomes "�".
 */
export function captionText(bytes: Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    const [a, b] = bytes;
    if (a === 0xff && b === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
    if (a === 0xfe && b === 0xff) return new TextDecoder("utf-16be").decode(bytes);
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

/** A track's cues, read from its WebVTT as the server wrote it out. */
function useCues(recordId: string, fileId: string, track: TrackSummary | undefined) {
  return useQuery({
    queryKey: ["track-cues", recordId, fileId, track?.id],
    enabled: track !== undefined,
    queryFn: async (): Promise<readonly Cue[]> => {
      const blob = await apiFile(`${base(recordId, fileId)}/tracks/${track?.id ?? ""}/vtt`);
      const read = readWebVtt(await blob.text());
      return read.ok ? read.cues : [];
    },
  });
}

interface Props {
  readonly recordId: string;
  readonly file: StoredFileEntry;
  /** May the person try to change the tracks (the server decides). */
  readonly canChange: boolean;
  /** Where to start, in seconds (a moment's link). */
  readonly startAt?: number;
  readonly onClose: () => void;
}

export default function RecordingPlayer(props: Props) {
  const { recordId, file } = props;
  const queries = useQueryClient();
  const media = useRef<HTMLVideoElement & HTMLAudioElement>(null);
  const [now, setNow] = useState(0);
  const [search, setSearch] = useState("");
  const [copied, setCopied] = useState<string | undefined>();
  const tracksKey = ["tracks", recordId, file.id];
  const tracks = useQuery({
    queryKey: tracksKey,
    queryFn: () =>
      api<{ tracks: readonly TrackSummary[] }>(`${base(recordId, file.id)}/tracks`).then(
        (r) => r.tracks,
      ),
  });
  const list = tracks.data ?? [];
  const transcriptTrack =
    list.find((t) => t.kind === "captions") ?? list.find((t) => t.kind === "subtitles");
  const chapterTrack = list.find((t) => t.kind === "chapters");
  const transcript = useCues(recordId, file.id, transcriptTrack);
  const chapters = useCues(recordId, file.id, chapterTrack);
  const video = file.mediaType.startsWith("video/");

  useEffect(() => {
    const element = media.current;
    if (element !== null && props.startAt !== undefined) {
      element.currentTime = props.startAt;
    }
  }, [props.startAt]);

  const lines = useMemo(
    () =>
      (transcript.data ?? []).map((cue, n) => ({
        // Two people talking at once have the same times: its place tells lines apart.
        n,
        start: cue.start / 1000,
        end: cue.end / 1000,
        text: cueText(cue.text),
      })),
    [transcript.data],
  );
  const wanted = search.trim().toLowerCase();
  const shown = wanted === "" ? lines : lines.filter((l) => l.text.toLowerCase().includes(wanted));

  const seek = (seconds: number) => {
    const element = media.current;
    if (element === null) return;
    element.currentTime = seconds;
    void element.play().catch(() => undefined);
  };

  async function copyMoment() {
    const t = Math.floor(media.current?.currentTime ?? 0);
    const link = `${location.origin}${location.pathname}#play=${file.id}&t=${String(t)}`;
    try {
      await navigator.clipboard.writeText(link);
      setCopied(
        tr("admin.records.recording_player.copied_a_link_to_clock_link", { clock: clock(t), link }),
      );
    } catch {
      setCopied(
        tr("admin.records.recording_player.a_link_to_clock_link", { clock: clock(t), link }),
      );
    }
  }

  const src = `${base(recordId, file.id)}/play`;
  const trackElements = list
    .filter((t) => t.kind !== "chapters")
    .map((t) => (
      <track
        key={t.id}
        kind={t.kind}
        label={t.label}
        {...(t.language === "" ? {} : { srcLang: t.language })}
        src={`${base(recordId, file.id)}/tracks/${t.id}/vtt`}
        {...(t.id === transcriptTrack?.id ? { default: true } : {})}
      />
    ));

  return (
    <section className={styles.panel} aria-labelledby="player-title">
      <h3 id="player-title" className={styles.sectionTitle}>
        {tr("admin.records.recording_player.playing_file", { file: file.name })}
      </h3>
      {video ? (
        <video
          ref={media}
          className={styles.player}
          controls
          preload="metadata"
          src={src}
          onTimeUpdate={(e) => {
            setNow(e.currentTarget.currentTime);
          }}
        >
          {trackElements}
        </video>
      ) : (
        <audio
          ref={media}
          className={styles.player}
          controls
          preload="metadata"
          src={src}
          onTimeUpdate={(e) => {
            setNow(e.currentTarget.currentTime);
          }}
        >
          {trackElements}
        </audio>
      )}
      <div className={styles.fileActions}>
        <Button variant="secondary" onPress={() => void copyMoment()}>
          {tr("admin.records.recording_player.link_to_this_moment")}
        </Button>
        <Button variant="secondary" onPress={props.onClose}>
          {tr("admin.records.recording_player.close_the_player")}
        </Button>
      </div>
      {copied === undefined ? null : <p role="status">{copied}</p>}
      {tracks.isError ? (
        <Note tone="amber" alert>
          {tr("admin.records.recording_player.the_captions_couldn_t_be_loaded", {
            problem: problemText(tracks.error),
          })}
        </Note>
      ) : null}
      {chapterTrack !== undefined && (chapters.data ?? []).length > 0 ? (
        <nav aria-label={tr("admin.records.recording_player.chapters")}>
          <h4 className={styles.meta}>{tr("admin.records.recording_player.chapters")}</h4>
          <ol className={styles.cues}>
            {(chapters.data ?? []).map((c, n) => (
              <li key={n}>
                <Button
                  variant="link"
                  onPress={() => {
                    seek(c.start / 1000);
                  }}
                >
                  {`${clock(c.start / 1000)} ${cueText(c.text)}`}
                </Button>
              </li>
            ))}
          </ol>
        </nav>
      ) : null}
      {transcriptTrack === undefined ? (
        <p className={styles.meta}>
          {tr("admin.records.recording_player.no_captions_yet_a_transcript")}
        </p>
      ) : (
        <section aria-label={tr("admin.records.recording_player.transcript")}>
          <TextInput
            label={tr("admin.records.recording_player.search_the_transcript")}
            value={search}
            onChange={setSearch}
          />
          <p className={styles.meta} role="status">
            {wanted === ""
              ? ""
              : tr("admin.records.recording_player.shown_number_of_lines_number_lines", {
                  shown: shown.length,
                  lines: lines.length,
                })}
          </p>
          <ol className={styles.cues}>
            {shown.map((l) => {
              const current = now >= l.start && now < l.end;
              return (
                <li
                  key={l.n}
                  className={current ? styles.cueNow : undefined}
                  {...(current ? { "aria-current": "true" as const } : {})}
                >
                  <Button
                    variant="link"
                    onPress={() => {
                      seek(l.start);
                    }}
                  >
                    {clock(l.start)}
                  </Button>{" "}
                  {l.text}
                </li>
              );
            })}
          </ol>
        </section>
      )}
      <TrackList
        recordId={recordId}
        fileId={file.id}
        tracks={list}
        canChange={props.canChange}
        onChanged={async () => {
          await queries.invalidateQueries({ queryKey: tracksKey });
          await queries.invalidateQueries({ queryKey: trackHoldsKey });
        }}
      />
      <RecordingTrackHolds fileId={file.id} />
    </section>
  );
}

/** The recording's tracks, and (for people who may) adding and removing them. */
function TrackList(props: {
  readonly recordId: string;
  readonly fileId: string;
  readonly tracks: readonly TrackSummary[];
  readonly canChange: boolean;
  readonly onChanged: () => Promise<unknown>;
}) {
  const [kind, setKind] = useState<string>("captions");
  const [language, setLanguage] = useState("en");
  const [label, setLabel] = useState("English");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ tone: "green" | "amber"; text: string } | undefined>();
  /** Asked before it is removed: its text, often typed by hand, isn't kept (S-1738). */
  const [removing, setRemoving] = useState<TrackSummary>();
  const path = `${base(props.recordId, props.fileId)}/tracks`;

  async function readFile(event: ChangeEvent<HTMLInputElement>) {
    const chosen = event.target.files?.[0];
    if (chosen === undefined) return;
    if (chosen.size > 512 * 1024) {
      setNotice({
        tone: "amber",
        text: tr("admin.records.recording_player.that_file_is_larger_than_captions"),
      });
      return;
    }
    setText(captionText(new Uint8Array(await chosen.arrayBuffer())));
  }

  async function save() {
    setBusy(true);
    setNotice(undefined);
    try {
      const saved = await api<{ held?: unknown }>(path, {
        body: { track: { kind, language: kind === "chapters" ? "" : language, label, vtt: text } },
      });
      setText("");
      setNotice({
        tone: "green",
        text:
          saved.held === undefined
            ? tr("admin.records.recording_player.added_label", { label })
            : tr("admin.records.track_holds.held_add", { label }),
      });
      await props.onChanged();
    } catch (error) {
      setNotice({
        tone: "amber",
        text: tr("admin.records.recording_player.nothing_was_added_problem", {
          problem: problemText(error),
        }),
      });
    } finally {
      setBusy(false);
    }
  }

  async function remove(track: TrackSummary) {
    setBusy(true);
    setNotice(undefined);
    try {
      const removed = await api<{ held?: unknown } | undefined>(`${path}/${track.id}`, {
        method: "DELETE",
      });
      setNotice({
        tone: "green",
        text:
          removed?.held === undefined
            ? tr("admin.records.recording_player.removed_track", { track: track.label })
            : tr("admin.records.track_holds.held_remove", { label: track.label }),
      });
      await props.onChanged();
    } catch (error) {
      setNotice({
        tone: "amber",
        text: tr("admin.records.recording_player.track_wasn_t_removed_problem", {
          track: track.label,
          problem: problemText(error),
        }),
      });
    } finally {
      setBusy(false);
      setRemoving(undefined);
    }
  }

  return (
    <section aria-labelledby="tracks-title">
      <h4 id="tracks-title" className={styles.meta}>
        {tr("admin.records.recording_player.captions_subtitles_and_chapters")}
      </h4>
      {props.tracks.length === 0 ? (
        <p className={styles.meta}>{tr("admin.records.recording_player.none_yet")}</p>
      ) : (
        <ul className={styles.cues}>
          {props.tracks.map((t) => (
            <li key={t.id}>
              {`${KIND_WORDS[t.kind]}: ${t.label}${t.language === "" ? "" : ` (${t.language})`}, ${tr(t.kind === "chapters" ? "admin.records.recording_player.n_chapters" : "admin.records.recording_player.n_lines", { count: t.cueCount })}`}{" "}
              {props.canChange ? (
                <Button
                  variant="link"
                  isDisabled={busy}
                  aria-label={tr("admin.records.recording_player.remove_label", { label: t.label })}
                  onPress={() => {
                    setNotice(undefined);
                    setRemoving(t);
                  }}
                >
                  {tr("admin.records.recording_player.remove")}
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      <ConfirmPanel
        isOpen={removing !== undefined}
        title={tr("admin.records.recording_player.remove_label_title", {
          label: removing?.label ?? "",
        })}
        confirmLabel={tr("admin.records.recording_player.remove_it")}
        danger
        busy={busy}
        onCancel={() => {
          setRemoving(undefined);
        }}
        onConfirm={() => {
          if (removing !== undefined) void remove(removing);
        }}
      >
        <p>{tr("admin.records.recording_player.its_text_isn_t_kept")}</p>
      </ConfirmPanel>
      {notice === undefined ? null : (
        <Note tone={notice.tone} alert={notice.tone === "amber"}>
          {notice.text}
        </Note>
      )}
      {props.canChange ? (
        <form
          className={styles.fieldset}
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <Choice
            label={tr("admin.records.recording_player.kind")}
            value={kind}
            options={Object.entries(KIND_WORDS).map(([id, word]) => ({ id, label: word }))}
            onChange={setKind}
          />
          {kind === "chapters" ? null : (
            <TextInput
              label={tr("admin.records.recording_player.language")}
              help={tr("admin.records.recording_player.a_language_tag_such_as")}
              value={language}
              onChange={setLanguage}
            />
          )}
          <TextInput
            label={tr("admin.records.recording_player.label")}
            value={label}
            onChange={setLabel}
          />
          <label className={styles.meta}>
            {tr("admin.records.recording_player.a_web_vtt_vtt_or_sub")}{" "}
            <input type="file" accept=".vtt,.srt,text/vtt" onChange={(e) => void readFile(e)} />
          </label>
          <TextInput
            label={tr("admin.records.recording_player.or_type_or_paste_them")}
            help={tr("admin.records.recording_player.webvtt_a_webvtt_line_then")}
            multiline
            value={text}
            onChange={setText}
          />
          <Button type="submit" variant="primary" isDisabled={busy || text.trim() === ""}>
            {tr("admin.records.recording_player.add")}
          </Button>
        </form>
      ) : null}
    </section>
  );
}
