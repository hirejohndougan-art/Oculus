/**
 * What `npm run reseal-secrets` seals again besides two-step sign-in and the
 * Claude keys (S-445, S-496, D-743): secrets a system manager pasted, each
 * sealed for its own row. Each kind says how to read its rows, the words its
 * seal is bound to, and where the secret is pasted again. Nothing here gives
 * or prints a secret; an unreadable one is named by its label only.
 *
 * Loaded by the command alone (`import()` in reseal-secrets-cli.ts), so
 * start-up never loads it (S-188).
 */
import type { OrganizationId } from "@oculus/core";
import { archivematicaKeyContext } from "./archivematica.js";
import type { Queryable } from "./client.js";
import { offsiteSecretContext } from "./offsite.js";
import { openSecret, sealSecret, sealedUnderOldKey, type SecretKeyring } from "./secret-key.js";
import { providerSecretContext } from "./sign-in-providers.js";
import { sql, type Sql } from "./sql.js";
import { syncLinkKeyContext } from "./sync-links.js";
import { visitorProviderSecretContext, type VisitorProvider } from "./visitor-providers.js";

/** One stored secret: its seal, what the seal is bound to, its name for a person. */
interface SealedRow {
  readonly sealed: Buffer;
  readonly context: string;
  readonly name: string;
  /** Replaces the seal, only while it is still `sealed`. */
  readonly replace: (box: Buffer) => Sql;
}

interface SealedKind {
  readonly table: string;
  /** "single sign-on secret" and its plural. */
  readonly one: string;
  readonly many: string;
  /** What a system manager does about one no given key opens. */
  readonly remedy: string;
  readonly read: (db: Queryable) => Promise<SealedRow[]>;
}

const VISITOR_NAMES: Readonly<Record<VisitorProvider, string>> = {
  google: "Google",
  microsoft: "Microsoft",
};

/** Every kind, in the order reported. */
const KINDS: readonly SealedKind[] = [
  {
    table: "sign_in_providers",
    one: "single sign-on secret",
    many: "single sign-on secrets",
    remedy: "pastes it again in Settings › Sign-in rules",
    read: async (db) =>
      (
        await db.rows<{ id: string; label: string; sealed: Buffer }>(sql`
          SELECT id::text AS id, label, client_secret_sealed AS sealed
          FROM public.sign_in_providers ORDER BY label, id`)
      ).map((r) => ({
        sealed: r.sealed,
        context: providerSecretContext(r.id),
        name: r.label,
        replace: (box) => sql`
          UPDATE public.sign_in_providers SET client_secret_sealed = ${box}
          WHERE id = ${r.id}::uuid AND client_secret_sealed = ${r.sealed}`,
      })),
  },
  {
    table: "visitor_providers",
    one: "visitors' sign-in secret",
    many: "visitors' sign-in secrets",
    remedy: "pastes it again in Site settings › Google and Microsoft accounts",
    read: async (db) =>
      (
        await db.rows<{
          organization_id: OrganizationId;
          organization: string;
          provider: VisitorProvider;
          sealed: Buffer;
        }>(sql`
          SELECT v.organization_id::text AS organization_id, o.name AS organization, v.provider,
                 v.client_secret_sealed AS sealed
          FROM public.visitor_providers v JOIN public.organizations o ON o.id = v.organization_id
          ORDER BY o.name, v.organization_id, v.provider`)
      ).map((r) => ({
        sealed: r.sealed,
        context: visitorProviderSecretContext(r.organization_id, r.provider),
        name: `${VISITOR_NAMES[r.provider]} (${r.organization})`,
        replace: (box) => sql`
          UPDATE public.visitor_providers SET client_secret_sealed = ${box}
          WHERE organization_id = ${r.organization_id}::uuid AND provider = ${r.provider}
            AND client_secret_sealed = ${r.sealed}`,
      })),
  },
  {
    // The other install's key, for a sync (S-496).
    table: "sync_links",
    one: "sync link's key",
    many: "sync links' keys",
    remedy: "removes the link and makes it again with a new key from the other Oculus",
    read: async (db) =>
      (
        await db.rows<{ organization_id: string; id: string; name: string; sealed: Buffer }>(sql`
          SELECT organization_id::text AS organization_id, id::text AS id, name,
                 remote_key_box AS sealed
          FROM public.sync_links ORDER BY name, organization_id, id`)
      ).map((r) => ({
        sealed: r.sealed,
        context: syncLinkKeyContext(r.organization_id, r.id),
        name: r.name,
        replace: (box) => sql`
          UPDATE public.sync_links SET remote_key_box = ${box}
          WHERE organization_id = ${r.organization_id}::uuid AND id = ${r.id}::uuid
            AND remote_key_box = ${r.sealed}`,
      })),
  },
  {
    table: "archivematica_settings",
    one: "Archivematica key",
    many: "Archivematica keys",
    remedy: "pastes it again in the Archivematica settings",
    read: async (db) =>
      (
        await db.rows<{
          organization_id: string;
          organization: string;
          dashboard: Buffer;
          storage: Buffer;
        }>(sql`
          SELECT s.organization_id::text AS organization_id, o.name AS organization,
                 s.dashboard_key_sealed AS dashboard, s.storage_key_sealed AS storage
          FROM public.archivematica_settings s JOIN public.organizations o ON o.id = s.organization_id
          ORDER BY o.name, s.organization_id`)
      ).flatMap((r) => [
        {
          sealed: r.dashboard,
          context: archivematicaKeyContext(r.organization_id, "dashboard"),
          name: `the dashboard's (${r.organization})`,
          replace: (box: Buffer) => sql`
            UPDATE public.archivematica_settings SET dashboard_key_sealed = ${box}
            WHERE organization_id = ${r.organization_id}::uuid
              AND dashboard_key_sealed = ${r.dashboard}`,
        },
        {
          sealed: r.storage,
          context: archivematicaKeyContext(r.organization_id, "storage"),
          name: `the storage service's (${r.organization})`,
          replace: (box: Buffer) => sql`
            UPDATE public.archivematica_settings SET storage_key_sealed = ${box}
            WHERE organization_id = ${r.organization_id}::uuid
              AND storage_key_sealed = ${r.storage}`,
        },
      ]),
  },
  {
    // The organization's own off-site storage (S-594, D-781).
    table: "offsite_settings",
    one: "off-site storage secret",
    many: "off-site storage secrets",
    remedy: "pastes it again in Settings › Off-site copies",
    read: async (db) =>
      (
        await db.rows<{ organization_id: string; organization: string; sealed: Buffer }>(sql`
          SELECT s.organization_id::text AS organization_id, o.name AS organization,
                 s.secret_sealed AS sealed
          FROM public.offsite_settings s JOIN public.organizations o ON o.id = s.organization_id
          ORDER BY o.name, s.organization_id`)
      ).map((r) => ({
        sealed: r.sealed,
        context: offsiteSecretContext(r.organization_id),
        name: r.organization,
        replace: (box) => sql`
          UPDATE public.offsite_settings SET secret_sealed = ${box}
          WHERE organization_id = ${r.organization_id}::uuid AND secret_sealed = ${r.sealed}`,
      })),
  },
];

/** What one kind came to. */
export interface ResealedKind {
  readonly one: string;
  readonly many: string;
  readonly remedy: string;
  /** Moved to the current key. */
  readonly resealed: number;
  /** Still under an old key a given key opens, after the last pass. */
  readonly underOldKey: number;
  /** The names of those no given key opens. */
  readonly unopenable: readonly string[];
}

async function resealKind(
  db: Queryable,
  keys: SecretKeyring,
  kind: SealedKind,
  passes: number,
): Promise<ResealedKind> {
  const { one, many, remedy } = kind;
  const [table] = await db.rows<{ present: boolean }>(
    sql`SELECT to_regclass(${`public.${kind.table}`}) IS NOT NULL AS present`,
  );
  let resealed = 0;
  let underOldKey = 0;
  let unopenable: string[] = [];
  // The last look only counts: what a pass moved is under the current key by then.
  for (let pass = 0; table?.present === true && pass <= passes; pass += 1) {
    underOldKey = 0;
    unopenable = [];
    let moved = 0;
    for (const row of await kind.read(db)) {
      const secret = openSecret(keys, row.sealed, row.context);
      if (secret === undefined) {
        unopenable.push(row.name);
        continue;
      }
      try {
        if (!sealedUnderOldKey(keys, row.sealed)) continue;
        underOldKey += 1;
        if (pass < passes) {
          // Only if nobody saved another meanwhile; its hint and version stay (the same secret).
          moved += await db.execute(row.replace(sealSecret(keys, secret, row.context)));
        }
      } finally {
        secret.fill(0);
      }
    }
    resealed += moved;
    if (underOldKey === 0) break;
  }
  return Object.freeze({
    one,
    many,
    remedy,
    resealed,
    underOldKey,
    unopenable: Object.freeze(unopenable),
  });
}

/** Seals every kind's old seals again under the current key, in at most `passes` passes each. */
export async function resealMore(
  db: Queryable,
  keys: SecretKeyring,
  passes: number,
): Promise<readonly ResealedKind[]> {
  const out: ResealedKind[] = [];
  for (const kind of KINDS) out.push(await resealKind(db, keys, kind, passes));
  return Object.freeze(out);
}
