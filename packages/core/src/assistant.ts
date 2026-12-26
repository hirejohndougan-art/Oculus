/**
 * The Claude connection's rules (T-107a, D-210; John's exception to D-004).
 *
 * An organization may turn on a connection to Claude, Anthropic's hosted
 * model. It is off by default. A system manager gives each person a
 * **level**: none (the default), chosen sites with chosen abilities, or the
 * whole system. Whatever Claude does on someone's behalf runs through the
 * ordinary service operations, as that person, with their access cut down
 * by `capAccess` below: **Claude never has more than the person, and never
 * more than the level.** The database applies the cap in the same read as
 * the person's grants (db `loadAccess`, `oculus.assistant`), so every
 * permission check of every operation sees only the capped access.
 *
 * Pure: validation of the settings and levels a system manager saves, and
 * the cap itself.
 */
import { issue, isPlainObject, type Issue, type Validated } from "./issues.js";
import { isSiteId, type SiteId } from "./organizations.js";
import {
  grantPermissions,
  type Access,
  type RoleGrant,
  type RolePermission,
} from "./permissions.js";

/**
 * What a level on chosen sites may allow (D-210). `read` is always part of
 * such a level: Claude can't change what it can't see.
 */
export const ASSISTANT_ABILITIES = [
  /** See staff records and their history. */
  "read",
  /** Make and change records (descriptions, numbers, place in the arrangement). */
  "catalog",
  /** Upload files and attach them to records. */
  "files",
  /** Publish and withdraw records. */
  "publish",
  /** Delete records. */
  "delete",
  /** See and change donors, accessions and deeds of gift. */
  "donors",
  /** Each chosen site's settings, design and public pages. */
  "site_setup",
  /** Give and take roles below site manager on the chosen sites. */
  "people",
] as const;
export type AssistantAbility = (typeof ASSISTANT_ABILITIES)[number];

/** Plain labels for the settings screen. */
export const ASSISTANT_ABILITY_LABELS: Readonly<Record<AssistantAbility, string>> = Object.freeze({
  read: "Read records",
  catalog: "Make and change records",
  files: "Upload and attach files",
  publish: "Publish and withdraw",
  delete: "Delete records",
  donors: "Donors, accessions and deeds",
  site_setup: "Site settings, design and public pages",
  people: "People's roles on the site",
});

/** The role permissions each ability allows; the cap keeps a person's permission only if an ability allows it. */
export const ASSISTANT_ABILITY_PERMISSIONS: Readonly<
  Record<AssistantAbility, readonly RolePermission[]>
> = Object.freeze({
  read: Object.freeze<RolePermission[]>(["records.view", "records.history"]),
  catalog: Object.freeze<RolePermission[]>(["records.create", "records.edit"]),
  files: Object.freeze<RolePermission[]>(["media.attach"]),
  publish: Object.freeze<RolePermission[]>(["records.publish"]),
  delete: Object.freeze<RolePermission[]>(["records.delete"]),
  donors: Object.freeze<RolePermission[]>(["donors.view", "donors.edit"]),
  site_setup: Object.freeze<RolePermission[]>(["site.settings"]),
  people: Object.freeze<RolePermission[]>(["site.people"]),
});

/** The most sites one level names. */
export const MAX_ASSISTANT_SITES = 200;

/**
 * A person's level (D-210). No level at all (the default) is stored as no
 * row and read as `{ reach: "none" }`.
 */
export type AssistantLevel =
  | { readonly reach: "none" }
  | {
      readonly reach: "sites";
      /** At least one, each once, in the order given. */
      readonly sites: readonly SiteId[];
      /** Always holds `read`; each once, in `ASSISTANT_ABILITIES`' order. */
      readonly abilities: readonly AssistantAbility[];
    }
  | { readonly reach: "system" };

export const NO_ASSISTANT_LEVEL: AssistantLevel = Object.freeze({ reach: "none" });

export function isAssistantAbility(value: unknown): value is AssistantAbility {
  return typeof value === "string" && (ASSISTANT_ABILITIES as readonly string[]).includes(value);
}

/**
 * Checks a level as a system manager sends it: `{ reach: "none" }`,
 * `{ reach: "system" }`, or `{ reach: "sites", sites, abilities }`. Whether
 * the sites are the organization's is the service's to check.
 */
export function validateAssistantLevel(input: unknown): Validated<AssistantLevel> {
  if (!isPlainObject(input)) {
    return { ok: false, issues: [issue([], "invalid_level", "A level is an object.")] };
  }
  const reach = input.reach;
  const keys = Object.keys(input);
  if (reach === "none" || reach === "system") {
    if (keys.length !== 1) {
      return {
        ok: false,
        issues: [issue([], "invalid_level", `A "${reach}" level has only its reach.`)],
      };
    }
    return { ok: true, value: Object.freeze({ reach }) };
  }
  if (reach !== "sites") {
    return {
      ok: false,
      issues: [issue(["reach"], "invalid_reach", 'The reach is "none", "sites" or "system".')],
    };
  }
  const issues: Issue[] = [];
  if (keys.some((k) => k !== "reach" && k !== "sites" && k !== "abilities")) {
    issues.push(issue([], "invalid_level", "A sites level has reach, sites and abilities only."));
  }
  const sites: SiteId[] = [];
  if (!Array.isArray(input.sites) || input.sites.length === 0) {
    issues.push(issue(["sites"], "no_sites", "Choose at least one site."));
  } else if (input.sites.length > MAX_ASSISTANT_SITES) {
    issues.push(
      issue(["sites"], "too_many_sites", `Choose at most ${String(MAX_ASSISTANT_SITES)} sites.`),
    );
  } else {
    (input.sites as unknown[]).forEach((site, index) => {
      if (!isSiteId(site)) {
        issues.push(issue(["sites", index], "invalid_site", "Not a site ID."));
      } else if (sites.includes(site)) {
        issues.push(issue(["sites", index], "duplicate_site", "This site is named twice."));
      } else {
        sites.push(site);
      }
    });
  }
  const chosen = new Set<AssistantAbility>(["read"]);
  if (!Array.isArray(input.abilities)) {
    issues.push(issue(["abilities"], "invalid_abilities", "The abilities are a list."));
  } else {
    (input.abilities as unknown[]).forEach((ability, index) => {
      if (!isAssistantAbility(ability)) {
        issues.push(
          issue(
            ["abilities", index],
            "unknown_ability",
            `An ability is one of ${ASSISTANT_ABILITIES.join(", ")}.`,
          ),
        );
      } else {
        chosen.add(ability);
      }
    });
  }
  if (issues.length > 0) return { ok: false, issues };
  return {
    ok: true,
    value: Object.freeze({
      reach: "sites",
      sites: Object.freeze(sites),
      abilities: Object.freeze(ASSISTANT_ABILITIES.filter((a) => chosen.has(a))),
    }),
  };
}

/** The models an organization may choose (D-210): a fixed list, so a typo can't send data elsewhere. */
export const ASSISTANT_MODELS = [
  "claude-opus-5-5",
  "claude-sonnet-5-5",
  "claude-haiku-5-5",
] as const;
export type AssistantModel = (typeof ASSISTANT_MODELS)[number];
export const DEFAULT_ASSISTANT_MODEL: AssistantModel = "claude-opus-5-5";

export const ASSISTANT_MODEL_LABELS: Readonly<Record<AssistantModel, string>> = Object.freeze({
  "claude-opus-5-5": "Claude Opus 5.5 (most capable)",
  "claude-sonnet-5-5": "Claude Sonnet 5.5 (faster)",
  "claude-haiku-5-5": "Claude Haiku 5.5 (fastest)",
});

/**
 * When Claude asks the person before changing anything (D-211): before
 * every change, or only before the risky ones (publishing, withdrawing,
 * deleting, site settings and public pages, people, System settings and
 * removing files always ask).
 */
export const ASSISTANT_CONFIRM_MODES = ["every_change", "risky_only"] as const;
export type AssistantConfirmMode = (typeof ASSISTANT_CONFIRM_MODES)[number];

/** The organization's settings, as a system manager sets them (the key travels separately). */
export interface AssistantSettings {
  readonly enabled: boolean;
  readonly model: AssistantModel;
  readonly confirm: AssistantConfirmMode;
  /**
   * The Claude connector (T-128, D-240): Claude's own apps connect to
   * Oculus over MCP, each person signing in with "Sign in with Oculus".
   * Needs no API key. Left out when saved: off.
   */
  readonly connector: boolean;
  /**
   * Claude may read the end of the server's log files through the connector
   * (S-952, D-940), for a system manager. Left out when saved: off.
   */
  readonly serverLogs: boolean;
}

export const DEFAULT_ASSISTANT_SETTINGS: AssistantSettings = Object.freeze({
  enabled: false,
  model: DEFAULT_ASSISTANT_MODEL,
  confirm: "every_change",
  connector: false,
  serverLogs: false,
});

export function validateAssistantSettings(input: unknown): Validated<AssistantSettings> {
  if (!isPlainObject(input)) {
    return { ok: false, issues: [issue([], "invalid_settings", "The settings are an object.")] };
  }
  const issues: Issue[] = [];
  for (const key of Object.keys(input)) {
    if (!["enabled", "model", "confirm", "connector", "serverLogs"].includes(key)) {
      issues.push(issue([key], "unknown_setting", "Not a Claude setting."));
    }
  }
  if (typeof input.enabled !== "boolean") {
    issues.push(issue(["enabled"], "invalid_enabled", "On or off: true or false."));
  }
  if (
    typeof input.model !== "string" ||
    !(ASSISTANT_MODELS as readonly string[]).includes(input.model)
  ) {
    issues.push(
      issue(["model"], "unknown_model", `The model is one of ${ASSISTANT_MODELS.join(", ")}.`),
    );
  }
  if (
    typeof input.confirm !== "string" ||
    !(ASSISTANT_CONFIRM_MODES as readonly string[]).includes(input.confirm)
  ) {
    issues.push(
      issue(["confirm"], "invalid_confirm", 'Confirmation is "every_change" or "risky_only".'),
    );
  }
  if (input.connector !== undefined && typeof input.connector !== "boolean") {
    issues.push(issue(["connector"], "invalid_connector", "On or off: true or false."));
  }
  if (input.serverLogs !== undefined && typeof input.serverLogs !== "boolean") {
    issues.push(issue(["serverLogs"], "invalid_server_logs", "On or off: true or false."));
  }
  if (issues.length > 0) return { ok: false, issues };
  return {
    ok: true,
    value: Object.freeze({
      enabled: input.enabled as boolean,
      model: input.model as AssistantModel,
      confirm: input.confirm as AssistantConfirmMode,
      connector: input.connector === true,
      serverLogs: input.serverLogs === true,
    }),
  };
}

/** An Anthropic API key as pasted: `sk-ant-` and then letters, digits, `-` and `_`. */
const API_KEY = /^sk-ant-[A-Za-z0-9_-]{20,400}$/;

/** Checks an API key's shape (never its value against Anthropic: that happens on first use). */
export function validateAssistantApiKey(input: unknown): Validated<string> {
  if (typeof input !== "string" || !API_KEY.test(input.trim())) {
    return {
      ok: false,
      issues: [
        issue(
          ["apiKey"],
          "invalid_api_key",
          "Paste the whole Anthropic API key: it starts with sk-ant-.",
        ),
      ],
    };
  }
  return { ok: true, value: input.trim() };
}

/** The last four characters of a key, all the settings ever show of it. */
export function apiKeyHint(key: string): string {
  return key.slice(-4);
}

/**
 * The person's access cut down to their level (D-210). **Never more than
 * the person, never more than the level:**
 * - `none`: nothing (no system manager rights, no grants);
 * - `system`: the person's own access, unchanged;
 * - `sites`: no system manager rights; each of the person's grants kept
 *   only on the level's sites (a grant on every site becomes one per
 *   level site, `organizationSites` telling which exist), each holding
 *   only the permissions the level's abilities allow; a grant left holding
 *   nothing is dropped. A **system manager** with a sites level holds no
 *   grant of their own, so they get one whole-catalog grant on each level
 *   site holding exactly the abilities' permissions (they could do all of
 *   it themselves).
 *
 * `organizationSites`: the organization's sites, so a level naming a site
 * that isn't (any more) the organization's grants nothing there.
 */
export function capAccess(
  access: Access,
  level: AssistantLevel,
  organizationSites: ReadonlySet<SiteId>,
): Access {
  if (level.reach === "system") return access;
  const none: Access = Object.freeze({
    organizationId: access.organizationId,
    systemManager: false,
    grants: Object.freeze([]),
  });
  if (level.reach !== "sites") return none;
  const sites = level.sites.filter((s) => organizationSites.has(s));
  // The exhibits they were given (T-207f) are part of a site's design, so they go with that ability.
  const exhibits = level.abilities.includes("site_setup")
    ? (access.exhibits ?? []).filter((e) => sites.includes(e.siteId))
    : [];
  const allowed = new Set<RolePermission>(
    level.abilities.flatMap((a) => ASSISTANT_ABILITY_PERMISSIONS[a]),
  );
  const grants: RoleGrant[] = [];
  if (access.systemManager) {
    const permissions = Object.freeze([...allowed]);
    for (const siteId of sites) {
      grants.push(Object.freeze({ role: "site_manager", siteId, scope: null, permissions }));
    }
  } else {
    for (const grant of access.grants) {
      const held = grantPermissions(grant).filter((p): p is RolePermission =>
        allowed.has(p as RolePermission),
      );
      if (held.length === 0) continue;
      const permissions = Object.freeze(held);
      const on = grant.siteId === null ? sites : sites.filter((s) => s === grant.siteId);
      for (const siteId of on) {
        grants.push(Object.freeze({ role: grant.role, siteId, scope: grant.scope, permissions }));
      }
    }
  }
  return Object.freeze({
    organizationId: access.organizationId,
    systemManager: false,
    grants: Object.freeze(grants),
    ...(exhibits.length === 0 ? {} : { exhibits: Object.freeze(exhibits) }),
  });
}
