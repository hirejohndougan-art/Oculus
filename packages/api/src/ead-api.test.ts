// EAD exports (T-059b, D-120): `GET /records/:id/ead` on a public host gives
// a published unit and the published units below it, through the public
// reader, with public values only; `GET /api/records/:id/ead` gives staff the
// whole tree they may view, staff-only values marked audience="internal".
// Every record is invented.
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { inflateSync } from "node:zlib";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { newRecordId, newSiteId, readEad, type RecordId } from "@oculus/core";
import {
  grantPublicReaderRole,
  insertIdentifierType,
  insertTemplateVersion,
  openDatabase,
  findingAidItemIds,
  findingAidUnitIds,
  readPublicFindingAid,
  sql,
  type Database,
  type Queryable,
} from "@oculus/db";
import type { FastifyInstance } from "fastify";
import { testServerUrl } from "../../db/src/test-database.fixtures.js";
import { FAKE_TEST_SECRET_KEY } from "../../db/src/second-factor.fixtures.js";
import { loadAdminFiles } from "./admin-files.js";
import { buildAdminServer } from "./admin-server.js";
import { OCULUS_COOKIES } from "./cookies.js";
import {
  FINDING_AID_PDF_CACHE_BYTES,
  FINDING_AID_PDF_CACHE_ENTRIES,
  FindingAidPdfCache,
} from "./public-api.js";
import {
  actorOf,
  field,
  INC,
  fullSession,
  makeWorld,
  ok,
  publishAs,
  type World,
} from "./staff-api.fixtures.js";

const ADMIN = "http://localhost";
const PUBLIC = "http://127.0.0.1";

let w: World;
let reader: Database;
let readerRole: string;
let app: FastifyInstance;
let dir: string;
let filesDir: string;
const ids: Record<string, RecordId> = {};
const tokens: Record<string, string> = {};

function id(name: string): RecordId {
  const found = ids[name];
  if (found === undefined) throw new Error(`no record ${name}`);
  return found;
}

async function withRole(q: Queryable, statement: string, role: string): Promise<void> {
  await q.rows(sql`SELECT set_config('oculus_test.role', ${role}, true),
                          set_config('oculus_test.statement', ${statement}, true)`);
  await q.execute(sql`DO $$ BEGIN
    EXECUTE format(current_setting('oculus_test.statement'), current_setting('oculus_test.role'));
  END $$`);
}

async function unit(
  name: string,
  level: string,
  parent: string | undefined,
  publish: boolean,
  site = w.a1,
): Promise<void> {
  const made = ok(
    await w.service.createRecord(
      { organizationId: w.a, actor: actorOf(w.root), siteId: site },
      {
        kind: "archival_unit",
        level,
        title: `Invented ${name}`,
        templateKey: "t-dacs",
        ...(parent === undefined ? {} : { parentId: ids[parent] }),
        fields: {
          scope_and_content: `Public scope of ${name}.`,
          appraisal: `STAFF appraisal of ${name}.`,
          date: "1920/1935",
          rights: { uri: INC },
          link: { url: `https://example.org/${name}`, label: `Invented link label ${name}` },
        },
      },
    ),
  );
  ids[name] = made.record.id;
  if (publish) await publishAs(w, w.a, made.record.id);
}

beforeAll(async () => {
  w = await makeWorld();
  readerRole = `oculus_t059b_reader_${newSiteId().slice(0, 8)}`;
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
    await insertTemplateVersion(w.db, {
      key: "t-dacs",
      organizationId: w.a,
      label: "Archival unit",
      appliesTo: ["archival_unit"],
      fields: [
        field("scope_and_content", "long_text", { label: "Scope and content" }),
        field("appraisal", "long_text", { label: "Appraisal", visibility: "staff" }),
        field("date", "date", { label: "Date" }),
        field("rights", "rights"),
        field("link", "link", { label: "Link" }),
      ],
    }),
  );
  ok(
    await w.service.saveDublinCoreMapping(
      { organizationId: w.a, actor: actorOf(w.root) },
      "t-dacs",
      {
        entries: [
          { field: "rights", term: "rights" },
          { field: "scope_and_content", term: "description" },
          { field: "link", term: "relation" },
        ],
      },
      { expectedVersion: 0 },
    ),
  );
  // fonds (published) › series (published) › file (published) and
  //                                        › draft file (not) › item (published, under a draft)
  await unit("fonds", "fonds", undefined, true);
  await unit("series", "series", "fonds", true);
  await unit("file", "file", "series", true);
  await unit("draftfile", "file", "series", false);
  await unit("hidden", "item", "draftfile", true);
  await unit("draftfonds", "fonds", undefined, false);

  tokens.cataloger = (await fullSession(w.db, w.cataloger, w.a)).token;
  tokens.other = (await fullSession(w.db, w.other, w.a)).token;
  tokens.stranger = (await fullSession(w.db, w.stranger, w.b)).token;

  dir = mkdtempSync(join(tmpdir(), "oculus-t059b-"));
  writeFileSync(join(dir, "index.html"), "<!doctype html><title>Oculus</title>");
  mkdirSync(join(dir, "assets"));
  filesDir = mkdtempSync(join(tmpdir(), "oculus-t059b-files-"));
  app = await buildAdminServer({
    db: w.db,
    publicDb: reader,
    env: {
      NODE_ENV: "development",
      OCULUS_ORIGINS: `${ADMIN},${PUBLIC}`,
      OCULUS_ADMIN_ORIGIN: ADMIN,
      OCULUS_SECRET_KEY: FAKE_TEST_SECRET_KEY,
      OCULUS_PUBLIC_SITES: `${PUBLIC}=${w.a1}`,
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

let clients = 0;
const get = (host: string, url: string, token?: string, ip?: string) =>
  app.inject({
    method: "GET",
    url,
    // A fresh client address each time unless given: EAD exports are braked per address.
    remoteAddress: ip ?? `10.0.${String(Math.floor(++clients / 250))}.${String(clients % 250)}`,
    headers: {
      host,
      ...(token === undefined ? {} : { cookie: `${OCULUS_COOKIES.session}=${token}` }),
    },
  });

describe("GET /records/:id/ead on a public host", () => {
  it("gives the published unit and the published units below it, public values only", async () => {
    const reply = await get("127.0.0.1", `/records/${id("fonds")}/ead`);
    expect(reply.statusCode).toBe(200);
    expect(reply.headers["content-type"]).toBe("application/octet-stream");
    expect(reply.headers["content-disposition"]).toContain("attachment");
    expect(reply.headers["x-content-type-options"]).toBe("nosniff");
    const xml = reply.body;
    expect(xml).toContain('xmlns="urn:isbn:1-931666-22-9"');
    for (const name of ["fonds", "series", "file"]) {
      expect(xml).toContain(`Invented ${name}`);
      expect(xml).toContain(`Public scope of ${name}.`);
    }
    // The draft, the published item under it, and every staff value stay out.
    expect(xml).not.toContain("draftfile");
    expect(xml).not.toContain("Invented hidden");
    expect(xml).not.toContain("STAFF");
    expect(xml).not.toContain("internal");
    const read = readEad(xml);
    expect(read.ok).toBe(true);
  });

  it("gives EAD3 when asked", async () => {
    const reply = await get("127.0.0.1", `/records/${id("series")}/ead?version=ead3`);
    expect(reply.statusCode).toBe(200);
    expect(reply.body).toContain('xmlns="http://ead3.archivists.org/schema/"');
    expect(reply.body).toContain("Invented series");
    expect(reply.body).not.toContain("Invented fonds");
  });

  it("answers everything else as the unknown path's 404, byte for byte", async () => {
    const unknown = await get("127.0.0.1", "/no-such-path");
    for (const url of [
      `/records/${id("draftfonds")}/ead`,
      `/records/${id("draftfile")}/ead`,
      `/records/${newRecordId()}/ead`,
      "/records/not-an-id/ead",
      `/records/${id("fonds")}/ead?version=ead4`,
    ]) {
      const reply = await get("127.0.0.1", url);
      expect([url, reply.statusCode, reply.body]).toEqual([url, 404, unknown.body]);
    }
    // A published unit under a draft answers as its own record page does.
    const page = await get("127.0.0.1", `/records/${id("hidden")}`);
    const own = await get("127.0.0.1", `/records/${id("hidden")}/ead`);
    expect(own.statusCode).toBe(page.statusCode);
    const admin = await get("localhost", `/records/${id("fonds")}/ead`);
    expect(admin.statusCode).toBe(404);
  });

  it("reads through the public reader only", async () => {
    const read = await readPublicFindingAid(reader, w.a, w.a1, id("fonds"), {
      staffDb: w.db,
      baseUrl: `${PUBLIC}/records/`,
    });
    expect(read.ok).toBe(true);
    const other = await readPublicFindingAid(reader, w.a, w.a2, id("fonds"), {
      staffDb: w.db,
      baseUrl: `${PUBLIC}/records/`,
    });
    expect(other.ok).toBe(false);
  });
});

describe("a public link to a place in a public EAD file (S-375)", () => {
  it("writes a link to a place published on the site as geogname, and a draft's or another site's writes nothing", async () => {
    ok(
      await insertTemplateVersion(w.db, {
        key: "t-s375-place",
        organizationId: w.a,
        label: "Place",
        appliesTo: ["place"],
        fields: [field("rights", "rights")],
      }),
    );
    ok(
      await w.service.saveDublinCoreMapping(
        { organizationId: w.a, actor: actorOf(w.root) },
        "t-s375-place",
        { entries: [{ field: "rights", term: "rights" }] },
        { expectedVersion: 0 },
      ),
    );
    ok(
      await insertTemplateVersion(w.db, {
        key: "t-s375-unit",
        organizationId: w.a,
        label: "Unit",
        appliesTo: ["archival_unit"],
        fields: [
          field("scope_and_content", "long_text", { label: "Scope and content" }),
          field("place_link", "record_link", {
            label: "Place (linked record)",
            repeatable: true,
            recordKinds: ["place"],
          }),
          field("rights", "rights"),
        ],
      }),
    );
    ok(
      await w.service.saveDublinCoreMapping(
        { organizationId: w.a, actor: actorOf(w.root) },
        "t-s375-unit",
        {
          entries: [
            { field: "rights", term: "rights" },
            { field: "scope_and_content", term: "description" },
            { field: "place_link", term: "spatial" },
          ],
        },
        { expectedVersion: 0 },
      ),
    );
    const ctx = (site: typeof w.a1) => ({
      organizationId: w.a,
      actor: actorOf(w.root),
      siteId: site,
    });
    const place = async (title: string, site: typeof w.a1, publish: boolean): Promise<string> => {
      const made = ok(
        await w.service.createRecord(ctx(site), {
          kind: "place",
          title,
          templateKey: "t-s375-place",
          fields: { rights: { uri: INC } },
        }),
      );
      if (publish) await publishAs(w, w.a, made.record.id);
      return made.record.id;
    };
    const shown = await place("S375 Dickinson Bayou", w.a1, true);
    const draft = await place("S375 Draft Place", w.a1, false);
    const elsewhere = await place("S375 Other Site Place", w.a2, true);
    const link = (recordId: string, label: string) => ({ recordId, label });
    const made = ok(
      await w.service.createRecord(ctx(w.a1), {
        kind: "archival_unit",
        level: "fonds",
        title: "Invented S375 fonds",
        templateKey: "t-s375-unit",
        fields: {
          scope_and_content: "Public scope.",
          rights: { uri: INC },
          place_link: [
            link(shown, "S375 Dickinson Bayou"),
            link(draft, "S375 Draft Place"),
            link(elsewhere, "S375 Other Site Place"),
          ],
        },
      }),
    );
    await publishAs(w, w.a, made.record.id);

    const reply = await get("127.0.0.1", `/records/${made.record.id}/ead`);
    expect(reply.statusCode).toBe(200);
    const read = readEad(reply.body);
    if (!read.ok) throw new Error(JSON.stringify(read.issues));
    expect(read.value.findingAid.archdesc.accessPoints.map((p) => [p.element, p.label])).toEqual([
      ["geogname", "S375 Dickinson Bayou"],
    ]);
    expect(reply.body).not.toContain("S375 Draft Place");
    expect(reply.body).not.toContain("S375 Other Site Place");
    expect(reply.body).not.toContain(draft);
    expect(reply.body).not.toContain("S238 Kept Creator");
    expect(reply.body).not.toContain(elsewhere);
  }, 60_000);
});

describe("creators linked as agent records take their kind from the record (S-238)", () => {
  it("writes a published agent's own kind as the creator's name element, in the public and the staff file, and a draft's not at all", async () => {
    ok(
      await insertTemplateVersion(w.db, {
        key: "t-s238-agent",
        organizationId: w.a,
        label: "Agent",
        appliesTo: ["agent"],
        fields: [field("rights", "rights")],
      }),
    );
    ok(
      await w.service.saveDublinCoreMapping(
        { organizationId: w.a, actor: actorOf(w.root) },
        "t-s238-agent",
        { entries: [{ field: "rights", term: "rights" }] },
        { expectedVersion: 0 },
      ),
    );
    ok(
      await insertTemplateVersion(w.db, {
        key: "t-s238-unit",
        organizationId: w.a,
        label: "Unit",
        appliesTo: ["archival_unit"],
        fields: [
          field("scope_and_content", "long_text", { label: "Scope and content" }),
          field("creator_agent", "record_link", {
            label: "Creator (linked record)",
            repeatable: true,
            inherited: true,
            recordKinds: ["agent"],
          }),
          field("rights", "rights"),
        ],
      }),
    );
    ok(
      await w.service.saveDublinCoreMapping(
        { organizationId: w.a, actor: actorOf(w.root) },
        "t-s238-unit",
        {
          entries: [
            { field: "rights", term: "rights" },
            { field: "scope_and_content", term: "description" },
            { field: "creator_agent", term: "creator" },
          ],
        },
        { expectedVersion: 0 },
      ),
    );
    const ctx = { organizationId: w.a, actor: actorOf(w.root), siteId: w.a1 };
    const agent = async (
      title: string,
      agentType: "person" | "organization" | "family",
      publish: boolean,
    ): Promise<string> => {
      const made = ok(
        await w.service.createRecord(ctx, {
          kind: "agent",
          agentType,
          title,
          templateKey: "t-s238-agent",
          fields: { rights: { uri: INC } },
        }),
      );
      if (publish) await publishAs(w, w.a, made.record.id);
      return made.record.id;
    };
    // No word in "Smith Brothers" marks a corporate body: only the record says so.
    const firm = await agent("S238 Smith Brothers", "organization", true);
    const kin = await agent("S238 Invented Row", "family", true);
    const person = await agent("S238 Lee, Ann", "person", true);
    const late = await agent("S238 Late Partner", "person", true);
    const draft = await agent("S238 Draft Creator", "person", false);
    // Published, and kept from every public site since by a NAGPRA mark (S-1661).
    const kept = await agent("S238 Kept Creator", "person", true);
    await w.db.execute(sql`
      INSERT INTO public.record_nagpra_marks (organization_id, record_id, category, set_by)
      VALUES (${w.a}::uuid, ${kept}::uuid, 'undetermined', ${w.root}::uuid)`);
    const link = (recordId: string, label: string) => ({ recordId, label });
    const made = ok(
      await w.service.createRecord(ctx, {
        kind: "archival_unit",
        level: "fonds",
        title: "Invented S238 fonds",
        templateKey: "t-s238-unit",
        fields: {
          scope_and_content: "Public scope.",
          rights: { uri: INC },
          creator_agent: [
            link(firm, "S238 Smith Brothers"),
            link(kin, "S238 Invented Row"),
            link(person, "S238 Lee, Ann"),
            link(draft, "S238 Draft Creator"),
            link(kept, "S238 Kept Creator"),
          ],
        },
      }),
    );
    await publishAs(w, w.a, made.record.id);

    // Two series: one says nothing of its creators, one names one more (S-1822).
    for (const [title, own] of [
      ["Invented S238 plain series", []],
      [
        "Invented S238 signed series",
        [link(firm, "S238 Smith Brothers"), link(late, "S238 Late Partner")],
      ],
    ] as const) {
      const series = ok(
        await w.service.createRecord(ctx, {
          kind: "archival_unit",
          level: "series",
          title,
          templateKey: "t-s238-unit",
          parentId: made.record.id,
          fields: {
            scope_and_content: "Public series.",
            rights: { uri: INC },
            ...(own.length === 0 ? {} : { creator_agent: own }),
          },
        }),
      );
      await publishAs(w, w.a, series.record.id);
    }

    const names = (xml: string) => {
      const read = readEad(xml);
      if (!read.ok) throw new Error(JSON.stringify(read.issues));
      return read.value.findingAid.archdesc.creators.map((c) => [c.element, c.label]);
    };
    const expected = [
      ["corpname", "S238 Smith Brothers"],
      ["famname", "S238 Invented Row"],
      ["persname", "S238 Lee, Ann"],
    ];
    const reply = await get("127.0.0.1", `/records/${made.record.id}/ead`, undefined, "10.8.8.8");
    expect(reply.statusCode).toBe(200);
    expect(names(reply.body)).toEqual(expected);
    expect(reply.body).not.toContain("S238 Draft Creator");
    expect(reply.body).not.toContain(draft);
    expect(reply.body).not.toContain("S238 Kept Creator");
    const units = readEad(reply.body);
    if (!units.ok) throw new Error(JSON.stringify(units.issues));
    const below: unknown = Object.fromEntries(
      units.value.findingAid.archdesc.children.map((c) => [
        c.title,
        c.creators.map((x) => x.label),
      ]),
    );
    expect(below).toEqual({
      "Invented S238 plain series": [],
      "Invented S238 signed series": ["S238 Late Partner"],
    });
    const staff = await get(
      "localhost",
      `/api/records/${made.record.id}/ead?version=ead3`,
      (await fullSession(w.db, w.root, w.a)).token,
    );
    expect(staff.statusCode).toBe(200);
    // The staff file names no other as a creator the public may be shown.
    expect(names(staff.body)).toEqual(expected);
  }, 60_000);
});

describe("a published record as MODS (T-160a)", () => {
  it("gives the public values as MODS 3.8, and nothing of a draft or a staff-only value", async () => {
    const reply = await get("127.0.0.1", `/records/${id("fonds")}/mods`);
    expect(reply.statusCode).toBe(200);
    expect(reply.headers["content-type"]).toBe("application/octet-stream");
    expect(reply.headers["content-disposition"]).toContain("attachment");
    expect(reply.headers["x-content-type-options"]).toBe("nosniff");
    expect(reply.body).toContain('<mods xmlns="http://www.loc.gov/mods/v3"');
    expect(reply.body).toContain("<title>Invented fonds</title>");
    expect(reply.body).toContain(`/records/${id("fonds")}</url>`);
    expect(reply.body).not.toContain("STAFF");
    expect(reply.body).not.toContain("draftfile");
    // A draft is the unknown record's 404, and so is a path that isn't an ID.
    const draft = await get("127.0.0.1", `/records/${id("draftfile")}/mods`);
    const unknown = await get(
      "127.0.0.1",
      `/records/${"0".repeat(8)}-0000-4000-8000-000000000000/mods`,
    );
    expect(draft.statusCode).toBe(404);
    expect(unknown.statusCode).toBe(404);
    expect((await get("127.0.0.1", "/records/nope/mods")).statusCode).toBe(404);
    // Not a public host: an unknown path.
    expect((await get("localhost", `/records/${id("fonds")}/mods`)).statusCode).toBe(404);
  });
});

describe("GET /api/records/:id/ead for staff", () => {
  it("gives the whole tree with staff-only values marked staff-only", async () => {
    const reply = await get(
      "localhost",
      `/api/records/${id("fonds")}/ead?version=ead3`,
      tokens.cataloger,
    );
    expect(reply.statusCode).toBe(200);
    expect(reply.headers["content-type"]).toBe("application/octet-stream");
    expect(reply.headers["content-disposition"]).toContain("attachment");
    const xml = reply.body;
    for (const name of ["fonds", "series", "file", "draftfile", "hidden"]) {
      expect(xml).toContain(`Invented ${name}`);
    }
    expect(xml).toContain("STAFF appraisal of fonds.");
    const read = readEad(xml);
    if (!read.ok) throw new Error(JSON.stringify(read.issues));
    const notes = read.value.findingAid.archdesc.notes;
    expect(notes.find((n) => n.paragraphs.some((p) => p.startsWith("STAFF")))?.internal).toBe(true);
    expect(notes.find((n) => n.kind === "scopecontent")?.internal).toBe(false);
  });

  it("refuses someone who can't view the unit, and a record that isn't an archival unit", async () => {
    const other = await get("localhost", `/api/records/${id("fonds")}/ead`, tokens.other);
    expect(other.statusCode).toBeGreaterThanOrEqual(403);
    expect(other.body).not.toContain("Invented");
    const stranger = await get("localhost", `/api/records/${id("fonds")}/ead`, tokens.stranger);
    expect(stranger.statusCode).toBeGreaterThanOrEqual(403);
    expect(stranger.body).not.toContain("Invented");
    const signedOut = await get("localhost", `/api/records/${id("fonds")}/ead`);
    expect(signedOut.statusCode).toBe(401);
    const bad = await get(
      "localhost",
      `/api/records/${id("fonds")}/ead?version=ead4`,
      tokens.cataloger,
    );
    expect([400, 422]).toContain(bad.statusCode);
  });
});

describe("public EAD exports are braked", () => {
  it("allows a few a minute per client address, then 429", async () => {
    const codes: number[] = [];
    for (let i = 0; i < 7; i += 1) {
      codes.push(
        (await get("127.0.0.1", `/records/${id("file")}/ead`, undefined, "10.9.9.9")).statusCode,
      );
    }
    expect(codes).toEqual([200, 200, 200, 200, 200, 200, 429]);
  });
});

describe("staff files mark inherited and misfit values (T-059b second review)", () => {
  beforeAll(async () => {
    ok(
      await insertTemplateVersion(w.db, {
        key: "t-par",
        organizationId: w.a,
        label: "Parent",
        appliesTo: ["archival_unit"],
        fields: [
          field("provenance", "text", {
            label: "Provenance",
            visibility: "staff",
            inherited: true,
          }),
          field("rights", "rights"),
        ],
      }),
    );
    const kid = (oldLink: "link" | "text") =>
      insertTemplateVersion(w.db, {
        key: "t-kid",
        organizationId: w.a,
        label: "Kid",
        appliesTo: ["archival_unit"],
        fields: [
          field("provenance", "text", { label: "Provenance", inherited: true }),
          field("rights", "rights"),
          field("old_link", oldLink, { label: "Old link" }),
        ],
      });
    ok(await kid("link"));
    const ctx = { organizationId: w.a, actor: actorOf(w.root), siteId: w.a1 };
    const p = ok(
      await w.service.createRecord(ctx, {
        kind: "archival_unit",
        level: "fonds",
        title: "Invented P",
        templateKey: "t-par",
        fields: { provenance: "STAFFPROV secret donor", rights: { uri: INC } },
      }),
    );
    ids.P = p.record.id;
    const k = ok(
      await w.service.createRecord(ctx, {
        kind: "archival_unit",
        level: "series",
        title: "Invented K",
        templateKey: "t-kid",
        parentId: p.record.id,
        fields: {
          rights: { uri: INC },
          old_link: { url: "https://example.org/x", label: "MISFITLABEL" },
        },
      }),
    );
    ids.K = k.record.id;
    // The template changes: old_link becomes plain text, so the stored link no longer fits.
    ok(await kid("text"));
  });

  it("marks a value inherited from a staff field staff-only, though the child's field is public", async () => {
    const reply = await get("localhost", `/api/records/${id("K")}/ead`, tokens.cataloger);
    expect(reply.statusCode).toBe(200);
    const read = readEad(reply.body);
    if (!read.ok) throw new Error(JSON.stringify(read.issues));
    const notes = read.value.findingAid.archdesc.notes;
    const prov = notes.filter((n) => n.paragraphs.some((p) => p.includes("STAFFPROV")));
    expect(prov.length).toBe(1);
    expect(prov[0]?.internal).toBe(true);
  });

  it("marks a value that no longer fits its field staff-only", async () => {
    const reply = await get("localhost", `/api/records/${id("K")}/ead`, tokens.cataloger);
    const read = readEad(reply.body);
    if (!read.ok) throw new Error(JSON.stringify(read.issues));
    const misfit = read.value.findingAid.archdesc.notes.filter((n) =>
      n.paragraphs.some((p) => p.includes("MISFITLABEL") || p.includes("example.org")),
    );
    expect(misfit.length).toBeGreaterThan(0);
    for (const n of misfit) expect(n.internal).toBe(true);
  });
});

describe("a staff field on a unit in between (T-059b third review)", () => {
  beforeAll(async () => {
    const tpl = (key: string, visibility: "public" | "staff") =>
      insertTemplateVersion(w.db, {
        key,
        organizationId: w.a,
        label: key,
        appliesTo: ["archival_unit"],
        fields: [
          field("provenance2", "text", { label: "Provenance2", visibility, inherited: true }),
          field("rights", "rights"),
        ],
      });
    ok(await tpl("t-g5", "public"));
    ok(await tpl("t-m5", "staff"));
    ok(await tpl("t-k5", "public"));
    const ctx = { organizationId: w.a, actor: actorOf(w.root), siteId: w.a1 };
    const make = async (title: string, level: string, templateKey: string, parentId?: string) =>
      ok(
        await w.service.createRecord(ctx, {
          kind: "archival_unit",
          level,
          title,
          templateKey,
          ...(parentId === undefined ? {} : { parentId }),
          fields: {
            rights: { uri: INC },
            ...(parentId === undefined ? { provenance2: "MIDSTAFF secret" } : {}),
          },
        }),
      ).record.id;
    const g = await make("Invented G5", "fonds", "t-g5");
    const m = await make("Invented M5", "series", "t-m5", g);
    ids.K5 = await make("Invented K5", "file", "t-k5", m);
  });

  it("marks an inherited value staff-only when a unit on the way makes the field staff", async () => {
    const reply = await get("localhost", `/api/records/${id("K5")}/ead`, tokens.cataloger);
    expect(reply.statusCode).toBe(200);
    const read = readEad(reply.body);
    if (!read.ok) throw new Error(JSON.stringify(read.issues));
    const prov = read.value.findingAid.archdesc.notes.filter((n) =>
      n.paragraphs.some((p) => p.includes("MIDSTAFF")),
    );
    expect(prov.length).toBe(1);
    expect(prov[0]?.internal).toBe(true);
  });
});

describe("a place value the public view leaves out (T-059b fourth review, D-048)", () => {
  it("is marked staff-only in a staff file", async () => {
    ok(
      await insertTemplateVersion(w.db, {
        key: "t-pl",
        organizationId: w.a,
        label: "pl",
        appliesTo: ["archival_unit"],
        fields: [field("donor", "record_link", { label: "Donor" }), field("rights", "rights")],
      }),
    );
    const root = { organizationId: w.a, actor: actorOf(w.root), siteId: w.a1 };
    const secret = ok(
      await w.service.createRecord(root, {
        kind: "archival_unit",
        level: "fonds",
        title: "PRIVATE DONOR Jane Q",
        templateKey: "t-pl",
        fields: { rights: { uri: INC } },
      }),
    ).record.id;
    const u = ok(
      await w.service.createRecord(root, {
        kind: "archival_unit",
        level: "fonds",
        title: "Invented PL",
        templateKey: "t-pl",
        fields: {
          rights: { uri: INC },
          donor: { recordId: secret, label: "PRIVATE DONOR Jane Q" },
        },
      }),
    ).record.id;
    // A template edit makes the field a public place; the value still has a place's shape.
    ok(
      await insertTemplateVersion(w.db, {
        key: "t-pl",
        organizationId: w.a,
        label: "pl",
        appliesTo: ["archival_unit"],
        fields: [field("donor", "place", { label: "Donor" }), field("rights", "rights")],
      }),
    );
    const got = ok(
      await w.service.exportFindingAid(
        { organizationId: w.a, actor: actorOf(w.cataloger), siteId: w.a1 },
        u,
        {},
      ),
    );
    const read = readEad(got.xml);
    if (!read.ok) throw new Error(JSON.stringify(read.issues));
    const a = read.value.findingAid.archdesc;
    expect(a.accessPoints.some((p) => p.label.includes("PRIVATE"))).toBe(false);
    const notes = a.notes.filter((n) => n.paragraphs.some((p) => p.includes("PRIVATE DONOR")));
    for (const n of notes) expect(n.internal).toBe(true);
  }, 60_000);
});

describe("ordinary public values stay public in a staff file (T-059b fifth review)", () => {
  it("writes a public number as unitid, a linked place as geogname, and only a rights note as staff-only", async () => {
    ok(
      await w.db.transaction((q) =>
        insertIdentifierType(q, {
          organizationId: w.a,
          key: "call_number",
          label: "Call number",
          uniqueness: "all_time",
          public: true,
        }),
      ),
    );
    ok(
      await insertTemplateVersion(w.db, {
        key: "t-pl2",
        organizationId: w.a,
        label: "pl",
        appliesTo: ["place"],
        fields: [field("rights", "rights")],
      }),
    );
    ok(
      await insertTemplateVersion(w.db, {
        key: "t-u",
        organizationId: w.a,
        label: "u",
        appliesTo: ["archival_unit"],
        fields: [
          field("reference_code", "identifier", { label: "Reference code" }),
          field("places", "place", { label: "Places", repeatable: true }),
          field("rights", "rights"),
        ],
      }),
    );
    const root = { organizationId: w.a, actor: actorOf(w.root), siteId: w.a1 };
    const place = ok(
      await w.service.createRecord(root, {
        kind: "place",
        title: "Invented PLACE",
        templateKey: "t-pl2",
        fields: { rights: { uri: INC } },
      }),
    ).record.id;
    const u = ok(
      await w.service.createRecord(root, {
        kind: "archival_unit",
        level: "fonds",
        title: "Invented U",
        templateKey: "t-u",
        fields: { rights: { uri: INC } },
      }),
    ).record.id;
    ok(
      await w.service.saveIdentifiers(
        root as never,
        u as never,
        {
          current: [{ type: "call_number", value: "MS-0001", primary: true }],
          former: [],
        },
        // Since S-061 a save of numbers names the version it started from.
        { expectedVersion: 1 },
      ),
    );
    const cur = ok(await w.service.readRecord({ organizationId: w.a, actor: actorOf(w.root) }, u));
    ok(
      await w.service.updateRecord(
        root,
        u,
        {
          kind: "archival_unit",
          level: "fonds",
          title: "Invented U",
          templateKey: "t-u",
          fields: {
            reference_code: { type: "call_number", value: "MS-0001" },
            places: [{ label: "Linked PLACE", recordId: place }, { label: "Plain PLACE" }],
            rights: { uri: INC, note: "STAFF rights note" },
          },
        },
        { expectedVersion: cur.version },
      ),
    );
    const got = ok(
      await w.service.exportFindingAid(
        { organizationId: w.a, actor: actorOf(w.cataloger), siteId: w.a1 },
        u,
        {},
      ),
    );
    const read = readEad(got.xml);
    if (!read.ok) throw new Error(JSON.stringify(read.issues));
    const a = read.value.findingAid.archdesc;
    expect(a.identifiers).toEqual(["MS-0001"]);
    expect(read.value.findingAid.header.id).toBe("MS-0001");
    expect(a.accessPoints.map((p) => p.label).sort()).toEqual(["Linked PLACE", "Plain PLACE"]);
    const rights = a.notes.filter((n) => n.kind === "userestrict");
    expect(rights.find((n) => n.paragraphs.includes("STAFF rights note"))?.internal).toBe(true);
    expect(rights.find((n) => n.paragraphs.includes(INC))?.internal).toBe(false);
  }, 60_000);
});

describe("T-059b's Stage 2 review", () => {
  it("gives the public reader no way to list a finding aid's units (D-095, D-105)", async () => {
    // A listing function for the public reader would name units the public
    // output holds back, and public_record_snapshot gives their staff values
    // to anyone with an ID. The list is made on the staff connection instead.
    await expect(
      reader.rows(sql`SELECT public.public_finding_aid_units(${w.a}::uuid, ${w.a1}::uuid,
                                                             ${id("fonds")}::uuid) AS units`),
    ).rejects.toThrow();
    const [listing] = await w.db.rows<{ n: number }>(sql`
      SELECT count(*)::int AS n FROM pg_catalog.pg_proc p
      JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'public' AND p.proname LIKE '%finding_aid%'`);
    expect(listing?.n).toBe(0);
  });

  it("puts only the fields the Dublin Core mapping maps into the public file, links by address (D-096)", async () => {
    const reply = await get("127.0.0.1", `/records/${id("fonds")}/ead`);
    expect(reply.statusCode).toBe(200);
    // The date is public in the template but not mapped: it stays out.
    expect(reply.body).not.toContain("1920");
    // The link is mapped: its address goes out, its label never (as public output).
    expect(reply.body).toContain("https://example.org/fonds");
    expect(reply.body).not.toContain("Invented link label");
    // Staff get both.
    const staff = await get("localhost", `/api/records/${id("fonds")}/ead`, tokens.cataloger);
    expect(staff.statusCode).toBe(200);
    expect(staff.body).toContain("1920");
    expect(staff.body).toContain("Invented link label fonds");
  });

  it("brakes staff exports in their own bucket", async () => {
    const token = (await fullSession(w.db, w.cataloger, w.a)).token;
    const codes: number[] = [];
    for (let i = 0; i < 7; i++) {
      codes.push(
        (await get("localhost", `/api/records/${id("file")}/ead`, token, "10.9.9.9")).statusCode,
      );
    }
    expect(codes.slice(0, 6)).toEqual([200, 200, 200, 200, 200, 200]);
    expect(codes[6]).toBe(429);
  });
});

// T-135a (D-291): a collection's MARC record, public and staff.
describe("GET /records/:id/marc and /api/records/:id/marc (T-135a)", () => {
  // Its own session: staff exports are braked per session, and the EAD tests used the first.
  let marcToken = "";
  beforeAll(async () => {
    marcToken = (await fullSession(w.db, w.cataloger, w.a)).token;
  });

  it("gives the public a published unit alone, public values only", async () => {
    const reply = await get("127.0.0.1", `/records/${id("fonds")}/marc`);
    expect(reply.statusCode).toBe(200);
    expect(reply.headers["content-disposition"]).toContain("attachment");
    expect(reply.headers["x-content-type-options"]).toBe("nosniff");
    const xml = reply.body;
    expect(xml).toContain('xmlns="http://www.loc.gov/MARC21/slim"');
    expect(xml).toContain("Invented fonds");
    expect(xml).toContain("Public scope of fonds.");
    // The top unit alone, and nothing staff-only.
    expect(xml).not.toContain("Invented series");
    expect(xml).not.toContain("STAFF");
    expect(xml).not.toContain('tag="590"');
    expect(xml).toContain(`${PUBLIC}/records/${id("fonds")}`);
    const mrc = await get("127.0.0.1", `/records/${id("fonds")}/marc?format=mrc`);
    expect(mrc.statusCode).toBe(200);
    expect(mrc.headers["content-disposition"]).toContain(".mrc");
    expect(mrc.rawPayload[mrc.rawPayload.byteLength - 1]).toBe(0x1d);
    expect(Number(mrc.rawPayload.subarray(0, 5).toString("latin1"))).toBe(
      mrc.rawPayload.byteLength,
    );
    expect(mrc.rawPayload.toString("utf8")).not.toContain("STAFF");
  });

  it("lists and reads the top unit alone with topOnly", async () => {
    const read = await readPublicFindingAid(reader, w.a, w.a1, id("fonds"), {
      staffDb: w.db,
      baseUrl: `${PUBLIC}/records/`,
      topOnly: true,
    });
    if (!read.ok) throw new Error(JSON.stringify(read.issues));
    expect(read.value.findingAid.archdesc.title).toBe("Invented fonds");
    expect(read.value.findingAid.archdesc.children).toEqual([]);
  });

  it("answers a draft, an unknown record or a bad format as the unknown path's 404", async () => {
    const unknown = await get("127.0.0.1", "/no-such-path");
    for (const url of [
      `/records/${id("draftfonds")}/marc`,
      `/records/${id("draftfile")}/marc`,
      `/records/${newRecordId()}/marc`,
      "/records/not-an-id/marc",
      `/records/${id("fonds")}/marc?format=json`,
    ]) {
      const reply = await get("127.0.0.1", url);
      expect([url, reply.statusCode, reply.body]).toEqual([url, 404, unknown.body]);
    }
    const admin = await get("localhost", `/records/${id("fonds")}/marc`);
    expect(admin.statusCode).toBe(404);
  });

  it("gives staff the unit with staff-only values as 590 local notes", async () => {
    const reply = await get("localhost", `/api/records/${id("draftfonds")}/marc`, marcToken);
    expect(reply.statusCode).toBe(200);
    expect(reply.headers["content-disposition"]).toContain("attachment");
    const xml = reply.body;
    expect(xml).toContain("Invented draftfonds");
    expect(xml).toMatch(
      /<datafield tag="590"[^>]*>\s*<subfield code="a">Staff only \(Appraisal\): STAFF appraisal of draftfonds\./,
    );
    // Only the 590 note holds the staff value.
    expect(xml.split("STAFF appraisal")).toHaveLength(2);
    const mrc = await get("localhost", `/api/records/${id("fonds")}/marc?format=mrc`, marcToken);
    expect(mrc.statusCode).toBe(200);
    expect(mrc.rawPayload[mrc.rawPayload.byteLength - 1]).toBe(0x1d);
  });

  it("refuses someone who can't view the unit, the signed out, and a bad format", async () => {
    const other = await get("localhost", `/api/records/${id("fonds")}/marc`, tokens.other);
    expect(other.statusCode).toBeGreaterThanOrEqual(403);
    expect(other.body).not.toContain("Invented");
    const stranger = await get("localhost", `/api/records/${id("fonds")}/marc`, tokens.stranger);
    expect(stranger.statusCode).toBeGreaterThanOrEqual(403);
    expect(stranger.body).not.toContain("Invented");
    expect((await get("localhost", `/api/records/${id("fonds")}/marc`)).statusCode).toBe(401);
    const bad = await get("localhost", `/api/records/${id("fonds")}/marc?format=json`, marcToken);
    expect([400, 422]).toContain(bad.statusCode);
  });
});

describe("containers in EAD (T-133e1, D-290)", () => {
  it("writes where a unit is in a staff file", async () => {
    const root = { organizationId: w.a, actor: actorOf(w.root) };
    const room = ok(
      await w.service.saveStorageLocation(
        root,
        null,
        { siteId: w.a1, kind: "storage", name: "Invented EAD room", level: 0 },
        { expectedVersion: 0 },
      ),
    ).location;
    const box = ok(
      await w.service.saveStorageLocation(
        root,
        null,
        {
          siteId: w.a1,
          kind: "storage",
          name: "Invented SECRETBOX",
          level: 2,
          parentId: room.id,
          container: true,
          containerType: "Box",
          indicator: "77",
        },
        { expectedVersion: 0 },
      ),
    ).location;
    ok(
      await w.service.recordMove(root, {
        recordId: id("file"),
        locationId: box.id,
        position: "Folder 9",
        movedOn: "2026-12-01",
        reason: "placement",
      }),
    );
    // The service directly: this file's earlier tests have used up the route's brake.
    const got = ok(
      await w.service.exportFindingAid(
        { organizationId: w.a, actor: actorOf(w.cataloger), siteId: w.a1 },
        id("fonds"),
        {},
      ),
    );
    expect(got.xml).toMatch(/<container[^>]*type="Box"[^>]*>77<\/container>/);
    expect(got.xml).toContain("Folder 9</container>");
    // The public file never gets them: its export path passes no containers, and core
    // refuses any (ead-export.test.ts). The public route is braked by now in this file.
  }, 60_000);
});

describe("GET /records/:id/finding-aid.pdf (T-152b)", () => {
  function textOf(pdf: Buffer): string {
    const raw = pdf.toString("latin1");
    const out: string[] = [];
    for (const m of raw.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)) {
      const body = Buffer.from(m[1] ?? "", "latin1");
      let text: string;
      try {
        text = inflateSync(body).toString("latin1");
      } catch {
        text = body.toString("latin1");
      }
      for (const h of text.matchAll(/<([0-9A-Fa-f]+)>\s*Tj/g)) {
        out.push(new TextDecoder("windows-1252").decode(Buffer.from(h[1] ?? "", "hex")));
      }
    }
    return out.join("\n");
  }

  it("gives the published unit and the published units below it as a PDF, public values only", async () => {
    const reply = await get("127.0.0.1", `/records/${id("fonds")}/finding-aid.pdf`);
    expect(reply.statusCode).toBe(200);
    expect(reply.headers["content-disposition"]).toContain("attachment");
    expect(reply.headers["content-disposition"]).toContain("finding-aid.pdf");
    expect(reply.headers["x-content-type-options"]).toBe("nosniff");
    expect(reply.rawPayload.subarray(0, 5).toString("latin1")).toBe("%PDF-");
    const text = textOf(reply.rawPayload);
    for (const name of ["fonds", "series", "file"]) expect(text).toContain(`Invented ${name}`);
    expect(text).toContain("Container list");
    expect(text).not.toContain("draftfile");
    expect(text).not.toContain("Invented hidden");
    expect(text).not.toContain("STAFF");
    expect(text).not.toContain("Staff only");
    // Asked again, the same bytes (kept until the collection changes).
    const again = await get("127.0.0.1", `/records/${id("fonds")}/finding-aid.pdf`);
    expect(again.rawPayload.equals(reply.rawPayload)).toBe(true);
  });

  it("keeps the PDF in a cache folder under the files folder, named by its key (S-353)", () => {
    const folder = join(filesDir, "cache", "finding-aid-pdf");
    const kept = readdirSync(folder);
    expect(kept.length).toBeGreaterThanOrEqual(1);
    for (const name of kept) {
      expect(name).toMatch(/^[0-9a-f]{64}\.pdf$/);
      expect(readFileSync(join(folder, name)).subarray(0, 5).toString("latin1")).toBe("%PDF-");
    }
  });

  it("answers a draft, an unknown record, a query or the admin host as the unknown path's 404", async () => {
    const unknown = await get("127.0.0.1", "/no-such-path");
    for (const url of [
      `/records/${id("draftfonds")}/finding-aid.pdf`,
      `/records/${id("draftfile")}/finding-aid.pdf`,
      `/records/${newRecordId()}/finding-aid.pdf`,
      "/records/not-an-id/finding-aid.pdf",
      `/records/${id("fonds")}/finding-aid.pdf?version=staff`,
    ]) {
      const reply = await get("127.0.0.1", url);
      expect([url, reply.statusCode, reply.body]).toEqual([url, 404, unknown.body]);
    }
    const admin = await get("localhost", `/records/${id("fonds")}/finding-aid.pdf`);
    expect(admin.statusCode).toBe(404);
  });

  it("answers a link shared on another site, with what that site added to it (S-1575)", async () => {
    const shared = "fbclid=IwAR0invented&utm_source=facebook&utm_medium=social";
    const reply = await get("127.0.0.1", `/records/${id("fonds")}/finding-aid.pdf?${shared}`);
    expect(reply.statusCode).toBe(200);
    const mixed = await get(
      "127.0.0.1",
      `/records/${id("fonds")}/finding-aid.pdf?${shared}&version=staff`,
    );
    expect(mixed.statusCode).toBe(404);
  });

  it("shares the EAD download's brake", async () => {
    const codes: number[] = [];
    for (let i = 0; i < 7; i += 1) {
      codes.push(
        (await get("127.0.0.1", `/records/${id("file")}/finding-aid.pdf`, undefined, "10.9.9.10"))
          .statusCode,
      );
    }
    expect(codes).toEqual([200, 200, 200, 200, 200, 200, 429]);
  }, 60_000);
});

describe("FindingAidPdfCache (T-152b)", () => {
  it("keeps at most its entries and bytes, the least recently used dropped first", () => {
    const cache = new FindingAidPdfCache();
    for (let i = 0; i < FINDING_AID_PDF_CACHE_ENTRIES; i += 1) {
      cache.set(`k${String(i)}`, new Uint8Array(10));
    }
    expect(cache.get("k0")).toBeDefined();
    cache.set("one more", new Uint8Array(10));
    expect(cache.size).toBe(FINDING_AID_PDF_CACHE_ENTRIES);
    expect(cache.get("k0")).toBeDefined();
    expect(cache.get("k1")).toBeUndefined();
    cache.set("big", new Uint8Array(FINDING_AID_PDF_CACHE_BYTES + 1));
    expect(cache.get("big")).toBeUndefined();
    cache.set("half", new Uint8Array(FINDING_AID_PDF_CACHE_BYTES - 5));
    expect(cache.get("half")).toBeDefined();
    expect(cache.size).toBe(1);
  });
});

describe("GET /api/records/:id/finding-aid.pdf for staff (T-152c)", () => {
  // Its own session: staff exports are braked per session.
  let token = "";
  beforeAll(async () => {
    token = (await fullSession(w.db, w.cataloger, w.a)).token;
  });
  function textOf(pdf: Buffer): string {
    const raw = pdf.toString("latin1");
    const out: string[] = [];
    for (const m of raw.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)) {
      const body = Buffer.from(m[1] ?? "", "latin1");
      let text: string;
      try {
        text = inflateSync(body).toString("latin1");
      } catch {
        text = body.toString("latin1");
      }
      for (const h of text.matchAll(/<([0-9A-Fa-f]+)>\s*Tj/g)) {
        out.push(new TextDecoder("windows-1252").decode(Buffer.from(h[1] ?? "", "hex")));
      }
    }
    return out.join("\n");
  }

  it("gives the whole tree with staff-only parts marked", async () => {
    const reply = await get("localhost", `/api/records/${id("fonds")}/finding-aid.pdf`, token);
    expect(reply.statusCode).toBe(200);
    expect(reply.headers["content-disposition"]).toContain("attachment");
    expect(reply.rawPayload.subarray(0, 5).toString("latin1")).toBe("%PDF-");
    const text = textOf(reply.rawPayload);
    expect(text).toContain("For staff:");
    for (const name of ["fonds", "series", "file", "draftfile", "hidden"]) {
      expect(text).toContain(`Invented ${name}`);
    }
    expect(text).toContain("STAFF appraisal of fonds.");
    expect(text).toContain("Staff only");
  });

  it("refuses someone who can't view the unit, and the signed out", async () => {
    for (const who of [tokens.other, tokens.stranger]) {
      const reply = await get("localhost", `/api/records/${id("fonds")}/finding-aid.pdf`, who);
      expect(reply.statusCode).toBeGreaterThanOrEqual(403);
      expect(reply.rawPayload.subarray(0, 5).toString("latin1")).not.toBe("%PDF-");
      expect(reply.body).not.toContain("Invented");
    }
    const signedOut = await get("localhost", `/api/records/${id("fonds")}/finding-aid.pdf`);
    expect(signedOut.statusCode).toBe(401);
  });
});

// S-373d (D-373): items (object records) filed in a unit are written as
// item-level components: in the public file only when published and under
// published units, with public mapped values only; in the staff file all of
// them, staff values marked staff-only.
describe("items filed in a unit, in its EAD (S-373d)", () => {
  const item = async (name: string, parent: string, publish: boolean): Promise<void> => {
    const made = ok(
      await w.service.createRecord(
        { organizationId: w.a, actor: actorOf(w.root), siteId: w.a1 },
        {
          kind: "object",
          title: `Invented ${name}`,
          templateKey: "t-object",
          parentId: id(parent),
          fields: {
            rights: { uri: INC },
            note: `Public note of ${name}.`,
            secret: "STAFF secret.",
          },
        },
      ),
    );
    ids[name] = made.record.id;
    if (publish) await publishAs(w, w.a, made.record.id);
  };

  beforeAll(async () => {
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
    await item("lantern", "file", true);
    await item("draftbell", "file", false);
    await item("buoy", "draftfile", true);
    // Staff exports are braked per person, and earlier tests spent the cataloger's.
    tokens.manager = (await fullSession(w.db, w.root, w.a)).token;
  }, 120_000);

  it("writes a published filed item as an item-level component of the public file, and nothing else", async () => {
    const reply = await get("127.0.0.1", `/records/${id("fonds")}/ead`);
    expect(reply.statusCode).toBe(200);
    const xml = reply.body;
    expect(xml).toContain("Invented lantern");
    expect(xml).toContain("Public note of lantern.");
    expect(xml).not.toContain("draftbell");
    expect(xml).not.toContain("Invented buoy");
    expect(xml).not.toContain("STAFF");
    const read = readEad(xml);
    if (!read.ok) throw new Error(JSON.stringify(read.issues));
    interface Unit {
      title?: string;
      level: string;
      children: readonly Unit[];
    }
    const walk = (u: Unit): Unit[] => [u, ...u.children.flatMap(walk)];
    const found = walk(read.value.findingAid.archdesc as unknown as Unit).find(
      (u) => u.title === "Invented lantern",
    );
    expect(found?.level).toBe("item");
  });

  it("writes every filed item in the staff file, staff values marked staff-only", async () => {
    const reply = await get("localhost", `/api/records/${id("fonds")}/ead`, tokens.manager);
    expect(reply.statusCode).toBe(200);
    for (const name of ["lantern", "draftbell", "buoy"]) {
      expect(reply.body).toContain(`Invented ${name}`);
    }
    expect(reply.body).toContain("STAFF secret.");
    expect(reply.body).toContain('audience="internal"');
  });

  it("leaves items past the cap out with a note, units kept, rather than failing (S-379)", async () => {
    await item("lamp", "file", true);
    const find = (aid: { archdesc: unknown }): string[] => {
      interface U {
        title?: string;
        children: readonly U[];
      }
      const walk = (u: U): string[] => [u.title ?? "", ...u.children.flatMap(walk)];
      return walk(aid.archdesc as U);
    };
    const all = await readPublicFindingAid(reader, w.a, w.a1, id("fonds"), {
      staffDb: w.db,
      baseUrl: `${PUBLIC}/records/`,
    });
    if (!all.ok) throw new Error(JSON.stringify(all.issues));
    expect(all.value.notices.some((n) => n.code === "items_left_out")).toBe(false);
    const allTitles = find(all.value.findingAid);
    expect(allTitles).toContain("Invented lantern");
    expect(allTitles).toContain("Invented lamp");
    const capped = await readPublicFindingAid(reader, w.a, w.a1, id("fonds"), {
      staffDb: w.db,
      baseUrl: `${PUBLIC}/records/`,
      maxItems: 1,
    });
    if (!capped.ok) throw new Error(JSON.stringify(capped.issues));
    const titles = find(capped.value.findingAid);
    expect(titles.filter((t) => t === "Invented lantern" || t === "Invented lamp")).toHaveLength(1);
    // Every unit is still there.
    expect(titles.filter((t) => !t.includes("lantern") && !t.includes("lamp"))).toEqual(
      allTitles.filter((t) => !t.includes("lantern") && !t.includes("lamp")),
    );
    expect(capped.value.notices.some((n) => n.code === "items_left_out")).toBe(true);
    expect(capped.value.findingAid.header.notes.join(" ")).toContain("left out");
    // Staff side: the same, from the item reader.
    const staff = await w.db.transaction(async (tx) => {
      const units = await findingAidUnitIds(tx, w.a, id("fonds"));
      return findingAidItemIds(tx, w.a, units, 2);
    });
    expect(staff.items).toHaveLength(2);
    expect(staff.leftOut).toBe(true);
    expect(staff.items.every((i) => i.depth >= 1)).toBe(true);
  });

  it("is no finding aid of its own: an item's EAD is refused as any non-unit's", async () => {
    const own = await get("localhost", `/api/records/${id("lantern")}/ead`, tokens.manager);
    expect(own.statusCode).toBeGreaterThanOrEqual(400);
  });
});
