/**
 * Who sees the edit bar on a site at a path on the admin's own host (S-973,
 * D-970, updating D-166): whoever is signed in to the admin and may change
 * the site's design or edit its records, on every page, until they sign out.
 *
 * There the browser already sends the staff session with every public page
 * (D-230's accepted trade-off), so it is looked up and nothing more: read
 * only, as a background lookup, so reading the public site never keeps an
 * idle session alive. A request without the cookie asks the database
 * nothing. Loaded only when one comes (S-188's start-up budget). The bar still has no authority: its links lead into the admin,
 * which checks the session and permissions itself.
 */
import type { Database } from "@oculus/db";
import { resolveSession } from "@oculus/db";
import { contextFromSession, type RecordService } from "@oculus/service";
import type { EditorMay } from "./editor-bar.js";
import type { PublicSite } from "./public-sites.js";

/** What the person whose staff session `token` is may do on the site; `undefined`, no bar. */
export async function signedInMay(
  db: Database,
  service: Pick<RecordService, "siteAbilities">,
  token: string,
  site: PublicSite,
  onError: (error: unknown) => void,
): Promise<EditorMay | undefined> {
  const resolved = await resolveSession(db, token, { activity: false, onError });
  if (!resolved.ok || resolved.session.organizationId !== site.organizationId) return undefined;
  const able = await service.siteAbilities({
    ...contextFromSession(resolved.session),
    siteId: site.siteId,
  });
  if (!able.ok) return undefined;
  const may = { design: able.value.design, records: able.value.edit };
  return may.design || may.records ? may : undefined;
}
