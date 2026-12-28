/**
 * Mending a broken link where it is listed (S-2860): sent somewhere else, or
 * taken off, in the design's draft, through the same saves and checks as the
 * screen it is changed on. Nothing visitors see changes until that draft is
 * published. Loaded on demand.
 */
import { isRecordId, issue, type Issue } from "@oculus/core";
import type { LinkTo } from "@oculus/db/link-checks";
import type { RecordService } from "@oculus/service";

type Result = { readonly ok: true } | { readonly ok: false; readonly issues: readonly Issue[] };

const refusal = (path: string, code: string, message: string): Result => ({
  ok: false,
  issues: [issue([path], code, message)],
});
const GONE = () =>
  refusal(
    "target",
    "nothing_to_fix",
    "This link isn't there in your draft any more. Look at the list again.",
  );

/** Where it is to go, as asked for (untrusted); undefined when that is neither. */
function linkOf(to: unknown): LinkTo | null | undefined {
  if (to === null) return null;
  if (typeof to !== "object") return undefined;
  const { url, pageId } = to as { readonly url?: unknown; readonly pageId?: unknown };
  if (typeof url === "string" && pageId === undefined) {
    return /^https?:\/\/[^\s]+$/i.test(url.trim()) ? { type: "url", url: url.trim() } : undefined;
  }
  return url === undefined && isRecordId(pageId) ? { type: "page", pageId } : undefined;
}

export async function fixBrokenLink(
  service: RecordService,
  context: unknown,
  siteId: string,
  body: Readonly<Record<string, unknown>>,
): Promise<Result> {
  const { place, kind, target } = body;
  const to = linkOf(body.to);
  if (to === undefined) {
    return refusal(
      "to",
      "invalid_link",
      "Give a whole web address, such as https://example.org/page, or choose one of the site's pages.",
    );
  }
  if (
    typeof place !== "string" ||
    typeof target !== "string" ||
    (kind !== "url" && kind !== "record" && kind !== "page")
  ) {
    return GONE();
  }
  const { changeLink } = await import("@oculus/db/link-checks");
  const mended = (document: unknown) => {
    const { document: next, changed } = changeLink(document, { kind, target }, to);
    return changed === 0 ? undefined : next;
  };
  const [where = "", key = ""] = place.split("/");

  if (where === "page" || where === "global" || where === "exhibit") {
    const read = await service.readSitePage(context, siteId, key);
    if (!read.ok) return read;
    const document = mended(read.value.document);
    if (document === undefined || read.value.kind !== where) return GONE();
    const list = { page: "pages", global: "globals", exhibit: "exhibits" }[where];
    const saved = await service.saveSitePageChanges(context, siteId, {
      [list]: [document],
      versions: { [key]: read.value.version },
    });
    return saved.ok ? { ok: true } : saved;
  }

  const drafts = await service.readSiteDesignDraft(context, siteId);
  if (!drafts.ok) return drafts;
  if (where === "menu") {
    const live = await service.readSiteMenus(context, siteId);
    if (!live.ok) return live;
    const draft = drafts.value.menus;
    const menus = (draft?.menus ?? live.value.menus) as Readonly<Record<string, unknown>>;
    const menu = mended(menus[key]);
    if (menu === undefined) return GONE();
    const saved = await service.saveSiteMenusDraft(
      context,
      siteId,
      { ...menus, [key]: menu },
      { expectedVersion: draft?.version ?? 0 },
    );
    return saved.ok ? { ok: true } : saved;
  }
  const live = await service.readSiteHeaderFooter(context, siteId);
  if (!live.ok) return live;
  const draft = drafts.value.headerFooter;
  const now = (draft?.headerFooter ?? live.value.headerFooter) as unknown as Readonly<
    Record<string, unknown>
  >;
  const parts = (now.pageParts ?? {}) as Readonly<Record<string, unknown>>;
  const part = where === "arranged" ? mended(parts[key]) : mended(now[where]);
  if (part === undefined) return GONE();
  const saved = await service.saveSiteHeaderFooterDraft(
    context,
    siteId,
    where === "arranged"
      ? { ...now, pageParts: { ...parts, [key]: part } }
      : { ...now, [where]: part },
    { expectedVersion: draft?.version ?? 0 },
  );
  return saved.ok ? { ok: true } : saved;
}
