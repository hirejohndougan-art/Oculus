/**
 * Single sign-on providers through the service (T-156a, D-417; storage:
 * migration 0569, db `sign-in-providers.ts`).
 *
 * - **Who.** Only a system manager (`system.settings`) lists, adds, changes
 *   or removes them: they let people in to every organization of the
 *   install. Never through Claude (a request marked as Claude's is
 *   refused), as with the Claude connection's own settings.
 * - **The secret** is taken only as a whole string, sealed in the same
 *   transaction and never returned (its last four characters only). A new
 *   provider needs one; a change keeps the old one unless a new one is
 *   given, but a new issuer or client ID needs its own (S-1523).
 * - **What is checked here:** a label of one line; an https issuer with no
 *   query, fragment or user part, as the provider's discovery names it
 *   (checked again when signing in); a client ID of visible characters; 1
 *   to 50 email domains (lower-cased, no repeats), whose accounts may use
 *   it; and two switches: on, and whether the provider's addresses are
 *   taken without its `email_verified` (Microsoft Entra ID sends none).
 */
import { isUserId, issue, newRecordId, permits, type UserId } from "@oculus/core";
import { insertPeopleEvent, readMember } from "@oculus/db";
import type {
  ProviderAccount,
  Queryable,
  SecretKeyring,
  SignInProviderFields,
  StoredSignInProvider,
} from "@oculus/db";
import {
  MAX_SIGN_IN_PROVIDERS,
  deleteSignInProvider,
  listProviderAccounts,
  listSignInProviders,
  untieProviderAccount,
  writeSignInProvider,
} from "@oculus/db/on-demand";
import { notPermitted, readAccess } from "./access.js";
import { hasOnly, own, type Runner } from "./admin.js";
import { isAssistantRequest } from "./assistant.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

/** The install's providers as system managers see them. */
export interface SignInProvidersView {
  readonly providers: readonly StoredSignInProvider[];
  /** The most the install keeps. */
  readonly max: number;
}

export interface SignInProviderOperations {
  listSignInProviders(context: unknown): Promise<ServiceResult<SignInProvidersView>>;
  /** Adds a provider `{ label, issuer, clientId, clientSecret, emailDomains, trustUnverifiedEmail, enabled }`. */
  addSignInProvider(
    context: unknown,
    request: unknown,
    keyring: SecretKeyring,
  ): Promise<ServiceResult<StoredSignInProvider>>;
  /**
   * Changes one at `expectedVersion`; `clientSecret` left out keeps the
   * secret, but is asked for with a new issuer or client ID.
   */
  changeSignInProvider(
    context: unknown,
    providerId: unknown,
    request: unknown,
    options: unknown,
    keyring: SecretKeyring,
  ): Promise<ServiceResult<StoredSignInProvider>>;
  removeSignInProvider(context: unknown, providerId: unknown): Promise<ServiceResult<null>>;
  /** A member's accounts at the providers (S-444): system managers only, never the account's ID there. */
  listPersonProviderAccounts(
    context: unknown,
    userId: unknown,
  ): Promise<ServiceResult<{ readonly accounts: readonly ProviderAccount[] }>>;
  /**
   * Unties a member from their account at a provider and ends the sessions
   * begun with it (S-444): system managers only, never Claude, in both change logs.
   */
  untiePersonProviderAccount(
    context: unknown,
    userId: unknown,
    providerId: unknown,
  ): Promise<ServiceResult<{ readonly ended: number }>>;
}

function refusal(path: (string | number)[], code: string, message: string): ServiceRefusal {
  return { ok: false, issues: [issue(path, code, message)] };
}

const UNKNOWN = (): ServiceRefusal =>
  refusal(["providerId"], "unknown_provider", "There is no such sign-in provider.");

const UNKNOWN_PERSON = (): ServiceRefusal =>
  refusal(["userId"], "unknown_person", "There is no such person in this organization.");

/** Controls, format characters, lone surrogates and line separators. */
const UNSAFE = /[\p{Cc}\p{Cf}\p{Cs}\u2028\u2029]/u;
const VISIBLE = /^[!-~]+$/;
const DOMAIN = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const FIELD_KEYS = [
  "label",
  "issuer",
  "clientId",
  "clientSecret",
  "emailDomains",
  "trustUnverifiedEmail",
  "enabled",
] as const;

/** An https issuer as a provider names itself: no query, fragment or user part. */
export function isIssuer(value: unknown): value is string {
  if (typeof value !== "string" || value.length < 9 || value.length > 500) return false;
  if (!VISIBLE.test(value) || /[#?]/.test(value)) return false;
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" && url.username === "" && url.password === "" && url.hostname !== ""
    );
  } catch {
    return false;
  }
}

type Checked =
  | { readonly ok: true; readonly fields: SignInProviderFields; readonly secret?: string }
  | ServiceRefusal;

/** The request's fields, checked; `secretRequired` for a new provider. */
function checkFields(request: unknown, secretRequired: boolean): Checked {
  if (!hasOnly(request, [...FIELD_KEYS])) {
    return refusal([], "invalid_request", `Send ${FIELD_KEYS.join(", ")}.`);
  }
  const label = own(request, "label");
  if (
    typeof label !== "string" ||
    label.trim() === "" ||
    label.trim().length > 80 ||
    UNSAFE.test(label)
  ) {
    return refusal(
      ["label"],
      "invalid_label",
      "The name on the button is one line of 1 to 80 characters.",
    );
  }
  const issuer =
    typeof own(request, "issuer") === "string"
      ? (own(request, "issuer") as string).trim()
      : undefined;
  if (!isIssuer(issuer)) {
    return refusal(
      ["issuer"],
      "invalid_issuer",
      "The issuer is the provider's https address, as its set-up page gives it (for Google, https://accounts.google.com).",
    );
  }
  const clientId = own(request, "clientId");
  if (
    typeof clientId !== "string" ||
    clientId.trim().length === 0 ||
    clientId.trim().length > 500 ||
    !VISIBLE.test(clientId.trim())
  ) {
    return refusal(["clientId"], "invalid_client_id", "Paste the client ID the provider gave.");
  }
  const secret = own(request, "clientSecret");
  if (secret === undefined) {
    if (secretRequired) {
      return refusal(
        ["clientSecret"],
        "secret_required",
        "Paste the client secret the provider gave.",
      );
    }
  } else if (
    typeof secret !== "string" ||
    secret.length < 16 ||
    secret.length > 1000 ||
    !VISIBLE.test(secret)
  ) {
    return refusal(
      ["clientSecret"],
      "invalid_secret",
      "Paste the client secret the provider gave.",
    );
  }
  const domains = own(request, "emailDomains");
  if (!Array.isArray(domains) || domains.length < 1 || domains.length > 50) {
    return refusal(
      ["emailDomains"],
      "invalid_domains",
      "Name 1 to 50 email domains whose people may sign in this way, such as example.org.",
    );
  }
  const cleaned: string[] = [];
  for (const [i, d] of domains.entries()) {
    const domain = typeof d === "string" ? d.trim().toLowerCase().replace(/^@/, "") : "";
    if (!DOMAIN.test(domain) || domain.length > 253) {
      return refusal(["emailDomains", i], "invalid_domain", "An email domain is like example.org.");
    }
    if (!cleaned.includes(domain)) cleaned.push(domain);
  }
  const trust = own(request, "trustUnverifiedEmail");
  const enabled = own(request, "enabled");
  if (typeof trust !== "boolean" || typeof enabled !== "boolean") {
    return refusal([], "invalid_request", "trustUnverifiedEmail and enabled are true or false.");
  }
  return {
    ok: true,
    fields: Object.freeze({
      label: label.trim(),
      issuer,
      clientId: clientId.trim(),
      emailDomains: Object.freeze(cleaned),
      trustUnverifiedEmail: trust,
      enabled,
    }),
    ...(typeof secret === "string" ? { secret } : {}),
  };
}

function writeRefusal(code: string): ServiceRefusal {
  switch (code) {
    case "version_conflict":
      return refusal(
        ["expectedVersion"],
        "version_conflict",
        "Someone changed this provider meanwhile. Reload it.",
      );
    case "unknown_provider":
      return UNKNOWN();
    case "secret_required":
      return refusal(
        ["clientSecret"],
        "secret_required",
        "Paste the client secret that goes with this issuer and client ID.",
      );
    case "too_many":
      return refusal(
        [],
        "too_many_providers",
        `An install keeps at most ${String(MAX_SIGN_IN_PROVIDERS)} sign-in providers.`,
      );
    default:
      return refusal(
        ["clientId"],
        "already_added",
        "That provider and client ID are already added.",
      );
  }
}

export function signInProviderOperations(run: Runner): SignInProviderOperations {
  /** A system manager's own request (never Claude's when changing), or a refusal. */
  async function manager(
    tx: Queryable,
    who: { organizationId: Parameters<typeof readAccess>[1]; actor: string },
    changing: boolean,
  ): Promise<ServiceResult<UserId>> {
    if (changing && (await isAssistantRequest(tx))) {
      return refusal(
        [],
        "not_through_assistant",
        "Claude can't change how people sign in. A system manager does that in System settings.",
      );
    }
    const access = await readAccess(tx, who.organizationId, who.actor);
    if (!access.ok) return access;
    if (!permits(access.value, "system.settings", { on: "organization" })) return notPermitted();
    return { ok: true, value: access.userId };
  }

  /** A member of the organization, or `undefined`: nobody else's ties are told. */
  async function member(
    tx: Queryable,
    organizationId: Parameters<typeof readMember>[1],
    userId: unknown,
  ): Promise<UserId | undefined> {
    if (!isUserId(userId)) return undefined;
    return (await readMember(tx, organizationId, userId))?.userId;
  }

  return {
    listSignInProviders(context) {
      return run("listSignInProviders", context, async (tx, who) => {
        const ok = await manager(tx, who, false);
        if (!ok.ok) return ok;
        return {
          ok: true,
          value: Object.freeze({
            providers: await listSignInProviders(tx),
            max: MAX_SIGN_IN_PROVIDERS,
          }),
        };
      });
    },

    addSignInProvider(context, request, keyring) {
      return run("addSignInProvider", context, async (tx, who) => {
        const checked = checkFields(request, true);
        if (!checked.ok) return checked;
        const ok = await manager(tx, who, true);
        if (!ok.ok) return ok;
        const written = await writeSignInProvider(
          tx,
          {
            fields: checked.fields,
            ...(checked.secret === undefined ? {} : { secret: { value: checked.secret, keyring } }),
          },
          ok.value,
        );
        return written.ok ? { ok: true, value: written.provider } : writeRefusal(written.code);
      });
    },

    changeSignInProvider(context, providerId, request, options, keyring) {
      return run("changeSignInProvider", context, async (tx, who) => {
        if (typeof providerId !== "string" || !UUID.test(providerId)) return UNKNOWN();
        const expected = hasOnly(options, ["expectedVersion"])
          ? own(options, "expectedVersion")
          : undefined;
        if (typeof expected !== "number" || !Number.isInteger(expected) || expected < 1) {
          return refusal(
            ["expectedVersion"],
            "invalid_version",
            "Name the version the change started from.",
          );
        }
        const checked = checkFields(request, false);
        if (!checked.ok) return checked;
        const ok = await manager(tx, who, true);
        if (!ok.ok) return ok;
        const written = await writeSignInProvider(
          tx,
          {
            id: providerId,
            fields: checked.fields,
            expectedVersion: expected,
            ...(checked.secret === undefined ? {} : { secret: { value: checked.secret, keyring } }),
          },
          ok.value,
        );
        return written.ok ? { ok: true, value: written.provider } : writeRefusal(written.code);
      });
    },

    removeSignInProvider(context, providerId) {
      return run("removeSignInProvider", context, async (tx, who) => {
        if (typeof providerId !== "string" || !UUID.test(providerId)) return UNKNOWN();
        const ok = await manager(tx, who, true);
        if (!ok.ok) return ok;
        return (await deleteSignInProvider(tx, providerId, ok.value))
          ? { ok: true, value: null }
          : UNKNOWN();
      });
    },

    listPersonProviderAccounts(context, userId) {
      return run("listPersonProviderAccounts", context, async (tx, who) => {
        const ok = await manager(tx, who, false);
        if (!ok.ok) return ok;
        const person = await member(tx, who.organizationId, userId);
        if (person === undefined) return UNKNOWN_PERSON();
        const accounts = Object.freeze(await listProviderAccounts(tx, person));
        return { ok: true, value: Object.freeze({ accounts }) };
      });
    },

    untiePersonProviderAccount(context, userId, providerId) {
      return run("untiePersonProviderAccount", context, async (tx, who) => {
        const ok = await manager(tx, who, true);
        if (!ok.ok) return ok;
        const person = await member(tx, who.organizationId, userId);
        if (person === undefined) return UNKNOWN_PERSON();
        if (typeof providerId !== "string" || !UUID.test(providerId)) return UNKNOWN();
        const ended = await untieProviderAccount(tx, providerId, person, ok.value);
        if (ended === undefined) return UNKNOWN();
        await insertPeopleEvent(tx, {
          id: newRecordId(),
          organizationId: who.organizationId,
          actorId: ok.value,
          subjectId: person,
          kind: "provider_account_untied",
        });
        return { ok: true, value: Object.freeze({ ended }) };
      });
    },
  };
}
