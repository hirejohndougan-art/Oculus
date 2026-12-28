/**
 * People tagged in a photo (T-195, D-471), for staff: a box on one file of
 * a digital asset naming an agent record, a plain name, or nobody known
 * yet. No face detection or AI of any kind (D-004): staff draw every box.
 *
 * **Reading** (`listPhotoTags`): anyone who sees a record sees the tags on
 * the files of it and of the digital assets of it they also see. A tagged
 * agent they can't see is shown as `hiddenPerson`, never by ID or title.
 * **Changing** a tag needs `records.edit` on the asset holding the file, and
 * a tagged agent the person can see. A file holds at most 200 tags; a tag
 * keeps its file. Every add, change and removal is in the change log
 * (0550's events) in the same transaction. What the public sees is 0550's
 * functions' (staff-only tags and agents not public on the site left out).
 * **A photo kept under the NAGPRA mark** (T-171b3b, D-605) keeps its tags
 * with it: who is in it, and staff's notes, are its content. Without
 * `nagpra.view` they are left out, and none is added, changed or removed
 * (S-1742).
 *
 * STAFF ONLY.
 */
import {
  isRecordId,
  isSiteId,
  issue,
  type OrganizationId,
  type RecordId,
  type SiteId,
} from "@oculus/core";
import { MAX_TAGS_PER_FILE, validatePhotoTag, type TagRegion } from "@oculus/core/photo-tags";
import { sql, type Queryable } from "@oculus/db";
import {
  agentTitles,
  countFileTags,
  deletePhotoTag,
  insertPhotoTag,
  itemMessageCoversAsset,
  peopleWithoutPhotos,
  photoTagHistory,
  photosWithUnidentified,
  readPhotoTag,
  taggableFile,
  tagsOnRecord,
  updatePhotoTag,
  type PersonWithoutPhoto,
  type PhotoTagEvent,
  type StoredPhotoTag,
  type UnidentifiedPhoto,
} from "@oculus/db/on-demand";
import { RecordAccess, nagpraKept, noSuchRecord, readAccess } from "./access.js";
import { hasOnly, own } from "./admin.js";
import { readOptions, readPage, sitesFor, type SiteRunner } from "./authorities.js";
import { mayReadItemMessages } from "./item-messages.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

/** A tag as staff see it. */
export interface PhotoTagView {
  readonly id: string;
  readonly fileId: string;
  readonly assetId: string;
  readonly page: number | null;
  readonly region: TagRegion;
  /** The tagged agent, when the reader may see it. */
  readonly person?: { readonly id: string; readonly title: string };
  /** A tagged agent the reader may not see: never named. */
  readonly hiddenPerson?: true;
  readonly name: string | null;
  readonly unidentified: boolean;
  readonly note: string | null;
  readonly staffOnly: boolean;
  readonly version: number;
  readonly updatedAt: string;
  /** Whether the reader may change or remove it. */
  readonly canEdit: boolean;
}

export interface PhotoTagList {
  readonly tags: readonly PhotoTagView[];
  /** The last changes to the tags of the assets the reader sees, newest first. */
  readonly history: readonly PhotoTagEvent[];
}

export interface PhotoTagOperations {
  listPhotoTags(context: unknown, recordId: unknown): Promise<ServiceResult<PhotoTagList>>;
  /**
   * `{ tag, expectedVersion, fromMessage? }`: new (`expectedVersion` 0) or
   * the next version. `fromMessage` (`{ siteId, messageId }`, T-196c4): the
   * message from the public about this asset or the record it represents
   * that the tag came from, which the person may read; named in the change
   * log only, never public, never the sender.
   */
  savePhotoTag(context: unknown, id: unknown, input: unknown): Promise<ServiceResult<PhotoTagView>>;
  deletePhotoTag(
    context: unknown,
    id: unknown,
    expectedVersion: unknown,
  ): Promise<ServiceResult<null>>;
  /**
   * T-195c2: the digital assets holding unidentified tags, on the sites the
   * reader sees whole (the working site only, when one is named), most
   * first. `options`: `after`, `limit` (1 to 100, default 50).
   */
  photosWithUnidentified(
    context: unknown,
    options?: unknown,
  ): Promise<ServiceResult<TagWorkPage<UnidentifiedPhoto>>>;
  /** T-195c2: the person records no tag names, on the same sites, by title. */
  peopleWithoutPhotos(
    context: unknown,
    options?: unknown,
  ): Promise<ServiceResult<TagWorkPage<PersonWithoutPhoto>>>;
}

/** One page of a tagging work list (T-195c2). */
export interface TagWorkPage<T> {
  readonly records: readonly T[];
  readonly next?: string;
}

const HISTORY_LIMIT = 100;
/** Files a tag may be drawn on: images, and pages of a PDF. */
const TAGGABLE = /^(image\/[a-z0-9.+-]+|application\/pdf)$/;

function refusal(path: (string | number)[], code: string, message: string): ServiceRefusal {
  return { ok: false, issues: [issue(path, code, message)] };
}

const MISSING_TAG = (): ServiceRefusal => refusal(["id"], "unknown_tag", "There is no such tag.");

/**
 * The assets among `ids` whose files the person may not see under the NAGPRA
 * mark (as `nagpraKeepsFiles`): marked, or a scan of a marked record, and no
 * `nagpra.view` on the asset or, for a scan, on the record it shows.
 */
async function keptAssets(
  tx: Queryable,
  org: OrganizationId,
  checker: RecordAccess,
  ids: readonly string[],
): Promise<ReadonlySet<string>> {
  if (ids.length === 0) return new Set();
  const marked = await tx.rows<{ id: RecordId; shows: RecordId | null }>(sql`
    SELECT r.id::text AS id, r.represents_id::text AS shows FROM public.records r
    WHERE r.organization_id = ${org}::uuid AND r.id = ANY(${[...new Set(ids)]}::uuid[])
      AND public.record_nagpra_hides(r)`);
  if (marked.length === 0) return new Set();
  const views = await checker.allowedAmongUnlocked(
    [...new Set(marked.flatMap((m) => (m.shows === null ? [m.id] : [m.id, m.shows])))],
    ["nagpra.view"],
  );
  return new Set(
    marked
      .filter((m) => !views.has(m.id) || (m.shows !== null && !views.has(m.shows)))
      .map((m) => m.id),
  );
}

export function photoTagOperations(run: SiteRunner): PhotoTagOperations {
  async function views(
    tx: Queryable,
    org: Parameters<typeof tagsOnRecord>[1],
    checker: RecordAccess,
    tags: readonly StoredPhotoTag[],
  ): Promise<PhotoTagView[]> {
    const assets = [...new Set(tags.map((t) => t.assetId as RecordId))];
    const seenAssets = await checker.allowedAmongUnlocked(assets, []);
    const kept = await keptAssets(tx, org, checker, assets);
    const editable = await checker.allowedAmongUnlocked(assets, ["records.edit"]);
    const people = [...new Set(tags.flatMap((t) => (t.personId === null ? [] : [t.personId])))];
    const seenPeople = await checker.allowedAmongUnlocked(people as RecordId[], []);
    const titles = await agentTitles(
      tx,
      org,
      people.filter((p) => seenPeople.has(p as RecordId)),
    );
    return tags
      .filter((t) => seenAssets.has(t.assetId as RecordId) && !kept.has(t.assetId))
      .map((t) => {
        const title = t.personId === null ? undefined : titles.get(t.personId);
        return Object.freeze({
          id: t.id,
          fileId: t.fileId,
          assetId: t.assetId,
          page: t.page,
          region: t.region,
          ...(t.personId === null
            ? {}
            : title === undefined
              ? { hiddenPerson: true as const }
              : { person: Object.freeze({ id: t.personId, title }) }),
          name: t.name,
          unidentified: t.unidentified,
          note: t.note,
          staffOnly: t.staffOnly,
          version: t.version,
          updatedAt: t.updatedAt,
          canEdit: editable.has(t.assetId as RecordId),
        });
      });
  }

  return {
    async listPhotoTags(context, recordId) {
      return run(
        "listPhotoTags",
        context,
        async (tx, who): Promise<ServiceResult<PhotoTagList>> => {
          const access = await readAccess(tx, who.organizationId, who.actor);
          if (!access.ok) return access;
          if (typeof recordId !== "string" || !isRecordId(recordId)) return noSuchRecord();
          const checker = new RecordAccess(tx, who.organizationId, access.value, "read");
          const seen = await checker.allowsUnlocked(recordId, []);
          if (seen?.allowed !== true) return noSuchRecord();
          const tags = await views(
            tx,
            who.organizationId,
            checker,
            await tagsOnRecord(tx, who.organizationId, recordId),
          );
          const events = await photoTagHistory(tx, who.organizationId, recordId, HISTORY_LIMIT);
          const eventAssets = await checker.allowedAmongUnlocked(
            [...new Set(events.map((e) => e.assetId as RecordId))],
            [],
          );
          const kept = await keptAssets(
            tx,
            who.organizationId,
            checker,
            events.map((e) => e.assetId),
          );
          const named = [
            ...new Set(
              events.flatMap((e) => {
                const p = e.tag.personId;
                return typeof p === "string" && isRecordId(p) ? [p] : [];
              }),
            ),
          ];
          const seenNamed = await checker.allowedAmongUnlocked(named, []);
          // Only the reader's assets, and never an agent they can't see.
          const history = events
            .filter((e) => eventAssets.has(e.assetId as RecordId) && !kept.has(e.assetId))
            .map((e) => {
              const p = e.tag.personId;
              if (typeof p !== "string" || seenNamed.has(p as RecordId)) return e;
              const rest = Object.fromEntries(
                Object.entries(e.tag).filter(([k]) => k !== "personId"),
              );
              return Object.freeze({ ...e, tag: Object.freeze({ ...rest, hiddenPerson: true }) });
            });
          return {
            ok: true,
            value: Object.freeze({
              tags: Object.freeze(tags),
              history: Object.freeze(history),
            }),
          };
        },
      );
    },

    async savePhotoTag(context, id, input) {
      return run("savePhotoTag", context, async (tx, who): Promise<ServiceResult<PhotoTagView>> => {
        const access = await readAccess(tx, who.organizationId, who.actor);
        if (!access.ok) return access;
        const org = who.organizationId;
        if (typeof id !== "string" || !isRecordId(id)) {
          return refusal(["id"], "invalid_id", "A tag ID is a lowercase version 4 UUID.");
        }
        if (!hasOnly(input, ["tag", "expectedVersion", "fromMessage"])) {
          return refusal([], "invalid_input", "Send { tag, expectedVersion, fromMessage? }.");
        }
        const from = own(input, "fromMessage");
        const fromSite = own(from, "siteId");
        const fromId = own(from, "messageId");
        if (
          from !== undefined &&
          (!hasOnly(from, ["siteId", "messageId"]) ||
            typeof fromSite !== "string" ||
            !isSiteId(fromSite) ||
            typeof fromId !== "string" ||
            !isRecordId(fromId))
        ) {
          return refusal(
            ["fromMessage"],
            "invalid_message",
            "Name the message as { siteId, messageId }.",
          );
        }
        const checked = validatePhotoTag(own(input, "tag"));
        if (!checked.ok) {
          return {
            ok: false,
            issues: checked.issues.map((i) => ({ ...i, path: ["tag", ...i.path] })),
          };
        }
        const tag = checked.value;
        const expected = own(input, "expectedVersion");
        if (
          typeof expected !== "number" ||
          !Number.isInteger(expected) ||
          expected < 0 ||
          expected >= 2 ** 31 - 1
        ) {
          return refusal(
            ["expectedVersion"],
            "invalid_version",
            "Name the version you started from: 0 for a new tag.",
          );
        }
        const checker = new RecordAccess(tx, org, access.value);
        const unknownFile = (): ServiceRefusal =>
          refusal(["tag", "fileId"], "unknown_file", "There is no such file.");
        const file = await taggableFile(tx, org, tag.fileId);
        if (file === undefined) return unknownFile();
        const onAsset = await checker.allowsUnlocked(file.assetId as RecordId, ["records.edit"]);
        if (onAsset === undefined) return unknownFile();
        if (!onAsset.allowed) {
          // Seen but not editable says "not permitted"; not seen at all says "no such file".
          const seen = await checker.allowsUnlocked(file.assetId as RecordId, []);
          return seen?.allowed === true
            ? refusal([], "not_permitted", "You don't have permission to do this.")
            : unknownFile();
        }
        if ((await keptAssets(tx, org, checker, [file.assetId])).size > 0) return nagpraKept();
        if (!TAGGABLE.test(file.mediaType)) {
          return refusal(
            ["tag", "fileId"],
            "not_taggable",
            "People are tagged on images and on pages of a PDF.",
          );
        }
        if (tag.page !== undefined && file.mediaType !== "application/pdf") {
          return refusal(["tag", "page"], "no_pages", "Only a document's tags name a page.");
        }
        if ("personId" in tag.subject) {
          const person = await checker.allowsUnlocked(tag.subject.personId, []);
          const titles = await agentTitles(tx, org, [tag.subject.personId]);
          if (person?.allowed !== true || !titles.has(tag.subject.personId)) {
            return refusal(
              ["tag", "personId"],
              "unknown_person",
              "There is no such person, family or organization record.",
            );
          }
        }
        let fromMessage: string | undefined;
        if (from !== undefined) {
          const site = fromSite as SiteId;
          const message = fromId as string;
          if (
            !(await mayReadItemMessages(tx, org, access, site)) ||
            !(await itemMessageCoversAsset(tx, org, site, message, file.assetId))
          ) {
            return refusal(
              ["fromMessage"],
              "unknown_message",
              "There is no such message about this item here.",
            );
          }
          fromMessage = message;
        }
        const existing = await readPhotoTag(tx, org, id, { lock: true });
        let saved: StoredPhotoTag;
        if (existing === undefined) {
          if (expected !== 0) return MISSING_TAG();
          if ((await countFileTags(tx, org, file.fileId)) >= MAX_TAGS_PER_FILE) {
            return refusal(
              ["tag", "fileId"],
              "too_many_tags",
              `A file holds at most ${String(MAX_TAGS_PER_FILE)} tags.`,
            );
          }
          const made = await insertPhotoTag(
            tx,
            org,
            id,
            file.assetId,
            tag,
            access.userId,
            fromMessage,
          );
          if (made === undefined) {
            return refusal(["expectedVersion"], "version_conflict", "The tag was saved since.");
          }
          saved = made;
        } else {
          if (existing.fileId !== file.fileId) {
            // Another file's tag, or one this person can't see: as a missing one when unseen.
            const there = await checker.allowsUnlocked(existing.assetId as RecordId, []);
            if (there?.allowed !== true) return MISSING_TAG();
            return refusal(["tag", "fileId"], "file_fixed", "A tag stays on its file.");
          }
          if (existing.version !== expected) {
            return refusal(
              ["expectedVersion"],
              "version_conflict",
              "The tag was changed since you opened it.",
            );
          }
          saved = await updatePhotoTag(
            tx,
            org,
            id,
            file.assetId,
            tag,
            expected,
            access.userId,
            fromMessage,
          );
        }
        const [view] = await views(tx, org, checker, [saved]);
        if (view === undefined) throw new Error("The saved tag can't be read.");
        return { ok: true, value: view };
      });
    },

    async deletePhotoTag(context, id, expectedVersion) {
      return run("deletePhotoTag", context, async (tx, who): Promise<ServiceResult<null>> => {
        const access = await readAccess(tx, who.organizationId, who.actor);
        if (!access.ok) return access;
        if (typeof id !== "string" || !isRecordId(id)) return MISSING_TAG();
        const existing = await readPhotoTag(tx, who.organizationId, id, { lock: true });
        if (existing === undefined) return MISSING_TAG();
        const checker = new RecordAccess(tx, who.organizationId, access.value);
        const onAsset = await checker.allowsUnlocked(existing.assetId as RecordId, [
          "records.edit",
        ]);
        if (onAsset === undefined) return MISSING_TAG();
        if (!onAsset.allowed) {
          const seen = await checker.allowsUnlocked(existing.assetId as RecordId, []);
          return seen?.allowed === true
            ? refusal([], "not_permitted", "You don't have permission to do this.")
            : MISSING_TAG();
        }
        if ((await keptAssets(tx, who.organizationId, checker, [existing.assetId])).size > 0) {
          return nagpraKept();
        }
        if (existing.version !== expectedVersion) {
          return refusal(
            ["expectedVersion"],
            "version_conflict",
            "The tag was changed since you opened it.",
          );
        }
        await deletePhotoTag(tx, who.organizationId, existing, access.userId);
        return { ok: true, value: null };
      });
    },

    async photosWithUnidentified(context, options) {
      return run("photosWithUnidentified", context, async (tx, who) =>
        workPage(tx, who, options, (sites, page) =>
          photosWithUnidentified(tx, who.organizationId, sites, page),
        ),
      );
    },

    async peopleWithoutPhotos(context, options) {
      return run("peopleWithoutPhotos", context, async (tx, who) =>
        workPage(tx, who, options, (sites, page) =>
          peopleWithoutPhotos(tx, who.organizationId, sites, page),
        ),
      );
    },
  };
}

/** A work list's page on the sites the reader sees whole (`sitesFor`, as the Authorities screen). */
async function workPage<T>(
  tx: Queryable,
  who: Parameters<typeof sitesFor>[1],
  options: unknown,
  read: (
    sites: "all" | readonly SiteId[],
    page: { offset: number; limit: number },
  ) => Promise<readonly T[]>,
): Promise<ServiceResult<TagWorkPage<T>>> {
  const opts = readOptions(options, ["after", "limit"]);
  if (!opts.ok) return opts;
  const page = readPage(opts.value);
  if (!page.ok) return page;
  const sites = await sitesFor(tx, who);
  if (!sites.ok) return sites;
  if (sites.value !== "all" && sites.value.length === 0) {
    return { ok: true, value: Object.freeze({ records: Object.freeze([]) }) };
  }
  const rows = await read(sites.value, page.value);
  const more = rows.length > page.value.limit;
  return {
    ok: true,
    value: Object.freeze({
      records: Object.freeze(rows.slice(0, page.value.limit)),
      ...(more ? { next: String(page.value.offset + page.value.limit) } : {}),
    }),
  };
}
