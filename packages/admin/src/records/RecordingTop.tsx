/**
 * The top of a recording's page (T-204i), where a scan's page shows its
 * picture: the recording itself, played there. Its captions, transcript and
 * chapters open with it on the Files tab.
 */
import { useQuery } from "@tanstack/react-query";
import { api } from "../api";
import { TextLink } from "../components/ui";
import { t } from "../i18n";
import type { StoredFileEntry } from "./FilesPanel";
import type { TrackSummary } from "./RecordingPlayer";
import styles from "./Records.module.css";
import top from "./RecordingTop.module.css";

export function RecordingTop(props: {
  readonly recordId: string;
  readonly file: StoredFileEntry;
  readonly captionsHref: string;
}) {
  const { recordId, file } = props;
  const base = `/api/records/${encodeURIComponent(recordId)}/files/${encodeURIComponent(file.id)}`;
  const tracks = useQuery({
    queryKey: ["tracks", recordId, file.id],
    queryFn: () =>
      api<{ tracks: readonly TrackSummary[] }>(`${base}/tracks`).then((reply) => reply.tracks),
    retry: false,
  });
  const shown = (tracks.data ?? []).filter((track) => track.kind !== "chapters");
  const captions = shown.map((track) => (
    <track
      key={track.id}
      kind={track.kind}
      label={track.label}
      {...(track.language === "" ? {} : { srcLang: track.language })}
      src={`${base}/tracks/${track.id}/vtt`}
      default={track.id === shown.find((one) => one.kind === "captions")?.id}
    />
  ));
  const player = {
    className: styles.player,
    controls: true,
    preload: "metadata",
    src: `${base}/play`,
    "aria-label": file.name,
  } as const;
  return (
    <section className={top.flow} aria-label={t("records.recording.label")}>
      <div className={styles.recordingStage}>
        {file.mediaType.startsWith("video/") ? (
          <video {...player}>{captions}</video>
        ) : (
          <audio {...player}>{captions}</audio>
        )}
      </div>
      <div className={top.flowBar}>
        <span className={top.flowTitle}>{file.name}</span>
        <TextLink href={props.captionsHref}>{t("records.recording.captions")}</TextLink>
      </div>
    </section>
  );
}
