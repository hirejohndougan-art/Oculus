// Shared items on the public sites (T-041f, D-111): an item accepted into a
// site from another site, of the same organization or another, answers on
// that site's public host as its home site shows it, with `sharedFrom`
// naming its home; its URL is its home site's when that site has a public
// host. Offers not accepted, declined, withdrawn and removed shares, and
// items taken out of publication or moved onto the site answer exactly as
// an unknown record. Every person and record is invented.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { newSiteId, type OrganizationId, type SiteId } from "@oculus/core";
import {
  checkPublicReaderConnection,
  ConnectionLostError,
  grantPublicReaderRole,
  IdleLimitError,
  insertTemplateVersion,
  isDatabaseTimeout,
  openDatabase,
  readPublicRecord,
  readSharedPublicRecord,
  sql,
  TimeLimitError,
  type Database,
  type Queryable,
} from "@oculus/db";
import type { FastifyInstance } from "fastify";
import { storeDirectVersion, testServerUrl } from "../../db/src/test-database.fixtures.js";
import { FAKE_TEST_SECRET_KEY } from "../../db/src/second-factor.fixtures.js";
import { loadAdminFiles } from "./admin-files.js";
import { buildAdminServer } from "./admin-server.js";
import { ownTimeout } from "./public-api.js";
import { actorOf, makeObject, makeWorld, ok, publishAs, type World } from "./staff-api.fixtures.js";

const ADMIN = "http://localhost";
const PUBLIC = "http://127.0.0.1";
const PUBLIC2 = "http://[::1]";

let w: World;
let reader: Database;
let readerRole: string;
let app: FastifyInstance;
let dir: string;
/** The admin server's files folder (D-086), one of this file's own. */
let filesDir: string;

async function withRole(q: Queryable, statement: string, role: string): Promise<void> {
  await q.rows(sql`SELECT set_config('oculus_test.role', ${role}, true),
                          set_config('oculus_test.statement', ${statement}, true)`);
  await q.execute(sql`DO $$ BEGIN
    EXECUTE format(current_setting('oculus_test.statement'), current_setting('oculus_test.role'));
  END $$`);
}

const as = (organizationId: OrganizationId, siteId?: SiteId) => ({
  organizationId,
  actor: actorOf(w.root),
  ...(siteId === undefined ? {} : { siteId }),
});

/** A published object on `site`, offered to A1 (and accepted, unless `accept` is false). */
async function sharedIntoA1(
  org: OrganizationId,
  site: SiteId,
  title: string,
  accept = true,
  shownWhileLocked?: boolean,
): Promise<{ id: string; shareId: string }> {
  const made = await makeObject(w, org, site, title);
  await publishAs(w, org, made.id);
  const share = ok(
    await w.service.offerRecord(as(org, site), {
      recordId: made.id,
      targetOrganizationId: w.a,
      targetSiteId: w.a1,
      ...(shownWhileLocked === undefined ? {} : { shownWhileLocked }),
    }),
  );
  if (accept) ok(await w.service.acceptShare(as(w.a, w.a1), share.id));
  return { id: made.id, shareId: share.id };
}

beforeAll(async () => {
  w = await makeWorld();
  readerRole = `oculus_t041f_reader_${newSiteId().slice(0, 8)}`;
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
  for (const org of [w.a, w.b]) {
    ok(
      await w.service.saveDublinCoreMapping(
        { organizationId: org, actor: actorOf(w.root) },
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
  }
  dir = mkdtempSync(join(tmpdir(), "oculus-t041f-"));
  filesDir = mkdtempSync(join(tmpdir(), "oculus-t041f-files-"));
  writeFileSync(join(dir, "index.html"), "<!doctype html><title>Oculus</title>");
  mkdirSync(join(dir, "assets"));
  app = await buildAdminServer({
    db: w.db,
    publicDb: reader,
    env: {
      NODE_ENV: "development",
      OCULUS_ORIGINS: `${ADMIN},${PUBLIC},${PUBLIC2}`,
      OCULUS_ADMIN_ORIGIN: ADMIN,
      OCULUS_SECRET_KEY: FAKE_TEST_SECRET_KEY,
      // A1 and A2 have public hosts; B1 (the library) has none on this server.
      OCULUS_PUBLIC_SITES: `${PUBLIC}=${w.a1},${PUBLIC2}=${w.a2}`,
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

const unknownBody = async () => (await get("127.0.0.1", "/no-such-path")).body;
/** Every header a visitor sees, but the per-request ones (D-133: the same as an unknown path's). */
const visible = (headers: Record<string, unknown>) =>
  Object.fromEntries(
    Object.entries(headers).filter(([name]) => !["date", "x-request-id"].includes(name)),
  );
const unknownHeaders = async () => visible((await get("127.0.0.1", "/no-such-path")).headers);

describe("items shared into a public site", () => {
  it("the public reader may call only its read path, the shared lookup included", async () => {
    expect(await checkPublicReaderConnection(reader)).toEqual([]);
  });

  it("shows another organization's accepted item as its home shows it, naming its home", async () => {
    const item = await sharedIntoA1(w.b, w.b1, "An invented shared library lantern");
    const reply = await get("127.0.0.1", `/records/${item.id}`);
    expect(reply.statusCode).toBe(200);
    const body = reply.json<Record<string, unknown>>();
    expect(Object.keys(body).sort()).toEqual(["dublinCore", "id", "jsonLd", "sharedFrom"]);
    expect(body.sharedFrom).toEqual({
      site: "Invented library site",
      organization: "Invented Library",
    });
    // The library site has no public host here, so the item's URL is this host's.
    expect(body.id).toBe(`${PUBLIC}/records/${item.id}`);
    expect(reply.body).toContain("An invented shared library lantern");
    expect(JSON.stringify(body.dublinCore)).toContain("Tin.");
    // Staff values and warnings never leave, and no ID of the home site or organization.
    expect(reply.body).not.toContain("Back room.");
    expect(reply.body).not.toContain("staffWarnings");
    expect(reply.body).not.toContain(w.b);
    expect(reply.body).not.toContain(w.b1);
    expect(reply.headers["cache-control"]).toBe("no-store");
    // Exactly what its home site's public output is, read the home site's own way.
    const home = await readPublicRecord(reader, w.b, w.b1, item.id as never, {
      baseUrl: `${PUBLIC}/records/`,
    });
    expect(home.ok).toBe(true);
    if (home.ok) {
      expect({ id: body.id, dublinCore: body.dublinCore, jsonLd: body.jsonLd }).toEqual({
        id: home.value.id,
        dublinCore: home.value.dublinCore,
        jsonLd: home.value.jsonLd,
      });
    }
    // The other public host (A2) wasn't offered it.
    const elsewhere = await get("[::1]", `/records/${item.id}`);
    expect([elsewhere.statusCode, elsewhere.body]).toEqual([404, await unknownBody()]);
  });

  it("uses the home site's public URL when it has one, and the home host shows it as its own", async () => {
    const item = await sharedIntoA1(w.a, w.a2, "An invented lantern shared from A2");
    const shared = await get("127.0.0.1", `/records/${item.id}`);
    expect(shared.statusCode).toBe(200);
    const body = shared.json<Record<string, unknown>>();
    expect(body.id).toBe(`${PUBLIC2}/records/${item.id}`);
    expect(body.sharedFrom).toEqual({
      site: "Invented second site",
      organization: "Invented Archive",
    });
    const home = await get("[::1]", `/records/${item.id}`);
    expect(home.statusCode).toBe(200);
    const own = home.json<Record<string, unknown>>();
    expect(Object.keys(own).sort()).toEqual(["dublinCore", "id", "jsonLd"]);
    // The same output, apart from where it says it comes from.
    expect({ ...body, sharedFrom: undefined }).toEqual({ ...own, sharedFrom: undefined });
  });

  it("a locked or restricted home site's items show only where the offer acknowledged it (S-271, D-424)", async () => {
    const plain = await sharedIntoA1(w.b, w.b1, "An invented lantern from a locked site");
    const acknowledged = await sharedIntoA1(
      w.b,
      w.b1,
      "An invented lantern shown while locked",
      true,
      true,
    );
    const status = async (id: string) => (await get("127.0.0.1", `/records/${id}`)).statusCode;
    expect([await status(plain.id), await status(acknowledged.id)]).toEqual([200, 200]);
    const unknown = await unknownBody();
    let version = ok(await w.service.readSitePublicAccess(as(w.b), w.b1)).version;
    try {
      for (const access of ["password", "restricted"]) {
        version = ok(
          await w.service.setSitePublicAccess(as(w.b), w.b1, access, {
            expectedVersion: version,
          }),
        ).version;
        const hidden = await get("127.0.0.1", `/records/${plain.id}`);
        expect([access, hidden.statusCode, hidden.body]).toEqual([access, 404, unknown]);
        expect([access, await status(acknowledged.id)]).toEqual([access, 200]);
      }
    } finally {
      ok(await w.service.setSitePublicAccess(as(w.b), w.b1, "open", { expectedVersion: version }));
    }
    // Open again: shown again, at once.
    expect([await status(plain.id), await status(acknowledged.id)]).toEqual([200, 200]);
    // The acknowledgement is a plain yes or no, given with the offer, and never changed.
    const made = await makeObject(w, w.b, w.b1, "An invented lantern, oddly acknowledged");
    await publishAs(w, w.b, made.id);
    const odd = await w.service.offerRecord(as(w.b, w.b1), {
      recordId: made.id,
      targetOrganizationId: w.a,
      targetSiteId: w.a1,
      shownWhileLocked: "yes",
    });
    expect(odd.ok ? [] : odd.issues.map((i) => i.code)).toEqual(["invalid_option"]);
    await expect(
      w.db.execute(sql`UPDATE public.record_shares SET shown_while_locked = true
                       WHERE id = ${plain.shareId}::uuid`),
    ).rejects.toThrow(/acknowledgement/);
  });

  it("offers not yet accepted, and declined ones, show nothing", async () => {
    const waiting = await sharedIntoA1(w.b, w.b1, "An invented lantern on offer", false);
    const declined = await sharedIntoA1(w.b, w.b1, "An invented declined lantern", false);
    ok(await w.service.declineShare(as(w.a, w.a1), declined.shareId));
    const unknown = await unknownBody();
    for (const id of [waiting.id, declined.id]) {
      const reply = await get("127.0.0.1", `/records/${id}`);
      expect([id, reply.statusCode, reply.body]).toEqual([id, 404, unknown]);
      expect([id, visible(reply.headers)]).toEqual([id, await unknownHeaders()]);
    }
  });

  it("ends when the home side withdraws the share or the second site removes it", async () => {
    const withdrawn = await sharedIntoA1(w.b, w.b1, "An invented withdrawn lantern");
    const removed = await sharedIntoA1(w.b, w.b1, "An invented removed lantern");
    for (const id of [withdrawn.id, removed.id]) {
      expect((await get("127.0.0.1", `/records/${id}`)).statusCode).toBe(200);
    }
    ok(await w.service.withdrawShare(as(w.b, w.b1), withdrawn.shareId));
    ok(await w.service.removeShare(as(w.a, w.a1), removed.shareId));
    const unknown = await unknownBody();
    for (const id of [withdrawn.id, removed.id]) {
      const reply = await get("127.0.0.1", `/records/${id}`);
      expect([id, reply.statusCode, reply.body]).toEqual([id, 404, unknown]);
      expect([id, visible(reply.headers)]).toEqual([id, await unknownHeaders()]);
    }
  });

  it("ends when the item is taken out of publication at home, and shows again when republished", async () => {
    const item = await sharedIntoA1(w.b, w.b1, "An invented lantern taken back");
    expect((await get("127.0.0.1", `/records/${item.id}`)).statusCode).toBe(200);
    const now = ok(await w.service.readRecord(as(w.b, w.b1), item.id as never));
    ok(await w.service.withdraw(as(w.b), item.id as never, { expectedVersion: now.version }));
    const reply = await get("127.0.0.1", `/records/${item.id}`);
    expect([reply.statusCode, reply.body]).toEqual([404, await unknownBody()]);
    expect(visible(reply.headers)).toEqual(await unknownHeaders());
  });

  it("an item moved onto the site it was shared into is the site's own, never shown as shared", async () => {
    const item = await sharedIntoA1(w.a, w.a2, "An invented lantern moved onto A1");
    const now = ok(await w.service.readRecord(as(w.a, w.a2), item.id as never));
    ok(
      await w.service.updateRecord(
        as(w.a, w.a2),
        item.id as never,
        { ...now.record, siteId: w.a1 },
        { expectedVersion: now.version },
      ),
    );
    const reply = await get("127.0.0.1", `/records/${item.id}`);
    expect(reply.body).not.toContain("sharedFrom");
    // Moving keeps it published, so A1 now shows it as its own record.
    expect(reply.statusCode).toBe(200);
    expect(Object.keys(reply.json<object>()).sort()).toEqual(["dublinCore", "id", "jsonLd"]);
    expect(reply.json<{ id: string }>().id).toBe(`${PUBLIC}/records/${item.id}`);
    const direct = await readSharedPublicRecord(reader, w.a, w.a1, item.id as never, {
      baseUrlFor: () => `${PUBLIC}/records/`,
    });
    expect(direct.ok ? [] : direct.issues.map((i) => i.code)).toEqual(["not_available"]);
  });

  it("an accepted item whose home template has no stored mapping shows on neither site", async () => {
    ok(
      await insertTemplateVersion(w.db, {
        key: "t-object-plain",
        organizationId: w.b,
        label: "Plain object",
        appliesTo: ["object"],
        fields: [
          {
            key: "rights",
            label: "rights",
            kind: "rights",
            required: false,
            repeatable: false,
            visibility: "public",
            inherited: false,
          },
        ],
      }),
    );
    const made = ok(
      await w.service.createRecord(as(w.b, w.b1), {
        kind: "object",
        title: "An invented unmapped shared lantern",
        templateKey: "t-object-plain",
        fields: { rights: { uri: "http://rightsstatements.org/vocab/InC/1.0/" } },
      }),
    );
    await publishAs(w, w.b, made.record.id);
    const share = ok(
      await w.service.offerRecord(as(w.b, w.b1), {
        recordId: made.record.id,
        targetOrganizationId: w.a,
        targetSiteId: w.a1,
      }),
    );
    ok(await w.service.acceptShare(as(w.a, w.a1), share.id));
    const reply = await get("127.0.0.1", `/records/${made.record.id}`);
    expect([reply.statusCode, reply.body]).toEqual([404, await unknownBody()]);
    // It is shared and accepted: the refusal is the mapping's, at home and here alike.
    const here = await readSharedPublicRecord(reader, w.a, w.a1, made.record.id, {
      baseUrlFor: () => `${PUBLIC}/records/`,
    });
    expect(here.ok ? [] : here.issues.map((i) => i.code)).toEqual(["no_mapping"]);
    const home = await readPublicRecord(reader, w.b, w.b1, made.record.id, {
      baseUrl: `${PUBLIC}/records/`,
    });
    expect(home.ok ? [] : home.issues.map((i) => i.code)).toEqual(["no_mapping"]);
  });

  /**
   * Gives `recordId` (any organization's) to a new draft in the library (B1),
   * copied from a fresh library record: an ID clash, which only a restore or
   * an import could make. Then publishes it and shares it into A1, accepted.
   */
  async function libraryCopyWithId(recordId: string): Promise<void> {
    const source = await makeObject(w, w.b, w.b1, "An invented clashing library lantern");
    // Every stored column but the generated ones, with the new ID.
    await w.db.transaction(async (q) => {
      await q.rows(sql`SELECT set_config('oculus_test.org', ${w.b}, true),
                              set_config('oculus_test.from', ${source.id}, true),
                              set_config('oculus_test.to', ${recordId}, true)`);
      await q.execute(sql`DO $$
        DECLARE cols text; vals text;
        BEGIN
          SELECT string_agg(quote_ident(column_name), ', ' ORDER BY ordinal_position),
                 string_agg(CASE WHEN column_name = 'id' THEN '$1::uuid'
                                 ELSE quote_ident(column_name) END, ', ' ORDER BY ordinal_position)
            INTO cols, vals
            FROM information_schema.columns
           WHERE table_schema = 'public' AND table_name = 'records' AND is_generated = 'NEVER';
          EXECUTE format('INSERT INTO public.records (%s) SELECT %s FROM public.records
                          WHERE organization_id = $2::uuid AND id = $3::uuid', cols, vals)
            USING current_setting('oculus_test.to'), current_setting('oculus_test.org'),
                  current_setting('oculus_test.from');
        END $$`);
      await storeDirectVersion(q, w.b, recordId);
    });
    await publishAs(w, w.b, recordId);
    const share = ok(
      await w.service.offerRecord(as(w.b, w.b1), {
        recordId,
        targetOrganizationId: w.a,
        targetSiteId: w.a1,
      }),
    );
    ok(await w.service.acceptShare(as(w.a, w.a1), share.id));
  }

  it("a shared item never stands in for the site's own record with the same ID", async () => {
    // A1's own draft: not public, and its ID must never show another record.
    const own = await makeObject(w, w.a, w.a1, "An invented A1 draft lantern");
    await libraryCopyWithId(own.id);
    const reply = await get("127.0.0.1", `/records/${own.id}`);
    expect([reply.statusCode, reply.body]).toEqual([404, await unknownBody()]);
    const direct = await readSharedPublicRecord(reader, w.a, w.a1, own.id as never, {
      baseUrlFor: () => `${PUBLIC}/records/`,
    });
    expect(direct.ok ? [] : direct.issues.map((i) => i.code)).toEqual(["not_available"]);
  });

  it("two shared records with one ID show neither", async () => {
    const item = await sharedIntoA1(w.a, w.a2, "An invented A2 lantern that will clash");
    expect((await get("127.0.0.1", `/records/${item.id}`)).statusCode).toBe(200);
    await libraryCopyWithId(item.id);
    const reply = await get("127.0.0.1", `/records/${item.id}`);
    expect([reply.statusCode, reply.body]).toEqual([404, await unknownBody()]);
    // Each still reads on its own home host (A2 here).
    expect((await get("[::1]", `/records/${item.id}`)).statusCode).toBe(200);
  });

  it("answers not_available, the same for every case, from the database read itself", async () => {
    const item = await sharedIntoA1(w.b, w.b1, "An invented lantern for the direct read");
    const read = (org: OrganizationId, site: SiteId, id: string) =>
      readSharedPublicRecord(reader, org, site, id as never, {
        baseUrlFor: () => `${PUBLIC}/records/`,
      });
    const good = await read(w.a, w.a1, item.id);
    expect(good.ok).toBe(true);
    if (good.ok) {
      expect(good.value.home).toEqual({
        organizationId: w.b,
        siteId: w.b1,
        organizationName: "Invented Library",
        siteName: "Invented library site",
      });
    }
    const refusals = await Promise.all([
      read(w.a, w.a2, item.id), // not shared into A2
      read(w.b, w.a1, item.id), // A1 under the wrong organization
      read(w.b, w.b1, item.id), // its own home: read as its own, not as shared
      read(w.a, w.a1, newSiteId()), // no such record
      read(w.a, w.a1, "not-an-id"),
    ]);
    for (const r of refusals) {
      expect(r.ok ? [] : r.issues.map((i) => i.code)).toEqual(["not_available"]);
    }
  });

  it("JS work between a read's statements past its limit is a time limit, the server's end of the idle connection too; the pool reads on (S-043b)", async () => {
    const item = await sharedIntoA1(w.b, w.b1, "An invented slowly shown lantern");
    /** `baseUrlFor` runs between two statements: JS work that holds the connection `ms`. */
    const working = (ms: number) => () => {
      const until = Date.now() + ms;
      while (Date.now() < until) {
        // Busy, as a long publicOutput would be: the event loop is held too.
      }
      return `${PUBLIC}/records/`;
    };
    const read = (ms: number) =>
      readSharedPublicRecord(reader, w.a, w.a1, item.id as never, {
        timeLimitMs: 200,
        baseUrlFor: working(ms),
      }).then(
        (result) => result,
        (thrown: unknown) => thrown,
      );
    // Past the limit but not the server's margin: refused before the next
    // statement, on a connection that stays open.
    const near = await read(500);
    expect(near).toBeInstanceOf(TimeLimitError);
    expect(isDatabaseTimeout(near)).toBe(true);
    // Far past it: the server has ended the idle connection (limit plus
    // IDLE_MARGIN_MS) by the time the read goes on; still a time limit, not a fault.
    const far = await read(1_700);
    expect(far).toBeInstanceOf(TimeLimitError);
    expect(isDatabaseTimeout(far)).toBe(true);
    // The pool gave a fresh connection back: the next reads answer, both pool connections.
    const again = await Promise.all([read(0), read(0)]);
    for (const result of again) {
      expect(result).toMatchObject({ ok: true });
    }
    // The route reads it as usual.
    const reply = await get("127.0.0.1", `/records/${item.id}`);
    expect(reply.statusCode).toBe(200);
  });

  it("a read held up between its statements by another's JS work keeps its connection within idleLimitMs; past it the loss is a time limit, never its own (S-104)", async () => {
    const item = await makeObject(w, w.a, w.a1, "An invented patiently shown lantern");
    await publishAs(w, w.a, item.id);
    /**
     * The reader, but once the read's first statement (the snapshot) is on
     * its way, the event loop is held `ms`, as another read's long
     * `publicOutput` holds it: the answer waits unread, and the server sees
     * this read's connection idle in its transaction all that time.
     */
    const heldUp = (ms: number): Database => ({
      ...reader,
      transaction: (work) =>
        reader.transaction((tx) => {
          let first = true;
          return work({
            rows: <R extends object>(query: Parameters<Queryable["rows"]>[0]) => {
              const answer = tx.rows<R>(query);
              if (first) {
                first = false;
                setImmediate(() => {
                  const until = Date.now() + ms;
                  while (Date.now() < until) {
                    // Busy: nothing else runs.
                  }
                });
              }
              return answer;
            },
            execute: (query) => tx.execute(query),
          });
        }),
    });
    const read = (ms: number, idleLimitMs?: number) =>
      readPublicRecord(heldUp(ms), w.a, w.a1, item.id as never, {
        baseUrl: `${PUBLIC}/records/`,
        timeLimitMs: 200,
        ...(idleLimitMs === undefined ? {} : { idleLimitMs }),
      }).then(
        (result) => result,
        (thrown: unknown) => thrown,
      );
    // Held 1.7 s with only its own limit (200 ms, so 1.2 s idle): the server
    // ended the connection. A time limit (`503 busy` on the routes), not a
    // fault, and not a statement's own timeout: nothing is held against the record.
    const lost = await read(1_700);
    expect(lost).toBeInstanceOf(IdleLimitError);
    expect(lost).toBeInstanceOf(ConnectionLostError);
    expect(isDatabaseTimeout(lost)).toBe(true);
    expect(ownTimeout(lost)).toBe(false);
    // The same hold with the idle limit of the slowest read beside it (2 s,
    // so 3 s idle): the read goes on and answers.
    const kept = await read(1_700, 2_000);
    expect(kept).toMatchObject({ ok: true });
    // Never below the read's own limit, and refused when it couldn't be used.
    expect(await read(0, 1)).toMatchObject({ ok: true });
    for (const bad of [0, 1.5, 60_001]) {
      expect(await read(0, bad)).toMatchObject({
        ok: false,
        issues: [{ code: "invalid_options", path: ["idleLimitMs"] }],
      });
    }
    // The pool reads on.
    expect(await read(0)).toMatchObject({ ok: true });
  });

  it("the wait for a pooled connection is inside a read's budget; running out after it isn't the read's own (S-104)", async () => {
    const item = await makeObject(w, w.a, w.a1, "An invented queued lantern");
    await publishAs(w, w.a, item.id);
    let now = 0;
    /** The reader, but a connection takes `waitMs` on the read's clock to come. */
    const waiting = (waitMs: number, cancelShortened = false): Database => ({
      ...reader,
      transaction: (work) => {
        now += waitMs;
        return reader.transaction((tx) =>
          work({
            rows: async (query) => {
              if (cancelShortened) {
                const [setting] = await tx.rows<{ v: string }>(
                  sql`SELECT pg_catalog.current_setting('statement_timeout') AS v`,
                );
                // As the server cancels a statement past the lowered limit.
                if (setting?.v !== "200ms") {
                  throw Object.assign(new Error("canceling statement due to statement timeout"), {
                    code: "57014",
                  });
                }
              }
              return tx.rows(query);
            },
            execute: (query) => tx.execute(query),
          }),
        );
      },
    });
    const read = (db: Database) =>
      readPublicRecord(db, w.a, w.a1, item.id as never, {
        baseUrl: `${PUBLIC}/records/`,
        timeLimitMs: 200,
        budgetMs: 500,
        clock: () => now,
      }).then(
        (result) => result,
        (thrown: unknown) => thrown,
      );
    // The whole budget went on the wait: refused before any statement, not its own.
    now = 0;
    const waited = await read(waiting(600));
    expect(waited).toBeInstanceOf(TimeLimitError);
    expect((waited as TimeLimitError).own).toBe(false);
    expect([isDatabaseTimeout(waited), ownTimeout(waited)]).toEqual([true, false]);
    // Most of it went on the wait, and a statement was cancelled under what was left: not its own.
    now = 0;
    const shortened = await read(waiting(400, true));
    expect(shortened).toBeInstanceOf(TimeLimitError);
    expect((shortened as TimeLimitError).own).toBe(false);
    expect((shortened as { cause?: { code?: string } }).cause?.code).toBe("57014");
    // No wait to speak of, and a statement cancelled at the read's own limit: its own.
    now = 0;
    const own = await readPublicRecord(
      {
        ...reader,
        transaction: (work) =>
          reader.transaction((tx) =>
            work({
              rows: () =>
                Promise.reject(
                  Object.assign(new Error("canceling statement due to statement timeout"), {
                    code: "57014",
                  }),
                ),
              execute: (query) => tx.execute(query),
            }),
          ),
      },
      w.a,
      w.a1,
      item.id as never,
      { baseUrl: `${PUBLIC}/records/`, timeLimitMs: 200, budgetMs: 500, clock: () => now },
    ).then(
      () => undefined,
      (thrown: unknown) => thrown,
    );
    expect([isDatabaseTimeout(own), ownTimeout(own)]).toEqual([true, true]);
    // A short wait leaves the read its budget: it answers.
    now = 0;
    expect(await read(waiting(50))).toMatchObject({ ok: true });
    // A wait that is noticeable but small beside the budget (opening a
    // connection to a remote database) excuses nothing: a read that then
    // uses up its whole budget is still slow on its own (the review's finding).
    now = 0;
    const spent = await readPublicRecord(
      {
        ...reader,
        transaction: (work) => {
          now += 150;
          return reader.transaction((tx) =>
            work({
              rows: async <R extends object>(query: Parameters<Queryable["rows"]>[0]) => {
                const result = await tx.rows<R>(query);
                now += 5_000;
                return result;
              },
              execute: (query) => tx.execute(query),
            }),
          );
        },
      },
      w.a,
      w.a1,
      item.id as never,
      { baseUrl: `${PUBLIC}/records/`, timeLimitMs: 6_000, budgetMs: 5_000, clock: () => now },
    ).then(
      () => undefined,
      (thrown: unknown) => thrown,
    );
    expect(spent).toBeInstanceOf(TimeLimitError);
    expect([(spent as TimeLimitError).own, ownTimeout(spent)]).toEqual([true, true]);
  });

  it("running out of a budget its caller cut short isn't the read's own; a statement at its full limit still is (S-105)", async () => {
    const item = await makeObject(w, w.a, w.a1, "An invented hurried lantern");
    await publishAs(w, w.a, item.id);
    /** The reader, but a statement under a limit lowered below 200 ms is cancelled, as the server would. */
    const cancelling: Database = {
      ...reader,
      transaction: (work) =>
        reader.transaction((tx) =>
          work({
            rows: async (query) => {
              const [setting] = await tx.rows<{ v: string }>(
                sql`SELECT pg_catalog.current_setting('statement_timeout') AS v`,
              );
              if (setting?.v !== "200ms") {
                throw Object.assign(new Error("canceling statement due to statement timeout"), {
                  code: "57014",
                });
              }
              return tx.rows(query);
            },
            execute: (query) => tx.execute(query),
          }),
        ),
    };
    const read = (budgetMs: number, budgetCut?: boolean) =>
      readPublicRecord(cancelling, w.a, w.a1, item.id as never, {
        baseUrl: `${PUBLIC}/records/`,
        timeLimitMs: 200,
        budgetMs,
        clock: () => 0,
        ...(budgetCut === undefined ? {} : { budgetCut }),
      }).then(
        (result) => result,
        (thrown: unknown) => thrown,
      );
    // 150 ms is all the request had left: cancelled under it, and not the record's doing.
    const cut = await read(150, true);
    expect(cut).toBeInstanceOf(TimeLimitError);
    expect([isDatabaseTimeout(cut), ownTimeout(cut)]).toEqual([true, false]);
    // The same budget as the read's own: its own.
    const whole = await read(150);
    expect([isDatabaseTimeout(whole), ownTimeout(whole)]).toEqual([true, true]);
    // A cut budget that is enough changes nothing.
    expect(await read(10_000, true)).toMatchObject({ ok: true });
  });

  it("readPublicRecord's own gaps are bounded on its clock (S-043b)", async () => {
    const item = await makeObject(w, w.a, w.a1, "An invented clocked lantern");
    await publishAs(w, w.a, item.id);
    // Each look at the clock after the third jumps far ahead: the gap
    // before the read's second statement is past its limit.
    let looks = 0;
    const clock = () => (++looks > 3 ? 1_000_000 : 0);
    const thrown = await readPublicRecord(reader, w.a, w.a1, item.id as never, {
      baseUrl: `${PUBLIC}/records/`,
      timeLimitMs: 200,
      clock,
    }).then(
      () => undefined,
      (e: unknown) => e,
    );
    expect(thrown).toBeInstanceOf(TimeLimitError);
    // With the real clock it answers.
    const fine = await readPublicRecord(reader, w.a, w.a1, item.id as never, {
      baseUrl: `${PUBLIC}/records/`,
      timeLimitMs: 200,
    });
    expect(fine.ok).toBe(true);
  });

  it("a whole-read budget lowers the last statements' limit to what is left, then refuses (S-043b)", async () => {
    const item = await makeObject(w, w.a, w.a1, "An invented budgeted lantern");
    await publishAs(w, w.a, item.id);
    let now = 0;
    let jumpTo: number | undefined;
    const seen: string[] = [];
    const watched: Database = {
      ...reader,
      transaction: (work) =>
        reader.transaction((tx) =>
          work({
            rows: async <R extends object>(query: Parameters<Queryable["rows"]>[0]) => {
              const [setting] = await tx.rows<{ v: string }>(
                sql`SELECT pg_catalog.current_setting('statement_timeout') AS v`,
              );
              seen.push(setting?.v ?? "");
              const result = await tx.rows<R>(query);
              // After the first statement, time moves on to `jumpTo`.
              if (jumpTo !== undefined) now = jumpTo;
              return result;
            },
            execute: (query) => tx.execute(query),
          }),
        ),
    };
    const read = () =>
      readPublicRecord(watched, w.a, w.a1, item.id as never, {
        baseUrl: `${PUBLIC}/records/`,
        timeLimitMs: 200,
        budgetMs: 1_000,
        clock: () => now,
      });
    // 50 ms left of the budget after the first statement: the rest run under 50 ms.
    jumpTo = 950;
    const fine = await read();
    expect(fine.ok).toBe(true);
    expect(seen[0]).toBe("200ms");
    expect(seen.slice(1).every((v) => v === "50ms")).toBe(true);
    expect(seen.length).toBeGreaterThan(1);
    // Nothing left: refused before the next statement.
    now = 0;
    jumpTo = 1_000;
    const thrown = await read().then(
      () => undefined,
      (e: unknown) => e,
    );
    expect(thrown).toBeInstanceOf(TimeLimitError);
    // A budget it couldn't use is refused, as a bad time limit is.
    for (const bad of [0, 1.5, 120_001]) {
      const refused = await readPublicRecord(reader, w.a, w.a1, item.id as never, {
        baseUrl: `${PUBLIC}/records/`,
        budgetMs: bad,
      });
      expect(refused).toMatchObject({ ok: false, issues: [{ code: "invalid_options" }] });
    }
  });
});
