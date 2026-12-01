/**
 * A site's logo through the service (T-079c, D-138; storage: migration 0137).
 *
 * **Who.** Reading, setting, describing and taking off a site's logo take
 * `site.settings` on that site, like its theme settings (T-079a, D-135):
 * another organization's site, or one the person can't manage, answers
 * `unknown_site`, like a missing one.
 *
 * **What.** One logo per site: a PNG, JPEG or WebP (by the bytes, never the
 * name; never SVG, which can carry script), at most 2 MiB and 4,000 pixels a
 * side (read from its header), with a required text description (D-027:
 * an image with no text description is a serious accessibility problem).
 * Its copy is the organization's content-addressed file (M-002, D-086): in
 * the quota, scanned for viruses (S-040) and freed only by the purge
 * (S-052), with the same intent-then-place steps as an asset's file, so a
 * purge running at the same time never takes a copy being placed. Setting a
 * new logo replaces the old one (its row deleted and logged as removed;
 * its copy stays until the purge). The logo belongs to the site, never to a
 * theme (D-132).
 */
import { randomUUID } from "node:crypto";
import type { Readable } from "node:stream";
import {
  isSiteId,
  issue,
  isUserId,
  permits,
  sniffMediaType,
  type OrganizationId,
  type SiteId,
  type UserId,
} from "@oculus/core";
import {
  deleteSiteLogo,
  insertSiteLogo,
  insertSiteLogoEvent,
  insertSystemEvent,
  isLogoDescription,
  listSiteLogoDescriptions,
  lockOrganizationFiles,
  nextSiteLogoVersion,
  LOGO_MAX_BYTES,
  LOGO_MAX_SIDE,
  LOGO_TYPES,
  organizationFileBytes,
  organizationHasContent,
  queueScan,
  readSiteLogo,
  scanState,
  siteOfOrganization,
  updateSiteLogoDescription,
  type Queryable,
  type SiteLogo,
  type SiteLogoDescription,
} from "@oculus/db";
import { readAccess } from "./access.js";
import type { Runner } from "./admin.js";
import type { FileStore, ReceivedFile } from "./file-store.js";
import type { FileScanQueue } from "./file-scans.js";
import { shownScanState, stillSignedIn, type FileScanState } from "./files.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";
import { viewDimensions } from "./thumbnail-worker.js";

/** A site's logo as staff see it. */
export interface SiteLogoView {
  readonly id: string;
  readonly size: number;
  readonly mediaType: string;
  readonly width: number;
  readonly height: number;
  readonly description: string;
  /** Pass it as `expectedVersion` when changing the description. */
  readonly version: number;
  readonly setAt: string;
  /** Its content's virus scan (D-113). */
  readonly scan: FileScanState;
}

export interface SiteLogoContent {
  readonly logo: SiteLogo;
  readonly open: () => Readable;
}

export interface SiteLogoOperations {
  /** The site's logo, or `null` while it has none. */
  readSiteLogo(context: unknown, siteId: unknown): Promise<ServiceResult<SiteLogoView | null>>;
  /** Checked before a byte of a new logo is received: who, and its declared size. */
  maySetSiteLogo(
    context: unknown,
    siteId: unknown,
    check: { readonly declaredBytes?: number },
  ): Promise<ServiceResult<{ readonly maxFileBytes: number; readonly usedBytes: number }>>;
  /** Sets (or replaces) the site's logo with a received file and its description. */
  setSiteLogo(
    context: unknown,
    siteId: unknown,
    received: ReceivedFile,
    options: {
      readonly description: unknown;
      /** The session the upload came in on: still live when the logo is set (S-060b). */
      readonly sessionId?: string;
    },
  ): Promise<ServiceResult<SiteLogoView>>;
  /** Changes the logo's description, from the version read. */
  describeSiteLogo(
    context: unknown,
    siteId: unknown,
    description: unknown,
    options: { readonly expectedVersion: unknown },
  ): Promise<ServiceResult<SiteLogoView>>;
  /**
   * Takes the site's logo off (its copy stays until the purge), from the
   * version read: a logo someone else set or described since is kept
   * (T-084a2a; a site's logo versions never repeat, 0137).
   */
  removeSiteLogo(
    context: unknown,
    siteId: unknown,
    options: { readonly expectedVersion: unknown },
  ): Promise<ServiceResult<{ readonly removed: true }>>;
  /**
   * The descriptions the site's logos have had, newest first (S-108): who
   * set or changed the words and when, replaced and removed logos included.
   */
  siteLogoHistory(
    context: unknown,
    siteId: unknown,
  ): Promise<ServiceResult<readonly SiteLogoDescription[]>>;
  /** The logo's bytes, to show it (a scan the server won't send is refused as files are). */
  siteLogoContent(context: unknown, siteId: unknown): Promise<ServiceResult<SiteLogoContent>>;
}

function refusal(path: (string | number)[], code: string, message: string): ServiceRefusal {
  return { ok: false, issues: [issue(path, code, message)] };
}

const UNKNOWN_SITE = (): ServiceRefusal =>
  refusal(["siteId"], "unknown_site", "There is no such site here.");
const NO_LOGO = (): ServiceRefusal => refusal(["siteId"], "no_logo", "This site has no logo.");
const NO_STORE = (): ServiceRefusal =>
  refusal(["files"], "files_unavailable", "Files can't be stored on this server.");
const BAD_DESCRIPTION = (): ServiceRefusal =>
  refusal(
    ["description"],
    "invalid_description",
    "Describe the logo in words (what it shows or says), in at most 250 characters on one line.",
  );
const NOT_AN_IMAGE = (): ServiceRefusal =>
  refusal(
    ["file"],
    "not_a_logo_image",
    "A logo is a PNG, JPEG or WebP image of at most 4,000 pixels a side whose size can be read from it.",
  );
const ANIMATED = (): ServiceRefusal =>
  refusal(
    ["file"],
    "animated_logo",
    "A logo is a still image: this one is animated, or can't be checked for animation. Save it as a plain PNG, JPEG or WebP without animation (and without a large embedded colour profile).",
  );

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/**
 * Whether a logo's first bytes show a still image (S-108; WCAG 2.2 SC 2.2.2:
 * moving content needs a way to pause it, and the public pages run no
 * script). A JPEG is always still. A WebP says so in its header: animated
 * only with a `VP8X` chunk whose animation flag is set (the WebP container
 * specification), always within the first 30 bytes. A PNG is animated when
 * an `acTL` chunk comes before its first `IDAT` (the APNG part of the PNG
 * specification, third edition): `unknown` when the bytes read end before
 * the first `IDAT`, so every animated PNG is refused whatever its size.
 */
export function logoMotion(mediaType: string, head: Uint8Array): "still" | "animated" | "unknown" {
  const tag = (at: number): string => String.fromCharCode(...Array.from(head.subarray(at, at + 4)));
  if (mediaType === "image/jpeg") return "still";
  if (mediaType === "image/webp") {
    if (head.length < 16) return "unknown";
    if (tag(12) !== "VP8X") return "still";
    if (head.length < 21) return "unknown";
    return ((head[20] ?? 0) & 0x02) !== 0 ? "animated" : "still";
  }
  if (mediaType === "image/png") {
    if (!PNG_SIGNATURE.every((byte, i) => head[i] === byte)) return "unknown";
    let at = 8;
    // Each chunk: a 4-byte length, a 4-byte type, the data, a 4-byte CRC.
    while (at + 8 <= head.length) {
      const length =
        ((head[at] ?? 0) * 16_777_216 +
          (head[at + 1] ?? 0) * 65_536 +
          (head[at + 2] ?? 0) * 256 +
          (head[at + 3] ?? 0)) >>>
        0;
      const type = tag(at + 4);
      if (type === "acTL") return "animated";
      if (type === "IDAT" || type === "IEND") return "still";
      at += 12 + length;
    }
    return "unknown";
  }
  return "unknown";
}

const TOO_LARGE = (): ServiceRefusal =>
  refusal(["file"], "file_too_large", "A logo is at most 2 MB.");

export function siteLogoOperations(
  run: Runner,
  store: FileStore | undefined,
  scans: FileScanQueue | undefined,
  warn: (code: string) => void = () => undefined,
): SiteLogoOperations {
  const scanning = scans !== undefined && store !== undefined;
  const limit = (): number =>
    Math.min(
      LOGO_MAX_BYTES,
      store?.maxFileBytes ?? LOGO_MAX_BYTES,
      scanning ? scans.maxBytes : Infinity,
    );
  const userOf = (actor: string): UserId | null =>
    actor.startsWith("user:") && isUserId(actor.slice(5)) ? (actor.slice(5) as UserId) : null;
  const untouchable = (touched: "touched" | "missing" | "unchanged"): boolean => {
    if (touched !== "unchanged") return false;
    warn("copy_time_unchanged");
    return true;
  };

  /** The site, if it is the organization's and the person may manage its settings. */
  async function managedSite(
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

  async function view(tx: Queryable, org: OrganizationId, logo: SiteLogo): Promise<SiteLogoView> {
    const stored = await scanState(tx, org, logo.sha256);
    return Object.freeze({
      id: logo.id,
      size: logo.size,
      mediaType: logo.mediaType,
      width: logo.width,
      height: logo.height,
      description: logo.description,
      version: logo.version,
      setAt: logo.setAt,
      scan: shownScanState(
        scanning,
        stored,
        scanning ? { bytes: logo.size, scanLimit: scans.maxBytes } : undefined,
      ),
    });
  }

  return {
    readSiteLogo(context, siteId) {
      return run("readSiteLogo", context, async (tx, who) => {
        const site = await managedSite(tx, who, siteId);
        if (!site.ok) return site;
        const logo = await readSiteLogo(tx, who.organizationId, site.siteId);
        return {
          ok: true,
          value: logo === undefined ? null : await view(tx, who.organizationId, logo),
        };
      });
    },

    maySetSiteLogo(context, siteId, check) {
      return run("maySetSiteLogo", context, async (tx, who) => {
        if (store === undefined) return NO_STORE();
        const site = await managedSite(tx, who, siteId);
        if (!site.ok) return site;
        const declared = check.declaredBytes;
        const used = await organizationFileBytes(tx, who.organizationId);
        if (declared !== undefined) {
          if (declared > limit()) return TOO_LARGE();
          if (used + declared > store.maxOrganizationBytes) {
            return refusal(
              ["files"],
              "quota_exceeded",
              "Your organization has used all its space for files.",
            );
          }
        }
        if (await store.lowOnSpace(declared ?? 0)) {
          return refusal(["files"], "disk_full", "The server is running out of disk space.");
        }
        return { ok: true, value: Object.freeze({ maxFileBytes: limit(), usedBytes: used }) };
      });
    },

    async setSiteLogo(context, siteId, received, options) {
      try {
        const description =
          typeof options.description === "string" ? options.description.trim() : undefined;
        if (!isLogoDescription(description)) return BAD_DESCRIPTION();
        if (received.size > limit()) return TOO_LARGE();
        // By the bytes only (D-086), and its size from its header.
        const mediaType = sniffMediaType(received.head);
        if (!LOGO_TYPES.has(mediaType)) return NOT_AN_IMAGE();
        // A still image only, told the same way whatever the file's size (S-108).
        if (logoMotion(mediaType, received.head) !== "still") return ANIMATED();
        const size = viewDimensions(mediaType, received.head, received.size);
        if (
          size === undefined ||
          size.width < 1 ||
          size.height < 1 ||
          size.width > LOGO_MAX_SIDE ||
          size.height > LOGO_MAX_SIDE
        ) {
          return NOT_AN_IMAGE();
        }
        const logoId = randomUUID();
        // The intent, committed before any copy is placed, as an asset's attach.
        const intent = await run(
          "siteLogoIntent",
          context,
          async (tx, who): Promise<ServiceResult<true>> => {
            if (store === undefined) return NO_STORE();
            if (received.organizationId !== who.organizationId) {
              return refusal(
                ["file"],
                "wrong_organization",
                "The file was received for another organization.",
              );
            }
            const site = await managedSite(tx, who, siteId);
            if (!site.ok) return site;
            const ended = await stillSignedIn(tx, who, options.sessionId);
            if (ended) return ended;
            const touched = await store.touch(who.organizationId, received.sha256);
            await insertSiteLogoEvent(
              tx,
              who.organizationId,
              "placing",
              { id: logoId, siteId: site.siteId, sha256: received.sha256, size: received.size },
              who.actor,
              undefined,
              untouchable(touched),
            );
            return { ok: true, value: true };
          },
        );
        if (!intent.ok) return intent;
        const prior = await store?.inspect(received).catch(() => undefined);
        const set = await run(
          "setSiteLogo",
          context,
          async (tx, who): Promise<ServiceResult<SiteLogoView>> => {
            if (store === undefined) return NO_STORE();
            if (received.organizationId !== who.organizationId) {
              return refusal(
                ["file"],
                "wrong_organization",
                "The file was received for another organization.",
              );
            }
            const site = await managedSite(tx, who, siteId);
            if (!site.ok) return site;
            const ended = await stillSignedIn(tx, who, options.sessionId);
            if (ended) return ended;
            await lockOrganizationFiles(tx, who.organizationId);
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
              if (used + received.size > store.maxOrganizationBytes) {
                return refusal(
                  ["files"],
                  "quota_exceeded",
                  "Your organization has used all its space for files.",
                );
              }
            }
            // The old logo, taken off and logged (its copy stays until the purge).
            const old = await readSiteLogo(tx, who.organizationId, site.siteId, { lock: true });
            if (old !== undefined) {
              await deleteSiteLogo(tx, who.organizationId, site.siteId);
              const stamp = await store.copyStamp(who.organizationId, old.sha256);
              const mtime = stamp !== undefined && stamp.mtimeNs >= 0n ? stamp.mtimeNs : undefined;
              await insertSiteLogoEvent(tx, who.organizationId, "removed", old, who.actor, mtime);
            }
            const logo = await insertSiteLogo(tx, {
              // Above every version this site's logos have had, so a version
              // read from the old image never matches the new one.
              version: await nextSiteLogoVersion(tx, who.organizationId, site.siteId),
              organizationId: who.organizationId,
              siteId: site.siteId,
              id: logoId,
              sha256: received.sha256,
              size: received.size,
              mediaType,
              width: size.width,
              height: size.height,
              description,
              setBy: who.actor,
            });
            if (scanning) await queueScan(tx, who.organizationId, received.sha256);
            await store.place(received, prior);
            const touched = await store.touch(who.organizationId, received.sha256);
            await insertSiteLogoEvent(
              tx,
              who.organizationId,
              "attached",
              logo,
              who.actor,
              undefined,
              untouchable(touched),
            );
            return { ok: true, value: await view(tx, who.organizationId, logo) };
          },
        );
        if (set.ok) scans?.kick();
        return set;
      } finally {
        await store?.discard(received).catch(() => undefined);
      }
    },

    describeSiteLogo(context, siteId, input, options) {
      return run("describeSiteLogo", context, async (tx, who) => {
        const site = await managedSite(tx, who, siteId);
        if (!site.ok) return site;
        const description = typeof input === "string" ? input.trim() : undefined;
        if (!isLogoDescription(description)) return BAD_DESCRIPTION();
        const expected = (options as { expectedVersion?: unknown } | undefined)?.expectedVersion;
        if (typeof expected !== "number" || !Number.isSafeInteger(expected) || expected < 1) {
          return refusal(
            ["options", "expectedVersion"],
            "invalid_version",
            "Give the logo's version you started from as expectedVersion.",
          );
        }
        const current = await readSiteLogo(tx, who.organizationId, site.siteId, { lock: true });
        if (current === undefined) return NO_LOGO();
        if (current.version !== expected) {
          return refusal(
            ["options", "expectedVersion"],
            "version_conflict",
            "Someone else changed the logo meanwhile. Read it again.",
          );
        }
        const changed = await updateSiteLogoDescription(
          tx,
          who.organizationId,
          site.siteId,
          description,
          who.actor,
        );
        if (changed === undefined) return NO_LOGO();
        return { ok: true, value: await view(tx, who.organizationId, changed) };
      });
    },

    removeSiteLogo(context, siteId, options) {
      return run(
        "removeSiteLogo",
        context,
        async (tx, who): Promise<ServiceResult<{ readonly removed: true }>> => {
          const site = await managedSite(tx, who, siteId);
          if (!site.ok) return site;
          const expected = (options as { expectedVersion?: unknown } | undefined)?.expectedVersion;
          if (typeof expected !== "number" || !Number.isSafeInteger(expected) || expected < 1) {
            return refusal(
              ["options", "expectedVersion"],
              "invalid_version",
              "Give the logo's version you started from as expectedVersion.",
            );
          }
          await lockOrganizationFiles(tx, who.organizationId);
          const old = await readSiteLogo(tx, who.organizationId, site.siteId, { lock: true });
          if (old === undefined) return NO_LOGO();
          if (old.version !== expected) {
            return refusal(
              ["options", "expectedVersion"],
              "version_conflict",
              "Someone else changed the logo meanwhile. Read it again.",
            );
          }
          await deleteSiteLogo(tx, who.organizationId, site.siteId);
          const stamp = await store?.copyStamp(who.organizationId, old.sha256);
          const mtime = stamp !== undefined && stamp.mtimeNs >= 0n ? stamp.mtimeNs : undefined;
          await insertSiteLogoEvent(tx, who.organizationId, "removed", old, who.actor, mtime);
          return { ok: true, value: Object.freeze({ removed: true as const }) };
        },
      );
    },

    siteLogoHistory(context, siteId) {
      return run("siteLogoHistory", context, async (tx, who) => {
        const site = await managedSite(tx, who, siteId);
        if (!site.ok) return site;
        return {
          ok: true,
          value: await listSiteLogoDescriptions(tx, who.organizationId, site.siteId),
        };
      });
    },

    async siteLogoContent(context, siteId) {
      if (store === undefined) return NO_STORE();
      const found = await run(
        "siteLogoContent",
        context,
        async (tx, who): Promise<ServiceResult<{ logo: SiteLogo; org: OrganizationId }>> => {
          const site = await managedSite(tx, who, siteId);
          if (!site.ok) return site;
          const logo = await readSiteLogo(tx, who.organizationId, site.siteId);
          if (logo === undefined) return NO_LOGO();
          const shown = (await view(tx, who.organizationId, logo)).scan;
          if (shown === "infected") {
            return refusal(
              ["siteId"],
              "quarantined",
              "A virus was found in this logo. It is quarantined.",
            );
          }
          if (shown === "pending") {
            return refusal(["siteId"], "scan_pending", "The logo is being scanned for viruses.");
          }
          if (shown === "failed") {
            return refusal(
              ["siteId"],
              "scan_failed",
              "The logo couldn't be scanned for viruses yet.",
            );
          }
          return { ok: true, value: { logo, org: who.organizationId } };
        },
      );
      if (!found.ok) return found;
      const open = await store.openContent(
        found.value.org,
        found.value.logo.sha256,
        found.value.logo.size,
      );
      if (open === undefined) {
        return refusal(["files"], "internal_error", "The logo's stored copy can't be read.");
      }
      return { ok: true, value: Object.freeze({ logo: found.value.logo, open }) };
    },
  };
}
