/**
 * Digital preservation through the service (T-144b, D-542): the Formats
 * report (T-144b1, D-543) and asking for every content to be identified
 * again. Loaded on first use (S-188's start-up budget).
 *
 * **Who.** System managers only, as the virus-scan settings (D-113): the
 * report lists every content's file name, whatever site it is on.
 *
 * STAFF ONLY: nothing here is ever public.
 */
import { issue } from "@oculus/core";
import {
  contentsAtRisk,
  formatSummary,
  requestFormatIdentification,
  type ContentAtRisk,
  type FormatSummary,
} from "@oculus/db/on-demand";
import { NOT_PERMITTED_MESSAGE, readAccess } from "./access.js";
import type { Runner } from "./admin.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

/** The Formats report: counts by format and risk, and the contents at risk by name. */
export interface FormatReport extends FormatSummary {
  readonly atRisk: readonly ContentAtRisk[];
}

export interface PreservationOperations {
  /** The organization's Formats report (T-144b1). System managers only. */
  formatReport(context: unknown): Promise<ServiceResult<FormatReport>>;
  /**
   * Asks for every content already identified to be identified again by
   * the next passes (after Siegfried was installed, say). System managers only.
   */
  identifyFormatsAgain(context: unknown): Promise<ServiceResult<{ readonly asked: number }>>;
}

const NOT_PERMITTED = (): ServiceRefusal => ({
  ok: false,
  issues: [issue([], "not_permitted", NOT_PERMITTED_MESSAGE)],
});

export function preservationOperations(run: Runner): PreservationOperations {
  return {
    async formatReport(context) {
      return run("formatReport", context, async (tx, who) => {
        const access = await readAccess(tx, who.organizationId, who.actor);
        if (!access.ok) return access;
        if (!access.value.systemManager) return NOT_PERMITTED();
        const summary = await formatSummary(tx, who.organizationId);
        const atRisk = await contentsAtRisk(tx, who.organizationId);
        return { ok: true, value: Object.freeze({ ...summary, atRisk }) };
      });
    },

    async identifyFormatsAgain(context) {
      return run("identifyFormatsAgain", context, async (tx, who) => {
        const access = await readAccess(tx, who.organizationId, who.actor);
        if (!access.ok) return access;
        if (!access.value.systemManager) return NOT_PERMITTED();
        const asked = await requestFormatIdentification(tx, who.organizationId);
        return { ok: true, value: Object.freeze({ asked }) };
      });
    },
  };
}
