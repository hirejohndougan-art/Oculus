// An item's files in their own order (S-878, D-950), against a fresh
// migrated database with the plain writer role: staff set the order, the
// staff list and the public pages follow it (the first is the item's main
// picture), scans with no place come after by title; who may; what is
// refused; over HTTP. Every name is invented.
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, type RecordId } from "@oculus/core";
import {
  grantWriterRole,
  listFirstScanCandidates,
  listScanCandidates,
  openDatabase,
  sql,
  type Database,
  type Queryable,
} from "@oculus/db";
import { createService, type RecordService } from "@oculus/service";
import type { FastifyInstance } from "fastify";
import { testServerUrl } from "../../db/src/test-database.fixtures.js";
import { actorOf } from "../../service/src/people.fixtures.js";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, SITE_HEADER, staffApiRoutes } from "./staff-api.js";
import { INC, fullSession, makeAs, makeWorld, ok, type World } from "./staff-api.fixtures.js";
import { SAME_ORIGIN, TEST_ENV } from "./test-server.fixtures.js";

let w: World;
let writer: Database;
let service: RecordService;
let app: FastifyInstance;
let token = "";
const role = `oculus_s878_writer_${randomBytes(4).toString("hex")}`;

async function withRole(q: Queryable, statement: string): Promise<void> {
  await q.rows(sql`SELECT set_config('oculus_test.role', ${role}, true),
                          set_config('oculus_test.statement', ${statement}, true)`);
  await q.execute(sql`DO $$ BEGIN
    EXECUTE format(current_setting('oculus_test.statement'), current_setting('oculus_test.role'));
  END $$`);
}

beforeAll(async () => {
  w = await makeWorld();
  const server = openDatabase(testServerUrl(), { max: 1 });
  await server.transaction((q) => withRole(q, "CREATE ROLE %I LOGIN"));
  await server.close();
  await w.db.transaction((q) => grantWriterRole(q, role));
  const url = new URL(w.testDb.url);
  url.username = role;
  writer = openDatabase(url.toString(), { max: 4 });
  service = createService(writer);
  app = await buildServer({
    env: TEST_ENV,
    routes: staffApiRoutes({ db: w.db, service, log: () => undefined }),
  });
  token = (await fullSession(w.db, w.manager, w.a)).token;
}, 120_000);

afterAll(async () => {
  await app.close();
  await writer.close();
  await w.db.transaction((q) => withRole(q, "DROP OWNED BY %I"));
  await w.db.close();
  await w.testDb.drop();
  const server = openDatabase(testServerUrl(), { max: 1 });
  await server.transaction((q) => withRole(q, "DROP ROLE IF EXISTS %I"));
  await server.close();
});

const ctx = (who = w.root) => ({ organizationId: w.a, actor: actorOf(who), siteId: w.a1 });
const codes = (r: { ok: boolean; issues?: readonly { code: string }[] }) =>
  r.ok ? [] : (r.issues ?? []).map((i) => i.code);

const objectOf = (title: string) =>
  makeAs(w, w.a, w.a1, {
    kind: "object",
    title,
    templateKey: "t-object",
    fields: { rights: { uri: INC } },
  }) as Promise<RecordId>;
const scanOf = (item: RecordId, title: string) =>
  makeAs(w, w.a, w.a1, {
    kind: "digital_asset",
    mediaType: "image/tiff",
    title,
    templateKey: "t-asset",
    represents: item,
    fields: { rights: { uri: INC } },
  }) as Promise<RecordId>;

async function version(id: string): Promise<number> {
  const [row] = await w.db.rows<{ version: number }>(
    sql`SELECT version FROM public.records WHERE id = ${id}::uuid`,
  );
  return row?.version ?? 0;
}
const publish = async (id: RecordId) =>
  ok(await service.publish(ctx(), id, { expectedVersion: await version(id) }));
const listed = async (item: RecordId, who = w.root) =>
  ok(await service.listScansOf(ctx(who), item)).scans.map((s) => s.id);

/** An item whose three scans' titles sort in the opposite order to the one wanted. */
async function letters(title: string) {
  const item = await objectOf(title);
  const first = await scanOf(item, "c, the envelope");
  const second = await scanOf(item, "b, page one");
  const third = await scanOf(item, "a, page two");
  return { item, first, second, third };
}

describe("an item's files in their own order (S-878)", () => {
  it("lists them by title until staff set an order, then in that order, on staff and public pages", async () => {
    const l = await letters("Invented letters");
    expect(await listed(l.item)).toEqual([l.third, l.second, l.first]);
    const done = ok(
      await service.setScanOrder(ctx(w.cataloger), l.item, { scans: [l.first, l.second, l.third] }),
    );
    expect(done).toEqual({ order: [l.first, l.second, l.third], changed: true });
    expect(await listed(l.item)).toEqual([l.first, l.second, l.third]);
    // The public pages, once published: the same order, and the first is the main picture.
    for (const id of [l.item, l.first, l.second, l.third]) await publish(id);
    expect(await listScanCandidates(w.db, w.a, w.a1, l.item)).toEqual([l.first, l.second, l.third]);
    expect((await listFirstScanCandidates(w.db, w.a, w.a1, [l.item])).get(l.item)).toBe(l.first);
  });

  it("puts scans with no place after the ordered ones, by title", async () => {
    const l = await letters("Invented partly ordered letters");
    ok(await service.setScanOrder(ctx(), l.item, { scans: [l.first] }));
    expect(await listed(l.item)).toEqual([l.first, l.third, l.second]);
    // A scan added later comes after them.
    const late = await scanOf(l.item, "0, added later");
    expect(await listed(l.item)).toEqual([l.first, late, l.third, l.second]);
    // Setting it again replaces the order whole.
    ok(await service.setScanOrder(ctx(), l.item, { scans: [l.second, late] }));
    expect(await listed(l.item)).toEqual([l.second, late, l.third, l.first]);
  });

  it("only if none keeps an order already set, as the Omeka import asks", async () => {
    const l = await letters("Invented imported letters");
    ok(await service.setScanOrder(ctx(), l.item, { scans: [l.second, l.first, l.third] }));
    expect(
      ok(
        await service.setScanOrder(ctx(), l.item, {
          scans: [l.first, l.second, l.third],
          onlyIfNone: true,
        }),
      ),
    ).toEqual({ order: [l.second, l.first, l.third], changed: false });
    expect(await listed(l.item)).toEqual([l.second, l.first, l.third]);
  });

  it("follows a scan moved to another item: its old place no longer counts", async () => {
    const l = await letters("Invented moved letters");
    const other = await objectOf("Invented other letters");
    ok(await service.setScanOrder(ctx(), l.item, { scans: [l.first, l.second, l.third] }));
    ok(
      await service.updateRecord(
        ctx(),
        l.first,
        {
          kind: "digital_asset",
          mediaType: "image/tiff",
          title: "c, the envelope",
          templateKey: "t-asset",
          represents: other,
          fields: { rights: { uri: INC } },
        },
        { expectedVersion: await version(l.first) },
      ),
    );
    expect(await listed(l.item)).toEqual([l.second, l.third]);
    expect(await listed(other)).toEqual([l.first]);
    // Placed in its new item, the old row goes.
    const mine = await scanOf(other, "z, a second");
    ok(await service.setScanOrder(ctx(), other, { scans: [mine, l.first] }));
    expect(await listed(other)).toEqual([mine, l.first]);
  });

  it("refuses what isn't the item's scans, a bad list, and people who may not", async () => {
    const l = await letters("Invented refused letters");
    const elsewhere = await letters("Invented other item's letters");
    expect(
      codes(await service.setScanOrder(ctx(), l.item, { scans: [l.first, elsewhere.first] })),
    ).toEqual(["not_a_scan"]);
    expect(codes(await service.setScanOrder(ctx(), l.item, { scans: [l.item] }))).toEqual([
      "not_a_scan",
    ]);
    expect(codes(await service.setScanOrder(ctx(), l.item, { scans: [l.first, l.first] }))).toEqual(
      ["invalid_order"],
    );
    expect(codes(await service.setScanOrder(ctx(), l.item, { scans: [] }))).toEqual([
      "invalid_order",
    ]);
    expect(codes(await service.setScanOrder(ctx(), l.item, { scans: [l.first], x: 1 }))).toEqual([
      "invalid_order",
    ]);
    // Read-only: may see, may not change; another site's cataloger doesn't see it.
    expect(codes(await service.setScanOrder(ctx(w.reader), l.item, { scans: [l.first] }))).toEqual([
      "not_permitted",
    ]);
    expect(
      codes(
        await service.setScanOrder(
          { organizationId: w.a, actor: actorOf(w.other), siteId: w.a2 },
          l.item,
          { scans: [l.first] },
        ),
      ),
    ).toEqual(["unknown_record"]);
    // A published item's order is a change the public sees: the cataloger may not.
    await publish(l.item);
    expect(
      codes(await service.setScanOrder(ctx(w.cataloger), l.item, { scans: [l.first] })),
    ).toEqual(["not_permitted"]);
    ok(await service.setScanOrder(ctx(w.manager), l.item, { scans: [l.first] }));
    expect(await listed(l.item)).toEqual([l.first, l.third, l.second]);
  });

  it("the database places only a scan of the item, and the order goes with it", async () => {
    const l = await letters("Invented guarded letters");
    const elsewhere = await objectOf("Invented unrelated item");
    await expect(
      w.db.execute(sql`
        INSERT INTO public.scan_order (organization_id, item_id, scan_id, position, set_by)
        VALUES (${w.a}::uuid, ${elsewhere}::uuid, ${l.first}::uuid, 0, ${w.root}::uuid)`),
    ).rejects.toMatchObject({ constraint: "scan_order_of_item" });
    ok(await service.setScanOrder(ctx(), l.item, { scans: [l.first, l.second] }));
    ok(await service.deleteRecord(ctx(), l.second, { expectedVersion: await version(l.second) }));
    const [row] = await w.db.rows<{ n: number }>(
      sql`SELECT count(*)::int AS n FROM public.scan_order WHERE item_id = ${l.item}::uuid`,
    );
    expect(row?.n).toBe(1);
  });

  it("over HTTP", async () => {
    const l = await letters("Invented wired letters");
    const put = (body: unknown) =>
      app.inject({
        method: "PUT",
        url: `/api/records/${l.item}/scan-order`,
        headers: {
          cookie: `${OCULUS_COOKIES.session}=${token}`,
          [SITE_HEADER]: w.a1,
          origin: SAME_ORIGIN.origin,
          [CSRF_HEADER]: csrfTokenFor(token) ?? "",
          "content-type": "application/json",
        },
        payload: JSON.stringify(body),
      });
    const done = await put({ scans: [l.first, l.second, l.third] });
    expect(done.statusCode, done.body).toBe(200);
    expect(done.json()).toEqual({ order: [l.first, l.second, l.third], changed: true });
    const scans = await app.inject({
      method: "GET",
      url: `/api/records/${l.item}/scans`,
      headers: { cookie: `${OCULUS_COOKIES.session}=${token}`, [SITE_HEADER]: w.a1 },
    });
    expect(scans.json<{ scans: { id: string }[] }>().scans.map((s) => s.id)).toEqual([
      l.first,
      l.second,
      l.third,
    ]);
    // So a file too large is refused before its scan record is made (S-1733).
    expect(scans.json()).toHaveProperty("maxFileBytes");
    expect((await put({ scans: [l.first], onlyIfNone: true })).statusCode).toBe(422);
  });
});

/** `db`, telling `told` of every statement a transaction of it runs. */
function told(db: Database, tell: () => void): Database {
  const each = (q: Queryable): Queryable => ({
    ...q,
    rows: (statement) => {
      tell();
      return q.rows(statement);
    },
    execute: (statement) => {
      tell();
      return q.execute(statement);
    },
  });
  return {
    ...db,
    transaction: (work, ...rest) => db.transaction((q) => work(each(q)), ...rest),
  };
}

describe("an item with many scans (S-1432)", () => {
  it("is read, and asked about before it is deleted, in as many queries as one with few", async () => {
    let queries = 0;
    const counted = createService(told(w.db, () => (queries += 1)));
    const cost = async (work: () => Promise<unknown>) => {
      queries = 0;
      await work();
      return queries;
    };
    const item = await objectOf("Invented thick album");
    for (let n = 0; n < 2; n += 1) await scanOf(item, `Page ${String(n)}`);
    const list = () => counted.listScansOf(ctx(w.manager), item);
    const ask = () => counted.askBeforeDeleting(ctx(w.manager), item);
    const few = [await cost(list), await cost(ask)];
    for (let n = 2; n < 14; n += 1) await scanOf(item, `Page ${String(n)}`);
    expect([await cost(list), await cost(ask)]).toEqual(few);
    expect(few[0]).toBeGreaterThan(0);
    expect(ok(await list()).scans).toHaveLength(14);
    expect(ok(await ask())).toMatchObject({ scanCount: 14, hiddenScans: 0 });
  });

  it("still leaves out, and counts, a scan the person can't see", async () => {
    const item = await objectOf("Invented parted album");
    const mine = await scanOf(item, "Mine");
    const theirs = await scanOf(item, "Theirs");
    ok(
      await w.service.updateRecord(
        { organizationId: w.a, actor: actorOf(w.root), siteId: w.a2 },
        theirs,
        {
          kind: "digital_asset",
          mediaType: "image/tiff",
          title: "Theirs",
          templateKey: "t-asset",
          represents: item,
          siteId: w.a2,
          fields: { rights: { uri: INC } },
        },
        { expectedVersion: 1 },
      ),
    );
    expect(await listed(item, w.manager)).toEqual([mine]);
    const asked = ok(await service.askBeforeDeleting(ctx(w.manager), item));
    expect(asked).toMatchObject({ scanCount: 2, hiddenScans: 1 });
    expect(asked.scans.map((s) => s.id)).toEqual([mine]);
  });
});
