// Two-way Archivematica (T-144b6, D-548): a system manager sets up the
// organization's Archivematica and sends a finished bag; the background
// job copies it into a ZIP in resumable steps (a valid zipped bag:
// Python's zipfile and bagit-python where installed, Oculus's own RFC
// checks always), starts the transfer, follows it and the ingest, and
// links each file to what Archivematica preserved from the AIP's METS.
// Against a fake Archivematica (the gate can't run a real one), a fresh
// migrated database and throwaway folders (never OCULUS_FILES_DIR).
// Every record, file, person, address and key is invented.
import { spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, type RecordId } from "@oculus/core";
import { ArchivematicaTransportError } from "@oculus/core/archivematica";
import type { FastifyInstance } from "fastify";
import { loadSecretKeyring, sql } from "@oculus/db";
import {
  createService,
  openFileStore,
  type ArchivematicaClient,
  type ArchivematicaReply,
  type FileStore,
  type RecordService,
} from "@oculus/service";
import {
  ownBagProblems,
  pythonBagProblems,
  pythonBagValidatorsInstalled,
} from "../../core/src/bagit.validators.fixtures.js";
import { actorOf } from "../../service/src/people.fixtures.js";
import {
  archivematicaFolder,
  archivematicaFolderFor,
  hasOwnArchivematicaFolder,
  archivematicaHostAllowed,
  archivematicaHosts,
  httpsArchivematicaClient,
} from "./archivematica-transport.js";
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
const DASHBOARD = "https://am.invented-society.example.org";
const STORAGE = "https://ss.invented-society.example.org:8000";
const LOCATION = "5a4b3c2d-1e0f-4a9b-8c7d-6e5f4a3b2c1d";
const PROFILE = new URL("../../../docs/bagit/oculus-bag-profile-v1.0.json", import.meta.url)
  .pathname;
const PYTHON = spawnSync("python3", ["-I", "-c", "import zipfile"]).status === 0;
const VALIDATORS = pythonBagValidatorsInstalled();
const DASHBOARD_KEY = "0123456789abcdef0123456789abcdef0123dash";
const STORAGE_KEY = "0123456789abcdef0123456789abcdef0123stor";

let w: World;
let store: FileStore;
let service: RecordService;
let bagDir: string;
let transferDir: string;
let asset: RecordId;
let unit: RecordId;
let bagId: string;
let bagName: string;
const keyring = loadSecretKeyring({ OCULUS_SECRET_KEY: randomBytes(32).toString("base64url") });
const temp: string[] = [];

const JPEG = Buffer.concat([
  Buffer.from([
    0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0,
  ]),
  Buffer.alloc(300_000, 7),
  Buffer.from([0xff, 0xd9]),
]);
const TEXT = Buffer.from("An invented transcription of an invented letter.\n", "utf8");
const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
const ctx = (who = w.root) => ({ organizationId: w.a, actor: actorOf(who) });
const origin = (organizationId: string, siteId: string) =>
  organizationId === w.a && siteId === w.a1 ? ORIGIN : undefined;
const allowed = (url: string) =>
  archivematicaHostAllowed(url, [
    "am.invented-society.example.org",
    "ss.invented-society.example.org:8000",
  ]);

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

/**
 * A fake Archivematica: the Dashboard starts transfers and reports them
 * processing, waiting for a person, then complete; the Storage Service has
 * the AIP (and a DIP) and serves a METS made from the ZIP Oculus wrote.
 */
class FakeArchivematica implements ArchivematicaClient {
  readonly calls: { method: string; url: string; authorization: string; body?: unknown }[] = [];
  transferUuid = "7d6c5b4a-3f2e-4d1c-8b0a-9e8f7d6c5b4a";
  aipUuid = "8e7d6c5b-4a3f-4e2d-9c1b-0a9f8e7d6c5b";
  dipUuid = "9f8e7d6c-5b4a-4f3e-8d2c-1b0a9f8e7d6c";
  transferAnswers: unknown[] = [
    { status: "PROCESSING" },
    { status: "USER_INPUT" },
    { status: "COMPLETE", sip_uuid: this.aipUuid },
  ];
  ingestAnswers: unknown[] = [
    { status: "PROCESSING" },
    { status: "COMPLETE", sip_uuid: this.aipUuid },
  ];
  /** Errors to throw on the next POST, in order. */
  sendErrors: ArchivematicaTransportError[] = [];
  sendStatus = 201;
  dipStored = true;
  /** The ZIP's contents unpacked when the METS is asked for. */
  unpacked: string | undefined;
  metsMadeFrom: string[] = [];

  json(
    method: "GET" | "POST",
    url: string,
    authorization: string,
    body: unknown,
  ): Promise<ArchivematicaReply> {
    this.calls.push({ method, url, authorization, ...(body === undefined ? {} : { body }) });
    if (method === "POST" && url === `${DASHBOARD}/api/v2beta/package`) {
      const error = this.sendErrors.shift();
      if (error !== undefined) return Promise.reject(error);
      return Promise.resolve({ status: this.sendStatus, json: { id: this.transferUuid } });
    }
    if (url === `${DASHBOARD}/api/transfer/status/${this.transferUuid}/`) {
      const json =
        this.transferAnswers.length > 1 ? this.transferAnswers.shift() : this.transferAnswers[0];
      return Promise.resolve({ status: 200, json });
    }
    if (url === `${DASHBOARD}/api/ingest/status/${this.aipUuid}/`) {
      const json =
        this.ingestAnswers.length > 1 ? this.ingestAnswers.shift() : this.ingestAnswers[0];
      return Promise.resolve({ status: 200, json });
    }
    if (url === `${STORAGE}/api/v2/file/${this.aipUuid}/`) {
      return Promise.resolve({
        status: 200,
        json: {
          uuid: this.aipUuid,
          package_type: "AIP",
          status: "UPLOADED",
          current_path: `8e7d/6c5b/${bagName}-${this.aipUuid}.7z`,
          related_packages: this.dipStored ? [`/api/v2/file/${this.dipUuid}/`] : [],
        },
      });
    }
    if (url === `${STORAGE}/api/v2/file/${this.dipUuid}/`) {
      return Promise.resolve({
        status: 200,
        json: { uuid: this.dipUuid, package_type: "DIP", status: "UPLOADED", current_path: "dip" },
      });
    }
    return Promise.resolve({ status: 404 });
  }

  download(
    url: string,
    authorization: string,
    _signal: AbortSignal,
    _timeoutMs: number,
    _maxBytes: number,
    chunk: (bytes: Uint8Array) => boolean,
  ): Promise<ArchivematicaReply> {
    this.calls.push({ method: "GET", url, authorization });
    const metsPath = `${bagName}-${this.aipUuid}/data/METS.${this.aipUuid}.xml`;
    if (
      url !==
      `${STORAGE}/api/v2/file/${this.aipUuid}/extract_file/?relative_path_to_file=${encodeURIComponent(metsPath)}`
    ) {
      return Promise.resolve({ status: 404 });
    }
    // Handed on in small pieces, as a large METS arrives.
    const bytes = Buffer.from(this.mets(), "utf8");
    for (let at = 0; at < bytes.length; at += 997) chunk(bytes.subarray(at, at + 997));
    return Promise.resolve({ status: 200 });
  }

  /** METS for every payload file in the unpacked ZIP: the first by its path, the rest renamed. */
  private mets(): string {
    const dir = this.unpacked;
    if (dir === undefined) throw new Error("nothing unpacked");
    const files = filesUnder(join(dir, bagName)).filter((p) => /^data\/[^/]+\/files\//.test(p));
    this.metsMadeFrom = files;
    const objects = files.map((p, i) => {
      const uuid = `00000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`;
      const name =
        i === 0
          ? `%transferDirectory%objects/${p}`
          : `%transferDirectory%objects/renamed-${String(i)}.bin`;
      return `<mets:amdSec ID="amdSec_${String(i + 1)}"><mets:techMD><mets:mdWrap MDTYPE="PREMIS:OBJECT"><mets:xmlData>
  <premis:object xsi:type="premis:file"><premis:objectIdentifier><premis:objectIdentifierType>UUID</premis:objectIdentifierType>
  <premis:objectIdentifierValue>${uuid}</premis:objectIdentifierValue></premis:objectIdentifier>
  <premis:objectCharacteristics><premis:fixity><premis:messageDigestAlgorithm>sha256</premis:messageDigestAlgorithm>
  <premis:messageDigest>${sha(readFileSync(join(dir, bagName, p)))}</premis:messageDigest></premis:fixity></premis:objectCharacteristics>
  <premis:originalName>${name}</premis:originalName></premis:object></mets:xmlData></mets:mdWrap></mets:techMD></mets:amdSec>`;
    });
    const group = files.map(
      (_, i) => `<mets:file ID="f${String(i + 1)}" ADMID="amdSec_${String(i + 1)}"/>`,
    );
    return `<?xml version="1.0" encoding="UTF-8"?>
<mets:mets xmlns:mets="http://www.loc.gov/METS/" xmlns:premis="http://www.loc.gov/premis/v3" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
${objects.join("\n")}
<mets:fileSec><mets:fileGrp USE="original">${group.join("")}</mets:fileGrp></mets:fileSec></mets:mets>`;
  }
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

/** Unpacks a ZIP with Python's zipfile (testzip first); returns the folder. */
function unzip(path: string): string {
  const into = mkdtempSync(join(tmpdir(), "oculus-am-out-"));
  temp.push(into);
  const run = spawnSync(
    "python3",
    [
      "-I",
      "-c",
      "import sys, zipfile; z = zipfile.ZipFile(sys.argv[1]); bad = z.testzip(); assert bad is None, bad; z.extractall(sys.argv[2])",
      path,
      into,
    ],
    { encoding: "utf8" },
  );
  expect(run.stderr).toBe("");
  expect(run.status).toBe(0);
  return into;
}

async function transferRow() {
  const rows = await w.db.rows<{
    state: string;
    failure: string | null;
    waiting_for_person: boolean;
    send_tried_at: string | null;
  }>(sql`
    SELECT state, failure, waiting_for_person, send_tried_at::text FROM public.archivematica_transfers
    WHERE organization_id = ${w.a}::uuid ORDER BY asked_at DESC LIMIT 1`);
  return rows[0];
}

/** The organization's transfers, newest first. */
async function transferIds(): Promise<string[]> {
  const rows = await w.db.rows<{ id: string }>(sql`
    SELECT id::text FROM public.archivematica_transfers WHERE organization_id = ${w.a}::uuid
    ORDER BY asked_at DESC`);
  return rows.map((r) => r.id);
}

/** Lets the transfer be looked at again at once (the pass waits 4 minutes between questions). */
async function due(): Promise<void> {
  await w.db.execute(sql`
    UPDATE public.archivematica_transfers SET next_at = clock_timestamp() - interval '1 second'
    WHERE organization_id = ${w.a}::uuid`);
}

async function pass(fake: ArchivematicaClient, budgetMs = 60_000, dir = () => transferDir) {
  let clock = 0;
  await due();
  return service.runArchivematica({
    dir,
    bagDir: () => bagDir,
    client: fake,
    keyring,
    budgetMs,
    now: () => (clock += 250),
  });
}

async function saveSettings(extra: Record<string, unknown> = {}) {
  const now = await service.archivematicaSettings(ctx(), true);
  if (!now.ok) throw new Error("settings");
  const saved = await service.saveArchivematicaSettings(
    ctx(),
    {
      enabled: true,
      dashboardUrl: DASHBOARD,
      dashboardUser: "archivist",
      ...(now.value.version === 0 ? { dashboardKey: DASHBOARD_KEY, storageKey: STORAGE_KEY } : {}),
      storageUrl: STORAGE,
      storageUser: "storage-archivist",
      locationUuid: LOCATION,
      locationPath: "oculus",
      processingConfig: "automated",
      version: now.value.version,
      ...extra,
    },
    keyring,
    allowed,
  );
  if (!saved.ok) throw new Error(JSON.stringify(saved.issues));
  return saved.value;
}

/** Another organization's own Archivematica, on (S-540). */
async function saveSettingsFor(org: World["a"]): Promise<string> {
  const saved = await service.saveArchivematicaSettings(
    { organizationId: org, actor: actorOf(w.root) },
    {
      enabled: true,
      dashboardUrl: DASHBOARD,
      dashboardUser: "archivist",
      dashboardKey: DASHBOARD_KEY,
      storageKey: STORAGE_KEY,
      storageUrl: STORAGE,
      storageUser: "storage-archivist",
      locationUuid: LOCATION,
      locationPath: "",
      processingConfig: "automated",
      version: 0,
    },
    keyring,
    allowed,
  );
  if (!saved.ok) throw new Error(JSON.stringify(saved.issues));
  return org;
}

async function send(): Promise<string> {
  // The same bag each time: said again on purpose (S-540).
  const sent = await service.sendBagToArchivematica(ctx(), bagId, true, { again: true });
  if (!sent.ok) throw new Error(JSON.stringify(sent.issues));
  return sent.value.id;
}

beforeAll(async () => {
  w = await makeWorld();
  const filesDir = mkdtempSync(join(tmpdir(), "oculus-am-files-"));
  bagDir = join(mkdtempSync(join(tmpdir(), "oculus-am-bags-")), "bags");
  transferDir = mkdtempSync(join(tmpdir(), "oculus-am-transfers-"));
  temp.push(filesDir, join(bagDir, ".."), transferDir);
  store = await openFileStore({ dir: filesDir });
  service = createService(w.db, { files: store });
  expect(await service.bindFileStore()).toEqual({ ok: true });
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
    title: "Invented Lighthouse papers",
    fields: rights,
  })) as RecordId;
  asset = (await makeAs(w, w.a, w.a1, {
    kind: "digital_asset",
    mediaType: "image/jpeg",
    represents: unit,
    templateKey: "t-asset",
    title: "An invented lighthouse scan",
    fields: rights,
  })) as RecordId;
  await attach(JPEG, "lighthouse scan.jpg");
  await attach(TEXT, "transcription.txt");
  await publishAs(w, w.a, unit);
  await publishAs(w, w.a, asset, await version(asset));
  const asked = await service.askForBag(
    ctx(),
    { scope: "collection", recordId: unit, contents: "public", siteId: w.a1 },
    origin,
  );
  if (!asked.ok) throw new Error(JSON.stringify(asked.issues));
  bagId = asked.value.id;
  bagName = asked.value.name;
  let clock = 0;
  for (let i = 0; i < 50; i++) {
    await service.buildBags({
      dir: bagDir,
      siteOrigin: origin,
      budgetMs: 60_000,
      now: () => (clock += 250),
    });
    const listed = await service.listBags(ctx());
    if (listed.ok && listed.value.find((b) => b.id === bagId)?.state === "done") break;
  }
}, 120_000);

afterAll(async () => {
  await w.db.close();
  await w.testDb.drop();
  for (const d of temp) rmSync(d, { recursive: true, force: true });
});

describe("the settings", () => {
  it("are for system managers only, and refuse what isn't right", async () => {
    expect((await service.archivematicaSettings(ctx(w.cataloger), true)).ok).toBe(false);
    const bad = await service.saveArchivematicaSettings(
      ctx(),
      {
        enabled: true,
        dashboardUrl: "http://am.invented-society.example.org",
        dashboardUser: "a:b",
        dashboardKey: "short",
        storageUrl: "https://elsewhere.invented.example.org",
        storageUser: "ok",
        storageKey: STORAGE_KEY,
        locationUuid: "not-a-uuid",
        locationPath: "../up",
        processingConfig: "bad name",
        version: 0,
      },
      keyring,
      allowed,
    );
    expect(bad.ok ? [] : bad.issues.map((i) => `${String(i.path[0])}:${i.code}`).sort()).toEqual(
      [
        "dashboardKey:invalid_value",
        "dashboardUrl:invalid_url",
        "dashboardUser:invalid_value",
        "locationPath:invalid_value",
        "locationUuid:invalid_value",
        "processingConfig:invalid_value",
        "storageUrl:host_not_allowed",
      ].sort(),
    );
    // Both keys the first time.
    const noKeys = await service.saveArchivematicaSettings(
      ctx(),
      {
        enabled: true,
        dashboardUrl: DASHBOARD,
        dashboardUser: "archivist",
        storageUrl: STORAGE,
        storageUser: "archivist",
        locationUuid: LOCATION,
        locationPath: "",
        processingConfig: "automated",
        version: 0,
      },
      keyring,
      allowed,
    );
    expect(noKeys.ok ? [] : noKeys.issues.map((i) => i.code)).toEqual(["required"]);
  });

  it("keep the keys sealed and show only their last four characters", async () => {
    const saved = await saveSettings();
    expect(saved).toMatchObject({
      enabled: true,
      dashboardKeyHint: "dash",
      storageKeyHint: "stor",
      version: 1,
    });
    expect(JSON.stringify(saved)).not.toContain(DASHBOARD_KEY);
    const rows = await w.db.rows<{ k: Buffer }>(sql`
      SELECT dashboard_key_sealed AS k FROM public.archivematica_settings WHERE organization_id = ${w.a}::uuid`);
    expect(Buffer.from(rows[0]?.k ?? Buffer.alloc(0)).toString("latin1")).not.toContain(
      DASHBOARD_KEY,
    );
    // A save without keys keeps them.
    expect((await saveSettings()).dashboardKeyHint).toBe("dash");
  });
});

describe("sending a bag", () => {
  const fake = new FakeArchivematica();
  let transferId: string;

  beforeAll(async () => {
    transferId = await send();
    // One at a time.
    const again = await service.sendBagToArchivematica(ctx(), bagId, true);
    expect(again.ok ? [] : again.issues.map((i) => i.code)).toEqual(["transfer_in_progress"]);
    // A pass with almost no time copies a step and stops; a half-written
    // step a killed run left is cut away by the next.
    let clock = 0;
    await w.db.execute(sql`UPDATE public.archivematica_transfers SET next_at = clock_timestamp()`);
    await service.runArchivematica({
      dir: () => transferDir,
      bagDir: () => bagDir,
      client: fake,
      keyring,
      budgetMs: 2_400,
      now: () => (clock += 400),
    });
    const part = join(transferDir, w.a, `${bagName}--${transferId}.zip.part`);
    expect(existsSync(part)).toBe(true);
    appendFileSync(part, Buffer.alloc(777, 3));
    expect((await transferRow())?.state).toBe("copying");
    // Not reached the first time: tried again, never "unknown".
    fake.sendErrors.push(new ArchivematicaTransportError("not_connected"));
    for (let i = 0; i < 40 && (await transferRow())?.state === "copying"; i++)
      await pass(fake, 2_400);
    expect((await transferRow())?.state).toBe("sending");
    await pass(fake);
    expect((await transferRow())?.send_tried_at).toBeNull();
    await pass(fake);
    expect((await transferRow())?.state).toBe("transferring");
  }, 120_000);

  it("writes a valid zipped bag where the location finds it", () => {
    const zip = join(transferDir, w.a, `${bagName}--${transferId}.zip`);
    expect(existsSync(zip)).toBe(true);
    expect(existsSync(`${zip}.part`)).toBe(false);
    expect(statSync(zip).mode & 0o777).toBe(0o640);
    if (!PYTHON) return;
    const out = unzip(zip);
    fake.unpacked = out;
    expect(readdirSync(out)).toEqual([bagName]);
    const bag = join(out, bagName);
    expect(ownBagProblems(bag)).toEqual([]);
    if (VALIDATORS) expect(pythonBagProblems(bag, PROFILE)).toEqual([]);
    expect(readFileSync(join(bag, `data/${asset}/files/file-1.jpg`))).toEqual(JPEG);
  });

  it("starts the transfer from the location, approved, with the organization's key", () => {
    const posts = fake.calls.filter((c) => c.method === "POST");
    expect(posts).toHaveLength(2);
    const body = posts[1]?.body as Record<string, unknown>;
    expect(body).toMatchObject({
      name: bagName,
      type: "zipped bag",
      processing_config: "automated",
      auto_approve: true,
      accession: `oculus:bag:${bagId}`,
    });
    expect(Buffer.from(String(body.path), "base64").toString("utf8")).toBe(
      `${LOCATION}:oculus/${w.a}/${bagName}--${transferId}.zip`,
    );
    expect(posts[1]?.authorization).toBe(`ApiKey archivist:${DASHBOARD_KEY}`);
  });

  it("follows the transfer and the ingest, saying when a person must choose", async () => {
    await pass(fake);
    expect((await transferRow())?.waiting_for_person).toBe(false);
    await pass(fake);
    expect((await transferRow())?.waiting_for_person).toBe(true);
    await pass(fake);
    expect((await transferRow())?.state).toBe("ingesting");
    await pass(fake);
    expect((await transferRow())?.state).toBe("ingesting");
    fake.unpacked ??= unzip(join(transferDir, w.a, `${bagName}--${transferId}.zip`));
    await pass(fake);
    expect((await transferRow())?.state).toBe("done");
    const storageCalls = fake.calls.filter((c) => c.url.startsWith(STORAGE));
    expect(
      storageCalls.every((c) => c.authorization === `ApiKey storage-archivist:${STORAGE_KEY}`),
    ).toBe(true);
  });

  it("links each file sent to what Archivematica preserved, and the DIP", async () => {
    const listed = await service.listArchivematicaTransfers(ctx());
    const t = listed.ok ? listed.value.find((x) => x.id === transferId) : undefined;
    expect(t).toMatchObject({
      state: "done",
      aipUuid: fake.aipUuid,
      dipUuid: fake.dipUuid,
      sentFiles: 2,
      linkedFiles: 2,
      lookingForDip: false,
    });
    // The ZIP is let go of once the AIP is stored; the file list too.
    expect(existsSync(join(transferDir, w.a, `${bagName}--${transferId}.zip`))).toBe(false);
    const left = await w.db.rows<{ n: number }>(sql`
      SELECT count(*)::integer AS n FROM public.archivematica_transfer_files WHERE organization_id = ${w.a}::uuid`);
    expect(left[0]?.n).toBe(0);
    const files = await service.listFiles(ctx(), asset);
    if (!files.ok) throw new Error("files");
    const jpeg = files.value.find((f) => f.sha256 === sha(JPEG));
    const history = await service.fileHistory(ctx(), asset, jpeg?.id ?? "");
    expect(history.ok && history.value.archivematica).toEqual([
      expect.objectContaining({
        aipUuid: fake.aipUuid,
        fileUuid: "00000000-0000-4000-8000-000000000001",
        dipUuid: fake.dipUuid,
      }),
    ]);
    // The second file, renamed by Archivematica, was matched by its SHA-256.
    const text = files.value.find((f) => f.sha256 === sha(TEXT));
    const second = await service.fileHistory(ctx(), asset, text?.id ?? "");
    expect(second.ok && second.value.archivematica[0]?.fileUuid).toBe(
      "00000000-0000-4000-8000-000000000002",
    );
    const events = await w.db.rows<{ kind: string }>(sql`
      SELECT kind FROM public.archivematica_events WHERE organization_id = ${w.a}::uuid AND transfer_id = ${transferId}::uuid
      ORDER BY occurred_at`);
    expect(events.map((e) => e.kind)).toEqual(["asked", "sent", "stored", "linked", "dip_found"]);
  });
});

describe("when things go wrong", () => {
  async function fresh(fake: FakeArchivematica): Promise<void> {
    await send();
    for (let i = 0; i < 40 && (await transferRow())?.state === "copying"; i++) await pass(fake);
  }

  it("never sends twice when it can't tell whether the first send arrived", async () => {
    const fake = new FakeArchivematica();
    fake.sendErrors.push(new ArchivematicaTransportError("timeout"));
    await fresh(fake);
    await pass(fake);
    expect(await transferRow()).toMatchObject({ state: "failed", failure: "send_unknown" });
    expect(fake.calls.filter((c) => c.method === "POST")).toHaveLength(1);
    // Its file is kept (Archivematica may still be copying it), for 14 days.
    const id = (await transferIds())[0] ?? "";
    expect(readdirSync(join(transferDir, w.a))).toContain(`${bagName}--${id}.zip`);
    await w.db.execute(sql`
      UPDATE public.archivematica_transfers SET finished_at = clock_timestamp() - interval '15 days'
      WHERE organization_id = ${w.a}::uuid AND id = ${id}::uuid`);
    await pass(fake);
    expect(readdirSync(join(transferDir, w.a))).not.toContain(`${bagName}--${id}.zip`);
  }, 60_000);

  it("tries again to delete a transfer file it couldn't, and never says it is gone (S-1870)", async () => {
    const fake = new FakeArchivematica();
    fake.sendErrors.push(new ArchivematicaTransportError("timeout"));
    await fresh(fake);
    await pass(fake);
    const id = (await transferIds())[0] ?? "";
    const zip = join(transferDir, w.a, `${bagName}--${id}.zip`);
    const bytes = readFileSync(zip);
    await w.db.execute(sql`
      UPDATE public.archivematica_transfers SET finished_at = clock_timestamp() - interval '15 days'
      WHERE organization_id = ${w.a}::uuid AND id = ${id}::uuid`);
    const removedAt = async () =>
      (
        await w.db.rows<{ at: string | null }>(sql`
          SELECT file_removed_at::text AS at FROM public.archivematica_transfers
          WHERE organization_id = ${w.a}::uuid AND id = ${id}::uuid`)
      )[0]?.at;
    // A name that can't be deleted now (a folder in its place).
    rmSync(zip);
    mkdirSync(zip);
    await pass(fake);
    expect(await removedAt()).toBeNull();
    rmSync(zip, { recursive: true });
    writeFileSync(zip, bytes);
    await pass(fake);
    expect(existsSync(zip)).toBe(false);
    expect(await removedAt()).not.toBeNull();
  }, 60_000);

  it("ends a transfer whose runs are killed again and again, so the next can be sent (S-1871)", async () => {
    const fake = new FakeArchivematica();
    const killed = async (id: string) => {
      // As runs that took it up and were stopped before they could say anything.
      await w.db.execute(sql`
        UPDATE public.archivematica_transfers SET attempts = 12
        WHERE organization_id = ${w.a}::uuid AND id = ${id}::uuid`);
      await pass(fake);
      return transferRow();
    };
    expect(await killed(await send())).toMatchObject({ state: "failed", failure: "no_progress" });
    // One Archivematica has goes on: only its time ends it.
    const sent = await send();
    for (let i = 0; i < 40 && (await transferRow())?.state !== "transferring"; i++)
      await pass(fake);
    expect(await killed(sent)).toMatchObject({ failure: null });
    await w.db.execute(sql`
      UPDATE public.archivematica_transfers
      SET attempts = 12, sent_at = clock_timestamp() - interval '10 days',
          next_at = clock_timestamp() - interval '1 second'
      WHERE organization_id = ${w.a}::uuid AND id = ${sent}::uuid`);
    const asked = fake.calls.length;
    await service.runArchivematica({
      dir: () => transferDir,
      bagDir: () => bagDir,
      client: fake,
      keyring,
      budgetMs: 60_000,
    });
    expect(await transferRow()).toMatchObject({ state: "failed", failure: "timed_out" });
    expect(fake.calls).toHaveLength(asked);
  }, 120_000);

  it("waits out a page that isn't Archivematica's answer (S-1871)", async () => {
    const fake = new FakeArchivematica();
    await fresh(fake);
    await pass(fake);
    fake.transferAnswers = [undefined];
    await pass(fake);
    expect(await transferRow()).toMatchObject({ state: "transferring", failure: null });
    await w.db.execute(sql`
      UPDATE public.archivematica_transfers SET state = 'failed', failure = 'unreachable', finished_at = clock_timestamp()
      WHERE organization_id = ${w.a}::uuid AND state NOT IN ('done', 'failed')`);
  }, 120_000);

  it("fails on a refused key, a failed transfer, or Archivematica turned off", async () => {
    const refused = new FakeArchivematica();
    refused.sendStatus = 403;
    await fresh(refused);
    await pass(refused);
    expect(await transferRow()).toMatchObject({ state: "failed", failure: "key_refused" });

    const failing = new FakeArchivematica();
    failing.transferAnswers = [{ status: "FAILED" }];
    await fresh(failing);
    await pass(failing);
    await pass(failing);
    expect(await transferRow()).toMatchObject({ state: "failed", failure: "transfer_failed" });

    const off = new FakeArchivematica();
    await send();
    await saveSettings({ enabled: false });
    await pass(off);
    expect(await transferRow()).toMatchObject({ state: "failed", failure: "archivematica_off" });
    expect(off.calls).toEqual([]);
    const refusedSend = await service.sendBagToArchivematica(ctx(), bagId, true);
    expect(refusedSend.ok ? [] : refusedSend.issues.map((i) => i.code)).toEqual([
      "archivematica_off",
    ]);
    await saveSettings({ enabled: true });
  }, 120_000);

  it("fails when the bag's file is gone, without touching Archivematica", async () => {
    const again = new FakeArchivematica();
    await w.db.execute(sql`
      UPDATE public.archivematica_transfers SET state = 'failed', failure = 'unreachable', finished_at = clock_timestamp()
      WHERE organization_id = ${w.a}::uuid AND state NOT IN ('done', 'failed')`);
    await send();
    await service.runArchivematica({
      dir: () => transferDir,
      bagDir: () => join(bagDir, "..", "missing"),
      client: again,
      keyring,
      budgetMs: 60_000,
    });
    expect(await transferRow()).toMatchObject({ state: "failed", failure: "bag_gone" });
    expect(again.calls).toEqual([]);
  }, 120_000);

  it("finishes a copy a run renamed but never recorded", async () => {
    const fake = new FakeArchivematica();
    const id = await send();
    for (let i = 0; i < 40 && (await transferRow())?.state === "copying"; i++) await pass(fake);
    expect((await transferRow())?.state).toBe("sending");
    // As if the run had been killed between the rename and its record:
    // copying, committed up to the last entry, the file already renamed.
    await w.db.execute(sql`
      UPDATE public.archivematica_transfers t
      SET state = 'copying', zip_bytes = (
        SELECT max(f.local_offset + 30 + octet_length(f.name) + 20 + f.byte_size + 24)
        FROM public.archivematica_transfer_files f
        WHERE f.organization_id = t.organization_id AND f.transfer_id = t.id)
      WHERE organization_id = ${w.a}::uuid AND id = ${id}::uuid`);
    const zip = join(transferDir, w.a, `${bagName}--${id}.zip`);
    expect(existsSync(zip)).toBe(true);
    await pass(fake);
    expect((await transferRow())?.state).toBe("sending");
    expect(existsSync(`${zip}.part`)).toBe(false);
    if (PYTHON) expect(readdirSync(unzip(zip))).toEqual([bagName]);
    await w.db.execute(sql`
      UPDATE public.archivematica_transfers SET state = 'failed', failure = 'unreachable', finished_at = clock_timestamp()
      WHERE organization_id = ${w.a}::uuid AND id = ${id}::uuid`);
  }, 120_000);

  it("keeps looking for a DIP for 30 days only", async () => {
    const fake = new FakeArchivematica();
    fake.dipStored = false;
    await send();
    for (let i = 0; i < 40 && (await transferRow())?.state !== "done"; i++) {
      if (
        (await transferRow())?.state === "linking" ||
        (await transferRow())?.state === "ingesting"
      ) {
        const ids = await transferIds();
        fake.unpacked ??= unzip(join(transferDir, w.a, `${bagName}--${ids[0] ?? ""}.zip`));
      }
      await pass(fake);
    }
    const listed = await service.listArchivematicaTransfers(ctx());
    expect(listed.ok && listed.value[0]).toMatchObject({
      state: "done",
      dipUuid: null,
      lookingForDip: true,
    });
    fake.dipStored = true;
    await pass(fake);
    const found = await service.listArchivematicaTransfers(ctx());
    expect(found.ok && found.value[0]).toMatchObject({
      dipUuid: fake.dipUuid,
      lookingForDip: false,
    });
  }, 120_000);

  it("refuses a full bag while full bags are off, or without a two-step method", async () => {
    await w.db.execute(sql`
      UPDATE public.archivematica_transfers SET state = 'failed', failure = 'unreachable', finished_at = clock_timestamp()
      WHERE organization_id = ${w.a}::uuid AND state NOT IN ('done', 'failed')`);
    const full = "6c5b4a3f-2e1d-4c0b-9a8f-7e6d5c4b3a29";
    await w.db.execute(sql`
      INSERT INTO public.bag_exports (organization_id, id, scope, contents, state, name, asked_by,
        finished_at, bytes)
      VALUES (${w.a}::uuid, ${full}::uuid, 'site', 'full', 'done',
        'oculus-bag-20261215T110000Z-0f1e2d3c', ${actorOf(w.root)}, clock_timestamp(), 10240)`);
    const codes = async (twoStep: boolean) => {
      const r = await service.sendBagToArchivematica(ctx(), full, twoStep);
      return r.ok ? [] : r.issues.map((i) => i.code);
    };
    expect(await codes(true)).toEqual(["full_bags_off"]);
    const on = await service.saveBagSettings(ctx(), { fullBags: true, version: 0 });
    expect(on.ok).toBe(true);
    expect(await codes(false)).toEqual(["two_step_required"]);
    expect(await codes(true)).toEqual([]);
  });

  it("doesn't send a full bag once full bags are turned off (S-1872)", async () => {
    // Asked for in the test above, while they were on; its file is ready to be sent.
    const fake = new FakeArchivematica();
    await w.db.execute(sql`
      UPDATE public.archivematica_transfers SET state = 'sending'
      WHERE organization_id = ${w.a}::uuid AND state NOT IN ('done', 'failed')`);
    const off = await service.saveBagSettings(ctx(), { fullBags: false, version: 1 });
    expect(off.ok).toBe(true);
    await pass(fake);
    expect(fake.calls).toEqual([]);
    expect(await transferRow()).toMatchObject({ state: "failed", failure: "full_bags_off" });
  });

  it("asks for a key again when its address changes", async () => {
    const now = await service.archivematicaSettings(ctx(), true);
    if (!now.ok) throw new Error("settings");
    const moved = await service.saveArchivematicaSettings(
      ctx(),
      {
        enabled: true,
        dashboardUrl: `${DASHBOARD}/moved`,
        dashboardUser: "archivist",
        storageUrl: STORAGE,
        storageUser: "storage-archivist",
        locationUuid: LOCATION,
        locationPath: "oculus",
        processingConfig: "automated",
        version: now.value.version,
      },
      keyring,
      allowed,
    );
    expect(moved.ok ? [] : moved.issues.map((i) => `${String(i.path[0])}:${i.code}`)).toEqual([
      "dashboardKey:required",
    ]);
  });
});

describe("the operator's settings", () => {
  it("allow only listed HTTPS hosts", () => {
    const hosts = archivematicaHosts({
      OCULUS_ARCHIVEMATICA_HOSTS: " AM.Example.org, ss.example.org:8000, bad host ",
    });
    expect(hosts).toEqual(["am.example.org", "ss.example.org:8000"]);
    expect(archivematicaHostAllowed("https://am.example.org/api", hosts)).toBe(true);
    expect(archivematicaHostAllowed("https://am.example.org:8443/api", hosts)).toBe(false);
    expect(archivematicaHostAllowed("http://am.example.org/api", hosts)).toBe(false);
    expect(archivematicaHostAllowed("https://ss.example.org:8000/", hosts)).toBe(true);
    expect(archivematicaHosts({})).toEqual([]);
  });

  it("refuse a request to a host not listed, before any connection", async () => {
    const client = httpsArchivematicaClient({ hosts: [], allowPrivate: false });
    await expect(
      client.json(
        "GET",
        "https://am.example.org/api/",
        "ApiKey a:b",
        undefined,
        new AbortController().signal,
        1000,
      ),
    ).rejects.toMatchObject({ code: "not_allowed" });
  });

  it("refuse a private address written as an IP unless the operator allows them", async () => {
    for (const host of ["10.0.0.5", "127.0.0.1", "169.254.169.254"]) {
      const client = httpsArchivematicaClient({ hosts: [host], allowPrivate: false });
      await expect(
        client.json(
          "GET",
          `https://${host}/api/`,
          "ApiKey a:b",
          undefined,
          new AbortController().signal,
          1000,
        ),
      ).rejects.toMatchObject({ code: "not_allowed" });
    }
  });

  it("check the transfer folder", () => {
    const base = mkdtempSync(join(tmpdir(), "oculus-am-folder-"));
    temp.push(base);
    const good = join(base, "transfers");
    mkdirSync(good);
    const link = join(base, "link");
    symlinkSync(good, link);
    const app = join(base, "app");
    mkdirSync(join(app, "inside"), { recursive: true });
    const env = (dir: string) => ({
      OCULUS_ARCHIVEMATICA_TRANSFER_DIR: dir,
      OCULUS_BACKUP_DIR: join(base, "backups"),
    });
    expect(archivematicaFolder({}, app)).toBeUndefined();
    expect(archivematicaFolder(env(good), app)).toEqual({ dir: good });
    expect(archivematicaFolder(env("relative/dir"), app)).toEqual({
      problem: "folder_not_absolute",
    });
    expect(archivematicaFolder(env(join(base, "missing")), app)).toEqual({
      problem: "folder_missing",
    });
    expect(archivematicaFolder(env(link), app)).toEqual({ problem: "folder_link" });
    expect(archivematicaFolder(env(join(app, "inside")), app)).toEqual({
      problem: "folder_in_app",
    });
    mkdirSync(join(base, "public_html", "t"), { recursive: true });
    expect(archivematicaFolder(env(join(base, "public_html", "t")), app)).toEqual({
      problem: "folder_public",
    });
  });
});

describe("an organization's own transfer folder (S-540)", () => {
  it("is read from the setting, checked, and never overlaps another", () => {
    const base = mkdtempSync(join(tmpdir(), "oculus-am-own-"));
    temp.push(base);
    const at = (name: string) => {
      mkdirSync(join(base, name), { recursive: true });
      return join(base, name);
    };
    const app = at("app");
    const [one, two, shared] = [at("one"), at("two"), at("shared")];
    const env = (dirs: string, dir = "") => ({
      OCULUS_ARCHIVEMATICA_TRANSFER_DIRS: dirs,
      OCULUS_ARCHIVEMATICA_TRANSFER_DIR: dir,
      OCULUS_BACKUP_DIR: join(base, "backups"),
    });
    const of = (dirs: string, dir: string, org: string) =>
      archivematicaFolderFor(env(dirs, dir), org, app);
    const both = ` ${w.a}=${one} ;\n${w.b.toUpperCase()}=${two}`;
    expect(of(both, "", w.a)).toEqual({ dir: one, own: true });
    expect(of(both, "", w.b)).toEqual({ dir: two, own: true });
    expect(hasOwnArchivematicaFolder(env(both))(w.b)).toBe(true);
    // None of its own: the shared one, or none at all.
    expect(of(`${w.a}=${one}`, shared, w.b)).toEqual({ dir: shared, own: false });
    expect(of(`${w.a}=${one}`, "", w.b)).toBeUndefined();
    // The same checks as the shared folder's.
    expect(of(`${w.a}=${join(base, "missing")}`, shared, w.a)).toEqual({
      problem: "folder_missing",
      own: true,
    });
    expect(of(`${w.a}=${join(base, "files", "..", "app")}`, "", w.a)).toEqual({
      problem: "folder_in_app",
      own: true,
    });
    // The same folder, or one inside another: either could read the other's bags.
    expect(of(`${w.a}=${one};${w.b}=${one}`, "", w.a)).toMatchObject({ problem: "folder_overlap" });
    const inner = at("shared/inner");
    for (const org of [w.a, w.b]) {
      expect(of(`${w.a}=${inner}`, shared, org)).toMatchObject({ problem: "folder_overlap" });
    }
    // An entry that can't be read: whoever has none is refused, not given the shared one.
    for (const bad of ["nonsense", `not-an-id=${one}`, `${w.a}=`, `${w.a}=${one};${w.a}=${two}`]) {
      expect(of(bad, shared, w.b)).toEqual({ problem: "folders_unreadable", own: false });
    }
  });

  it("holds the bag straight in it, and Archivematica is told its place there", async () => {
    await w.db.execute(sql`
      UPDATE public.archivematica_transfers SET state = 'failed', failure = 'unreachable', finished_at = clock_timestamp()
      WHERE organization_id = ${w.a}::uuid AND state NOT IN ('done', 'failed')`);
    const own = mkdtempSync(join(tmpdir(), "oculus-am-mine-"));
    temp.push(own);
    const fake = new FakeArchivematica();
    const asked = await service.sendBagToArchivematica(ctx(), bagId, true, {
      again: true,
      ownFolder: (id) => id === w.a,
    });
    if (!asked.ok) throw new Error(JSON.stringify(asked.issues));
    const id = asked.value.id;
    const run = async () => {
      await due();
      let clock = 0;
      await service.runArchivematica({
        dir: (t) => {
          return t.ownFolder ? own : transferDir;
        },
        bagDir: () => bagDir,
        client: fake,
        keyring,
        budgetMs: 60_000,
        now: () => (clock += 250),
      });
    };
    for (let i = 0; i < 40 && (await transferRow())?.state === "copying"; i++) await run();
    const file = `${bagName}--${id}.zip`;
    expect(readdirSync(own)).toEqual([file]);
    expect(existsSync(join(transferDir, w.a, file))).toBe(false);
    await run();
    expect((await transferRow())?.state).toBe("transferring");
    const post = fake.calls.find((c) => c.method === "POST");
    const path = Buffer.from((post?.body as { path: string }).path, "base64").toString("utf8");
    expect(path).toBe(`${LOCATION}:oculus/${file}`);
    // Gone from its own folder when it is done with.
    await w.db.execute(sql`
      UPDATE public.archivematica_transfers SET state = 'failed', failure = 'timed_out',
        finished_at = clock_timestamp() - interval '15 days', send_tried_at = NULL
      WHERE organization_id = ${w.a}::uuid AND id = ${id}::uuid`);
    await run();
    expect(readdirSync(own)).toEqual([]);
  }, 120_000);
});

describe("the Archivematica routes", () => {
  let app: FastifyInstance;
  const tokens: Record<string, { token: string; sessionId: string }> = {};
  const env = {
    OCULUS_ARCHIVEMATICA_HOSTS:
      "am.invented-society.example.org,ss.invented-society.example.org:8000",
    OCULUS_ARCHIVEMATICA_TRANSFER_DIR: "",
    OCULUS_ARCHIVEMATICA_TRANSFER_DIRS: "",
    OCULUS_BACKUP_DIR: "/nonexistent-oculus-backups",
  };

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
    env.OCULUS_ARCHIVEMATICA_TRANSFER_DIR = transferDir;
    app = await buildServer({
      env: TEST_ENV,
      routes: staffApiRoutes({
        db: w.db,
        service,
        log: () => undefined,
        bags: { dir: () => bagDir, siteOrigin: origin },
        archivematica: { keyring, env },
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

  it("show the settings, never a key, and the transfers to system managers only", async () => {
    const got = await call("GET", "/api/system/preservation/archivematica", "root");
    expect(got.statusCode).toBe(200);
    const body = got.json<{
      settings: Record<string, unknown>;
      hosts: string[];
      folderProblem: string | null;
      transfers: unknown[];
    }>();
    expect(body.settings).toMatchObject({
      enabled: true,
      folderSet: true,
      dashboardKeyHint: "dash",
    });
    expect(got.body).not.toContain(DASHBOARD_KEY);
    expect(got.body).not.toContain(STORAGE_KEY);
    expect(body.hosts).toHaveLength(2);
    expect(body.folderProblem).toBeNull();
    expect(body.transfers.length).toBeGreaterThan(0);
    expect(
      (await call("GET", "/api/system/preservation/archivematica", "cataloger")).statusCode,
    ).toBe(403);
  });

  it("save the settings with a recent sign-in and a two-step method", async () => {
    const settings = (await call("GET", "/api/system/preservation/archivematica", "root")).json<{
      settings: { version: number };
    }>().settings;
    const put = {
      enabled: true,
      dashboardUrl: DASHBOARD,
      dashboardUser: "archivist",
      dashboardKey: "",
      storageUrl: STORAGE,
      storageUser: "storage-archivist",
      locationUuid: LOCATION,
      locationPath: "oculus",
      processingConfig: "automated",
      version: settings.version,
    };
    const url = "/api/system/preservation/archivematica/settings";
    expect((await call("PUT", url, "stale", put)).json<{ error: string }>().error).toBe(
      "reauthentication_required",
    );
    expect((await call("PUT", url, "cataloger", put)).statusCode).toBe(403);
    expect((await call("PUT", url, "root", { ...put, extra: 1 })).statusCode).toBe(422);
    const saved = await call("PUT", url, "root", put);
    expect(saved.statusCode).toBe(200);
    expect(saved.json<{ dashboardKeyHint: string }>().dashboardKeyHint).toBe("dash");
    expect((await call("PUT", url, "root", put)).statusCode).toBe(409);
    const offHost = await call("PUT", url, "root", {
      ...put,
      dashboardUrl: "https://elsewhere.example.org",
      version: settings.version + 1,
    });
    expect(offHost.statusCode).toBe(422);
  });

  it("send nothing through a folder another organization's Archivematica reads (S-540)", async () => {
    const other = await saveSettingsFor(w.b);
    const url = "/api/system/preservation/archivematica";
    const look = async () =>
      (await call("GET", url, "root")).json<{
        folderProblem: string | null;
        ownFolder: boolean;
        organizationId: string;
      }>();
    expect(await look()).toMatchObject({
      folderProblem: "folder_shared",
      ownFolder: false,
      organizationId: w.a,
    });
    const refused = await call("POST", `${url}/transfers`, "root", { bagId, again: true });
    expect([refused.statusCode, refused.json<{ error: string }>().error]).toEqual([
      409,
      "folder_shared",
    ]);
    // The other one given a folder of its own, this one keeps the shared folder.
    const theirs = mkdtempSync(join(tmpdir(), "oculus-am-theirs-"));
    temp.push(theirs);
    env.OCULUS_ARCHIVEMATICA_TRANSFER_DIRS = `${w.b}=${theirs}`;
    expect((await look()).folderProblem).toBeNull();
    // A setting that can't be read never falls back to the shared folder.
    env.OCULUS_ARCHIVEMATICA_TRANSFER_DIRS = `${w.b}=${theirs};${w.a}`;
    expect((await look()).folderProblem).toBe("folders_unreadable");
    env.OCULUS_ARCHIVEMATICA_TRANSFER_DIRS = "";
    await w.db.execute(sql`
      UPDATE public.archivematica_settings SET enabled = false WHERE organization_id = ${other}::uuid`);
    expect((await look()).folderProblem).toBeNull();
  });

  it("send a finished bag with a recent sign-in", async () => {
    await w.db.execute(sql`
      UPDATE public.archivematica_transfers SET state = 'failed', failure = 'unreachable', finished_at = clock_timestamp()
      WHERE organization_id = ${w.a}::uuid AND state NOT IN ('done', 'failed')`);
    const url = "/api/system/preservation/archivematica/transfers";
    expect((await call("POST", url, "stale", { bagId })).statusCode).toBe(403);
    expect((await call("POST", url, "cataloger", { bagId })).statusCode).toBe(403);
    expect(
      (await call("POST", url, "root", { bagId: "00000000-0000-4000-8000-000000000000" }))
        .statusCode,
    ).toBe(404);
    // Sent before (S-540): refused until the person says to send it again.
    const before = (await call("GET", "/api/system/preservation/archivematica", "root")).json<{
      sentBefore: { bagId: string; state: string; aipUuid: string | null; sentAt: string }[];
    }>().sentBefore;
    expect(before).toEqual([
      {
        bagId,
        state: "done",
        aipUuid: "8e7d6c5b-4a3f-4e2d-9c1b-0a9f8e7d6c5b",
        sentAt: expect.stringMatching(/^\d{4}-/) as string,
      },
    ]);
    const unsaid = await call("POST", url, "root", { bagId });
    expect([unsaid.statusCode, unsaid.json<{ error: string }>().error]).toEqual([
      409,
      "already_sent",
    ]);
    expect((await call("POST", url, "root", { bagId, again: "yes" })).statusCode).toBe(400);
    const sent = await call("POST", url, "root", { bagId, again: true });
    expect(sent.statusCode).toBe(202);
    const busy = await call("POST", url, "root", { bagId, again: true });
    expect(busy.json<{ error: string }>().error).toBe("transfer_in_progress");
  });
});
