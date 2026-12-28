/**
 * The pictures of an authority's card (S-2880, D-1440): what the staff API
 * answers, and which part of a picture its frame shows. The server decides
 * which pictures there are and who may choose the main one.
 *
 * STAFF ONLY. Every value is data, shown as text.
 */
import { useQuery } from "@tanstack/react-query";
import {
  adjustedBox,
  adjustedImageSize,
  type ImageAdjustment,
} from "@oculus/core/image-adjustments";
import { middlePart, partAround } from "@oculus/core/main-picture-parts";
import { api } from "../api";
import type { PhotoSize } from "../photoviewer/DrawnPhoto";
import type { TagRegion } from "../phototags/model";

export interface AuthorityPhoto {
  readonly fileId: string;
  /** The digital asset holding it. */
  readonly recordId: string;
  readonly title: string;
  /** The item it shows, when it is of one the person may see. */
  readonly itemId?: string;
  readonly state: string;
  readonly source: "own" | "tagged" | "linked";
  /** Where the person is tagged, in fractions of the file as uploaded. */
  readonly tag?: TagRegion;
  readonly adjust?: ImageAdjustment;
}

export interface AuthorityPhotosReply {
  readonly photos: readonly AuthorityPhoto[];
  readonly more: boolean;
  readonly main?: { readonly fileId: string; readonly chosen: boolean; readonly part?: TagRegion };
  readonly canChange: boolean;
}

export const authorityPhotosKey = (siteId: string, recordId: string) =>
  ["authority-photos", siteId, recordId] as const;

export function useAuthorityPhotos(siteId: string, recordId: string) {
  return useQuery({
    queryKey: authorityPhotosKey(siteId, recordId),
    queryFn: () =>
      api<AuthorityPhotosReply>(`/api/authorities/${encodeURIComponent(recordId)}/photos`, {
        site: siteId,
      }),
    refetchOnWindowFocus: false,
    retry: false,
  });
}

/** The size of a picture as shown, from its file's: turned and cropped by its recipe. */
export function shownSize(photo: AuthorityPhoto, file: PhotoSize): PhotoSize {
  return (photo.adjust === undefined ? undefined : adjustedImageSize(photo.adjust, file)) ?? file;
}

/**
 * The part the frame shows when nobody chose one, in fractions of the
 * picture as shown: around the person where they are tagged, else its middle.
 */
export function partFor(photo: AuthorityPhoto, file: PhotoSize): TagRegion {
  const size = shownSize(photo, file);
  const { tag } = photo;
  if (tag === undefined) return middlePart(size);
  if (photo.adjust === undefined) return partAround(size, tag);
  const moved = adjustedBox(photo.adjust, file, {
    x: tag.x * file.width,
    y: tag.y * file.height,
    width: tag.w * file.width,
    height: tag.h * file.height,
  });
  return moved === undefined
    ? middlePart(size)
    : partAround(moved.size, {
        x: moved.box.x / moved.size.width,
        y: moved.box.y / moved.size.height,
        w: moved.box.width / moved.size.width,
        h: moved.box.height / moved.size.height,
      });
}
