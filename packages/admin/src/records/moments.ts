/** Times and moments of a played recording (T-141d). */

/** `1:23` or `1:02:03`. */
export function clock(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  const h = Math.floor(whole / 3600);
  const m = Math.floor((whole % 3600) / 60);
  const s = String(whole % 60).padStart(2, "0");
  return h > 0 ? `${String(h)}:${String(m).padStart(2, "0")}:${s}` : `${String(m)}:${s}`;
}

/** A moment asked for in the page's address: `#play=<file>&t=<seconds>`. */
export function momentFromHash(hash: string): { fileId: string; t: number } | undefined {
  const m = /^#play=([0-9a-f-]{36})(?:&t=(\d{1,7}))?$/.exec(hash);
  if (m === null) return undefined;
  return { fileId: m[1] ?? "", t: Number(m[2] ?? 0) };
}
