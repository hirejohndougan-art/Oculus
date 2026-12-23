/** Pieces the care, emergency and incident screens share (S-555): a refusal in the server's words. */
import type { ReactNode } from "react";
import { ApiError, problemText } from "../api";
import { Note } from "../components/ui";
import { t } from "../i18n";

/** The server's own words for a refusal; a stale change in the screen's words. */
export function problemOf(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 412) return t("care.stale");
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

/** A problem said aloud when it appears; nothing when there is none. */
export function Problem(props: { readonly children: ReactNode }) {
  return (
    <div aria-live="polite">
      {props.children === undefined || props.children === null ? null : (
        <Note tone="amber" alert>
          {props.children}
        </Note>
      )}
    </div>
  );
}
