// Browse's filters (S-1060) on a public host, through the real admin server:
// what they offer, count and list, and that no value or count of a record
// that isn't public now is ever told, whatever the last background pass left
// behind; the addresses the front may keep a copy of; and the address of
// each. Every value here is invented.
import { browseFilters } from "./public-browse-filters.js";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { newSiteId, type RecordId } from "@oculus/core";
import {
  grantPublicReaderRole,
  grantWriterRole,
  insertIdentifierType,
  insertTemplateVersion,
  openDatabase,
  publicTermCountsForStaff,
  sql,
  writeOaiStamps,
  writePublicSearchDocuments,
  type Database,
  type Queryable,
} from "@oculus/db";
import { BROWSE_VALUES_SHOWN, browseFiltered } from "@oculus/db/browse-filters";
import type { FastifyInstance } from "fastify";
import { testServerUrl } from "../../db/src/test-database.fixtures.js";
import { FAKE_TEST_SECRET_KEY } from "../../db/src/second-factor.fixtures.js";
import { loadAdminFiles } from "./admin-files.js";
import { buildAdminServer } from "./admin-server.js";
import { askedFilters, browseHref } from "./public-browse-filters.js";
import { PublicSubjects } from "./public-subjects.js";
import {
  INC,
  actorOf,
  atLocalHour,
  field,
  makeAs,
  makeWorld,
  ok,
  publishAs,
  type World,
} from "./staff-api.fixtures.js";
import { PAGE_COPY_HEADER, pageCopyKind } from "./static-cache.js";

const ADMIN = "http://localhost";
const PUBLIC = "http://127.0.0.1";
const BROWSER = "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8";
const OBJECT = "http://purl.org/dc/dcmitype/PhysicalObject";

let w: World;
let reader: Database;
let readerRole: string;
/** The server's own connection to the lists, with only the rights it has on a host. */
let staff: Database;
let staffRole: string;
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

const get = (url: string) =>
  app.inject({ method: "GET", url, headers: { host: "127.0.0.1", accept: BROWSER } });
const cards = (body: string) =>
  [...body.matchAll(/href="\/records\/([0-9a-f-]{36})"/g)].map((m) => m[1]);
/** Each filter as offered: `{ Subject: ["Boats 2", …] }`. */
const offered = (body: string): Record<string, string[]> =>
  Object.fromEntries(
    [...body.matchAll(/<summary>([^<]*)<\/summary>([\s\S]*?)<\/details>/g)].map((m) => [
      m[1] ?? "",
      [
        ...(m[2] ?? "").matchAll(
          /<a\s+href="\/browse[^"]*"[^>]*>([^<]*)<\/a\s*>\s*<span class="muted">\(([^)]*)\)/g,
        ),
      ].map((v) => `${v[1] ?? ""} ${v[2] ?? ""}`),
    ]),
  );

const me = () => ({ organizationId: w.a, actor: actorOf(w.root) });
const photo = (title: string, subjects: string[], made: string, more = {}) => ({
  kind: "object",
  title,
  templateKey: "t-photo",
  fields: { rights: { uri: INC }, subjects, made, private: "Secret staff words", ...more },
});
const make = async (name: string, draft: Record<string, unknown>, publish = true, site = w.a1) => {
  const id = await makeAs(w, w.a, site, draft);
  if (publish) await publishAs(w, w.a, id);
  return (ids[name] = id);
};
/** What the background pass writes, from what is public now. */
async function pass(): Promise<void> {
  const counted = await publicTermCountsForStaff(w.db, w.a, w.a1, {
    baseUrl: `${PUBLIC}/records/`,
    terms: ["subject"],
  });
  if (!counted.ok) throw new Error(JSON.stringify(counted.issues));
  await writeOaiStamps(w.db, w.a, w.a1, counted.value.fingerprints);
  await writePublicSearchDocuments(w.db, w.a, w.a1, counted.value.searchDocuments);
}

beforeAll(async () => {
  w = await makeWorld();
  // Not in the day's last hour, whenever this runs: a copy is never kept past its day (S-1330).
  await atLocalHour(w.db, w.a, 9);
  readerRole = `oculus_s1060_reader_${newSiteId().slice(0, 8)}`;
  staffRole = `oculus_s1060_staff_${newSiteId().slice(0, 8)}`;
  const server = openDatabase(testServerUrl(), { max: 1 });
  try {
    for (const role of [readerRole, staffRole]) {
      await server.transaction((q) => withRole(q, "CREATE ROLE %I LOGIN", role));
    }
  } finally {
    await server.close();
  }
  await w.db.transaction((q) => grantPublicReaderRole(q, readerRole));
  const url = new URL(w.testDb.url);
  url.username = readerRole;
  reader = openDatabase(url.toString(), { max: 2 });
  await w.db.transaction((q) => grantWriterRole(q, staffRole));
  url.username = staffRole;
  staff = openDatabase(url.toString(), { max: 2 });
  dir = mkdtempSync(join(tmpdir(), "oculus-s1060-"));
  for (const name of ["admin/assets", "files", "web"])
    mkdirSync(join(dir, name), { recursive: true });
  writeFileSync(join(dir, "admin", "index.html"), "<!doctype html><title>Oculus admin</title>");
  app = await buildAdminServer({
    db: w.db,
    publicDb: reader,
    env: {
      NODE_ENV: "development",
      OCULUS_ORIGINS: `${ADMIN},${PUBLIC}`,
      OCULUS_ADMIN_ORIGIN: ADMIN,
      OCULUS_SECRET_KEY: FAKE_TEST_SECRET_KEY,
      OCULUS_PUBLIC_SITES: `${PUBLIC}=${w.a1}`,
      OCULUS_FILES_DIR: join(dir, "files"),
      OCULUS_WEB_DIR: join(dir, "web"),
      OCULUS_PUBLIC_LOOK_CACHE_MS: "0",
    },
    adminFiles: loadAdminFiles(join(dir, "admin")),
    log: () => undefined,
  });
  ok(
    await insertTemplateVersion(w.db, {
      key: "t-photo",
      organizationId: w.a,
      label: "Photo",
      appliesTo: ["object"],
      fields: [
        field("rights", "rights"),
        field("subjects", "text", { repeatable: true }),
        field("made", "text"),
        field("private", "text", { visibility: "staff" }),
      ],
    }),
  );
  ok(
    await insertTemplateVersion(w.db, {
      key: "t-agent",
      organizationId: w.a,
      label: "Agent",
      appliesTo: ["agent"],
      fields: [field("rights", "rights")],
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
    { field: "subjects", term: "subject" },
    { field: "made", term: "date" },
  ];
  ok(await w.service.saveDublinCoreMapping(me(), "t-photo", { entries }, { expectedVersion: 0 }));
  for (const template of ["t-unit", "t-asset"]) {
    ok(
      await w.service.saveDublinCoreMapping(
        me(),
        template,
        { entries: entries.slice(0, 1) },
        { expectedVersion: 0 },
      ),
    );
  }
  await make("lantern", photo("An invented lantern", ["Boats & <b>", "Lamps"], "1952"));
  await make("chair", photo("An invented chair", ["Boats & <b>"], "1961"));
  await make("fonds", {
    kind: "archival_unit",
    level: "fonds",
    title: "Invented family papers",
    templateKey: "t-unit",
    fields: { rights: { uri: INC } },
  });
  // A scan is on its item's page, never a card or a count of its own.
  await make("scan", {
    kind: "digital_asset",
    title: "Invented scan of the lantern",
    mediaType: "image/jpeg",
    represents: ids.lantern,
    templateKey: "t-asset",
    fields: { rights: { uri: INC } },
  });
  for (let i = 0; i < 25; i++) {
    await make(`brick${String(i)}`, photo(`An invented brick ${String(i)}`, ["Bricks"], "1974"));
  }
  await pass();
}, 180_000);

afterAll(async () => {
  await app.close();
  rmSync(dir, { recursive: true, force: true });
  await reader.close();
  await staff.close();
  await w.db.close();
  await w.testDb.drop();
  const server = openDatabase(testServerUrl(), { max: 1 });
  try {
    for (const role of [readerRole, staffRole]) {
      await server.transaction((q) => withRole(q, "DROP ROLE IF EXISTS %I", role));
    }
  } finally {
    await server.close();
  }
});

describe("Browse's filters (S-1060)", () => {
  it("offers each type, decade and subject with its count, above the list, without a script", async () => {
    const r = await get("/browse");
    expect(r.statusCode, r.body).toBe(200);
    const all = offered(r.body);
    expect(all.Decade).toEqual(["1950s 1", "1960s 1", "1970s 25"]);
    expect(all.Subject).toEqual(["Bricks 25", "Boats &amp; &lt;b&gt; 2", "Lamps 1"]);
    // Every object; the scan isn't counted, nor the papers, a collection (S-2930).
    expect(all.Type?.[0]).toBe("Physical Object 27");
    expect(all.Type).toHaveLength(1);
    expect(r.body.indexOf('class="browse-filters"')).toBeLessThan(
      r.body.indexOf('class="home-cards"'),
    );
    // Its one script only suggests subjects in the box (S-2103): the lists are plain links.
    expect(r.body.match(/<script/gi)).toHaveLength(1);
    expect(r.body).toContain('<script src="/site/search.js');
    expect(r.headers["content-security-policy"]).toContain("script-src 'self'");
    expect(r.body).toContain('<a href="/subjects">All subjects</a>');
    // The people and places pages have none, and don't narrow.
    for (const page of ["/people", "/places"]) {
      const other = await get(`${page}?type=x`);
      expect(other.statusCode).toBe(200);
      expect(other.body).not.toContain("browse-filters");
    }
  });

  it("lists what has the value, says so, and leads back", async () => {
    const boats = `/browse?subject=${encodeURIComponent("Boats & <b>")}`;
    const r = await get(boats);
    expect(r.statusCode, r.body).toBe(200);
    expect(cards(r.body).sort()).toEqual([ids.lantern, ids.chair].sort());
    expect(r.body).toContain("2 records");
    expect(r.body).toContain("<title>Browse · Subject: Boats &amp; &lt;b&gt;");
    expect(r.body).toMatch(
      /<a\s+href="\/browse"\s+aria-label="Remove Subject: Boats &amp; &lt;b&gt;"/,
    );
    expect(r.body).not.toContain("<b>");
    // Another subject can be picked instead: counted as if none were chosen.
    expect(offered(r.body).Subject).toEqual(["Bricks 25", "Boats &amp; &lt;b&gt; 2", "Lamps 1"]);
    expect(offered(r.body).Decade).toEqual(["1950s 1", "1960s 1"]);
    expect(r.body).toMatch(/aria-current="true"\s*>Boats &amp; &lt;b&gt;</);

    const both = await get(`/browse?type=${encodeURIComponent(OBJECT)}&decade=1950`);
    expect(cards(both.body)).toEqual([ids.lantern]);
    expect(both.body).toContain('href="/browse?decade=1950"');
    expect(both.body).toContain(`href="/browse?type=${encodeURIComponent(OBJECT)}"`);
    expect(both.body).toContain("Clear all");
    // An empty value, as a form might send, is no filter.
    expect(cards((await get("/browse?type=&decade=1960&subject=")).body)).toEqual([ids.chair]);
  });

  it("shows a long list's first six, the rest under one line, and every decade (S-2103)", () => {
    const some = (n: number, start: string) =>
      Array.from({ length: n }, (_, i) => ({ value: `${start} ${String(i + 1)}`, count: 50 - i }));
    const drawn = (types: number) =>
      String(
        browseFilters(
          { decade: 1950 },
          {
            ids: [],
            total: 9,
            types: some(types, "Kind"),
            decades: Array.from({ length: 19 }, (_, i) => ({
              value: String(1840 + i * 10),
              count: 1,
            })),
            subjects: some(30, "Topic <i>"),
          },
        ),
      );
    const body = drawn(10);
    const types = body.slice(body.indexOf(">Type<"), body.indexOf(">Decade<"));
    const fold = types.indexOf('<details class="facet-more">');
    expect(types.slice(0, fold).match(/>Kind \d+</g)).toHaveLength(6);
    expect(types.slice(fold).match(/>Kind \d+</g)).toHaveLength(4);
    expect(types).toContain("<summary>Show 4 more</summary>");
    // One more than the first six is shown, not folded.
    expect(drawn(7).split(">Decade<")[0]).not.toContain("facet-more");
    const decades = body.slice(body.indexOf(">Decade<"), body.indexOf(">Subject<"));
    expect(decades).toContain("facet-decades");
    expect(decades.match(/<li>/g)).toHaveLength(19);
    expect(decades).not.toContain("facet-more");
    const subjects = body.slice(body.indexOf(">Subject<"));
    expect(subjects).toContain("<summary>Show 24 more</summary>");
    expect(subjects).not.toContain("<i>");
    // A subject typed goes to Search with what is chosen here.
    expect(subjects).toMatch(/<form class="browse-subject" action="\/search" method="get"/);
    expect(subjects).toContain('<input type="hidden" name="decade" value="1950" />');
  });

  it("finds a subject typed in the box, whatever its case, with the decade kept (S-2103)", async () => {
    const r = await get("/search?decade=1950&subject=lamps");
    expect(r.statusCode).toBe(200);
    expect(r.body).toContain("An invented lantern");
    expect(r.body).not.toContain("An invented brick");
  });

  it("keeps the filter from page to page", async () => {
    const first = await get("/browse?subject=Bricks");
    expect(cards(first.body)).toHaveLength(24);
    expect(first.body).toContain('href="/browse?subject=Bricks&amp;page=2" rel="next"');
    const second = await get("/browse?subject=Bricks&page=2");
    expect(cards(second.body)).toHaveLength(1);
    expect(second.body).toContain('href="/browse?subject=Bricks" rel="prev"');
    expect(second.body).toContain("Subject: Bricks, page 2");
    expect(new Set([...cards(first.body), ...cards(second.body)]).size).toBe(25);
    expect((await get("/browse?subject=Bricks&page=3")).statusCode).toBe(404);
  });

  it("says nothing matches, whatever was typed, and refuses an address no page of ours makes", async () => {
    const typed = await get(`/browse?subject=${encodeURIComponent('"><script>x</script>')}`);
    expect(typed.statusCode).toBe(404);
    expect(typed.body).toContain("Nothing matches these limits");
    expect(typed.body).not.toMatch(/<script/i);
    expect(typed.body).toContain('href="/browse"');
    for (const bad of [
      "decade=1955",
      "decade=01950",
      "decade=x",
      "type=a&type=b",
      "subject=%01",
      `subject=${"a".repeat(201)}`,
    ]) {
      const r = await get(`/browse?${bad}`);
      expect(r.statusCode, bad).toBe(404);
      expect(r.body, bad).not.toContain("Nothing matches");
    }
  });

  describe("never tells of a record that isn't public", () => {
    const hidden: string[] = [];

    beforeAll(async () => {
      const secret = (name: string) =>
        photo(`Secret ${name}`, [`Secret ${name}`, "Lamps"], "1880", { made: "1880" });
      await make("draft", secret("draft"), false);
      await make("withdrawn", secret("withdrawn"));
      await make("held", secret("held"));
      await make("closed", secret("closed"));
      await make("marked", secret("marked"));
      await make("elsewhere", secret("elsewhere"), true, w.a2);
      await make("reviewed", secret("reviewed"), false);
      hidden.push(...["draft", "withdrawn", "held", "closed", "marked", "elsewhere", "reviewed"]);
      ok(await w.service.withdraw(me(), ids.withdrawn as never, { expectedVersion: 2 }));
      ok(await w.service.submitForReview(me(), ids.reviewed as RecordId, { expectedVersion: 1 }));
      const agent = await makeAs(w, w.a, w.a1, {
        kind: "agent",
        agentType: "family",
        title: "The invented Quarrington family",
        templateKey: "t-agent",
        fields: {},
      });
      // Its deed isn't signed: still stored as published until the nightly pass.
      ok(
        await w.service.createAccession(me(), {
          number: { type: "accession_number", value: "2026.1" },
          sourceAgent: { recordId: agent, label: "The invented Quarrington family" },
          receivedOn: "2026-03-14",
          method: "gift",
          materials: "Invented letters.",
          deedStatus: "missing",
          records: [{ recordId: ids.held, label: "Invented" }],
        }),
      );
      const [protocol] = ok(
        await w.service.saveCulturalProtocol(me(), w.a1, null, {
          name: "Invented and closed",
          access: "group",
        }),
      );
      ok(
        await w.service.setRecordProtocol(me(), ids.closed as RecordId, {
          protocolId: protocol?.id ?? "",
        }),
      );
      await w.db.execute(sql`
        INSERT INTO public.record_nagpra_marks (organization_id, record_id, category, set_by)
        VALUES (${w.a}::uuid, ${ids.marked ?? ""}::uuid, 'undetermined', ${w.root}::uuid)`);
      // The worst a late or broken pass could leave: every one of them still in its tables.
      for (const name of hidden) {
        await w.db.execute(sql`
          INSERT INTO public.public_search_documents
            (organization_id, site_id, record_id, document, types, subjects, decades)
          VALUES (${w.a}::uuid, ${w.a1}::uuid, ${ids[name] ?? ""}::uuid, 'secret'::tsvector,
                  ${["Secret type"]}::text[], ${[`Secret ${name}`, "Lamps"]}::text[],
                  ARRAY[1880])
          ON CONFLICT (organization_id, site_id, record_id) DO UPDATE SET subjects = EXCLUDED.subjects`);
        await w.db.execute(sql`
          INSERT INTO public.oai_datestamps
            (organization_id, site_id, record_id, fingerprint, stamp, deleted)
          VALUES (${w.a}::uuid, ${w.a1}::uuid, ${ids[name] ?? ""}::uuid, repeat('a', 64),
                  date_trunc('milliseconds', clock_timestamp()), false)
          ON CONFLICT (organization_id, site_id, record_id) DO UPDATE SET deleted = false`);
      }
    }, 120_000);

    it("in what it offers, its counts, its lists or its pages", async () => {
      const pages = [
        "/browse",
        "/browse?subject=Lamps",
        "/browse?decade=1950",
        `/browse?type=${encodeURIComponent(OBJECT)}`,
        `/browse?type=${encodeURIComponent(OBJECT)}&page=2`,
        "/browse?subject=Bricks&page=2",
      ];
      for (const url of pages) {
        const r = await get(url);
        expect(r.statusCode, url).toBe(200);
        // A public record's random id can hold "1880"; the hidden records' ids are looked for below.
        const words = r.body.replace(/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/gi, "");
        expect(words, url).not.toMatch(/secret|1880/i);
        for (const name of hidden) expect(r.body, `${url} ${name}`).not.toContain(ids[name]);
      }
      const all = offered((await get("/browse")).body);
      expect(all.Decade).toEqual(["1950s 1", "1960s 1", "1970s 25"]);
      expect(all.Subject).toEqual(["Bricks 25", "Boats &amp; &lt;b&gt; 2", "Lamps 1"]);
      expect(all.Type?.[0]).toBe("Physical Object 27");
      expect((await get("/browse?subject=Lamps")).body).toContain("1 record");
    });

    it("by answering for its values differently than for any made-up one", async () => {
      const answer = async (subject: string) => {
        const r = await get(`/browse?subject=${encodeURIComponent(subject)}`);
        return [
          r.statusCode,
          r.body.replaceAll(subject, "…").replaceAll(encodeURIComponent(subject), "…"),
        ];
      };
      const nothing = await answer("Never a subject");
      expect(nothing[0]).toBe(404);
      for (const name of hidden) expect(await answer(`Secret ${name}`), name).toEqual(nothing);
      expect(await answer("Secret staff words")).toEqual(nothing);
      const [decade, never] = [await get("/browse?decade=1880"), await get("/browse?decade=1870")];
      expect(decade.body.replaceAll("1880", "…")).toBe(never.body.replaceAll("1870", "…"));
    });

    it("agrees with the database's own rule and the public reader on every record", async () => {
      const found = await browseFiltered(staff, w.a, w.a1, { type: OBJECT }, { limit: 100 });
      const rule = await w.db.rows<{ id: string }>(sql`
        SELECT r.id::text AS id FROM public.records r
        WHERE r.organization_id = ${w.a}::uuid AND r.kind = 'object'
          AND public.record_public_on_site(r, ${w.a1}::uuid) AND r.id <> ${ids.held ?? ""}::uuid`);
      expect([...found.ids].sort()).toEqual(rule.map((r) => r.id).sort());
      expect(found.total).toBe(27);
      for (const id of [...found.ids, ...hidden.map((name) => ids[name] ?? "")]) {
        const shown = (await get(`/records/${id}`)).statusCode === 200;
        expect(shown, id).toBe(found.ids.includes(id));
      }
    });

    it("counts one shown on the site from another, only while it is", async () => {
      const as = me();
      ok(await w.service.showOnSite(as, ids.elsewhere as RecordId, { siteId: w.a1 }));
      const r = await get("/browse?subject=Secret%20elsewhere");
      expect(cards(r.body)).toEqual([ids.elsewhere]);
      ok(await w.service.withdraw(as, ids.elsewhere as RecordId, { expectedVersion: 2 }));
      expect((await get("/browse?subject=Secret%20elsewhere")).statusCode).toBe(404);
    });
  });

  it("doesn't list a record under a subject it no longer has", async () => {
    const draft = photo("An invented lantern", ["Boats & <b>"], "1952");
    ok(
      await w.service.updateRecord(me(), ids.lantern as RecordId, draft as never, {
        expectedVersion: 2,
      }),
    );
    // The pass hasn't run, so its tables still say it has.
    const r = await get("/browse?subject=Lamps");
    expect(cards(r.body)).not.toContain(ids.lantern);
    expect(offered(r.body)).toEqual({});
    expect(r.statusCode).toBe(404);
  });

  it("shows Browse without its filters when they can't be read, and lets no copy be kept", async () => {
    await w.db.execute(
      sql`ALTER TABLE public.public_search_documents RENAME COLUMN subjects TO gone`,
    );
    try {
      const r = await get("/browse");
      expect(r.statusCode).toBe(200);
      expect(cards(r.body).length).toBeGreaterThan(0);
      expect(r.body).not.toContain("browse-filters");
      expect(r.headers[PAGE_COPY_HEADER]).toBeUndefined();
      expect((await get("/browse?decade=1950")).statusCode).toBe(503);
    } finally {
      await w.db.execute(
        sql`ALTER TABLE public.public_search_documents RENAME COLUMN gone TO subjects`,
      );
    }
  });
});

describe("the copies the front keeps of a filtered Browse (S-1060, S-1004)", () => {
  it("are of one filter in its own spelling, never of a mix or another page's", () => {
    const type = encodeURIComponent(OBJECT);
    for (const url of [
      `/browse?type=${type}`,
      "/browse?decade=1950",
      "/browse?subject=Lamps&page=12",
      `/browse?subject=${encodeURIComponent("Señales & <b>")}`,
    ]) {
      expect(pageCopyKind(url, true), url).toEqual({ kind: "list" });
      expect(pageCopyKind(url, false), url).toBeUndefined();
    }
    for (const url of [
      "/browse?type=a&decade=1950",
      "/browse?subject=",
      "/browse?subject=%4camps",
      "/browse?subject=%4Camps",
      "/browse?subject=%C3",
      "/browse?subject=a%c3%b1",
      "/browse?subject=a+b",
      "/browse?subject=Lamps&page=1",
      "/browse?subject=Lamps&page=0",
      "/browse?subject=Lamps&x=1",
      "/people?type=a",
      "/search?subject=Lamps",
    ]) {
      expect(pageCopyKind(url, true), url).toBeUndefined();
    }
  });

  it("are marked only where records are listed, and count as no visit of their own", async () => {
    const later = Date.now;
    // The failed read of the test above keeps every copy back for a minute.
    Date.now = () => later() + 61_000;
    try {
      const note = async (url: string) => (await get(url)).headers[PAGE_COPY_HEADER];
      expect(JSON.parse(String(await note("/browse")))).toMatchObject({
        visit: { subject: "/browse" },
      });
      expect(JSON.parse(String(await note("/browse?subject=Bricks")))).toEqual({ seconds: 3600 });
      expect(await note("/browse?subject=Never%20a%20subject")).toBeUndefined();
      expect(await note("/browse?subject=Bricks&decade=1970")).toBeUndefined();
      expect(await note("/browse?decade=1970&subject=Bricks")).toBeUndefined();
    } finally {
      Date.now = later;
    }
  });

  it("go when a pass changes what the lists are drawn from, and not otherwise", async () => {
    let cleared = 0;
    const subjects = new PublicSubjects({
      db: w.db,
      sites: [{ origin: PUBLIC, organizationId: w.a, siteId: w.a1 }],
      oaiStamps: true,
      searchIndex: true,
      minGapMs: 0,
      onListsChanged: () => {
        cleared += 1;
      },
    });
    await subjects.check();
    expect(cleared).toBe(1);
    // The hidden records' rows are gone, and the lantern's old subject with them.
    expect(offered((await get("/browse")).body).Subject).toEqual([
      "Bricks 25",
      "Boats &amp; &lt;b&gt; 2",
    ]);
    const again = new PublicSubjects({
      db: w.db,
      sites: [{ origin: PUBLIC, organizationId: w.a, siteId: w.a1 }],
      oaiStamps: true,
      searchIndex: true,
      minGapMs: 0,
      onListsChanged: () => {
        cleared += 1;
      },
    });
    await again.check();
    expect(cleared).toBe(1);
    await Promise.all([subjects.stop(), again.stop()]);
  });
});

describe("a filter's address", () => {
  it("is always spelled one way, and reads back as it was", () => {
    const filters = { subject: "Señales & <b>", decade: 1950, type: OBJECT };
    const href = browseHref(filters, 3);
    expect(href).toBe(
      `/browse?type=${encodeURIComponent(OBJECT)}&decade=1950&subject=${encodeURIComponent("Señales & <b>")}&page=3`,
    );
    const query = Object.fromEntries(new URLSearchParams(href.slice("/browse?".length)));
    expect(askedFilters(query)).toEqual(filters);
    expect(browseHref({})).toBe("/browse");
    expect(askedFilters({ type: ["a", "b"] })).toBe("bad");
  });

  it("offers at most so many types and subjects", () => {
    expect(BROWSE_VALUES_SHOWN).toBe(30);
  });
});
