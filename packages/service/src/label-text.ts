/**
 * The words of an exhibit label (T-166, D-498), read from a record's own
 * fields by key: pure, so what a label says can be tested without drawing a
 * PDF.
 */
// The record's own fields the exhibit label reads, by key: the first one a record has.
export const EXHIBIT_MAKER_KEYS = ["creator", "maker", "artist"];
export const EXHIBIT_DATE_KEYS = ["date", "date_made", "date_created"];
export const EXHIBIT_CREDIT_KEYS = ["credit_line"];

/** A field value as one line of text: text as written, a list's values joined, a term's label. */
export function fieldLine(value: unknown): string {
  if (typeof value === "string") return value.replace(/\s+/g, " ").trim();
  if (Array.isArray(value)) {
    return value
      .map(fieldLine)
      .filter((x) => x !== "")
      .join("; ");
  }
  if (typeof value === "object" && value !== null) {
    const label = (value as Record<string, unknown>).label;
    return typeof label === "string" ? label.replace(/\s+/g, " ").trim() : "";
  }
  return "";
}

export function firstFieldLine(fields: unknown, keys: readonly string[]): string {
  if (typeof fields !== "object" || fields === null) return "";
  for (const key of keys) {
    const line = Object.hasOwn(fields, key)
      ? fieldLine((fields as Record<string, unknown>)[key])
      : "";
    if (line !== "") return line;
  }
  return "";
}
