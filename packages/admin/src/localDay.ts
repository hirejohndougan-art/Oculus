/** The day a moment (ISO, UTC) fell on where the reader is, `YYYY-MM-DD`; as given when it isn't one. */
export function localDayOf(iso: string): string {
  const at = new Date(iso);
  return Number.isNaN(at.getTime()) ? iso : localToday(at);
}

/**
 * Today in the browser's time zone, `YYYY-MM-DD` (the server checks against
 * the organization's). Never `toISOString`: that is the day in London, which
 * is tomorrow from the evening on in the Americas (S-1437).
 */
export function localToday(now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${String(now.getFullYear())}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}
