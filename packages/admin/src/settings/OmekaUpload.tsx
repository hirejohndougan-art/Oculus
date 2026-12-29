/**
 * An offline export instead of a read (S-525): the ZIP of a snapshot folder,
 * for an Omeka S host that blocks its API. Sent as it is; the server checks
 * and unpacks it (OmekaImport.tsx shows how that goes) and it becomes the
 * snapshot the next steps use. Taking the place of a snapshot is asked first.
 */
import { useState } from "react";
import { FileTrigger } from "react-aria-components";
import { ApiError, problemText, uploadFile } from "../api";
import { Button, Note } from "../components/ui";
import { t } from "../i18n";
import styles from "../people/People.module.css";

/** Why an upload was refused, before or while it was unpacked. */
export function uploadProblem(code: string): string | undefined {
  const known: Readonly<Record<string, string>> = {
    not_zip: "omeka_import.upload.not_zip",
    unsupported_zip: "omeka_import.upload.unsupported_zip",
    unsafe_zip: "omeka_import.upload.unsafe_zip",
    too_many_files: "omeka_import.upload.too_many_files",
    unpacks_too_large: "omeka_import.upload.too_large",
    file_too_large: "omeka_import.upload.too_large",
    payload_too_large: "omeka_import.upload.too_large",
    not_a_snapshot: "omeka_import.upload.not_a_snapshot",
    unexpected_file: "omeka_import.upload.unexpected_file",
    incomplete_snapshot: "omeka_import.upload.incomplete",
    disk_full: "omeka_import.upload.disk_full",
    upload_failed: "omeka_import.upload.not_whole",
    network_error: "omeka_import.upload.not_whole",
    snapshot_exists: "omeka_import.upload.exists",
  };
  const key = Object.hasOwn(known, code) ? known[code] : undefined;
  return key === undefined ? undefined : t(key);
}

export function OmekaUpload(props: {
  /** Whether there is a snapshot the export would take the place of. */
  readonly hasSnapshot: boolean;
  readonly isDisabled: boolean;
  /** Runs the work with a recent sign-in, then reads the status again. */
  readonly run: (work: () => Promise<void>) => Promise<void>;
  /** Told when the choice changes: an upload waiting for the password was for the one before. */
  readonly onChange: () => void;
}) {
  const [file, setFile] = useState<File>();
  const [sent, setSent] = useState<number>();
  const [replace, setReplace] = useState(false);
  const [problem, setProblem] = useState<string>();
  const sending = sent !== undefined;

  const send = () =>
    props.run(async () => {
      if (file === undefined) return;
      setProblem(undefined);
      setSent(0);
      try {
        await uploadFile(`/api/omeka-import/upload${replace ? "?replace=1" : ""}`, file, {
          onProgress: (done, total) => {
            setSent(total > 0 ? Math.floor((done / total) * 100) : 0);
          },
        });
        setFile(undefined);
        setReplace(false);
      } catch (error) {
        if (error instanceof ApiError && error.code === "reauthentication_required") throw error;
        setProblem(
          (error instanceof ApiError ? uploadProblem(error.code) : undefined) ?? problemText(error),
        );
      } finally {
        setSent(undefined);
      }
    });

  return (
    <section aria-labelledby="omeka-upload">
      <h4 id="omeka-upload">{t("omeka_import.upload.title")}</h4>
      <p>{t("omeka_import.upload.lead")}</p>
      <div className={styles.actions}>
        <FileTrigger
          acceptedFileTypes={[".zip", "application/zip"]}
          onSelect={(chosen) => {
            const first = chosen?.[0];
            if (first === undefined) return;
            props.onChange();
            setFile(first);
            setProblem(undefined);
          }}
        >
          <Button variant="secondary" isDisabled={props.isDisabled || sending}>
            {t("omeka_import.upload.choose")}
          </Button>
        </FileTrigger>
        <span aria-live="polite">
          {file === undefined
            ? t("omeka_import.upload.none")
            : t("omeka_import.upload.chosen", { name: file.name })}
        </span>
      </div>
      {props.hasSnapshot && file !== undefined ? (
        <label>
          <input
            type="checkbox"
            checked={replace}
            onChange={(e) => {
              props.onChange();
              setReplace(e.target.checked);
            }}
          />{" "}
          {t("omeka_import.upload.replace")}
        </label>
      ) : null}
      <div className={styles.actions}>
        <Button
          variant="primary"
          isDisabled={
            props.isDisabled || sending || file === undefined || (props.hasSnapshot && !replace)
          }
          onPress={() => void send()}
        >
          {sending
            ? t("omeka_import.upload.sending", { percent: sent })
            : t("omeka_import.upload.start")}
        </Button>
      </div>
      {problem === undefined ? null : (
        <Note tone="amber" alert>
          {problem}
        </Note>
      )}
    </section>
  );
}
