// A site's public access through the service (T-080f2, D-152): read and set
// by the site's own managers and system managers; anyone else, another
// site, another organization's and none answer `unknown_site` alike; a bad
// value or a stale version is refused; leaving `password` ends visitors'
// unlocks. Every name and password here is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  hashPassword,
  newOrganizationId,
  newSiteId,
  type Issue,
  type OrganizationId,
  type SiteId,
  type UserId,
} from "@oculus/core";
import {
  insertOrganization,
  migrate,
  openDatabase,
  sql,
  unlockSiteForVisitor,
  visitorUnlocked,
  type Database,
} from "@oculus/db";
import { freshDatabase, type TestDatabase } from "../../db/src/test-database.fixtures.js";
import { actorOf, grant, makeSite, people, type People } from "./people.fixtures.js";
import { createService, type RecordService, type ServiceResult } from "./service.js";

let testDb: TestDatabase;
let db: Database;
let service: RecordService;
let folks: People;
let org: OrganizationId;
let site: SiteId;
let otherSite: SiteId;
let manager: UserId;
let cataloger: UserId;

function ok<T>(result: ServiceResult<T>): T {
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return result.value;
}

function codes(result: { ok: boolean; issues?: readonly Issue[] }): string[] {
  return result.ok ? [] : (result.issues ?? []).map((i) => i.code);
}

const as = (user: UserId, organizationId = org) => ({ organizationId, actor: actorOf(user) });

beforeAll(async () => {
  testDb = await freshDatabase();
  await migrate({ connectionString: testDb.url });
  db = openDatabase(testDb.url, { max: 6 });
  service = createService(db);
  org = newOrganizationId();
  ok(await insertOrganization(db, { id: org, name: "Invented Lantern Society" }));
  folks = await people(db, org);
  site = await makeSite(service, folks.root, org, "Invented Reading Room");
  otherSite = await makeSite(service, folks.root, org, "Invented Annex");
  manager = await folks.member(org, "Manager");
  await grant(service, folks.root, org, { userId: manager, role: "site_manager", siteId: site });
  cataloger = await folks.member(org, "Cataloger");
  await grant(service, folks.root, org, { userId: cataloger, role: "cataloger", siteId: site });
}, 120_000);

afterAll(async () => {
  await db.close();
  await testDb.drop();
});

describe("a site's public access through the service", () => {
  it("is read and set by the site's manager, from the version read", async () => {
    expect(ok(await service.readSitePublicAccess(as(manager), site))).toEqual({
      access: "open",
      version: 0,
      passwordSet: false,
      effective: "open",
    });
    const set = ok(
      await service.setSitePublicAccess(as(manager), site, "password", { expectedVersion: 0 }),
    );
    expect(set).toEqual({
      access: "password",
      version: 1,
      passwordSet: false,
      effective: "restricted",
    });
    expect(
      codes(await service.setSitePublicAccess(as(manager), site, "open", { expectedVersion: 0 })),
    ).toEqual(["version_conflict"]);
    expect(
      codes(await service.setSitePublicAccess(as(manager), site, "closed", { expectedVersion: 1 })),
    ).toEqual(["invalid_access"]);
    expect(
      codes(await service.setSitePublicAccess(as(manager), site, "open", { expectedVersion: -1 })),
    ).toEqual(["invalid_version"]);
    // A system manager too.
    expect(
      ok(
        await service.setSitePublicAccess(as(folks.root), site, "restricted", {
          expectedVersion: 1,
        }),
      ).version,
    ).toBe(2);
  });

  it("answers unknown_site to anyone else, for another site, another organization's and none", async () => {
    const elsewhere = newOrganizationId();
    ok(await insertOrganization(db, { id: elsewhere, name: "Invented Other Society" }));
    const theirs = await makeSite(service, folks.root, elsewhere, "Invented Other Archive");
    for (const [user, target] of [
      [cataloger, site],
      [manager, otherSite],
      [manager, theirs],
      [manager, newSiteId()],
    ] as const) {
      expect(codes(await service.readSitePublicAccess(as(user), target))).toEqual(["unknown_site"]);
      expect(
        codes(await service.setSitePublicAccess(as(user), target, "open", { expectedVersion: 0 })),
      ).toEqual(["unknown_site"]);
    }
  });

  it("ends visitors' unlocks when the setting leaves password", async () => {
    const hash = await hashPassword("harbor kettle orchard 1909");
    await db.execute(sql`
      INSERT INTO public.site_passwords (organization_id, site_id, password_hash, version, set_by)
      VALUES (${org}::uuid, ${otherSite}::uuid, ${hash}, 1, ${folks.root}::uuid)`);
    ok(
      await service.setSitePublicAccess(as(folks.root), otherSite, "password", {
        expectedVersion: 0,
      }),
    );
    const unlocked = await unlockSiteForVisitor(db, {
      organizationId: org,
      siteId: otherSite,
      password: "harbor kettle orchard 1909",
      address: "10.93.0.1",
    });
    if (!unlocked.ok) throw new Error(JSON.stringify(unlocked));
    expect(await visitorUnlocked(db, org, otherSite, unlocked.token)).toBe(true);
    ok(
      await service.setSitePublicAccess(as(folks.root), otherSite, "open", { expectedVersion: 1 }),
    );
    expect(await visitorUnlocked(db, org, otherSite, unlocked.token)).toBe(false);
    const log = await db.rows<{ access: string }>(sql`
      SELECT access FROM public.site_public_access_events WHERE site_id = ${otherSite}::uuid
      ORDER BY version`);
    expect(log.map((r) => r.access)).toEqual(["password", "open"]);
  });
});
