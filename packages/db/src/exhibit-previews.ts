/**
 * Links that show an exhibit before it is published (T-207l, D-1080;
 * migration 1115). A link's secret is 32 random bytes, shown once when it is
 * made; only its SHA-256 is kept. Staff's side writes the table; the public
 * host opens a link through the reader's two functions alone, which know one
 * by its hash. Loaded on demand. Nothing here decides who may make one.
 */
import { createHash, randomBytes, randomUUID } from "node:crypto";
import {
  isOrganizationId,
  isRecordId,
  isSiteId,
  type OrganizationId,
  type SiteId,
  type UserId,
} from "@oculus/core";
import type { Database, Queryable } from "./client.js";
import { MAX_BORROWED_ASKED, publicRead, sitePageOf, type PublicSitePage } from "./public-look.js";
import { sql } from "./sql.js";

/** The longest a link may be open. */
export const MAX_PREVIEW_DAYS = 30;

const SECRET = /^[A-Za-z0-9_-]{43}$/;

/** A new link's secret: 32 random bytes in base64url. */
export function newPreviewSecret(): string {
  return randomBytes(32).toString("base64url");
}

/** What is kept of a secret; undefined for text that isn't one. */
export function previewSecretHash(secret: unknown): string | undefined {
  return typeof secret === "string" && SECRET.test(secret)
    ? createHash("sha256").update(secret, "utf8").digest("hex")
    : undefined;
}

/** An exhibit's open link, for its workspace: never its secret, which nobody has any more. */
export interface ExhibitPreview {
  readonly id: string;
  readonly by: string;
  readonly madeAt: string;
  readonly endsAt: string;
}

/** The exhibit's link that opens now, if it has one. */
export async function readExhibitPreview(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  exhibitId: string,
): Promise<ExhibitPreview | undefined> {
  const [row] = await db.rows<{ id: string; by: string; made: string; ends: string }>(sql`
    SELECT l.id::text AS id, u.display_name AS by,
           to_char(l.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS made,
           to_char(l.expires_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS ends
    FROM public.exhibit_previews l JOIN public.users u ON u.id = l.created_by
    WHERE l.organization_id = ${organizationId}::uuid AND l.site_id = ${siteId}::uuid
      AND l.exhibit_id = ${exhibitId}::uuid
      AND l.revoked_at IS NULL AND l.expires_at > clock_timestamp()`);
  return row === undefined
    ? undefined
    : Object.freeze({ id: row.id, by: row.by, madeAt: row.made, endsAt: row.ends });
}

/** Turns the exhibit's link off; false when none was open. */
export async function endExhibitPreview(
  tx: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  exhibitId: string,
  by: UserId,
): Promise<boolean> {
  const rows = await tx.rows<{ open: boolean }>(sql`
    UPDATE public.exhibit_previews SET revoked_at = clock_timestamp(), revoked_by = ${by}::uuid
    WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
      AND exhibit_id = ${exhibitId}::uuid AND revoked_at IS NULL
    RETURNING expires_at > clock_timestamp() AS open`);
  return rows.some((r) => r.open);
}

/** Makes the exhibit a link, in place of any it had. */
export async function addExhibitPreview(
  tx: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  exhibitId: string,
  link: { readonly hash: string; readonly days: number; readonly by: UserId },
): Promise<void> {
  await endExhibitPreview(tx, organizationId, siteId, exhibitId, link.by);
  await tx.execute(sql`
    INSERT INTO public.exhibit_previews
      (organization_id, site_id, id, exhibit_id, token_hash, created_by, created_at, expires_at)
    SELECT ${organizationId}::uuid, ${siteId}::uuid, ${randomUUID()}::uuid, ${exhibitId}::uuid,
           ${link.hash}, ${link.by}::uuid, t.now, t.now + make_interval(days => ${link.days}::integer)
    FROM (SELECT clock_timestamp() AS now) t`);
}

/** A page of an exhibit as an open link shows it. */
export interface PreviewPage extends PublicSitePage {
  /** When the link ends. */
  readonly endsAt: string;
}

/**
 * The page at `address` (left out: the main page) of the exhibit an open
 * link shows; undefined for a link that is unknown, ended or turned off, and
 * for a page the exhibit hasn't, all alike.
 */
export async function readPreviewPage(
  db: Database,
  organizationId: OrganizationId,
  siteId: SiteId,
  hash: string,
  address: string | undefined,
  options: { readonly timeLimitMs?: number } = {},
): Promise<PreviewPage | undefined> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId)) return undefined;
  if ((address?.length ?? 0) > 200) return undefined;
  return publicRead(db, options, async (tx) => {
    const [row] = await tx.rows<{ found: Record<string, unknown> | null }>(sql`
      SELECT public.public_exhibit_preview(${organizationId}::uuid, ${siteId}::uuid, ${hash},
                                           ${address ?? null}::text) AS found`);
    const found = row?.found;
    if (found === null || found === undefined || typeof found.expiresAt !== "string") {
      return undefined;
    }
    return Object.freeze({ ...sitePageOf(found), endsAt: found.expiresAt });
  });
}

/** As `readBorrowedRecords` (T-207j), for what the exhibit an open link shows names. */
export async function readPreviewBorrowed(
  db: Database,
  organizationId: OrganizationId,
  siteId: SiteId,
  hash: string,
  recordIds: readonly string[],
  options: { readonly timeLimitMs?: number } = {},
): Promise<Readonly<Record<string, string>>> {
  const ids = recordIds.filter((id) => isRecordId(id)).slice(0, MAX_BORROWED_ASKED);
  if (!isOrganizationId(organizationId) || !isSiteId(siteId) || ids.length === 0) return {};
  return publicRead(db, options, async (tx) => {
    const [row] = await tx.rows<{ found: Readonly<Record<string, string>> | null }>(sql`
      SELECT public.public_exhibit_preview_records(${organizationId}::uuid, ${siteId}::uuid,
                                                   ${hash}, ${ids}::uuid[]) AS found`);
    return row?.found ?? {};
  });
}
