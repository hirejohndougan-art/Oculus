/**
 * A site's own media through the service (T-088e1, D-171; storage:
 * migration 0232): images for the site's pages, such as banners, kept apart
 * from the catalog's files.
 *
 * **Who.** As the logo (D-138): `site.settings` on that site (system
 * managers and the site's managers); another organization's site, or one
 * the person can't manage, answers `unknown_site`, like a missing one, and
 * an image of another site answers `unknown_media`, like a missing one.
 *
 * **What.** A PNG, JPEG or WebP (by the bytes, never the name; never SVG,
 * which can carry script), at most 5 MiB and 8,000 pixels a side (read from
 * its header), with a required text description (D-027), at most 200 a
 * site. Its copy is the organization's content-addressed file (M-002,
 * D-086): in the quota, scanned for viruses (S-040) and freed only by the
 * purge (S-052), with the logo's intent-then-place steps, so a purge running
 * at the same time never takes a copy being placed. Removing an image logs
 * it; its copy stays until the purge.
 */
import { randomUUID } from "node:crypto";
import type { Readable } from "node:stream";
import {
  faviconProblem,
  isSiteId,
  issue,
  isUserId,
  permits,
  sniffMediaType,
  validateSiteSearchSettings,
  type OrganizationId,
  type SiteId,
  type UserId,
} from "@oculus/core";
import {
  countSiteMedia,
  deleteSiteMedia,
  insertSiteMedia,
  insertSiteMediaEvent,
  insertSystemEvent,
  isSiteMediaDescription,
  listSiteMedia as listStoredMedia,
  lockOrganizationFiles,
  organizationFileBytes,
  organizationHasContent,
  queueScan,
  readSiteMedia,
  readSiteSearch,
  replaceSiteMediaContent,
  scanState,
  scanStates,
  siteOfOrganization,
  SITE_MEDIA_MAX_BYTES,
  SITE_MEDIA_MAX_PER_SITE,
  SITE_MEDIA_MAX_SIDE,
  SITE_MEDIA_TYPES,
  updateSiteMediaCitation,
  updateSiteMediaDescription,
  type Queryable,
  type SiteMedia,
} from "@oculus/db";
import { readAccess } from "./access.js";
import type { Runner } from "./admin.js";
import type { FileStore, ReceivedFile } from "./file-store.js";
import type { FileScanQueue } from "./file-scans.js";
import { shownScanState, stillSignedIn, type FileScanState } from "./files.js";
import type { PictureCitation } from "@oculus/core/picture-citation";
import type { ServiceRefusal, ServiceResult } from "./service.js";
import { viewDimensions } from "./thumbnail-worker.js";

/** One of a site's media as staff see it. */
export interface SiteMediaView {
  readonly id: string;
  readonly size: number;
  readonly mediaType: string;
  readonly width: number;
  readonly height: number;
  readonly description: string;
  /** Where it came from (S-2760). One whose permission is `unsure` is on no live page. */
  readonly citation: PictureCitation;
  /** The folder it is in (S-2810), or null. */
  readonly folderId: string | null;
  /** Pass it as `expectedVersion` when changing the description. */
  readonly version: number;
  readonly setAt: string;
  /** Its content's virus scan (D-113). */
  readonly scan: FileScanState;
}

export interface SiteMediaContent {
  readonly media: SiteMedia;
  readonly open: () => Readable;
}

export interface SiteMediaOperations {
  /** The site's media, newest first. */
  listSiteMedia(
    context: unknown,
    siteId: unknown,
  ): Promise<ServiceResult<readonly SiteMediaView[]>>;
  /** Checked before a byte of a new image is received: who, the site's count, and its declared size. */
  mayAddSiteMedia(
    context: unknown,
    siteId: unknown,
    check: { readonly declaredBytes?: number; readonly replacing?: true },
  ): Promise<ServiceResult<{ readonly maxFileBytes: number; readonly usedBytes: number }>>;
  /** Adds a received image with its description. */
  addSiteMedia(
    context: unknown,
    siteId: unknown,
    received: ReceivedFile,
    options: {
      readonly description: unknown;
      readonly citation?: unknown;
      /** The uploader's session: refused `no_session` once it has ended (S-1680). */
      readonly sessionId?: string;
    },
  ): Promise<ServiceResult<SiteMediaView>>;
  /** Changes where an image came from, whole, and its description, from the version read (S-2760). */
  citeSiteMedia(
    context: unknown,
    siteId: unknown,
    mediaId: unknown,
    input: { readonly description: unknown; readonly citation: unknown },
    options: { readonly expectedVersion: unknown },
  ): Promise<ServiceResult<SiteMediaView>>;
  /** Puts a received image in another's place wherever it is used, from the version read (S-2810). */
  replaceSiteMedia(
    context: unknown,
    siteId: unknown,
    mediaId: unknown,
    received: ReceivedFile,
    options: { readonly expectedVersion: unknown; readonly sessionId?: string },
  ): Promise<ServiceResult<SiteMediaView>>;
  /** Changes an image's description, from the version read. */
  describeSiteMedia(
    context: unknown,
    siteId: unknown,
    mediaId: unknown,
    description: unknown,
    options: { readonly expectedVersion: unknown },
  ): Promise<ServiceResult<SiteMediaView>>;
  /** Removes an image (its copy stays until the purge). */
  removeSiteMedia(
    context: unknown,
    siteId: unknown,
    mediaId: unknown,
  ): Promise<ServiceResult<{ readonly removed: true }>>;
  /** An image's bytes, to show it (a scan the server won't send is refused as files are). */
  siteMediaContent(
    context: unknown,
    siteId: unknown,
    mediaId: unknown,
  ): Promise<ServiceResult<SiteMediaContent>>;
}

function refusal(path: (string | number)[], code: string, message: string): ServiceRefusal {
  return { ok: false, issues: [issue(path, code, message)] };
}

const UNKNOWN_SITE = (): ServiceRefusal =>
  refusal(["siteId"], "unknown_site", "There is no such site here.");
export const UNKNOWN_MEDIA = (): ServiceRefusal =>
  refusal(["mediaId"], "unknown_media", "This site has no such image.");
const NO_STORE = (): ServiceRefusal =>
  refusal(["files"], "files_unavailable", "Files can't be stored on this server.");
const BAD_DESCRIPTION = (): ServiceRefusal =>
  refusal(
    ["description"],
    "invalid_description",
    "Describe the image in words (what it shows), in at most 250 characters on one line.",
  );
const NOT_AN_IMAGE = (): ServiceRefusal =>
  refusal(
    ["file"],
    "not_a_media_image",
    "Site media is a PNG, JPEG or WebP image of at most 8,000 pixels a side whose size can be read from it.",
  );
const TOO_LARGE = (): ServiceRefusal =>
  refusal(["file"], "file_too_large", "An image for the site is at most 5 MB.");
const TOO_MANY = (): ServiceRefusal =>
  refusal(
    ["siteId"],
    "too_many_media",
    `A site holds at most ${String(SITE_MEDIA_MAX_PER_SITE)} images. Remove one first.`,
  );
const BAD_VERSION = (): ServiceRefusal =>
  refusal(
    ["options", "expectedVersion"],
    "invalid_version",
    "Give the image's version you started from as expectedVersion.",
  );
const CHANGED_MEANWHILE = (): ServiceRefusal =>
  refusal(
    ["options", "expectedVersion"],
    "version_conflict",
    "Someone else changed the image meanwhile. Read it again.",
  );
const expectedVersionOf = (
  options: { readonly expectedVersion: unknown } | undefined,
): number | undefined => {
  const expected = options?.expectedVersion;
  return typeof expected === "number" && Number.isSafeInteger(expected) && expected >= 1
    ? expected
    : undefined;
};
const QUOTA = (): ServiceRefusal =>
  refusal(["files"], "quota_exceeded", "Your organization has used all its space for files.");

const citationOf = async (
  input: unknown,
): Promise<ServiceRefusal | { ok: true; value: PictureCitation }> => {
  // Loaded with the first picture (S-188's start-up budget).
  const { checkPictureCitation } = await import("@oculus/core/picture-citation");
  const checked = checkPictureCitation(input);
  return checked.ok
    ? checked
    : { ok: false, issues: checked.issues.map((i) => ({ ...i, path: ["citation", ...i.path] })) };
};

/** The site, if it is the organization's and the person may manage its settings. */
export async function managedSite(
  tx: Queryable,
  who: { organizationId: OrganizationId; actor: string },
  siteId: unknown,
): Promise<{ ok: true; siteId: SiteId } | ServiceRefusal> {
  const access = await readAccess(tx, who.organizationId, who.actor);
  if (!access.ok) return access;
  if (!isSiteId(siteId) || !(await siteOfOrganization(tx, who.organizationId, siteId))) {
    return UNKNOWN_SITE();
  }
  // One the person can't manage answers like a missing one.
  if (!permits(access.value, "site.settings", { on: "site", siteId })) return UNKNOWN_SITE();
  return { ok: true, siteId };
}

export function siteMediaOperations(
  run: Runner,
  store: FileStore | undefined,
  scans: FileScanQueue | undefined,
  warn: (code: string) => void = () => undefined,
): SiteMediaOperations {
  const scanning = scans !== undefined && store !== undefined;
  const limit = (): number =>
    Math.min(
      SITE_MEDIA_MAX_BYTES,
      store?.maxFileBytes ?? SITE_MEDIA_MAX_BYTES,
      scanning ? scans.maxBytes : Infinity,
    );
  const userOf = (actor: string): UserId | null =>
    actor.startsWith("user:") && isUserId(actor.slice(5)) ? (actor.slice(5) as UserId) : null;
  const untouchable = (touched: "touched" | "missing" | "unchanged"): boolean => {
    if (touched !== "unchanged") return false;
    warn("copy_time_unchanged");
    return true;
  };

  /** Each image as it is listed, their scans asked for in one query (S-1447). */
  async function viewsOf(
    tx: Queryable,
    org: OrganizationId,
    list: readonly SiteMedia[],
  ): Promise<readonly SiteMediaView[]> {
    const scansOf = await scanStates(
      tx,
      org,
      list.map((media) => media.sha256),
    );
    return Object.freeze(list.map((media) => viewWith(media, scansOf.get(media.sha256))));
  }

  const view = async (
    tx: Queryable,
    org: OrganizationId,
    media: SiteMedia,
  ): Promise<SiteMediaView> => viewWith(media, await scanState(tx, org, media.sha256));

  function viewWith(
    media: SiteMedia,
    stored: Awaited<ReturnType<typeof scanState>>,
  ): SiteMediaView {
    return Object.freeze({
      id: media.id,
      size: media.size,
      mediaType: media.mediaType,
      width: media.width,
      height: media.height,
      description: media.description,
      citation: media.citation,
      folderId: media.folderId,
      version: media.version,
      setAt: media.setAt,
      scan: shownScanState(
        scanning,
        stored,
        scanning ? { bytes: media.size, scanLimit: scans.maxBytes } : undefined,
      ),
    });
  }

  const mediaIdOf = (value: unknown): string | undefined =>
    typeof value === "string" ? value : undefined;

  /** Logs an image's copy as let go, with the copy's own time (S-052). */
  async function logRemoved(
    tx: Queryable,
    who: { readonly organizationId: OrganizationId; readonly actor: string },
    old: SiteMedia,
  ): Promise<void> {
    const stamp = await store?.copyStamp(who.organizationId, old.sha256);
    const mtime = stamp !== undefined && stamp.mtimeNs >= 0n ? stamp.mtimeNs : undefined;
    await insertSiteMediaEvent(tx, who.organizationId, "removed", old, who.actor, mtime);
  }

  /** Why this can't take the place of the site's own icon, when that is what it would do (S-161). */
  async function unfitIcon(
    tx: Queryable,
    org: OrganizationId,
    siteId: SiteId,
    id: string,
    image: { readonly width: number; readonly height: number; readonly size: number },
  ): Promise<ServiceRefusal | undefined> {
    const search = validateSiteSearchSettings((await readSiteSearch(tx, org, siteId)).document);
    if (!search.ok || search.value.favicon !== id) return undefined;
    const problem = faviconProblem(image);
    return problem === undefined
      ? undefined
      : refusal(
          ["file"],
          "unfit_favicon",
          `The picture it replaces is the site's icon. ${problem} Choose another icon under Google first, or replace it with one that fits.`,
        );
  }

  /** Keeps a received image: a new one with its words, or in the place of the one with this ID. */
  async function keep(
    context: unknown,
    siteId: unknown,
    received: ReceivedFile,
    as:
      | { readonly description: string; readonly citation: PictureCitation }
      | { readonly id: string; readonly expected: number },
    sessionId: string | undefined,
  ): Promise<ServiceResult<SiteMediaView>> {
    if (received.size > limit()) return TOO_LARGE();
    // By the bytes only (D-086), and its size from its header.
    const mediaType = sniffMediaType(received.head);
    if (!SITE_MEDIA_TYPES.has(mediaType)) return NOT_AN_IMAGE();
    const size = viewDimensions(mediaType, received.head, received.size);
    if (
      size === undefined ||
      size.width < 1 ||
      size.height < 1 ||
      size.width > SITE_MEDIA_MAX_SIDE ||
      size.height > SITE_MEDIA_MAX_SIDE
    ) {
      return NOT_AN_IMAGE();
    }
    const mediaId = "id" in as ? as.id : randomUUID();
    const wrongOrganization = (): ServiceRefusal =>
      refusal(["file"], "wrong_organization", "The file was received for another organization.");
    // The intent, committed before any copy is placed, as the logo's.
    const intent = await run(
      "siteMediaIntent",
      context,
      async (tx, who): Promise<ServiceResult<true>> => {
        if (store === undefined) return NO_STORE();
        if (received.organizationId !== who.organizationId) return wrongOrganization();
        const site = await managedSite(tx, who, siteId);
        if (!site.ok) return site;
        const ended = await stillSignedIn(tx, who, sessionId);
        if (ended) return ended;
        const touched = await store.touch(who.organizationId, received.sha256);
        await insertSiteMediaEvent(
          tx,
          who.organizationId,
          "placing",
          { id: mediaId, siteId: site.siteId, sha256: received.sha256, size: received.size },
          who.actor,
          undefined,
          untouchable(touched),
        );
        return { ok: true, value: true };
      },
    );
    if (!intent.ok) return intent;
    const prior = await store?.inspect(received).catch(() => undefined);
    const added = await run(
      "addSiteMedia",
      context,
      async (tx, who): Promise<ServiceResult<SiteMediaView>> => {
        if (store === undefined) return NO_STORE();
        if (received.organizationId !== who.organizationId) return wrongOrganization();
        const site = await managedSite(tx, who, siteId);
        if (!site.ok) return site;
        const ended = await stillSignedIn(tx, who, sessionId);
        if (ended) return ended;
        await lockOrganizationFiles(tx, who.organizationId);
        const old =
          "id" in as
            ? await readSiteMedia(tx, who.organizationId, site.siteId, as.id, { lock: true })
            : undefined;
        if ("id" in as) {
          if (old === undefined) return UNKNOWN_MEDIA();
          if (old.version !== as.expected) return CHANGED_MEANWHILE();
          const unfit = await unfitIcon(tx, who.organizationId, site.siteId, as.id, {
            ...size,
            size: received.size,
          });
          if (unfit !== undefined) return unfit;
        } else if (
          // Counted again under the organization's file lock, so two uploads can't both pass.
          (await countSiteMedia(tx, who.organizationId, site.siteId)) >= SITE_MEDIA_MAX_PER_SITE
        ) {
          return TOO_MANY();
        }
        const back = await store.restoreFromTrash(who.organizationId, received.sha256);
        if (back !== "none") {
          await insertSystemEvent(tx, {
            actorId: userOf(who.actor),
            kind: "files_restored",
            files: 1,
            bytes: received.size,
          });
        }
        if (!(await organizationHasContent(tx, who.organizationId, received.sha256))) {
          const used = await organizationFileBytes(tx, who.organizationId);
          if (used + received.size > store.maxOrganizationBytes) return QUOTA();
        }
        const content = {
          sha256: received.sha256,
          size: received.size,
          mediaType,
          width: size.width,
          height: size.height,
        };
        const media =
          "id" in as
            ? await replaceSiteMediaContent(
                tx,
                who.organizationId,
                site.siteId,
                as.id,
                content,
                who.actor,
              )
            : await insertSiteMedia(tx, {
                organizationId: who.organizationId,
                siteId: site.siteId,
                id: mediaId,
                ...content,
                description: as.description,
                citation: as.citation,
                setBy: who.actor,
              });
        if (media === undefined) return UNKNOWN_MEDIA();
        if (scanning) await queueScan(tx, who.organizationId, received.sha256);
        await store.place(received, prior);
        const touched = await store.touch(who.organizationId, received.sha256);
        await insertSiteMediaEvent(
          tx,
          who.organizationId,
          "attached",
          media,
          who.actor,
          undefined,
          untouchable(touched),
        );
        // The copy it had is free once nothing else holds it, as a removed image's is.
        if (old !== undefined && old.sha256 !== media.sha256) await logRemoved(tx, who, old);
        return { ok: true, value: await view(tx, who.organizationId, media) };
      },
    );
    if (added.ok) scans?.kick();
    return added;
  }

  /** A change of an image's words, from the version read. */
  function changed(
    operation: string,
    context: unknown,
    siteId: unknown,
    mediaId: unknown,
    input: unknown,
    options: { readonly expectedVersion: unknown } | undefined,
    save: (
      tx: Queryable,
      at: {
        readonly org: OrganizationId;
        readonly siteId: SiteId;
        readonly id: string;
        readonly description: string;
        readonly actor: string;
      },
    ) => Promise<SiteMedia | undefined>,
  ): Promise<ServiceResult<SiteMediaView>> {
    return run(operation, context, async (tx, who) => {
      const site = await managedSite(tx, who, siteId);
      if (!site.ok) return site;
      const id = mediaIdOf(mediaId);
      if (id === undefined) return UNKNOWN_MEDIA();
      const description = typeof input === "string" ? input.trim() : undefined;
      if (!isSiteMediaDescription(description)) return BAD_DESCRIPTION();
      const expected = expectedVersionOf(options);
      if (expected === undefined) return BAD_VERSION();
      const org = who.organizationId;
      const current = await readSiteMedia(tx, org, site.siteId, id, { lock: true });
      if (current === undefined) return UNKNOWN_MEDIA();
      if (current.version !== expected) return CHANGED_MEANWHILE();
      const at = { org, siteId: site.siteId, id, description, actor: who.actor };
      const saved = await save(tx, at);
      return saved === undefined
        ? UNKNOWN_MEDIA()
        : { ok: true, value: await view(tx, org, saved) };
    });
  }

  return {
    listSiteMedia(context, siteId) {
      return run("listSiteMedia", context, async (tx, who) => {
        const site = await managedSite(tx, who, siteId);
        if (!site.ok) return site;
        const list = await listStoredMedia(tx, who.organizationId, site.siteId);
        return { ok: true, value: await viewsOf(tx, who.organizationId, list) };
      });
    },

    mayAddSiteMedia(context, siteId, check) {
      return run("mayAddSiteMedia", context, async (tx, who) => {
        if (store === undefined) return NO_STORE();
        const site = await managedSite(tx, who, siteId);
        if (!site.ok) return site;
        if (
          check.replacing !== true &&
          (await countSiteMedia(tx, who.organizationId, site.siteId)) >= SITE_MEDIA_MAX_PER_SITE
        ) {
          return TOO_MANY();
        }
        const declared = check.declaredBytes;
        const used = await organizationFileBytes(tx, who.organizationId);
        if (declared !== undefined) {
          if (declared > limit()) return TOO_LARGE();
          if (used + declared > store.maxOrganizationBytes) return QUOTA();
        }
        if (await store.lowOnSpace(declared ?? 0)) {
          return refusal(["files"], "disk_full", "The server is running out of disk space.");
        }
        return { ok: true, value: Object.freeze({ maxFileBytes: limit(), usedBytes: used }) };
      });
    },

    async addSiteMedia(context, siteId, received, options) {
      try {
        const description =
          typeof options.description === "string" ? options.description.trim() : undefined;
        if (!isSiteMediaDescription(description)) return BAD_DESCRIPTION();
        const citation = await citationOf(options.citation ?? {});
        if (!citation.ok) return citation;
        return await keep(
          context,
          siteId,
          received,
          { description, citation: citation.value },
          options.sessionId,
        );
      } finally {
        await store?.discard(received).catch(() => undefined);
      }
    },

    async replaceSiteMedia(context, siteId, mediaId, received, options) {
      try {
        const id = mediaIdOf(mediaId);
        if (id === undefined) return UNKNOWN_MEDIA();
        const expected = expectedVersionOf(options);
        if (expected === undefined) return BAD_VERSION();
        return await keep(context, siteId, received, { id, expected }, options.sessionId);
      } finally {
        await store?.discard(received).catch(() => undefined);
      }
    },

    describeSiteMedia(context, siteId, mediaId, input, options) {
      return changed("describeSiteMedia", context, siteId, mediaId, input, options, (tx, at) =>
        updateSiteMediaDescription(tx, at.org, at.siteId, at.id, at.description, at.actor),
      );
    },

    async citeSiteMedia(context, siteId, mediaId, input, options) {
      const citation = await citationOf(input.citation);
      if (!citation.ok) return citation;
      return changed(
        "citeSiteMedia",
        context,
        siteId,
        mediaId,
        input.description,
        options,
        (tx, at) =>
          updateSiteMediaCitation(
            tx,
            at.org,
            at.siteId,
            at.id,
            at.description,
            citation.value,
            at.actor,
          ),
      );
    },

    removeSiteMedia(context, siteId, mediaId) {
      return run(
        "removeSiteMedia",
        context,
        async (tx, who): Promise<ServiceResult<{ readonly removed: true }>> => {
          const site = await managedSite(tx, who, siteId);
          if (!site.ok) return site;
          const id = mediaIdOf(mediaId);
          if (id === undefined) return UNKNOWN_MEDIA();
          await lockOrganizationFiles(tx, who.organizationId);
          const old = await readSiteMedia(tx, who.organizationId, site.siteId, id, {
            lock: true,
          });
          if (old === undefined) return UNKNOWN_MEDIA();
          await deleteSiteMedia(tx, who.organizationId, site.siteId, id);
          await logRemoved(tx, who, old);
          return { ok: true, value: Object.freeze({ removed: true as const }) };
        },
      );
    },

    async siteMediaContent(context, siteId, mediaId) {
      if (store === undefined) return NO_STORE();
      const found = await run(
        "siteMediaContent",
        context,
        async (tx, who): Promise<ServiceResult<{ media: SiteMedia; org: OrganizationId }>> => {
          const site = await managedSite(tx, who, siteId);
          if (!site.ok) return site;
          const id = mediaIdOf(mediaId);
          if (id === undefined) return UNKNOWN_MEDIA();
          const media = await readSiteMedia(tx, who.organizationId, site.siteId, id);
          if (media === undefined) return UNKNOWN_MEDIA();
          const shown = (await view(tx, who.organizationId, media)).scan;
          if (shown === "infected") {
            return refusal(
              ["mediaId"],
              "quarantined",
              "A virus was found in this image. It is quarantined.",
            );
          }
          if (shown === "pending") {
            return refusal(["mediaId"], "scan_pending", "The image is being scanned for viruses.");
          }
          if (shown === "failed") {
            return refusal(
              ["mediaId"],
              "scan_failed",
              "The image couldn't be scanned for viruses yet.",
            );
          }
          return { ok: true, value: { media, org: who.organizationId } };
        },
      );
      if (!found.ok) return found;
      const open = await store.openContent(
        found.value.org,
        found.value.media.sha256,
        found.value.media.size,
      );
      if (open === undefined) {
        return refusal(["files"], "internal_error", "The image's stored copy can't be read.");
      }
      return { ok: true, value: Object.freeze({ media: found.value.media, open }) };
    },
  };
}
