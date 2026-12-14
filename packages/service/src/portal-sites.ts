/**
 * Which of an organization's sites are in the install's portal (T-161,
 * D-489): its system managers choose, site by site. A site in the portal
 * has its published records searched from the portal site and named with
 * the organization's and the site's names, each linking to the record on
 * its own site; nothing that isn't public on the site goes out (the portal
 * reads every record through the public reader). Loaded on demand.
 */
import { issue, isSiteId, type OrganizationId } from "@oculus/core";
import type { Queryable } from "@oculus/db";
import {
  joinPortal,
  leavePortal,
  portalChoices,
  type PortalSiteChoice,
} from "@oculus/db/on-demand";
import { NOT_PERMITTED_MESSAGE, readAccess } from "./access.js";
import type { Runner } from "./admin.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

export interface PortalOperations {
  /** The organization's sites and which are in the portal. */
  portalChoices(context: unknown): Promise<ServiceResult<readonly PortalSiteChoice[]>>;
  /** Puts a site in the portal (`{ inPortal: true, confirm: true }`) or takes it out. */
  setPortalSite(
    context: unknown,
    siteId: unknown,
    input: unknown,
  ): Promise<ServiceResult<readonly PortalSiteChoice[]>>;
}

function refusal(path: (string | number)[], code: string, message: string): ServiceRefusal {
  return { ok: false, issues: [issue(path, code, message)] };
}

export function portalOperations(run: Runner): PortalOperations {
  async function manager(
    tx: Queryable,
    who: { organizationId: OrganizationId; actor: string },
  ): Promise<{ ok: true; userId: string } | ServiceRefusal> {
    const access = await readAccess(tx, who.organizationId, who.actor);
    if (!access.ok) return access;
    if (!access.value.systemManager) return refusal([], "not_permitted", NOT_PERMITTED_MESSAGE);
    return { ok: true, userId: access.userId };
  }
  return {
    portalChoices(context) {
      return run("portalChoices", context, async (tx, who) => {
        const may = await manager(tx, who);
        if (!may.ok) return may;
        return { ok: true, value: await portalChoices(tx, who.organizationId) };
      });
    },
    setPortalSite(context, siteId, input) {
      return run("setPortalSite", context, async (tx, who) => {
        const may = await manager(tx, who);
        if (!may.ok) return may;
        const body =
          typeof input === "object" && input !== null && !Array.isArray(input)
            ? (input as Record<string, unknown>)
            : undefined;
        const shape = "Send { inPortal, confirm }.";
        if (body === undefined || typeof body.inPortal !== "boolean") {
          return refusal(["inPortal"], "invalid_request", shape);
        }
        for (const key of Object.keys(body)) {
          if (key !== "inPortal" && key !== "confirm") {
            return refusal([key], "unknown_property", shape);
          }
        }
        const choices = await portalChoices(tx, who.organizationId);
        if (!isSiteId(siteId) || !choices.some((c) => c.siteId === siteId)) {
          return refusal(["siteId"], "unknown_site", "There is no such site here.");
        }
        if (body.inPortal) {
          if (body.confirm !== true) {
            return refusal(
              ["confirm"],
              "confirmation_required",
              "Confirm that the portal may search this site's published records and name this organization and site beside them.",
            );
          }
          await joinPortal(tx, who.organizationId, siteId, may.userId);
        } else {
          await leavePortal(tx, who.organizationId, siteId);
        }
        return { ok: true, value: await portalChoices(tx, who.organizationId) };
      });
    },
  };
}
