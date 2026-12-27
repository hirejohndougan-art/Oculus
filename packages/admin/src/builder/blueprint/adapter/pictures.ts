/**
 * Where the admin shows a page's pictures from (T-199c): a record's image as
 * its thumbnail, whose file has to be looked up once, and the site's own
 * pictures by their ID. Never the public address: a draft may show a record
 * that isn't public yet.
 */
import type { PictureValue } from "@oculus/core/blueprint";
import { api } from "../../../api";

interface RecordFile {
  readonly id: string;
  readonly mediaType?: string;
}

export class Pictures {
  private readonly siteId: string;
  /** Whether items public on the organization's other sites may be shown: an exhibit's page (T-207j). */
  readonly fromOtherSites: boolean;
  private readonly records = new Map<string, string>();

  /** Only what visitors see (T-207f): for someone who may edit an exhibit, and see no records. */
  readonly shownOnly: boolean;

  constructor(siteId: string, fromOtherSites = false, shownOnly = false) {
    this.siteId = siteId;
    this.shownOnly = shownOnly;
    this.fromOtherSites = fromOtherSites;
  }

  /** The address, or "" when the record has no image or hasn't been looked up. */
  url(picture: PictureValue): string {
    if (picture.recordId !== undefined) return this.records.get(picture.recordId) ?? "";
    const site = encodeURIComponent(this.siteId);
    const media = encodeURIComponent(picture.mediaId);
    return this.shownOnly
      ? `/api/sites/${site}/shown-images/${media}`
      : `/api/sites/${site}/media/${media}/content`;
  }

  /** Looks up the records among `value`'s pictures that aren't known yet. */
  async know(value: unknown): Promise<void> {
    const wanted = new Set<string>();
    collect(value, wanted);
    await Promise.all(
      [...wanted].filter((id) => !this.records.has(id)).map((id) => this.lookUp(id)),
    );
  }

  private async lookUp(id: string): Promise<void> {
    let url = "";
    if (this.shownOnly) {
      const picture = `/api/sites/${encodeURIComponent(this.siteId)}/shown-records/${encodeURIComponent(id)}/picture`;
      const found = await fetch(picture, { method: "HEAD" }).catch(() => undefined);
      if (found?.ok === true) url = picture;
    } else {
      try {
        const path = `/api/records/${encodeURIComponent(id)}/files`;
        const { files } = await api<{ files: readonly RecordFile[] }>(path, { site: this.siteId });
        const image = files.find((f) => f.mediaType?.startsWith("image/") === true);
        if (image) url = `${path}/${encodeURIComponent(image.id)}/thumbnail?size=medium`;
      } catch {
        // A record that was deleted or can't be read shows as no picture.
      }
    }
    if (url === "" && this.fromOtherSites) {
      const path = `/api/sites/${encodeURIComponent(this.siteId)}/other-sites/${encodeURIComponent(id)}`;
      try {
        const { item } = await api<{ item: { readonly picture: boolean } }>(path);
        if (item.picture) url = `${path}/picture`;
      } catch {
        // Not public on another site either: no picture, as visitors see none.
      }
    }
    this.records.set(id, url);
  }
}

/** Every picture's record in a page's settings: as stored, or as the editor holds it (`record:<ID>`). */
function collect(value: unknown, out: Set<string>): void {
  if (Array.isArray(value)) {
    for (const item of value) collect(item, out);
    return;
  }
  if (typeof value !== "object" || value === null) return;
  const v = value as Record<string, unknown>;
  // A link to a record has a type; a picture is only its record and description.
  if (typeof v.recordId === "string" && v.type === undefined) out.add(v.recordId);
  if (typeof v.id === "string" && v.id.startsWith("record:")) out.add(v.id.slice(7));
  for (const item of Object.values(v)) collect(item, out);
}
