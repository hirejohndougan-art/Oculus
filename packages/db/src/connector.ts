/**
 * The Claude connector's sign-in (T-128, D-240; migration 0274): Oculus as
 * an OAuth 2.1 authorization server for its own MCP endpoint.
 *
 * - **Apps** (`registerConnectorClient`, RFC 7591): a name and the
 *   addresses a person may be sent back to. Public clients only (no
 *   secret): every code is bound to a PKCE S256 challenge.
 * - **Requests** (`startConnectorRequest`, ten minutes): what an app asked
 *   for; `allowConnectorRequest` records who allowed it, at what access,
 *   and the one-time code's hash; `redeemConnectorCode` checks the code,
 *   the app, the address and the PKCE verifier, deletes the request and
 *   makes a **grant** with its first tokens. A code is used once: the
 *   request is gone after.
 * - **Grants** (`refreshConnectorGrant`): each refresh replaces both
 *   tokens. The refresh token it replaced, presented again, means it was
 *   copied: the grant ends (OAuth 2.1 §4.3.1). Except once, within a minute
 *   (`CONNECTOR_RETRY_SECONDS`, S-1411): the answer may have been lost on
 *   its way, so the same app gets new tokens and those of the lost answer
 *   stop working. Had someone else been given either, the next refresh by
 *   the other of them is with a replaced token, and still ends the grant.
 * - `resolveConnectorToken`: the person an access token acts for, only
 *   while the grant is live, the token unexpired, the person's sessions
 *   would still be valid (`session_access_ok`: no password change since,
 *   the account active, still a member), the sign-in rules would still let
 *   in whoever allowed it (`allowedSince`: S-1410) and the organization's
 *   connector switch is on.
 *
 * Tokens are 32 random bytes in base64url with a prefix (`oca_` access,
 * `ocr_` refresh, `occ_` code); only their SHA-256 is stored, and only
 * well-formed tokens are ever hashed and sent to the database.
 */
import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { isOrganizationId, isUserId, type OrganizationId, type UserId } from "@oculus/core";
import type { Queryable } from "./client.js";
import { openSecret, sealSecret, type SecretKeyring } from "./secret-key.js";
import { deleteInBatches, type CleanupBatches } from "./batched-delete.js";
import { sql, type Sql } from "./sql.js";

export const CONNECTOR_TABLE_PRIVILEGES: Readonly<Record<string, readonly string[]>> =
  Object.freeze({
    connector_clients: Object.freeze(["INSERT", "UPDATE", "DELETE"]),
    connector_requests: Object.freeze(["INSERT", "UPDATE", "DELETE"]),
    connector_grants: Object.freeze(["INSERT", "UPDATE", "DELETE"]),
  });

/** How long a person has to allow a request, and to redeem its code. */
export const CONNECTOR_REQUEST_SECONDS = 600;
/** An access token's life. */
export const CONNECTOR_ACCESS_SECONDS = 3600;
/** A refresh token's life; each refresh starts a new one. */
export const CONNECTOR_REFRESH_SECONDS = 30 * 86_400;
/** How long after a refresh its app may ask again with the token it replaced, once (S-1411). */
export const CONNECTOR_RETRY_SECONDS = 60;
/** Apps that never connected anyone are forgotten after this. */
export const CONNECTOR_UNUSED_CLIENT_SECONDS = 86_400;
/** Ended grants are kept this long (for the list), then deleted. */
export const CONNECTOR_ENDED_KEPT_SECONDS = 30 * 86_400;

export const CONNECTOR_ACCESS = ["read", "build", "full"] as const;
export type ConnectorAccess = (typeof CONNECTOR_ACCESS)[number];

export function isConnectorAccess(value: unknown): value is ConnectorAccess {
  return typeof value === "string" && (CONNECTOR_ACCESS as readonly string[]).includes(value);
}

const TOKEN_BODY = /^[A-Za-z0-9_-]{43}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

type TokenKind = "access" | "refresh" | "code";
const PREFIX: Readonly<Record<TokenKind, string>> = {
  access: "oca_",
  refresh: "ocr_",
  code: "occ_",
};

/** A new token of `kind`: its prefix and 32 random bytes in base64url. */
export function newConnectorToken(kind: TokenKind): string {
  return PREFIX[kind] + randomBytes(32).toString("base64url");
}

/** The stored hash of a well-formed token of `kind`, or `undefined`. */
export function connectorTokenHash(kind: TokenKind, token: unknown): Uint8Array | undefined {
  if (typeof token !== "string" || !token.startsWith(PREFIX[kind])) return undefined;
  const body = token.slice(4);
  if (!TOKEN_BODY.test(body)) return undefined;
  return new Uint8Array(createHash("sha256").update(token).digest());
}

/** PKCE S256 (RFC 7636 §4.6): true when `verifier` matches `challenge`. */
export function pkceMatches(verifier: unknown, challenge: string): boolean {
  if (typeof verifier !== "string" || !/^[A-Za-z0-9._~-]{43,128}$/.test(verifier)) return false;
  const made = Buffer.from(createHash("sha256").update(verifier).digest("base64url"));
  const want = Buffer.from(challenge);
  return made.length === want.length && timingSafeEqual(made, want);
}

/**
 * Whether what `user` allowed at `since` still holds: their sessions from
 * then would (`session_access_ok`), and so would the sign-in it came from
 * (S-1410). A connection outlives the session that allowed it, so one
 * allowed after the password alone must end when that session would have:
 * when the rule stops letting the person in without a code (0412), or once
 * they set up two-step sign-in. So: their two-step sign-in was in use by
 * then, or they need none now (the rule, or a desktop install).
 */
function allowedSince(user: Sql, organization: Sql, since: Sql): Sql {
  return sql`(public.session_access_ok(${user}, ${organization}, ${since})
    AND (EXISTS (SELECT 1 FROM public.second_factors f
                 WHERE f.user_id = ${user} AND f.state = 'active' AND f.confirmed_at <= ${since})
         OR public.sign_in_password_only_under(
              (SELECT y.settings -> 'secondStepMethods' FROM public.system_settings y), ${user})
         OR (public.desktop_install_marked()
             AND NOT EXISTS (SELECT 1 FROM public.second_factors f
                             WHERE f.user_id = ${user} AND f.state = 'active'))))`;
}
/** A grant (`g`) its person's sign-in still stands behind. */
const STANDS = allowedSince(sql`g.user_id`, sql`g.organization_id`, sql`g.created_at`);

const CREATED = sql`to_char(g.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;
const LAST_USED = sql`to_char(g.last_used_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;
/** When it ended; one that no longer works ended, as far as is known, when it was last used. */
const ENDED_AT = sql`coalesce(g.ended_at, CASE
  WHEN g.refresh_expires_at <= clock_timestamp() OR NOT ${STANDS}
  THEN coalesce(g.last_used_at, g.created_at) END)`;
const ENDED = sql`to_char(${ENDED_AT} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;

// ---------------------------------------------------------------------------
// Apps

export interface ConnectorClient {
  readonly id: string;
  readonly name: string;
  readonly redirectUris: readonly string[];
}

/** Registers an app; its ID is the `client_id`. The caller has checked the name and addresses. */
export async function registerConnectorClient(
  db: Queryable,
  client: { readonly name: string; readonly redirectUris: readonly string[] },
): Promise<ConnectorClient> {
  const id = randomUUID();
  await db.execute(sql`
    INSERT INTO public.connector_clients (id, name, redirect_uris)
    VALUES (${id}::uuid, ${client.name}, ${[...client.redirectUris]}::text[])`);
  return Object.freeze({
    id,
    name: client.name,
    redirectUris: Object.freeze([...client.redirectUris]),
  });
}

export async function readConnectorClient(
  db: Queryable,
  clientId: unknown,
): Promise<ConnectorClient | undefined> {
  if (typeof clientId !== "string" || !UUID.test(clientId)) return undefined;
  const [row] = await db.rows<{ id: string; name: string; redirect_uris: string[] }>(sql`
    SELECT id::text AS id, name, redirect_uris FROM public.connector_clients
    WHERE id = ${clientId}::uuid`);
  if (row === undefined) return undefined;
  return Object.freeze({
    id: row.id,
    name: row.name,
    redirectUris: Object.freeze([...row.redirect_uris]),
  });
}

// ---------------------------------------------------------------------------
// Requests

export interface ConnectorRequestStart {
  readonly clientId: string;
  readonly redirectUri: string;
  readonly state: string | null;
  readonly codeChallenge: string;
  readonly resource: string;
}

/** Starts a request (ten minutes); answers its ID, which the consent page is opened with. */
export async function startConnectorRequest(
  db: Queryable,
  request: ConnectorRequestStart,
): Promise<string> {
  const id = randomUUID();
  await db.execute(sql`
    INSERT INTO public.connector_requests
      (id, client_id, redirect_uri, state, code_challenge, resource, expires_at)
    VALUES (${id}::uuid, ${request.clientId}::uuid, ${request.redirectUri}, ${request.state},
            ${request.codeChallenge}, ${request.resource},
            clock_timestamp() + make_interval(secs => ${CONNECTOR_REQUEST_SECONDS}))`);
  return id;
}

export interface ConnectorRequestView {
  readonly id: string;
  readonly clientName: string;
  readonly redirectUri: string;
  readonly state: string | null;
  readonly allowed: boolean;
}

/** A request still waiting (not expired, not yet allowed), or `undefined`. */
export async function readConnectorRequest(
  db: Queryable,
  requestId: unknown,
): Promise<ConnectorRequestView | undefined> {
  if (typeof requestId !== "string" || !UUID.test(requestId)) return undefined;
  const [row] = await db.rows<{
    id: string;
    name: string;
    redirect_uri: string;
    state: string | null;
    allowed: boolean;
  }>(sql`
    SELECT r.id::text AS id, c.name, r.redirect_uri, r.state, r.allowed_at IS NOT NULL AS allowed
    FROM public.connector_requests r JOIN public.connector_clients c ON c.id = r.client_id
    WHERE r.id = ${requestId}::uuid AND r.expires_at > clock_timestamp()`);
  if (row === undefined) return undefined;
  return Object.freeze({
    id: row.id,
    clientName: row.name,
    redirectUri: row.redirect_uri,
    state: row.state,
    allowed: row.allowed,
  });
}

/**
 * Records that `userId` allowed the request in `organizationId` at
 * `access`, with a new one-time code; answers the code, or `undefined` when
 * the request is gone, expired or already answered.
 */
export async function allowConnectorRequest(
  db: Queryable,
  requestId: string,
  who: {
    readonly userId: UserId;
    readonly organizationId: OrganizationId;
    readonly access: ConnectorAccess;
  },
): Promise<string | undefined> {
  if (!UUID.test(requestId) || !isUserId(who.userId) || !isOrganizationId(who.organizationId)) {
    return undefined;
  }
  const code = newConnectorToken("code");
  const hash = connectorTokenHash("code", code);
  if (hash === undefined) return undefined;
  const done = await db.execute(sql`
    UPDATE public.connector_requests
    SET user_id = ${who.userId}::uuid, organization_id = ${who.organizationId}::uuid,
        access = ${who.access}, code_hash = ${hash}, allowed_at = clock_timestamp()
    WHERE id = ${requestId}::uuid AND allowed_at IS NULL AND expires_at > clock_timestamp()`);
  return done === 1 ? code : undefined;
}

/** Deletes a waiting request the person refused; true when there was one. */
export async function refuseConnectorRequest(db: Queryable, requestId: string): Promise<boolean> {
  if (!UUID.test(requestId)) return false;
  const done = await db.execute(sql`
    DELETE FROM public.connector_requests
    WHERE id = ${requestId}::uuid AND allowed_at IS NULL`);
  return done === 1;
}

// ---------------------------------------------------------------------------
// Grants and tokens

export interface ConnectorTokens {
  readonly accessToken: string;
  readonly refreshToken: string;
  readonly expiresIn: number;
  readonly access: ConnectorAccess;
}

export type RedeemResult =
  | { readonly ok: true; readonly tokens: ConnectorTokens }
  | { readonly ok: false; readonly code: "invalid_grant" };

/**
 * Trades a code for a grant and its first tokens, when the code is live and
 * was given to `clientId` for `redirectUri`, the verifier matches, and the
 * resource (if sent) is the one asked for. The request is deleted either
 * way once found, so a code is never tried twice.
 */
export async function redeemConnectorCode(
  db: Queryable & { transaction<T>(work: (tx: Queryable) => Promise<T>): Promise<T> },
  redeem: {
    readonly code: unknown;
    readonly clientId: unknown;
    readonly redirectUri: unknown;
    readonly verifier: unknown;
    readonly resource: string | undefined;
  },
): Promise<RedeemResult> {
  const hash = connectorTokenHash("code", redeem.code);
  if (hash === undefined) return { ok: false, code: "invalid_grant" };
  return db.transaction(async (tx) => {
    const [row] = await tx.rows<{
      id: string;
      client_id: string;
      redirect_uri: string;
      code_challenge: string;
      resource: string;
      user_id: string;
      organization_id: string;
      access: ConnectorAccess;
      live: boolean;
      stands: boolean;
    }>(sql`
      DELETE FROM public.connector_requests r
      WHERE r.code_hash = ${hash}
      RETURNING id::text AS id, client_id::text AS client_id, redirect_uri, code_challenge,
        resource, user_id::text AS user_id, organization_id::text AS organization_id, access,
        expires_at > clock_timestamp() AS live,
        -- As it was allowed, not as of now: a password changed since ends it.
        ${allowedSince(sql`r.user_id`, sql`r.organization_id`, sql`r.allowed_at`)} AS stands`);
    if (
      row === undefined ||
      !row.live ||
      !row.stands ||
      row.client_id !== redeem.clientId ||
      row.redirect_uri !== redeem.redirectUri ||
      (redeem.resource !== undefined && redeem.resource !== row.resource) ||
      !pkceMatches(redeem.verifier, row.code_challenge)
    ) {
      return { ok: false, code: "invalid_grant" };
    }
    const tokens = freshTokens();
    await tx.execute(sql`
      INSERT INTO public.connector_grants
        (id, organization_id, user_id, client_id, access, resource,
         access_hash, access_expires_at, refresh_hash, refresh_expires_at)
      VALUES (${randomUUID()}::uuid, ${row.organization_id}::uuid, ${row.user_id}::uuid,
        ${row.client_id}::uuid, ${row.access}, ${row.resource},
        ${tokens.accessHash}, clock_timestamp() + make_interval(secs => ${CONNECTOR_ACCESS_SECONDS}),
        ${tokens.refreshHash},
        clock_timestamp() + make_interval(secs => ${CONNECTOR_REFRESH_SECONDS}))`);
    await tx.execute(sql`
      UPDATE public.connector_clients SET last_used_at = clock_timestamp()
      WHERE id = ${row.client_id}::uuid`);
    return {
      ok: true,
      tokens: Object.freeze({
        accessToken: tokens.access,
        refreshToken: tokens.refresh,
        expiresIn: CONNECTOR_ACCESS_SECONDS,
        access: row.access,
      }),
    };
  });
}

function freshTokens() {
  const access = newConnectorToken("access");
  const refresh = newConnectorToken("refresh");
  const accessHash = connectorTokenHash("access", access);
  const refreshHash = connectorTokenHash("refresh", refresh);
  if (accessHash === undefined || refreshHash === undefined) throw new Error("token shape");
  return { access, refresh, accessHash, refreshHash };
}

/**
 * Replaces a grant's tokens, given its live refresh token from the app it
 * was given to. A refresh token already replaced ends the grant, unless the
 * answer that replaced it may have been lost (`CONNECTOR_RETRY_SECONDS`).
 */
export async function refreshConnectorGrant(
  db: Queryable & { transaction<T>(work: (tx: Queryable) => Promise<T>): Promise<T> },
  refresh: { readonly token: unknown; readonly clientId: unknown },
): Promise<RedeemResult> {
  const hash = connectorTokenHash("refresh", refresh.token);
  if (hash === undefined || typeof refresh.clientId !== "string" || !UUID.test(refresh.clientId)) {
    return { ok: false, code: "invalid_grant" };
  }
  return db.transaction(async (tx) => {
    // Locked, so two that present it at once are not both given the second answer.
    const [replaced] = await tx.rows<{ id: string; again: boolean }>(sql`
      SELECT g.id::text AS id,
             (g.client_id = ${refresh.clientId}::uuid AND g.refresh_expires_at > clock_timestamp()
              AND g.refreshed_at > clock_timestamp()
                  - make_interval(secs => ${CONNECTOR_RETRY_SECONDS})) IS TRUE AS again
      FROM public.connector_grants g
      WHERE g.old_refresh_hash = ${hash} AND g.ended_at IS NULL
      FOR UPDATE`);
    if (replaced?.again === false) {
      await tx.execute(sql`
        UPDATE public.connector_grants SET ended_at = clock_timestamp()
        WHERE id = ${replaced.id}::uuid`);
      return { ok: false, code: "invalid_grant" };
    }
    const tokens = freshTokens();
    const which =
      replaced === undefined ? sql`g.refresh_hash = ${hash}` : sql`g.id = ${replaced.id}::uuid`;
    const [row] = await tx.rows<{ access: ConnectorAccess }>(sql`
      UPDATE public.connector_grants g
      SET access_hash = ${tokens.accessHash},
          access_expires_at = clock_timestamp() + make_interval(secs => ${CONNECTOR_ACCESS_SECONDS}),
          old_refresh_hash = g.refresh_hash,
          refresh_hash = ${tokens.refreshHash},
          refresh_expires_at = clock_timestamp() + make_interval(secs => ${CONNECTOR_REFRESH_SECONDS}),
          refreshed_at = ${replaced === undefined ? sql`clock_timestamp()` : sql`NULL`}
      WHERE ${which} AND g.client_id = ${refresh.clientId}::uuid
        AND g.ended_at IS NULL AND g.refresh_expires_at > clock_timestamp()
        AND ${STANDS}
      RETURNING g.access`);
    if (row === undefined) return { ok: false, code: "invalid_grant" };
    return {
      ok: true,
      tokens: Object.freeze({
        accessToken: tokens.access,
        refreshToken: tokens.refresh,
        expiresIn: CONNECTOR_ACCESS_SECONDS,
        access: row.access,
      }),
    };
  });
}

export interface ConnectorCaller {
  readonly grantId: string;
  readonly userId: UserId;
  readonly organizationId: OrganizationId;
  readonly access: ConnectorAccess;
  readonly resource: string;
}

/**
 * Who a live access token acts for, or `undefined` (unknown, expired,
 * ended, the person's sessions no longer valid, or the organization's
 * connector switched off). Marks the grant used, at most once a minute.
 */
export async function resolveConnectorToken(
  db: Queryable,
  token: unknown,
): Promise<ConnectorCaller | undefined> {
  const hash = connectorTokenHash("access", token);
  if (hash === undefined) return undefined;
  const [row] = await db.rows<{
    id: string;
    user_id: string;
    organization_id: string;
    access: ConnectorAccess;
    resource: string;
    stale: boolean;
  }>(sql`
    SELECT g.id::text AS id, g.user_id::text AS user_id,
      g.organization_id::text AS organization_id, g.access, g.resource,
      (g.last_used_at IS NULL OR g.last_used_at < clock_timestamp() - interval '1 minute') AS stale
    FROM public.connector_grants g
    JOIN public.assistant_settings s ON s.organization_id = g.organization_id
    WHERE g.access_hash = ${hash} AND g.ended_at IS NULL
      AND g.access_expires_at > clock_timestamp() AND s.connector
      AND ${STANDS}`);
  if (row === undefined || !isUserId(row.user_id) || !isOrganizationId(row.organization_id)) {
    return undefined;
  }
  if (row.stale) {
    await db.execute(sql`
      UPDATE public.connector_grants SET last_used_at = clock_timestamp()
      WHERE id = ${row.id}::uuid`);
  }
  return Object.freeze({
    grantId: row.id,
    userId: row.user_id,
    organizationId: row.organization_id,
    access: row.access,
    resource: row.resource,
  });
}

/**
 * The grant itself while it is live (not ended, the person's sessions still
 * valid, the organization's connector switched on), whatever its current
 * access token: for work that outlasts one request, such as a download or
 * an upload address the connector handed out (T-128d). Doesn't mark it used.
 */
export async function liveConnectorGrant(
  db: Queryable,
  grantId: unknown,
): Promise<ConnectorCaller | undefined> {
  if (
    typeof grantId !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(grantId)
  ) {
    return undefined;
  }
  const [row] = await db.rows<{
    id: string;
    user_id: string;
    organization_id: string;
    access: ConnectorAccess;
    resource: string;
  }>(sql`
    SELECT g.id::text AS id, g.user_id::text AS user_id,
      g.organization_id::text AS organization_id, g.access, g.resource
    FROM public.connector_grants g
    JOIN public.assistant_settings s ON s.organization_id = g.organization_id
    WHERE g.id = ${grantId}::uuid AND g.ended_at IS NULL AND s.connector
      AND ${STANDS}`);
  if (row === undefined || !isUserId(row.user_id) || !isOrganizationId(row.organization_id)) {
    return undefined;
  }
  return Object.freeze({
    grantId: row.id,
    userId: row.user_id,
    organizationId: row.organization_id,
    access: row.access,
    resource: row.resource,
  });
}

/** What a sealed connector item is for: each has its own seal context. */
export type ConnectorSealPurpose =
  "upload-address" | "action-address" | "download-job" | "download-result";

const sealContext = (purpose: ConnectorSealPurpose, grantId: string): string =>
  `oculus/connector-${purpose}/v1/${grantId}`;

/**
 * Seals something the connector hands out or keeps outside the database
 * (T-128d: an upload address, a queued download and its result) under the
 * server's key, bound to its purpose and to the connection (`grantId`, as
 * the seal's additional data): it can't be read, changed, made without the
 * key, used for another purpose or with another connection. Base64url.
 */
export function sealForConnection(
  keyring: SecretKeyring,
  purpose: ConnectorSealPurpose,
  grantId: string,
  body: Uint8Array,
): string {
  return sealSecret(keyring, body, sealContext(purpose, grantId)).toString("base64url");
}

/** What `sealForConnection` sealed, or `undefined` for anything not sealed by us for this purpose and connection. */
export function openForConnection(
  keyring: SecretKeyring,
  purpose: ConnectorSealPurpose,
  grantId: string,
  sealed: string,
): Buffer | undefined {
  return openSecret(keyring, Buffer.from(sealed, "base64url"), sealContext(purpose, grantId));
}

/** Ends the grant a token belongs to (RFC 7009 revocation), for the app it was given to. */
export async function revokeConnectorToken(
  db: Queryable,
  revoke: { readonly token: unknown; readonly clientId: unknown },
): Promise<void> {
  if (typeof revoke.clientId !== "string" || !UUID.test(revoke.clientId)) return;
  const access = connectorTokenHash("access", revoke.token);
  const refresh = connectorTokenHash("refresh", revoke.token);
  if (access === undefined && refresh === undefined) return;
  await db.execute(sql`
    UPDATE public.connector_grants SET ended_at = clock_timestamp()
    WHERE client_id = ${revoke.clientId}::uuid AND ended_at IS NULL
      AND (access_hash = ${access ?? null} OR refresh_hash = ${refresh ?? null})`);
}

export interface ConnectorGrantView {
  readonly id: string;
  readonly userId: string;
  readonly displayName: string;
  readonly clientName: string;
  readonly access: ConnectorAccess;
  readonly createdAt: string;
  readonly lastUsedAt: string | null;
  readonly endedAt: string | null;
}

/**
 * The organization's connections, newest first: one person's (`userId`)
 * or everyone's. Ended ones are listed until the cleanup deletes them.
 */
export async function listConnectorGrants(
  db: Queryable,
  organizationId: OrganizationId,
  userId?: UserId,
): Promise<readonly ConnectorGrantView[]> {
  if (!isOrganizationId(organizationId)) return [];
  if (userId !== undefined && !isUserId(userId)) return [];
  const rows = await db.rows<{
    id: string;
    user_id: string;
    display_name: string;
    name: string;
    access: ConnectorAccess;
    created_at: string;
    last_used_at: string | null;
    ended_at: string | null;
  }>(sql`
    SELECT g.id::text AS id, g.user_id::text AS user_id, u.display_name, c.name, g.access,
      ${CREATED} AS created_at, ${LAST_USED} AS last_used_at, ${ENDED} AS ended_at
    FROM public.connector_grants g
    JOIN public.connector_clients c ON c.id = g.client_id
    JOIN public.users u ON u.id = g.user_id
    WHERE g.organization_id = ${organizationId}::uuid
      AND (${userId ?? null}::uuid IS NULL OR g.user_id = ${userId ?? null}::uuid)
    ORDER BY ${ENDED_AT} IS NOT NULL, g.created_at DESC
    LIMIT 200`);
  return rows.map((r) =>
    Object.freeze({
      id: r.id,
      userId: r.user_id,
      displayName: r.display_name,
      clientName: r.name,
      access: r.access,
      createdAt: r.created_at,
      lastUsedAt: r.last_used_at,
      endedAt: r.ended_at,
    }),
  );
}

/**
 * Disconnects a grant in the organization (only `onlyUserId`'s when given);
 * true when one was live.
 */
export async function endConnectorGrant(
  db: Queryable,
  organizationId: OrganizationId,
  grantId: unknown,
  endedBy: UserId,
  onlyUserId?: UserId,
): Promise<boolean> {
  if (typeof grantId !== "string" || !UUID.test(grantId) || !isOrganizationId(organizationId)) {
    return false;
  }
  const done = await db.execute(sql`
    UPDATE public.connector_grants SET ended_at = clock_timestamp(), ended_by = ${endedBy}::uuid
    WHERE id = ${grantId}::uuid AND organization_id = ${organizationId}::uuid
      AND ended_at IS NULL
      AND (${onlyUserId ?? null}::uuid IS NULL OR user_id = ${onlyUserId ?? null}::uuid)`);
  return done === 1;
}

/**
 * The cleanup (runCleanup): expired requests; grants ended or expired a
 * month ago; apps that never connected anyone after a day.
 */
export async function deleteOldConnectorRows(
  db: Queryable,
  batches: CleanupBatches = {},
): Promise<number> {
  // In batches (S-220, as S-170): the condition again outside the subquery.
  const expired = sql`r.expires_at < clock_timestamp()`;
  const requests = await deleteInBatches(
    db,
    (limit) => sql`
      DELETE FROM public.connector_requests r
      WHERE r.id IN (SELECT r.id FROM public.connector_requests r WHERE ${expired} LIMIT ${limit})
        AND ${expired}`,
    batches,
  );
  const ended = sql`coalesce(g.ended_at, g.refresh_expires_at)
      < clock_timestamp() - make_interval(secs => ${CONNECTOR_ENDED_KEPT_SECONDS})`;
  const grants = await deleteInBatches(
    db,
    (limit) => sql`
      DELETE FROM public.connector_grants g
      WHERE g.id IN (SELECT g.id FROM public.connector_grants g WHERE ${ended} LIMIT ${limit})
        AND ${ended}`,
    batches,
  );
  const unused = sql`c.created_at < clock_timestamp() - make_interval(secs => ${CONNECTOR_UNUSED_CLIENT_SECONDS})
      AND NOT EXISTS (SELECT 1 FROM public.connector_grants g WHERE g.client_id = c.id)
      AND NOT EXISTS (SELECT 1 FROM public.connector_requests r WHERE r.client_id = c.id)`;
  const clients = await deleteInBatches(
    db,
    (limit) => sql`
      DELETE FROM public.connector_clients c
      WHERE c.id IN (SELECT c.id FROM public.connector_clients c WHERE ${unused} LIMIT ${limit})
        AND ${unused}`,
    batches,
  );
  return requests + grants + clients;
}
