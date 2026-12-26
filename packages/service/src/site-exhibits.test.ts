// An exhibit's pages belong to it (T-207a, D-1050): they are under its main
// page, move with it, and links to where they were still work once the
// change is published. Every name is invented.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { newOrganizationId, type Issue, type OrganizationId, type SiteId } from "@oculus/core";
import {
  grantWriterRole,
  insertOrganization,
  migrate,
  openDatabase,
  readPublicSiteRedirect,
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

let testDb: TestDatabase;
let owner: Database;
let writer: Database;
let service: RecordService;
let folks: People;
const role = `oculus_t207_writer_${randomUUID().slice(0, 8)}`;

async function withRole(q: Queryable, statement: string): Promise<void> {
  await q.rows(sql`SELECT set_config('oculus_test.role', ${role}, true),
                          set_config('oculus_test.statement', ${statement}, true)`);
  await q.execute(sql`DO $$ BEGIN
    EXECUTE format(current_setting('oculus_test.statement'), current_setting('oculus_test.role'));
  END $$`);
}

async function onServer(statement: string): Promise<void> {
  const server = openDatabase(testServerUrl(), { max: 1 });
  try {
    await server.transaction((q) => withRole(q, statement));
  } finally {
    await server.close();
  }
}

function ok<T>(result: ServiceResult<T>): T {
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return result.value;
}
const issuesOf = (result: ServiceResult<unknown>): readonly Issue[] =>
  result.ok ? [] : result.issues;
const codes = (result: ServiceResult<unknown>) => issuesOf(result).map((i) => i.code);

beforeAll(async () => {
  testDb = await freshDatabase();
  await migrate({ connectionString: testDb.url });
  await onServer("CREATE ROLE %I LOGIN");
  owner = openDatabase(testDb.url, { max: 4 });
  await owner.transaction((q) => grantWriterRole(q, role));
  const url = new URL(testDb.url);
  url.username = role;
  writer = openDatabase(url.toString(), { max: 4 });
  service = createService(writer);
  const holding = newOrganizationId();
  await insertOrganization(owner, { id: holding, name: "Invented Holding Society" });
  folks = await people(owner, holding);
}, 120_000);

afterAll(async () => {
  await writer.close();
  await owner.close();
  await testDb.drop();
  await onServer("DROP ROLE IF EXISTS %I");
});

let org: OrganizationId;
let site: SiteId;
let as: { organizationId: OrganizationId; actor: string };
let count = 0;

beforeEach(async () => {
  count += 1;
  org = newOrganizationId();
  await insertOrganization(owner, { id: org, name: `Invented Society ${String(count)}` });
  site = await makeSite(service, folks.root, org, `Invented archive ${String(count)}`);
  const manager = await folks.member(org, `exhibits-${String(count)}`);
  await grant(service, folks.root, org, { userId: manager, role: "site_manager", siteId: site });
  as = { organizationId: org, actor: actorOf(manager) };
});

const page = (address: string, more: object = {}) => ({
  id: randomUUID() as string,
  title: `At ${address}`,
  address,
  blocks: [{ type: "text", paragraphs: [`Words at ${address}.`] }],
  ...more,
});
const exhibit = (title: string, cover: string, ...pageIds: readonly string[]) => ({
  id: randomUUID() as string,
  title,
  coverPageId: cover,
  pageIds,
});
const news = (...parts: readonly { readonly id: string }[]) =>
  Object.fromEntries(parts.map((p) => [p.id, 0]));
const save = (changes: unknown) => service.saveSitePageChanges(as, site, changes);
const read = async (id: string) => ok(await service.readSitePage(as, site, id));
const addressOf = async (id: string) => (await read(id)).address;
const sentOn = (path: string) => readPublicSiteRedirect(owner, org, site, path);

describe("an exhibit's pages are under its main page (T-207a)", () => {
  it("puts them there when they are saved in it, saying which moved", async () => {
    const [main, depot, line] = [page("/exhibits/railroads"), page("/depot"), page("/line")];
    ok(await save({ pages: [depot], versions: news(depot) }));
    const rail = exhibit("Railroads", main.id, depot.id, line.id);
    const saved = ok(
      await save({ pages: [main, line], exhibits: [rail], versions: news(main, line, rail) }),
    );
    expect(saved.moved).toEqual({
      [depot.id]: "/exhibits/railroads/depot",
      [line.id]: "/exhibits/railroads/line",
    });
    expect(saved.versions[depot.id]).toBe(2);
    expect(await addressOf(depot.id)).toBe("/exhibits/railroads/depot");
    // Nothing else of the page changed.
    expect((await read(depot.id)).document).toEqual({
      ...depot,
      address: "/exhibits/railroads/depot",
    });
    // Saved again at another address, it stays the exhibit's.
    const again = ok(
      await save({ pages: [{ ...depot, address: "/station" }], versions: { [depot.id]: 2 } }),
    );
    expect(again.moved).toEqual({ [depot.id]: "/exhibits/railroads/station" });
    // Under it, any address is the person's own choice.
    const deep = "/exhibits/railroads/buildings/depot";
    const chosen = ok(
      await save({ pages: [{ ...depot, address: deep }], versions: { [depot.id]: 3 } }),
    );
    expect(chosen.moved).toBeUndefined();
    expect(await addressOf(depot.id)).toBe(deep);
  });

  it("moves them with their main page, and keeps off other pages' addresses", async () => {
    const [main, depot, other] = [page("/rail"), page("/rail/depot"), page("/trains/depot")];
    const rail = exhibit("Railroads", main.id, depot.id);
    ok(
      await save({
        pages: [main, depot, other],
        exhibits: [rail],
        versions: news(main, depot, other, rail),
      }),
    );
    const saved = ok(
      await save({ pages: [{ ...main, address: "/trains" }], versions: { [main.id]: 1 } }),
    );
    expect(saved.moved).toEqual({ [depot.id]: "/trains/depot-2" });
    expect(await addressOf(other.id)).toBe("/trains/depot");
  });

  it("does the same when the whole set is saved at once", async () => {
    const [main, depot] = [page("/rail"), page("/depot")];
    const rail = exhibit("Railroads", main.id, depot.id);
    ok(
      await service.saveSitePagesDraft(
        as,
        site,
        { pages: [main, depot], exhibits: [rail] },
        { expectedVersion: 0 },
      ),
    );
    expect(await addressOf(depot.id)).toBe("/rail/depot");
  });

  it("refuses a standard page, and an address that would be too long", async () => {
    const [main, contact, deep] = [page("/a/b/c/d"), page("/contact"), page("/depot")];
    const rail = exhibit("Railroads", main.id, deep.id);
    const long = await save({
      pages: [main, deep],
      exhibits: [rail],
      versions: news(main, deep, rail),
    });
    expect(codes(long)).toEqual(["exhibit_too_deep"]);
    expect(issuesOf(long)[0]?.path).toEqual(["pages", "exhibits", 0, "pageIds", 0]);
    const short = page("/rail");
    const help = exhibit("Help", short.id, contact.id);
    const standard = await save({
      pages: [short, contact],
      exhibits: [help],
      versions: news(short, contact, help),
    });
    expect(codes(standard)).toEqual(["standard_page"]);
    const main2 = await save({
      pages: [short, contact],
      exhibits: [{ ...help, coverPageId: contact.id, pageIds: [short.id] }],
      versions: news(short, contact, help),
    });
    expect(issuesOf(main2)[0]?.path).toEqual(["pages", "exhibits", 0, "coverPageId"]);
  });

  it("sends links to where a page was on to where it is, once that is published", async () => {
    const [depot, main] = [page("/depot"), page("/rail")];
    ok(await save({ pages: [depot, main], versions: news(depot, main) }));
    ok(await service.publishSiteDesign(as, site));
    const rail = exhibit("Railroads", main.id, depot.id);
    ok(await save({ exhibits: [rail], versions: news(rail) }));
    // Still where it was, for visitors.
    expect(await sentOn("/depot")).toBeUndefined();
    ok(await service.publishSiteDesign(as, site));
    expect(await sentOn("/depot")).toBe("/rail/depot");
    // Moved again: both old addresses go straight to the new one.
    ok(await save({ pages: [{ ...main, address: "/trains" }], versions: { [main.id]: 1 } }));
    ok(await service.publishSiteDesign(as, site));
    expect(await sentOn("/depot")).toBe("/trains/depot");
    expect(await sentOn("/rail/depot")).toBe("/trains/depot");
    expect(await sentOn("/rail")).toBe("/trains");
    // And back: an address a page has goes nowhere else.
    ok(await save({ pages: [{ ...main, address: "/rail" }], versions: { [main.id]: 2 } }));
    ok(await service.publishSiteDesign(as, site));
    expect(await sentOn("/rail/depot")).toBeUndefined();
    expect(await sentOn("/depot")).toBe("/rail/depot");
    expect(await sentOn("/trains/depot")).toBe("/rail/depot");
  });
});
