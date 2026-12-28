// The pictures on a card and the main one (S-2880, D-1440), over a fresh
// database: a person's own pictures and those they are tagged in, a place's
// from the records that name it; staff who may edit the record choose which
// stands in the frame and which part shows; the public function gives only
// pictures the public may see. Everything here is invented.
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
  readPublicMainPicture,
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
    const role = `oculus_s2880_writer_${newRecordId().slice(0, 8)}`;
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
  ok(await insertOrganization(s.owner, { id: org, name: `Invented Cards Society ${tag}` }));
  ok(
    await insertTemplateVersion(s.owner, {
      key: "t-any",
      organizationId: org,
      label: "Anything",
      appliesTo: ["object", "digital_asset", "agent", "place", "event"],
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
          key: "at",
          label: "Place",
          kind: "record_link",
          required: false,
          repeatable: false,
          visibility: "public",
          inherited: false,
          recordKinds: ["place"],
        },
      ],
    }),
  );
  const root = folks.root;
  const s1 = await makeSite(service, root, org, `Invented cards one ${tag}`);
  const s2 = await makeSite(service, root, org, `Invented cards two ${tag}`);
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
  let files = 0;
  /** A scan of `of` with one picture. */
  const picture = async (of: RecordId, title: string, siteId = s1, mediaType = "image/jpeg") => {
    const scan = await make(siteId, { kind: "digital_asset", title, mediaType, represents: of });
    const fileId = newRecordId();
    files += 1;
    await s.owner.execute(sql`
      INSERT INTO public.stored_files (organization_id, id, record_id, sha256, byte_size,
        media_type, original_name, created_by, created_at)
      VALUES (${org}::uuid, ${fileId}::uuid, ${scan}::uuid,
        ${String(files).padStart(4, "0").repeat(16)}, 10, ${mediaType}, 'a.jpg',
        ${actorOf(root)}, date_trunc('milliseconds', now()))`);
    return { scan, fileId };
  };
  const ada = await make(s1, { kind: "agent", agentType: "person", title: "Invented, Ada" });
  const depot = await make(s1, { kind: "place", title: "Invented Depot" });
  const picnic = await make(s1, {
    kind: "object",
    title: "Invented picnic",
    fields: {
      rights: { uri: "http://rightsstatements.org/vocab/InC/1.0/" },
      at: { recordId: depot, label: "Invented Depot" },
    },
  });
  const group = await picture(picnic, "Invented picnic scan");
  const tagAda = async (staffOnly = false) => {
    const id = newRecordId();
    ok(
      await service.savePhotoTag(at(org, root, s1), id, {
        tag: { fileId: group.fileId, region, personId: ada, staffOnly },
        expectedVersion: 0,
      }),
    );
    return id;
  };
  const publish = async (...ids: RecordId[]) => {
    for (const id of ids) ok(await service.publish(at(org, root, s1), id, { expectedVersion: 1 }));
  };
  return {
    org,
    root,
    s1,
    s2,
    cataloger,
    reader,
    manager2,
    ada,
    depot,
    picnic,
    group,
    tag: tagAda,
    picture,
    publish,
  };
}

const region = { x: 0.1, y: 0.1, w: 0.2, h: 0.3 };
const part = { x: 0.2, y: 0, w: 0.4, h: 0.5 };

describe("the pictures on a card (S-2880)", () => {
  it("are the person's own, then those they are tagged in; the first stands in the frame", async () => {
    const w = await world();
    const staff = at(w.org, w.reader, w.s1);
    expect(ok(await service.authorityPhotos(staff, w.ada))).toEqual({
      photos: [],
      more: false,
      canChange: false,
    });
    await w.tag();
    const tagged = ok(await service.authorityPhotos(staff, w.ada));
    expect(tagged.photos).toEqual([
      {
        fileId: w.group.fileId,
        recordId: w.group.scan,
        title: "Invented picnic",
        itemId: w.picnic,
        state: "draft",
        source: "tagged",
        tag: region,
      },
    ]);
    expect(tagged.main).toEqual({ fileId: w.group.fileId, chosen: false });
    const own = await w.picture(w.ada, "Invented portrait");
    const both = ok(await service.authorityPhotos(staff, w.ada));
    expect(both.photos.map((p) => [p.title, p.source])).toEqual([
      ["Invented portrait", "own"],
      ["Invented picnic", "tagged"],
    ]);
    expect(both.main?.fileId).toBe(own.fileId);
    // A recording or a PDF is no picture.
    await w.picture(w.ada, "Invented letter", w.s1, "application/pdf");
    expect(ok(await service.authorityPhotos(staff, w.ada)).photos).toHaveLength(2);
  });

  it("offer a place the pictures of records that name it, and take none of them by itself", async () => {
    const w = await world();
    const ctx = at(w.org, w.cataloger, w.s1);
    const seen = ok(await service.authorityPhotos(ctx, w.depot));
    expect(seen.photos.map((p) => [p.title, p.source])).toEqual([["Invented picnic", "linked"]]);
    expect(seen.main).toBeUndefined();
    const set = ok(
      await service.setMainPicture(ctx, w.depot, { fileId: w.group.fileId, part: null }),
    );
    expect(set.main).toEqual({ fileId: w.group.fileId, chosen: true });
  });

  it("are chosen by someone who may edit the record, from its own pictures only", async () => {
    const w = await world();
    await w.tag();
    const other = await w.picture(w.picnic, "Invented picnic, second scan");
    const ctx = at(w.org, w.cataloger, w.s1);
    const choose = (c: unknown, fileId: string, p: unknown = part) =>
      service.setMainPicture(c, w.ada, { fileId, part: p });
    expect(codes(await choose(at(w.org, w.reader, w.s1), w.group.fileId))).toEqual([
      "not_permitted",
    ]);
    expect(codes(await choose(at(w.org, w.manager2, w.s2), w.group.fileId))).toEqual([
      "unknown_record",
    ]);
    // One of the same item she isn't tagged in, and one that doesn't exist, alike.
    expect(codes(await choose(ctx, other.fileId))).toEqual(["not_shown"]);
    expect(codes(await choose(ctx, newRecordId()))).toEqual(["not_shown"]);
    expect(codes(await choose(ctx, w.group.fileId, { ...part, w: 2 }))).toEqual([
      "invalid_fraction",
    ]);
    expect(
      codes(await service.setMainPicture(ctx, w.picnic, { fileId: w.group.fileId, part })),
    ).toEqual(["unknown_record"]);
    expect(ok(await choose(ctx, w.group.fileId)).main).toEqual({
      fileId: w.group.fileId,
      chosen: true,
      part,
    });
    // Changed in place.
    const moved = { ...part, x: 0.3 };
    expect(ok(await choose(ctx, w.group.fileId, moved)).main?.part).toEqual(moved);
  });

  it("never name an item the reader can't see", async () => {
    const w = await world();
    // A scan on the first site of an item kept on the second.
    const secret = ok(
      await service.createRecord(at(w.org, w.root, w.s2), {
        kind: "object",
        title: "Invented secret album",
        templateKey: "t-any",
        fields: {},
      }),
    ).record.id;
    const scan = await w.picture(secret, "Invented loose photo");
    ok(
      await service.savePhotoTag(at(w.org, w.root), newRecordId(), {
        tag: { fileId: scan.fileId, region, personId: w.ada, staffOnly: false },
        expectedVersion: 0,
      }),
    );
    const seen = ok(await service.authorityPhotos(at(w.org, w.reader, w.s1), w.ada));
    expect(JSON.stringify(seen)).not.toContain("secret");
    expect(JSON.stringify(seen)).not.toContain(secret);
  });

  it("lose the chosen part when the picture is turned, not the choice", async () => {
    const w = await world();
    await w.tag();
    const ctx = at(w.org, w.cataloger, w.s1);
    ok(await service.setMainPicture(ctx, w.ada, { fileId: w.group.fileId, part }));
    ok(
      await service.setImageAdjustments(ctx, w.group.scan, {
        fileId: w.group.fileId,
        steps: ["rotate_right"],
      }),
    );
    const turned = ok(await service.authorityPhotos(ctx, w.ada));
    expect(turned.main).toEqual({ fileId: w.group.fileId, chosen: true });
    expect(turned.photos[0]?.adjust?.turns).toBe(1);
    ok(await service.setMainPicture(ctx, w.ada, { fileId: w.group.fileId, part }));
    expect(ok(await service.authorityPhotos(ctx, w.ada)).main?.part).toEqual(part);
  });

  it("go when the tag does", async () => {
    const w = await world();
    const id = await w.tag();
    const ctx = at(w.org, w.cataloger, w.s1);
    ok(await service.setMainPicture(ctx, w.ada, { fileId: w.group.fileId, part }));
    ok(await service.deletePhotoTag(ctx, id, 1));
    const after = ok(await service.authorityPhotos(ctx, w.ada));
    expect(after.photos).toEqual([]);
    expect(after.main).toBeUndefined();
  });

  it("ask the publisher's permission once the record is public", async () => {
    const w = await world();
    await w.tag();
    await w.publish(w.ada);
    const choose = (u: UserId) =>
      service.setMainPicture(at(w.org, u, w.s1), w.ada, { fileId: w.group.fileId, part });
    expect(codes(await choose(w.cataloger))).toEqual(["not_permitted"]);
    expect((await choose(w.root)).ok).toBe(true);
  });
});

describe("the picture on the public card (S-2880)", () => {
  const read = (w: Awaited<ReturnType<typeof world>>, id: RecordId, site = w.s1) =>
    readPublicMainPicture(s.owner, w.org, site, id);

  it("is one the public may see, of a public record, on its own site", async () => {
    const w = await world();
    await w.tag();
    await w.publish(w.ada);
    expect(await read(w, w.ada)).toBeUndefined();
    await w.publish(w.group.scan);
    // The item isn't public yet: the picture is, under its own title.
    expect(await read(w, w.ada)).toEqual({
      assetId: w.group.scan,
      fileId: w.group.fileId,
      title: "Invented picnic scan",
      tag: region,
    });
    await w.publish(w.picnic);
    expect((await read(w, w.ada))?.itemId).toBe(w.picnic);
    expect(await read(w, w.ada, w.s2)).toBeUndefined();
    ok(
      await service.setMainPicture(at(w.org, w.root, w.s1), w.ada, {
        fileId: w.group.fileId,
        part,
      }),
    );
    expect(await read(w, w.ada)).toMatchObject({ chosen: true, part });
    // Hidden, it is gone; nothing stands in for it.
    ok(await service.setAssetHidden(at(w.org, w.root, w.s1), w.group.scan, { hidden: true }));
    expect(await read(w, w.ada)).toBeUndefined();
  });

  it("is never one known only by a staff-only tag, though staff chose it", async () => {
    const w = await world();
    await w.tag(true);
    await w.publish(w.ada, w.group.scan, w.picnic);
    const root = at(w.org, w.root, w.s1);
    ok(await service.setMainPicture(root, w.ada, { fileId: w.group.fileId, part }));
    expect(await read(w, w.ada)).toBeUndefined();
    const own = await w.picture(w.ada, "Invented portrait");
    expect(await read(w, w.ada)).toBeUndefined();
    await w.publish(own.scan);
    expect(await read(w, w.ada)).toEqual({
      assetId: own.scan,
      fileId: own.fileId,
      title: "Invented portrait",
    });
  });

  it("shows a place only what staff chose or attached", async () => {
    const w = await world();
    await w.publish(w.depot, w.picnic, w.group.scan);
    expect(await read(w, w.depot)).toBeUndefined();
    ok(
      await service.setMainPicture(at(w.org, w.root, w.s1), w.depot, {
        fileId: w.group.fileId,
        part: null,
      }),
    );
    expect(await read(w, w.depot)).toMatchObject({ fileId: w.group.fileId, chosen: true });
  });
});

describe("an item's list of scans (S-2780)", () => {
  it("names each one's first picture and its recipe, and none for a scan without one", async () => {
    const w = await world();
    const ctx = at(w.org, w.cataloger, w.s1);
    await w.picture(w.picnic, "Invented picnic letter", w.s1, "application/pdf");
    const scans = async () =>
      ok(await service.listScansOf(ctx, w.picnic)).scans.map((x) => [x.title, x.picture]);
    expect(await scans()).toEqual([
      ["Invented picnic letter", undefined],
      ["Invented picnic scan", { fileId: w.group.fileId }],
    ]);
    ok(
      await service.setImageAdjustments(ctx, w.group.scan, {
        fileId: w.group.fileId,
        adjust: { turns: 1, angle: 30 },
      }),
    );
    expect((await scans())[1]).toEqual([
      "Invented picnic scan",
      expect.objectContaining({
        fileId: w.group.fileId,
        adjust: expect.objectContaining({ turns: 1, angle: 30 }) as unknown,
      }),
    ]);
  });
});
