/**
 * The pictures on the card of a person, family, organization, place or
 * event, and the one that stands in its frame (S-2880, D-1440; storage:
 * migration 1440).
 *
 * **Which pictures.** Its own (a digital asset that represents it), those an
 * agent is tagged in (T-195), and for a place or an event those of the
 * records that link to it. The main one is the one staff chose while it is
 * still one of these; else the first of its own or of those it is tagged in.
 * A picture that only comes from a record naming a place is never taken by
 * itself: it may be a letter, not the place.
 *
 * **Who.** Reading, as the authority's page (`authorityUses`): the record on
 * a site the person sees whole; a picture on an asset they can't see is left
 * out, and the title of an item they can't see is never given. Choosing
 * takes being able to edit the record; on a published one also the
 * deployment's `mayChangePublicOutput`, as the public card changes at once
 * (as a scan order, D-950). A picture not among the record's is `not_shown`,
 * whether it exists or not.
 *
 * STAFF ONLY.
 */
import {
  isAuthorityKind,
  isRecordId,
  issue,
  type OrganizationId,
  type RecordId,
} from "@oculus/core";
import type { ImageAdjustment } from "@oculus/core/image-adjustments";
import { validateMainPicture } from "@oculus/core/main-pictures";
import type { TagRegion } from "@oculus/core/photo-tags";
import { lockRecord, readRecordPlace, readWorkflowState, type Queryable } from "@oculus/db";
import {
  authorityPictures,
  writeMainPicture,
  type AuthorityPicture,
  type PictureSource,
} from "@oculus/db/on-demand";
import { RecordAccess, editPermissions, noSuchRecord, notPermitted, readAccess } from "./access.js";
import { sitesFor, type SiteRunner } from "./authorities.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

/** One picture as the card lists it. */
export interface AuthorityPhoto {
  readonly fileId: string;
  /** The digital asset holding it. */
  readonly recordId: RecordId;
  /** What it is a picture of: the item's title, else the asset's. */
  readonly title: string;
  /** The item it shows, when the person may see it. */
  readonly itemId?: RecordId;
  readonly state: string;
  readonly source: PictureSource;
  /** Where the person is tagged, in fractions of the file as uploaded. */
  readonly tag?: TagRegion;
  /** The recipe it is shown with (D-430). */
  readonly adjust?: ImageAdjustment;
}

export interface AuthorityPhotos {
  readonly photos: readonly AuthorityPhoto[];
  /** More than are read at once: only the first are here. */
  readonly more: boolean;
  /** The one in the frame, if any: `part` in fractions of the picture as shown. */
  readonly main?: {
    readonly fileId: string;
    readonly chosen: boolean;
    readonly part?: TagRegion;
  };
  /** Whether the person may choose it (and add pictures). */
  readonly canChange: boolean;
}

export interface MainPictureOperations {
  /** An authority's pictures and the one on its card. */
  authorityPhotos(context: unknown, recordId: unknown): Promise<ServiceResult<AuthorityPhotos>>;
  /** Chooses it: `{ fileId, part }` (core's `validateMainPicture`). */
  setMainPicture(
    context: unknown,
    recordId: unknown,
    input: unknown,
  ): Promise<ServiceResult<AuthorityPhotos>>;
}

function refusal(path: (string | number)[], code: string, message: string): ServiceRefusal {
  return { ok: false, issues: [issue(path, code, message)] };
}

/** The picture in the frame: chosen, else the first that is its own or that it is tagged in. */
export function mainOf(pictures: readonly AuthorityPicture[]): AuthorityPicture | undefined {
  return pictures.find((p) => p.chosen) ?? pictures.find((p) => p.source !== "linked");
}

export function mainPictureOperations(
  run: SiteRunner,
  mayChangePublicOutput?: (
    tx: Queryable,
    request: {
      readonly organizationId: OrganizationId;
      readonly actor: string;
      readonly recordId: RecordId;
      readonly change: "publish" | "withdraw";
    },
  ) => Promise<ServiceRefusal | undefined>,
): MainPictureOperations {
  /** The pictures the person may see, of a record already checked. */
  async function view(
    tx: Queryable,
    organizationId: OrganizationId,
    recordId: RecordId,
    kind: Parameters<typeof authorityPictures>[3],
    checker: RecordAccess,
    canChange: boolean,
  ): Promise<{ readonly value: AuthorityPhotos; readonly seen: readonly AuthorityPicture[] }> {
    const read = await authorityPictures(tx, organizationId, recordId, kind);
    const allowed = await checker.allowedAmongUnlocked(
      [
        ...new Set(
          read.pictures.flatMap((p) => (p.itemId === null ? [p.assetId] : [p.assetId, p.itemId])),
        ),
      ],
      [],
    );
    const seen = read.pictures.filter((p) => allowed.has(p.assetId));
    const main = mainOf(seen);
    return {
      seen,
      value: Object.freeze({
        photos: Object.freeze(
          seen.map((p): AuthorityPhoto => {
            const item = p.itemId !== null && allowed.has(p.itemId) ? p.itemId : undefined;
            return Object.freeze({
              fileId: p.fileId,
              recordId: p.assetId,
              title: item === undefined ? p.assetTitle : (p.itemTitle ?? p.assetTitle),
              ...(item === undefined ? {} : { itemId: item }),
              state: p.assetState,
              source: p.source,
              ...(p.tag === null ? {} : { tag: p.tag }),
              ...(p.adjust === null ? {} : { adjust: p.adjust }),
            });
          }),
        ),
        more: read.more,
        ...(main === undefined
          ? {}
          : {
              main: Object.freeze({
                fileId: main.fileId,
                chosen: main.chosen,
                ...(main.part === null ? {} : { part: main.part }),
              }),
            }),
        canChange,
      }),
    };
  }

  return {
    async authorityPhotos(context, recordId) {
      return run(
        "authorityPhotos",
        context,
        async (tx, who): Promise<ServiceResult<AuthorityPhotos>> => {
          if (!isRecordId(recordId)) return noSuchRecord();
          const sites = await sitesFor(tx, who);
          if (!sites.ok) return sites;
          const place = await readRecordPlace(tx, who.organizationId, recordId);
          if (
            place === undefined ||
            !isAuthorityKind(place.kind) ||
            (sites.value !== "all" &&
              (place.siteId === null || !sites.value.includes(place.siteId)))
          ) {
            return noSuchRecord();
          }
          const access = await readAccess(tx, who.organizationId, who.actor);
          if (!access.ok) return access;
          const checker = new RecordAccess(tx, who.organizationId, access.value, "read");
          const edits = await checker.allowsUnlocked(recordId, [], editPermissions(place.kind));
          const { value } = await view(
            tx,
            who.organizationId,
            recordId,
            place.kind,
            checker,
            edits?.allowed === true,
          );
          return { ok: true, value };
        },
      );
    },

    async setMainPicture(context, recordId, input) {
      return run(
        "setMainPicture",
        context,
        async (tx, who): Promise<ServiceResult<AuthorityPhotos>> => {
          const org = who.organizationId;
          if (!isRecordId(recordId)) return noSuchRecord();
          const wanted = validateMainPicture(input);
          if (!wanted.ok) return { ok: false, issues: wanted.issues };
          const access = await readAccess(tx, org, who.actor, { lock: true });
          if (!access.ok) return access;
          const checker = new RecordAccess(tx, org, access.value, "write");
          await checker.settle();
          // The record's row lock: two choices at once take turns.
          if ((await lockRecord(tx, org, recordId, "no_key_update")) === undefined) {
            return noSuchRecord();
          }
          const place = await readRecordPlace(tx, org, recordId);
          if (place === undefined) return noSuchRecord();
          const position = {
            kind: place.kind,
            id: recordId,
            parentId: place.parentId,
            represents: place.represents,
            siteId: place.siteId,
          };
          const hidden = await checker.onRecord(position, []);
          if (hidden) return hidden;
          if (!isAuthorityKind(place.kind)) return noSuchRecord();
          if ((await checker.onRecord(position, [], editPermissions(place.kind))) !== undefined) {
            return notPermitted();
          }
          const before = await view(tx, org, recordId, place.kind, checker, true);
          if (!before.seen.some((p) => p.fileId === wanted.value.fileId)) {
            return refusal(
              ["fileId"],
              "not_shown",
              "Choose one of the pictures on this card. Read them again.",
            );
          }
          const state = await readWorkflowState(tx, org, recordId);
          if (state?.state === "published") {
            const hook = await mayChangePublicOutput?.(tx, {
              organizationId: org,
              actor: who.actor,
              recordId,
              change: "publish",
            });
            if (hook) return hook;
          }
          await writeMainPicture(
            tx,
            org,
            recordId,
            wanted.value.fileId,
            wanted.value.part,
            access.userId,
          );
          const { value } = await view(tx, org, recordId, place.kind, checker, true);
          return { ok: true, value };
        },
      );
    },
  };
}
