/**
 * Permanent internal record IDs.
 *
 * Every Oculus record gets a random UUID (RFC 9562, version 4) when it is
 * created. It never changes and is never shown as a catalog number; the
 * organization's own identifiers (accession numbers and so on) are separate.
 * What an ID looks like is in record-id-pattern.ts (no Node built-ins, for
 * the admin's browser code).
 */
import { randomUUID } from "node:crypto";
import type { RecordId } from "./record-id-pattern.js";

export { isRecordId, parseRecordId, type RecordId } from "./record-id-pattern.js";

/** Make a new random record ID. */
export function newRecordId(): RecordId {
  return randomUUID() as RecordId;
}
