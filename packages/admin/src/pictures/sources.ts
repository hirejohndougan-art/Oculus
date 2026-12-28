/**
 * What the picture screens ask the server (S-2750 to S-2770): an item's own
 * words for a page, a new picture with its citation, and one fetched by its
 * web address. A picture is uploaded as one nobody is sure may be shown, so
 * if its citation then fails to save it is on no live page.
 */
import {
  citedSource,
  withoutPart,
  type CitedSource,
  type PictureCitation,
} from "@oculus/core/picture-citation";
import { api, uploadFile } from "../api";
import "../builder/words";
import { t } from "../i18n";
import type { SiteMedia } from "../sitedesign/types";

export interface RecordWords {
  readonly caption: string;
  readonly source: string;
  readonly entry: string;
}

export const mediaPath = (siteId: string) => `/api/sites/${encodeURIComponent(siteId)}/media`;
export const contentOf = (siteId: string, mediaId: string) =>
  `${mediaPath(siteId)}/${encodeURIComponent(mediaId)}/content`;

/** What an item visitors see says of itself; refused (404) for any other. */
export const recordWords = async (siteId: string, recordId: string): Promise<RecordWords> =>
  (
    await api<{ source: RecordWords }>(
      `/api/sites/${encodeURIComponent(siteId)}/shown-records/${encodeURIComponent(recordId)}/source`,
    )
  ).source;

export const listMedia = async (siteId: string): Promise<readonly SiteMedia[]> =>
  (await api<{ media: readonly SiteMedia[] }>(mediaPath(siteId))).media;

/** Uploads a picture, off every live page until `citeMedia` answers for it. */
export const uploadPicture = async (
  siteId: string,
  file: File,
  description: string,
): Promise<SiteMedia> =>
  (
    await uploadFile<{ media: SiteMedia }>(
      `${mediaPath(siteId)}?description=${encodeURIComponent(description)}&unsure=1`,
      file,
      { site: siteId },
    )
  ).media;

export const citeMedia = async (
  siteId: string,
  media: SiteMedia,
  description: string,
  citation: PictureCitation,
): Promise<SiteMedia> =>
  (
    await api<{ media: SiteMedia }>(
      `${mediaPath(siteId)}/${encodeURIComponent(media.id)}/citation`,
      { method: "PUT", body: { description, citation }, ifMatch: media.version },
    )
  ).media;

export const pictureFromAddress = async (siteId: string, address: string): Promise<SiteMedia> =>
  (await api<{ media: SiteMedia }>(`${mediaPath(siteId)}/from-address`, { body: { address } }))
    .media;

export const removeMedia = (siteId: string, mediaId: string): Promise<unknown> =>
  api(`${mediaPath(siteId)}/${encodeURIComponent(mediaId)}`, { method: "DELETE" });

/** What a citation says under its picture, in the person's own language here. */
export const citedHere = (citation: PictureCitation): CitedSource | undefined => {
  try {
    return citedSource(citation, (from) => t("builder.bp.pick.source_is", { from }));
  } catch {
    // An address still being typed.
    return citedSource(withoutPart(citation, "url"), (from) =>
      t("builder.bp.pick.source_is", { from }),
    );
  }
};

/** Whether visitors may be shown it: nobody said they weren't sure. */
export const mayShow = (citation: PictureCitation): boolean => citation.permission !== "unsure";
export const usable = (media: SiteMedia): boolean =>
  media.scan === "clean" || media.scan === "not_scanned";
