// Places on the public sites and in Claude's tools (T-210): "Located in" on a
// place's page, a point that says when it is an estimate, a town that never
// stands in for a building, the dates and certainty fields, and the list of
// links to review. Every name is invented.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { newSiteId } from "@oculus/core";
import {
  grantPublicReaderRole,
  insertTemplateVersion,
  openDatabase,
  publicSearchDocument,
  sql,
  type Database,
  type Queryable,
} from "@oculus/db";
import type { FastifyInstance } from "fastify";
import { testServerUrl } from "../../db/src/test-database.fixtures.js";
import { FAKE_TEST_SECRET_KEY } from "../../db/src/second-factor.fixtures.js";
import { loadAdminFiles } from "./admin-files.js";
import { buildAdminServer } from "./admin-server.js";
import { ASSISTANT_TOOLS } from "./assistant-tools.js";
import {
  OBJECT_FIELDS,
  actorOf,
  makeAs,
  makeWorld,
  ok,
  publishAs,
  type World,
} from "./staff-api.fixtures.js";

const ADMIN = "http://localhost";
const PUBLIC = "http://127.0.0.1";
const OTHER_PUBLIC = "http://[::1]";
const BROWSER = "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8";

let w: World;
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

const get = (url: string) =>
  app.inject({
    method: "GET",
    url,
    headers: {
      host: "127.0.0.1",
      accept: BROWSER,
    },
  });

beforeAll(async () => {
  w = await makeWorld();
  readerRole = `oculus_t210_reader_${newSiteId().slice(0, 8)}`;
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
  dir = mkdtempSync(join(tmpdir(), "oculus-t210-"));
  writeFileSync(join(dir, "index.html"), "<!doctype html><title>Oculus admin</title>");
  mkdirSync(join(dir, "assets"));
  filesDir = mkdtempSync(join(tmpdir(), "oculus-t210-files-"));
  app = await buildAdminServer({
    db: w.db,
    publicDb: reader,
    env: {
      NODE_ENV: "development",
      OCULUS_ORIGINS: `${ADMIN},${PUBLIC},${OTHER_PUBLIC}`,
      OCULUS_ADMIN_ORIGIN: ADMIN,
      OCULUS_SECRET_KEY: FAKE_TEST_SECRET_KEY,
      OCULUS_PUBLIC_SITES: `${PUBLIC}=${w.a1},${OTHER_PUBLIC}=${w.a2}`,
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

const as = () => ({ organizationId: w.a, actor: actorOf(w.root) });
const TEMPLATE = "t-place";
const field = (key: string, kind: string, extra: object = {}) => ({
  key,
  label: key,
  kind,
  required: false,
  repeatable: false,
  visibility: "public",
  inherited: false,
  ...extra,
});

interface Point {
  id: string;
  lat: number;
  placeId?: string;
  approximate?: boolean;
}
async function points(): Promise<Map<string, Point>> {
  const [row] = await w.db.rows<{ p: Point[] }>(
    sql`SELECT public.public_record_points(${w.a}::uuid, ${w.a1}::uuid) AS p`,
  );
  return new Map((row?.p ?? []).map((p) => [p.id, p]));
}
async function place(title: string, lat: number | null, fields: object): Promise<string> {
  const id = await makeAs(w, w.a, w.a1, {
    kind: "place",
    title,
    templateKey: TEMPLATE,
    ...(lat === null ? {} : { coordinates: { lat, lng: -95.05 } }),
    fields,
  });
  await publishAs(w, w.a, id);
  return id;
}
async function photo(title: string, links: readonly [string, string][]): Promise<string> {
  const id = await makeAs(w, w.a, w.a1, {
    kind: "object",
    title,
    templateKey: "t-photo",
    fields: {
      rights: { uri: "https://creativecommons.org/publicdomain/zero/1.0/" },
      spatial: links.map(([, label]) => label),
      place_link: links.map(([recordId, label]) => ({ recordId, label })),
    },
  });
  await publishAs(w, w.a, id);
  return id;
}
async function tool(name: string, input: Record<string, unknown>): Promise<unknown> {
  const t = ASSISTANT_TOOLS.find((x) => x.name === name);
  if (t === undefined) throw new Error(name);
  const out = await t.run(w.service, as(), input);
  if (!out.ok) throw new Error(JSON.stringify(out));
  return out.value;
}

let town = "";
let street = "";
let cafe = "";
let mill = "";
let depot = "";

beforeAll(async () => {
  ok(
    await insertTemplateVersion(w.db, {
      key: TEMPLATE,
      organizationId: w.a,
      label: "Place",
      appliesTo: ["place"],
      fields: [
        field("description", "long_text"),
        field("variant_names", "text", { repeatable: true }),
        field("part_of", "record_link", { recordKinds: ["place"] }),
        field("location_certainty", "list", {
          options: ["exact", "approximate", "area"].map((value) => ({ value, label: value })),
        }),
        field("staff_notes", "long_text", { visibility: "staff" }),
      ],
    }),
  );
  ok(
    await insertTemplateVersion(w.db, {
      key: "t-photo",
      organizationId: w.a,
      label: "Photo",
      appliesTo: ["object"],
      fields: [
        ...OBJECT_FIELDS,
        field("spatial", "text", { repeatable: true }),
        field("place_link", "record_link", { repeatable: true, recordKinds: ["place"] }),
      ],
    }),
  );
  for (const [template, entries] of [
    [
      TEMPLATE,
      [
        { field: "description", term: "description" },
        { field: "part_of", term: "isPartOf" },
      ],
    ],
    [
      "t-photo",
      [
        { field: "rights", term: "rights" },
        { field: "spatial", term: "spatial" },
        { field: "place_link", term: "spatial" },
      ],
    ],
  ] as const) {
    ok(await w.service.saveDublinCoreMapping(as(), template, { entries }, { expectedVersion: 0 }));
  }
  town = await place("Inventedville, Texas", 29.46, { description: "A town." });
  const inTown = { part_of: { recordId: town, label: "Inventedville, Texas" } };
  street = await place("Long Street (Inventedville, Tex.)", 29.47, {
    ...inTown,
    location_certainty: "area",
  });
  cafe = await place("Fern's Cafe (Inventedville, Tex.)", 29.48, inTown);
  mill = await place("Rope Mill (Inventedville, Tex.)", 29.49, {
    ...inTown,
    location_certainty: "exact",
  });
  depot = await place("Invented Depot (Inventedville, Tex.)", null, inTown);
}, 60_000);

describe("a place's page (T-210a)", () => {
  it("says where the place is, never that it is in a collection", async () => {
    const body = (await get(`/records/${cafe}`)).body;
    expect(body).toMatch(/<dt>Located in<\/dt>\s*<dd>Inventedville, Texas<\/dd>/);
    expect(body).not.toContain("<dt>Collection</dt>");
  });

  it("keeps the larger place out of the collections a search offers", () => {
    const dc = { title: ["A cafe"], isPartOf: ["Inventedville, Texas"] };
    expect(publicSearchDocument(dc).collections).toEqual(["Inventedville, Texas"]);
    expect(publicSearchDocument(dc, { place: true }).collections).toEqual([]);
  });
});

describe("the place that stands in for a record's position (T-210b, T-210c)", () => {
  const named = (id: string): [string, string] => [id, `Place ${id}`];

  it("is a building before its town, whatever the order, and says it is an estimate", async () => {
    const id = await photo("A cafe photo", [named(town), named(street), named(cafe)]);
    expect((await points()).get(id)).toMatchObject({
      lat: 29.48,
      placeId: cafe,
      approximate: true,
    });
  });

  it("is an exact one first, and then says nothing more", async () => {
    const id = await photo("A mill photo", [named(cafe), named(mill)]);
    const point = (await points()).get(id);
    expect(point).toMatchObject({ lat: 29.49, placeId: mill });
    expect(point).not.toHaveProperty("approximate");
  });

  it("is never the town or a street, so the photo is left off the map", async () => {
    const onlyTown = await photo("A town photo", [named(town)]);
    const depotToo = await photo("A depot photo", [named(town), named(street), named(depot)]);
    const found = await points();
    expect(found.has(onlyTown)).toBe(false);
    expect(found.has(depotToo)).toBe(false);
  });

  it("marks the places on a page's own map the same way", async () => {
    const [row] = await w.db.rows<{ p: Point[] }>(sql`
      SELECT public.public_place_points(${w.a}::uuid, ${w.a1}::uuid,
                                        ${[cafe, mill]}::uuid[]) AS p`);
    const by = new Map((row?.p ?? []).map((p) => [p.id, p.approximate]));
    expect(by.get(cafe)).toBe(true);
    expect(by.get(mill)).toBeUndefined();
  });
});

describe("a photo's place, linked and written (T-210)", () => {
  it("is shown once when both say the same", async () => {
    const id = await photo("A labelled photo", [[cafe, "Fern's Cafe (Inventedville, Tex.)"]]);
    const main = /<main[\s\S]*<\/main>/.exec((await get(`/records/${id}`)).body)?.[0] ?? "";
    // Beside the picture and under About: one link each, not two.
    expect(main.match(/href="\/search\?place=[^"]*"/g)).toHaveLength(2);
    expect(main.match(/<dd>Fern&#39;s Cafe \(Inventedville, Tex\.\)<\/dd>/g)).toHaveLength(1);
  });
});

describe("the tools (T-210d, T-210e)", () => {
  it("lists each record's links and the places its words name", async () => {
    const missed = await photo("[Customers inside Fern's Cafe, 1949]", [
      [town, "Inventedville, Texas"],
    ]);
    const { records } = (await tool("list_place_links", { siteId: w.a1 })) as {
      records: {
        recordId: string;
        group: string;
        linked: { recordId: string; named: boolean; area: boolean }[];
        missing: { recordId: string }[];
      }[];
    };
    const row = records.find((r) => r.recordId === missed);
    expect(row?.group).toBe("unlinked");
    expect(row?.missing.map((p) => p.recordId)).toEqual([cafe]);
    expect(row?.linked).toEqual([
      { recordId: town, title: "Inventedville, Texas", named: true, area: true },
    ]);
    // Another organization's site gives nothing of it, and someone without the site is refused.
    expect(
      ((await tool("list_place_links", { siteId: w.b1 })) as { records: unknown[] }).records,
    ).toEqual([]);
    const refused = await w.service.listPlaceLinks(
      { organizationId: w.a, actor: actorOf(w.other) },
      { siteId: w.a1 },
    );
    expect(refused.ok).toBe(false);
  });

  it("adds the dates to a place template once, changing nothing public", async () => {
    const before = (await get(`/records/${cafe}`)).body;
    const plan = (await tool("plan_place_fields", { templateKey: TEMPLATE })) as {
      templateVersion: number;
      fieldsToAdd: string[];
      fieldsThere: string[];
    };
    expect(plan.fieldsThere).toEqual(["location_certainty"]);
    expect(plan.fieldsToAdd).toEqual([
      "opened",
      "closed",
      "standing",
      "moved",
      "move_notes",
      "date_source",
    ]);
    const input = { templateKey: TEMPLATE, templateVersion: plan.templateVersion };
    const added = (await tool("add_place_fields", input)) as { fieldsAdded: string[] };
    expect(added.fieldsAdded).toEqual(plan.fieldsToAdd);
    await expect(tool("add_place_fields", input)).rejects.toThrow("version_conflict");
    const read = ok(await w.service.readTemplate(as(), TEMPLATE));
    expect(read.template.fields.map((f) => f.key).slice(-3)).toEqual([
      "staff_notes",
      "move_notes",
      "date_source",
    ]);
    // A date is kept and checked, and on the place's own page (T-212).
    const now = ok(await w.service.readRecord(as(), cafe as never));
    ok(
      await w.service.updateRecord(
        as(),
        cafe as never,
        {
          ...now.record,
          fields: { ...now.record.fields, opened: "1922~", standing: "gone", moved: ["2019"] },
        },
        { expectedVersion: now.version },
      ),
    );
    const after = (await get(`/records/${cafe}`)).body;
    expect(before).not.toContain("1922");
    expect(after).toMatch(/<dt>Opened<\/dt>\s*<dd>[^<]*1922/);
    expect(after).not.toMatch(/move_notes|date_source/);
    await expect(tool("plan_place_fields", { templateKey: "t-photo" })).rejects.toThrow(
      "not_place_template",
    );
  });
});
