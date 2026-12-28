/**
 * The media browser (S-2810; John, 2026-12-27: "the media part needs to have
 * a media browser"): a site's own pictures and those of the archive it uses
 * or keeps, their folders, and everywhere each is used. Loaded on first use.
 *
 * **Who.** As a site's media (site-media.ts): `site.settings` on that site.
 * A record's picture is named, listed and kept only for someone who may view
 * the record; it is always the record's own, shown to visitors only where
 * the record is. A folder changes no address and hides nothing.
 */
import { randomUUID } from "node:crypto";
import { isRecordId, issue, type RecordId, type SiteId } from "@oculus/core";
import { listSiteMedia as listStored, readSiteMedia, type Queryable } from "@oculus/db";
import {
  MAX_ARCHIVE_PICTURES,
  MAX_MEDIA_FOLDERS,
  deleteMediaFolder,
  dropArchivePicture,
  fileSiteMedia,
  insertMediaFolder,
  keepArchivePicture,
  listArchivePictures,
  listMediaFolders,
  otherUsesOfMedia,
  pageUsesOfRecords,
  plainRecordTitles,
  renameMediaFolder,
  type MediaFolder,
} from "@oculus/db/on-demand";
import { RecordAccess, readAccess } from "./access.js";
import type { Runner } from "./admin.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";
import { UNKNOWN_MEDIA, managedSite } from "./site-media.js";

/** One place on the site a picture is used, named for the people who edit it. */
export interface PictureUse {
  readonly kind:
    "page" | "global" | "exhibit" | "header_footer" | "draft" | "search" | "person" | "news";
  /** The page's, block's or exhibit's ID and name, the person's name, or the post's title. */
  readonly id?: string;
  readonly name?: string;
  /** Visitors see it there now. */
  readonly live: boolean;
  /** The exhibit a page is in. */
  readonly exhibit?: { readonly id: string; readonly name: string };
}

export interface ArchivePictureView {
  readonly recordId: string;
  readonly title: string;
  readonly folderId: string | null;
  /** Kept here by someone; otherwise only used on one of the site's pages. */
  readonly kept: boolean;
}

export interface SitePictures {
  readonly folders: readonly MediaFolder[];
  readonly archive: readonly ArchivePictureView[];
  /** Everywhere each picture is used, by its ID (the media's or the record's); left out where nowhere. */
  readonly uses: Readonly<Record<string, readonly PictureUse[]>>;
}

export interface SitePictureOperations {
  /** The site's folders, the archive's pictures it has, and where every picture is used. */
  sitePictures(context: unknown, siteId: unknown): Promise<ServiceResult<SitePictures>>;
  /** Makes a folder (`folderId` null) or gives one another name. */
  saveMediaFolder(
    context: unknown,
    siteId: unknown,
    folderId: unknown,
    input: { readonly name: unknown },
  ): Promise<ServiceResult<MediaFolder>>;
  /** Takes a folder away; what was in it is in none. */
  removeMediaFolder(
    context: unknown,
    siteId: unknown,
    folderId: unknown,
  ): Promise<ServiceResult<{ readonly removed: true }>>;
  /** Puts one of the site's own pictures in a folder, or in none (null). */
  fileMediaPicture(
    context: unknown,
    siteId: unknown,
    mediaId: unknown,
    folderId: unknown,
  ): Promise<ServiceResult<{ readonly folderId: string | null }>>;
  /** Keeps a record's picture among the site's, in a folder or in none. */
  keepArchivePicture(
    context: unknown,
    siteId: unknown,
    recordId: unknown,
    folderId: unknown,
  ): Promise<ServiceResult<{ readonly folderId: string | null }>>;
  /** Keeps it no longer; pages that use it still do. */
  dropArchivePicture(
    context: unknown,
    siteId: unknown,
    recordId: unknown,
  ): Promise<ServiceResult<{ readonly removed: true }>>;
}

const refusal = (path: readonly (string | number)[], code: string, message: string) =>
  ({ ok: false, issues: [issue(path, code, message)] }) satisfies ServiceRefusal;
const UNKNOWN_FOLDER = () =>
  refusal(["folderId"], "unknown_folder", "This site has no such folder.");
const UNKNOWN_RECORD = () => refusal(["recordId"], "unknown_record", "There is no such record.");

export const MAX_FOLDER_NAME = 60;
const folderName = (value: unknown): string | undefined => {
  if (typeof value !== "string") return undefined;
  const name = value.normalize("NFC").replace(/\s+/g, " ").trim();
  return name === "" || Array.from(name).length > MAX_FOLDER_NAME || /\p{Cc}/u.test(name)
    ? undefined
    : name;
};

export function sitePictureOperations(run: Runner): SitePictureOperations {
  type Who = Parameters<Parameters<Runner>[2]>[1];

  /** The folder asked for: one of the site's, or null for none. */
  async function folderOf(
    tx: Queryable,
    who: Who,
    siteId: SiteId,
    folderId: unknown,
  ): Promise<{ readonly ok: true; readonly id: string | null } | ServiceRefusal> {
    if (folderId === null) return { ok: true, id: null };
    const found = (await listMediaFolders(tx, who.organizationId, siteId)).find(
      (f) => f.id === folderId,
    );
    return found === undefined ? UNKNOWN_FOLDER() : { ok: true, id: found.id };
  }

  /** Those of these records the person may view. */
  async function viewable(tx: Queryable, who: Who, ids: readonly RecordId[]) {
    const access = await readAccess(tx, who.organizationId, who.actor);
    if (!access.ok) return new Set<RecordId>();
    const checker = new RecordAccess(tx, who.organizationId, access.value, "read");
    return checker.allowedAmongUnlocked([...ids], []);
  }

  return {
    sitePictures(context, siteId) {
      return run("sitePictures", context, async (tx, who) => {
        const site = await managedSite(tx, who, siteId);
        if (!site.ok) return site;
        const org = who.organizationId;
        const [folders, media, archive] = [
          await listMediaFolders(tx, org, site.siteId),
          await listStored(tx, org, site.siteId),
          await listArchivePictures(tx, org, site.siteId),
        ];
        const may = await viewable(
          tx,
          who,
          archive.map((a) => a.recordId as RecordId),
        );
        const titles = await plainRecordTitles(tx, org, [...may]);
        const shown = archive.flatMap(({ recordId, folderId, kept }) => {
          const title = titles.get(recordId);
          return title === undefined ? [] : [Object.freeze({ recordId, title, folderId, kept })];
        });
        const mediaIds = media.map((m) => m.id);
        const uses: Record<string, PictureUse[]> = {};
        const add = (id: string, use: PictureUse) => {
          (uses[id] ??= []).push(Object.freeze(use));
        };
        const all = [...mediaIds, ...shown.map((a) => a.recordId)];
        for (const use of await pageUsesOfRecords(tx, org, all, site.siteId)) {
          const exhibit = use.live ? use.liveExhibit : use.nextExhibit;
          add(use.recordId, {
            kind: use.kind,
            id: use.id,
            name: (use.live ? use.liveName : use.nextName) ?? "",
            live: use.live,
            ...(exhibit === null || use.kind === "exhibit" ? {} : { exhibit }),
          });
        }
        for (const { id, kind, live, name } of await otherUsesOfMedia(
          tx,
          org,
          site.siteId,
          mediaIds,
        ))
          add(id, { kind, live, ...(name === null ? {} : { name }) });
        return {
          ok: true,
          value: Object.freeze({ folders, archive: Object.freeze(shown), uses }),
        };
      });
    },

    saveMediaFolder(context, siteId, folderId, input) {
      return run("saveMediaFolder", context, async (tx, who) => {
        const site = await managedSite(tx, who, siteId);
        if (!site.ok) return site;
        const name = folderName(input.name);
        if (name === undefined) {
          return refusal(
            ["name"],
            "invalid_name",
            `Name the folder in at most ${String(MAX_FOLDER_NAME)} characters.`,
          );
        }
        // One change of a site's folders at a time, so two can't take the same name.
        const org = who.organizationId;
        const folders = await listMediaFolders(tx, org, site.siteId, true);
        const same = folders.find((f) => f.name.toLowerCase() === name.toLowerCase());
        if (same !== undefined && same.id !== folderId)
          return refusal(["name"], "name_taken", "There is a folder with that name already.");
        if (folderId === null) {
          if (folders.length >= MAX_MEDIA_FOLDERS) {
            return refusal(
              ["name"],
              "too_many_folders",
              `A site has at most ${String(MAX_MEDIA_FOLDERS)} folders.`,
            );
          }
          const folder = Object.freeze({ id: randomUUID(), name });
          await insertMediaFolder(tx, org, site.siteId, folder);
          return { ok: true, value: folder };
        }
        const found = folders.find((f) => f.id === folderId);
        if (found === undefined) return UNKNOWN_FOLDER();
        const folder = Object.freeze({ id: found.id, name });
        await renameMediaFolder(tx, org, site.siteId, folder);
        return { ok: true, value: folder };
      });
    },

    removeMediaFolder(context, siteId, folderId) {
      return run(
        "removeMediaFolder",
        context,
        async (tx, who): Promise<ServiceResult<{ readonly removed: true }>> => {
          const site = await managedSite(tx, who, siteId);
          if (!site.ok) return site;
          const folder = await folderOf(tx, who, site.siteId, folderId);
          if (!folder.ok) return folder;
          if (folder.id === null) return UNKNOWN_FOLDER();
          await deleteMediaFolder(tx, who.organizationId, site.siteId, folder.id, who.actor);
          return { ok: true, value: Object.freeze({ removed: true as const }) };
        },
      );
    },

    fileMediaPicture(context, siteId, mediaId, folderId) {
      return run("fileMediaPicture", context, async (tx, who) => {
        const site = await managedSite(tx, who, siteId);
        if (!site.ok) return site;
        const org = who.organizationId;
        const media =
          typeof mediaId === "string"
            ? await readSiteMedia(tx, org, site.siteId, mediaId, { lock: true })
            : undefined;
        if (media === undefined) return UNKNOWN_MEDIA();
        const folder = await folderOf(tx, who, site.siteId, folderId);
        if (!folder.ok) return folder;
        if (media.folderId !== folder.id)
          await fileSiteMedia(tx, org, site.siteId, media.id, folder.id, who.actor);
        return { ok: true, value: Object.freeze({ folderId: folder.id }) };
      });
    },

    keepArchivePicture(context, siteId, recordId, folderId) {
      return run("keepArchivePicture", context, async (tx, who) => {
        const site = await managedSite(tx, who, siteId);
        if (!site.ok) return site;
        // One they may not view is as one there isn't.
        if (typeof recordId !== "string" || !isRecordId(recordId)) return UNKNOWN_RECORD();
        if (!(await viewable(tx, who, [recordId])).has(recordId)) return UNKNOWN_RECORD();
        const folder = await folderOf(tx, who, site.siteId, folderId);
        if (!folder.ok) return folder;
        const org = who.organizationId;
        const listed = await listArchivePictures(tx, org, site.siteId);
        if (listed.length >= MAX_ARCHIVE_PICTURES && !listed.some((a) => a.recordId === recordId))
          return refusal(
            ["siteId"],
            "too_many_pictures",
            `A site keeps at most ${String(MAX_ARCHIVE_PICTURES)} pictures of the archive.`,
          );
        await keepArchivePicture(tx, org, site.siteId, recordId, folder.id);
        return { ok: true, value: Object.freeze({ folderId: folder.id }) };
      });
    },

    dropArchivePicture(context, siteId, recordId) {
      return run(
        "dropArchivePicture",
        context,
        async (tx, who): Promise<ServiceResult<{ readonly removed: true }>> => {
          const site = await managedSite(tx, who, siteId);
          if (!site.ok) return site;
          if (
            typeof recordId !== "string" ||
            !isRecordId(recordId) ||
            !(await dropArchivePicture(tx, who.organizationId, site.siteId, recordId))
          )
            return UNKNOWN_RECORD();
          return { ok: true, value: Object.freeze({ removed: true as const }) };
        },
      );
    },
  };
}
