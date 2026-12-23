/**
 * Installed widget and section packs (T-123b, D-283, D-518; migration
 * 0563). Reads return the stored JSON as it is; the service checks it
 * again with core (`validatePack`) before using it.
 *
 * Nothing here decides who may install or checks a pack: the service does
 * both before it writes.
 */
import { issue, type OrganizationId, type SiteId, type UserId, type Validated } from "@oculus/core";
import type { Pack } from "@oculus/core/packs";
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

/** A pack key's shape (as core's and the table's CHECK). */
const PACK_KEY = /^[a-z][a-z0-9-]{1,39}$/;
const SHA256 = /^[0-9a-f]{64}$/;

/** An installed pack: its JSON as stored, and the revision an update starts from. */
export interface StoredPack {
  readonly key: string;
  readonly pack: unknown;
  readonly sha256: string;
  readonly revision: number;
  readonly installedAt: string;
}

interface Row {
  key: string;
  pack: unknown;
  sha256: string;
  revision: number;
  at: string;
}

function stored(row: Row): StoredPack {
  return Object.freeze({
    key: row.key,
    pack: row.pack,
    sha256: row.sha256,
    revision: row.revision,
    installedAt: row.at,
  });
}

/** Every installed pack, by key. */
export async function listPacks(db: Queryable): Promise<readonly StoredPack[]> {
  const rows = await db.rows<Row>(sql`
    SELECT key, pack, sha256, revision,
           to_char(installed_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS at
    FROM public.packs ORDER BY key LIMIT 1000`);
  return Object.freeze(rows.map(stored));
}

/** The installed pack `key`, or `undefined`; `lock` while it is installed again. */
export async function readPack(
  db: Queryable,
  key: string,
  options: { readonly lock?: boolean } = {},
): Promise<StoredPack | undefined> {
  if (!PACK_KEY.test(key)) return undefined;
  const [row] = await db.rows<Row>(
    options.lock === true
      ? sql`SELECT key, pack, sha256, revision,
                   to_char(installed_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS at
            FROM public.packs WHERE key = ${key} FOR UPDATE`
      : sql`SELECT key, pack, sha256, revision,
                   to_char(installed_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS at
            FROM public.packs WHERE key = ${key}`,
  );
  return row === undefined ? undefined : stored(row);
}

/**
 * Installs `pack` (already checked by the caller) with its file's SHA-256,
 * as a new key when `expectedRevision` is 0, or as the next revision of the
 * installed one still at `expectedRevision`; `version_conflict` otherwise.
 */
export async function writePack(
  db: Queryable,
  pack: Pack,
  sha256: string,
  expectedRevision: number,
  installedBy: UserId,
): Promise<Validated<{ readonly revision: number }>> {
  if (!SHA256.test(sha256)) throw new Error("A pack's SHA-256 is 64 lowercase hex digits.");
  const json = JSON.stringify(pack);
  const [row] =
    expectedRevision === 0
      ? await db.rows<{ revision: number }>(sql`
          INSERT INTO public.packs (key, revision, name, version, sha256, pack, installed_by)
          VALUES (${pack.key}, 1, ${pack.name}, ${pack.version}, ${sha256}, ${json}::jsonb,
                  ${installedBy}::uuid)
          ON CONFLICT (key) DO NOTHING
          RETURNING revision`)
      : await db.rows<{ revision: number }>(sql`
          UPDATE public.packs
          SET pack = ${json}::jsonb, name = ${pack.name}, version = ${pack.version},
              sha256 = ${sha256}, revision = revision + 1,
              installed_by = ${installedBy}::uuid, installed_at = now()
          WHERE key = ${pack.key} AND revision = ${expectedRevision}
          RETURNING revision`);
  if (row === undefined) {
    return {
      ok: false,
      issues: [
        issue(
          ["expectedRevision"],
          "version_conflict",
          expectedRevision === 0
            ? "A pack with this key is installed already. Install it as an update of that one."
            : "The pack was installed again by someone else meanwhile. Read it again.",
        ),
      ],
    };
  }
  return { ok: true, value: Object.freeze({ revision: row.revision }) };
}

/**
 * Removes the installed pack `key` still at `revision` (0741 logs it, with
 * the transaction's actor); false when it has been installed again since.
 */
export async function deletePack(db: Queryable, key: string, revision: number): Promise<boolean> {
  if (!PACK_KEY.test(key)) return false;
  const gone = await db.execute(
    sql`DELETE FROM public.packs WHERE key = ${key} AND revision = ${revision}`,
  );
  return gone === 1;
}

/** An installed pack as one site sees it: its JSON only when the site offers it. */
export interface StoredSitePack {
  readonly key: string;
  readonly name: string;
  readonly version: string;
  readonly description: string | null;
  readonly presets: number;
  readonly offered: boolean;
  readonly pack: unknown;
}

/** Every installed pack, by name, and whether the site's builder offers it (S-520, 0742). */
export async function listSitePacks(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
): Promise<readonly StoredSitePack[]> {
  const rows = await db.rows<StoredSitePack>(sql`
    SELECT p.key, p.name, p.version, p.pack ->> 'description' AS description,
      CASE WHEN jsonb_typeof(p.pack -> 'presets') = 'array'
           THEN jsonb_array_length(p.pack -> 'presets') ELSE 0 END AS presets,
      s.pack_key IS NOT NULL AS offered,
      CASE WHEN s.pack_key IS NOT NULL THEN p.pack END AS pack
    FROM public.packs p
    LEFT JOIN public.site_packs s ON s.pack_key = p.key
      AND s.organization_id = ${organizationId}::uuid AND s.site_id = ${siteId}::uuid
    ORDER BY p.name, p.key LIMIT 1000`);
  return Object.freeze(rows.map((r) => Object.freeze({ ...r })));
}

/** Makes `keys` (installed packs) the ones the site's builder offers. */
export async function writeSitePacks(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  keys: readonly string[],
  actor: UserId,
): Promise<void> {
  await db.execute(sql`
    DELETE FROM public.site_packs
    WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
      AND pack_key <> ALL (${[...keys]}::text[])`);
  await db.execute(sql`
    INSERT INTO public.site_packs (organization_id, site_id, pack_key, offered_by)
    SELECT ${organizationId}::uuid, ${siteId}::uuid, k, ${actor}::uuid
    FROM unnest(${[...keys]}::text[]) AS k
    ON CONFLICT DO NOTHING`);
}
