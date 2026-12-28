/**
 * One step down the catalogue (S-1620): what is filed directly under a
 * record, and the digital assets that show it. The recursive walks below a
 * collection join it once for each record they have reached.
 *
 * Written as `parent_id = x OR represents_id = x`, PostgreSQL reads the whole
 * catalogue again for every record reached once it guesses that a parent
 * holds many (a site with few collections, or one large one): 25 seconds and
 * more for a collection of 15,000 with their scans. Here each side is asked
 * of its own index. `BETWEEN x AND x` is `= x`, but the planner guesses the
 * same small number for it however the collections are shaped, so it keeps to
 * the index (a tenth of a second for the same collection).
 */
import type { OrganizationId } from "@oculus/core";
import { sql, type Sql } from "./sql.js";

/**
 * `LATERAL (…)`, to follow `CROSS JOIN` and be given a name: the records one
 * step below `above` (a column of what it is joined to), each once, with
 * `id`, `workflow_state` and `via` (`part`, filed under it, or `scan`). With
 * `items` false, items (objects) filed there are left out: they inherit
 * nothing from it (D-373).
 */
export function oneBelow(
  organizationId: OrganizationId | string,
  above: Sql,
  options: { readonly items?: boolean } = {},
): Sql {
  return sql`LATERAL (
        SELECT p.id, p.workflow_state, 'part' AS via FROM public.records p
        WHERE p.organization_id = ${organizationId}::uuid
          AND p.parent_id BETWEEN ${above} AND ${above}
          ${options.items === false ? sql`AND p.kind <> 'object'` : sql``}
        UNION ALL
        SELECT s.id, s.workflow_state, 'scan' FROM public.records s
        WHERE s.organization_id = ${organizationId}::uuid
          AND s.represents_id BETWEEN ${above} AND ${above})`;
}
