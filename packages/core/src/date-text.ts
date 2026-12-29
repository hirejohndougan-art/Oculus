/**
 * A date written inside a file (XMP, IPTC, ID3, an MP4's tags) as a plain
 * EDTF date (T-115, D-235). Its own small entry point: the admin's photo and
 * recording readers and the server's technical metadata (S-591) share it.
 *
 * Pure: no I/O, no clock.
 */

/** A plain EDTF date from `YYYY`, `YYYY-MM`, `YYYY-MM-DD` or a longer ISO 8601 date-time. */
export function edtfDate(text: string): string | undefined {
  // Trimmed first: a file can hold a very long run of spaces, which a pattern
  // for the spaces at the end would go over once for each of them (S-1642).
  const m = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?(?:[T ].*)?$/.exec(text.trim());
  if (m === null) return undefined;
  const [, y, mo, d] = m;
  if (y === undefined || y === "0000") return undefined;
  if (mo === undefined) return y;
  const month = Number(mo);
  if (month < 1 || month > 12) return y;
  if (d === undefined) return `${y}-${mo}`;
  const day = Number(d);
  const last = new Date(Date.UTC(Number(y), month, 0)).getUTCDate();
  if (day < 1 || day > last) return `${y}-${mo}`;
  return `${y}-${mo}-${d}`;
}
