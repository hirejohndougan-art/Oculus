/**
 * A stored file's technical details in its history panel (S-591, D-771): an
 * image's size, colour and bit depth, a PDF's pages, a recording's length
 * and codecs, and what is written inside the file (EXIF, IPTC, XMP), as the
 * background job read them (`GET /api/records/:id/files/:fileId/technical`).
 * Loaded with the panel. STAFF ONLY; every value is shown as text.
 */
import { useQuery } from "@tanstack/react-query";
import type { TagGroup, TechnicalMetadata, UnreadPart } from "@oculus/core/technical-metadata";
import { api, problemText } from "../api";
import { t } from "../i18n";
import { durationText } from "./photoMetadata";
import styles from "./Records.module.css";

interface Reply {
  readonly technical: {
    readonly metadata: TechnicalMetadata;
    readonly readers: readonly string[];
    readonly readAt: string;
  } | null;
}

const UNREAD_KEYS: Readonly<Record<UnreadPart["why"], string>> = {
  damaged: "technical.unread.damaged",
  too_large: "technical.unread.too_large",
  unsupported: "technical.unread.unsupported",
  tool_failed: "technical.unread.tool_failed",
};

/** The facts in lines, each a label and a value, in the order they are shown. */
export function technicalRows(m: TechnicalMetadata): readonly (readonly [string, string])[] {
  const rows: [string, string][] = [];
  const add = (label: string, value: string | number | undefined) => {
    if (value !== undefined && value !== "") rows.push([label, String(value)]);
  };
  const size = (of: { readonly width?: number; readonly height?: number } | undefined) =>
    of?.width === undefined || of.height === undefined
      ? undefined
      : t("technical.pixels", { width: of.width, height: of.height });
  const { image, document: pdf, recording } = m;
  if (image !== undefined) {
    add(t("technical.size"), size(image));
    add(t("technical.color"), image.colorSpace);
    add(t("technical.profile"), image.colorProfile);
    add(t("technical.depth"), image.bitsPerSample);
    add(t("technical.compression"), image.compression);
    if (image.xResolution !== undefined) {
      add(t("technical.resolution"), t("technical.ppi", { n: image.xResolution }));
    }
    if ((image.pages ?? 1) > 1) add(t("technical.images"), image.pages);
  }
  if (pdf !== undefined) {
    add(t("technical.pages"), pdf.pages);
    add(t("technical.version"), pdf.version);
    add(t("technical.title"), pdf.title);
    add(t("technical.author"), pdf.author);
    add(t("technical.made_with"), pdf.creator ?? pdf.producer);
    if (pdf.encrypted === true) add(t("technical.encrypted"), t("common.yes"));
  }
  if (recording !== undefined) {
    const { audio, video, durationSeconds } = recording;
    if (durationSeconds !== undefined) add(t("technical.length"), durationText(durationSeconds));
    add(t("technical.container"), recording.container);
    add(t("technical.frame"), size(video));
    add(t("technical.frame_rate"), video?.frameRate);
    add(t("technical.video"), video?.codec);
    add(t("technical.audio"), audio?.codec);
    if (audio?.sampleRate !== undefined) {
      add(t("technical.sample_rate"), t("technical.hertz", { n: audio.sampleRate }));
    }
    add(t("technical.channels"), audio?.channels);
    add(t("technical.sound_depth"), audio?.bitsPerSample);
  }
  return rows;
}

function groupRows(prefix: string, group: TagGroup | undefined): (readonly [string, string])[] {
  return Object.entries(group ?? {}).map(([name, value]) => [
    `${prefix} ${name}`,
    typeof value === "string" || typeof value === "number" ? String(value) : value.join("; "),
  ]);
}

export function TechnicalDetails(props: {
  readonly siteId: string;
  readonly recordId: string;
  readonly fileId: string;
}) {
  const { siteId, recordId, fileId } = props;
  const read = useQuery({
    queryKey: ["file-technical", recordId, fileId],
    queryFn: () =>
      api<Reply>(
        `/api/records/${encodeURIComponent(recordId)}/files/${encodeURIComponent(fileId)}/technical`,
        { site: siteId },
      ),
    retry: false,
  });
  const found = read.data?.technical;
  const rows = found == null ? [] : technicalRows(found.metadata);
  const written =
    found == null
      ? []
      : [
          ...groupRows("EXIF", found.metadata.embedded?.exif),
          ...groupRows("IPTC", found.metadata.embedded?.iptc),
          ...groupRows("XMP", found.metadata.embedded?.xmp),
        ];
  return (
    <section aria-labelledby={`technical-${fileId}`}>
      <h4 id={`technical-${fileId}`}>{t("technical.heading")}</h4>
      {read.isPending ? (
        <p role="status">{t("common.loading")}</p>
      ) : read.isError ? (
        <p className={styles.meta}>{problemText(read.error)}</p>
      ) : found == null ? (
        <p className={styles.meta}>{t("technical.waiting")}</p>
      ) : (
        <>
          {rows.length === 0 ? (
            <p className={styles.meta}>{t("technical.none")}</p>
          ) : (
            <ul>
              {rows.map(([label, value]) => (
                <li key={label}>
                  {label}: {value}
                </li>
              ))}
            </ul>
          )}
          {found.metadata.unread.map((u) => (
            <p key={u.part} className={styles.meta}>
              {t(UNREAD_KEYS[u.why])}
            </p>
          ))}
          {written.length === 0 ? null : (
            <details>
              <summary>{t("technical.written", { count: written.length })}</summary>
              <ul>
                {written.map(([label, value]) => (
                  <li key={label}>
                    {label}: {value}
                  </li>
                ))}
              </ul>
            </details>
          )}
          <p className={styles.meta}>
            {t("technical.read_by", {
              when: new Date(found.readAt),
              readers: found.readers.join(", "),
            })}
          </p>
        </>
      )}
    </section>
  );
}
