/** Whether a page still has words it was started with, in [square brackets], in this person's language (S-3240). */
import { t } from "../i18n";
import { startingWords } from "./startingWords";
import "../builder/words";

/** What a new part of a page starts with, in the builder. */
const PARTS = [
  "builder.plain.start.words",
  "builder.plain.start.photo",
  "builder.plain.start.year",
  "builder.plain.start.event",
  "builder.plain.start.event_text",
  "builder.plain.start.source",
] as const;

function bracketed(value: unknown): readonly string[] {
  if (typeof value === "string") return value.startsWith("[") ? [value] : [];
  return typeof value === "object" && value !== null ? Object.values(value).flatMap(bracketed) : [];
}

/** Looked for as the page keeps them: inside its JSON. */
export function stillToWrite(document: unknown): boolean {
  const kept = JSON.stringify(document);
  return [...bracketed(startingWords()), ...PARTS.map((key) => t(key))].some((words) =>
    kept.includes(JSON.stringify(words).slice(1, -1)),
  );
}
