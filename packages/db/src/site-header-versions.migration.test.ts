// What is live of a header and its menus when the site is updated becomes
// its first kept version (T-209b, D-1093, migration 1100), and a version is
// never changed or deleted. Every name is invented.
import { randomUUID } from "node:crypto";
import { copyFileSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { newOrganizationId, newSiteId, type UserId } from "@oculus/core";
import { openDatabase, type Database } from "./client.js";
import { defaultMigrationsDir, migrate } from "./migrate.js";
import { keepHeaderVersion, listHeaderVersions, readHeaderVersion } from "./on-demand.js";
import { sql } from "./sql.js";
import { freshDatabase, type TestDatabase } from "./test-database.fixtures.js";

let test: TestDatabase;
let db: Database;
let dir: string;
const org = newOrganizationId();
const [site, bare] = [newSiteId(), newSiteId()];
const ada = randomUUID() as UserId;
const [own, older, drafted] = [randomUUID(), randomUUID(), randomUUID()];
const HEADER = { blocks: [{ type: "text", paragraphs: ["Invented hours"] }] };
const MENUS = { main: [{ label: "Home", link: { type: "home" } }], footer: [] };
const link = { label: "Start", link: { type: "home" } };

const exhibit = (id: string, live: object | null, draft: object | null) =>
  db.execute(sql`
  INSERT INTO public.site_page_parts
    (organization_id, site_id, id, kind, live, live_position, live_version, live_changed_by,
     live_changed_at, draft, draft_based_on, next_position, version, changed_by)
  VALUES (${org}::uuid, ${site}::uuid, ${id}::uuid, 'exhibit',
          ${live === null ? null : JSON.stringify({ id, title: "Rails", ...live })}::jsonb,
          ${live === null ? null : 1}::int, ${live === null ? 0 : 1}, ${live === null ? null : ada}::uuid,
          ${live === null ? null : "2026-12-02T10:00:00Z"}::timestamptz,
          ${draft === null ? null : JSON.stringify({ id, title: "Rails", ...draft })}::jsonb,
          ${draft === null ? null : live === null ? 0 : 1}::int, 1, 1, ${ada}::uuid)`);

beforeAll(async () => {
  test = await freshDatabase();
  dir = mkdtempSync(join(tmpdir(), "oculus-1100-"));
  for (const file of readdirSync(defaultMigrationsDir()))
    if (file.endsWith(".sql") && file < "1100")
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
  for (const id of [site, bare])
    await db.execute(sql`INSERT INTO public.sites (id, organization_id, name)
      VALUES (${id}::uuid, ${org}::uuid, ${`Site ${id}`})`);
  await db.execute(sql`
    INSERT INTO public.site_header_footers
      (organization_id, site_id, document, version, changed_by)
    VALUES (${org}::uuid, ${site}::uuid,
            ${JSON.stringify({ header: HEADER, footer: { blocks: [] } })}::jsonb, 1, ${ada}::uuid)`);
  await db.execute(sql`
    INSERT INTO public.site_menus (organization_id, site_id, menus, version, changed_by)
    VALUES (${org}::uuid, ${site}::uuid, ${JSON.stringify(MENUS)}::jsonb, 1, ${ada}::uuid)`);
  await exhibit(own, { header: { blocks: [] }, menu: [link] }, null);
  await exhibit(older, {}, null);
  await exhibit(drafted, null, { header: { blocks: [] }, menu: [link] });
  await migrate({ connectionString: test.url });
}, 180_000);

afterAll(async () => {
  await db.close();
  await test.drop();
  rmSync(dir, { recursive: true, force: true });
});

describe("a header's versions start with what is live (T-209b, migration 1100)", () => {
  it("keeps the site's and each published exhibit's own, with who and when", async () => {
    // The later of the two: the menus were published after the header.
    const [menus] = await db.rows<{ at: string | Date }>(
      sql`SELECT changed_at AS at FROM public.site_menus WHERE site_id = ${site}::uuid`,
    );
    expect(await listHeaderVersions(db, org, site, site)).toEqual({
      versions: [
        {
          version: 1,
          publishedBy: ada,
          publishedByName: "Ada Example",
          publishedAt: new Date(menus?.at ?? 0).toISOString(),
        },
      ],
      total: 1,
    });
    expect(await readHeaderVersion(db, org, site, site, 1)).toEqual({
      header: HEADER,
      menus: MENUS,
    });
    expect((await listHeaderVersions(db, org, site, own)).versions).toMatchObject([
      { version: 1, publishedByName: "Ada Example", publishedAt: "2026-12-02T10:00:00.000Z" },
    ]);
    expect(await readHeaderVersion(db, org, site, own, 1)).toEqual({
      header: { blocks: [] },
      menus: { main: [link] },
    });
    // Nothing was ever shown of these.
    for (const [at, owner] of [
      [bare, bare],
      [site, older],
      [site, drafted],
    ] as const)
      expect(await listHeaderVersions(db, org, at, owner)).toEqual({ versions: [], total: 0 });
  });

  it("adds one only when what is live is different, and never changes or deletes one", async () => {
    expect(await keepHeaderVersion(db, org, site, site, ada)).toBe(false);
    await db.execute(sql`UPDATE public.site_menus
      SET menus = '{"main": [], "footer": []}'::jsonb, version = version + 1, changed_at = clock_timestamp()
      WHERE site_id = ${site}::uuid`);
    expect(await keepHeaderVersion(db, org, site, site, ada)).toBe(true);
    expect(await keepHeaderVersion(db, org, site, site, ada)).toBe(false);
    const { versions } = await listHeaderVersions(db, org, site, site);
    expect(versions.map((v) => [v.version, v.publishedByName])).toEqual([
      [2, "Ada Example"],
      [1, "Ada Example"],
    ]);
    expect((await listHeaderVersions(db, org, site, site, 2)).versions).toHaveLength(1);
    for (const change of [
      sql`UPDATE public.site_header_versions SET version = 9`,
      sql`DELETE FROM public.site_header_versions`,
      sql`TRUNCATE public.site_header_versions`,
    ])
      await expect(db.execute(change)).rejects.toMatchObject({
        constraint: "site_header_versions_fixed",
      });
    expect((await listHeaderVersions(db, org, site, site)).total).toBe(2);
  });
});
