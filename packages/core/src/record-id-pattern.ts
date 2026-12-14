/**
 * What a record ID looks like, with no Node built-ins, so the admin's
 * browser code can check one (the page builder's layout document, T-131g,
 * loads this through `@oculus/core/builder`). record-id.ts makes new IDs
 * and re-exports these.
 */
declare const recordIdBrand: unique symbol;

/** A lowercase version 4 UUID that identifies one record forever. */
export type RecordId = string & { readonly [recordIdBrand]: true };

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** True if `value` is a well-formed record ID (lowercase version 4 UUID). */
export function isRecordId(value: unknown): value is RecordId {
  return typeof value === "string" && UUID_V4.test(value);
}

/**
 * Read a record ID from untrusted input. Surrounding spaces are trimmed and
 * upper case is accepted, because people copy IDs by hand; anything else
 * returns `undefined` rather than a guess.
 */
export function parseRecordId(value: unknown): RecordId | undefined {
  if (typeof value !== "string") return undefined;
  const normalized = value.trim().toLowerCase();
  return isRecordId(normalized) ? normalized : undefined;
}
