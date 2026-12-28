/** Words to copy as they are, with a button that does it and says so (S-2960). */
import { useId, useState } from "react";
import { Button } from "../components/ui";
import { t } from "../i18n";
import styles from "./OnView.module.css";

export function CopyField(props: {
  readonly label: string;
  readonly value: string;
  /** On more than one line: a whole address. */
  readonly long?: boolean;
}) {
  const { label, value, long = false } = props;
  const id = useId();
  const [said, setSaid] = useState<"copied" | "failed">();
  const all = (event: { readonly currentTarget: HTMLInputElement | HTMLTextAreaElement }) => {
    event.currentTarget.select();
  };
  return (
    <div className={styles.copied}>
      <label htmlFor={id}>{label}</label>
      <div className={styles.copy}>
        {long ? (
          <textarea id={id} rows={3} readOnly value={value} onFocus={all} />
        ) : (
          <input id={id} type="text" readOnly value={value} onFocus={all} />
        )}
        <Button
          variant="secondary"
          aria-label={`${t(said === "copied" ? "copy_field.copied" : "copy_field.copy")}: ${label}`}
          onPress={() => {
            // Refused or missing (an http address), it can still be copied by hand.
            void Promise.resolve()
              .then(() => navigator.clipboard.writeText(value))
              .then(
                () => {
                  setSaid("copied");
                },
                () => {
                  setSaid("failed");
                },
              );
          }}
        >
          {t(said === "copied" ? "copy_field.copied" : "copy_field.copy")}
        </Button>
      </div>
      <span role="status">{said === "failed" ? t("copy_field.failed") : null}</span>
    </div>
  );
}
