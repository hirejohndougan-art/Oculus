/** A typed coordinate as a number, or undefined when it isn't one in range. */
export function coordinate(text: string, limit: number): number | undefined {
  const trimmed = text.trim();
  if (!/^-?\d{1,3}(\.\d{1,8})?$/u.test(trimmed)) return undefined;
  const value = Number(trimmed);
  return Math.abs(value) <= limit ? value : undefined;
}
