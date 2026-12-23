/**
 * Visitors' sign-in with a Google or Microsoft account in storage (S-655,
 * D-801; migration 0811), beside the emailed code (visitor-accounts.ts). It
 * is apart from the staff's single sign-on (sign-in-providers.ts): what it
 * ends in is a visitor's session, which opens nothing of the staff's.
 *
 * - **An organization's details** for a provider: the client ID and secret
 *   of its own app there. The secret is sealed, opens only in its own row,
 *   and is never answered (its last four characters only).
 * - **A site offers one** only after its manager turns it on, while the site
 *   lets visitors sign in. Off ends the sign-ins that came by it, and those
 *   under way.
 * - **A sign-in** is started for one browser (`startVisitorProvider`), used
 *   once by it (`takeVisitorProvider`) and, once the API has checked the
 *   provider's answer, finished (`finishVisitorProvider`): the visitor with
 *   the address the provider vouched for, or a new one, tied for good to
 *   that account at the provider. Every refusal is one `undefined`.
 *
 * Every function names the organization, and the site where it is one's.
 */
import { createHash, randomUUID } from "node:crypto";
import {
  isOrganizationId,
  isSiteId,
  isUserId,
  normalizeEmail,
  type OrganizationId,
  type SiteId,
  type UserId,
} from "@oculus/core";
import type { Database, Queryable } from "./client.js";
import { openSecret, sealSecret, type SecretKeyring } from "./secret-key.js";
import { pkceChallenge } from "./sign-in-providers.js";
import { sql } from "./sql.js";
import { signInOn, startVisitorSession } from "./visitor-accounts.js";

/** The providers there are: no other can be named. */
export const VISITOR_PROVIDERS = Object.freeze(["google", "microsoft"] as const);
export type VisitorProvider = (typeof VISITOR_PROVIDERS)[number];

/** How long a started sign-in may take (0811's check). */
export const VISITOR_PROVIDER_SECONDS = 10 * 60;

const TOKEN = /^[A-Za-z0-9_-]{43}$/;
const SUBJECT = /^[!-~]{1,255}$/;

export function isVisitorProvider(value: unknown): value is VisitorProvider {
  return (VISITOR_PROVIDERS as readonly unknown[]).includes(value);
}

/** An organization's details for a provider: never the secret. */
export interface StoredVisitorProvider {
  readonly provider: VisitorProvider;
  readonly clientId: string;
  /** The secret's last four characters. */
  readonly secretHint: string;
  readonly version: number;
}

/** The details with the secret opened, for the exchange with the provider only. */
export interface OpenedVisitorProvider {
  readonly clientId: string;
  /** **Secret.** Only sent to the provider. */
  readonly clientSecret: string;
  readonly version: number;
}

function where(organizationId: OrganizationId, siteId?: SiteId): void {
  if (!isOrganizationId(organizationId) || (siteId !== undefined && !isSiteId(siteId))) {
    throw new TypeError("not an ID");
  }
}

/** What an organization's secret is sealed with: it opens only for that provider there. */
export const visitorProviderSecretContext = (
  organizationId: OrganizationId,
  provider: VisitorProvider,
): string => `oculus visitor provider secret ${organizationId}/${provider}`;
const hashState = (state: string): string =>
  createHash("sha256").update(`visitor-provider-state:${state}`).digest("hex");

// ---------------------------------------------------------------------------
// The settings

/** The organization's providers with their details, Google first. */
export async function readVisitorProviders(
  db: Queryable,
  organizationId: OrganizationId,
): Promise<readonly StoredVisitorProvider[]> {
  where(organizationId);
  return db.rows<StoredVisitorProvider & Record<string, unknown>>(sql`
    SELECT provider, client_id AS "clientId", client_secret_hint AS "secretHint", version
    FROM public.visitor_providers WHERE organization_id = ${organizationId}::uuid
    ORDER BY provider`);
}

/** The providers a site offers now: turned on, their details entered, the site's sign-in on. */
export async function offeredVisitorProviders(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
): Promise<readonly VisitorProvider[]> {
  const rows = await db.rows<{ provider: VisitorProvider }>(sql`
    SELECT s.provider FROM public.visitor_provider_sites s
    JOIN public.visitor_sign_in_sites o
      ON o.organization_id = s.organization_id AND o.site_id = s.site_id AND o.enabled
    WHERE s.organization_id = ${organizationId}::uuid AND s.site_id = ${siteId}::uuid AND s.enabled
    ORDER BY s.provider`);
  return rows.map((r) => r.provider);
}

/** The providers turned on for a site, whether or not its sign-in is on. */
export async function readSiteVisitorProviders(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
): Promise<readonly VisitorProvider[]> {
  where(organizationId, siteId);
  const rows = await db.rows<{ provider: VisitorProvider }>(sql`
    SELECT provider FROM public.visitor_provider_sites
    WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid AND enabled
    ORDER BY provider`);
  return rows.map((r) => r.provider);
}

async function log(
  tx: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId | null,
  provider: VisitorProvider,
  action: "provider_saved" | "provider_removed" | "provider_on" | "provider_off",
  actor: UserId,
): Promise<void> {
  if (!isUserId(actor)) throw new TypeError("not an ID");
  await tx.execute(sql`
    INSERT INTO public.visitor_provider_events
      (organization_id, id, site_id, provider, action, actor_id)
    VALUES (${organizationId}::uuid, ${randomUUID()}::uuid, ${siteId}::uuid, ${provider}, ${action},
            ${actor}::uuid)`);
}

/** Ends the sign-ins that came by a provider, on one site or all the organization's. */
async function endProviderSignIns(
  tx: Queryable,
  organizationId: OrganizationId,
  provider: VisitorProvider,
  siteId: SiteId | null,
): Promise<void> {
  await tx.execute(sql`
    DELETE FROM public.visitor_provider_states
    WHERE organization_id = ${organizationId}::uuid AND provider = ${provider}
      AND (${siteId}::uuid IS NULL OR site_id = ${siteId}::uuid)`);
  await tx.execute(sql`
    DELETE FROM public.visitor_sessions
    WHERE organization_id = ${organizationId}::uuid AND provider = ${provider}
      AND (${siteId}::uuid IS NULL OR site_id = ${siteId}::uuid)`);
}

/**
 * Saves the organization's details for a provider (already permitted and
 * checked by the caller): `expectedVersion` 0 to enter them, then the version
 * seen; the secret kept when left out. Sign-ins under way end. A new client
 * ID is another app, in which Microsoft gives every account another ID: the
 * ties and the sign-ins made through the old one end too.
 */
export async function writeVisitorProvider(
  tx: Queryable,
  organizationId: OrganizationId,
  provider: VisitorProvider,
  details: { readonly clientId: string; readonly clientSecret?: string },
  keyring: SecretKeyring,
  expectedVersion: number,
  actor: UserId,
): Promise<"saved" | "version_conflict" | "secret_required"> {
  where(organizationId);
  if (!isUserId(actor)) throw new TypeError("not an ID");
  // One change of an organization's details at a time.
  await tx.execute(sql`
    SELECT pg_advisory_xact_lock(hashtextextended(${`visitor-provider:${organizationId}:${provider}`}, 0))`);
  const [before] = await tx.rows<{ client_id: string; version: number }>(sql`
    SELECT client_id, version FROM public.visitor_providers
    WHERE organization_id = ${organizationId}::uuid AND provider = ${provider} FOR UPDATE`);
  if ((before?.version ?? 0) !== expectedVersion) return "version_conflict";
  const secret = details.clientSecret;
  if (before === undefined && secret === undefined) return "secret_required";
  // A secret belongs to its client: never sent for another.
  if (before !== undefined && before.client_id !== details.clientId && secret === undefined) {
    return "secret_required";
  }
  const sealed =
    secret === undefined
      ? null
      : sealSecret(
          keyring,
          new TextEncoder().encode(secret),
          visitorProviderSecretContext(organizationId, provider),
        );
  const hint = secret === undefined ? null : secret.slice(-4);
  if (before === undefined) {
    await tx.execute(sql`
      INSERT INTO public.visitor_providers
        (organization_id, provider, client_id, client_secret_sealed, client_secret_hint, changed_by)
      VALUES (${organizationId}::uuid, ${provider}, ${details.clientId}, ${sealed}, ${hint},
              ${actor}::uuid)`);
  } else {
    await tx.execute(sql`
      UPDATE public.visitor_providers
      SET client_id = ${details.clientId},
          client_secret_sealed = coalesce(${sealed}::bytea, client_secret_sealed),
          client_secret_hint = coalesce(${hint}::text, client_secret_hint),
          version = version + 1, changed_by = ${actor}::uuid, changed_at = clock_timestamp()
      WHERE organization_id = ${organizationId}::uuid AND provider = ${provider}`);
    if (before.client_id === details.clientId) {
      await tx.execute(sql`
        DELETE FROM public.visitor_provider_states
        WHERE organization_id = ${organizationId}::uuid AND provider = ${provider}`);
    } else {
      await tx.execute(sql`
        DELETE FROM public.visitor_provider_accounts
        WHERE organization_id = ${organizationId}::uuid AND provider = ${provider}`);
      await endProviderSignIns(tx, organizationId, provider, null);
    }
  }
  await log(tx, organizationId, null, provider, "provider_saved", actor);
  return "saved";
}

/** Removes the details: off on every site, its ties and sign-ins ended. False when there were none. */
export async function deleteVisitorProvider(
  tx: Queryable,
  organizationId: OrganizationId,
  provider: VisitorProvider,
  actor: UserId,
): Promise<boolean> {
  where(organizationId);
  const gone = await tx.execute(sql`
    DELETE FROM public.visitor_providers
    WHERE organization_id = ${organizationId}::uuid AND provider = ${provider}`);
  if (gone === 0) return false;
  await endProviderSignIns(tx, organizationId, provider, null);
  await log(tx, organizationId, null, provider, "provider_removed", actor);
  return true;
}

/**
 * Turns a provider on or off for a site (already permitted by the caller);
 * `false` when the organization's details for it aren't entered. Off ends the
 * site's sign-ins that came by it.
 */
export async function writeSiteVisitorProvider(
  tx: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  provider: VisitorProvider,
  enabled: boolean,
  actor: UserId,
): Promise<boolean> {
  where(organizationId, siteId);
  // Held against removal until the transaction ends.
  const details = await tx.rows(sql`
    SELECT 1 FROM public.visitor_providers
    WHERE organization_id = ${organizationId}::uuid AND provider = ${provider} FOR SHARE`);
  if (details.length === 0) return false;
  const changed = await tx.execute(sql`
    INSERT INTO public.visitor_provider_sites AS v
      (organization_id, site_id, provider, enabled, changed_by)
    SELECT ${organizationId}::uuid, ${siteId}::uuid, ${provider}, ${enabled}, ${actor}::uuid
    -- Never on is off already: nothing to write.
    WHERE ${enabled} OR EXISTS (SELECT 1 FROM public.visitor_provider_sites
                                WHERE organization_id = ${organizationId}::uuid
                                  AND site_id = ${siteId}::uuid AND provider = ${provider})
    ON CONFLICT (organization_id, site_id, provider) DO UPDATE
      SET enabled = EXCLUDED.enabled, changed_by = EXCLUDED.changed_by,
          changed_at = clock_timestamp()
      WHERE v.enabled <> EXCLUDED.enabled`);
  if (!enabled) await endProviderSignIns(tx, organizationId, provider, siteId);
  if (changed > 0) {
    await log(
      tx,
      organizationId,
      siteId,
      provider,
      enabled ? "provider_on" : "provider_off",
      actor,
    );
  }
  return true;
}

// ---------------------------------------------------------------------------
// Signing in

/** The details with the secret, while the site offers the provider; else `undefined`. */
export async function openVisitorProvider(
  db: Queryable,
  keyring: SecretKeyring,
  organizationId: OrganizationId,
  siteId: SiteId,
  provider: VisitorProvider,
): Promise<OpenedVisitorProvider | undefined> {
  where(organizationId, siteId);
  if (!(await offeredVisitorProviders(db, organizationId, siteId)).includes(provider)) {
    return undefined;
  }
  const [row] = await db.rows<{ client_id: string; sealed: Buffer; version: number }>(sql`
    SELECT client_id, client_secret_sealed AS sealed, version FROM public.visitor_providers
    WHERE organization_id = ${organizationId}::uuid AND provider = ${provider}`);
  if (row === undefined) return undefined;
  const opened = openSecret(
    keyring,
    row.sealed,
    visitorProviderSecretContext(organizationId, provider),
  );
  if (opened === undefined) return undefined;
  try {
    return Object.freeze({
      clientId: row.client_id,
      clientSecret: opened.toString("utf8"),
      version: row.version,
    });
  } finally {
    opened.fill(0);
  }
}

/**
 * Keeps a started sign-in for one browser (`verifier`, its cookie); gives the
 * client ID to send, or `undefined` when the site doesn't offer the provider.
 */
export async function startVisitorProvider(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  provider: VisitorProvider,
  started: {
    readonly state: string;
    readonly verifier: string;
    readonly nonce: string;
    readonly redirectUri: string;
  },
): Promise<{ readonly clientId: string; readonly codeChallenge: string } | undefined> {
  where(organizationId, siteId);
  if (![started.state, started.verifier, started.nonce].every((t) => TOKEN.test(t))) {
    throw new TypeError("not a sign-in's tokens");
  }
  const codeChallenge = pkceChallenge(started.verifier);
  const [row] = await db.rows<{ client_id: string }>(sql`
    WITH offered AS (
      SELECT p.client_id
      FROM public.visitor_provider_sites s
      JOIN public.visitor_sign_in_sites o
        ON o.organization_id = s.organization_id AND o.site_id = s.site_id AND o.enabled
      JOIN public.visitor_providers p
        ON p.organization_id = s.organization_id AND p.provider = s.provider
      WHERE s.organization_id = ${organizationId}::uuid AND s.site_id = ${siteId}::uuid
        AND s.provider = ${provider} AND s.enabled
    ), made AS (
      INSERT INTO public.visitor_provider_states
        (state_hash, organization_id, site_id, provider, code_challenge, nonce, redirect_uri,
         created_at, expires_at)
      SELECT ${hashState(started.state)}, ${organizationId}::uuid, ${siteId}::uuid, ${provider},
             ${codeChallenge}, ${started.nonce}, ${started.redirectUri}, t.at,
             t.at + make_interval(secs => ${VISITOR_PROVIDER_SECONDS})
      FROM offered, (SELECT clock_timestamp() AS at) t
      RETURNING 1
    )
    SELECT o.client_id FROM offered o, made`);
  return row === undefined ? undefined : { clientId: row.client_id, codeChallenge };
}

/**
 * Uses the started sign-in up: only the browser that started it (its
 * `verifier`), on that site, with that provider, in its 10 minutes, once.
 */
export async function takeVisitorProvider(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  provider: VisitorProvider,
  state: unknown,
  verifier: unknown,
): Promise<{ readonly nonce: string; readonly redirectUri: string } | undefined> {
  where(organizationId, siteId);
  if (typeof state !== "string" || !TOKEN.test(state)) return undefined;
  if (typeof verifier !== "string" || !TOKEN.test(verifier)) return undefined;
  const [row] = await db.rows<{ nonce: string; redirect_uri: string }>(sql`
    DELETE FROM public.visitor_provider_states
    WHERE state_hash = ${hashState(state)} AND code_challenge = ${pkceChallenge(verifier)}
      AND organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
      AND provider = ${provider} AND expires_at > clock_timestamp()
    RETURNING nonce, redirect_uri`);
  return row === undefined ? undefined : { nonce: row.nonce, redirectUri: row.redirect_uri };
}

/** What the provider's checked answer vouches for. */
export interface VisitorIdentity {
  readonly issuer: string;
  readonly subject: string;
  /** An address the provider says it has checked is the person's. */
  readonly email: string;
}

/**
 * Signs the visitor with the vouched-for address in, making their account if
 * there is none, and gives a new session's token. `undefined` when the site
 * no longer offers the provider, its details changed since (`version`), the
 * account at the provider is another visitor's, or this visitor signed in
 * with another account there before.
 */
export async function finishVisitorProvider(
  db: Database,
  organizationId: OrganizationId,
  siteId: SiteId,
  provider: VisitorProvider,
  version: number,
  identity: VisitorIdentity,
): Promise<{ readonly token: string } | undefined> {
  where(organizationId, siteId);
  const email = normalizeEmail(identity.email);
  if (email === undefined || !SUBJECT.test(identity.subject)) return undefined;
  try {
    return await db.transaction(async (tx) => {
      // Each held until the session is made, so turning one off ends it too.
      if (!(await signInOn(tx, organizationId, siteId))) return undefined;
      const details = await tx.rows(sql`
        SELECT 1 FROM public.visitor_providers
        WHERE organization_id = ${organizationId}::uuid AND provider = ${provider}
          AND version = ${version} FOR SHARE`);
      const on = await tx.rows(sql`
        SELECT 1 FROM public.visitor_provider_sites
        WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
          AND provider = ${provider} AND enabled FOR SHARE`);
      if (details.length === 0 || on.length === 0) return undefined;
      const ties = await tx.rows<{ email: string; same: boolean }>(sql`
        SELECT v.email, a.issuer = ${identity.issuer} AND a.subject = ${identity.subject} AS same
        FROM public.visitor_provider_accounts a
        JOIN public.visitor_accounts v
          ON v.organization_id = a.organization_id AND v.id = a.visitor_id
        WHERE a.organization_id = ${organizationId}::uuid AND a.site_id = ${siteId}::uuid
          AND a.provider = ${provider}
          AND (v.email = ${email}
               OR (a.issuer = ${identity.issuer} AND a.subject = ${identity.subject}))`);
      if (ties.some((t) => t.email !== email || !t.same)) return undefined;
      const { visitorId, token } = await startVisitorSession(
        tx,
        organizationId,
        siteId,
        email,
        provider,
      );
      if (ties.length === 0) {
        // One made meanwhile by another sign-in fails on 0811's keys: refused.
        await tx.execute(sql`
          INSERT INTO public.visitor_provider_accounts
            (organization_id, site_id, provider, issuer, subject, visitor_id)
          VALUES (${organizationId}::uuid, ${siteId}::uuid, ${provider}, ${identity.issuer},
                  ${identity.subject}, ${visitorId}::uuid)`);
      }
      return Object.freeze({ token });
    });
  } catch (error) {
    const { code, constraint } = (error ?? {}) as { code?: unknown; constraint?: unknown };
    if (code === "23505" && String(constraint).startsWith("visitor_provider_accounts")) {
      return undefined;
    }
    throw error;
  }
}

/** The providers a visitor's account is tied to. */
export async function readVisitorTies(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  visitorId: string,
): Promise<readonly VisitorProvider[]> {
  where(organizationId, siteId);
  const rows = await db.rows<{ provider: VisitorProvider }>(sql`
    SELECT provider FROM public.visitor_provider_accounts
    WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
      AND visitor_id = ${visitorId}::uuid
    ORDER BY provider`);
  return rows.map((r) => r.provider);
}

/** Unties a visitor's account from a provider; their next sign-in with one ties it again. */
export async function deleteVisitorTie(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  visitorId: string,
  provider: VisitorProvider,
): Promise<void> {
  where(organizationId, siteId);
  await db.execute(sql`
    DELETE FROM public.visitor_provider_accounts
    WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
      AND visitor_id = ${visitorId}::uuid AND provider = ${provider}`);
}
