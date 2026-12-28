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

/* ---------------- the media browser (S-2810) ---------------- */

export interface PictureUse {
  readonly kind:
    "page" | "global" | "exhibit" | "header_footer" | "draft" | "search" | "person" | "news";
  readonly name?: string;
  readonly live: boolean;
  readonly exhibit?: { readonly id: string; readonly name: string };
}
export interface MediaFolder {
  readonly id: string;
  readonly name: string;
}
interface SitePictures {
  readonly folders: readonly MediaFolder[];
  readonly archive: readonly {
    readonly recordId: string;
    readonly title: string;
    readonly folderId: string | null;
    readonly kept: boolean;
  }[];
  readonly uses: Readonly<Record<string, readonly PictureUse[]>>;
}

/** One picture in the browser: the site's own, or an item's of the archive. */
export interface Picture {
  /** `media:<ID>` or `record:<ID>`, as the page builder names them. */
  readonly key: string;
  readonly name: string;
  readonly folderId: string | null;
  readonly uses: readonly PictureUse[];
  readonly media?: SiteMedia;
  readonly record?: { readonly id: string; readonly kept: boolean };
}
export interface Library {
  readonly folders: readonly MediaFolder[];
  readonly pictures: readonly Picture[];
}

export const libraryKey = (siteId: string) => ["site-media", siteId, "library"] as const;

/** Every picture the site has, with its folder and where it is used. */
export async function readLibrary(siteId: string): Promise<Library> {
  const [media, { folders, archive, uses }] = await Promise.all([
    listMedia(siteId),
    api<SitePictures>(`/api/sites/${encodeURIComponent(siteId)}/pictures`),
  ]);
  return {
    folders,
    pictures: [
      ...media.map((m) => ({
        key: `media:${m.id}`,
        name: m.citation.title ?? m.description,
        folderId: m.folderId ?? null,
        uses: uses[m.id] ?? [],
        media: m,
      })),
      ...archive.map((a) => ({
        key: `record:${a.recordId}`,
        name: a.title,
        folderId: a.folderId,
        uses: uses[a.recordId] ?? [],
        record: { id: a.recordId, kept: a.kept },
      })),
    ],
  };
}

/** Puts a picture in a folder, or in none; the archive's is kept among the site's from then on. */
export const filePicture = (siteId: string, key: string, folderId: string | null) => {
  const [kind = "", id = ""] = key.split(":");
  const site = `/api/sites/${encodeURIComponent(siteId)}`;
  return api(
    kind === "media"
      ? `${site}/media/${encodeURIComponent(id)}/folder`
      : `${site}/pictures/archive/${encodeURIComponent(id)}`,
    { method: "PUT", body: { folderId } },
  );
};
export const dropArchive = (siteId: string, recordId: string) =>
  api(`/api/sites/${encodeURIComponent(siteId)}/pictures/archive/${encodeURIComponent(recordId)}`, {
    method: "DELETE",
  });
export const saveFolder = (siteId: string, id: string | undefined, name: string) =>
  api<MediaFolder>(
    `/api/sites/${encodeURIComponent(siteId)}/picture-folders${id === undefined ? "" : `/${encodeURIComponent(id)}`}`,
    { method: id === undefined ? "POST" : "PUT", body: { name } },
  );
export const removeFolder = (siteId: string, id: string) =>
  api(`/api/sites/${encodeURIComponent(siteId)}/picture-folders/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
export const replaceMedia = async (siteId: string, media: SiteMedia, file: File) =>
  (
    await uploadFile<{ media: SiteMedia }>(
      `${mediaPath(siteId)}/${encodeURIComponent(media.id)}/replace`,
      file,
      { site: siteId, ifMatch: media.version },
    )
  ).media;

/** The most a picture's file may be (core's site media limit), said before anything is sent. */
export const MAX_PICTURE_BYTES = 5 * 1024 * 1024;

/** "14 KB", "3.1 MB": a file's size for people. */
export function sizeText(bytes: number): string {
  if (bytes < 1024) return t("builder.pictures.bytes", { bytes });
  if (bytes < 1024 * 1024) return t("builder.pictures.kb", { size: (bytes / 1024).toFixed(0) });
  return t("builder.pictures.mb", { size: (bytes / (1024 * 1024)).toFixed(1) });
}

/** Where a picture is used, as a person would say it. */
export function placeText(use: PictureUse): string {
  const name = use.name ?? "";
  const where =
    use.kind === "header_footer"
      ? t("builder.pictures.use.header_footer")
      : use.kind === "draft"
        ? t("builder.pictures.use.draft")
        : use.kind === "search"
          ? t("builder.pictures.use.search")
          : use.kind === "person"
            ? t("builder.pictures.use.person", { name })
            : use.kind === "news"
              ? t("builder.pictures.use.news", { name })
              : use.kind === "exhibit"
                ? t("builder.pictures.use.exhibit", { name })
                : use.kind === "global"
                  ? t("builder.pictures.use.global", { name })
                  : use.exhibit === undefined
                    ? t("builder.pictures.use.page", { name })
                    : t("builder.pictures.use.exhibit_page", { exhibit: use.exhibit.name, name });
  return use.live || use.kind === "draft" ? where : t("builder.pictures.use.not_live", { where });
}
