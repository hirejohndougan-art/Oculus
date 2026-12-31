/**
 * Who may do what, checked in the write's own transaction (T-041, D-072).
 *
 * Every service operation reads the actor's access with `loadAccess` (their
 * user row locked `FOR SHARE`, then their grants: a revocation committed
 * before is seen, one made meanwhile waits for this transaction) and asks
 * core's `permits` before it reads or writes anything else of the record.
 * The actor's system manager flag and grants always come from the database,
 * never from the session or the caller.
 *
 * **Refusals reveal nothing the actor can't see.** A record the actor may
 * not view gets exactly the refusal a record that doesn't exist gets; a
 * parent or represented record they may not view gets exactly the refusal
 * a missing one gets. Only for what they can see does the refusal say
 * `not_permitted`. Messages name no record, person or site.
 */
import {
  grantPermissions,
  hasScopedGrants,
  holdsForWholeCatalog,
  issue,
  isUserId,
  permits,
  worksOnSite,
  type Access,
  type OrganizationId,
  type SessionId,
  type Permission,
  type PermissionTarget,
  type RecordId,
  type SiteId,
  type StorageLocation,
  type UserId,
} from "@oculus/core";
import {
  loadAccess,
  lockArrangement,
  organizationSiteIds,
  lockRecord,
  placesHolding,
  readRecordPlace,
  readRecordPlaces,
  readSite,
  sitesSharedInto,
  sql,
  unitsHolding,
  type Queryable,
  type RecordPlace,
  type RecordPosition,
} from "@oculus/db";
import type { ServiceRefusal } from "./service.js";

export interface Refusal {
  readonly ok: false;
  readonly issues: readonly ReturnType<typeof issue>[];
}

export const NOT_PERMITTED_MESSAGE = "You don't have permission to do this.";

export function notPermitted(): Refusal {
  return { ok: false, issues: [issue([], "not_permitted", NOT_PERMITTED_MESSAGE)] };
}

/**
 * Where records are, each read once in a transaction (S-1465). A list names
 * hundreds of them: `load` reads all it is given in one question, and `of`
 * asks only for one that wasn't.
 */
export interface RecordPlaces {
  load(tx: Queryable, org: OrganizationId, ids: Iterable<string>): Promise<void>;
  of(tx: Queryable, org: OrganizationId, id: string): Promise<RecordPlace | undefined>;
}

export function recordPlaces(): RecordPlaces {
  const caches = new WeakMap<Queryable, Map<string, RecordPlace | undefined>>();
  const cacheOf = (tx: Queryable) => {
    let cache = caches.get(tx);
    if (cache === undefined) {
      cache = new Map();
      caches.set(tx, cache);
    }
    return cache;
  };
  const load = async (tx: Queryable, org: OrganizationId, ids: Iterable<string>) => {
    const cache = cacheOf(tx);
    const wanted = [...new Set(ids)].filter((id) => !cache.has(id));
    if (wanted.length === 0) return;
    const found: ReadonlyMap<string, RecordPlace> = await readRecordPlaces(tx, org, wanted);
    for (const id of wanted) cache.set(id, found.get(id));
  };
  return {
    load,
    async of(tx, org, id) {
      await load(tx, org, [id]);
      return cacheOf(tx).get(id);
    },
  };
}

/**
 * A record's files kept from the person under the NAGPRA mark (T-171b3b,
 * D-605): the refusal every staff file read gives. It says the files are
 * kept, never the mark's category, note or consents.
 */
export function nagpraKept(): Refusal {
  return {
    ok: false,
    issues: [
      issue(
        ["fileId"],
        "nagpra_restricted",
        "This record's files are kept from view under NAGPRA: only someone with NAGPRA access sees them.",
      ),
    ],
  };
}

/**
 * Whether a record's own files are kept from the person (T-171b3b, D-605,
 * D-503's open question 3): the record, or for a scan the record it shows,
 * carries the NAGPRA mark (0595's `record_nagpra_hides`) and `views` says
 * they don't hold `nagpra.view` where it is. The mark is read first, so an
 * unmarked record costs one query and no permission check.
 */
export async function nagpraKeepsFiles(
  tx: Queryable,
  organizationId: OrganizationId,
  recordId: RecordId,
  views: () => Promise<boolean>,
): Promise<boolean> {
  const [row] = await tx.rows<{ hides: boolean }>(sql`
    SELECT public.record_nagpra_hides(r) AS hides
    FROM public.records r
    WHERE r.organization_id = ${organizationId}::uuid AND r.id = ${recordId}::uuid`);
  if (row?.hides !== true) return false;
  return !(await views());
}

/**
 * `views` for `nagpraKeepsFiles` from a `RecordAccess` and the record's
 * place: `nagpra.view` where the record is and, for a scan of another
 * record, where that record is too (the mark may be on either, and a scan
 * may sit on another site than what it shows: independent review).
 */
export function nagpraViewer(
  checker: RecordAccess,
  recordId: RecordId,
  place: RecordPlace,
): () => Promise<boolean> {
  return async () => {
    const here =
      (await checker.onRecord(
        {
          kind: place.kind,
          id: recordId,
          parentId: place.parentId,
          represents: place.represents,
          siteId: place.siteId,
        },
        ["nagpra.view"],
      )) === undefined;
    if (!here || place.kind !== "digital_asset" || place.represents == null) return here;
    const shown = place.represents;
    const there = await checker.placeOf(shown);
    if (there === undefined) return false;
    return (
      (await checker.onRecord(
        {
          kind: there.kind,
          id: shown,
          parentId: there.parentId,
          represents: there.represents,
          siteId: there.siteId,
        },
        ["nagpra.view"],
      )) === undefined
    );
  };
}

/** Exactly the refusal a record that doesn't exist gets (service.ts uses the same). */
export function noSuchRecord(): Refusal {
  return {
    ok: false,
    issues: [issue(["recordId"], "unknown_record", "The organization has no such record.")],
  };
}

/** The signed-in person of a `user:` actor; `system:` jobs hold no roles yet. */
export function actorUser(actor: string): UserId | undefined {
  if (!actor.startsWith("user:")) return undefined;
  const id = actor.slice(5);
  return isUserId(id) ? id : undefined;
}

/**
 * A resolved session, as T-037's `resolveSession` gives it (D-069): only
 * the person, the organization and the session's ID are used. Its
 * `systemAdmin` flag is deliberately not read: whether someone is a system
 * manager is read again in each operation's transaction.
 */
export interface SessionLike {
  readonly userId: string;
  readonly organizationId: string;
  /** Its ID, so the person's grants follow its site unlocks (T-019d2). */
  readonly sessionId?: string;
}

/**
 * The service context for a resolved session: the organization,
 * `user:<id>` and, when given, the session's ID (site unlocks, T-019d2).
 */
export function contextFromSession(session: SessionLike): {
  readonly organizationId: OrganizationId;
  readonly actor: string;
  readonly sessionId?: SessionId;
} {
  return Object.freeze({
    organizationId: session.organizationId as OrganizationId,
    actor: `user:${session.userId}`,
    ...(session.sessionId === undefined ? {} : { sessionId: session.sessionId as SessionId }),
  });
}

/**
 * The actor's access in the organization, or `not_permitted` for a job, an
 * unknown or disabled account, or someone with neither a role there nor
 * system manager rights.
 */
export async function readAccess(
  tx: Queryable,
  organizationId: OrganizationId,
  actor: string,
  options: { readonly lock?: boolean; readonly standing?: boolean } = {},
): Promise<{ readonly ok: true; readonly value: Access; readonly userId: UserId } | Refusal> {
  const userId = actorUser(actor);
  if (userId === undefined) return notPermitted();
  const access = await loadAccess(tx, organizationId, userId, options);
  if (access === undefined || (!access.systemManager && access.grants.length === 0)) {
    return notPermitted();
  }
  return { ok: true, value: access, userId };
}

/**
 * `readAccess` for the pages of a site (T-207f, D-1061), which someone with
 * no role but an exhibit to edit may ask about too. The caller looks at
 * `exhibitsOnSite`; everything that asks `readAccess` refuses them.
 */
export async function readExhibitAccess(
  tx: Queryable,
  organizationId: OrganizationId,
  actor: string,
): Promise<{ readonly ok: true; readonly value: Access; readonly userId: UserId } | Refusal> {
  const userId = actorUser(actor);
  if (userId === undefined) return notPermitted();
  const access = await loadAccess(tx, organizationId, userId);
  if (
    access === undefined ||
    (!access.systemManager && access.grants.length === 0 && (access.exhibits ?? []).length === 0)
  ) {
    return notPermitted();
  }
  return { ok: true, value: access, userId };
}

/**
 * Answers permission questions about records for one operation. A person
 * with any scoped grant needs the arrangement as it is now: the first such
 * question takes the organization's arrangement lock (before any record
 * row lock, as D-065 orders them), so no unit moves until COMMIT. Anyone
 * else is asked about the whole catalog only and takes no lock.
 *
 * The lock is exclusive for an operation that writes (`mode: "write"`), and
 * shared for one that only reads (`"read"`): scoped reads then run side by
 * side, while every move (which holds the lock exclusively, D-065 and
 * service.ts) still waits for them, and they for it, so a read never sees
 * a move half done. A write keeps it exclusive because it may move what it
 * writes, and a shared lock can't safely be raised to an exclusive one.
 */
export class RecordAccess {
  private locked = false;
  private readonly sites = new Set<SiteId>();

  constructor(
    private readonly tx: Queryable,
    private readonly organizationId: OrganizationId,
    readonly access: Access,
    private readonly mode: "write" | "read" = "write",
  ) {}

  /** Where another record of the organization is now (T-171b3b), or undefined when gone. */
  async placeOf(id: RecordId): Promise<RecordPlace | undefined> {
    return readRecordPlace(this.tx, this.organizationId, id);
  }

  /** Whether the person's checks depend on where records sit (any scoped grant). */
  get scoped(): boolean {
    return hasScopedGrants(this.access);
  }

  /**
   * Takes the arrangement lock now if the person has scoped grants, so
   * every place read after it is as it will stay until COMMIT. Call before
   * reading any record's place.
   */
  async settle(): Promise<void> {
    if (!hasScopedGrants(this.access) || this.locked) return;
    await lockArrangement(
      this.tx,
      this.organizationId,
      this.mode === "read" ? "shared" : "exclusive",
    );
    this.locked = true;
  }

  /**
   * The target for a record at `position`: its home site (D-074), the sites
   * it is shared into (stored records only; none until T-041b), and the
   * units holding it when the person has scoped grants.
   */
  async target(position: RecordPosition): Promise<PermissionTarget> {
    const site = position.siteId ?? null;
    const sharedInto =
      position.id === undefined
        ? new Set<SiteId>()
        : await sitesSharedInto(this.organizationId, position.id);
    if (!hasScopedGrants(this.access)) return { on: "catalog", site, sharedInto };
    await this.settle();
    return {
      on: "units",
      units: await unitsHolding(this.tx, this.organizationId, position),
      site,
      sharedInto,
    };
  }

  /**
   * Whether the site is one of the organization's and the person may work
   * in it (a role on it or on every site, or a system manager).
   */
  async worksOn(siteId: SiteId): Promise<boolean> {
    if (!worksOnSite(this.access, siteId)) return false;
    // Asked once for each site: a site is never deleted (S-122).
    if (this.sites.has(siteId)) return true;
    const found = (await readSite(this.tx, this.organizationId, siteId)) !== undefined;
    if (found) this.sites.add(siteId);
    return found;
  }

  /** Whether any of `permissions` is held at `target`. */
  allows(permissions: readonly Permission[], target: PermissionTarget): boolean {
    return permissions.some((p) => permits(this.access, p, target));
  }

  /**
   * For a stored record: `noSuchRecord` unless the actor may view it, then
   * `not_permitted` unless every one of `all` and any one of `any` (if
   * given) is held there. Viewing through a share (T-041b) never lets
   * anyone change the record: changes are asked at its home site only.
   */
  async onRecord(
    position: RecordPosition & { readonly id: RecordId },
    all: readonly Permission[],
    any: readonly Permission[] = [],
  ): Promise<Refusal | undefined> {
    const target = await this.target(position);
    if (!permits(this.access, "records.view", target)) return noSuchRecord();
    if (!all.every((p) => permits(this.access, p, target))) return notPermitted();
    if (any.length > 0 && !this.allows(any, target)) return notPermitted();
    return undefined;
  }

  /** Whether the actor may view the stored record now at `place`. */
  private async views(id: RecordId, place: RecordPlace): Promise<boolean> {
    const target = await this.target({
      kind: place.kind,
      id,
      parentId: place.parentId,
      represents: place.represents,
      siteId: place.siteId,
    });
    return permits(this.access, "records.view", target);
  }

  /**
   * S-028: for a first look before the record's row lock, whether
   * `onRecord` would allow `all` and `any` on the record as it is now, and
   * the version that look read, taking no row lock at all (the arrangement
   * lock is taken as for any check, D-065). `undefined` for a record that
   * doesn't exist. The answer holds only while the record stays at that
   * version: check again under the row lock.
   */
  async allowsUnlocked(
    id: RecordId,
    all: readonly Permission[],
    any: readonly Permission[] = [],
  ): Promise<{ readonly allowed: boolean; readonly version: number } | undefined> {
    const scoped = hasScopedGrants(this.access);
    if (scoped) await this.settle();
    const found = (
      await placesHolding(this.tx, this.organizationId, [id], { units: scoped, lock: false })
    ).get(id);
    if (found === undefined) return undefined;
    const target = await this.heldTarget(id, found.place, found.units);
    const allowed =
      permits(this.access, "records.view", target) &&
      all.every((p) => permits(this.access, p, target)) &&
      (any.length === 0 || this.allows(any, target));
    return { allowed, version: found.place.version };
  }

  /**
   * Of `ids`, the records that exist and on which `onRecord` would allow
   * `all` and any one of `any(kind)`, as they are now: every place read in
   * one statement and no record row locked (S-086 item 2, for a list a
   * person only reads; the arrangement lock is taken as for any check).
   */
  async allowedAmongUnlocked(
    ids: readonly RecordId[],
    all: readonly Permission[],
    any: (kind: string) => readonly Permission[] = () => [],
  ): Promise<ReadonlySet<RecordId>> {
    const allowed = new Set<RecordId>();
    if (ids.length === 0) return allowed;
    const scoped = hasScopedGrants(this.access);
    if (scoped) await this.settle();
    const found = await placesHolding(this.tx, this.organizationId, ids, {
      units: scoped,
      lock: false,
    });
    for (const [id, { place, units }] of found) {
      const target = await this.heldTarget(id, place, units);
      const some = any(place.kind);
      if (
        permits(this.access, "records.view", target) &&
        all.every((p) => permits(this.access, p, target)) &&
        (some.length === 0 || this.allows(some, target))
      ) {
        allowed.add(id);
      }
    }
    return allowed;
  }

  /** The target for a stored record at `place`, with the units `placesHolding` found. */
  private async heldTarget(
    id: RecordId,
    place: RecordPlace,
    units: ReadonlySet<RecordId> | undefined,
  ): Promise<PermissionTarget> {
    const site = place.siteId ?? null;
    const sharedInto = await sitesSharedInto(this.organizationId, id);
    return hasScopedGrants(this.access)
      ? { on: "units", units: units ?? new Set(), site, sharedInto }
      : { on: "catalog", site, sharedInto };
  }

  /**
   * Of `ids`, the records that exist and that the actor may not view (none
   * for a system manager). A link to one of them is answered as a link to a
   * record that doesn't exist.
   */
  async hiddenAmong(ids: readonly RecordId[]): Promise<ReadonlySet<RecordId>> {
    const hidden = new Set<RecordId>();
    if (ids.length === 0 || this.access.systemManager) return hidden;
    // S-028: every place (and, for scoped grants, the units holding each)
    // read at once, after the arrangement lock, with the answers reading
    // them one by one (`views`) gives.
    const scoped = hasScopedGrants(this.access);
    if (scoped) await this.settle();
    const found = await placesHolding(this.tx, this.organizationId, ids, { units: scoped });
    for (const [id, { place, units }] of found) {
      const target = await this.heldTarget(id, place, units);
      if (!permits(this.access, "records.view", target)) hidden.add(id);
    }
    return hidden;
  }

  /**
   * For the place a record is put (a new record's, or where one moves to):
   * its home site (`siteId`) and the units above its parent, or those of
   * what it represents, never the record itself. The parent or represented
   * record is locked `FOR SHARE` and must be one the actor may view;
   * otherwise the refusal is the one for a parent or represented record that
   * doesn't exist. Take the arrangement lock (if needed) before calling.
   */
  async intoPlace(
    position: RecordPosition,
    any: readonly Permission[],
    stored: boolean,
  ): Promise<Refusal | undefined> {
    // A unit's parent, the collection an item is filed in (D-373), or what
    // a scan represents.
    const filed = position.kind === "archival_unit" || position.kind === "object";
    const placeId = filed
      ? (position.parentId ?? null)
      : position.kind === "digital_asset"
        ? (position.represents ?? null)
        : null;
    if (placeId !== null) {
      const locked = await lockRecord(this.tx, this.organizationId, placeId, "share");
      const place =
        locked === undefined
          ? undefined
          : await readRecordPlace(this.tx, this.organizationId, placeId);
      if (place === undefined || !(await this.views(placeId, place))) {
        return filed
          ? {
              ok: false,
              issues: [
                issue(
                  ["parentId"],
                  "missing_parent",
                  position.kind === "object"
                    ? "There is no collection (archival unit) with this ID in the organization."
                    : stored
                      ? "The unit it would be filed under doesn't exist, or is not an archival unit."
                      : "There is no archival unit with this ID in the organization.",
                ),
              ],
            }
          : {
              ok: false,
              issues: [
                issue(
                  ["represents"],
                  "unknown_record",
                  "The organization has no record with this ID.",
                ),
              ],
            };
      }
      // Items belong to one site (D-074): a unit is filed under a unit of
      // its own home site, a scan represents a record of its own site, so
      // nothing (inherited values, a scan's place) reaches across sites. Only
      // system managers file across sites.
      if (!this.access.systemManager && place.siteId !== (position.siteId ?? null)) {
        return {
          ok: false,
          issues: [
            issue(
              filed ? ["parentId"] : ["represents"],
              "other_site",
              position.kind === "archival_unit"
                ? "A unit is filed under a unit of its own site."
                : position.kind === "object"
                  ? "An item is filed in a collection of its own site."
                  : "A scan represents a record of its own site.",
            ),
          ],
        };
      }
    }
    const target = await this.target({
      kind: position.kind,
      parentId: position.parentId ?? null,
      represents: position.represents ?? null,
      siteId: position.siteId ?? null,
    });
    if (this.allows(any, target)) return undefined;
    return notPermitted();
  }
}

/** The permissions that let a person change a record of this kind. */
export function editPermissions(kind: string): readonly Permission[] {
  return kind === "digital_asset" ? ["records.edit", "media.attach"] : ["records.edit"];
}

/** The permissions that let a person make a record of this kind. */
export function createPermissions(kind: string): readonly Permission[] {
  return kind === "digital_asset" ? ["records.create", "media.attach"] : ["records.create"];
}

/**
 * The default `ServiceOptions.mayChangePublicOutput` (T-034, D-076): who may
 * change what the public sees, by `records.publish` at the record's place
 * (its home site and, for scoped grants, the units holding it). Asked
 * before the operation has looked the record up, so it looks it up itself,
 * in the session's organization only: a record that doesn't exist and one
 * the actor may not view get exactly `unknown_record`; one they can see
 * but not publish, `not_permitted`. It writes nothing. It takes the locks
 * the operation takes next anyway, in the same order (the arrangement lock
 * for scoped grants, then the record's row `FOR NO KEY UPDATE`), so the
 * place it checked is the place until COMMIT.
 */
export async function publishPermission(
  tx: Queryable,
  request: {
    readonly organizationId: OrganizationId;
    readonly actor: string;
    readonly recordId: RecordId;
  },
): Promise<Refusal | undefined> {
  const access = await readAccess(tx, request.organizationId, request.actor);
  if (!access.ok) return access;
  const checker = new RecordAccess(tx, request.organizationId, access.value);
  await checker.settle();
  if ((await lockRecord(tx, request.organizationId, request.recordId)) === undefined) {
    return noSuchRecord();
  }
  const place = await readRecordPlace(tx, request.organizationId, request.recordId);
  if (place === undefined) return noSuchRecord();
  return checker.onRecord(
    {
      kind: place.kind,
      id: request.recordId,
      parentId: place.parentId,
      represents: place.represents,
      siteId: place.siteId,
    },
    ["records.publish"],
  );
}

/**
 * The whole sites on which the person holds `permission` for every record
 * (D-074, D-079): a system manager every record (`"all"`); anyone else the
 * sites of their whole-catalog grants holding it (every site of the
 * organization for a grant on every site, never records on no site).
 * Scoped grants (a unit's subtree) don't count: filtering by subtree in the
 * query is a later task, and filtering a page afterwards would show, by a
 * short page, that hidden records matched. (Moved here from service.ts for
 * the Authorities screen, T-138a.)
 */
export async function wholeSites(
  tx: Queryable,
  organizationId: OrganizationId,
  access: Access,
  permission: Permission,
): Promise<"all" | readonly string[]> {
  if (access.systemManager) return "all";
  const holding = access.grants.filter(
    (g) => g.scope === null && grantPermissions(g).includes(permission),
  );
  if (holding.some((g) => g.siteId === null)) return organizationSiteIds(tx, organizationId);
  return [...new Set(holding.map((g) => g.siteId as string))];
}

// ---- Whose storage a place is (S-3540, D-1508): each site keeps its own rooms,
// shelves, boxes and folders. A place the person may not see answers as one that
// isn't there. Here, so it adds no module at start-up.

type StoragePermission = "records.view" | "records.edit";

/** The site a stored location names. */
export function siteOfPlace(definition: unknown): SiteId | null {
  return (definition as Partial<StorageLocation> | null | undefined)?.siteId ?? null;
}

/** Whether the person holds `permission` for the storage of `siteId`. */
export function mayOnStorage(
  access: Access,
  permission: StoragePermission,
  siteId: string | null | undefined,
): boolean {
  return (
    access.systemManager ||
    (siteId != null && holdsForWholeCatalog(access, permission, siteId as SiteId))
  );
}

/** Whether the person holds `permission` for the place itself. */
export function mayOnPlace(
  access: Access,
  permission: StoragePermission,
  definition: unknown,
): boolean {
  return mayOnStorage(access, permission, siteOfPlace(definition));
}

/** Whether a record of `recordSite` may go into a place of `placeSite`: its own site's only. */
export function sameStorage(recordSite: string | null, placeSite: string | null): boolean {
  return recordSite === null || placeSite === null || recordSite === placeSite;
}

export const OTHER_SITE_MESSAGE =
  "That place is another site's storage. Choose one of this record's own site.";

export function otherSite(path: (string | number)[]): ServiceRefusal {
  return { ok: false, issues: [issue(path, "other_site", OTHER_SITE_MESSAGE)] };
}

/** A move the database refused: into another site's place, or `missing` for a record that is gone. */
export function moveRefusal(
  code: "missing_record" | "other_site",
  path: (string | number)[],
  missing: ServiceRefusal,
): ServiceRefusal {
  return code === "other_site" ? otherSite(path) : missing;
}
