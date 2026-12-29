/**
 * What staff should know before they add files (S-3100): the largest file
 * this server takes, and which video and sound files play in a browser.
 * Shown on every screen that adds files to a record, with a warning beside
 * each chosen recording that won't play for everyone. Oculus never converts
 * a recording, so this is said before the upload, not after.
 */
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../api";
import { t } from "../i18n";
import styles from "./Records.module.css";
import { NEEDS_CONVERTING, mayBeRecording, readPhotoDetails } from "./photoMetadata";
import { sizeText } from "./sizeText";

/** Reads the limit once for every screen (`GET /api/upload-limit`). The largest file this server takes, in bytes; `undefined` while unknown. */
export function useUploadLimit(on = true): number | undefined {
  const limit = useQuery({
    enabled: on,
    queryKey: ["upload-limit"],
    queryFn: () => api<{ maxFileBytes: number | null }>("/api/upload-limit"),
    retry: false,
    refetchOnWindowFocus: false,
  });
  return limit.data?.maxFileBytes ?? undefined;
}

/** Why a chosen recording may not play for every visitor; `undefined` when it will, or isn't one. */
export async function recordingWarning(file: File): Promise<string | undefined> {
  if (!mayBeRecording(file)) return undefined;
  const { media } = await readPhotoDetails(file);
  if (media === undefined) return undefined;
  if (!media.playable) return NEEDS_CONVERTING();
  return media.videoCodec === "AV1" ? t("admin.records.upload_guide.av1_file") : undefined;
}

/** The warning beside one chosen recording, once its codecs are read. */
export function RecordingNote(props: { readonly file: File }) {
  const { file } = props;
  const [warning, setWarning] = useState<string>();
  useEffect(() => {
    let current = true;
    void recordingWarning(file).then((found) => {
      if (current) setWarning(found);
    });
    return () => {
      current = false;
    };
  }, [file]);
  return warning === undefined ? null : (
    <span className={styles.uploadNote} role="status">
      {warning}
    </span>
  );
}

export function UploadGuide(props: {
  /** Leave the size out, where the screen already says it. */
  readonly withoutSize?: boolean;
}) {
  const max = useUploadLimit(props.withoutSize !== true);
  return (
    <>
      {props.withoutSize === true || max === undefined ? null : (
        <p className={styles.meta}>
          {t("admin.records.files_panel.files_up_to_max_file_bytes", {
            maxFileBytes: sizeText(max),
          })}
        </p>
      )}
      <details className={styles.meta}>
        <summary>{t("admin.records.upload_guide.which_play")}</summary>
        <ul>
          <li>{t("admin.records.upload_guide.best")}</li>
          <li>{t("admin.records.upload_guide.also")}</li>
          <li>{t("admin.records.upload_guide.av1")}</li>
          <li>{t("admin.records.upload_guide.some")}</li>
          <li>{t("admin.records.upload_guide.download_only")}</li>
          <li>{t("admin.records.upload_guide.never_converts")}</li>
          <li>{t("admin.records.upload_guide.in_pieces")}</li>
        </ul>
      </details>
    </>
  );
}
