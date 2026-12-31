// Places stored before each site had its own storage get a site when Oculus
// is updated (S-3540, D-1508, migration 1508): the site most of the records
// in the whole tree belong to, else the one most stored records belong to.
// Nothing moves, no version or change-log line is added, and from then on a
// place keeps its site and takes only its own site's records. Every name is
// invented.
import { randomUUID } from "node:crypto";
import { copyFileSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { newLocationId, newMoveId, newOrganizationId, newSiteId, type UserId } from "@oculus/core";
import { insertTemplateVersion } from "./catalog.js";
import { openDatabase, type Database } from "./client.js";
import { defaultMigrationsDir, migrate } from "./migrate.js";
import { sql } from "./sql.js";
import { freshDatabase, storeDirectVersion, type TestDatabase } from "./test-database.fixtures.js";

let test: TestDatabase;
let db: Database;
let dir: string;
const org = newOrganizationId();
const ada = randomUUID() as UserId;
// The library is the older site; the archives hold more of what is stored.
const [library, archives, school] = [newSiteId(), newSiteId(), newSiteId()];
const [libraryBox, box, folder, empty, mixed] = [
  newLocationId(),
  newLocationId(),
  newLocationId(),
  newLocationId(),
  newLocationId(),
];
const records: Record<"book" | "map" | "deed" | "photo" | "clipping" | "pupil", string> = {
  book: randomUUID(),
  map: randomUUID(),
  deed: randomUUID(),
  photo: randomUUID(),
  clipping: randomUUID(),
  pupil: randomUUID(),
};
const before = { events: 0 };

const place = (id: string, name: string, level: number, more: Record<string, unknown> = {}) =>
  db.execute(sql`
    INSERT INTO public.storage_locations (organization_id, id, definition, updated_by)
    VALUES (${org}::uuid, ${id}::uuid,
            ${JSON.stringify({ id, organizationId: org, kind: "storage", name, level, ...more })}::jsonb,
            ${ada}::uuid)`);

const put = (recordId: string, locationId: string, movedOn: string) =>
  db.transaction(async (q) => {
    const id = newMoveId();
    await q.execute(sql`
      INSERT INTO public.storage_moves (organization_id, id, definition, recorded_by, recorded_at)
      SELECT ${org}::uuid, ${id}::uuid,
             jsonb_build_object('id', ${id}::text, 'organizationId', ${org}::text,
               'recordId', ${recordId}::text, 'locationId', ${locationId}::text,
               'movedOn', ${movedOn}::text, 'reason', 'placement',
               'recordedAt', to_char(t.at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')),
             ${ada}::uuid, t.at
      FROM (SELECT date_trunc('milliseconds', clock_timestamp()) AS at) t`);
  });

const siteOf = async (id: string) =>
  (
    await db.rows<{ site: string; column: string; version: number }>(sql`
      SELECT definition ->> 'siteId' AS site, site_id::text AS column, version
      FROM public.storage_locations WHERE organization_id = ${org}::uuid AND id = ${id}::uuid`)
  )[0];

const events = async () =>
  Number(
    (
      await db.rows<{ n: string }>(
        sql`SELECT count(*)::text AS n FROM public.definition_events WHERE subject = 'storage_location'`,
      )
    )[0]?.n,
  );

beforeAll(async () => {
  test = await freshDatabase();
  dir = mkdtempSync(join(tmpdir(), "oculus-1508-"));
  for (const file of readdirSync(defaultMigrationsDir()))
    if (file.endsWith(".sql") && file < "1508")
      copyFileSync(join(defaultMigrationsDir(), file), join(dir, file));
  await migrate({ connectionString: test.url, dir });
  db = openDatabase(test.url, { max: 2 });
  await db.execute(
    sql`INSERT INTO public.organizations (id, name) VALUES (${org}::uuid, 'Kept Archive')`,
  );
  await db.execute(sql`
    INSERT INTO public.users (id, email, display_name, password_hash, system_admin, bootstrap)
    VALUES (${ada}::uuid, 'ada@example.test', 'Ada Example',
            ${"$scrypt$ln=14,r=8,p=5$" + "A".repeat(22) + "$" + "A".repeat(43)}, true, true)`);
  for (const id of [library, archives, school])
    await db.execute(sql`INSERT INTO public.sites (id, organization_id, name)
      VALUES (${id}::uuid, ${org}::uuid, ${`Site ${id}`})`);
  await insertTemplateVersion(db, {
    key: "plain",
    organizationId: org,
    label: "Plain",
    appliesTo: ["object"],
    fields: [
      {
        key: "description",
        label: "Description",
        kind: "text",
        required: false,
        repeatable: false,
        visibility: "public",
        inherited: false,
      },
    ],
  });
  for (const [key, site] of [
    ["book", library],
    ["map", archives],
    ["deed", archives],
    ["photo", archives],
    ["clipping", archives],
    ["pupil", school],
  ] as const) {
    await db.transaction(async (q) => {
      await q.execute(sql`
        INSERT INTO public.records (id, organization_id, site_id, kind, title, template_key,
                                    fields, created_at, updated_at)
        VALUES (${records[key]}::uuid, ${org}::uuid, ${site}::uuid, 'object', ${`Invented ${key}`},
                'plain', '{}'::jsonb, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`);
      await storeDirectVersion(q, org, records[key]);
    });
  }
  await place(libraryBox, "Library Box 1", 2, { container: true });
  await place(box, "Box 1", 2, { container: true });
  await place(folder, "Folder A", 3, { container: true, parentId: box });
  await place(empty, "Box 9", 2, { container: true });
  await place(mixed, "Box 7", 2, { container: true });
  // The book was once in the archives' box: only where it is now counts.
  await put(records.book, box, "2026-01-01");
  await put(records.book, libraryBox, "2026-01-02");
  await put(records.map, folder, "2026-01-01");
  await put(records.deed, box, "2026-01-01");
  await put(records.photo, mixed, "2026-01-01");
  await put(records.clipping, mixed, "2026-01-01");
  await put(records.pupil, mixed, "2026-01-01");
  before.events = await events();
  await migrate({ connectionString: test.url });
}, 240_000);

afterAll(async () => {
  await db.close();
  await test.drop();
  rmSync(dir, { recursive: true, force: true });
});

describe("each site's own storage, at the update (S-3540)", () => {
  it("gives each place, with all in it, the site of the records it holds", async () => {
    expect(await siteOf(libraryBox)).toEqual({ site: library, column: library, version: 1 });
    expect((await siteOf(box))?.site).toBe(archives);
    // A folder goes with its box, and an empty box where most records are.
    expect((await siteOf(folder))?.site).toBe(archives);
    expect((await siteOf(empty))?.site).toBe(archives);
    expect((await siteOf(mixed))?.site).toBe(archives);
    expect(await events()).toBe(before.events);
  });

  it("keeps a place's site, and refuses a place with none", async () => {
    await expect(
      db.execute(sql`
        UPDATE public.storage_locations
        SET definition = definition || jsonb_build_object('siteId', ${archives}::text),
            version = version + 1, updated_by = ${ada}::uuid
        WHERE id = ${libraryBox}::uuid`),
    ).rejects.toMatchObject({ code: "OC082" });
    await expect(place(newLocationId(), "Box 10", 2)).rejects.toMatchObject({
      constraint: "storage_locations_site_given",
    });
  });

  it("takes only its own site's records, but one may go back where it has been", async () => {
    await expect(put(records.map, libraryBox, "2026-02-01")).rejects.toMatchObject({
      constraint: "storage_moves_same_site",
    });
    await expect(put(records.pupil, empty, "2026-02-01")).rejects.toMatchObject({
      constraint: "storage_moves_same_site",
    });
    // The school's record stays in Box 7 until it is moved, and can come back to it.
    await put(records.pupil, mixed, "2026-02-01");
    await put(records.map, box, "2026-02-01");
  });
});
