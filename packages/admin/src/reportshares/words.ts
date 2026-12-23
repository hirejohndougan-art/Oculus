import { ApiError, problemText } from "../api";

/** The server's own words for a refusal (T-176b2). */
export function wordsOf(error: unknown): string {
  if (error instanceof ApiError && Array.isArray(error.body.issues)) {
    const words = (error.body.issues as { message?: unknown }[])
      .map((i) => i.message)
      .filter((m): m is string => typeof m === "string");
    if (words.length > 0) return words.join(" ");
  }
  return problemText(error);
}
