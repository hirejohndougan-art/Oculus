/**
 * Which rights statements and licenses a site offers in the record editor,
 * through the service (T-112, D-223; storage: migration 0270).
 *
 * **Who.** Changing it takes `site.settings` on that site, like its other
 * settings (D-169): its managers and system managers. Reading it takes any
 * grant on that site (or on every site): everyone who edits its records
 * needs the list. Another organization's site, or one the person has no
 * grant on, answers `unknown_site`, like a missing one.
 *
 * **What.** `{ hidden: string[] }`: canonical URIs from core's
 * `RIGHTS_TERMS`, each once, never all of them (a site must offer at least
 * one). None hidden by default (version 0, never changed). Saved from the
 * version read, it takes effect at once and is written to the change log.
 * Hiding one changes no record that already has it.
 */
import {
  RIGHTS_TERMS,
  issue,
  isSiteId,
  permits,
  type OrganizationId,
  type SiteId,
} from "@oculus/core";
import {
  readRightsChoices,
  siteOfOrganization,
  writeRightsChoices,
  type Queryable,
} from "@oculus/db";
import { readAccess } from "./access.js";
import type { Runner } from "./admin.js";
import { own } from "./admin.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

/** The setting as a site's staff see it. */
export interface RightsChoicesView {
  /** The canonical URIs the site's editors aren't offered, in core's order. */
  readonly hidden: readonly string[];
  /** Pass it as `expectedVersion` when saving (0: never changed; none hidden). */
  readonly version: number;
  /** Whether the person may change it (`site.settings` on the site). */
  readonly canChange: boolean;
}

export interface RightsChoicesOperations {
  /** The rights the site hides (none, version 0, before any change). */
  readRightsChoices(context: unknown, siteId: unknown): Promise<ServiceResult<RightsChoicesView>>;
  /** Replaces the hidden list, from the version read; live at once, logged. */
  saveRightsChoices(
    context: unknown,
    siteId: unknown,
    hidden: unknown,
    options: { readonly expectedVersion: unknown },
  ): Promise<ServiceResult<RightsChoicesView>>;
}

function refusal(path: (string | number)[], code: string, message: string): ServiceRefusal {
  return { ok: false, issues: [issue(path, code, message)] };
}

const UNKNOWN_SITE = (): ServiceRefusal =>
  refusal(["siteId"], "unknown_site", "There is no such site here.");

const ORDER = new Map(RIGHTS_TERMS.map((t, i) => [t.uri, i]));

/** The hidden list checked and put in core's order, or why not. */
export function checkHiddenRights(
  hidden: unknown,
): { ok: true; value: readonly string[] } | ServiceRefusal {
  if (!Array.isArray(hidden)) {
    return refusal(["hidden"], "invalid_hidden", "Give hidden as a list of rights URIs.");
  }
  const seen = new Set<string>();
  for (const [i, uri] of hidden.entries()) {
    if (typeof uri !== "string" || !ORDER.has(uri)) {
      return refusal(
        ["hidden", i],
        "unknown_rights",
        "Each hidden entry must be the canonical URI of an accepted rights statement or license.",
      );
    }
    if (seen.has(uri)) {
      return refusal(["hidden", i], "duplicate_rights", "Each rights URI may be listed once.");
    }
    seen.add(uri);
  }
  if (seen.size >= RIGHTS_TERMS.length) {
    return refusal(
      ["hidden"],
      "all_rights_hidden",
      "Leave at least one rights statement or license for the site's editors to choose.",
    );
  }
  return {
    ok: true,
    value: Object.freeze([...seen].sort((a, b) => (ORDER.get(a) ?? 0) - (ORDER.get(b) ?? 0))),
  };
}

export function rightsChoicesOperations(run: Runner): RightsChoicesOperations {
  async function siteFor(
    tx: Queryable,
    who: { organizationId: OrganizationId; actor: string },
    siteId: unknown,
  ): Promise<
    | {
        ok: true;
        siteId: SiteId;
        canChange: boolean;
        userId: Parameters<typeof writeRightsChoices>[5];
      }
    | ServiceRefusal
  > {
    const access = await readAccess(tx, who.organizationId, who.actor);
    if (!access.ok) return access;
    if (!isSiteId(siteId) || !(await siteOfOrganization(tx, who.organizationId, siteId))) {
      return UNKNOWN_SITE();
    }
    const onSite =
      access.value.systemManager ||
      access.value.grants.some((g) => g.siteId === null || g.siteId === siteId);
    if (!onSite) return UNKNOWN_SITE();
    const canChange = permits(access.value, "site.settings", { on: "site", siteId });
    return { ok: true, siteId, canChange, userId: access.userId };
  }

  return {
    readRightsChoices(context, siteId) {
      return run(
        "readRightsChoices",
        context,
        async (tx, who): Promise<ServiceResult<RightsChoicesView>> => {
          const site = await siteFor(tx, who, siteId);
          if (!site.ok) return site;
          const stored = await readRightsChoices(tx, who.organizationId, site.siteId);
          if (stored === undefined) return UNKNOWN_SITE();
          // A URI a newer Oculus stopped accepting is no longer offered anyway.
          const hidden = stored.hidden.filter((uri) => ORDER.has(uri));
          return {
            ok: true,
            value: Object.freeze({ hidden, version: stored.version, canChange: site.canChange }),
          };
        },
      );
    },

    saveRightsChoices(context, siteId, hidden, options) {
      return run(
        "saveRightsChoices",
        context,
        async (tx, who): Promise<ServiceResult<RightsChoicesView>> => {
          const site = await siteFor(tx, who, siteId);
          if (!site.ok) return site;
          if (!site.canChange) return UNKNOWN_SITE();
          const checked = checkHiddenRights(hidden);
          if (!checked.ok) return checked;
          const expected = own(options, "expectedVersion");
          if (typeof expected !== "number" || !Number.isSafeInteger(expected) || expected < 0) {
            return refusal(
              ["options", "expectedVersion"],
              "invalid_version",
              "Give the version you started from (a whole number; 0 for the first change) as expectedVersion.",
            );
          }
          const written = await writeRightsChoices(
            tx,
            who.organizationId,
            site.siteId,
            checked.value,
            expected,
            site.userId,
          );
          if (!written.ok) {
            return {
              ok: false,
              issues: written.issues.map((i) => issue(["options", ...i.path], i.code, i.message)),
            };
          }
          return { ok: true, value: Object.freeze({ ...written.value, canChange: true }) };
        },
      );
    },
  };
}
