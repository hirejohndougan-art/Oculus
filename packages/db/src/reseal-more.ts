/**
 * What `npm run reseal-secrets` seals again besides two-step sign-in and the
 * Claude keys (S-445, D-743): secrets a system manager pasted, one row each,
 * sealed for that row. Each kind says how to read its rows, the words its
 * seal is bound to, and where the secret is pasted again. Nothing here gives
 * or prints a secret; an unreadable one is named by its label only.
 *
 * Loaded by the command alone (`import()` in reseal-secrets-cli.ts), so
 * start-up never loads it (S-188).
 */
import type { OrganizationId } from "@oculus/core";
import type { Queryable } from "./client.js";
import { openSecret, sealSecret, sealedUnderOldKey, type SecretKeyring } from "./secret-key.js";
import { providerSecretContext } from "./sign-in-providers.js";
import { sql, type Sql } from "./sql.js";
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
  /** Where a system manager pastes one again. */
  readonly pastedAt: string;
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
    pastedAt: "Settings › Sign-in rules",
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
    pastedAt: "Site settings › Google and Microsoft accounts",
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
];

/** What one kind came to. */
export interface ResealedKind {
  readonly one: string;
  readonly many: string;
  readonly pastedAt: string;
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
  const { one, many, pastedAt } = kind;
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
    pastedAt,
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
