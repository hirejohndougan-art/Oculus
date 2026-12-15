/**
 * Edit mode for one of the site's own pages: where the public site's edit
 * bar's Edit page leads (`/sites/:siteId/design/pages/:pageId`, T-087b).
 *
 * Since the switch-over (T-131u2, D-247) every page is edited in the page
 * builder, so this address sends the browser straight on to the builder
 * (`…/pages/:pageId/builder`), keeping the edit bar's links working. The
 * builder makes the same checks this screen did (only the site's managers
 * and system managers; a page that is no longer there), and offers a page
 * still on the simple editor "Switch this page to the builder", drawn the
 * same. The simple block editor that used to live here is retired.
 */
import { Navigate, useParams } from "react-router";

/** Sites › Design › edit mode for one page: the page builder. */
export function PageEditor() {
  const { siteId = "", pageId = "" } = useParams();
  return (
    <Navigate
      replace
      to={`/sites/${encodeURIComponent(siteId)}/design/pages/${encodeURIComponent(pageId)}/builder`}
    />
  );
}
