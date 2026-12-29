// BagIt export (T-144b5, D-547): a system manager asks for a bag, the
// background job builds it in resumable steps, and what it writes is a
// valid BagIt bag (bagit-python and Oculus's BagIt profile, where they are
// installed; Oculus's own RFC 8493 checks always) whose PREMIS is valid
// PREMIS 3.0. A public bag holds only what the public site shows; a full
// bag only while the organization has full bags on. Against a fresh
// migrated database, a throwaway files folder (never OCULUS_FILES_DIR) and
// a throwaway bag folder. Every record, file and person is invented.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  appendFileSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  readlinkSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, type RecordId } from "@oculus/core";
import type { FastifyInstance } from "fastify";
import { sql } from "@oculus/db";
import { claimBag, commitBagRecord, failBag, releaseBag } from "@oculus/db/on-demand";
import { createService, openFileStore, type FileStore, type RecordService } from "@oculus/service";
import {
  ownBagProblems,
  pythonBagProblems,
  pythonBagValidatorsInstalled,
} from "../../core/src/bagit.validators.fixtures.js";
import { premisSchemaProblems } from "../../core/src/premis.schema.fixtures.js";
import { actorOf } from "../../service/src/people.fixtures.js";
import { runBagCheckCli } from "./bag-check-cli.js";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, SITE_HEADER, staffApiRoutes } from "./staff-api.js";
import {
  fullSession,
  INC,
  makeAs,
  makeWorld,
  publishAs,
  staleReauth,
  type World,
} from "./staff-api.fixtures.js";
import { SAME_ORIGIN, TEST_ENV } from "./test-server.fixtures.js";

const ORIGIN = "https://invented-society.example.org";
const PROFILE = new URL("../../../docs/bagit/oculus-bag-profile-v1.0.json", import.meta.url)
  .pathname;
const TAR = spawnSync("tar", ["--version"]).status === 0;
const PYTHON = pythonBagValidatorsInstalled();

let w: World;
let filesDir: string;
let bagDir: string;
let store: FileStore;
let service: RecordService;
let unit: RecordId;
let child: RecordId;
let asset: RecordId;
const temp: string[] = [];

const JPEG = Buffer.concat([
  Buffer.from([
    0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0,
  ]),
  Buffer.alloc(3000, 7),
  Buffer.from([0xff, 0xd9]),
]);
const TEXT = Buffer.from("An invented transcription of an invented letter.\n", "utf8");
const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
const ctx = (who = w.root) => ({ organizationId: w.a, actor: actorOf(who) });
const origin = (organizationId: string, siteId: string) =>
  organizationId === w.a && siteId === w.a1 ? ORIGIN : undefined;

async function version(id: RecordId): Promise<number> {
  const rows = await w.db.rows<{ version: number }>(
    sql`SELECT version FROM public.records WHERE organization_id = ${w.a}::uuid AND id = ${id}::uuid`,
  );
  return rows[0]?.version ?? 1;
}

async function attach(body: Buffer, name: string): Promise<void> {
  const received = await store.receive(
    w.a,
    (async function* () {
      await Promise.resolve();
      yield body;
    })(),
  );
  if (!received.ok) throw new Error(received.code);
  const done = await service.attachFile(ctx(), asset, received.file, {
    name,
    expectedVersion: await version(asset),
  });
  if (!done.ok) throw new Error(JSON.stringify(done.issues));
}

/** The unfinished bag files this process holds open (Linux; elsewhere nothing is known). */
function openParts(): string[] {
  if (!existsSync("/proc/self/fd")) return [];
  return readdirSync("/proc/self/fd").flatMap((fd) => {
    try {
      const path = readlinkSync(`/proc/self/fd/${fd}`);
      return path.startsWith(bagDir) && path.includes(".tar") ? [path] : [];
    } catch {
      return [];
    }
  });
}

/** Runs passes (each `budgetMs` of a clock that moves a second a call) until the bag is done. */
async function build(budgetMs = 60_000): Promise<number> {
  let clock = 0;
  for (let pass = 1; pass <= 200; pass++) {
    await service.buildBags({
      dir: bagDir,
      siteOrigin: origin,
      budgetMs,
      now: () => (clock += 250),
    });
    // However far it got, it leaves no bag file open.
    expect(openParts()).toEqual([]);
    const left = await w.db.rows<{ n: number }>(sql`
      SELECT count(*)::integer AS n FROM public.bag_exports
      WHERE organization_id = ${w.a}::uuid AND state IN ('waiting', 'building')`);
    if (left[0]?.n === 0) return pass;
  }
  throw new Error("the bag was never finished");
}

async function ask(input: Record<string, unknown>) {
  const asked = await service.askForBag(ctx(), input as never, origin);
  if (!asked.ok) throw new Error(JSON.stringify(asked.issues));
  return asked.value;
}

/** Unpacks a finished bag with the system's tar; returns the bag's folder. */
function unpack(name: string): string {
  const into = mkdtempSync(join(tmpdir(), "oculus-bag-out-"));
  temp.push(into);
  const run = spawnSync("tar", ["-xf", join(bagDir, `${name}.tar`), "-C", into]);
  expect(run.status).toBe(0);
  expect(readdirSync(into)).toEqual([name]);
  return join(into, name);
}

function filesUnder(dir: string, prefix = ""): string[] {
  const out: string[] = [];
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) out.push(...filesUnder(p, `${prefix}${n}/`));
    else out.push(`${prefix}${n}`);
  }
  return out.sort();
}

/** The validators' own checks, and Oculus's (S-593), of an unpacked bag and its tar file. */
async function checkBag(dir: string): Promise<void> {
  expect(ownBagProblems(dir)).toEqual([]);
  for (const path of [dir, join(bagDir, `${basename(dir)}.tar`)]) {
    const said: string[] = [];
    const io = { out: (l: string) => said.push(l), err: (l: string) => said.push(l) };
    expect([await runBagCheckCli([path], io), said]).toEqual([
      0,
      [expect.stringMatching(/^Nothing wrong found: [0-9]+ files/)],
    ]);
  }
  if (PYTHON) expect(pythonBagProblems(dir, PROFILE)).toEqual([]);
  const premis = filesUnder(dir)
    .filter((p) => p.endsWith("premis.xml"))
    .map((p) => readFileSync(join(dir, p), "utf8"));
  expect(await premisSchemaProblems(premis)).toEqual([]);
}

beforeAll(async () => {
  w = await makeWorld();
  filesDir = mkdtempSync(join(tmpdir(), "oculus-bag-files-"));
  bagDir = join(mkdtempSync(join(tmpdir(), "oculus-bag-folder-")), "bags");
  temp.push(filesDir, join(bagDir, ".."));
  store = await openFileStore({ dir: filesDir });
  service = createService(w.db, { files: store });
  expect(await service.bindFileStore()).toEqual({ ok: true });
  // Without a Dublin Core mapping nothing is public (D-096).
  for (const key of ["t-unit", "t-asset"]) {
    const mapped = await service.saveDublinCoreMapping(
      ctx(),
      key,
      { entries: [{ field: "rights", term: "rights" }] },
      { expectedVersion: 0 },
    );
    if (!mapped.ok) throw new Error(JSON.stringify(mapped.issues));
  }
  const rights = { rights: { uri: INC } };
  unit = (await makeAs(w, w.a, w.a1, {
    kind: "archival_unit",
    level: "collection",
    templateKey: "t-unit",
    title: "Invented Harbor papers",
    fields: rights,
  })) as RecordId;
  child = (await makeAs(w, w.a, w.a1, {
    kind: "archival_unit",
    level: "file",
    parentId: unit,
    templateKey: "t-unit",
    title: "Invented unpublished folder",
    fields: rights,
  })) as RecordId;
  asset = (await makeAs(w, w.a, w.a1, {
    kind: "digital_asset",
    mediaType: "image/jpeg",
    represents: unit,
    templateKey: "t-asset",
    title: "An invented scan",
    fields: rights,
  })) as RecordId;
  await attach(JPEG, "Ünïcödé harbor scan.jpg");
  await attach(TEXT, "transcription.txt");
  await publishAs(w, w.a, unit);
  await publishAs(w, w.a, asset, await version(asset));
  // Copied off-site before: the note names the organization's storage (S-1873).
  await w.db.execute(sql`
    INSERT INTO public.file_preservation_events
      (organization_id, sha256, event_type, outcome, agent, note)
    VALUES (${w.a}::uuid, ${sha(JPEG)}, 'replication', 'success', 'system:offsite-copy',
      'Copied to the organization''s off-site storage (s3.invented-storage.example).')`);
}, 120_000);

afterAll(async () => {
  await w.db.close();
  await w.testDb.drop();
  for (const d of temp) rmSync(d, { recursive: true, force: true });
});

describe("asking for a bag", () => {
  it("is for system managers only", async () => {
    const asked = await service.askForBag(
      ctx(w.cataloger),
      { scope: "site", siteId: w.a1, contents: "public" },
      origin,
    );
    expect(asked.ok).toBe(false);
    expect((await service.listBags(ctx(w.manager))).ok).toBe(false);
  });

  it("refuses what it can't build", async () => {
    const codes = async (input: Record<string, unknown>) => {
      const r = await service.askForBag(ctx(), input as never, origin);
      return r.ok ? [] : r.issues.map((i) => i.code);
    };
    expect(await codes({ scope: "everything", contents: "public", siteId: w.a1 })).toEqual([
      "invalid_value",
    ]);
    expect(
      await codes({ scope: "collection", recordId: asset, contents: "public", siteId: w.a1 }),
    ).toEqual(["not_a_collection"]);
    expect(await codes({ scope: "site", contents: "public", siteId: w.a2 })).toEqual([
      "site_not_public",
    ]);
    expect(await codes({ scope: "site", contents: "public", siteId: w.b1 })).toEqual([
      "unknown_site",
    ]);
    expect(await codes({ scope: "site", contents: "full" })).toEqual(["full_bags_off"]);
  });
});

describe("a public bag of a collection", () => {
  let name: string;
  let out: string;

  beforeAll(async () => {
    const bag = await ask({
      scope: "collection",
      recordId: unit,
      contents: "public",
      siteId: w.a1,
    });
    name = bag.name;
    // One at a time.
    const again = await service.askForBag(
      ctx(),
      { scope: "site", siteId: w.a1, contents: "public" },
      origin,
    );
    expect(again.ok ? [] : again.issues.map((i) => i.code)).toEqual(["bag_in_progress"]);
    // A run whose time ends after each record, killed once with half a step written.
    let clock = 0;
    await service.buildBags({
      dir: bagDir,
      siteOrigin: origin,
      budgetMs: 3_000,
      now: () => (clock += 500),
    });
    const first = await w.db.rows<{ records: number }>(sql`
      SELECT count(*)::integer AS records FROM public.bag_export_items
      WHERE organization_id = ${w.a}::uuid AND done`);
    // Its time ran out with some of the three records written.
    expect(first[0]?.records).toBeGreaterThanOrEqual(1);
    expect(first[0]?.records).toBeLessThan(3);
    const part = join(bagDir, `${name}.tar.part`);
    expect(existsSync(part)).toBe(true);
    appendFileSync(part, Buffer.alloc(1234, 1));
    await build(5_000);
    out = unpack(name);
  }, 120_000);

  it("is finished, counted and named as asked", async () => {
    const listed = await service.listBags(ctx());
    expect(listed.ok).toBe(true);
    const bag = listed.ok ? listed.value.find((b) => b.name === name) : undefined;
    expect(bag).toMatchObject({
      state: "done",
      scope: "collection",
      contents: "public",
      records: 2,
    });
    expect(bag?.bytes).toBe(statSync(join(bagDir, `${name}.tar`)).size);
    expect(existsSync(join(bagDir, `${name}.tar.part`))).toBe(false);
  });

  it("is a valid bag (bagit-python and the profile where installed), its PREMIS valid", async () => {
    await checkBag(out);
  });

  it("holds the published records only, as the public sees them", () => {
    const files = filesUnder(out);
    expect(files.filter((p) => p.startsWith("data/"))).toEqual(
      [
        `data/${asset}/dc.xml`,
        `data/${asset}/files.json`,
        `data/${asset}/files/file-1.jpg`,
        `data/${asset}/files/file-2.txt`,
        `data/${asset}/mets.xml`,
        `data/${asset}/premis.xml`,
        `data/${asset}/record.jsonld`,
        `data/${unit}/dc.xml`,
        // The collection's finding aid (S-539).
        `data/${unit}/ead.xml`,
        `data/${unit}/mets.xml`,
        `data/${unit}/record.jsonld`,
      ].sort(),
    );
    expect(files.some((p) => p.includes(child))).toBe(false);
    expect(readFileSync(join(out, `data/${asset}/files/file-1.jpg`))).toEqual(JPEG);
    expect(readFileSync(join(out, `data/${unit}/dc.xml`), "utf8")).toContain(
      "Invented Harbor papers",
    );
    // Never the uploaded name nor a person: those are staff data.
    const all = files.map((p) => readFileSync(join(out, p)).toString("latin1")).join("\n");
    expect(all).not.toContain("harbor scan");
    expect(all).not.toContain("transcription.txt");
    expect(all).not.toContain(w.root);
    // Nor where its other copies are kept, though that there is one is said (S-1873).
    expect(all).not.toContain("invented-storage");
    expect(readFileSync(join(out, `data/${asset}/premis.xml`), "utf8")).toContain(
      "<eventType>replication</eventType>",
    );
    const info = readFileSync(join(out, "bag-info.txt"), "utf8");
    expect(info).toContain("Oculus-Bag-Contents: public\n");
    expect(info).toContain(`External-Identifier: oculus:record:${unit}\n`);
    expect(info).toContain(`Payload-Oxum: `);
  });

  it("describes each record's folder and the whole bag in METS, and the bag in PREMIS (S-593)", () => {
    const text = (path: string) => readFileSync(join(out, path), "utf8");
    const mets = text(`data/${asset}/mets.xml`);
    expect(mets).toContain('LABEL="An invented scan" TYPE="record"');
    expect(mets).toMatch(/xlink:href="dc\.xml" MDTYPE="DC"/);
    expect(mets).toMatch(
      /<digiprovMD ID="digiprov-1"><mdRef [^>]*href="premis\.xml" MDTYPE="PREMIS"/,
    );
    expect(mets).toMatch(
      new RegExp(
        `MIMETYPE="image/jpeg" SIZE="${String(JPEG.length)}" CHECKSUM="${sha(JPEG)}"[^>]*><FLocat [^>]*href="files/file-1\\.jpg"`,
      ),
    );
    // The collection's finding aid is its description too; it has no files of its own.
    expect(text(`data/${unit}/mets.xml`)).toContain('MDTYPE="EAD"');
    expect(text(`data/${unit}/mets.xml`)).not.toContain("<fileSec>");
    const whole = text("mets.xml");
    for (const id of [unit, asset]) expect(whole).toContain(`xlink:href="data/${id}/mets.xml"`);
    expect(whole).toContain('href="premis.xml"');
    const premis = text("premis.xml");
    expect(premis).toContain('<object xsi:type="representation">');
    expect(premis).toContain("<eventType>creation</eventType>");
    expect(premis).toContain("<significantPropertiesValue>2</significantPropertiesValue>");
    expect(text("tagmanifest-sha512.txt")).toMatch(/ {2}mets\.xml\n[^]* {2}premis\.xml\n/);
  });
});

describe("full bags", () => {
  it("are off until turned on, and then hold every record and every file's name", async () => {
    const now = await service.bagSettings(ctx());
    expect(now.ok && now.value).toMatchObject({ fullBags: false, version: 0 });
    expect((await service.saveBagSettings(ctx(), { fullBags: true, version: 3 })).ok).toBe(false);
    expect(
      (await service.saveBagSettings(ctx(w.cataloger), { fullBags: true, version: 0 })).ok,
    ).toBe(false);
    const saved = await service.saveBagSettings(ctx(), { fullBags: true, version: 0 });
    expect(saved.ok && saved.value).toMatchObject({ fullBags: true, version: 1 });
    const bag = await ask({ scope: "site", contents: "full" });
    await build();
    const out = unpack(bag.name);
    await checkBag(out);
    const files = filesUnder(out);
    expect(files).toContain(`data/${child}/record.json`);
    // Not public, so its Dublin Core is the staff's own (S-593).
    const dc = readFileSync(join(out, `data/${child}/dc.xml`), "utf8");
    expect(dc).toContain("<dc:title>Invented unpublished folder</dc:title>");
    expect(dc).toContain(`<dc:rights>${INC}</dc:rights>`);
    expect(files).toContain(`data/${child}/mets.xml`);
    expect(files).toContain(`data/${asset}/files/Unicode-harbor-scan.jpg`);
    expect(files).toContain(`data/${asset}/files/transcription.txt`);
    const listed = JSON.parse(readFileSync(join(out, `data/${asset}/files.json`), "utf8")) as {
      files: { name: string; sha256: string }[];
    };
    expect(listed.files.map((f) => f.name)).toEqual([
      "Ünïcödé harbor scan.jpg",
      "transcription.txt",
    ]);
    expect(readFileSync(join(out, "bag-info.txt"), "utf8")).toContain(
      "Oculus-Bag-Contents: full\n",
    );
    const events = await w.db.rows<{ kind: string }>(sql`
      SELECT kind FROM public.bag_export_events WHERE organization_id = ${w.a}::uuid
      ORDER BY occurred_at`);
    expect(events.map((e) => e.kind)).toEqual(["asked", "full_bags_on", "asked"]);
  }, 120_000);

  it("hold a record that no longer reads, as the database has it, and say so (S-1874)", async () => {
    const [was] = await w.db.rows<{ fields: string }>(sql`
      SELECT fields::text FROM public.records WHERE organization_id = ${w.a}::uuid AND id = ${asset}::uuid`);
    // Past the database's own checks, as a row written under older rules.
    const fields = (value: string) =>
      w.db.transaction(async (tx) => {
        await tx.execute(sql`ALTER TABLE public.records DISABLE TRIGGER USER`);
        await tx.execute(sql`
          UPDATE public.records SET fields = ${value}::jsonb
          WHERE organization_id = ${w.a}::uuid AND id = ${asset}::uuid`);
        await tx.execute(sql`ALTER TABLE public.records ENABLE TRIGGER USER`);
      });
    await fields('{"Not A Key!": "An invented value"}');
    try {
      const bag = await ask({ scope: "record", recordId: asset, contents: "full" });
      await build();
      const out = unpack(bag.name);
      await checkBag(out);
      const files = filesUnder(out);
      expect(files).toContain(`data/${asset}/files/transcription.txt`);
      expect(readFileSync(join(out, "mets.xml"), "utf8")).toContain(`data/${asset}/mets.xml`);
      const record = JSON.parse(readFileSync(join(out, `data/${asset}/record.json`), "utf8")) as {
        unreadable: { code: string }[];
        row: { title: string; fields: unknown };
      };
      expect(record.unreadable.length).toBeGreaterThan(0);
      expect(record.row).toMatchObject({
        title: "An invented scan",
        fields: { "Not A Key!": "An invented value" },
      });
    } finally {
      await fields(was?.fields ?? "{}");
    }
  }, 120_000);

  it("leave out a file whose stored copy no longer matches its checksum", async () => {
    const path = filesUnder(filesDir).find((p) => p.includes(sha(TEXT)));
    expect(path).toBeDefined();
    writeFileSync(join(filesDir, path ?? ""), Buffer.alloc(TEXT.length, 0x41));
    const bag = await ask({ scope: "record", recordId: asset, contents: "full" });
    await build();
    const out = unpack(bag.name);
    await checkBag(out);
    expect(filesUnder(out)).not.toContain(`data/${asset}/files/transcription.txt`);
    const listed = JSON.parse(readFileSync(join(out, `data/${asset}/files.json`), "utf8")) as {
      files: { name: string; leftOut?: string }[];
    };
    expect(listed.files.find((f) => f.name === "transcription.txt")?.leftOut).toBe(
      "checksum_mismatch",
    );
  }, 120_000);
});

describe("the Bags routes", () => {
  let app: FastifyInstance;
  const tokens: Record<string, { token: string; sessionId: string }> = {};

  async function call(method: "GET" | "POST" | "PUT", url: string, as: string, body?: unknown) {
    const token = tokens[as]?.token ?? "";
    return await app.inject({
      method,
      url,
      headers: {
        origin: SAME_ORIGIN.origin,
        [SITE_HEADER]: w.a1,
        cookie: `${OCULUS_COOKIES.session}=${token}`,
        [CSRF_HEADER]: csrfTokenFor(token) ?? "",
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(body === undefined ? {} : { payload: JSON.stringify(body) }),
    });
  }

  beforeAll(async () => {
    app = await buildServer({
      env: TEST_ENV,
      routes: staffApiRoutes({
        db: w.db,
        service,
        log: () => undefined,
        bags: { dir: () => bagDir, siteOrigin: origin, partBytes: 4096 },
      }),
    });
    tokens.root = await fullSession(w.db, w.root, w.a);
    tokens.stale = await fullSession(w.db, w.root, w.a);
    await staleReauth(w.db, tokens.stale.sessionId, 3600);
    tokens.cataloger = await fullSession(w.db, w.cataloger, w.a);
  }, 60_000);

  afterAll(async () => {
    await app.close();
  });

  it("lists bags and the setting for system managers only", async () => {
    const listed = await call("GET", "/api/system/preservation/bags", "root");
    expect(listed.statusCode).toBe(200);
    const body = listed.json<{
      settings: { fullBags: boolean };
      available: boolean;
      bags: unknown[];
    }>();
    expect(body.settings.fullBags).toBe(true);
    expect(body.available).toBe(true);
    expect(body.bags.length).toBeGreaterThan(0);
    expect((await call("GET", "/api/system/preservation/bags", "cataloger")).statusCode).toBe(403);
  });

  it("checks a finished bag when asked, a piece at a time, and says what is wrong (S-593)", async () => {
    const one = async () => {
      const res = await call("GET", "/api/system/preservation/bags", "root");
      const list = res.json<{
        bags: {
          id: string;
          name: string;
          state: string;
          check: {
            state: string;
            done: number;
            total: number;
            problemCount: number;
            failure: string | null;
            problems: { code: string; path?: string }[];
          } | null;
        }[];
      }>().bags;
      const found = list.find((b) => b.state === "done");
      if (found === undefined) throw new Error("no finished bag");
      return found;
    };
    const bag = await one();
    expect(bag.check).toBeNull();
    const url = `/api/system/preservation/bags/${bag.id}/check`;
    expect((await call("POST", url, "cataloger", {})).statusCode).toBe(403);
    const nowhere = "/api/system/preservation/bags/2f6b8a52-3c1e-4d7a-9b2f-5e8c1a7d3b91/check";
    expect((await call("POST", nowhere, "root", {})).statusCode).toBe(404);
    expect((await call("POST", url, "root", {})).statusCode).toBe(202);
    expect((await call("POST", url, "root", {})).statusCode).toBe(409);
    // Each look at the clock moves it on: a run ends after a few files.
    let runs = 0;
    for (; runs < 100 && (await one()).check?.state === "waiting"; runs++) {
      let clock = 0;
      await service.checkBags({ dir: bagDir, budgetMs: 1_000, now: () => (clock += 100) });
    }
    expect(runs).toBeGreaterThan(2);
    const good = (await one()).check;
    expect(good).toMatchObject({ state: "passed", problemCount: 0, problems: [] });
    expect(good?.done).toBe(good?.total);

    // One byte of a file changes on the disk.
    const file = join(bagDir, `${bag.name}.tar`);
    const bytes = readFileSync(file);
    const at = bytes.indexOf("<dc:title>") + 12;
    expect(at).toBeGreaterThan(12);
    const changed = Buffer.from(bytes);
    changed[at] = (changed[at] ?? 0) ^ 1;
    writeFileSync(file, changed);
    expect((await call("POST", url, "root", {})).statusCode).toBe(202);
    expect(await service.checkBags({ dir: bagDir, budgetMs: 60_000 })).toEqual({ finished: 1 });
    expect((await one()).check).toMatchObject({
      state: "problems",
      problemCount: 1,
      problems: [
        { code: "wrong_checksum", path: expect.stringMatching(/^data\/.*dc\.xml$/) as string },
      ],
    });
    // Cut short, then gone.
    writeFileSync(file, bytes.subarray(0, bytes.length / 2));
    await call("POST", url, "root", {});
    await service.checkBags({ dir: bagDir, budgetMs: 60_000 });
    expect((await one()).check).toMatchObject({ state: "failed", failure: "broken_archive" });
    writeFileSync(file, bytes);
    await call("POST", url, "root", {});
    await service.checkBags({ dir: undefined, budgetMs: 60_000 });
    expect((await one()).check).toMatchObject({ state: "failed", failure: "bag_gone" });
  }, 120_000);

  it("asking or changing the setting needs a recent sign-in", async () => {
    const ask = { scope: "site", siteId: w.a1, contents: "public" };
    const stale = await call("POST", "/api/system/preservation/bags", "stale", ask);
    expect(stale.statusCode).toBe(403);
    expect(stale.json<{ error: string }>().error).toBe("reauthentication_required");
    const put = await call("PUT", "/api/system/preservation/bags/settings", "stale", {
      fullBags: false,
      version: 1,
    });
    expect(put.statusCode).toBe(403);
    expect((await call("POST", "/api/system/preservation/bags", "cataloger", ask)).statusCode).toBe(
      403,
    );
    expect(
      (await call("POST", "/api/system/preservation/bags", "root", { ...ask, extra: 1 }))
        .statusCode,
    ).toBe(422);
    const asked = await call("POST", "/api/system/preservation/bags", "root", ask);
    expect(asked.statusCode).toBe(202);
    expect((await call("POST", "/api/system/preservation/bags", "root", ask)).statusCode).toBe(409);
    await build();
  }, 120_000);

  it("downloads a finished bag in parts that join to the file", async () => {
    const listed = await call("GET", "/api/system/preservation/bags", "root");
    const bag = listed
      .json<{ bags: { id: string; name: string; state: string; parts: number | null }[] }>()
      .bags.find((b) => b.state === "done");
    expect(bag?.parts).toBeGreaterThan(1);
    const parts: Buffer[] = [];
    for (let part = 1; part <= (bag?.parts ?? 0); part++) {
      const got = await call(
        "GET",
        `/api/system/preservation/bags/${bag?.id ?? ""}/parts/${String(part)}`,
        "root",
      );
      expect(got.statusCode).toBe(200);
      expect(got.headers["content-type"]).toContain("application/octet-stream");
      parts.push(got.rawPayload);
    }
    expect(Buffer.concat(parts)).toEqual(readFileSync(join(bagDir, `${bag?.name ?? ""}.tar`)));
    const url = `/api/system/preservation/bags/${bag?.id ?? ""}/parts/1`;
    expect((await call("GET", url, "stale")).statusCode).toBe(403);
    expect((await call("GET", url, "cataloger")).statusCode).toBe(403);
    expect(
      (await call("GET", `/api/system/preservation/bags/${bag?.id ?? ""}/parts/999`, "root"))
        .statusCode,
    ).toBe(404);
    const events = await w.db.rows<{ n: number }>(sql`
      SELECT count(*)::integer AS n FROM public.bag_export_events
      WHERE bag_id = ${bag?.id ?? ""}::uuid AND kind = 'downloaded'`);
    expect(events[0]?.n).toBe(1);
  });
});

describe("downloads and keeping", () => {
  it("a finished bag is offered for download and logged; others are not", async () => {
    const listed = await service.listBags(ctx());
    const done = listed.ok ? listed.value.find((b) => b.state === "done") : undefined;
    expect(done).toBeDefined();
    const got = await service.bagToDownload(ctx(), done?.id ?? "", true);
    expect(got.ok && got.value.name).toBe(done?.name);
    expect((await service.bagToDownload(ctx(w.cataloger), done?.id ?? "", true)).ok).toBe(false);
    expect((await service.bagToDownload(ctx(), "not-an-id", true)).ok).toBe(false);
  });

  it("lets a bag go after its keeping time", async () => {
    const listed = await service.listBags(ctx());
    const done = listed.ok ? listed.value.find((b) => b.state === "done") : undefined;
    await w.db.execute(sql`
      UPDATE public.bag_exports SET finished_at = finished_at - interval '15 days'
      WHERE id = ${done?.id ?? ""}::uuid`);
    const result = await service.buildBags({ dir: bagDir, siteOrigin: origin });
    expect(result.removed).toBe(1);
    expect(existsSync(join(bagDir, `${done?.name ?? ""}.tar`))).toBe(false);
    const after = await service.listBags(ctx());
    expect(after.ok ? after.value.find((b) => b.id === done?.id)?.state : undefined).toBe(
      "removed",
    );
  });
});

describe.skipIf(!TAR)("the system's tar", () => {
  it("is there to unpack bags in these tests", () => {
    expect(TAR).toBe(true);
  });
});

describe("the job's own safety", () => {
  it("a run whose lease ran out can neither commit nor fail the bag", async () => {
    const asked = await ask({ scope: "record", recordId: unit, contents: "public", siteId: w.a1 });
    const first = await claimBag(w.db);
    expect(first?.id).toBe(asked.id);
    // Held: no other run takes it.
    expect(await claimBag(w.db)).toBeUndefined();
    await w.db.execute(sql`
      UPDATE public.bag_exports SET lease_until = clock_timestamp() - interval '1 second'
      WHERE id = ${asked.id}::uuid`);
    const second = await claimBag(w.db);
    expect(second?.id).toBe(asked.id);
    expect(second?.leaseToken).not.toBe(first?.leaseToken);
    if (first === undefined || second === undefined) throw new Error("not claimed");
    const committed = await w.db.transaction((tx) =>
      commitBagRecord(tx, first, unit, [], 0, { files: 0, bytes: 0 }, false),
    );
    expect(committed).toBe(false);
    expect(await failBag(w.db, first, "write_failed")).toBe(false);
    await releaseBag(w.db, second);
    await build();
    const done = await service.listBags(ctx());
    expect(done.ok ? done.value.find((b) => b.id === asked.id)?.state : undefined).toBe("done");
  }, 120_000);

  it("a run stopped between finishing the file and telling the database finishes it next time", async () => {
    const listed = await service.listBags(ctx());
    const bag = listed.ok ? listed.value.find((b) => b.state === "done") : undefined;
    if (bag === undefined) throw new Error("no finished bag");
    await w.db.execute(sql`
      UPDATE public.bag_exports
      SET state = 'building', finished_at = NULL, bytes = NULL, written_bytes = 1024,
          lease_until = NULL, lease_token = NULL
      WHERE id = ${bag.id}::uuid`);
    await w.db.execute(sql`
      INSERT INTO public.bag_export_items (organization_id, bag_id, position, record_id, done)
      VALUES (${w.a}::uuid, ${bag.id}::uuid, 1, ${unit}::uuid, true)`);
    await build();
    const after = await service.listBags(ctx());
    const again = after.ok ? after.value.find((b) => b.id === bag.id) : undefined;
    expect(again).toMatchObject({ state: "done", bytes: bag.bytes });
  }, 120_000);

  it("a public bag of nothing public fails plainly", async () => {
    const asked = await ask({ scope: "record", recordId: child, contents: "public", siteId: w.a1 });
    await build();
    const listed = await service.listBags(ctx());
    expect(listed.ok ? listed.value.find((b) => b.id === asked.id) : undefined).toMatchObject({
      state: "failed",
      failure: "nothing_public",
    });
    expect(existsSync(join(bagDir, `${asked.name}.tar.part`))).toBe(false);
  }, 120_000);

  it("turning full bags off lets finished full bags go and stops their download", async () => {
    const before = await service.listBags(ctx());
    const full = before.ok
      ? before.value.filter((b) => b.contents === "full" && b.state === "done")
      : [];
    expect(full.length).toBeGreaterThan(0);
    const settings = await service.bagSettings(ctx());
    const off = await service.saveBagSettings(ctx(), {
      fullBags: false,
      version: settings.ok ? settings.value.version : 0,
    });
    expect(off.ok).toBe(true);
    const refused = await service.bagToDownload(ctx(), full[0]?.id ?? "", true);
    expect(refused.ok ? [] : refused.issues.map((i) => i.code)).toEqual(["full_bags_off"]);
    const pass = await service.buildBags({ dir: bagDir, siteOrigin: origin });
    expect(pass.removed).toBe(full.length);
    for (const bag of full) expect(existsSync(join(bagDir, `${bag.name}.tar`))).toBe(false);
  });
});
