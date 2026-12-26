// Migration 1060 (T-207a, D-1050) puts the pages of each live exhibit under
// its main page, and sends each old address on to the new one. It leaves
// alone what has a draft, what would clash and the standard pages, and
// changes nothing else. Every name is invented.
import { randomUUID } from "node:crypto";
import { copyFileSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { OrganizationId, SiteId, UserId } from "@oculus/core";
import { openDatabase, type Database } from "./client.js";
import { defaultMigrationsDir, migrate } from "./migrate.js";
import { insertExhibitPublication } from "./site-designs.js";
import { readPublicSiteRedirect } from "./site-redirects.js";
import { sql } from "./sql.js";
import { freshDatabase, type TestDatabase } from "./test-database.fixtures.js";

const org = randomUUID() as OrganizationId;
const site = randomUUID() as SiteId;
const person = randomUUID();
const id = (n: number) => `${String(n).padStart(8, "0")}-2222-4222-8222-222222222222`;

let test: TestDatabase;
let db: Database;
let dir: string;

/** A live part, with a draft of it when `draft` says one. */
async function part(n: number, kind: "page" | "exhibit", address: string, draft?: string) {
  const own = (at: string) =>
    JSON.stringify(
      kind === "page"
        ? { id: id(n), title: `Page ${String(n)}`, address: at, blocks: [] }
        : { id: id(n), title: at },
    );
  await db.execute(sql`
    INSERT INTO public.site_page_parts
      (organization_id, site_id, id, kind, live, draft, live_position, next_position, version,
       live_version, draft_based_on, changed_by, live_changed_by, live_changed_at)
    VALUES (${org}::uuid, ${site}::uuid, ${id(n)}::uuid, ${kind}, ${own(address)}::jsonb,
            ${draft === undefined ? null : own(draft)}::jsonb, ${n}, ${n}, 1, 1,
            ${draft === undefined ? null : 1}, ${person}::uuid, ${person}::uuid, now())`);
}

async function leads(exhibit: number, pages: readonly number[]) {
  for (const live of [true, false]) {
    for (const [at, n] of pages.entries()) {
      await db.execute(sql`
        INSERT INTO public.site_exhibit_pages
          (organization_id, site_id, live, page_id, exhibit_id, position)
        VALUES (${org}::uuid, ${site}::uuid, ${live}, ${id(n)}::uuid, ${id(exhibit)}::uuid, ${at})`);
    }
  }
}

const addresses = async () =>
  Object.fromEntries(
    (
      await db.rows<{ n: number; live: string; next: string }>(sql`
        SELECT left(id::text, 8)::int AS n, live_address AS live, next_address AS next
        FROM public.site_page_parts WHERE kind = 'page' ORDER BY 1`)
    ).map((r) => [r.n, r.live === r.next ? r.live : [r.live, r.next]]),
  );

beforeAll(async () => {
  test = await freshDatabase();
  dir = mkdtempSync(join(tmpdir(), "oculus-1060-"));
  for (const file of readdirSync(defaultMigrationsDir()))
    if (file.endsWith(".sql") && file < "1060")
      copyFileSync(join(defaultMigrationsDir(), file), join(dir, file));
  await migrate({ connectionString: test.url, dir });
  db = openDatabase(test.url, { max: 2 });
  await db.execute(
    sql`INSERT INTO public.organizations (id, name) VALUES (${org}::uuid, 'Kept Archive')`,
  );
  await db.execute(sql`
    INSERT INTO public.users (id, email, display_name, password_hash, system_admin, bootstrap)
    VALUES (${person}::uuid, 'keeper@example.test', 'Keeper',
            ${"$scrypt$ln=14,r=8,p=5$" + "A".repeat(22) + "$" + "A".repeat(43)}, true, true)`);
  await db.execute(sql`
    INSERT INTO public.sites (id, organization_id, name)
    VALUES (${site}::uuid, ${org}::uuid, 'Invented site')`);
  // Railroads: one page elsewhere, one under it already, one deep, a standard page.
  await part(1, "page", "/rail");
  await part(2, "page", "/depot");
  await part(3, "page", "/rail/line");
  await part(4, "page", "/history/crews");
  await part(5, "page", "/contact");
  await part(50, "exhibit", "Railroads");
  await leads(50, [1, 2, 3, 4, 5]);
  // Homes: two pages that would share an address, and one whose new address is another page's.
  await part(11, "page", "/homes");
  await part(12, "page", "/a/porch");
  await part(13, "page", "/b/porch");
  await part(14, "page", "/attic");
  await part(15, "page", "/homes/attic");
  await part(51, "exhibit", "Homes");
  await leads(51, [11, 12, 13, 14]);
  // Gardens: something of it is in the draft.
  await part(21, "page", "/gardens");
  await part(22, "page", "/roses", "/roses-and-more");
  await part(52, "exhibit", "Gardens");
  await leads(52, [21, 22]);
  await db.execute(sql`
    INSERT INTO public.site_redirects (organization_id, site_id, from_path, to_path, changed_by)
    VALUES (${org}::uuid, ${site}::uuid, '/old-depot', '/depot', ${person}::uuid)`);
  await db.execute(sql`
    INSERT INTO public.site_design_publications
      (organization_id, id, actor_id, site_id, action, parts)
    VALUES (${org}::uuid, ${id(90)}::uuid, ${person}::uuid, ${site}::uuid, 'published',
            '{pages,menus}')`);
}, 180_000);

afterAll(async () => {
  await db.close();
  await test.drop();
  rmSync(dir, { recursive: true, force: true });
});

describe("a live exhibit's pages go under its main page (T-207a, migration 1060)", () => {
  it("moves those it can, and leaves the rest as they were", async () => {
    await migrate({ connectionString: test.url });
    expect(await addresses()).toEqual({
      1: "/rail",
      2: "/rail/depot",
      3: "/rail/line",
      4: "/rail/crews",
      5: "/contact",
      11: "/homes",
      12: "/a/porch",
      13: "/b/porch",
      14: "/attic",
      15: "/homes/attic",
      21: "/gardens",
      22: ["/roses", "/roses-and-more"],
    });
    const [moved] = await db.rows(sql`
      SELECT live - 'address' AS rest, version, live_version FROM public.site_page_parts
      WHERE id = ${id(2)}::uuid`);
    expect(moved).toEqual({
      rest: { id: id(2), title: "Page 2", blocks: [] },
      version: 2,
      live_version: 2,
    });
  });

  it("sends the old addresses on, and an older link straight to the new one", async () => {
    const sent = (path: string) => readPublicSiteRedirect(db, org, site, path);
    expect(await sent("/depot")).toBe("/rail/depot");
    expect(await sent("/history/crews")).toBe("/rail/crews");
    expect(await sent("/old-depot")).toBe("/rail/depot");
    expect(await sent("/attic")).toBeUndefined();
  });

  it("never sends one on to a page visitors can't see", async () => {
    // The page goes back to being a draft: where it would be is nobody's business.
    await db.execute(
      sql`DELETE FROM public.site_exhibit_pages WHERE page_id = ${id(2)}::uuid AND live`,
    );
    await db.execute(sql`
      UPDATE public.site_page_parts
      SET draft = live, draft_based_on = live_version + 1, live = NULL, live_position = NULL,
          live_changed_by = NULL, live_changed_at = NULL, live_version = live_version + 1
      WHERE id = ${id(2)}::uuid`);
    for (const path of ["/depot", "/old-depot"]) {
      expect(await readPublicSiteRedirect(db, org, site, path)).toBeUndefined();
    }
    expect(await readPublicSiteRedirect(db, org, site, "/history/crews")).toBe("/rail/crews");
  });
});

describe("the log of what was published says which exhibit (T-207b, migration 1061)", () => {
  it("keeps what it had, and takes an exhibit only with its ID", async () => {
    const log = () =>
      db.rows(sql`
      SELECT action, parts, exhibit_id::text AS exhibit FROM public.site_design_publications
      ORDER BY occurred_at`);
    expect(await log()).toEqual([
      { action: "published", parts: ["pages", "menus"], exhibit: null },
    ]);
    const by = person as UserId;
    const event = { organizationId: org, siteId: site, actorId: by, exhibitId: id(50) };
    await insertExhibitPublication(db, { ...event, action: "unpublished" });
    expect(await log()).toContainEqual({
      action: "unpublished",
      parts: ["exhibit"],
      exhibit: id(50),
    });
    for (const [action, parts] of [
      ["published", "{exhibit}"],
      ["unpublished", "{pages}"],
    ]) {
      await expect(
        db.execute(sql`
          INSERT INTO public.site_design_publications
            (organization_id, id, actor_id, site_id, action, parts)
          VALUES (${org}::uuid, ${randomUUID()}::uuid, ${person}::uuid, ${site}::uuid, ${action},
                  ${parts}::text[])`),
      ).rejects.toThrow();
    }
  });
});
