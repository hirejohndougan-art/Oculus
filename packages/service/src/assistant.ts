/**
 * The Claude connection's settings, levels and action log, through the
 * service (T-107a, D-210).
 *
 * - **System managers only** read and change the settings (the switch, the
 *   model, when Claude asks first, the key) and everyone's levels, and read
 *   everyone's actions. Each person reads what their own Claude may do
 *   (`myAssistant`) and their own actions.
 * - **Never through Claude:** a request marked as Claude's (the context's
 *   `assistant`, which the transaction runner puts in `oculus.assistant`)
 *   is refused by every operation here that changes something, whatever
 *   the level, so Claude can't widen its own reach, change the key or turn
 *   itself on. Logging its own actions is the one write it makes here.
 * - **The key** is taken only as a whole string, checked for its shape,
 *   sealed in the same transaction (db `writeAssistantSettings`) and never
 *   returned: reads give its last four characters and when it was set.
 */
import {
  apiKeyHint,
  issue,
  isUserId,
  permits,
  validateAssistantApiKey,
  validateAssistantLevel,
  validateAssistantSettings,
  type AssistantLevel,
  type AssistantSettings,
  type OrganizationId,
  type UserId,
} from "@oculus/core";
import {
  ASSISTANT_SETTING,
  listAssistantActions,
  listAssistantLevels,
  listConnectorGrants,
  endConnectorGrant,
  type ConnectorGrantView,
  logAssistantAction,
  readAssistantLevel,
  readAssistantSettings,
  writeAssistantLevel,
  writeAssistantSettings,
  createConversation,
  deleteConversation,
  listConversations,
  readConversation,
  saveConversation,
  sql,
  type ListedConversation,
  type StoredConversation,
  type AssistantAction,
  type ListedAssistantLevel,
  type Queryable,
  type SecretKeyring,
  type StoredAssistantSettings,
} from "@oculus/db";
import { actorUser, notPermitted, readAccess } from "./access.js";
import { hasOnly, own, type Runner } from "./admin.js";
import type { ServiceContext, ServiceResult } from "./service.js";

/** What a person's own Claude may do, for the admin's Claude panel. */
export interface MyAssistant {
  /** The organization's switch. */
  readonly enabled: boolean;
  /** The person's level; `none` hides the panel. */
  readonly level: AssistantLevel;
  readonly model: AssistantSettings["model"];
  readonly confirm: AssistantSettings["confirm"];
  /** The organization's connector switch (T-128, D-240). */
  readonly connector: boolean;
}

export interface AssistantOperations {
  /** The settings without the key (its last four characters only); system managers. */
  readAssistantSettings(context: ServiceContext): Promise<ServiceResult<StoredAssistantSettings>>;
  /**
   * Saves `{ settings, apiKey? }`: `settings` as core's
   * `validateAssistantSettings` takes them; `apiKey` a new key (a string),
   * `null` to remove the key (which also turns Claude off), or left out to
   * keep it. `expectedVersion`: the version read, 0 before the first save.
   * System managers, never through Claude. Turning it on needs a key.
   */
  changeAssistantSettings(
    context: ServiceContext,
    input: unknown,
    options: unknown,
    keyring: SecretKeyring,
  ): Promise<ServiceResult<StoredAssistantSettings>>;
  /** Every member and system manager with their level; system managers. */
  listAssistantLevels(
    context: ServiceContext,
  ): Promise<ServiceResult<readonly ListedAssistantLevel[]>>;
  /** Sets one person's level (`{ reach: "none" }` removes it); system managers, never through Claude. */
  setAssistantLevel(
    context: ServiceContext,
    userId: unknown,
    level: unknown,
  ): Promise<ServiceResult<AssistantLevel>>;
  /**
   * The Claude connector's connections (T-128, D-240): the person's own,
   * or with `{ everyone: true }` everyone's (system managers). Never
   * through Claude.
   */
  listConnections(
    context: ServiceContext,
    options?: unknown,
  ): Promise<ServiceResult<readonly ConnectorGrantView[]>>;
  /** Disconnects one: the person's own, or anyone's for a system manager. Never through Claude. */
  endConnection(context: ServiceContext, grantId: unknown): Promise<ServiceResult<null>>;
  /** The person's own Claude: the switch, their level, the model and when it asks first. */
  myAssistant(context: ServiceContext): Promise<ServiceResult<MyAssistant>>;
  /**
   * A page of the action log, newest first. System managers read
   * everyone's (or one person's with `userId`); anyone else only their own.
   */
  listAssistantActions(
    context: ServiceContext,
    options?: unknown,
  ): Promise<
    ServiceResult<{ readonly actions: readonly AssistantAction[]; readonly next: string | null }>
  >;
  /** Logs one tool call Claude made for the context's person (the agent, T-107b). */
  logAssistantAction(
    context: ServiceContext,
    entry: {
      readonly conversationId: string | null;
      readonly tool: string;
      readonly summary: unknown;
      readonly confirmed: boolean | null;
      readonly outcome: string;
    },
  ): Promise<ServiceResult<null>>;
  /** Starts one of the person's own conversations (never through Claude). */
  startConversation(
    context: ServiceContext,
    title: unknown,
  ): Promise<ServiceResult<StoredConversation>>;
  /** The person's own conversations, most recent first. */
  listConversations(context: ServiceContext): Promise<ServiceResult<readonly ListedConversation[]>>;
  /** One of the person's own conversations; anyone else's is `unknown_conversation`. */
  readConversation(
    context: ServiceContext,
    conversationId: unknown,
  ): Promise<ServiceResult<StoredConversation>>;
  /**
   * Replaces a conversation's turns and waiting changes (the agent, T-107b),
   * if it is still at `expectedVersion` (`conversation_busy` otherwise).
   */
  saveConversation(
    context: ServiceContext,
    conversationId: unknown,
    expectedVersion: number,
    next: { readonly messages: readonly unknown[]; readonly pending: unknown },
  ): Promise<ServiceResult<StoredConversation>>;
  /** Deletes one of the person's own conversations. */
  deleteConversation(
    context: ServiceContext,
    conversationId: unknown,
  ): Promise<ServiceResult<null>>;
}

function refusal<T>(path: (string | number)[], code: string, message: string): ServiceResult<T> {
  return { ok: false, issues: [issue(path, code, message)] };
}

/** Whether this transaction is Claude's (the runner's `oculus.assistant`). */
export async function isAssistantRequest(tx: Queryable): Promise<boolean> {
  const [row] = await tx.rows<{ who: string | null }>(sql`
    SELECT nullif(pg_catalog.current_setting(${ASSISTANT_SETTING}, true), '') AS who`);
  return (row?.who ?? null) !== null;
}

const NOT_THROUGH_CLAUDE =
  "Claude can't change its own settings or anyone's level. A system manager does that in System settings.";

export function assistantOperations(run: Runner): AssistantOperations {
  /** A system manager's own request (never Claude's), or a refusal. */
  async function systemManagerItself(
    tx: Queryable,
    who: { organizationId: OrganizationId; actor: string },
    changing: boolean,
  ): Promise<ServiceResult<UserId>> {
    if (changing && (await isAssistantRequest(tx))) {
      return refusal([], "not_through_assistant", NOT_THROUGH_CLAUDE);
    }
    const access = await readAccess(tx, who.organizationId, who.actor);
    if (!access.ok) return access;
    if (!permits(access.value, "system.settings", { on: "organization" })) return notPermitted();
    return { ok: true, value: access.userId };
  }

  const noConversation = <T>(): ServiceResult<T> =>
    refusal(["conversationId"], "unknown_conversation", "You have no such conversation.");

  /** The person themself: an active account with a role or system manager rights. */
  async function person(
    tx: Queryable,
    who: { organizationId: OrganizationId; actor: string },
  ): Promise<ServiceResult<UserId>> {
    const userId = actorUser(who.actor);
    if (userId === undefined) return notPermitted();
    const [row] = await tx.rows<{ ok: boolean }>(sql`
      SELECT disabled_at IS NULL AS ok FROM public.users WHERE id = ${userId}::uuid`);
    if (row?.ok !== true) return notPermitted();
    return { ok: true, value: userId };
  }

  return {
    async startConversation(context, title) {
      return run("startConversation", context, async (tx, who) => {
        if (await isAssistantRequest(tx)) {
          return refusal([], "not_through_assistant", NOT_THROUGH_CLAUDE);
        }
        const me = await person(tx, who);
        if (!me.ok) return me;
        const text =
          typeof title === "string"
            ? title
                .replace(/[\p{Cc}]+/gu, " ")
                .trim()
                .slice(0, 200)
            : "";
        return {
          ok: true,
          value: await createConversation(
            tx,
            who.organizationId,
            me.value,
            text || "New conversation",
          ),
        };
      });
    },

    async listConversations(context) {
      return run("listConversations", context, async (tx, who) => {
        const me = await person(tx, who);
        if (!me.ok) return me;
        return { ok: true, value: await listConversations(tx, who.organizationId, me.value) };
      });
    },

    async readConversation(context, conversationId) {
      return run("readConversation", context, async (tx, who) => {
        const me = await person(tx, who);
        if (!me.ok) return me;
        if (typeof conversationId !== "string") return noConversation();
        const found = await readConversation(tx, who.organizationId, me.value, conversationId);
        return found === undefined ? noConversation() : { ok: true, value: found };
      });
    },

    async saveConversation(context, conversationId, expectedVersion, next) {
      return run("saveConversation", context, async (tx, who) => {
        const me = await person(tx, who);
        if (!me.ok) return me;
        if (typeof conversationId !== "string") return noConversation();
        const saved = await saveConversation(
          tx,
          who.organizationId,
          me.value,
          conversationId,
          expectedVersion,
          next,
        );
        if (!saved) {
          const there = await readConversation(tx, who.organizationId, me.value, conversationId);
          return there === undefined
            ? noConversation()
            : refusal(
                ["conversationId"],
                "conversation_busy",
                "This conversation moved on in another window. Reload it.",
              );
        }
        const found = await readConversation(tx, who.organizationId, me.value, conversationId);
        return found === undefined ? noConversation() : { ok: true, value: found };
      });
    },

    async deleteConversation(context, conversationId) {
      return run("deleteConversation", context, async (tx, who) => {
        if (await isAssistantRequest(tx)) {
          return refusal([], "not_through_assistant", NOT_THROUGH_CLAUDE);
        }
        const me = await person(tx, who);
        if (!me.ok) return me;
        if (typeof conversationId !== "string") return noConversation();
        return (await deleteConversation(tx, who.organizationId, me.value, conversationId))
          ? { ok: true, value: null }
          : noConversation();
      });
    },

    async readAssistantSettings(context) {
      return run("readAssistantSettings", context, async (tx, who) => {
        const allowed = await systemManagerItself(tx, who, false);
        if (!allowed.ok) return allowed;
        return { ok: true, value: await readAssistantSettings(tx, who.organizationId) };
      });
    },

    async changeAssistantSettings(context, input, options, keyring) {
      return run("changeAssistantSettings", context, async (tx, who) => {
        const allowed = await systemManagerItself(tx, who, true);
        if (!allowed.ok) return allowed;
        if (!hasOnly(options, ["expectedVersion"])) {
          return refusal(["options"], "invalid_request", "The options are expectedVersion only.");
        }
        const expected = own(options, "expectedVersion");
        if (
          typeof expected !== "number" ||
          !Number.isInteger(expected) ||
          expected < 0 ||
          expected >= 2 ** 31 - 1
        ) {
          return refusal(
            ["options", "expectedVersion"],
            "invalid_version",
            "Name the version the change started from: 0 before the first save.",
          );
        }
        if (!hasOnly(input, ["settings", "apiKey"])) {
          return refusal([], "invalid_request", "Send settings and, to change the key, apiKey.");
        }
        const checked = validateAssistantSettings(own(input, "settings"));
        if (!checked.ok) {
          return {
            ok: false,
            issues: checked.issues.map((i) => ({ ...i, path: ["settings", ...i.path] })),
          };
        }
        const rawKey = own(input, "apiKey");
        let key: { value: string; hint: string; keyring: SecretKeyring } | null | undefined;
        if (rawKey === null) key = null;
        else if (rawKey !== undefined) {
          const shaped = validateAssistantApiKey(rawKey);
          if (!shaped.ok) return shaped;
          key = { value: shaped.value, hint: apiKeyHint(shaped.value), keyring };
        }
        const written = await writeAssistantSettings(
          tx,
          who.organizationId,
          checked.value,
          key,
          expected,
          allowed.value,
        );
        if (!written.ok) {
          return written.code === "version_conflict"
            ? refusal(
                ["options", "expectedVersion"],
                "version_conflict",
                "Someone else changed these settings. Reload them and try again.",
              )
            : refusal(
                ["apiKey"],
                "key_required",
                "Add an Anthropic API key before turning Claude on.",
              );
        }
        return written;
      });
    },

    async listAssistantLevels(context) {
      return run("listAssistantLevels", context, async (tx, who) => {
        const allowed = await systemManagerItself(tx, who, false);
        if (!allowed.ok) return allowed;
        return { ok: true, value: await listAssistantLevels(tx, who.organizationId) };
      });
    },

    async setAssistantLevel(context, userId, level) {
      return run("setAssistantLevel", context, async (tx, who) => {
        const allowed = await systemManagerItself(tx, who, true);
        if (!allowed.ok) return allowed;
        if (!isUserId(userId)) {
          return refusal(["userId"], "unknown_person", "The organization has no such person.");
        }
        const checked = validateAssistantLevel(level);
        if (!checked.ok) {
          return {
            ok: false,
            issues: checked.issues.map((i) => ({ ...i, path: ["level", ...i.path] })),
          };
        }
        const written = await writeAssistantLevel(
          tx,
          who.organizationId,
          userId,
          checked.value,
          allowed.value,
        );
        if (!written.ok) {
          return written.code === "unknown_person"
            ? refusal(["userId"], "unknown_person", "The organization has no such person.")
            : refusal(["level", "sites"], "unknown_site", "The organization has no such site.");
        }
        return written;
      });
    },

    async myAssistant(context) {
      return run("myAssistant", context, async (tx, who) => {
        const userId = actorUser(who.actor);
        if (userId === undefined) return notPermitted();
        const access = await readAccess(tx, who.organizationId, who.actor);
        if (!access.ok) return access;
        const stored = await readAssistantSettings(tx, who.organizationId);
        const level =
          stored.settings.enabled || stored.settings.connector
            ? await readAssistantLevel(tx, who.organizationId, userId)
            : ({ reach: "none" } as const);
        return {
          ok: true,
          value: Object.freeze({
            enabled: stored.settings.enabled,
            level,
            model: stored.settings.model,
            confirm: stored.settings.confirm,
            connector: stored.settings.connector,
          }),
        };
      });
    },

    async listAssistantActions(context, options = {}) {
      return run("listAssistantActions", context, async (tx, who) => {
        if (!hasOnly(options, ["userId", "before"])) {
          return refusal(["options"], "invalid_request", "The options are userId and before.");
        }
        const access = await readAccess(tx, who.organizationId, who.actor);
        if (!access.ok) return access;
        const manager = permits(access.value, "system.settings", { on: "organization" });
        const asked = own(options, "userId");
        const before = own(options, "before");
        if (asked !== undefined && !isUserId(asked)) {
          return refusal(["options", "userId"], "unknown_person", "No such person.");
        }
        if (before !== undefined && (typeof before !== "string" || before.length > 200)) {
          return refusal(["options", "before"], "invalid_cursor", "Not a page marker.");
        }
        const userId = manager ? asked : access.userId;
        if (!manager && asked !== undefined && asked !== access.userId) return notPermitted();
        return {
          ok: true,
          value: await listAssistantActions(tx, who.organizationId, {
            ...(userId === undefined ? {} : { userId }),
            ...(before === undefined ? {} : { before }),
          }),
        };
      });
    },

    async listConnections(context, options = {}) {
      return run("listConnections", context, async (tx, who) => {
        if (await isAssistantRequest(tx)) {
          return refusal([], "not_through_assistant", NOT_THROUGH_CLAUDE);
        }
        if (!hasOnly(options, ["everyone"])) {
          return refusal(["options"], "invalid_request", "The only option is everyone.");
        }
        const access = await readAccess(tx, who.organizationId, who.actor);
        if (!access.ok) return access;
        const everyone = own(options, "everyone") === true;
        if (everyone && !permits(access.value, "system.settings", { on: "organization" })) {
          return notPermitted();
        }
        return {
          ok: true,
          value: await listConnectorGrants(
            tx,
            who.organizationId,
            everyone ? undefined : access.userId,
          ),
        };
      });
    },

    async endConnection(context, grantId) {
      return run("endConnection", context, async (tx, who) => {
        if (await isAssistantRequest(tx)) {
          return refusal([], "not_through_assistant", NOT_THROUGH_CLAUDE);
        }
        const access = await readAccess(tx, who.organizationId, who.actor);
        if (!access.ok) return access;
        const userId = actorUser(who.actor);
        if (userId === undefined) return notPermitted();
        const manager = permits(access.value, "system.settings", { on: "organization" });
        const ended = await endConnectorGrant(
          tx,
          who.organizationId,
          grantId,
          userId,
          manager ? undefined : userId,
        );
        if (!ended) {
          return refusal(["grantId"], "not_found", "No such connection, or it already ended.");
        }
        return { ok: true, value: null };
      });
    },

    async logAssistantAction(context, entry) {
      return run("logAssistantAction", context, async (tx, who) => {
        const userId = actorUser(who.actor);
        if (userId === undefined) return notPermitted();
        await logAssistantAction(tx, {
          organizationId: who.organizationId,
          userId,
          conversationId:
            entry.conversationId !== null && isUserId(entry.conversationId)
              ? entry.conversationId
              : null,
          tool: entry.tool,
          summary: entry.summary,
          confirmed: entry.confirmed,
          outcome: entry.outcome,
        });
        return { ok: true, value: null };
      });
    },
  };
}
