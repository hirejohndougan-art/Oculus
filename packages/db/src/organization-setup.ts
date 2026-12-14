/**
 * The organization's contact details and whether its system setup is
 * finished (T-189b, D-534; migration 0528). "Check my setup" (D-407) asks
 * for the postal address and a contact email on its organization step, and
 * its last step's "Finish" marks the setup finished, after which the admin
 * stops offering it above every screen. Changing them is a System settings
 * change: the service lets only system managers make it (D-072).
 */
import {
  normalizeEmail,
  type Issue,
  type OrganizationId,
  type UserId,
  type Validated,
} from "@oculus/core";
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

/** The longest address (0528's check). */
export const MAX_CONTACT_ADDRESS_LENGTH = 500;
/** The most lines an address may have (0528's check). */
export const MAX_CONTACT_ADDRESS_LINES = 8;

export interface OrganizationSetup {
  /** The postal address, lines joined with "\n"; null when not given. */
  readonly contactAddress: string | null;
  /** The contact email (lower case); null when not given. */
  readonly contactEmail: string | null;
  /** When a system manager finished the setup; null while it isn't. */
  readonly setupFinishedAt: string | null;
}

/** Whether `text` has a control character other than the line feed (0528's check). */
function hasControl(text: string): boolean {
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if ((code < 0x20 && code !== 0x0a) || code === 0x7f) return true;
  }
  return false;
}

/** Characters as PostgreSQL's char_length counts them (code points). */
function codePoints(text: string): number {
  // A surrogate pair is one character.
  return text.replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g, "_").length;
}

/**
 * An address as typed into the cleaned form 0528 keeps: line ends made
 * "\n", spaces trimmed from each line and blank lines dropped; `null` for
 * an empty one; `undefined` if it can't be kept.
 */
export function cleanContactAddress(value: unknown): string | null | undefined {
  if (value === null) return null;
  if (typeof value !== "string") return undefined;
  const lines = value
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "");
  if (lines.length === 0) return null;
  const joined = lines.join("\n");
  if (
    lines.length > MAX_CONTACT_ADDRESS_LINES ||
    codePoints(joined) > MAX_CONTACT_ADDRESS_LENGTH ||
    hasControl(joined)
  ) {
    return undefined;
  }
  return joined;
}

/** A contact email as kept (lower case); `null` for an empty one; `undefined` if it isn't one. */
export function cleanContactEmail(value: unknown): string | null | undefined {
  if (value === null) return null;
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (trimmed === "") return null;
  return normalizeEmail(trimmed);
}

/** The organization's setup details; `undefined` for an unknown organization. */
export async function readOrganizationSetup(
  db: Queryable,
  organizationId: OrganizationId,
): Promise<OrganizationSetup | undefined> {
  const [row] = await db.rows<{
    contact_address: string | null;
    contact_email: string | null;
    finished: string | null;
  }>(sql`
    SELECT contact_address, contact_email,
           to_char(setup_finished_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS finished
    FROM public.organizations WHERE id = ${organizationId}::uuid`);
  if (row === undefined) return undefined;
  return Object.freeze({
    contactAddress: row.contact_address,
    contactEmail: row.contact_email,
    setupFinishedAt: row.finished,
  });
}

function unknownOrganization<T>(): Validated<T> {
  return {
    ok: false,
    issues: [
      { path: ["organizationId"], code: "unknown_organization", message: "No such organization." },
    ],
  };
}

/**
 * Sets the organization's address and contact email, in the caller's
 * transaction; an empty one clears it. Refuses an address that is too long
 * or has too many lines (`bad_address`) or a contact email Oculus can't
 * accept (`bad_email`), before writing.
 */
export async function writeOrganizationContact(
  db: Queryable,
  organizationId: OrganizationId,
  input: { readonly contactAddress: unknown; readonly contactEmail: unknown },
  changedBy: UserId,
): Promise<Validated<OrganizationSetup>> {
  const address = cleanContactAddress(input.contactAddress);
  const email = cleanContactEmail(input.contactEmail);
  const issues: Issue[] = [];
  if (address === undefined) {
    issues.push({
      path: ["contactAddress"],
      code: "bad_address",
      message: `An address has at most ${String(MAX_CONTACT_ADDRESS_LINES)} lines and ${String(MAX_CONTACT_ADDRESS_LENGTH)} characters.`,
    });
  }
  if (email === undefined) {
    issues.push({
      path: ["contactEmail"],
      code: "bad_email",
      message: "Type an email address such as info@example.org, or leave it empty.",
    });
  }
  if (issues.length > 0 || address === undefined || email === undefined) {
    return { ok: false, issues };
  }
  const changed = await db.execute(sql`
    UPDATE public.organizations
    SET contact_address = ${address}, contact_email = ${email},
        contact_changed_by = ${changedBy}::uuid, contact_changed_at = now()
    WHERE id = ${organizationId}::uuid`);
  if (changed !== 1) return unknownOrganization();
  const now = await readOrganizationSetup(db, organizationId);
  return now === undefined ? unknownOrganization() : { ok: true, value: now };
}

/**
 * Marks the organization's system setup finished, in the caller's
 * transaction. Finishing again keeps the first time and who finished.
 */
export async function finishOrganizationSetup(
  db: Queryable,
  organizationId: OrganizationId,
  finishedBy: UserId,
): Promise<Validated<OrganizationSetup>> {
  await db.execute(sql`
    UPDATE public.organizations
    SET setup_finished_at = now(), setup_finished_by = ${finishedBy}::uuid
    WHERE id = ${organizationId}::uuid AND setup_finished_at IS NULL`);
  const now = await readOrganizationSetup(db, organizationId);
  return now === undefined ? unknownOrganization() : { ok: true, value: now };
}
