/**
 * A simple image viewer (M-003, D-097): one of a record's images at a time,
 * shown with `<img>` from the API's inline view (never `<object>`,
 * `<embed>` or a frame), with Previous, Next and Close. It opens in the
 * page, not as a modal (D-083's rule for confirmations): the focus moves
 * into it, Escape closes it (the panel gives the focus to the preview
 * button of the image shown last), and the left and right arrow keys move between images,
 * going round at the ends. An image the server won't show says why (by the
 * reply's status) and offers its download instead. Names are text only.
 */
import { useEffect, useRef, useState } from "react";
import { Button } from "../components/ui";
import type { StoredFileEntry } from "./FilesPanel";
import styles from "./Records.module.css";
import viewer from "./FileViewer.module.css";
import { t } from "../i18n";

/** The URL of one of the asset's files: its bytes (`content`), inline view or thumbnail. */
export function fileUrl(
  recordId: string,
  fileId: string,
  what: "content" | "view" | "thumbnail",
): string {
  return `/api/records/${encodeURIComponent(recordId)}/files/${encodeURIComponent(fileId)}/${what}`;
}

/** What to say when an image can't be shown, by the reply's status. */
export function viewErrorText(status: number): string {
  switch (status) {
    case 422:
      return t("admin.records.file_viewer.this_image_can_t_be_shown");
    case 404:
      return t("admin.records.file_viewer.this_file_is_no_longer_on");
    case 409:
      return t("admin.records.file_viewer.this_image_hasn_t_passed_its");
    case 423:
      return t("admin.records.file_viewer.a_virus_was_found_in_this");
    case 401:
      return t("admin.records.file_viewer.you_have_been_signed_out_sign");
    case 429:
      return t("admin.records.file_viewer.too_many_files_are_open_at");
    default:
      return t("admin.records.file_viewer.the_image_couldn_t_be_loaded");
  }
}

interface Props {
  readonly recordId: string;
  /** The images that may be shown, in the list's order. */
  readonly images: readonly StoredFileEntry[];
  /** Which is shown; `undefined` when the viewer is closed. */
  readonly index: number | undefined;
  readonly onIndex: (index: number) => void;
  readonly onClose: () => void;
}

export function FileViewer(props: Props) {
  const { images, index, recordId } = props;
  const current = index === undefined ? undefined : images[index];
  /** Why an image couldn't be shown, by file. */
  const [failed, setFailed] = useState<ReadonlyMap<string, string>>(new Map());
  const region = useRef<HTMLElement>(null);
  const count = images.length;
  const at = index ?? 0;
  const open = current !== undefined;
  // Closed and opened again, each image is tried again: "too many files are
  // open, then try again" was said until the record was left (S-1738).
  const [wasOpen, setWasOpen] = useState(open);
  if (wasOpen !== open) {
    setWasOpen(open);
    setFailed(new Map());
  }
  // Previous and Next go round (from the last image to the first), so the
  // buttons are never disabled and never lose the focus.
  const go = (to: number) => {
    if (count > 0) props.onIndex((to + count) % count);
  };
  // Opened: the focus moves into the viewer.
  useEffect(() => {
    if (open) region.current?.focus();
  }, [open]);
  if (current === undefined) return null;
  return (
    <section
      ref={region}
      className={viewer.dialog}
      aria-label={t("admin.records.file_viewer.preview_of_current", { current: current.name })}
      tabIndex={-1}
      onKeyDown={(event) => {
        // The browser's own keys (Alt and an arrow is Back or Forward).
        if (event.altKey || event.ctrlKey || event.metaKey) return;
        if (event.key === "ArrowLeft") go(at - 1);
        else if (event.key === "ArrowRight") go(at + 1);
        else if (event.key === "Escape") props.onClose();
        else return;
        event.preventDefault();
      }}
    >
      <div className={viewer.header}>
        <h3 className={styles.sectionTitle}>{current.name}</h3>
        <p className={styles.meta} aria-live="polite">
          {t("admin.records.file_viewer.image_at_of_count_number", { at: at + 1, count })}
        </p>
      </div>
      <div className={viewer.stage}>
        {failed.has(current.id) ? (
          <p className={styles.meta} role="alert">
            {failed.get(current.id)}
          </p>
        ) : (
          <img
            key={current.id}
            className={viewer.image}
            src={fileUrl(recordId, current.id, "view")}
            alt={current.name}
            onError={() => {
              const id = current.id;
              void (async () => {
                // The image's own status says why (HEAD opens nothing).
                let status = 0;
                try {
                  status = (await fetch(fileUrl(recordId, id, "view"), { method: "HEAD" })).status;
                } catch {
                  // Offline.
                }
                setFailed((all) => new Map([...all, [id, viewErrorText(status)]]));
              })();
            }}
          />
        )}
      </div>
      <div className={viewer.controls}>
        <Button
          variant="secondary"
          onPress={() => {
            go(at - 1);
          }}
        >
          {t("admin.records.file_viewer.previous_image")}
        </Button>
        <Button
          variant="secondary"
          onPress={() => {
            go(at + 1);
          }}
        >
          {t("admin.records.file_viewer.next_image")}
        </Button>
        <a className={styles.downloadLink} href={fileUrl(recordId, current.id, "content")} download>
          {t("admin.records.file_viewer.download_current", { current: current.name })}
        </a>
        <Button variant="dark" onPress={props.onClose}>
          {t("admin.records.file_viewer.close_preview")}
        </Button>
      </div>
    </section>
  );
}
