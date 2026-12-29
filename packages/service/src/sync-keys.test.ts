// Sync keys (T-162c2a, D-361), over a fresh database as the writer role:
// only system managers make, list and revoke them; a key is for a set of
// the organization, shown once, kept as a hash, revoked once and never
// changed or deleted, which the database checks too. Every person, site
// and record here is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  newOrganizationId,
  newRecordId,
  type Issue,
  type OrganizationId,
  type Validated,
} from "@oculus/core";
import {
  grantWriterRole,
  insertOrganization,
  migrate,
  openDatabase,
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
import { SYNC_KEY_SECRET, syncKeyHash } from "./sync-keys.js";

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
    const role = `oculus_t162c2a_writer_${newRecordId().slice(0, 8)}`;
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

async function world() {
  const org = newOrganizationId();
  ok(await insertOrganization(s.owner, { id: org, name: `Invented Museum ${org.slice(0, 8)}` }));
  const site = await makeSite(service, folks.root, org, "Invented site");
  const cataloger = await folks.member(org, `cataloger-${org.slice(0, 8)}`);
  await grant(service, folks.root, org, { userId: cataloger, role: "cataloger", siteId: site });
  const setId = newRecordId();
  ok(
    await service.saveRecordSet(
      { organizationId: org, actor: actorOf(folks.root), siteId: site },
      setId,
      {
        name: "Invented shared set",
        shared: false,
        contents: { recordIds: [] },
        expectedVersion: 0,
      },
    ),
  );
  return { org, site, cataloger, setId };
}

const root = (org: OrganizationId) => ({ organizationId: org, actor: actorOf(folks.root) });

describe("sync keys (T-162c2a)", () => {
  it("are made for a set by a system manager, shown once, listed without secrets and revoked once", async () => {
    await ready();
    const w = await world();
    const made = ok(
      await service.makeSyncKey(root(w.org), {
        name: "Invented partner install",
        setId: w.setId,
        confirm: true,
      }),
    );
    expect(made.secret).toMatch(SYNC_KEY_SECRET);
    expect(made.key.setId).toBe(w.setId);
    expect(made.key.hint).toBe(made.secret.slice(-4));
    const [stored] = await s.owner.rows<{ key_hash: string }>(
      sql`SELECT key_hash FROM public.sync_keys WHERE id = ${made.key.id}::uuid`,
    );
    expect(stored?.key_hash).toBe(syncKeyHash(made.secret));
    const listed = ok(await service.listSyncKeys(root(w.org)));
    expect(listed.map((k) => k.id)).toEqual([made.key.id]);
    expect(JSON.stringify(listed)).not.toContain(made.secret);
    expect(JSON.stringify(listed)).not.toContain(syncKeyHash(made.secret));
    const revoked = ok(await service.revokeSyncKey(root(w.org), made.key.id, { confirm: true }));
    expect(revoked.revokedBy).toBe(folks.root);
    // In the change log, for system managers only: name and hint, never the secret or hash (S-360).
    const page = ok(await service.auditTrail(root(w.org), {}));
    const mine = page.entries
      .filter((e) => e.type === "sync_key" && e.eventId === made.key.id)
      .map((e) => (e.type === "sync_key" ? [e.kind, e.name, e.hint, e.actor] : []));
    expect(mine).toEqual([
      ["revoked", "Invented partner install", made.secret.slice(-4), actorOf(folks.root)],
      ["made", "Invented partner install", made.secret.slice(-4), actorOf(folks.root)],
    ]);
    expect(JSON.stringify(page)).not.toContain(made.secret);
    expect(JSON.stringify(page)).not.toContain(syncKeyHash(made.secret));
    expect(codes(await service.revokeSyncKey(root(w.org), made.key.id, { confirm: true }))).toEqual(
      ["unknown_key"],
    );
  });

  it("are refused to anyone else, for a set not here, without confirmation, or with more", async () => {
    await ready();
    const w = await world();
    const other = await world();
    const c = { organizationId: w.org, actor: actorOf(w.cataloger) };
    const body = { name: "Invented", setId: w.setId, confirm: true };
    expect(codes(await service.makeSyncKey(c, body))).toEqual(["not_permitted"]);
    expect(codes(await service.listSyncKeys(c))).toEqual(["not_permitted"]);
    expect(codes(await service.makeSyncKey(root(w.org), { ...body, setId: other.setId }))).toEqual([
      "unknown_set",
    ]);
    expect(codes(await service.makeSyncKey(root(w.org), { ...body, confirm: false }))).toEqual([
      "confirmation_required",
    ]);
    expect(codes(await service.makeSyncKey(root(w.org), { ...body, extra: 1 }))).toEqual([
      "unknown_property",
    ]);
    // A character that can't be kept is said so too, not "something went wrong" (S-1828).
    for (const name of ["two\nlines", "in\u0000side", "in\u0085side"]) {
      expect(codes(await service.makeSyncKey(root(w.org), { ...body, name }))).toEqual([
        "invalid_name",
      ]);
    }
    // Someone else's set, even one a system manager could reach: refused alike.
    const theirs = newRecordId();
    ok(
      await service.saveRecordSet(
        { organizationId: w.org, actor: actorOf(w.cataloger), siteId: w.site },
        theirs,
        {
          name: "Invented private set",
          shared: false,
          contents: { recordIds: [] },
          expectedVersion: 0,
        },
      ),
    );
    expect(codes(await service.makeSyncKey(root(w.org), { ...body, setId: theirs }))).toEqual([
      "unknown_set",
    ]);
    const made = ok(await service.makeSyncKey(root(w.org), body));
    // Another organization's key is no key here.
    expect(
      codes(await service.revokeSyncKey(root(other.org), made.key.id, { confirm: true })),
    ).toEqual(["unknown_key"]);
    expect(codes(await service.revokeSyncKey(root(w.org), made.key.id, {}))).toEqual([
      "confirmation_required",
    ]);
  });

  it("can't be changed, restored or deleted, even by the writer", async () => {
    await ready();
    const w = await world();
    const made = ok(
      await service.makeSyncKey(root(w.org), { name: "Invented", setId: w.setId, confirm: true }),
    ).key;
    const attempt = async (statement: ReturnType<typeof sql>): Promise<string> => {
      try {
        await s.writer.transaction((q) => q.execute(statement));
        return "ran";
      } catch (error) {
        return (
          (error as { constraint?: string; code?: string }).constraint ??
          String((error as { code?: string }).code)
        );
      }
    };
    expect(
      await attempt(sql`UPDATE public.sync_keys SET name = 'x' WHERE id = ${made.id}::uuid`),
    ).toBe("sync_keys_revoke_only");
    expect(await attempt(sql`DELETE FROM public.sync_keys WHERE id = ${made.id}::uuid`)).toBe(
      "42501",
    );
    ok(await service.revokeSyncKey(root(w.org), made.id, { confirm: true }));
    expect(
      await attempt(
        sql`UPDATE public.sync_keys SET revoked_at = NULL, revoked_by = NULL WHERE id = ${made.id}::uuid`,
      ),
    ).toBe("sync_keys_revoke_only");
  });
});
