// What a visitor is told an item is (S-3600), on public hosts through the real
// admin server: the type it was catalogued as, on its page, its cards, search,
// embeds and the lists to narrow by, with "Physical object" only for one with
// no type of its own. What machines read keeps both. Every value is invented.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { newSiteId, type SiteId } from "@oculus/core";
import {
  facetChoices,
  facetsOfSite,
  grantPublicReaderRole,
  insertIdentifierType,
  insertTemplateVersion,
  openDatabase,
  publicTermCountsForStaff,
  sql,
  typesShown,
  writeOaiStamps,
  writePublicSearchDocuments,
  type Database,
  type Queryable,
} from "@oculus/db";
import { mapDocumentsOfSite } from "@oculus/db/on-demand";
import type { FastifyInstance } from "fastify";
import { testServerUrl } from "../../db/src/test-database.fixtures.js";
import { FAKE_TEST_SECRET_KEY } from "../../db/src/second-factor.fixtures.js";
import { loadAdminFiles } from "./admin-files.js";
import { buildAdminServer } from "./admin-server.js";
import { itemNoun } from "./public-item-parts.js";
import {
  INC,
  actorOf,
  field,
  makeAs,
  makeWorld,
  ok,
  publishAs,
  type World,
} from "./staff-api.fixtures.js";

const ADMIN = "http://localhost";
const HERE = "http://127.0.0.1";
const THERE = "http://127.0.0.1:8081";
const BROWSER = "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8";
const OBJECT = "http://purl.org/dc/dcmitype/PhysicalObject";
const BY_OBJECT = `type=${encodeURIComponent(OBJECT)}`;

let w: World;
let reader: Database;
let readerRole: string;
let app: FastifyInstance;
let dir: string;
const ids: Record<string, string> = {};

async function withRole(q: Queryable, statement: string, role: string): Promise<void> {
  await q.rows(sql`SELECT set_config('oculus_test.role', ${role}, true),
                          set_config('oculus_test.statement', ${statement}, true)`);
  await q.execute(sql`DO $$ BEGIN
    EXECUTE format(current_setting('oculus_test.statement'), current_setting('oculus_test.role'));
  END $$`);
}

const me = () => ({ organizationId: w.a, actor: actorOf(w.root) });
const get = async (url: string, host = HERE, accept = BROWSER): Promise<string> => {
  const r = await app.inject({
    method: "GET",
    url,
    headers: { host: new URL(host).host, accept },
  });
  expect(r.statusCode, `${url}: ${r.body.slice(0, 300)}`).toBe(200);
  return r.body;
};
/** The page's words, its tags and spaces gone. */
const words = (body: string) =>
  body
    .replace(/<(style|script)[\s\S]*?<\/\1>/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ");
/** The label on each card, by the record it links to. */
const labels = (body: string): Record<string, string> =>
  Object.fromEntries(
    Object.entries(ids).flatMap(([name, id]) => {
      const at = body.indexOf(`/records/${id}`);
      if (at === -1) return [];
      const label = /class="home-card-type">([^<]*)</.exec(body.slice(at));
      return [[name, label?.[1] ?? ""]];
    }),
  );

async function pass(site: SiteId, origin: string): Promise<void> {
  const counted = await publicTermCountsForStaff(w.db, w.a, site, {
    baseUrl: `${origin}/records/`,
    terms: ["subject"],
  });
  if (!counted.ok) throw new Error(JSON.stringify(counted.issues));
  await writeOaiStamps(w.db, w.a, site, counted.value.fingerprints);
  await writePublicSearchDocuments(w.db, w.a, site, counted.value.searchDocuments);
}

beforeAll(async () => {
  w = await makeWorld();
  readerRole = `oculus_s3600_reader_${newSiteId().slice(0, 8)}`;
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
  dir = mkdtempSync(join(tmpdir(), "oculus-s3600-"));
  for (const name of ["admin/assets", "files"]) mkdirSync(join(dir, name), { recursive: true });
  writeFileSync(join(dir, "admin", "index.html"), "<!doctype html><title>Oculus admin</title>");
  app = await buildAdminServer({
    db: w.db,
    publicDb: reader,
    env: {
      NODE_ENV: "development",
      OCULUS_ORIGINS: `${ADMIN},${HERE},${THERE}`,
      OCULUS_ADMIN_ORIGIN: ADMIN,
      OCULUS_SECRET_KEY: FAKE_TEST_SECRET_KEY,
      OCULUS_PUBLIC_SITES: `${HERE}=${w.a1},${THERE}=${w.a2}`,
      OCULUS_FILES_DIR: join(dir, "files"),
      OCULUS_PUBLIC_LOOK_CACHE_MS: "0",
    },
    adminFiles: loadAdminFiles(join(dir, "admin")),
    log: () => undefined,
  });
  ok(
    await insertTemplateVersion(w.db, {
      key: "t-typed",
      organizationId: w.a,
      label: "Typed",
      appliesTo: ["object"],
      fields: [
        field("rights", "rights"),
        field("resource_type", "text", { repeatable: true }),
        field("paper", "text"),
      ],
    }),
  );
  ok(
    await w.db.transaction((q) =>
      insertIdentifierType(q, {
        organizationId: w.a,
        key: "accession_number",
        label: "Accession number",
        uniqueness: "all_time",
      }),
    ),
  );
  const entries = [
    { field: "rights", term: "rights" },
    { field: "resource_type", term: "type" },
    { field: "paper", term: "publisher" },
  ];
  ok(await w.service.saveDublinCoreMapping(me(), "t-typed", { entries }, { expectedVersion: 0 }));
  // The embed pages are on, at both sites.
  for (const site of [w.a1, w.a2]) {
    const settings = {
      indexing: "allow",
      description: "",
      embedOrigins: ["https://embed.example"],
    } as const;
    ok(await w.service.saveSiteSearch(me(), site, settings, { expectedVersion: 0 }));
  }
  const make = async (name: string, types: string[]) => {
    const id = await makeAs(w, w.a, w.a1, {
      kind: "object",
      title: `Invented ${name}`,
      templateKey: "t-typed",
      fields: {
        rights: { uri: INC },
        paper: "Invented Press",
        ...(types.length === 0 ? {} : { resource_type: types }),
      },
    });
    await publishAs(w, w.a, id);
    ids[name] = id;
  };
  await make("clipping", ["Newspaper clippings"]);
  await make("print", ["Photographic prints", "Portraits"]);
  await make("plough", []);
  ok(await w.service.showOnSite(me(), ids.clipping as never, { siteId: w.a2 }));
  await pass(w.a1, HERE);
  await pass(w.a2, THERE);
}, 180_000);

afterAll(async () => {
  await app.close();
  rmSync(dir, { recursive: true, force: true });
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

const EXPECTED = {
  clipping: "Newspaper clippings",
  print: "Photographic prints",
  plough: "Physical object",
};
const lower = (found: Record<string, string>) =>
  Object.fromEntries(Object.entries(found).map(([k, v]) => [k, v.toLowerCase()]));
const expected = lower(EXPECTED);

describe("an item's type, as a visitor reads it (S-3600)", () => {
  it("is the first it was catalogued as, and the general one only when it has none", () => {
    expect(typesShown([OBJECT, "Newspaper clippings"])).toEqual(["Newspaper clippings"]);
    expect(typesShown([OBJECT, "A", "B"])).toEqual(["A", "B"]);
    expect(typesShown([OBJECT, " "])).toEqual([OBJECT, " "]);
    expect(typesShown([OBJECT])).toEqual([OBJECT]);
    expect(typesShown([])).toEqual([]);
    // A collection's and a scan's are as they were: only objects had it wrong.
    const collection = ["http://purl.org/dc/dcmitype/Collection", "Letters"];
    expect(typesShown(collection)).toEqual(collection);
  });

  it("is above the title, in About, the citations and Technical details", async () => {
    for (const [name, label] of Object.entries(EXPECTED)) {
      const body = await get(`/records/${ids[name] ?? ""}?tab=details`);
      expect(body).toContain(`<p class="item-kind">${label}</p>`);
      if (name !== "plough") expect(words(body)).not.toMatch(/physical object/i);
    }
    const clipping = words(await get(`/records/${ids.clipping ?? ""}`));
    expect(clipping).toContain("About this newspaper clipping");
    expect(clipping).toContain("[Newspaper clipping]");
    expect(clipping).not.toContain("[Object]");
    const print = words(await get(`/records/${ids.print ?? ""}`));
    expect(print).toContain("About this photographic print");
    expect(print).toContain("Portraits");
    const plough = words(await get(`/records/${ids.plough ?? ""}`));
    expect(plough).toContain("About this object");
    expect(plough).toContain("[Object]");
  });

  it("is on the cards of the home page and Browse, in Search and in embeds", async () => {
    expect(lower(labels(await get("/")))).toEqual(expected);
    for (const url of ["/browse", "/search?q=invented", "/search?q=invented&view=research"]) {
      const body = words(await get(url));
      expect(body, url).toContain("Newspaper clippings");
      expect(body, url).toContain("Photographic prints");
    }
    expect(lower(labels(await get("/embed/browse")))).toEqual(expected);
    expect(lower(labels(await get("/embed/search?q=invented")))).toEqual(expected);
    for (const [name, label] of Object.entries(EXPECTED)) {
      expect(await get(`/embed/records/${ids[name] ?? ""}`)).toContain(
        `<p class="home-card-type">${label}</p>`,
      );
    }
  });

  it("is the same for an item shown on another site", async () => {
    const id = ids.clipping ?? "";
    const body = await get(`/records/${id}?tab=details`, THERE);
    expect(body).toContain('<p class="item-kind">Newspaper clippings</p>');
    expect(words(body)).not.toMatch(/physical object/i);
    for (const url of ["/", "/browse", "/search?q=invented", "/embed/browse"]) {
      const list = words(await get(url, THERE));
      expect(list, url).toContain("Newspaper clippings");
      expect(list, url).not.toMatch(/physical object/i);
    }
  });

  it("is what the Type filters count, each record under its own types only", async () => {
    const counts = [
      { value: OBJECT, count: 1 },
      { value: "Newspaper clippings", count: 1 },
      { value: "Photographic prints", count: 1 },
      { value: "Portraits", count: 1 },
    ];
    const sorted = (found: readonly { value: string; count: number }[]) =>
      [...found].sort((a, b) => (a.value < b.value ? -1 : 1));
    const want = sorted(counts);
    expect(sorted((await facetsOfSite(w.db, w.a, w.a1)).types)).toEqual(want);
    expect(sorted(await facetChoices(w.db, w.a, w.a1, "types", ""))).toEqual(want);
    expect(words(await get("/browse"))).toMatch(/Physical Object \(1\)/);
    // On the other site nothing is left under it, so it isn't offered.
    expect((await facetsOfSite(w.db, w.a, w.a2)).types).toEqual([
      { value: "Newspaper clippings", count: 1 },
    ]);
    expect(await facetChoices(w.db, w.a, w.a2, "types", "physical")).toEqual([]);
    expect(await get("/browse", THERE)).not.toContain(BY_OBJECT);
    expect(await get("/search?q=invented&view=research", THERE)).not.toContain(BY_OBJECT);
  });

  it("is what a map of records filters by", async () => {
    const found = await mapDocumentsOfSite(w.db, w.a, w.a1, Object.values(ids));
    expect([...found.values()].map((d) => d.type).sort()).toEqual(
      ["Newspaper clippings", "Photographic prints", OBJECT].sort(),
    );
  });

  it("leaves an old link that narrows by Physical object finding what it found", async () => {
    for (const url of [`/browse?${BY_OBJECT}`, `/search?q=invented&${BY_OBJECT}`]) {
      const body = await get(url);
      for (const id of Object.values(ids)) expect(body, url).toContain(`/records/${id}`);
    }
    const there = await get(`/search?q=invented&${BY_OBJECT}`, THERE);
    expect(there).toContain(`/records/${ids.clipping ?? ""}`);
    // Still chosen in the advanced search, which no longer lists it there.
    expect(there).toMatch(new RegExp(`<option\\s+value="${OBJECT}"\\s+selected`));
  });

  it("leaves what machines read as it was, both types in it", async () => {
    const id = ids.clipping ?? "";
    const { dublinCore, jsonLd } = JSON.parse(
      await get(`/records/${id}`, HERE, "application/json"),
    ) as Record<"dublinCore" | "jsonLd", Record<string, unknown>>;
    expect(dublinCore.type).toEqual([OBJECT, "Newspaper clippings"]);
    expect(jsonLd["@type"]).toBe("dcmitype:PhysicalObject");
    expect(jsonLd["dcterms:type"]).toBe("Newspaper clippings");
    const mods = await get(`/records/${id}/mods`, HERE, "application/xml");
    expect(mods).toContain("Newspaper clippings");
    const stored = await w.db.rows<{ types: string[] }>(sql`
      SELECT types FROM public.public_search_documents
      WHERE site_id = ${w.a1}::uuid AND record_id = ${id}::uuid`);
    expect(stored[0]?.types).toEqual([OBJECT, "Newspaper clippings"]);
  });
});

describe("one item's word for its type", () => {
  it("is in the singular, as a sentence about one item needs", () => {
    for (const [type, noun] of [
      ["Newspaper clippings", "newspaper clipping"],
      ["Photographs", "photograph"],
      ["Diaries", "diary"],
      ["Maps (documents)", "map"],
      ["Sketches", "sketch"],
      ["Theses", "thesis"],
      ["Dress", "dress"],
      ["Series", "series"],
      ["Correspondence", "correspondence"],
      ["letter", "letter"],
    ] as const) {
      expect(itemNoun({ type: [OBJECT, type] }), type).toBe(noun);
    }
    // Another language's plurals aren't English ones.
    expect(itemNoun({ type: [OBJECT, "Papeles"] }, "es")).toBe("papeles");
  });
});
