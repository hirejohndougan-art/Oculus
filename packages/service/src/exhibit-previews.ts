/**
 * A link that shows an exhibit before it is published, without signing in
 * (T-207l, D-1080): made and turned off by a site manager (the caller has
 * checked), one at a time for an exhibit, for 30 days at most. What it shows
 * is the public host's to draw, through the database's own functions
 * (`readPreviewPage`). Loaded on demand; inside the caller's transaction.
 */
import { issue, type OrganizationId, type SiteId, type UserId } from "@oculus/core";
import type { Queryable } from "@oculus/db";
import {
  MAX_PREVIEW_DAYS,
  addExhibitPreview,
  endExhibitPreview,
  exhibitParts,
  newPreviewSecret,
  previewSecretHash,
  readExhibitPreview,
  type ExhibitPreview,
} from "@oculus/db/on-demand";
import type { ServiceRefusal } from "./service.js";
import type { SiteExhibitView } from "./site-exhibits.js";

interface Where {
  readonly tx: Queryable;
  readonly org: OrganizationId;
  readonly site: SiteId;
  readonly by: UserId;
}

/** A link just made: the only time its secret is given to anyone. */
export interface MadePreview {
  readonly preview: ExhibitPreview;
  readonly secret: string;
}

const refusal = (path: string, code: string, message: string): ServiceRefusal => ({
  ok: false,
  issues: [issue([path], code, message)],
});

export async function readPreview(
  { tx, org, site }: Where,
  exhibitId: string,
): Promise<{ readonly ok: true; readonly value: ExhibitPreview | null }> {
  return { ok: true, value: (await readExhibitPreview(tx, org, site, exhibitId)) ?? null };
}

export async function makePreview(
  { tx, org, site, by }: Where,
  exhibit: SiteExhibitView,
  days: unknown,
): Promise<{ readonly ok: true; readonly value: MadePreview } | ServiceRefusal> {
  if (typeof days !== "number" || !Number.isInteger(days) || days < 1 || days > MAX_PREVIEW_DAYS) {
    return refusal(
      "days",
      "invalid_lifetime",
      `A preview link works for 1 to ${String(MAX_PREVIEW_DAYS)} days.`,
    );
  }
  if (exhibit.removed) {
    return refusal(
      "exhibitId",
      "nothing_to_show",
      "This exhibit's draft takes it off the site, so a link would show nothing.",
    );
  }
  const parts = await exhibitParts(tx, org, site, exhibit.id);
  if (parts.some((p) => p.id === exhibit.exhibit.coverPageId && p.waiting)) {
    return refusal(
      "exhibitId",
      "nothing_to_show",
      "The exhibit's main page is still marked as a draft, so a link would show nothing. Mark it as ready first.",
    );
  }
  const secret = newPreviewSecret();
  const hash = previewSecretHash(secret);
  if (hash === undefined) throw new Error("A new preview link has no hash.");
  await addExhibitPreview(tx, org, site, exhibit.id, { hash, days, by });
  const preview = await readExhibitPreview(tx, org, site, exhibit.id);
  if (preview === undefined) throw new Error("A new preview link wasn't kept.");
  return { ok: true, value: Object.freeze({ preview, secret }) };
}

export async function endPreview(
  { tx, org, site, by }: Where,
  exhibitId: string,
): Promise<{ readonly ok: true; readonly value: null }> {
  await endExhibitPreview(tx, org, site, exhibitId, by);
  return { ok: true, value: null };
}
