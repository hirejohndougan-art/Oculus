// The public EAC-CPF file (T-136c2, D-328): `GET /records/:id/eac-cpf` on a
// public host gives a published agent with only what its public output
// holds, related agents named only when published there, through the
// public reader; everything else is the unknown path's 404. Every person
// and organization is invented.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  AGENT_DUBLIN_CORE,
  ISAAR_CPF_AGENT_PRESET,
  newRecordId,
  newSiteId,
  readEacCpf,
  standardPreset,
  templateFromPreset,
} from "@oculus/core";
import {
  grantPublicReaderRole,
  insertTemplateVersion,
  openDatabase,
  sql,
  type Database,
  type Queryable,
} from "@oculus/db";
import type { FastifyInstance } from "fastify";
import { testServerUrl } from "../../db/src/test-database.fixtures.js";
import { FAKE_TEST_SECRET_KEY } from "../../db/src/second-factor.fixtures.js";
import { loadAdminFiles } from "./admin-files.js";
import { buildAdminServer } from "./admin-server.js";
import { actorOf, makeAs, makeWorld, ok, publishAs, type World } from "./staff-api.fixtures.js";

const ADMIN = "http://localhost";
const PUBLIC = "http://127.0.0.1";

let w: World;
let reader: Database;
let readerRole: string;
let app: FastifyInstance;
let dir: string;
let filesDir: string;
let board = "";
let harbor = "";
let draft = "";
let lantern = "";
let port = "";
let lights = "";

async function withRole(q: Queryable, statement: string, role: string): Promise<void> {
  await q.rows(sql`SELECT set_config('oculus_test.role', ${role}, true),
                          set_config('oculus_test.statement', ${statement}, true)`);
  await q.execute(sql`DO $$ BEGIN
    EXECUTE format(current_setting('oculus_test.statement'), current_setting('oculus_test.role'));
  END $$`);
}

beforeAll(async () => {
  w = await makeWorld();
  readerRole = `oculus_t136c2_reader_${newSiteId().slice(0, 8)}`;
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

  ok(await insertTemplateVersion(w.db, ok(templateFromPreset(ISAAR_CPF_AGENT_PRESET, w.a))));
  ok(
    await w.service.saveDublinCoreMapping(
      { organizationId: w.a, actor: actorOf(w.root) },
      ISAAR_CPF_AGENT_PRESET.key,
      {
        entries: [
          { field: "history", term: "description" },
          { field: "predecessors", term: "relation" },
        ],
      },
      { expectedVersion: 0 },
    ),
  );
  const org = (title: string, fields: Record<string, unknown> = {}) => ({
    kind: "agent",
    agentType: "organization",
    title,
    templateKey: ISAAR_CPF_AGENT_PRESET.key,
    fields: { dates_of_existence: "1880/1950", ...fields },
  });
  harbor = await makeAs(w, w.a, w.a1, org("Invented Harbor Board"));
  draft = await makeAs(w, w.a, w.a1, org("Invented Unpublished Board"));
  port = await makeAs(w, w.a, w.a1, org("Invented Port Authority"));
  board = await makeAs(
    w,
    w.a,
    w.a1,
    org("Invented Lighthouse Board", {
      history: "Kept an invented light.",
      sources: "STAFF informant notes",
      predecessors: [
        { recordId: harbor, label: "Harbor" },
        { recordId: draft, label: "Private label" },
      ],
      successors: [{ recordId: port, label: "Port" }],
    }),
  );
  await publishAs(w, w.a, harbor);
  await publishAs(w, w.a, port);
  await publishAs(w, w.a, board);
  lantern = await makeAs(w, w.a, w.a1, {
    kind: "object",
    title: "Invented lantern",
    templateKey: "t-object",
    fields: { note: "Tin.", rights: { uri: "http://rightsstatements.org/vocab/InC/1.0/" } },
  });
  await publishAs(w, w.a, lantern);

  ok(
    await insertTemplateVersion(w.db, ok(templateFromPreset(standardPreset("isdf-function"), w.a))),
  );
  await mapFunctions(FUNCTION_TERMS);
  const fn = async (title: string, fields: Record<string, unknown>, published = true) => {
    const id = await makeAs(w, w.a, w.a1, {
      kind: "event",
      title,
      templateKey: "isdf-function",
      fields: { carried_out_by: [{ recordId: board, label: "STAFF label" }], ...fields },
    });
    if (published) await publishAs(w, w.a, id);
    return id;
  };
  lights = await fn("Keeping lights", {
    dates: "1881/1949",
    description: "Lit an invented lamp.",
    legislation: "UNMAPPED act",
    maintenance_notes: "STAFF note",
  });
  await fn("Unpublished work", {}, false);

  dir = mkdtempSync(join(tmpdir(), "oculus-t136c2-"));
  writeFileSync(join(dir, "index.html"), "<!doctype html><title>Oculus</title>");
  mkdirSync(join(dir, "assets"));
  filesDir = mkdtempSync(join(tmpdir(), "oculus-t136c2-files-"));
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

/** The built-in function mapping's terms (core's ISDF_DUBLIN_CORE), relation shared as there. */
const FUNCTION_TERMS = [
  { field: "dates", term: "temporal" },
  { field: "description", term: "description" },
  { field: "related_functions", term: "relation" },
  { field: "carried_out_by", term: "relation" },
  { field: "related_records", term: "relation" },
];
let functionMapping = 0;
async function mapFunctions(entries: { field: string; term: string }[]) {
  ok(
    await w.service.saveDublinCoreMapping(
      { organizationId: w.a, actor: actorOf(w.root) },
      "isdf-function",
      { entries },
      {
        expectedVersion: functionMapping,
        ...(functionMapping === 0 ? {} : { confirmPublished: true }),
      },
    ),
  );
  functionMapping++;
}

let clients = 0;
const get = (host: string, url: string) =>
  app.inject({
    method: "GET",
    url,
    remoteAddress: `10.1.${String(Math.floor(++clients / 250))}.${String(clients % 250)}`,
    headers: { host },
  });

describe("GET /records/:id/eac-cpf on a public host (T-136c2)", () => {
  it("gives a published agent's public values, naming published related agents only", async () => {
    const res = await get("127.0.0.1", `/records/${board}/eac-cpf`);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.headers["content-disposition"]).toContain("attachment");
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    const read = ok(readEacCpf(res.body));
    expect(read.version).toBe("2");
    expect(read.record).toMatchObject({
      entityType: "organization",
      authorizedName: "Invented Lighthouse Board",
      history: "Kept an invented light.",
      relations: [{ name: "Invented Harbor Board", field: "predecessors" }],
    });
    // Staff-only values and unpublished agents never.
    expect(res.body).not.toMatch(/STAFF|Unpublished|Private label|1880/);
    const v1 = await get("127.0.0.1", `/records/${board}/eac-cpf?version=1`);
    expect(ok(readEacCpf(v1.body)).version).toBe("1");
  });

  it("tells its published functions, with their public values only (S-635)", async () => {
    const res = await get("127.0.0.1", `/records/${board}/eac-cpf`);
    expect(ok(readEacCpf(res.body)).record.describedFunctions).toEqual([
      {
        term: "Keeping lights",
        dates: "1881/1949",
        note: "Lit an invented lamp.",
        href: `${PUBLIC}/records/${lights}`,
      },
    ]);
    expect(res.body).not.toMatch(/STAFF|UNMAPPED|Unpublished/);
    // Nothing through the reader for a draft agent or a record that isn't one.
    for (const id of [draft, lantern, lights]) {
      const rows = await reader.rows<{ ids: unknown }>(sql`
        SELECT public.public_agent_functions(${w.a}::uuid, ${w.a1}::uuid, ${id}::uuid, 10) AS ids`);
      expect(rows[0]?.ids ?? null).toBeNull();
    }
    // Once the link itself isn't in the function's public output, it isn't told.
    await mapFunctions([
      { field: "dates", term: "temporal" },
      { field: "description", term: "description" },
    ]);
    const after = await get("127.0.0.1", `/records/${board}/eac-cpf`);
    expect(after.statusCode).toBe(200);
    expect(after.body).not.toContain("Keeping lights");
    await mapFunctions(FUNCTION_TERMS);
  });

  it("answers a draft agent, a record that isn't an agent, an unknown one and a bad version as the unknown path's 404", async () => {
    const unknown = await get("127.0.0.1", "/no-such-path");
    for (const url of [
      `/records/${draft}/eac-cpf`,
      `/records/${lantern}/eac-cpf`,
      `/records/${newRecordId()}/eac-cpf`,
      "/records/not-an-id/eac-cpf",
      `/records/${board}/eac-cpf?version=3`,
    ]) {
      const res = await get("127.0.0.1", url);
      expect([url, res.statusCode, res.body]).toEqual([url, 404, unknown.body]);
    }
    expect((await get("localhost", `/records/${board}/eac-cpf`)).statusCode).toBe(404);
  });

  it("names no relationship when its term is shared with another field, and says some are left out", async () => {
    const current = await w.service.readDublinCoreMapping(
      { organizationId: w.a, actor: actorOf(w.root) },
      ISAAR_CPF_AGENT_PRESET.key,
    );
    const version = current.ok ? current.value.version : 0;
    ok(
      await w.service.saveDublinCoreMapping(
        { organizationId: w.a, actor: actorOf(w.root) },
        ISAAR_CPF_AGENT_PRESET.key,
        {
          entries: [
            { field: "history", term: "description" },
            { field: "predecessors", term: "relation" },
            { field: "successors", term: "relation" },
          ],
        },
        { expectedVersion: version, confirmPublished: true },
      ),
    );
    const res = await get("127.0.0.1", `/records/${board}/eac-cpf`);
    expect(res.statusCode).toBe(200);
    const read = ok(readEacCpf(res.body));
    expect(read.record.relations).toEqual([]);
    expect(res.body).toContain("left out");
  });

  it("names predecessors and successors apart under the built-in agent mapping (S-284)", async () => {
    const current = await w.service.readDublinCoreMapping(
      { organizationId: w.a, actor: actorOf(w.root) },
      ISAAR_CPF_AGENT_PRESET.key,
    );
    const version = current.ok ? current.value.version : 0;
    ok(
      await w.service.saveDublinCoreMapping(
        { organizationId: w.a, actor: actorOf(w.root) },
        ISAAR_CPF_AGENT_PRESET.key,
        { entries: AGENT_DUBLIN_CORE.entries.map((e) => ({ field: e.field, term: e.term })) },
        { expectedVersion: version, confirmPublished: true },
      ),
    );
    const res = await get("127.0.0.1", `/records/${board}/eac-cpf`);
    expect(res.statusCode, res.body).toBe(200);
    const read = ok(readEacCpf(res.body));
    expect([...read.record.relations].sort((a, b) => a.field.localeCompare(b.field))).toEqual([
      expect.objectContaining({ name: "Invented Harbor Board", field: "predecessors" }),
      expect.objectContaining({ name: "Invented Port Authority", field: "successors" }),
    ]);
    expect(res.body).not.toContain("left out");
    expect(res.body).not.toMatch(/Unpublished|Private label/);
  });
});
