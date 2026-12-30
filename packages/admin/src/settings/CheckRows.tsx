/**
 * Checks as a compact list (S-3150, John, 2026-12-29: "more of a list"): one
 * line each, its name and how it stands; opening a line shows what was found
 * and the fix. A line that needs attention starts open.
 */
import type { ReactNode } from "react";
import styles from "./Settings.module.css";

export interface CheckRow {
  readonly key: string;
  readonly label: string;
  /** How it stands, in a word or two. */
  readonly word: string;
  readonly tone: "green" | "blue" | "amber";
  readonly body: ReactNode;
}

const TONES = {
  green: styles.checkGreen,
  blue: styles.checkBlue,
  amber: styles.checkAmber,
} as const;

export function CheckRows(props: {
  readonly rows: readonly CheckRow[];
  readonly label?: string | undefined;
}) {
  return (
    <ul className={styles.checkRows} aria-label={props.label}>
      {props.rows.map((row) => (
        <li key={row.key}>
          {/* The key holds the tone, so a line that starts to need attention opens. */}
          <details key={row.tone} open={row.tone === "amber"}>
            <summary>
              <span className={styles.checkName}>{row.label}</span>
              <span className={`${styles.checkWord} ${TONES[row.tone]}`}>{row.word}</span>
            </summary>
            <div className={styles.checkBody}>{row.body}</div>
          </details>
        </li>
      ))}
    </ul>
  );
}
