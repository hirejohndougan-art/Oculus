/**
 * A published archival unit's public parts, read through the public reader
 * only (T-080c, D-147; migration 0151): its level and one page of the
 * children public on the site (IDs only), each saying whether it has public
 * children itself. The caller reads each child's public output before
 * showing anything of it.
 */
import {
  isOrganizationId,
  isRecordId,
  isSiteId,
  type OrganizationId,
  type RecordId,
  type SiteId,
} from "@oculus/core";
import type { PublicCommunityRecord } from "@oculus/core/community-records";
import type { Database } from "./client.js";
import { sql } from "./sql.js";
import { MAX_PUBLIC_READ_TIME_LIMIT_MS, PUBLIC_READ_TIME_LIMIT_MS } from "./workflow.js";

/** The most children one call answers. */
export const MAX_CONTENTS_PAGE = 200;

export interface PublicContents {
  /** The unit's level (fonds, series, collection, file, item), or null. */
  readonly level: string | null;
  readonly children: readonly { readonly id: RecordId; readonly hasChildren: boolean }[];
  /** More children follow this page. */
  readonly more: boolean;
}

/** The unit's parts on one page, or `undefined` unless it is a published archival unit there. */
export async function readPublicRecordContents(
  db: Database,
  organizationId: OrganizationId,
  siteId: SiteId,
  recordId: RecordId,
  options: { readonly offset: number; readonly limit: number; readonly timeLimitMs?: number },
): Promise<PublicContents | undefined> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId) || !isRecordId(recordId)) {
    return undefined;
  }
  const { offset, limit } = options;
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > 1_000_000) {
    throw new RangeError("Not an offset.");
  }
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > MAX_CONTENTS_PAGE) {
    throw new RangeError("Not a page size.");
  }
  const timeLimitMs = options.timeLimitMs ?? PUBLIC_READ_TIME_LIMIT_MS;
  if (
    !Number.isInteger(timeLimitMs) ||
    timeLimitMs < 1 ||
    timeLimitMs > MAX_PUBLIC_READ_TIME_LIMIT_MS
  ) {
    throw new RangeError("Not a time limit.");
  }
  return db.transaction(async (tx) => {
    await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`);
    await tx.execute(
      sql`SELECT pg_catalog.set_config('statement_timeout', ${String(timeLimitMs)}, true)`,
    );
    const rows = await tx.rows<{ contents: Record<string, unknown> | null }>(sql`
      SELECT public.public_record_contents(${organizationId}::uuid, ${siteId}::uuid,
        ${recordId}::uuid, ${offset}::integer, ${limit}::integer) AS contents`);
    const contents = rows[0]?.contents;
    if (contents === null || contents === undefined) return undefined;
    const { level, children, more } = contents;
    if (
      (level !== null && typeof level !== "string") ||
      !Array.isArray(children) ||
      typeof more !== "boolean"
    ) {
      throw new Error("A unit's contents don't read as such.");
    }
    return Object.freeze({
      level,
      more,
      children: Object.freeze(
        children.map((c: unknown) => {
          const child = (c ?? {}) as Record<string, unknown>;
          if (!isRecordId(child.id) || typeof child.hasChildren !== "boolean") {
            throw new Error("A unit's part doesn't read as one.");
          }
          return Object.freeze({ id: child.id, hasChildren: child.hasChildren });
        }),
      ),
    });
  });
}

/** What names a person, group or place (T-080e; migration 0153). */
export interface PublicNaming {
  readonly kind: "agent" | "place";
  /** person, organization or family for an agent; null for a place. */
  readonly agentType: string | null;
  readonly records: readonly RecordId[];
  readonly more: boolean;
}

/**
 * One page of the records public on the site whose fields link to agent or
 * place `recordId` (IDs only), or `undefined` unless it is a published agent
 * or place there. The caller reads each record's public output and lists it
 * only when that output links to it (a link may sit in a staff-only field).
 */
export async function readPublicRecordsNaming(
  db: Database,
  organizationId: OrganizationId,
  siteId: SiteId,
  recordId: RecordId,
  options: { readonly offset: number; readonly limit: number; readonly timeLimitMs?: number },
): Promise<PublicNaming | undefined> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId) || !isRecordId(recordId)) {
    return undefined;
  }
  const { offset, limit } = options;
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > 1_000_000) {
    throw new RangeError("Not an offset.");
  }
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > MAX_CONTENTS_PAGE) {
    throw new RangeError("Not a page size.");
  }
  const timeLimitMs = options.timeLimitMs ?? PUBLIC_READ_TIME_LIMIT_MS;
  if (
    !Number.isInteger(timeLimitMs) ||
    timeLimitMs < 1 ||
    timeLimitMs > MAX_PUBLIC_READ_TIME_LIMIT_MS
  ) {
    throw new RangeError("Not a time limit.");
  }
  return db.transaction(async (tx) => {
    await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`);
    await tx.execute(
      sql`SELECT pg_catalog.set_config('statement_timeout', ${String(timeLimitMs)}, true)`,
    );
    const rows = await tx.rows<{ naming: Record<string, unknown> | null }>(sql`
      SELECT public.public_records_naming(${organizationId}::uuid, ${siteId}::uuid,
        ${recordId}::uuid, ${offset}::integer, ${limit}::integer) AS naming`);
    const naming = rows[0]?.naming;
    if (naming === null || naming === undefined) return undefined;
    const { kind, agentType, records, more } = naming;
    if (
      (kind !== "agent" && kind !== "place") ||
      (agentType !== null && typeof agentType !== "string") ||
      !Array.isArray(records) ||
      !records.every((id) => isRecordId(id)) ||
      typeof more !== "boolean"
    ) {
      throw new Error("What names a record doesn't read as such.");
    }
    return Object.freeze({
      kind,
      agentType,
      records: Object.freeze(records),
      more,
    });
  });
}

/** A tag as the public sites get it (0550's `public_photo_tags`, T-195). */
export interface PublicPhotoTag {
  readonly id: string;
  readonly assetId: string;
  readonly fileId: string;
  readonly page?: number;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly personId?: string;
  readonly personTitle?: string;
  readonly name?: string;
  readonly unidentified?: true;
  readonly note?: string;
}

/** One public photo a person is tagged in (0550's `public_photos_of_person`, T-195). */
export interface PublicTaggedPhoto {
  readonly tagId: string;
  readonly assetId: string;
  readonly assetTitle: string;
  readonly itemId?: string;
  readonly fileId: string;
  readonly page?: number;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** The most tags a public page or manifest reads for one record. */
export const MAX_PUBLIC_PHOTO_TAGS = 1_000;

function timeLimitOf(timeLimitMs: number | undefined): number {
  const ms = timeLimitMs ?? PUBLIC_READ_TIME_LIMIT_MS;
  if (!Number.isInteger(ms) || ms < 1 || ms > MAX_PUBLIC_READ_TIME_LIMIT_MS) {
    throw new RangeError("Not a time limit.");
  }
  return ms;
}

const isFraction = (v: unknown): v is number => typeof v === "number" && v >= 0 && v <= 1;

function boxOk(v: Record<string, unknown>): boolean {
  return (
    isFraction(v.x) &&
    isFraction(v.y) &&
    isFraction(v.w) &&
    isFraction(v.h) &&
    (v.page === undefined || (Number.isInteger(v.page) && (v.page as number) >= 1))
  );
}

/**
 * The public tags on the photos of `recordId` (itself a digital asset, or
 * the record its assets show) on a site, through the public reader only
 * (T-195b; 0550's `public_photo_tags`: not staff-only, on public files of
 * public assets, naming only agents public on the site), at most
 * `MAX_PUBLIC_PHOTO_TAGS`. Rows of an unexpected shape are left out.
 */
export async function readPublicPhotoTags(
  db: Database,
  organizationId: OrganizationId,
  siteId: SiteId,
  recordId: RecordId,
  options: { readonly timeLimitMs?: number } = {},
): Promise<readonly PublicPhotoTag[]> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId) || !isRecordId(recordId)) {
    return Object.freeze([]);
  }
  const timeLimitMs = timeLimitOf(options.timeLimitMs);
  return db.transaction(async (tx) => {
    await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`);
    await tx.execute(
      sql`SELECT pg_catalog.set_config('statement_timeout', ${String(timeLimitMs)}, true)`,
    );
    const rows = await tx.rows<{ tags: unknown }>(sql`
      SELECT public.public_photo_tags(${organizationId}::uuid, ${siteId}::uuid,
        ${recordId}::uuid) AS tags`);
    const tags = rows[0]?.tags;
    if (!Array.isArray(tags)) return Object.freeze([]);
    const out: PublicPhotoTag[] = [];
    for (const raw of tags as unknown[]) {
      if (out.length >= MAX_PUBLIC_PHOTO_TAGS) break;
      if (typeof raw !== "object" || raw === null) continue;
      const t = raw as Record<string, unknown>;
      if (
        typeof t.id !== "string" ||
        !isRecordId(t.assetId) ||
        !isRecordId(t.fileId) ||
        !boxOk(t)
      ) {
        continue;
      }
      out.push(Object.freeze(t as unknown as PublicPhotoTag));
    }
    return Object.freeze(out);
  });
}

/**
 * The community records the public may read beside `recordId` on a site
 * (T-174, D-661), through the public reader only (0665's
 * `public_community_records`: a public record's published descriptions,
 * each under no protocol, an open one in season, or, inside `asVisitor`, one
 * that visitor's groups are let past (0810, S-658)), in the order they were
 * made. Never part of the record's own public output. Rows of an unexpected
 * shape are left out.
 */
export async function readPublicCommunityRecords(
  db: Database,
  organizationId: OrganizationId,
  siteId: SiteId,
  recordId: RecordId,
  options: { readonly timeLimitMs?: number } = {},
): Promise<readonly PublicCommunityRecord[]> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId) || !isRecordId(recordId)) {
    return Object.freeze([]);
  }
  const timeLimitMs = timeLimitOf(options.timeLimitMs);
  return db.transaction(async (tx) => {
    await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`);
    await tx.execute(
      sql`SELECT pg_catalog.set_config('statement_timeout', ${String(timeLimitMs)}, true)`,
    );
    const [row] = await tx.rows<{ found: unknown }>(sql`
      SELECT public.public_community_records(${organizationId}::uuid, ${siteId}::uuid,
        ${recordId}::uuid) AS found`);
    const text = (x: unknown): string => (typeof x === "string" ? x : "");
    return Object.freeze(
      (Array.isArray(row?.found) ? (row.found as unknown[]) : []).flatMap((raw) => {
        if (typeof raw !== "object" || raw === null) return [];
        const c = raw as Record<string, unknown>;
        const voice = c.voice;
        if (
          !isRecordId(c.id) ||
          (voice !== "community" && voice !== "family" && voice !== "person") ||
          text(c.credit) === "" ||
          text(c.title) === ""
        ) {
          return [];
        }
        const names = text(c.names);
        return [
          Object.freeze({
            id: c.id,
            voice,
            credit: text(c.credit),
            author: text(c.author),
            title: text(c.title),
            description: text(c.description),
            dates: text(c.dates),
            names: Object.freeze(names === "" ? [] : names.split("\n")),
            language: typeof c.language === "string" ? c.language : null,
            ...(c.membersOnly === true ? { membersOnly: true as const } : {}),
          }),
        ];
      }),
    );
  });
}

/**
 * One page of the public photos agent `personId` is tagged in on a site
 * (T-195b; 0550's `public_photos_of_person`, at most 100 a page), through
 * the public reader only. Empty when the agent isn't public on the site.
 */
export async function readPublicPhotosOfPerson(
  db: Database,
  organizationId: OrganizationId,
  siteId: SiteId,
  personId: RecordId,
  options: { readonly offset: number; readonly limit: number; readonly timeLimitMs?: number },
): Promise<readonly PublicTaggedPhoto[]> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId) || !isRecordId(personId)) {
    return Object.freeze([]);
  }
  const { offset, limit } = options;
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > 1_000_000) {
    throw new RangeError("Not an offset.");
  }
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) {
    throw new RangeError("Not a page size.");
  }
  const timeLimitMs = timeLimitOf(options.timeLimitMs);
  return db.transaction(async (tx) => {
    await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`);
    await tx.execute(
      sql`SELECT pg_catalog.set_config('statement_timeout', ${String(timeLimitMs)}, true)`,
    );
    const rows = await tx.rows<{ photos: unknown }>(sql`
      SELECT public.public_photos_of_person(${organizationId}::uuid, ${siteId}::uuid,
        ${personId}::uuid, ${limit}::integer, ${offset}::integer) AS photos`);
    const photos = rows[0]?.photos;
    if (!Array.isArray(photos)) return Object.freeze([]);
    return Object.freeze(
      (photos as unknown[]).filter((raw): raw is PublicTaggedPhoto => {
        if (typeof raw !== "object" || raw === null) return false;
        const p = raw as Record<string, unknown>;
        return (
          typeof p.tagId === "string" &&
          isRecordId(p.assetId) &&
          typeof p.assetTitle === "string" &&
          (p.itemId === undefined || isRecordId(p.itemId)) &&
          isRecordId(p.fileId) &&
          boxOk(p)
        );
      }),
    );
  });
}

/** The picture on a public card (S-2880, D-1440). */
export interface PublicMainPicture {
  /** The digital asset holding it, whose files the public pages serve. */
  readonly assetId: RecordId;
  readonly fileId: string;
  /** What it is a picture of: the item's title when that is public, else the asset's. */
  readonly title: string;
  /** The item it shows, when that is public on the site too. */
  readonly itemId?: RecordId;
  /** Staff chose it; else it is the first there is. */
  readonly chosen?: true;
  /** The part staff chose, in fractions of the picture as shown (its recipe applied). */
  readonly part?: {
    readonly x: number;
    readonly y: number;
    readonly w: number;
    readonly h: number;
  };
  /** Where the person is tagged, in fractions of the file as uploaded. */
  readonly tag?: { readonly x: number; readonly y: number; readonly w: number; readonly h: number };
}

/**
 * The picture that stands on the public card of a person, family,
 * organization, place or event (S-2880; 1440's `public_main_picture`),
 * through the public reader only: the one staff chose, else the first of its
 * own public pictures, else the first public one it is tagged in. Undefined
 * for none, and for a record not public on the site.
 */
export async function readPublicMainPicture(
  db: Database,
  organizationId: OrganizationId,
  siteId: SiteId,
  recordId: RecordId,
  options: { readonly timeLimitMs?: number } = {},
): Promise<PublicMainPicture | undefined> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId) || !isRecordId(recordId)) {
    return undefined;
  }
  const timeLimitMs = timeLimitOf(options.timeLimitMs);
  return db.transaction(async (tx) => {
    await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`);
    await tx.execute(
      sql`SELECT pg_catalog.set_config('statement_timeout', ${String(timeLimitMs)}, true)`,
    );
    const rows = await tx.rows<{ picture: unknown }>(sql`
      SELECT public.public_main_picture(${organizationId}::uuid, ${siteId}::uuid,
        ${recordId}::uuid) AS picture`);
    const raw = rows[0]?.picture;
    if (typeof raw !== "object" || raw === null) return undefined;
    const p = raw as Record<string, unknown>;
    const box = (v: unknown) =>
      v === undefined || (typeof v === "object" && v !== null && boxOk(v as typeof p));
    return isRecordId(p.assetId) &&
      isRecordId(p.fileId) &&
      typeof p.title === "string" &&
      (p.itemId === undefined || isRecordId(p.itemId)) &&
      box(p.part) &&
      box(p.tag)
      ? Object.freeze(p as unknown as PublicMainPicture)
      : undefined;
  });
}

/** The most relationship types one public page asks the labels of (0573's limit). */
export const MAX_PUBLIC_RELATION_KEYS = 50;

/** A relationship type's two labels as public pages read them (T-155b3b). */
export interface PublicRelationLabels {
  /** Read from the record that holds the link: "photographed". */
  readonly label: string;
  /** Read from the record linked to: "photographed by". */
  readonly inverseLabel: string;
}

/**
 * The labels of these relationship types of the organization, through the
 * public reader's `public_relationship_labels` only (T-155b3b, D-524, 0573):
 * for the keys a public output names (`PublicOutput.relations`), never more
 * than MAX_PUBLIC_RELATION_KEYS. A key the organization doesn't have is
 * left out; so is anything that isn't two strings.
 */
export async function readPublicRelationLabels(
  db: Database,
  organizationId: OrganizationId,
  keys: readonly string[],
  options: { readonly timeLimitMs?: number } = {},
): Promise<ReadonlyMap<string, PublicRelationLabels>> {
  const wanted = [...new Set(keys)].filter((k) => /^[a-z][a-z0-9_]{0,63}$/.test(k));
  if (!isOrganizationId(organizationId) || wanted.length === 0) return new Map();
  const asked = wanted.slice(0, MAX_PUBLIC_RELATION_KEYS);
  const timeLimitMs = timeLimitOf(options.timeLimitMs);
  return db.transaction(async (tx) => {
    await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`);
    await tx.execute(
      sql`SELECT pg_catalog.set_config('statement_timeout', ${String(timeLimitMs)}, true)`,
    );
    const rows = await tx.rows<{ labels: unknown }>(sql`
      SELECT public.public_relationship_labels(${organizationId}::uuid,
        ${asked}::text[]) AS labels`);
    const labels = rows[0]?.labels;
    const out = new Map<string, PublicRelationLabels>();
    if (typeof labels !== "object" || labels === null || Array.isArray(labels)) return out;
    for (const key of asked) {
      const pair = (labels as Record<string, unknown>)[key];
      if (!Array.isArray(pair) || pair.length !== 2) continue;
      const [label, inverseLabel] = pair as unknown[];
      if (typeof label !== "string" || typeof inverseLabel !== "string") continue;
      if (label.trim() === "" || inverseLabel.trim() === "") continue;
      out.set(key, Object.freeze({ label, inverseLabel }));
    }
    return out;
  });
}
