/**
 * Visitors' sign-in with a Google or Microsoft account through the service
 * (S-655, D-801; storage: `@oculus/db`'s visitor-providers.ts, migration
 * 0811).
 *
 * - **The organization's details** for each (its own app's client ID and
 *   secret there) are a system manager's to enter, change and remove, as the
 *   staff's single sign-on is (D-417). The secret is taken once and never
 *   answered: its last four characters only.
 * - **Whether a site offers one** is its managers' (`site.settings`), once
 *   the details are there; off until they turn it on. A site someone can't
 *   manage answers `unknown_site`, like a missing one.
 * - **Never through Claude**, either of them.
 */
import {
  isSiteId,
  issue,
  permits,
  type OrganizationId,
  type SiteId,
  type UserId,
} from "@oculus/core";
import { siteOfOrganization, type Queryable, type SecretKeyring } from "@oculus/db";
import {
  VISITOR_PROVIDERS,
  deleteVisitorProvider,
  isVisitorProvider,
  readSiteVisitorProviders,
  readVisitorProviders,
  writeSiteVisitorProvider,
  writeVisitorProvider,
  type VisitorProvider,
} from "@oculus/db/on-demand";
import { notPermitted, readAccess } from "./access.js";
import { hasOnly, own, type Runner } from "./admin.js";
import { isAssistantRequest } from "./assistant.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

/** One provider as a site's managers see it. */
export interface SiteVisitorProvider {
  readonly provider: VisitorProvider;
  /** Whether the organization's details for it are entered. */
  readonly ready: boolean;
  /** Whether this site offers it. */
  readonly on: boolean;
  /** The details, for those who may change them only: never the secret. */
  readonly details?: {
    readonly clientId: string;
    readonly secretHint: string;
    readonly version: number;
  };
}

export interface VisitorProvidersView {
  readonly providers: readonly SiteVisitorProvider[];
  /** Whether the person may enter, change and remove the details. */
  readonly canEdit: boolean;
}

export interface VisitorProviderOperations {
  /** Both providers, as they stand for a site (its managers). */
  visitorProviders(context: unknown, siteId: unknown): Promise<ServiceResult<VisitorProvidersView>>;
  /** Turns one on or off for a site (`{ on }`); off ends the sign-ins that came by it. */
  setSiteVisitorProvider(
    context: unknown,
    siteId: unknown,
    provider: unknown,
    request: unknown,
  ): Promise<ServiceResult<VisitorProvidersView>>;
  /**
   * Enters or changes the organization's details for one: `{ clientId,
   * clientSecret?, version }`, `version` 0 for none yet; the secret kept when
   * left out, but asked for with a new client ID.
   */
  saveVisitorProvider(
    context: unknown,
    provider: unknown,
    request: unknown,
    keyring: SecretKeyring,
  ): Promise<ServiceResult<null>>;
  /** Removes them: off on every site, its sign-ins ended. */
  removeVisitorProvider(context: unknown, provider: unknown): Promise<ServiceResult<null>>;
}

function refusal(path: (string | number)[], code: string, message: string): ServiceRefusal {
  return { ok: false, issues: [issue(path, code, message)] };
}

const UNKNOWN_SITE = (): ServiceRefusal =>
  refusal(["siteId"], "unknown_site", "There is no such site here.");
const UNKNOWN_PROVIDER = (): ServiceRefusal =>
  refusal(["provider"], "unknown_provider", "There is no such sign-in provider.");
const VISIBLE = /^[!-~]+$/;

interface Who {
  readonly organizationId: OrganizationId;
  readonly actor: string;
}

export function visitorProviderOperations(run: Runner): VisitorProviderOperations {
  async function notClaude(tx: Queryable): Promise<ServiceRefusal | undefined> {
    return (await isAssistantRequest(tx))
      ? refusal(
          [],
          "not_through_assistant",
          "Claude can't change how visitors sign in. A person does that in Site settings.",
        )
      : undefined;
  }

  /** The site, if it is the organization's and the person manages it. */
  async function managed(
    tx: Queryable,
    who: Who,
    siteId: unknown,
  ): Promise<
    { ok: true; siteId: SiteId; userId: UserId; systemManager: boolean } | ServiceRefusal
  > {
    const access = await readAccess(tx, who.organizationId, who.actor);
    if (!access.ok) return access;
    if (
      !isSiteId(siteId) ||
      !(await siteOfOrganization(tx, who.organizationId, siteId)) ||
      !permits(access.value, "site.settings", { on: "site", siteId })
    ) {
      return UNKNOWN_SITE();
    }
    return {
      ok: true,
      siteId,
      userId: access.userId,
      systemManager: permits(access.value, "system.settings", { on: "organization" }),
    };
  }

  /** A system manager, never Claude for them. */
  async function manager(tx: Queryable, who: Who): Promise<ServiceResult<UserId>> {
    const claude = await notClaude(tx);
    if (claude !== undefined) return claude;
    const access = await readAccess(tx, who.organizationId, who.actor);
    if (!access.ok) return access;
    if (!permits(access.value, "system.settings", { on: "organization" })) return notPermitted();
    return { ok: true, value: access.userId };
  }

  async function view(
    tx: Queryable,
    who: Who,
    siteId: SiteId,
    canEdit: boolean,
  ): Promise<ServiceResult<VisitorProvidersView>> {
    const stored = await readVisitorProviders(tx, who.organizationId);
    const on = await readSiteVisitorProviders(tx, who.organizationId, siteId);
    return {
      ok: true,
      value: Object.freeze({
        canEdit,
        providers: VISITOR_PROVIDERS.map((provider) => {
          const details = stored.find((s) => s.provider === provider);
          return Object.freeze({
            provider,
            ready: details !== undefined,
            on: on.includes(provider),
            ...(details === undefined || !canEdit
              ? {}
              : {
                  details: Object.freeze({
                    clientId: details.clientId,
                    secretHint: details.secretHint,
                    version: details.version,
                  }),
                }),
          });
        }),
      }),
    };
  }

  return {
    visitorProviders(context, siteId) {
      return run("visitorProviders", context, async (tx, who) => {
        const site = await managed(tx, who, siteId);
        if (!site.ok) return site;
        return view(tx, who, site.siteId, site.systemManager);
      });
    },

    setSiteVisitorProvider(context, siteId, provider, request) {
      return run("setSiteVisitorProvider", context, async (tx, who) => {
        const on = own(request, "on");
        if (!hasOnly(request, ["on"]) || typeof on !== "boolean") {
          return refusal(["on"], "invalid_request", "Give { on } as true or false.");
        }
        const claude = await notClaude(tx);
        if (claude !== undefined) return claude;
        const site = await managed(tx, who, siteId);
        if (!site.ok) return site;
        if (!isVisitorProvider(provider)) return UNKNOWN_PROVIDER();
        const done = await writeSiteVisitorProvider(
          tx,
          who.organizationId,
          site.siteId,
          provider,
          on,
          site.userId,
        );
        if (!done) {
          return refusal(
            ["provider"],
            "provider_not_ready",
            "A system manager enters the organization's details for it first.",
          );
        }
        return view(tx, who, site.siteId, site.systemManager);
      });
    },

    saveVisitorProvider(context, provider, request, keyring) {
      return run("saveVisitorProvider", context, async (tx, who) => {
        const ok = await manager(tx, who);
        if (!ok.ok) return ok;
        if (!isVisitorProvider(provider)) return UNKNOWN_PROVIDER();
        const version = own(request, "version");
        if (
          !hasOnly(request, ["clientId", "clientSecret", "version"]) ||
          typeof version !== "number" ||
          !Number.isInteger(version) ||
          version < 0
        ) {
          return refusal([], "invalid_request", "Send clientId, clientSecret and version.");
        }
        const typed = own(request, "clientId");
        const clientId = typeof typed === "string" ? typed.trim() : "";
        if (clientId.length > 200 || !VISIBLE.test(clientId)) {
          return refusal(
            ["clientId"],
            "invalid_client_id",
            "Paste the client ID the provider gave.",
          );
        }
        const secret = own(request, "clientSecret");
        if (
          secret !== undefined &&
          (typeof secret !== "string" ||
            secret.length < 16 ||
            secret.length > 1000 ||
            !VISIBLE.test(secret))
        ) {
          return refusal(
            ["clientSecret"],
            "invalid_secret",
            "Paste the client secret the provider gave.",
          );
        }
        const done = await writeVisitorProvider(
          tx,
          who.organizationId,
          provider,
          { clientId, ...(secret === undefined ? {} : { clientSecret: secret }) },
          keyring,
          version,
          ok.value,
        );
        if (done === "secret_required") {
          return refusal(
            ["clientSecret"],
            "secret_required",
            "Paste the client secret that goes with this client ID.",
          );
        }
        if (done === "version_conflict") {
          return refusal(
            ["version"],
            "version_conflict",
            "Someone changed these details meanwhile. Reload them.",
          );
        }
        return { ok: true, value: null };
      });
    },

    removeVisitorProvider(context, provider) {
      return run("removeVisitorProvider", context, async (tx, who) => {
        const ok = await manager(tx, who);
        if (!ok.ok) return ok;
        if (
          !isVisitorProvider(provider) ||
          !(await deleteVisitorProvider(tx, who.organizationId, provider, ok.value))
        ) {
          return UNKNOWN_PROVIDER();
        }
        return { ok: true, value: null };
      });
    },
  };
}
