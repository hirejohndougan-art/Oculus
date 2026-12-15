// The preservation history (T-144b3, D-545): a record file's PREMIS events,
// read from the logs where each was kept (its attach to this record, every
// format reading, every fixity failure and its last right check) and from
// the new insert-only table; never another record's attach of the same
// content; the same as PREMIS 3.0 XML the schema accepts; only for whoever
// may list the asset's files. Every file and person is invented.
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, type RecordId } from "@oculus/core";
import { sql } from "@oculus/db";
import {
  fileHistory,
  MAX_HISTORY_EVENTS,
  saveFileFormat,
  saveFixityCheck,
} from "@oculus/db/on-demand";
import { createService, openFileStore, type FileStore, type RecordService } from "@oculus/service";
import type { FastifyInstance } from "fastify";
import { premisSchemaProblems } from "../../core/src/premis.schema.fixtures.js";
import { actorOf } from "../../service/src/people.fixtures.js";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, SITE_HEADER, staffApiRoutes } from "./staff-api.js";
import { fullSession, INC, makeAs, makeWorld, type World } from "./staff-api.fixtures.js";
import { SAME_ORIGIN, TEST_ENV } from "./test-server.fixtures.js";

let w: World;
let dir: string;
let store: FileStore;
let service: RecordService;
let app: FastifyInstance;
let asset: RecordId;
let other: RecordId;
let fileId: string;
let otherFileId: string;
const tokens: Record<string, string> = {};

const BODY = randomBytes(2048);
const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");
const ctx = () => ({ organizationId: w.a, actor: actorOf(w.root) });

async function attach(body: Buffer, name: string, to: RecordId): Promise<string> {
  const received = await store.receive(
    w.a,
    (async function* () {
      await Promise.resolve();
      yield body;
    })(),
  );
  if (!received.ok) throw new Error(received.code);
  const version = (
    await w.db.rows<{ version: number }>(
      sql`SELECT version FROM public.records WHERE organization_id = ${w.a}::uuid AND id = ${to}::uuid`,
    )
  )[0]?.version;
  const done = await service.attachFile(ctx(), to, received.file, {
    name,
    expectedVersion: version ?? 1,
  });
  if (!done.ok) throw new Error(JSON.stringify(done.issues));
  const rows = await w.db.rows<{ id: string }>(sql`
    SELECT id::text AS id FROM public.stored_files
    WHERE organization_id = ${w.a}::uuid AND record_id = ${to}::uuid AND sha256 = ${sha(body)}`);
  return rows[0]?.id ?? "";
}

beforeAll(async () => {
  w = await makeWorld();
  dir = mkdtempSync(join(tmpdir(), "oculus-history-"));
  store = await openFileStore({ dir });
  service = createService(w.db, { files: store });
  expect(await service.bindFileStore()).toEqual({ ok: true });
  const draft = {
    kind: "digital_asset",
    mediaType: "image/tiff",
    templateKey: "t-asset",
    fields: { rights: { uri: INC } },
  };
  asset = (await makeAs(w, w.a, w.a1, { ...draft, title: "An invented scan" })) as RecordId;
  other = (await makeAs(w, w.a, w.a2, { ...draft, title: "Elsewhere" })) as RecordId;
  app = await buildServer({
    env: TEST_ENV,
    routes: staffApiRoutes({ db: w.db, service, log: () => undefined }),
  });
  tokens.root = (await fullSession(w.db, w.root, w.a)).token;
  tokens.cataloger = (await fullSession(w.db, w.cataloger, w.a)).token;
  tokens.other = (await fullSession(w.db, w.other, w.a)).token;
  tokens.stranger = (await fullSession(w.db, w.stranger, w.b)).token;
  fileId = await attach(BODY, "invented <letter> & co.tif", asset);
  otherFileId = await attach(BODY, "same bytes elsewhere.tif", other);
}, 120_000);

afterAll(async () => {
  await app.close();
  await w.db.close();
  await w.testDb.drop();
  rmSync(dir, { recursive: true, force: true });
});

async function call(url: string, as: string, site = w.a1) {
  const token = tokens[as] ?? "";
  const res = await app.inject({
    method: "GET",
    url,
    headers: {
      origin: SAME_ORIGIN.origin,
      [SITE_HEADER]: site,
      cookie: `${OCULUS_COOKIES.session}=${token}`,
      [CSRF_HEADER]: csrfTokenFor(token) ?? "",
    },
  });
  return res;
}

describe("the preservation history (T-144b3)", () => {
  it("starts with the attach to this record only, by the person who attached it", async () => {
    const history = await fileHistory(w.db, w.a, asset, fileId);
    expect(history?.file.sha256).toBe(sha(BODY));
    expect(history?.events.map((e) => e.type)).toEqual(["ingestion"]);
    expect(history?.events[0]).toMatchObject({
      outcome: "success",
      agent: `user:${w.root}`,
    });
    expect(history?.events[0]?.agentName).toEqual(expect.any(String));
    expect(history?.format).toBeNull();
    expect(history?.fixity).toBeNull();
    expect(await fileHistory(w.db, w.a, asset, otherFileId)).toBeUndefined();
    expect(await fileHistory(w.db, w.a, asset, "not-an-id")).toBeUndefined();
  });

  it("keeps every format reading, but not a request to read it again", async () => {
    const found = {
      puid: "fmt/353",
      name: "Tagged Image File Format",
      version: null,
      mediaType: "image/tiff",
      risk: "acceptable" as const,
      identifier: "oculus-signatures 1",
    };
    await saveFileFormat(w.db, w.a, sha(BODY), found, null);
    await w.db.execute(sql`
      UPDATE public.file_formats SET requested_at = clock_timestamp()
      WHERE organization_id = ${w.a}::uuid AND sha256 = ${sha(BODY)}`);
    await saveFileFormat(
      w.db,
      w.a,
      sha(BODY),
      { ...found, identifier: "siegfried 1.11.1 (default.sig)" },
      null,
    );
    const history = await fileHistory(w.db, w.a, asset, fileId);
    const readings = history?.events.filter((e) => e.type === "format identification") ?? [];
    expect(readings.map((e) => e.agent)).toEqual([
      "siegfried 1.11.1 (default.sig)",
      "oculus-signatures 1",
    ]);
    expect(readings[0]?.format).toEqual({
      puid: "fmt/353",
      name: "Tagged Image File Format",
      version: null,
      risk: "acceptable",
    });
    expect(history?.format).toMatchObject({
      puid: "fmt/353",
      identifier: "siegfried 1.11.1 (default.sig)",
    });
  });

  it("keeps every fixity failure and the last right check, newest first", async () => {
    await saveFixityCheck(w.db, w.a, sha(BODY), "missing");
    await saveFixityCheck(w.db, w.a, sha(BODY), "unreadable");
    await saveFixityCheck(w.db, w.a, sha(BODY), "ok");
    const history = await fileHistory(w.db, w.a, asset, fileId);
    const checks = history?.events.filter((e) => e.type === "fixity check") ?? [];
    expect(checks.map((e) => [e.outcome, e.code, e.location])).toEqual([
      ["success", null, "primary"],
      ["error", "unreadable", "primary"],
      ["failure", "missing", "primary"],
    ]);
    expect(history?.fixity?.outcome).toBe("ok");
    const times = history?.events.map((e) => e.at) ?? [];
    expect([...times].sort().reverse()).toEqual(times);
  });

  it("keeps the last right check when a later check failed (review)", async () => {
    const before = await fileHistory(w.db, w.a, asset, fileId);
    const ok = before?.events.find((e) => e.id.startsWith("fixity-ok:"));
    expect(ok).toBeDefined();
    await saveFixityCheck(w.db, w.a, sha(BODY), "missing");
    const after = await fileHistory(w.db, w.a, asset, fileId);
    // The same event, by the same identifier, still there below the new failure.
    expect(after?.events.find((e) => e.id === ok?.id)).toEqual(ok);
    expect(after?.events[0]).toMatchObject({ type: "fixity check", code: "missing" });
    expect(after?.fixity?.outcome).toBe("missing");
    await saveFixityCheck(w.db, w.a, sha(BODY), "ok");
  });

  it("lists the content's virus scans, a found virus as a failure", async () => {
    for (const [kind, signature, failure] of [
      ["clean", null, null],
      ["failed", null, "timeout"],
      ["infected", "Invented-Test-Signature", null],
    ] as const) {
      await w.db.execute(sql`
        INSERT INTO public.file_scan_events (organization_id, id, kind, sha256, signature, failure, actor)
        VALUES (${w.a}::uuid, ${randomUUID()}::uuid, ${kind}, ${sha(BODY)}, ${signature},
                ${failure}, 'system:scanner')`);
    }
    const history = await fileHistory(w.db, w.a, asset, fileId);
    const scans = history?.events.filter((e) => e.type === "virus check") ?? [];
    expect(scans.map((e) => [e.outcome, e.code, e.signature, e.agentName])).toEqual([
      ["failure", null, "Invented-Test-Signature", null],
      ["error", "timeout", null, null],
      ["success", null, null, null],
    ]);
  });

  it("refuses to change or remove an event", async () => {
    await w.db.execute(sql`
      INSERT INTO public.file_preservation_events (organization_id, sha256, event_type, outcome, agent, note)
      VALUES (${w.a}::uuid, ${sha(BODY)}, 'validation', 'success', 'jhove 1.28', 'Well-formed and valid')`);
    await expect(
      w.db.execute(sql`UPDATE public.file_preservation_events SET outcome = 'failure'`),
    ).rejects.toThrow(/only grows/);
    await expect(w.db.execute(sql`DELETE FROM public.file_preservation_events`)).rejects.toThrow(
      /only grows/,
    );
    await expect(
      w.db.execute(sql`
        INSERT INTO public.file_preservation_events (organization_id, sha256, event_type, outcome, agent)
        VALUES (${w.a}::uuid, ${sha(BODY)}, 'format identification', 'success', 'x')`),
    ).rejects.toThrow(/format_shape/);
  });

  it("answers staff who may list the files, as JSON and as PREMIS 3.0 XML the schema accepts", async () => {
    const json = await call(`/api/records/${asset}/files/${fileId}/history`, "root");
    expect(json.statusCode).toBe(200);
    const body = json.json<{ events: { type: string }[]; file: { sha256: string } }>();
    expect(body.file.sha256).toBe(sha(BODY));
    expect(body.events.map((e) => e.type)).toContain("validation");

    const xml = await call(`/api/records/${asset}/files/${fileId}/premis.xml`, "root");
    expect(xml.statusCode).toBe(200);
    // fileReply sends every download as application/octet-stream (D-097).
    expect(xml.headers["content-type"]).toBe("application/octet-stream");
    expect(String(xml.headers["content-disposition"])).toMatch(/^attachment;/);
    expect(xml.body).toContain(`<objectIdentifierValue>${sha(BODY)}</objectIdentifierValue>`);
    expect(xml.body).toContain("<originalName>invented &lt;letter&gt; &amp; co.tif</originalName>");
    expect(xml.body).toContain("<formatRegistryKey>fmt/353</formatRegistryKey>");
    expect(xml.body).toContain("<agentName>siegfried</agentName>");
    expect(xml.body).toContain("<agentVersion>1.11.1 (default.sig)</agentVersion>");
    // Oldest first: the attach before the last check.
    expect(xml.body.indexOf("<eventType>ingestion</eventType>")).toBeLessThan(
      xml.body.indexOf("<eventType>validation</eventType>"),
    );
    expect(await premisSchemaProblems([xml.body])).toEqual([]);
  }, 60_000);

  it("refuses everyone who may not list the asset's files, and files the asset doesn't have", async () => {
    for (const path of ["history", "premis.xml"]) {
      expect(
        (await call(`/api/records/${asset}/files/${fileId}/${path}`, "other", w.a2)).statusCode,
      ).toBe(404);
      expect(
        (await call(`/api/records/${asset}/files/${fileId}/${path}`, "stranger", w.b1)).statusCode,
      ).toBe(404);
      expect(
        (await call(`/api/records/${asset}/files/${otherFileId}/${path}`, "root")).statusCode,
      ).toBe(404);
    }
  });
  it("never reads another organization's file, and caps a long history", async () => {
    expect(await fileHistory(w.db, w.b, asset, fileId)).toBeUndefined();
    await w.db.execute(sql`
      INSERT INTO public.file_preservation_events (organization_id, sha256, event_type, outcome, agent)
      SELECT ${w.a}::uuid, ${sha(BODY)}, 'replication', 'success', 'system:test'
      FROM generate_series(1, ${MAX_HISTORY_EVENTS})`);
    const history = await fileHistory(w.db, w.a, asset, fileId);
    expect(history?.events).toHaveLength(MAX_HISTORY_EVENTS);
    expect(history?.more).toBe(true);
    // The oldest are the ones left out: the attach is gone, the newest stay.
    expect(history?.events.some((e) => e.type === "ingestion")).toBe(false);
    expect(new Set(history?.events.map((e) => e.id)).size).toBe(MAX_HISTORY_EVENTS);
  });
});
