/**
 * Pieces Use of collections' screen and the "Book a visit" panel share
 * (S-616): the server's words for a refusal, and a list of chosen records.
 */
import { ApiError, problemText } from "../api";
import { Button } from "../components/ui";
import { t } from "../i18n";
import styles from "../records/Records.module.css";
import type { Picked } from "./use-words";

/** The server's own words for a refusal; a stale change in the screen's words. */
export function problemOf(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 412) return t("admin.uses.form.stale");
    const issues = error.body.issues;
    if (Array.isArray(issues)) {
      const words = issues
        .map((i) =>
          typeof i === "object" && i !== null ? (i as { message?: unknown }).message : null,
        )
        .filter((m): m is string => typeof m === "string");
      if (words.length > 0) return [...new Set(words)].join(" ");
    }
  }
  return problemText(error);
}

/** A list of chosen records, each with a button taking it off. */
export function PickedList(props: {
  readonly items: readonly Picked[];
  readonly none: string;
  readonly onRemove: (id: string) => void;
}) {
  if (props.items.length === 0) return <p className={styles.meta}>{props.none}</p>;
  return (
    <ul>
      {props.items.map((p) => (
        <li key={p.id}>
          {p.title}{" "}
          <Button
            variant="secondary"
            onPress={() => {
              props.onRemove(p.id);
            }}
          >
            {t("admin.uses.form.remove", { title: p.title })}
          </Button>
        </li>
      ))}
    </ul>
  );
}
