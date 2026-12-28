/**
 * The Claude connection in the database (T-107a, D-210; migration 0260):
 * the organization's settings with its sealed Anthropic API key, each
 * person's level, the change log of both, and the log of every action
 * Claude took.
 *
 * Nothing here checks who may call it: the service does (packages/service
 * `assistant.ts`). `readAssistantCap` is the one exception in spirit: it is
 * read by `loadAccess` (permissions.ts) for a request the service marked as
 * Claude's, so every permission check sees the person's access cut down to
 * their level (core's `capAccess`).
 *
 * **The key never leaves sealed form here except through
 * `openAssistantApiKey`,** which the agent calls just before a request to
 * Anthropic. Reads for screens return only its last four characters.
 */
import {
  isOrganizationId,
  isSiteId,
  isUserId,
  validateAssistantLevel,
  type AssistantLevel,
  type AssistantSettings,
  type OrganizationId,
  type SiteId,
  type UserId,
} from "@oculus/core";
import type { Queryable } from "./client.js";
import { openSecret, sealedUnderOldKey, sealSecret, type SecretKeyring } from "./secret-key.js";
import { sql } from "./sql.js";

/** What the writer role may do on this module's tables (part of `WRITER_PRIVILEGES`, roles.ts). */
export const ASSISTANT_TABLE_PRIVILEGES: Readonly<Record<string, readonly string[]>> =
  Object.freeze({
    assistant_settings: Object.freeze(["INSERT", "UPDATE"]),
    assistant_levels: Object.freeze(["INSERT", "UPDATE", "DELETE"]),
    assistant_events: Object.freeze(["INSERT"]),
    assistant_actions: Object.freeze(["INSERT"]),
    assistant_conversations: Object.freeze(["INSERT", "UPDATE", "DELETE"]),
  });

/**
 * The transaction-local setting that marks a request as Claude's (D-210):
 * the person's user ID, set by the service's transaction runner. db
 * `loadAccess` caps that person's access (only theirs: a check of someone
 * else's rights in the same request is not cut).
 */
export const ASSISTANT_SETTING = "oculus.assistant";
/**
 * How Claude's request came (T-128, D-240): `connector` for the Claude
 * connector (MCP), empty for the Claude panel. Decides which switch
 * `readAssistantCap` reads.
 */
export const ASSISTANT_VIA_SETTING = "oculus.assistant_via";

/** The settings as stored, without the key. */
export interface StoredAssistantSettings {
  readonly settings: AssistantSettings;
  /** Whether a key is stored, and its last four characters. */
  readonly key: { readonly hint: string; readonly setAt: string } | null;
  /** 0 before the first save. */
  readonly version: number;
  readonly changedBy: string | null;
  readonly changedAt: string | null;
}

const NEVER_SAVED: StoredAssistantSettings = Object.freeze({
  settings: Object.freeze({
    enabled: false,
    model: "claude-opus-5-5",
    confirm: "every_change",
    connector: false,
    serverLogs: false,
  }),
  key: null,
  version: 0,
  changedBy: null,
  changedAt: null,
});

interface SettingsRow {
  enabled: boolean;
  model: AssistantSettings["model"];
  confirm: AssistantSettings["confirm"];
  connector: boolean;
  server_logs: boolean;
  api_key_hint: string | null;
  api_key_set_at: string | null;
  version: number;
  changed_by: string;
  changed_at: string;
}

const KEY_SET_AT = sql`to_char(api_key_set_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;
const CHANGED_AT = sql`to_char(changed_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;
const LEVEL_CHANGED_AT = sql`to_char(l.changed_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;
const ACTION_AT = sql`to_char(a.at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;

/** The organization's settings, or the defaults (off) before the first save. */
export async function readAssistantSettings(
  db: Queryable,
  organizationId: OrganizationId,
  options: { readonly lock?: boolean } = {},
): Promise<StoredAssistantSettings> {
  if (!isOrganizationId(organizationId)) return NEVER_SAVED;
  const rows = await db.rows<SettingsRow>(
    options.lock === true
      ? sql`
          SELECT enabled, model, confirm, connector, server_logs, api_key_hint,
                 ${KEY_SET_AT} AS api_key_set_at, version,
                 changed_by::text AS changed_by, ${CHANGED_AT} AS changed_at
          FROM public.assistant_settings WHERE organization_id = ${organizationId}::uuid
          FOR UPDATE`
      : sql`
          SELECT enabled, model, confirm, connector, server_logs, api_key_hint,
                 ${KEY_SET_AT} AS api_key_set_at, version,
                 changed_by::text AS changed_by, ${CHANGED_AT} AS changed_at
          FROM public.assistant_settings WHERE organization_id = ${organizationId}::uuid`,
  );
  const row = rows[0];
  if (row === undefined) return NEVER_SAVED;
  return Object.freeze({
    settings: Object.freeze({
      enabled: row.enabled,
      model: row.model,
      confirm: row.confirm,
      connector: row.connector,
      serverLogs: row.server_logs,
    }),
    key:
      row.api_key_hint === null || row.api_key_set_at === null
        ? null
        : Object.freeze({ hint: row.api_key_hint, setAt: row.api_key_set_at }),
    version: row.version,
    changedBy: row.changed_by,
    changedAt: row.changed_at,
  });
}

/** The additional data a sealed key is bound to: it opens only for this organization. */
function keyContext(organizationId: OrganizationId): string {
  return `assistant api key:${organizationId}`;
}

export type AssistantWriteResult =
  | { readonly ok: true; readonly value: StoredAssistantSettings }
  | {
      readonly ok: false;
      readonly code: "version_conflict" | "key_required";
    };

/**
 * Saves the settings and, when `key` is given, replaces the key (`null`
 * removes it, which also turns the connection off), if the stored version
 * is `expectedVersion` (0 before the first save). Logs each change in
 * `assistant_events` (never the key). In the caller's transaction.
 */
export async function writeAssistantSettings(
  db: Queryable,
  organizationId: OrganizationId,
  settings: AssistantSettings,
  key:
    | { readonly value: string; readonly hint: string; readonly keyring: SecretKeyring }
    | null
    | undefined,
  expectedVersion: number,
  changedBy: UserId,
): Promise<AssistantWriteResult> {
  const current = await readAssistantSettings(db, organizationId, { lock: true });
  if (current.version !== expectedVersion) return { ok: false, code: "version_conflict" };
  const removing = key === null;
  const hasKey = key !== undefined && key !== null ? true : removing ? false : current.key !== null;
  // Removing the key turns the connection off; turning it on needs one.
  const enabled = settings.enabled && hasKey;
  if (settings.enabled && !hasKey && !removing) return { ok: false, code: "key_required" };
  const sealed =
    key === undefined || key === null
      ? undefined
      : sealSecret(key.keyring, new TextEncoder().encode(key.value), keyContext(organizationId));
  if (current.version === 0) {
    await db.execute(sql`
      INSERT INTO public.assistant_settings
        (organization_id, enabled, model, confirm, connector, server_logs, api_key_sealed, api_key_hint,
         api_key_set_at, version, changed_by)
      VALUES (${organizationId}::uuid, ${enabled}, ${settings.model}, ${settings.confirm},
              ${settings.connector}, ${settings.serverLogs},
              ${sealed ?? null}, ${key?.hint ?? null},
              CASE WHEN ${sealed !== undefined} THEN clock_timestamp() END, 1, ${changedBy}::uuid)`);
  } else if (key === undefined) {
    await db.execute(sql`
      UPDATE public.assistant_settings
      SET enabled = ${enabled}, model = ${settings.model}, confirm = ${settings.confirm},
          connector = ${settings.connector}, server_logs = ${settings.serverLogs}, version = version + 1, changed_by = ${changedBy}::uuid, changed_at = clock_timestamp()
      WHERE organization_id = ${organizationId}::uuid`);
  } else {
    await db.execute(sql`
      UPDATE public.assistant_settings
      SET enabled = ${enabled}, model = ${settings.model}, confirm = ${settings.confirm},
          connector = ${settings.connector}, server_logs = ${settings.serverLogs}, api_key_sealed = ${sealed ?? null}, api_key_hint = ${key?.hint ?? null},
          api_key_set_at = CASE WHEN ${sealed !== undefined} THEN clock_timestamp() END,
          version = version + 1, changed_by = ${changedBy}::uuid, changed_at = clock_timestamp()
      WHERE organization_id = ${organizationId}::uuid`);
  }
  const after = {
    enabled,
    model: settings.model,
    confirm: settings.confirm,
    connector: settings.connector,
    serverLogs: settings.serverLogs,
  };
  const before = current.settings;
  if (
    current.version === 0 ||
    before.enabled !== after.enabled ||
    before.model !== after.model ||
    before.confirm !== after.confirm ||
    before.connector !== after.connector ||
    before.serverLogs !== after.serverLogs
  ) {
    await logEvent(db, organizationId, "settings", null, after, changedBy);
  }
  if (key !== undefined) {
    await logEvent(
      db,
      organizationId,
      key === null ? "key_removed" : "key_set",
      null,
      key === null ? {} : { hint: key.hint },
      changedBy,
    );
  }
  return { ok: true, value: await readAssistantSettings(db, organizationId) };
}

async function logEvent(
  db: Queryable,
  organizationId: OrganizationId,
  kind: "settings" | "key_set" | "key_removed" | "level",
  subject: UserId | null,
  after: unknown,
  changedBy: UserId,
): Promise<void> {
  await db.execute(sql`
    INSERT INTO public.assistant_events (organization_id, kind, subject_id, after, changed_by)
    VALUES (${organizationId}::uuid, ${kind}, ${subject}::uuid, ${JSON.stringify(after)}::jsonb,
            ${changedBy}::uuid)`);
}

/**
 * The organization's API key in the clear, for a request to Anthropic, or
 * `undefined` when the connection is off, no key is stored, or the key
 * can't be opened with the keyring (a key sealed under a key no longer
 * given). Call it only right before the request; never log what it gives.
 */
export async function openAssistantApiKey(
  db: Queryable,
  organizationId: OrganizationId,
  keyring: SecretKeyring,
): Promise<string | undefined> {
  if (!isOrganizationId(organizationId)) return undefined;
  const [row] = await db.rows<{ sealed: Buffer | null; enabled: boolean }>(sql`
    SELECT api_key_sealed AS sealed, enabled FROM public.assistant_settings
    WHERE organization_id = ${organizationId}::uuid`);
  if (row?.sealed === null || row?.sealed === undefined || !row.enabled) return undefined;
  try {
    const opened = openSecret(keyring, row.sealed, keyContext(organizationId));
    return opened === undefined ? undefined : new TextDecoder().decode(opened);
  } catch {
    return undefined;
  }
}

// ---------------------------------------------------------------------------
// Levels

interface LevelRow {
  reach: "sites" | "system";
  site_ids: string[];
  abilities: string[];
}

function levelFrom(row: LevelRow | undefined): AssistantLevel {
  if (row === undefined) return Object.freeze({ reach: "none" });
  // Checked again on the way out: a row changed by hand into something the
  // rules don't know is no level at all.
  const checked = validateAssistantLevel(
    row.reach === "system"
      ? { reach: "system" }
      : { reach: "sites", sites: row.site_ids, abilities: row.abilities },
  );
  return checked.ok ? checked.value : Object.freeze({ reach: "none" });
}

/** One person's level in the organization (`none` when there is none). */
export async function readAssistantLevel(
  db: Queryable,
  organizationId: OrganizationId,
  userId: UserId,
): Promise<AssistantLevel> {
  if (!isOrganizationId(organizationId) || !isUserId(userId)) return { reach: "none" };
  const [row] = await db.rows<LevelRow>(sql`
    SELECT reach, site_ids::text[] AS site_ids, abilities FROM public.assistant_levels
    WHERE organization_id = ${organizationId}::uuid AND user_id = ${userId}::uuid`);
  return levelFrom(row);
}

/** One person's level as listed for System settings. */
export interface ListedAssistantLevel {
  readonly userId: string;
  readonly displayName: string;
  readonly email: string;
  readonly systemManager: boolean;
  readonly level: AssistantLevel;
  readonly changedAt: string | null;
}

/**
 * Every member of the organization (and every active system manager), with
 * their level, by name. At most `limit` (default 1,000).
 */
export async function listAssistantLevels(
  db: Queryable,
  organizationId: OrganizationId,
  limit = 1000,
): Promise<readonly ListedAssistantLevel[]> {
  if (!isOrganizationId(organizationId)) return [];
  const rows = await db.rows<
    LevelRow & {
      user_id: string;
      display_name: string;
      email: string;
      system_admin: boolean;
      changed_at: string | null;
      has_level: boolean;
    }
  >(sql`
    SELECT u.id::text AS user_id, u.display_name, u.email, u.system_admin,
           l.reach IS NOT NULL AS has_level, coalesce(l.reach, 'system') AS reach,
           coalesce(l.site_ids::text[], '{}') AS site_ids, coalesce(l.abilities, '{}') AS abilities,
           ${LEVEL_CHANGED_AT} AS changed_at
    FROM public.users u
    LEFT JOIN public.assistant_levels l
      ON l.organization_id = ${organizationId}::uuid AND l.user_id = u.id
    WHERE u.disabled_at IS NULL
      AND (u.system_admin OR EXISTS (
        SELECT 1 FROM public.organization_members m
        WHERE m.organization_id = ${organizationId}::uuid AND m.user_id = u.id))
    ORDER BY lower(u.display_name), u.id
    LIMIT ${Math.max(1, Math.min(limit, 5000))}`);
  return rows.map((r) =>
    Object.freeze({
      userId: r.user_id,
      displayName: r.display_name,
      email: r.email,
      systemManager: r.system_admin,
      level: r.has_level ? levelFrom(r) : Object.freeze({ reach: "none" as const }),
      changedAt: r.changed_at,
    }),
  );
}

/**
 * Sets a person's level (already checked by core), or removes it for
 * `none`, and logs the change. `unknown_person` unless they are an active
 * member of the organization or a system manager; `unknown_site` for a
 * level naming a site that isn't the organization's.
 */
export async function writeAssistantLevel(
  db: Queryable,
  organizationId: OrganizationId,
  userId: UserId,
  level: AssistantLevel,
  changedBy: UserId,
): Promise<
  | { readonly ok: true; readonly value: AssistantLevel }
  | { readonly ok: false; readonly code: "unknown_person" | "unknown_site" }
> {
  const [person] = await db.rows<{ ok: boolean }>(sql`
    SELECT u.disabled_at IS NULL AND (u.system_admin OR EXISTS (
             SELECT 1 FROM public.organization_members m
             WHERE m.organization_id = ${organizationId}::uuid AND m.user_id = u.id)) AS ok
    FROM public.users u WHERE u.id = ${userId}::uuid
    FOR SHARE`);
  if (person?.ok !== true) return { ok: false, code: "unknown_person" };
  if (level.reach === "sites") {
    const known = await organizationSites(db, organizationId);
    if (level.sites.some((s) => !known.has(s))) return { ok: false, code: "unknown_site" };
  }
  if (level.reach === "none") {
    await db.execute(sql`
      DELETE FROM public.assistant_levels
      WHERE organization_id = ${organizationId}::uuid AND user_id = ${userId}::uuid`);
  } else {
    const sites = level.reach === "sites" ? level.sites : [];
    const abilities = level.reach === "sites" ? level.abilities : [];
    await db.execute(sql`
      INSERT INTO public.assistant_levels
        (organization_id, user_id, reach, site_ids, abilities, changed_by)
      VALUES (${organizationId}::uuid, ${userId}::uuid, ${level.reach}, ${sites}::uuid[],
              ${abilities}::text[], ${changedBy}::uuid)
      ON CONFLICT (organization_id, user_id) DO UPDATE
      SET reach = EXCLUDED.reach, site_ids = EXCLUDED.site_ids, abilities = EXCLUDED.abilities,
          changed_by = EXCLUDED.changed_by, changed_at = clock_timestamp()`);
  }
  await logEvent(db, organizationId, "level", userId, level, changedBy);
  return { ok: true, value: level };
}

/** The organization's site IDs. */
export async function organizationSites(
  db: Queryable,
  organizationId: OrganizationId,
): Promise<ReadonlySet<SiteId>> {
  const rows = await db.rows<{ id: string }>(sql`
    SELECT id::text AS id FROM public.sites WHERE organization_id = ${organizationId}::uuid`);
  return new Set(rows.map((r) => r.id).filter(isSiteId));
}

/**
 * For db `loadAccess`: when the transaction is marked as Claude's for
 * `userId` (`oculus.assistant`), the level to cap their access to (`none`
 * when the connection is off or they have no level) and the organization's
 * sites; otherwise `undefined` (not Claude's request, or not this person).
 */
export async function readAssistantCap(
  db: Queryable,
  organizationId: OrganizationId,
  userId: UserId,
): Promise<{ readonly level: AssistantLevel; readonly sites: ReadonlySet<SiteId> } | undefined> {
  const [mark] = await db.rows<{ who: string | null }>(sql`
    SELECT nullif(pg_catalog.current_setting(${ASSISTANT_SETTING}, true), '') AS who`);
  const who = mark?.who ?? null;
  if (who === null) return undefined;
  // Marked, but for someone else (a check of another person's rights): not cut.
  // A mark that isn't a user ID cuts to nothing, never to more.
  if (isUserId(who) && who !== userId) return undefined;
  if (!isUserId(who)) return { level: { reach: "none" }, sites: new Set() };
  // Which way Claude came (T-128, D-240): the connector has its own switch.
  const [via] = await db.rows<{ via: string | null }>(sql`
    SELECT nullif(pg_catalog.current_setting(${ASSISTANT_VIA_SETTING}, true), '') AS via`);
  const [on] = await db.rows<{ enabled: boolean; connector: boolean }>(sql`
    SELECT enabled, connector FROM public.assistant_settings
    WHERE organization_id = ${organizationId}::uuid`);
  const open = via?.via === "connector" ? on?.connector === true : on?.enabled === true;
  if (!open) return { level: { reach: "none" }, sites: new Set() };
  return {
    level: await readAssistantLevel(db, organizationId, userId),
    sites: await organizationSites(db, organizationId),
  };
}

// ---------------------------------------------------------------------------
// The action log

/**
 * `value` as JSON text that `jsonb` and Anthropic's API take: what Claude
 * writes, and a text cut short, can hold a NUL or half a surrogate pair, in
 * a value or a key, and either refuses the whole of it (S-1410, S-1500).
 * Each is replaced.
 */
export function storableJson(value: unknown): string {
  return JSON.stringify(value).replace(/\\\\|\\u(?:0000|d[89a-f][0-9a-f]{2})/g, (escape) =>
    // An escaped backslash is matched only so that what follows it isn't.
    escape === "\\\\" ? escape : "\ufffd",
  );
}

/** One action Claude took, as logged. */
export interface AssistantAction {
  readonly id: string;
  readonly userId: string;
  readonly displayName: string;
  readonly conversationId: string | null;
  readonly tool: string;
  readonly summary: unknown;
  readonly confirmed: boolean | null;
  readonly outcome: string;
  readonly at: string;
}

/** Logs one tool call. `outcome`: `ok`, `error` or a refusal's fixed code. */
export async function logAssistantAction(
  db: Queryable,
  entry: {
    readonly organizationId: OrganizationId;
    readonly userId: UserId;
    readonly conversationId: string | null;
    readonly tool: string;
    readonly summary: unknown;
    readonly confirmed: boolean | null;
    readonly outcome: string;
  },
): Promise<void> {
  const outcome = /^[a-z][a-z0-9_]{0,63}$/.test(entry.outcome) ? entry.outcome : "error";
  // No action goes unlogged for a character `jsonb` refuses (S-1410).
  let summary = storableJson(entry.summary ?? {});
  if (summary.length > 4000) summary = JSON.stringify({ truncated: true });
  await db.execute(sql`
    INSERT INTO public.assistant_actions
      (organization_id, user_id, conversation_id, tool, summary, confirmed, outcome)
    VALUES (${entry.organizationId}::uuid, ${entry.userId}::uuid, ${entry.conversationId}::uuid,
            ${entry.tool}, ${summary}::jsonb, ${entry.confirmed}, ${outcome})`);
}

/**
 * One page of the action log, newest first: everyone's (`userId`
 * undefined) or one person's. `before`: the `next` of the previous page.
 */
export async function listAssistantActions(
  db: Queryable,
  organizationId: OrganizationId,
  options: { readonly userId?: UserId; readonly before?: string; readonly limit?: number } = {},
): Promise<{ readonly actions: readonly AssistantAction[]; readonly next: string | null }> {
  const limit = Math.max(1, Math.min(options.limit ?? 50, 200));
  const before = options.before === undefined ? null : decodeCursor(options.before);
  const rows = await db.rows<{
    id: string;
    user_id: string;
    display_name: string;
    conversation_id: string | null;
    tool: string;
    summary: unknown;
    confirmed: boolean | null;
    outcome: string;
    at: string;
    at_raw: string;
  }>(sql`
    SELECT a.id::text AS id, a.user_id::text AS user_id, u.display_name,
           a.conversation_id::text AS conversation_id, a.tool, a.summary, a.confirmed, a.outcome,
           ${ACTION_AT} AS at, a.at::text AS at_raw
    FROM public.assistant_actions a JOIN public.users u ON u.id = a.user_id
    WHERE a.organization_id = ${organizationId}::uuid
      AND (${options.userId ?? null}::uuid IS NULL OR a.user_id = ${options.userId ?? null}::uuid)
      AND (${before?.at ?? null}::timestamptz IS NULL
           OR (a.at, a.id) < (${before?.at ?? null}::timestamptz, ${before?.id ?? null}::uuid))
    ORDER BY a.at DESC, a.id DESC
    LIMIT ${limit + 1}`);
  const page = rows.slice(0, limit);
  const last = page[page.length - 1];
  return {
    actions: page.map((r) =>
      Object.freeze({
        id: r.id,
        userId: r.user_id,
        displayName: r.display_name,
        conversationId: r.conversation_id,
        tool: r.tool,
        summary: r.summary,
        confirmed: r.confirmed,
        outcome: r.outcome,
        at: r.at,
      }),
    ),
    next:
      rows.length > limit && last !== undefined
        ? Buffer.from(JSON.stringify({ at: last.at_raw, id: last.id })).toString("base64url")
        : null,
  };
}

function decodeCursor(text: string): { at: string; id: string } | null {
  try {
    const value: unknown = JSON.parse(Buffer.from(text, "base64url").toString("utf8"));
    if (
      typeof value === "object" &&
      value !== null &&
      typeof (value as { at?: unknown }).at === "string" &&
      typeof (value as { id?: unknown }).id === "string" &&
      isUserId((value as { id: string }).id) &&
      /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(\.\d{1,6})?[+-]\d{2}(:\d{2}){0,2}$/.test(
        (value as { at: string }).at,
      )
    ) {
      return value as { at: string; id: string };
    }
  } catch {
    // An unreadable cursor starts from the top.
  }
  return null;
}

// ---------------------------------------------------------------------------
// Conversations (T-107b, D-211; migration 0261). Each is its person's alone:
// every read and write here names the organization and the person.

/** One conversation as stored. */
export interface StoredConversation {
  readonly id: string;
  readonly title: string;
  /** The Messages API turns, as sent to Anthropic. */
  readonly messages: readonly unknown[];
  /** The changes waiting for the person's Confirm, or null. */
  readonly pending: unknown;
  readonly version: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

/** A conversation in a list: no messages. */
export interface ListedConversation {
  readonly id: string;
  readonly title: string;
  readonly waiting: boolean;
  readonly updatedAt: string;
}

const CONV_CREATED = sql`to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;
const CONV_UPDATED = sql`to_char(updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;

/** The most conversations one person keeps; the oldest go when a new one passes it. */
export const MAX_CONVERSATIONS_PER_PERSON = 200;

export async function createConversation(
  db: Queryable,
  organizationId: OrganizationId,
  userId: UserId,
  title: string,
): Promise<StoredConversation> {
  const [row] = await db.rows<{ id: string }>(sql`
    INSERT INTO public.assistant_conversations (organization_id, user_id, title)
    VALUES (${organizationId}::uuid, ${userId}::uuid, ${title})
    RETURNING id::text AS id`);
  if (row === undefined) throw new Error("conversation not made");
  // Keep each person's list bounded: the oldest beyond the limit go.
  await db.execute(sql`
    DELETE FROM public.assistant_conversations
    WHERE organization_id = ${organizationId}::uuid AND user_id = ${userId}::uuid
      AND id IN (
        SELECT id FROM public.assistant_conversations
        WHERE organization_id = ${organizationId}::uuid AND user_id = ${userId}::uuid
        ORDER BY updated_at DESC, id DESC OFFSET ${MAX_CONVERSATIONS_PER_PERSON})`);
  const made = await readConversation(db, organizationId, userId, row.id);
  if (made === undefined) throw new Error("conversation not made");
  return made;
}

/** One of the person's conversations, locked for update with `lock`; `undefined` if not theirs. */
export async function readConversation(
  db: Queryable,
  organizationId: OrganizationId,
  userId: UserId,
  conversationId: string,
  options: { readonly lock?: boolean } = {},
): Promise<StoredConversation | undefined> {
  if (!isUserId(conversationId)) return undefined;
  const query = sql`
    SELECT id::text AS id, title, messages, pending, version,
           ${CONV_CREATED} AS created_at, ${CONV_UPDATED} AS updated_at
    FROM public.assistant_conversations
    WHERE organization_id = ${organizationId}::uuid AND user_id = ${userId}::uuid
      AND id = ${conversationId}::uuid`;
  const [row] = await db.rows<{
    id: string;
    title: string;
    messages: unknown[];
    pending: unknown;
    version: number;
    created_at: string;
    updated_at: string;
  }>(options.lock === true ? sql`${query} FOR UPDATE` : query);
  if (row === undefined) return undefined;
  return Object.freeze({
    id: row.id,
    title: row.title,
    messages: Object.freeze(row.messages),
    pending: row.pending,
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  });
}

/** The person's conversations, most recent first (at most 200). */
export async function listConversations(
  db: Queryable,
  organizationId: OrganizationId,
  userId: UserId,
): Promise<readonly ListedConversation[]> {
  const rows = await db.rows<{
    id: string;
    title: string;
    waiting: boolean;
    updated_at: string;
  }>(sql`
    SELECT id::text AS id, title, pending IS NOT NULL AS waiting, ${CONV_UPDATED} AS updated_at
    FROM public.assistant_conversations
    WHERE organization_id = ${organizationId}::uuid AND user_id = ${userId}::uuid
    ORDER BY updated_at DESC, id DESC
    LIMIT ${MAX_CONVERSATIONS_PER_PERSON}`);
  return rows.map((r) =>
    Object.freeze({ id: r.id, title: r.title, waiting: r.waiting, updatedAt: r.updated_at }),
  );
}

/**
 * Replaces a conversation's messages and pending changes if it is at
 * `expectedVersion`; `false` when someone (another tab) moved it first.
 */
export async function saveConversation(
  db: Queryable,
  organizationId: OrganizationId,
  userId: UserId,
  conversationId: string,
  expectedVersion: number,
  next: { readonly messages: readonly unknown[]; readonly pending: unknown },
): Promise<boolean> {
  const done = await db.rows<{ id: string }>(sql`
    UPDATE public.assistant_conversations
    SET messages = ${storableJson(next.messages)}::jsonb,
        pending = ${next.pending === null || next.pending === undefined ? null : storableJson(next.pending)}::jsonb,
        version = version + 1, updated_at = clock_timestamp()
    WHERE organization_id = ${organizationId}::uuid AND user_id = ${userId}::uuid
      AND id = ${conversationId}::uuid AND version = ${expectedVersion}
    RETURNING id::text AS id`);
  return done.length === 1;
}

/** Deletes one of the person's conversations; `false` if it wasn't theirs. */
export async function deleteConversation(
  db: Queryable,
  organizationId: OrganizationId,
  userId: UserId,
  conversationId: string,
): Promise<boolean> {
  if (!isUserId(conversationId)) return false;
  const done = await db.rows<{ id: string }>(sql`
    DELETE FROM public.assistant_conversations
    WHERE organization_id = ${organizationId}::uuid AND user_id = ${userId}::uuid
      AND id = ${conversationId}::uuid
    RETURNING id::text AS id`);
  return done.length === 1;
}

// ---------------------------------------------------------------------------
// Changing the server's secret key (S-142, D-210): `npm run reseal-secrets`
// seals each organization's Claude key again under the current key, as it
// does two-step sign-in secrets.

/**
 * Seals every stored Claude API key that is under an old key again under
 * the current one (each bound to its organization). `unreadable`: keys no
 * given key opens, which a system manager must paste again.
 */
export async function resealAssistantKeys(
  db: Queryable,
  keys: SecretKeyring,
): Promise<{ readonly resealed: number; readonly unreadable: number }> {
  const [table] = await db.rows<{ present: boolean }>(
    sql`SELECT to_regclass('public.assistant_settings') IS NOT NULL AS present`,
  );
  if (table?.present !== true) return { resealed: 0, unreadable: 0 };
  const rows = await db.rows<{ organization_id: OrganizationId; sealed: Buffer }>(sql`
    SELECT organization_id::text AS organization_id, api_key_sealed AS sealed
    FROM public.assistant_settings WHERE api_key_sealed IS NOT NULL ORDER BY organization_id`);
  let resealed = 0;
  let unreadable = 0;
  for (const row of rows) {
    if (!sealedUnderOldKey(keys, row.sealed)) continue;
    const context = keyContext(row.organization_id);
    const key = openSecret(keys, row.sealed, context);
    if (key === undefined) {
      unreadable += 1;
      continue;
    }
    try {
      // Only if nobody replaced it meanwhile; the hint and time stay (same key).
      resealed += await db.execute(sql`
        UPDATE public.assistant_settings SET api_key_sealed = ${sealSecret(keys, key, context)}
        WHERE organization_id = ${row.organization_id}::uuid AND api_key_sealed = ${row.sealed}`);
    } finally {
      key.fill(0);
    }
  }
  return { resealed, unreadable };
}

/** How many stored Claude keys each secret key (by its public fingerprint, hex) sealed. */
export async function assistantKeyUse(db: Queryable): Promise<ReadonlyMap<string, number>> {
  const [table] = await db.rows<{ present: boolean }>(
    sql`SELECT to_regclass('public.assistant_settings') IS NOT NULL AS present`,
  );
  const use = new Map<string, number>();
  if (table?.present !== true) return use;
  const rows = await db.rows<{ id: string; n: number }>(sql`
    SELECT encode(substring(api_key_sealed FROM 2 FOR 8), 'hex') AS id, count(*)::int AS n
    FROM public.assistant_settings WHERE api_key_sealed IS NOT NULL GROUP BY 1 ORDER BY 1`);
  for (const r of rows) use.set(r.id, r.n);
  return use;
}
