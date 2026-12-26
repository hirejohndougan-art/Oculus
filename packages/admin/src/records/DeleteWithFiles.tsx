/**
 * Deleting a record that has scans or files (S-929): says how many and shows
 * them, then asks: delete them too, keep them in the catalog no longer tied
 * to it, or cancel. Neither answer is picked beforehand, and the answer
 * goes back with `seen`, so what changed meanwhile is noticed by the server.
 * Loaded when asked (lazy, from the record editor).
 */
import { useEffect, useId, useRef, type ReactNode } from "react";
import { Button as AriaButton } from "react-aria-components";
import { Note } from "../components/ui";
import ui from "../components/ui.module.css";
import { t } from "../i18n";
import { fileUrl } from "./FileViewer";
import { Thumbnail, VIEWABLE, sizeText } from "./FilesPanel";
import styles from "./Records.module.css";

interface AskedFile {
  readonly id: string;
  readonly name: string;
  readonly size: number;
  readonly mediaType: string;
}

/** `GET /api/records/:id/deletion`. */
export interface DeletionQuestion {
  readonly seen: string;
  readonly canKeep: boolean;
  readonly version: number;
  readonly scanCount: number;
  readonly fileCount: number;
  readonly hiddenScans: number;
  readonly scans: readonly {
    readonly id: string;
    readonly title: string;
    readonly state: string;
    readonly files: readonly AskedFile[];
  }[];
  readonly files: readonly AskedFile[];
}

export type FilesAnswer = "delete" | "keep";

function Files(props: { readonly recordId: string; readonly files: readonly AskedFile[] }) {
  const image = props.files.find((f) => VIEWABLE.has(f.mediaType));
  return (
    <>
      {image === undefined ? null : (
        <Thumbnail
          url={`${fileUrl(props.recordId, image.id, "thumbnail")}?size=small`}
          label={t("admin.records.item_files.image")}
        />
      )}
      <span className={styles.meta}>
        {props.files.map((f) => `${f.name} (${sizeText(f.size)})`).join(", ")}
      </span>
    </>
  );
}

export default function DeleteWithFiles(props: {
  readonly recordId: string;
  readonly question: DeletionQuestion;
  /** Asked again: the scans or files changed since the first time. */
  readonly changed: boolean;
  /** The pages and exhibits that use the record (T-207i). */
  readonly uses?: ReactNode;
  readonly busy: boolean;
  readonly onAnswer: (answer: FilesAnswer) => void;
  readonly onCancel: () => void;
}) {
  const { question, busy } = props;
  const id = useId();
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    ref.current?.focus();
  }, [question]);
  const more = question.scanCount - question.hiddenScans - question.scans.length;
  return (
    <section
      ref={ref}
      tabIndex={-1}
      className={styles.confirm}
      aria-labelledby={id}
      onKeyDown={(event) => {
        if (event.key === "Escape" && !busy) props.onCancel();
      }}
    >
      <h2 id={id} className={styles.sectionTitle}>
        {t("records.delete_files.title")}
      </h2>
      {props.changed ? (
        <Note tone="amber" alert>
          {t("records.delete_files.changed")}
        </Note>
      ) : null}
      <p>
        {question.scanCount === 0
          ? t("records.delete_files.own", { files: question.fileCount })
          : t("records.delete_files.has", {
              scans: question.scanCount,
              files: question.fileCount,
            })}
      </p>
      <ul className={styles.uploads}>
        {question.files.length === 0 ? null : (
          <li className={styles.upload}>
            <Files recordId={props.recordId} files={question.files} />
          </li>
        )}
        {question.scans.map((scan) => (
          <li key={scan.id} className={styles.upload}>
            <span>{scan.title}</span>
            {scan.files.length === 0 ? null : <Files recordId={scan.id} files={scan.files} />}
          </li>
        ))}
      </ul>
      {more > 0 ? <p>{t("records.delete_files.more", { count: more })}</p> : null}
      {question.hiddenScans > 0 ? (
        <p>{t("records.delete_files.hidden", { count: question.hiddenScans })}</p>
      ) : null}
      {props.uses}
      <p>{t("records.delete_files.if_deleted")}</p>
      <p>
        {question.canKeep
          ? t("records.delete_files.if_kept")
          : t("records.delete_files.cannot_keep")}
      </p>
      <div className={styles.actions}>
        <AriaButton
          className={`${ui.button} ${styles.danger}`}
          isDisabled={busy}
          onPress={() => {
            props.onAnswer("delete");
          }}
        >
          {t("records.delete_files.delete")}
        </AriaButton>
        {question.canKeep ? (
          <AriaButton
            className={`${ui.button} ${ui.secondary}`}
            isDisabled={busy}
            onPress={() => {
              props.onAnswer("keep");
            }}
          >
            {t("records.delete_files.keep")}
          </AriaButton>
        ) : null}
        <AriaButton
          className={`${ui.button} ${ui.secondary}`}
          isDisabled={busy}
          onPress={props.onCancel}
        >
          {t("admin.records.controls.cancel")}
        </AriaButton>
      </div>
    </section>
  );
}
