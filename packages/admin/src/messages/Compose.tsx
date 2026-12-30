/** What is written, with items and files put beside it (S-3300); tickets use it too. */
import { useRef, useState } from "react";
import { api } from "../api";
import { Problem, problemOf } from "../care/parts";
import { Button } from "../components/ui";
import { t } from "../i18n";
import { RecordPicker, type Picked } from "../records/RecordPicker";
import { TextInput } from "../records/controls";
import { sizeText } from "./model";
import styles from "./messages.module.css";

/** Core's `MAX_STAFF_MESSAGE`, `MAX_MESSAGE_ITEMS` and `MAX_MESSAGE_FILES`. */
const MAX_WORDS = 10_000;
const MAX_ITEMS = 10;
const MAX_FILES = 5;

export interface Words {
  readonly body: string;
  readonly records: readonly Picked[];
  readonly files: readonly { readonly id: string; readonly name: string; readonly size: number }[];
}
export const NOTHING: Words = { body: "", records: [], files: [] };
export const isNothing = (w: Words): boolean =>
  w.body.trim() === "" && w.records.length + w.files.length === 0;
/** As the server takes it. */
export const sent = (w: Words) => ({
  body: w.body,
  records: w.records.map((r) => r.id),
  files: w.files.map((f) => f.id),
});

export function Compose(props: {
  readonly label: string;
  readonly words: Words;
  readonly onChange: (change: (was: Words) => Words) => void;
  /** The site items are found on; none, no items. */
  readonly siteId: string | undefined;
  readonly send: string;
  readonly busy: boolean;
  readonly onSend: () => void;
  readonly onCancel?: () => void;
  /** Another way to send it, such as a private note. */
  readonly also?: { readonly label: string; readonly onSend: () => void };
}) {
  const { words, onChange } = props;
  const chooser = useRef<HTMLInputElement>(null);
  const [adding, setAdding] = useState(false);
  const [uploading, setUploading] = useState(0);
  const [problem, setProblem] = useState<string>();

  async function add(files: readonly File[]) {
    setProblem(undefined);
    for (const file of files) {
      setUploading((n) => n + 1);
      try {
        const { id } = await api<{ id: string }>("/api/staff-files", {
          file: { content: file, name: file.name },
        });
        onChange((w) => ({ ...w, files: [...w.files, { id, name: file.name, size: file.size }] }));
      } catch (error) {
        setProblem(t("messages.file_failed", { name: file.name, why: problemOf(error) }));
      } finally {
        setUploading((n) => n - 1);
      }
    }
  }

  return (
    <div className={styles.compose}>
      <TextInput
        label={props.label}
        value={words.body}
        multiline
        maxLength={MAX_WORDS}
        onChange={(body) => {
          onChange((w) => ({ ...w, body }));
        }}
      />
      {words.records.length + words.files.length === 0 ? null : (
        <ul className={styles.attached} aria-label={t("messages.with_it")}>
          {words.records.map((r) => (
            <li key={r.id}>
              {r.title}
              <Button
                variant="link"
                aria-label={t("messages.take_off", { name: r.title })}
                onPress={() => {
                  onChange((w) => ({
                    ...w,
                    records: w.records.filter((x) => x.id !== r.id),
                  }));
                }}
              >
                {t("messages.remove")}
              </Button>
            </li>
          ))}
          {words.files.map((f) => (
            <li key={f.id}>
              {t("messages.file", { name: f.name, size: sizeText(f.size) })}
              <Button
                variant="link"
                aria-label={t("messages.take_off", { name: f.name })}
                onPress={() => {
                  onChange((w) => ({ ...w, files: w.files.filter((x) => x.id !== f.id) }));
                }}
              >
                {t("messages.remove")}
              </Button>
            </li>
          ))}
        </ul>
      )}
      {adding && props.siteId !== undefined ? (
        <div className={styles.picker}>
          <RecordPicker
            label={t("messages.item")}
            siteId={props.siteId}
            value={undefined}
            onChange={(picked) => {
              if (picked === undefined) return;
              setAdding(false);
              onChange((w) => ({
                ...w,
                records: [...w.records.filter((x) => x.id !== picked.id), picked],
              }));
            }}
          />
        </div>
      ) : null}
      <p role="status" className={styles.quiet}>
        {uploading > 0 ? t("messages.adding_file") : ""}
      </p>
      <Problem>{problem}</Problem>
      <div className={styles.buttons}>
        <Button
          variant="primary"
          isDisabled={props.busy || uploading > 0 || isNothing(words)}
          onPress={props.onSend}
        >
          {props.send}
        </Button>
        {props.also === undefined ? null : (
          <Button
            variant="secondary"
            isDisabled={props.busy || uploading > 0 || isNothing(words)}
            onPress={props.also.onSend}
          >
            {props.also.label}
          </Button>
        )}
        {props.siteId === undefined || words.records.length >= MAX_ITEMS ? null : (
          <Button
            variant="secondary"
            expanded={adding}
            onPress={() => {
              setAdding((was) => !was);
            }}
          >
            {t("messages.add_item")}
          </Button>
        )}
        {words.files.length >= MAX_FILES ? null : (
          <Button variant="secondary" onPress={() => chooser.current?.click()}>
            {t("messages.add_file")}
          </Button>
        )}
        {props.onCancel === undefined ? null : (
          <Button variant="link" onPress={props.onCancel}>
            {t("messages.cancel")}
          </Button>
        )}
      </div>
      <input
        ref={chooser}
        type="file"
        multiple
        hidden
        aria-label={t("messages.add_file")}
        onChange={(event) => {
          const files = [...(event.target.files ?? [])].slice(0, MAX_FILES - words.files.length);
          event.target.value = "";
          void add(files);
        }}
      />
    </div>
  );
}
