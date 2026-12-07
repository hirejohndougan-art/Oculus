// Showing a published record on more than one site (T-122, D-288): a record
// published on A1 and shown on A2 answers on A2's public host as A1's public
// output would, staff-only values never included; it never answers on A3,
// which nobody chose; withdrawing it takes it off every site at once (and
// publishing it again shows it at home only); moving it to another home
// ends its showings. The attacks: a publisher of one site putting a record
// on a site they don't publish for, a site's publisher pulling another
// site's record onto theirs, a cataloger, another organization, the home
// site, an unpublished record, and direct writes past the service that the
// database must refuse. Every person and record is invented.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  csrfTokenFor,
  newSiteId,
  type OrganizationId,
  type SiteId,
  type UserId,
} from "@oculus/core";
import {
  checkPublicReaderConnection,
  grantPublicReaderRole,
  openDatabase,
  publicOutputMarker,
  readPublicRecord,
  sql,
  type Database,
  type Queryable,
} from "@oculus/db";
import type { FastifyInstance } from "fastify";
import { testServerUrl } from "../../db/src/test-database.fixtures.js";
import { FAKE_TEST_SECRET_KEY } from "../../db/src/second-factor.fixtures.js";
import { grant, makeSite } from "../../service/src/people.fixtures.js";
import { loadAdminFiles } from "./admin-files.js";
import { buildAdminServer } from "./admin-server.js";
import { OCULUS_COOKIES } from "./cookies.js";
import { CSRF_HEADER } from "./staff-api.js";
import {
  actorOf,
  fullSession,
  makeObject,
  makeWorld,
  ok,
  publishAs,
  type World,
} from "./staff-api.fixtures.js";

const ADMIN = "http://localhost";
const PUBLIC1 = "http://127.0.0.1";
const PUBLIC2 = "http://[::1]";
const PUBLIC3 = "http://127.0.0.1:8003";

let w: World;
let a3: SiteId;
/** Site manager of A2 only. */
let a2Manager: UserId;
/** Site manager of A1 and of A2. */
let bothManager: UserId;
let reader: Database;
let readerRole: string;
let app: FastifyInstance;
let dir: string;
let filesDir: string;

async function withRole(q: Queryable, statement: string, role: string): Promise<void> {
  await q.rows(sql`SELECT set_config('oculus_test.role', ${role}, true),
                          set_config('oculus_test.statement', ${statement}, true)`);
  await q.execute(sql`DO $$ BEGIN
    EXECUTE format(current_setting('oculus_test.statement'), current_setting('oculus_test.role'));
  END $$`);
}

const as = (user: UserId, organizationId: OrganizationId = w.a) => ({
  organizationId,
  actor: actorOf(user),
});

beforeAll(async () => {
  w = await makeWorld();
  a3 = await makeSite(w.service, w.root, w.a, "Invented third site");
  a2Manager = await w.member(w.a, "SecondManager");
  bothManager = await w.member(w.a, "BothManager");
  await grant(w.service, w.root, w.a, { userId: a2Manager, role: "site_manager", siteId: w.a2 });
  await grant(w.service, w.root, w.a, { userId: bothManager, role: "site_manager", siteId: w.a1 });
  await grant(w.service, w.root, w.a, { userId: bothManager, role: "site_manager", siteId: w.a2 });
  readerRole = `oculus_t122_reader_${newSiteId().slice(0, 8)}`;
  const server = openDatabase(testServerUrl(), { max: 1 });
  try {
    await server.transaction((q) => withRole(q, "CREATE ROLE %I LOGIN", readerRole));
  } finally {
    await server.close();
  }
  await w.db.transaction((q) => grantPublicReaderRole(q, readerRole));
  const url = new URL(w.testDb.url);
  url.username = readerRole;
  reader = openDatabase(url.toString(), { max: 2 });
  ok(
    await w.service.saveDublinCoreMapping(
      { organizationId: w.a, actor: actorOf(w.root) },
      "t-object",
      {
        entries: [
          { field: "rights", term: "rights" },
          { field: "note", term: "description" },
        ],
      },
      { expectedVersion: 0 },
    ),
  );
  dir = mkdtempSync(join(tmpdir(), "oculus-t122-"));
  filesDir = mkdtempSync(join(tmpdir(), "oculus-t122-files-"));
  writeFileSync(join(dir, "index.html"), "<!doctype html><title>Oculus</title>");
  mkdirSync(join(dir, "assets"));
  app = await buildAdminServer({
    db: w.db,
    publicDb: reader,
    env: {
      NODE_ENV: "development",
      OCULUS_ORIGINS: `${ADMIN},${PUBLIC1},${PUBLIC2},${PUBLIC3}`,
      OCULUS_ADMIN_ORIGIN: ADMIN,
      OCULUS_SECRET_KEY: FAKE_TEST_SECRET_KEY,
      OCULUS_PUBLIC_SITES: `${PUBLIC1}=${w.a1},${PUBLIC2}=${w.a2},${PUBLIC3}=${a3}`,
      OCULUS_FILES_DIR: filesDir,
    },
    adminFiles: loadAdminFiles(dir),
    log: () => undefined,
  });
}, 120_000);

afterAll(async () => {
  await app.close();
  rmSync(dir, { recursive: true, force: true });
  rmSync(filesDir, { recursive: true, force: true });
  await reader.close();
  await w.db.close();
  await w.testDb.drop();
  const server = openDatabase(testServerUrl(), { max: 1 });
  try {
    await server.transaction((q) => withRole(q, "DROP ROLE IF EXISTS %I", readerRole));
  } finally {
    await server.close();
  }
});

const get = (host: string, url: string) => app.inject({ method: "GET", url, headers: { host } });
const unknownBody = async (host: string) => (await get(host, "/no-such-path")).body;
const visible = (headers: Record<string, unknown>) =>
  Object.fromEntries(
    Object.entries(headers).filter(([name]) => !["date", "x-request-id"].includes(name)),
  );

/** Asserts the record answers on `host` exactly as an unknown path does (D-133). */
async function absentOn(host: string, id: string): Promise<void> {
  const reply = await get(host, `/records/${id}`);
  const unknown = await get(host, "/no-such-path");
  expect(reply.statusCode).toBe(404);
  expect(reply.body).toBe(await unknownBody(host));
  expect(visible(reply.headers)).toEqual(visible(unknown.headers));
}

/** A published object on A1, as the system manager. */
async function publishedOnA1(title: string): Promise<string> {
  const made = await makeObject(w, w.a, w.a1, title);
  await publishAs(w, w.a, made.id);
  return made.id;
}

const codes = (result: { ok: boolean; issues?: readonly { code: string }[] }) =>
  result.ok ? [] : (result.issues ?? []).map((i) => i.code);

describe("showing a published record on more than one site", () => {
  it("the public reader may still call only its read path", async () => {
    expect(await checkPublicReaderConnection(reader)).toEqual([]);
  });

  it("shows on the sites chosen, as its home shows it, staff values never; never on the others", async () => {
    const id = await publishedOnA1("An invented lantern shown on two sites");
    await absentOn("[::1]", id);
    await absentOn("127.0.0.1:8003", id);
    const marker = await publicOutputMarker(w.db, w.a);
    const view = ok(await w.service.showOnSite(as(w.root), id, { siteId: w.a2 }));
    expect(view.sites.filter((s) => s.shown).map((s) => s.siteId)).toEqual(
      expect.arrayContaining([w.a1, w.a2]),
    );
    expect(view.sites.find((s) => s.siteId === w.a1)?.home).toBe(true);
    // The background pass sees a change, so A2's lists and search catch up.
    expect(await publicOutputMarker(w.db, w.a)).not.toBe(marker);

    const reply = await get("[::1]", `/records/${id}`);
    expect(reply.statusCode).toBe(200);
    expect(reply.body).toContain("An invented lantern shown on two sites");
    expect(reply.body).toContain("Tin.");
    expect(reply.body).not.toContain("Back room.");
    expect(reply.body).not.toContain("staffWarnings");
    expect(reply.body).not.toContain("sharedFrom");
    // The same output as its home's, at A2's address.
    const home = await readPublicRecord(reader, w.a, w.a1, id as never, {
      baseUrl: `${PUBLIC2}/records/`,
    });
    expect(home.ok).toBe(true);
    if (home.ok) {
      const body = reply.json<Record<string, unknown>>();
      expect({ id: body.id, dublinCore: body.dublinCore, jsonLd: body.jsonLd }).toEqual({
        id: home.value.id,
        dublinCore: home.value.dublinCore,
        jsonLd: home.value.jsonLd,
      });
    }
    expect((await get("127.0.0.1", `/records/${id}`)).statusCode).toBe(200);
    // A3 wasn't chosen: nothing there, byte for byte an unknown path.
    await absentOn("127.0.0.1:8003", id);
    const onA3 = await readPublicRecord(reader, w.a, a3, id as never, {
      baseUrl: `${PUBLIC3}/records/`,
    });
    expect(codes(onA3)).toEqual(["not_available"]);
  });

  it("withdrawing takes it off every site at once, and publishing again shows it at home only", async () => {
    const id = await publishedOnA1("An invented lantern withdrawn everywhere");
    ok(await w.service.showOnSite(as(w.root), id, { siteId: w.a2 }));
    ok(await w.service.showOnSite(as(w.root), id, { siteId: a3 }));
    expect((await get("127.0.0.1:8003", `/records/${id}`)).statusCode).toBe(200);
    ok(await w.service.withdraw(as(w.root), id as never, { expectedVersion: 2 }));
    await absentOn("127.0.0.1", id);
    await absentOn("[::1]", id);
    await absentOn("127.0.0.1:8003", id);
    const rows = await w.db.rows<{ n: string }>(sql`
      SELECT count(*)::text AS n FROM public.record_site_showings WHERE record_id = ${id}::uuid`);
    expect(rows[0]?.n).toBe("0");
    const ended = await w.db.rows<{ action: string; actor: string | null }>(sql`
      SELECT action, actor_id::text AS actor FROM public.record_site_showing_events
      WHERE record_id = ${id}::uuid ORDER BY occurred_at, action`);
    expect(ended.filter((e) => e.action === "ended")).toHaveLength(2);
    expect(ended.filter((e) => e.action === "ended").every((e) => e.actor === null)).toBe(true);
    // Showing it while withdrawn is refused.
    expect(codes(await w.service.showOnSite(as(w.root), id, { siteId: w.a2 }))).toEqual([
      "not_published",
    ]);
    await publishAs(w, w.a, id, 3);
    expect((await get("127.0.0.1", `/records/${id}`)).statusCode).toBe(200);
    await absentOn("[::1]", id);
    await absentOn("127.0.0.1:8003", id);
  });

  it("moving it to another home site ends its showings", async () => {
    const id = await publishedOnA1("An invented lantern moved away");
    ok(await w.service.showOnSite(as(w.root), id, { siteId: a3 }));
    const now = ok(await w.service.readRecord(as(w.root), id as never));
    ok(
      await w.service.updateRecord(
        as(w.root),
        id as never,
        { ...now.record, siteId: w.a2 },
        { expectedVersion: now.version },
      ),
    );
    expect((await get("[::1]", `/records/${id}`)).statusCode).toBe(200);
    await absentOn("127.0.0.1", id);
    await absentOn("127.0.0.1:8003", id);
  });

  it("needs records.publish at home and for the whole of the site it goes on", async () => {
    const id = await publishedOnA1("An invented lantern only its publishers move");
    // A1's manager doesn't publish on A2.
    expect(codes(await w.service.showOnSite(as(w.manager), id, { siteId: w.a2 }))).toEqual([
      "not_permitted",
    ]);
    // A2's manager can't see A1's record at all, so can't pull it onto A2.
    expect(codes(await w.service.showOnSite(as(a2Manager), id, { siteId: w.a2 }))).toEqual([
      "unknown_record",
    ]);
    // A cataloger on A1 may edit it but not publish it.
    expect(codes(await w.service.showOnSite(as(w.cataloger), id, { siteId: w.a2 }))).toEqual([
      "not_permitted",
    ]);
    const cataloged = ok(await w.service.recordSites(as(w.cataloger), id));
    expect(cataloged.sites.every((s) => !s.canChange)).toBe(true);
    // A read-only person on A1 may neither change nor list it.
    expect(codes(await w.service.recordSites(as(w.reader), id))).toEqual(["not_permitted"]);
    // Someone of another organization never sees it.
    expect(codes(await w.service.showOnSite(as(w.stranger, w.b), id, { siteId: w.b1 }))).toEqual([
      "unknown_record",
    ]);
    await absentOn("[::1]", id);
    // A manager of both sites may.
    const view = ok(await w.service.showOnSite(as(bothManager), id, { siteId: w.a2 }));
    expect(view.sites.find((s) => s.siteId === w.a2)).toMatchObject({
      shown: true,
      canChange: true,
    });
    expect((await get("[::1]", `/records/${id}`)).statusCode).toBe(200);
  });

  it("refuses another organization's site, the home site and an unpublished record", async () => {
    const id = await publishedOnA1("An invented lantern kept in its organization");
    expect(codes(await w.service.showOnSite(as(w.root), id, { siteId: w.b1 }))).toEqual([
      "unknown_site",
    ]);
    expect(codes(await w.service.showOnSite(as(w.root), id, { siteId: w.a1 }))).toEqual([
      "home_site",
    ]);
    expect(codes(await w.service.showOnSite(as(w.root), id, { siteId: "nope" }))).toEqual([
      "invalid_id",
    ]);
    expect(codes(await w.service.showOnSite(as(w.root), id, { siteId: w.a2, extra: 1 }))).toEqual([
      "invalid_request",
    ]);
    const draft = await makeObject(w, w.a, w.a1, "An invented draft lantern");
    expect(codes(await w.service.showOnSite(as(w.root), draft.id, { siteId: w.a2 }))).toEqual([
      "not_published",
    ]);
    await absentOn("[::1]", draft.id);
  });

  it("the site's publishers may take off their site what another site shows there; others may not", async () => {
    const id = await publishedOnA1("An invented lantern taken off A2");
    ok(await w.service.showOnSite(as(w.root), id, { siteId: w.a2 }));
    // A1's manager may stop it (the record's own publisher).
    // A2's manager sees it in A2's list and may take it off A2.
    const lists = ok(await w.service.siteShowings(as(a2Manager), w.a2));
    expect(lists.here.map((e) => e.recordId)).toContain(id);
    expect(codes(await w.service.siteShowings(as(a2Manager), w.a1))).toEqual(["unknown_site"]);
    expect(codes(await w.service.siteShowings(as(w.cataloger), w.a1))).toEqual(["unknown_site"]);
    const home = ok(await w.service.siteShowings(as(w.manager), w.a1));
    expect(home.elsewhere.map((e) => [e.recordId, e.siteId])).toContainEqual([id, w.a2]);
    // A cataloger on A1 may not stop it.
    expect(codes(await w.service.stopShowingOnSite(as(w.cataloger), id, { siteId: w.a2 }))).toEqual(
      ["not_permitted"],
    );
    // A2's manager can't stop a record of A1 that isn't on A2: as unknown.
    const other = await publishedOnA1("An invented lantern never on A2");
    expect(
      codes(await w.service.stopShowingOnSite(as(a2Manager), other, { siteId: w.a2 })),
    ).toEqual(["unknown_record"]);
    ok(await w.service.stopShowingOnSite(as(a2Manager), id, { siteId: w.a2 }));
    await absentOn("[::1]", id);
    const log = await w.db.rows<{ action: string; actor: string | null }>(sql`
      SELECT action, actor_id::text AS actor FROM public.record_site_showing_events
      WHERE record_id = ${id}::uuid ORDER BY occurred_at`);
    expect(log).toEqual([
      { action: "shown", actor: w.root },
      { action: "stopped", actor: a2Manager },
    ]);
  });

  it("the staff routes answer as the service does", async () => {
    const id = await publishedOnA1("An invented lantern ticked in the editor");
    const session = await fullSession(w.db, bothManager, w.a);
    const headers = {
      host: "localhost",
      origin: ADMIN,
      cookie: `${OCULUS_COOKIES.session}=${session.token}`,
      [CSRF_HEADER]: csrfTokenFor(session.token) ?? "",
    };
    const listed = await app.inject({ method: "GET", url: `/api/records/${id}/sites`, headers });
    expect(listed.statusCode).toBe(200);
    expect(listed.json<{ sites: { siteId: string }[] }>().sites.map((s) => s.siteId)).toContain(
      w.a2,
    );
    const shown = await app.inject({
      method: "POST",
      url: `/api/records/${id}/sites`,
      headers,
      payload: { siteId: w.a2 },
    });
    expect(shown.statusCode).toBe(200);
    expect((await get("[::1]", `/records/${id}`)).statusCode).toBe(200);
    const elsewhere = await app.inject({
      method: "POST",
      url: `/api/records/${id}/sites`,
      headers,
      payload: { siteId: w.b1 },
    });
    expect(elsewhere.statusCode).toBe(404);
    const stopped = await app.inject({
      method: "DELETE",
      url: `/api/records/${id}/sites/${w.a2}`,
      headers,
    });
    expect(stopped.statusCode).toBe(200);
    const withBody = await app.inject({
      method: "DELETE",
      url: `/api/records/${id}/sites/${w.a2}`,
      headers,
      payload: { siteId: w.a2 },
    });
    expect(withBody.statusCode).toBe(400);
    await absentOn("[::1]", id);
    const noCsrf = await app.inject({
      method: "POST",
      url: `/api/records/${id}/sites`,
      headers: { ...headers, [CSRF_HEADER]: "x".repeat(43) },
      payload: { siteId: w.a2 },
    });
    expect(noCsrf.statusCode).toBe(403);
    await absentOn("[::1]", id);
  });
});

describe("the database's own rules (0298), for any writer", () => {
  /** Runs `statement` as the owner and returns the constraint it was refused by. */
  async function refusedBy(work: (q: Queryable) => Promise<unknown>): Promise<string | undefined> {
    const error = await w.db.transaction(work).then(
      () => undefined,
      (e: unknown) => e as { constraint?: string; code?: string },
    );
    return error?.constraint ?? error?.code;
  }

  it("refuses a row for an unpublished record, for the home site, or for another organization's site", async () => {
    const draft = await makeObject(w, w.a, w.a1, "An invented draft lantern, direct");
    expect(
      await refusedBy((q) =>
        q.execute(sql`INSERT INTO public.record_site_showings
          (organization_id, record_id, site_id, shown_by)
          VALUES (${w.a}::uuid, ${draft.id}::uuid, ${w.a2}::uuid, ${w.root}::uuid)`),
      ),
    ).toBe("record_site_showings_published");
    const id = await publishedOnA1("An invented published lantern, direct");
    expect(
      await refusedBy((q) =>
        q.execute(sql`INSERT INTO public.record_site_showings
          (organization_id, record_id, site_id, shown_by)
          VALUES (${w.a}::uuid, ${id}::uuid, ${w.a1}::uuid, ${w.root}::uuid)`),
      ),
    ).toBe("record_site_showings_not_home");
    // Another organization's site: no such (organization, site) pair.
    expect(
      await refusedBy((q) =>
        q.execute(sql`INSERT INTO public.record_site_showings
          (organization_id, record_id, site_id, shown_by)
          VALUES (${w.a}::uuid, ${id}::uuid, ${w.b1}::uuid, ${w.root}::uuid)`),
      ),
    ).toBe("record_site_showings_organization_id_site_id_fkey");
    await absentOn("[::1]", id);
  });

  it("refuses changing a row, and keeps its log append-only", async () => {
    const id = await publishedOnA1("An invented lantern whose row stays put");
    ok(await w.service.showOnSite(as(w.root), id, { siteId: w.a2 }));
    expect(
      await refusedBy((q) =>
        q.execute(sql`UPDATE public.record_site_showings SET site_id = ${a3}::uuid
          WHERE record_id = ${id}::uuid`),
      ),
    ).toBe("record_site_showings_identity");
    expect(
      await refusedBy((q) =>
        q.execute(sql`DELETE FROM public.record_site_showing_events WHERE record_id = ${id}::uuid`),
      ),
    ).toBe("record_site_showing_events_append_only");
    expect((await get("[::1]", `/records/${id}`)).statusCode).toBe(200);
    await absentOn("127.0.0.1:8003", id);
  });
});

describe("a deployment's own rule for changing public output", () => {
  it("is asked before a record is shown on another site", async () => {
    const asked: string[] = [];
    const narrow = await makeWorld({
      mayChangePublicOutput: (_tx, request) => {
        asked.push(request.change);
        return Promise.resolve(
          request.change === "publish" && asked.length > 1
            ? { ok: false, issues: [{ path: [], code: "not_permitted", message: "No." }] }
            : undefined,
        );
      },
    });
    try {
      const made = await makeObject(narrow, narrow.a, narrow.a1, "An invented lantern, narrowed");
      await publishAs(narrow, narrow.a, made.id);
      const refused = await narrow.service.showOnSite(
        { organizationId: narrow.a, actor: actorOf(narrow.root) },
        made.id,
        { siteId: narrow.a2 },
      );
      expect(codes(refused)).toEqual(["not_permitted"]);
      expect(asked).toEqual(["publish", "publish"]);
    } finally {
      await narrow.db.close();
      await narrow.testDb.drop();
    }
  });
});
