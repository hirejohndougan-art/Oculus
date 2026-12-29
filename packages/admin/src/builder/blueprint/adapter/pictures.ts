/**
 * Where the admin shows a page's pictures from (T-199c): a record's image as
 * its thumbnail, whose file has to be looked up once, and the site's own
 * pictures by their ID. Never the public address: a draft may show a record
 * that isn't public yet.
 */
import type { PictureValue } from "@oculus/core/blueprint";
import { ApiError, api } from "../../../api";
import { citedHere, listMedia, mayShow } from "../../../pictures/sources";
import type { SiteMedia } from "../../../sitedesign/types";
import type { PictureNote } from "./values";

interface RecordFile {
  readonly id: string;
  readonly mediaType?: string;
}

export class Pictures {
  private readonly siteId: string;
  /** Whether items public on the organization's other sites may be shown: an exhibit's page (T-207j). */
  readonly fromOtherSites: boolean;
  private readonly records = new Map<string, string>();

  /** The site's own pictures, for what each says of where it is from (S-2760). */
  private readonly media = new Map<string, SiteMedia | undefined>();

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

  /** Where one of the site's own is from, and whether it is on no live page yet; nothing for a record's. */
  note(picture: PictureValue): (PictureNote & { readonly href?: string }) | undefined {
    const media = picture.mediaId === undefined ? undefined : this.media.get(picture.mediaId);
    if (media === undefined) return undefined;
    const cited = citedHere(media.citation);
    return {
      ...(cited === undefined ? {} : { cited: { line: cited.line, entry: cited.entry } }),
      ...(cited?.href === undefined ? {} : { href: cited.href }),
      ...(mayShow(media.citation) ? {} : { held: true }),
    };
  }

  /** One just added, or changed, by the picker. */
  learn(media: SiteMedia): void {
    this.media.set(media.id, media);
  }

  /** Looks up the records and site pictures among `value`'s that aren't known yet. */
  async know(value: unknown): Promise<void> {
    const wanted = new Set<string>();
    const own = new Set<string>();
    collect(value, wanted, own);
    await Promise.all([
      ...[...wanted].filter((id) => !this.records.has(id)).map((id) => this.lookUp(id)),
      this.lookUpMedia([...own].filter((id) => !this.media.has(id))),
    ]);
  }

  private async lookUpMedia(ids: readonly string[]): Promise<void> {
    // Someone who may edit only an exhibit sees no citation here; visitors do.
    if (ids.length === 0 || this.shownOnly) return;
    try {
      for (const media of await listMedia(this.siteId)) this.media.set(media.id, media);
      // One that was deleted isn't asked for again.
      for (const id of ids) if (!this.media.has(id)) this.media.set(id, undefined);
    } catch {
      // The picture still shows; its source is asked for again next time.
    }
  }

  private async lookUp(id: string): Promise<void> {
    let url = "";
    // A server too busy, or no connection, says nothing of the picture: it is asked for again.
    let answered = true;
    const failed = (error: unknown) => {
      if (
        !(error instanceof ApiError) ||
        error.status === 429 ||
        error.status >= 500 ||
        error.status === 0
      )
        answered = false;
    };
    if (this.shownOnly) {
      const picture = `/api/sites/${encodeURIComponent(this.siteId)}/shown-records/${encodeURIComponent(id)}/picture`;
      const found = await fetch(picture, { method: "HEAD" }).catch(() => undefined);
      if (found?.ok === true) url = picture;
      else if (found === undefined || found.status === 429 || found.status >= 500) answered = false;
    } else {
      try {
        const path = `/api/records/${encodeURIComponent(id)}/files`;
        const { files } = await api<{ files: readonly RecordFile[] }>(path, { site: this.siteId });
        const image = files.find((f) => f.mediaType?.startsWith("image/") === true);
        if (image) url = `${path}/${encodeURIComponent(image.id)}/thumbnail?size=medium`;
      } catch (error) {
        // A record that was deleted or can't be read shows as no picture.
        failed(error);
      }
    }
    if (url === "" && this.fromOtherSites) {
      const path = `/api/sites/${encodeURIComponent(this.siteId)}/other-sites/${encodeURIComponent(id)}`;
      try {
        const { item } = await api<{ item: { readonly picture: boolean } }>(path);
        if (item.picture) url = `${path}/picture`;
      } catch (error) {
        // Not public on another site either: no picture, as visitors see none.
        failed(error);
      }
    }
    if (url !== "" || answered) this.records.set(id, url);
  }
}

/** Every picture in a page's settings, a record's or the site's own: as stored, or as the editor holds it (`record:<ID>`). */
function collect(value: unknown, out: Set<string>, own: Set<string>): void {
  if (Array.isArray(value)) {
    for (const item of value) collect(item, out, own);
    return;
  }
  if (typeof value !== "object" || value === null) return;
  const v = value as Record<string, unknown>;
  // A link to a record has a type; a picture is only its record and description.
  if (typeof v.recordId === "string" && v.type === undefined) out.add(v.recordId);
  if (typeof v.mediaId === "string" && v.type === undefined) own.add(v.mediaId);
  if (typeof v.id === "string" && v.id.startsWith("record:")) out.add(v.id.slice(7));
  if (typeof v.id === "string" && v.id.startsWith("media:")) own.add(v.id.slice(6));
  for (const item of Object.values(v)) collect(item, out, own);
}
