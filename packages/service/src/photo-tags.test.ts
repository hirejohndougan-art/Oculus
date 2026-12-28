// People tagged in a photo through the service (T-195, D-471), over a fresh
// database: staff who may edit the asset add, change and remove tags; a
// tagged agent the reader can't see is never named; every change is
// logged; the public functions give out only tags that aren't staff-only,
// on public photos, naming agents public on the site. Every person, site
// and record here is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  newOrganizationId,
  newRecordId,
  type Issue,
  type OrganizationId,
  type RecordId,
  type SiteId,
  type UserId,
  type Validated,
} from "@oculus/core";
import {
  grantWriterRole,
  insertOrganization,
  insertTemplateVersion,
  migrate,
  openDatabase,
  readPublicPhotoTags,
  readPublicPhotosOfPerson,
  sql,
  type Database,
  type Queryable,
} from "@oculus/db";
import {
  freshDatabase,
  testServerUrl,
  type TestDatabase,
} from "../../db/src/test-database.fixtures.js";
import { createService, type RecordService, type ServiceResult } from "./service.js";
import { actorOf, grant, makeSite, people, type People } from "./people.fixtures.js";

interface Setup {
  testDb: TestDatabase;
  owner: Database;
  writer: Database;
  roles: string[];
}

let setup: Promise<Setup> | undefined;
let s: Setup;
let service: RecordService;
let folks: People;
let peopleReady: Promise<People> | undefined;

async function withRole(q: Queryable, statement: string, role: string): Promise<void> {
  await q.rows(sql`SELECT set_config('oculus_test.role', ${role}, true),
                          set_config('oculus_test.statement', ${statement}, true)`);
  await q.execute(sql`DO $$ BEGIN
    EXECUTE format(current_setting('oculus_test.statement'), current_setting('oculus_test.role'));
  END $$`);
}

async function ready(): Promise<void> {
  setup ??= (async () => {
    const testDb = await freshDatabase();
    await migrate({ connectionString: testDb.url });
    const role = `oculus_t195_writer_${newRecordId().slice(0, 8)}`;
    const server = openDatabase(testServerUrl(), { max: 1 });
    try {
      await server.transaction((q) => withRole(q, "CREATE ROLE %I LOGIN", role));
    } finally {
      await server.close();
    }
    const owner = openDatabase(testDb.url, { max: 4 });
    await owner.transaction((q) => grantWriterRole(q, role));
    const u = new URL(testDb.url);
    u.username = role;
    return { testDb, owner, writer: openDatabase(u.toString(), { max: 6 }), roles: [role] };
  })();
  s = await setup;
  service = createService(s.writer);
  peopleReady ??= (async () => {
    const holding = newOrganizationId();
    ok(await insertOrganization(s.owner, { id: holding, name: "Invented Holding Society" }));
    return people(s.owner, holding);
  })();
  folks = await peopleReady;
}

beforeAll(() => ready().catch(() => undefined));

afterAll(async () => {
  const done = await setup?.catch(() => undefined);
  if (!done) return;
  for (const pool of [done.writer, done.owner]) await pool.close();
  await done.testDb.drop();
  const server = openDatabase(testServerUrl(), { max: 1 });
  try {
    for (const role of done.roles) {
      await server.transaction((q) => withRole(q, "DROP ROLE IF EXISTS %I", role));
    }
  } finally {
    await server.close();
  }
});

function ok<T>(result: Validated<T> | ServiceResult<T> | undefined): T {
  if (result === undefined) throw new Error("not found");
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return result.value;
}

function codes(result: { ok: boolean; issues?: readonly Issue[] }): string[] {
  return result.ok ? [] : (result.issues ?? []).map((i) => i.code);
}

const at = (organizationId: OrganizationId, userId: UserId, siteId?: SiteId) => ({
  organizationId,
  actor: actorOf(userId),
  ...(siteId === undefined ? {} : { siteId }),
});

let count = 0;

async function world() {
  await ready();
  count += 1;
  const tag = String(count);
  const org = newOrganizationId();
  ok(await insertOrganization(s.owner, { id: org, name: `Invented Tags Society ${tag}` }));
  ok(
    await insertTemplateVersion(s.owner, {
      key: "t-any",
      organizationId: org,
      label: "Anything",
      appliesTo: ["object", "digital_asset", "agent"],
      fields: [
        {
          key: "rights",
          label: "Rights",
          kind: "rights",
          required: false,
          repeatable: false,
          visibility: "public",
          inherited: false,
        },
        {
          key: "note",
          label: "Note",
          kind: "text",
          required: false,
          repeatable: false,
          visibility: "public",
          inherited: false,
        },
      ],
    }),
  );
  const root = folks.root;
  const s1 = await makeSite(service, root, org, `Invented tags one ${tag}`);
  const s2 = await makeSite(service, root, org, `Invented tags two ${tag}`);
  const cataloger = await folks.member(org, `cataloger-${tag}`);
  await grant(service, root, org, { userId: cataloger, role: "cataloger", siteId: s1 });
  const reader = await folks.member(org, `reader-${tag}`);
  await grant(service, root, org, { userId: reader, role: "read_only", siteId: s1 });
  const manager2 = await folks.member(org, `manager2-${tag}`);
  await grant(service, root, org, { userId: manager2, role: "site_manager", siteId: s2 });
  const make = async (siteId: SiteId, input: Record<string, unknown>): Promise<RecordId> =>
    ok(
      await service.createRecord(
        { organizationId: org, actor: actorOf(root), siteId },
        {
          templateKey: "t-any",
          fields: { rights: { uri: "http://rightsstatements.org/vocab/InC/1.0/" } },
          ...input,
        },
      ),
    ).record.id;
  const ada = await make(s1, { kind: "agent", agentType: "person", title: "Invented Ada Tagged" });
  const cy = await make(s1, {
    kind: "agent",
    agentType: "person",
    title: "Invented Cy Unpublished",
  });
  const bob = await make(s2, {
    kind: "agent",
    agentType: "person",
    title: "Invented Bob Elsewhere",
  });
  const picnic = await make(s1, { kind: "object", title: "Invented picnic" });
  const scan = await make(s1, {
    kind: "digital_asset",
    title: "Invented picnic scan",
    mediaType: "image/jpeg",
    represents: picnic,
  });
  const fileId = newRecordId();
  await s.owner.execute(sql`
    INSERT INTO public.stored_files (organization_id, id, record_id, sha256, byte_size,
      media_type, original_name, created_by, created_at)
    VALUES (${org}::uuid, ${fileId}::uuid, ${scan}::uuid, ${"c".repeat(64)},
      10, 'image/jpeg', 'picnic.jpg', ${actorOf(root)}, date_trunc('milliseconds', now()))`);
  return { org, root, s1, s2, cataloger, reader, manager2, ada, cy, bob, picnic, scan, fileId };
}

const region = { x: 0.1, y: 0.1, w: 0.2, h: 0.3 };

describe("people tagged in a photo (T-195)", () => {
  it("are added by staff who may edit the photo, naming only agents they can see", async () => {
    const w = await world();
    const ctx = (u: UserId, site: SiteId = w.s1) => at(w.org, u, site);
    const first = newRecordId();
    const made = ok(
      await service.savePhotoTag(ctx(w.cataloger), first, {
        tag: { fileId: w.fileId, region, personId: w.ada, staffOnly: false },
        expectedVersion: 0,
      }),
    );
    expect(made.person).toEqual({ id: w.ada, title: "Invented Ada Tagged" });
    expect(made.canEdit).toBe(true);
    expect(
      codes(
        await service.savePhotoTag(ctx(w.reader), newRecordId(), {
          tag: { fileId: w.fileId, region, name: "Invented Name", staffOnly: false },
          expectedVersion: 0,
        }),
      ),
    ).toEqual(["not_permitted"]);
    expect(
      codes(
        await service.savePhotoTag(ctx(w.manager2, w.s2), newRecordId(), {
          tag: { fileId: w.fileId, region, name: "Invented Name", staffOnly: false },
          expectedVersion: 0,
        }),
      ),
    ).toEqual(["unknown_file"]);
    expect(
      codes(
        await service.savePhotoTag(ctx(w.cataloger), newRecordId(), {
          tag: { fileId: w.fileId, region, personId: w.bob, staffOnly: false },
          expectedVersion: 0,
        }),
      ),
    ).toEqual(["unknown_person"]);
    expect(
      codes(
        await service.savePhotoTag(ctx(w.cataloger), newRecordId(), {
          tag: { fileId: w.fileId, region, personId: w.picnic, staffOnly: false },
          expectedVersion: 0,
        }),
      ),
    ).toEqual(["unknown_person"]);
    expect(
      codes(
        await service.savePhotoTag(ctx(w.cataloger), newRecordId(), {
          tag: { fileId: w.fileId, region, name: "A", staffOnly: false, page: 2 },
          expectedVersion: 0,
        }),
      ),
    ).toEqual(["no_pages"]);
    // The system manager tags Bob of the other site: the cataloger sees a tag, not who.
    ok(
      await service.savePhotoTag(at(w.org, w.root), newRecordId(), {
        tag: {
          fileId: w.fileId,
          region: { x: 0.5, y: 0.1, w: 0.2, h: 0.3 },
          personId: w.bob,
          staffOnly: false,
        },
        expectedVersion: 0,
      }),
    );
    const listed = ok(await service.listPhotoTags(ctx(w.reader), w.picnic));
    expect(listed.tags).toHaveLength(2);
    expect(listed.tags.map((t) => t.canEdit)).toEqual([false, false]);
    const hidden = listed.tags.find((t) => t.hiddenPerson === true);
    expect(hidden?.person).toBeUndefined();
    expect(JSON.stringify(listed)).not.toContain(w.bob);
    expect(JSON.stringify(listed)).not.toContain("Invented Bob");
    expect(codes(await service.listPhotoTags(ctx(w.manager2, w.s2), w.picnic))).toEqual([
      "unknown_record",
    ]);
  });

  it("keep the person from being merged into another until they name the kept one (S-1671)", async () => {
    const w = await world();
    const ctx = at(w.org, w.cataloger, w.s1);
    const tagId = newRecordId();
    const tag = { fileId: w.fileId, region, staffOnly: false };
    const save = (personId: RecordId, expectedVersion: number) =>
      service.savePhotoTag(ctx, tagId, { tag: { ...tag, personId }, expectedVersion });
    ok(await save(w.cy, 0));
    const merge = async () =>
      service.mergeAuthorities(ctx, {
        keptId: w.ada,
        mergedId: w.cy,
        keptVersion: ok(await service.readRecord(ctx, w.ada)).version,
        mergedVersion: ok(await service.readRecord(ctx, w.cy)).version,
      });
    expect(codes(await merge())).toEqual(["named_by_id"]);
    ok(await save(w.ada, 1));
    expect(codes(await merge())).not.toContain("named_by_id");
  });

  it("changes and removes tags by version, keeping each on its file, and logs every change", async () => {
    const w = await world();
    const ctx = at(w.org, w.cataloger, w.s1);
    const id = newRecordId();
    ok(
      await service.savePhotoTag(ctx, id, {
        tag: {
          fileId: w.fileId,
          region,
          unidentified: true,
          note: "man, second from left",
          staffOnly: false,
        },
        expectedVersion: 0,
      }),
    );
    const changed = ok(
      await service.savePhotoTag(ctx, id, {
        tag: { fileId: w.fileId, region, personId: w.ada, staffOnly: true },
        expectedVersion: 1,
      }),
    );
    expect(changed.version).toBe(2);
    expect(changed.staffOnly).toBe(true);
    expect(
      codes(
        await service.savePhotoTag(ctx, id, {
          tag: { fileId: w.fileId, region, personId: w.ada, staffOnly: true },
          expectedVersion: 1,
        }),
      ),
    ).toEqual(["version_conflict"]);
    expect(
      codes(
        await service.savePhotoTag(ctx, id, {
          tag: { fileId: newRecordId(), region, personId: w.ada, staffOnly: true },
          expectedVersion: 2,
        }),
      ),
    ).toEqual(["unknown_file"]);
    // An agent still tagged can't be deleted.
    expect(
      codes(await service.deleteRecord(at(w.org, w.root, w.s1), w.ada, { expectedVersion: 1 })),
    ).toContain("tagged_in_photos");
    ok(await service.deletePhotoTag(ctx, id, 2));
    const after = ok(await service.listPhotoTags(ctx, w.picnic));
    expect(after.tags).toEqual([]);
    expect(after.history.map((h) => h.action)).toEqual(["removed", "changed", "added"]);
    await expect(
      s.owner.execute(
        sql`DELETE FROM public.photo_tag_events WHERE organization_id = ${w.org}::uuid`,
      ),
    ).rejects.toThrow(/never changed/);
  });

  it("names the message from the public a tag came from, for those who read it (T-196c4)", async () => {
    const w = await world();
    const message = async (recordId: RecordId): Promise<string> => {
      const id = newRecordId();
      await s.owner.execute(sql`
        INSERT INTO public.item_messages (organization_id, id, site_id, record_id, kind, urgent,
          sender_name, sender_email, message)
        VALUES (${w.org}::uuid, ${id}::uuid, ${w.s1}::uuid, ${recordId}::uuid, 'know_more',
          false, 'Invented Visitor', 'visitor@example.org', 'Ada is on the left.')`);
      return id;
    };
    const about = await message(w.picnic);
    const elsewhere = await message(w.ada);
    const save = (u: UserId, messageId: string) =>
      service.savePhotoTag(at(w.org, u, w.s1), newRecordId(), {
        tag: { fileId: w.fileId, region, personId: w.ada, staffOnly: false },
        expectedVersion: 0,
        fromMessage: { siteId: w.s1, messageId },
      });
    // A cataloger who doesn't read the site's messages can't name one.
    expect(codes(await save(w.cataloger, about))).toEqual(["unknown_message"]);
    ok(await service.addItemMessageReader(at(w.org, w.root, w.s1), w.s1, w.cataloger));
    expect(codes(await save(w.cataloger, elsewhere))).toEqual(["unknown_message"]);
    expect(
      codes(
        await service.savePhotoTag(at(w.org, w.cataloger, w.s1), newRecordId(), {
          tag: { fileId: w.fileId, region, name: "Invented Name", staffOnly: false },
          expectedVersion: 0,
          fromMessage: { siteId: w.s1 },
        }),
      ),
    ).toEqual(["invalid_message"]);
    ok(await save(w.cataloger, about));
    const listed = ok(await service.listPhotoTags(at(w.org, w.cataloger, w.s1), w.picnic));
    expect(listed.history[0]?.tag.itemMessage).toBe(about);
    expect(JSON.stringify(listed)).not.toContain("visitor@example.org");
    expect(JSON.stringify(listed)).not.toContain("Invented Visitor");
  });

  it("keeps the tags of a photo kept under the NAGPRA mark, and their history, from anyone without NAGPRA access (S-1742)", async () => {
    const w = await world();
    const cataloger = at(w.org, w.cataloger, w.s1);
    const root = at(w.org, w.root, w.s1);
    const id = newRecordId();
    const tag = { fileId: w.fileId, region, name: "Invented Ancestor", staffOnly: true };
    ok(await service.savePhotoTag(cataloger, id, { tag, expectedVersion: 0 }));
    // The mark is on the item the photo shows, not on the photo.
    await s.owner.execute(sql`
      INSERT INTO public.record_nagpra_marks (organization_id, record_id, category, set_by)
      VALUES (${w.org}::uuid, ${w.picnic}::uuid, 'sacred_object', ${w.root}::uuid)`);
    for (const record of [w.picnic, w.scan]) {
      expect(ok(await service.listPhotoTags(cataloger, record))).toEqual({ tags: [], history: [] });
      const seen = ok(await service.listPhotoTags(root, record));
      expect(seen.tags.map((t) => t.name)).toEqual(["Invented Ancestor"]);
      expect(seen.history).toHaveLength(1);
    }
    expect(codes(await service.savePhotoTag(cataloger, id, { tag, expectedVersion: 1 }))).toEqual([
      "nagpra_restricted",
    ]);
    expect(codes(await service.deletePhotoTag(cataloger, id, 1))).toEqual(["nagpra_restricted"]);
    ok(await service.deletePhotoTag(root, id, 1));
  });

  it("lists photos with unidentified people and people with no photo (T-195c2)", async () => {
    const w = await world();
    const root = at(w.org, w.root, w.s1);
    const saved = ok(
      await service.savePhotoTag(root, newRecordId(), {
        tag: { fileId: w.fileId, region, unidentified: true, staffOnly: false },
        expectedVersion: 0,
      }),
    );
    ok(
      await service.savePhotoTag(root, newRecordId(), {
        tag: { fileId: w.fileId, region, personId: w.ada, staffOnly: false },
        expectedVersion: 0,
      }),
    );
    const photos = ok(await service.photosWithUnidentified(at(w.org, w.reader, w.s1)));
    expect(photos.records.map((p) => [p.id, p.itemId, p.unidentified])).toEqual([
      [w.scan, w.picnic, 1],
    ]);
    const people = ok(await service.peopleWithoutPhotos(at(w.org, w.reader, w.s1)));
    const ids = people.records.map((p) => p.id);
    expect(ids).not.toContain(w.ada);
    expect(ids).toContain(w.cy);
    // On another site, the first site's records aren't listed.
    const elsewhere = ok(await service.photosWithUnidentified(at(w.org, w.manager2, w.s2)));
    expect(elsewhere.records).toEqual([]);
    const paged = ok(await service.peopleWithoutPhotos(root, { limit: 1 }));
    expect(paged.records.length).toBeLessThanOrEqual(1);
    expect((await service.photosWithUnidentified(root, { limit: 500 })).ok).toBe(false);
    ok(await service.deletePhotoTag(root, saved.id, 1));
    expect(ok(await service.photosWithUnidentified(root)).records).toEqual([]);
  });

  it("gives the public only tags that aren't staff-only, on public photos, of public agents", async () => {
    const w = await world();
    const root = at(w.org, w.root, w.s1);
    const save = async (tag: Record<string, unknown>) =>
      ok(
        await service.savePhotoTag(root, newRecordId(), {
          tag: { fileId: w.fileId, region, staffOnly: false, ...tag },
          expectedVersion: 0,
        }),
      );
    await save({ personId: w.ada, note: "staff remark" });
    await save({ personId: w.cy });
    await save({ name: "Invented Private Name", staffOnly: true });
    await save({ name: "Invented Plain Name" });
    await save({ unidentified: true, note: "woman, far right" });
    const publicTags = async () =>
      (
        await s.owner.rows<{ tags: { personTitle?: string; name?: string; note?: string }[] }>(sql`
        SELECT public.public_photo_tags(${w.org}::uuid, ${w.s1}::uuid, ${w.picnic}::uuid) AS tags`)
      )[0]?.tags ?? [];
    expect(await publicTags()).toEqual([]);
    for (const id of [w.picnic, w.scan, w.ada]) {
      ok(await service.publish(root, id, { expectedVersion: 1 }));
    }
    const tags = await publicTags();
    expect(tags.map((t) => t.personTitle ?? t.name ?? t.note).sort()).toEqual([
      "Invented Ada Tagged",
      "Invented Plain Name",
      "woman, far right",
    ]);
    const text = JSON.stringify(tags);
    for (const secret of ["staff remark", "Invented Private Name", "Invented Cy", w.cy]) {
      expect(text).not.toContain(secret);
    }
    // Another site gets nothing.
    expect(
      (
        await s.owner.rows<{ tags: unknown[] }>(sql`
        SELECT public.public_photo_tags(${w.org}::uuid, ${w.s2}::uuid, ${w.picnic}::uuid) AS tags`)
      )[0]?.tags,
    ).toEqual([]);
    const photos = (
      await s.owner.rows<{ photos: { assetId: string; itemId?: string }[] }>(sql`
        SELECT public.public_photos_of_person(${w.org}::uuid, ${w.s1}::uuid, ${w.ada}::uuid, 10, 0)
          AS photos`)
    )[0]?.photos;
    expect(photos?.map((p) => [p.assetId, p.itemId])).toEqual([[w.scan, w.picnic]]);
    // The public pages' readers (T-195b): the same, in a read-only, time-limited transaction.
    const read = await readPublicPhotoTags(s.owner, w.org, w.s1, w.picnic);
    expect(read.map((t) => t.personTitle ?? t.name ?? t.note).sort()).toEqual([
      "Invented Ada Tagged",
      "Invented Plain Name",
      "woman, far right",
    ]);
    expect(await readPublicPhotoTags(s.owner, w.org, w.s2, w.picnic)).toEqual([]);
    const of = await readPublicPhotosOfPerson(s.owner, w.org, w.s1, w.ada, {
      offset: 0,
      limit: 10,
    });
    expect(of.map((p) => [p.assetId, p.itemId])).toEqual([[w.scan, w.picnic]]);
    expect(
      await readPublicPhotosOfPerson(s.owner, w.org, w.s1, w.cy, { offset: 0, limit: 10 }),
    ).toEqual([]);
    await expect(
      readPublicPhotosOfPerson(s.owner, w.org, w.s1, w.ada, { offset: 0, limit: 101 }),
    ).rejects.toThrow(RangeError);
    expect(
      (
        await s.owner.rows<{ photos: unknown[] }>(sql`
        SELECT public.public_photos_of_person(${w.org}::uuid, ${w.s1}::uuid, ${w.cy}::uuid, 10, 0)
          AS photos`)
      )[0]?.photos,
    ).toEqual([]);
  });
});
