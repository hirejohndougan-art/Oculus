/**
 * System setup's facts from the database (T-189, D-407): what "Check my
 * setup" shows that no other screen answers. System managers only; loaded
 * on first use.
 *
 * Server settings stay in the server's environment: nothing here reads or
 * writes a secret.
 */
import { issue } from "@oculus/core";
import { sql } from "@oculus/db";
import { NOT_PERMITTED_MESSAGE, readAccess } from "./access.js";
import type { Runner } from "./admin.js";
import type { ServiceResult } from "./service.js";

export interface SystemSetupFacts {
  /** Active system managers: a second one keeps the organization from being locked out (Q-9). */
  readonly systemManagers: number;
  /** The signed-in system manager's own address, for the test message. */
  readonly email: string;
  readonly organizationName: string;
}

export interface SystemSetupOperations {
  systemSetupFacts(context: unknown): Promise<ServiceResult<SystemSetupFacts>>;
}

export function systemSetupOperations(run: Runner): SystemSetupOperations {
  return {
    systemSetupFacts(context) {
      return run("systemSetupFacts", context, async (tx, who) => {
        const access = await readAccess(tx, who.organizationId, who.actor);
        if (!access.ok) return access;
        if (!access.value.systemManager) {
          return { ok: false, issues: [issue([], "not_permitted", NOT_PERMITTED_MESSAGE)] };
        }
        const [row] = await tx.rows<{ managers: number; email: string; name: string }>(sql`
          SELECT (SELECT count(*)::int FROM public.users
                  WHERE system_admin AND disabled_at IS NULL) AS managers,
                 (SELECT email FROM public.users WHERE id = ${access.userId}::uuid) AS email,
                 (SELECT name FROM public.organizations
                  WHERE id = ${who.organizationId}::uuid) AS name`);
        if (row === undefined) throw new Error("The setup's facts can't be read.");
        return {
          ok: true,
          value: Object.freeze({
            systemManagers: row.managers,
            email: row.email,
            organizationName: row.name,
          }),
        };
      });
    },
  };
}
