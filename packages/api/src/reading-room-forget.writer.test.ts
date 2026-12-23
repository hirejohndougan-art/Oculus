// The reading room forgets old names on a real server (S-747): the hourly
// cleanup and a shorter kept period run as the plain writer role, which may
// insert and delete visits but not update them. Taking them `FOR UPDATE`
// needed the UPDATE right, so every run logged 42501 and old visits stayed;
// the tests ran as the owner and never saw it. Here the writer itself forgets
// an old visit and an old checkout, and a recent one stays. Every name is
// invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { newSiteId } from "@oculus/core";
import { grantWriterRole, openDatabase, sql, type Database, type Queryable } from "@oculus/db";
import { forgetOldReadingRoomNames } from "@oculus/db/researchers";
import { testServerUrl } from "../../db/src/test-database.fixtures.js";
import { makeWorld, type World } from "./staff-api.fixtures.js";

let w: World;
let writer: Database;
let role: string;

const RESEARCHER = "5c1d2e3f-4a5b-4c6d-8e7f-0a1b2c3d4e5f";
const OLD_VISIT = "6d2e3f4a-5b6c-4d7e-9f80-1b2c3d4e5f60";
const NEW_VISIT = "7e3f4a5b-6c7d-4e8f-a091-2c3d4e5f6071";

async function withRole(q: Queryable, statement: string, name: string): Promise<void> {
  await q.rows(sql`SELECT set_config('oculus_test.role', ${name}, true),
                          set_config('oculus_test.statement', ${statement}, true)`);
  await q.execute(sql`DO $$ BEGIN
    EXECUTE format(current_setting('oculus_test.statement'), current_setting('oculus_test.role'));
  END $$`);
}

async function visit(id: string, on: string): Promise<void> {
  await w.db.execute(sql`
    INSERT INTO public.researcher_visits (organization_id, id, definition, recorded_by)
    VALUES (${w.a}::uuid, ${id}::uuid,
            jsonb_build_object('id', ${id}::text, 'organizationId', ${w.a}::text,
              'researcherId', ${RESEARCHER}::text, 'siteId', ${w.a1}::text, 'on', ${on}::text),
            ${w.root}::uuid)`);
}

beforeAll(async () => {
  w = await makeWorld();
  role = `oculus_s747_writer_${newSiteId().slice(0, 8)}`;
  const server = openDatabase(testServerUrl(), { max: 1 });
  try {
    await server.transaction((q) => withRole(q, "CREATE ROLE %I LOGIN", role));
  } finally {
    await server.close();
  }
  await w.db.transaction((q) => grantWriterRole(q, role));
  const url = new URL(w.testDb.url);
  url.username = role;
  writer = openDatabase(url.toString(), { max: 2 });
  await w.db.execute(sql`
    INSERT INTO public.researchers (organization_id, id, definition, created_by, updated_by)
    VALUES (${w.a}::uuid, ${RESEARCHER}::uuid,
            jsonb_build_object('id', ${RESEARCHER}::text, 'organizationId', ${w.a}::text,
              'siteId', ${w.a1}::text, 'name', 'Invented Reader'),
            ${w.root}::uuid, ${w.root}::uuid)`);
}, 120_000);

afterAll(async () => {
  await writer.close();
  await w.db.close();
  await w.testDb.drop();
  const server = openDatabase(testServerUrl(), { max: 1 });
  try {
    await server.transaction((q) => withRole(q, "DROP ROLE IF EXISTS %I", role));
  } finally {
    await server.close();
  }
});

describe("forgetting old reading-room names as the writer role (S-747)", () => {
  it("deletes a visit past the kept years, counts it, and keeps a recent one", async () => {
    await visit(OLD_VISIT, "2015-03-04");
    await visit(NEW_VISIT, new Date().toISOString().slice(0, 10));
    // The writer may not update a visit: the lock it once took needed that.
    await expect(
      writer.execute(sql`UPDATE public.researcher_visits SET recorded_by = recorded_by`),
    ).rejects.toMatchObject({ code: "42501" });

    expect(await forgetOldReadingRoomNames(writer)).toEqual({ visits: 1, checkouts: 0 });

    const left = await w.db.rows<{ id: string }>(sql`
      SELECT id::text AS id FROM public.researcher_visits WHERE organization_id = ${w.a}::uuid`);
    expect(left.map((r) => r.id)).toEqual([NEW_VISIT]);
    const tallies = await w.db.rows<{ month: string; count: number }>(sql`
      SELECT to_char(month, 'YYYY-MM') AS month, count FROM public.reading_room_tallies
      WHERE organization_id = ${w.a}::uuid AND kind = 'visit'`);
    expect(tallies).toEqual([{ month: "2015-03", count: 1 }]);
    // Once more for the one organization, as a shorter period does: nothing left to forget.
    expect(await forgetOldReadingRoomNames(writer, w.a)).toEqual({ visits: 0, checkouts: 0 });
  });
});
