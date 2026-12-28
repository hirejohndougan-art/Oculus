// The connector's own uploads (T-128d, D-244): upload addresses that take a
// file's bytes from a program, and downloads from public addresses, both
// acting as Claude for the person with every attach rule. Every person,
// app, address and file here is invented.
import { createHash, randomBytes } from "node:crypto";
import type { IncomingMessage } from "node:http";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, type RecordId } from "@oculus/core";
import { loadSecretKeyring, sql } from "@oculus/db";
import { createService, openFileStore, type FileStore, type RecordService } from "@oculus/service";
import type { FastifyInstance } from "fastify";
import { OCULUS_COOKIES } from "./cookies.js";
import {
  openUploadAddress,
  runDownloadJob,
  sealUploadAddress,
  UPLOAD_ADDRESS_PATH,
} from "./connector-uploads.js";
import { DownloadQueue, startDownloadWorker, type DownloadWorker } from "./download-queue.js";
import { checkedUrl, DownloadError, startDownload, type RawGet } from "./public-download.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, staffApiRoutes } from "./staff-api.js";
import {
  INC,
  actorOf,
  fullSession,
  makeAs,
  makeWorld,
  ok,
  type World,
} from "./staff-api.fixtures.js";
import { SAME_ORIGIN, TEST_ENV } from "./test-server.fixtures.js";

const ADMIN = "http://localhost";
const CALLBACK = "https://claude.example/api/mcp/auth_callback";
const MAX_FILE = 64 * 1024;
const keyring = loadSecretKeyring({ OCULUS_SECRET_KEY: randomBytes(32).toString("base64url") });
let w: World;
let app: FastifyInstance;
let store: FileStore;
let service: RecordService;
let filesDir: string;
let queueDir: string;
let worker: DownloadWorker;
/** The fake far servers the downloads reach: address → reply. */
const far: Record<string, { status: number; headers?: Record<string, string>; body?: Buffer }> = {};
let gitStatusDir: string;
const sessions: Record<string, string> = {};
const ids: Record<string, string> = {};

const assetDraft = (title: string) => ({
  kind: "digital_asset",
  mediaType: "image/png",
  title,
  templateKey: "t-asset",
  fields: { rights: { uri: INC } },
});

/** A tiny valid PNG's first bytes, then filler: sniffed as image/png. */
const PNG = Buffer.concat([
  Buffer.from("89504e470d0a1a0a0000000d49484452", "hex"),
  randomBytes(200),
]);

/** A real 1×1 PNG: site images and logos must be images a browser can show. */
const IMAGE = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

beforeAll(async () => {
  w = await makeWorld();
  filesDir = mkdtempSync(join(tmpdir(), "oculus-connector-files-"));
  store = await openFileStore({ dir: filesDir, maxFileBytes: MAX_FILE });
  service = createService(w.db, { files: store });
  expect(await service.bindFileStore()).toEqual({ ok: true });
  queueDir = mkdtempSync(join(tmpdir(), "oculus-downloads-"));
  gitStatusDir = mkdtempSync(join(tmpdir(), "oculus-git-status-"));
  const queue = new DownloadQueue(queueDir, keyring);
  worker = startDownloadWorker({
    queue,
    run: (job, signal) =>
      runDownloadJob(service, { db: w.db, files: store, keyring, get: fakeGet(far) }, job, signal),
  });
  app = await buildServer({
    env: TEST_ENV,
    routes: staffApiRoutes({
      db: w.db,
      service,
      files: store,
      log: () => undefined,
      connector: {
        adminOrigin: ADMIN,
        version: "9.9.9",
        keyring,
        downloadQueue: queue,
        kickDownloads: () => {
          worker.kick();
        },
        updates: { gitStatusFile: join(gitStatusDir, "oculus-update-status.json") },
        logsEnv: { HOME: gitStatusDir, OCULUS_SMTP_PASSWORD: "invented-pass" },
      },
    }),
  });
  sessions.cataloger = (await fullSession(w.db, w.cataloger, w.a)).token;
  const ctx = { organizationId: w.a, actor: actorOf(w.root) };
  const current = ok(await service.readAssistantSettings(ctx));
  ok(
    await service.changeAssistantSettings(
      ctx,
      {
        settings: {
          enabled: false,
          model: "claude-opus-5-5",
          confirm: "every_change",
          connector: true,
        },
      },
      { expectedVersion: current.version },
      keyring,
    ),
  );
  ok(
    await service.setAssistantLevel(ctx, w.cataloger, {
      reach: "sites",
      sites: [w.a1],
      abilities: ["read", "catalog", "files"],
    }),
  );
  ok(await service.setAssistantLevel(ctx, w.root, { reach: "system" }));
  sessions.root = (await fullSession(w.db, w.root, w.a)).token;
  ids.a1 = await makeAs(w, w.a, w.a1, assetDraft("An invented scan"));
  ids.a1b = await makeAs(w, w.a, w.a1, assetDraft("An invented second scan"));
  ids.a2 = await makeAs(w, w.a, w.a2, assetDraft("An invented scan on another site"));
}, 120_000);

afterAll(async () => {
  await worker.stop();
  await app.close();
  await w.db.close();
  await w.testDb.drop();
  rmSync(filesDir, { recursive: true, force: true });
  rmSync(queueDir, { recursive: true, force: true });
  rmSync(gitStatusDir, { recursive: true, force: true });
});

/** A fake far server: `routes` maps an address to a reply. */
function fakeGet(
  routes: Record<string, { status: number; headers?: Record<string, string>; body?: Buffer }>,
  asked: string[] = [],
): RawGet {
  return (url) => {
    asked.push(url.href);
    const r = routes[url.href];
    if (r === undefined) return Promise.reject(new Error("unreachable"));
    const message = Readable.from(
      r.body === undefined ? [] : [r.body],
    ) as unknown as IncomingMessage;
    Object.assign(message, { statusCode: r.status, headers: r.headers ?? {} });
    return Promise.resolve(message);
  };
}

async function machine(url: string, body: unknown, form = false, token?: string) {
  const res = await app.inject({
    method: "POST",
    url,
    headers: {
      "content-type": form ? "application/x-www-form-urlencoded" : "application/json",
      ...(token === undefined ? {} : { authorization: `Bearer ${token}` }),
    },
    payload: form
      ? new URLSearchParams(body as Record<string, string>).toString()
      : JSON.stringify(body),
  });
  return {
    status: res.statusCode,
    json: res.body === "" ? {} : res.json<Record<string, unknown>>(),
  };
}

/** Signs in through the connector as the cataloger at `access`; answers the access token and grant. */
async function connect(access: "read" | "build" | "full", as = "cataloger") {
  const made = await machine("/api/oauth/register", {
    client_name: "Invented Claude",
    redirect_uris: [CALLBACK],
    token_endpoint_auth_method: "none",
  });
  const client = made.json.client_id as string;
  const verifier = randomBytes(40).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const query = new URLSearchParams({
    response_type: "code",
    client_id: client,
    redirect_uri: CALLBACK,
    code_challenge: challenge,
    code_challenge_method: "S256",
    state: "s",
    resource: `${ADMIN}/api/mcp`,
  });
  const started = await app.inject({ method: "GET", url: `/api/oauth/authorize?${query}` });
  const requestId = String(started.headers.location).split("/").pop() ?? "";
  const token = sessions[as] ?? "";
  const allowed = await app.inject({
    method: "POST",
    url: `/api/connector/requests/${requestId}/allow`,
    headers: {
      origin: SAME_ORIGIN.origin,
      cookie: `${OCULUS_COOKIES.session}=${token}`,
      [CSRF_HEADER]: csrfTokenFor(token) ?? "",
      "content-type": "application/json",
    },
    payload: JSON.stringify({ access }),
  });
  expect(allowed.statusCode).toBe(200);
  const back = new URL(allowed.json<{ redirect: string }>().redirect);
  const tokens = await machine(
    "/api/oauth/token",
    {
      grant_type: "authorization_code",
      code: back.searchParams.get("code") ?? "",
      redirect_uri: CALLBACK,
      client_id: client,
      code_verifier: verifier,
      resource: `${ADMIN}/api/mcp`,
    },
    true,
  );
  expect(tokens.status).toBe(200);
  const accessToken = tokens.json.access_token as string;
  const [row] = await w.db.rows<{ id: string }>(sql`
    SELECT id::text AS id FROM public.connector_grants ORDER BY created_at DESC LIMIT 1`);
  return { access: accessToken, grantId: row?.id ?? "" };
}

let nextId = 1;
async function call(token: string, name: string, args: Record<string, unknown>) {
  const res = await machine(
    "/api/mcp",
    { jsonrpc: "2.0", id: nextId++, method: "tools/call", params: { name, arguments: args } },
    false,
    token,
  );
  const result = res.json.result as { isError: boolean; content: { text: string }[] };
  return {
    isError: result.isError,
    value: JSON.parse(result.content[0]?.text ?? "null") as Record<string, unknown>,
  };
}

/** Sends bytes to an upload address as curl would: no Origin. */
async function send(url: string, bytes: Buffer, headers: Record<string, string> = {}) {
  const parsed = new URL(url);
  const path = parsed.pathname + parsed.search;
  const res = await app.inject({
    method: "POST",
    url: path,
    headers: {
      "content-type": "application/octet-stream",
      "x-oculus-file-name": encodeURIComponent("Invented scan 1931.png"),
      ...headers,
    },
    payload: bytes,
  });
  return {
    status: res.statusCode,
    json: res.body === "" ? {} : res.json<Record<string, unknown>>(),
  };
}

const fileCount = async (id: string) =>
  (
    await w.db.rows<{ n: number }>(
      sql`SELECT count(*)::int AS n FROM public.stored_files WHERE record_id = ${id}::uuid`,
    )
  )[0]?.n ?? 0;

describe("the tools offered", () => {
  it("are offered at build and full, never read", async () => {
    for (const [access, offered] of [
      ["read", false],
      ["build", true],
    ] as const) {
      const c = await connect(access);
      const listed = await machine(
        "/api/mcp",
        { jsonrpc: "2.0", id: nextId++, method: "tools/list", params: {} },
        false,
        c.access,
      );
      const names = (listed.json.result as { tools: { name: string }[] }).tools.map((t) => t.name);
      expect(names.includes("upload_from_url")).toBe(offered);
      expect(names.includes("make_upload_address")).toBe(offered);
      expect(names).not.toContain("upload_file");
    }
  });
});

describe("upload addresses", () => {
  it("take a file for the asset they name, as Claude for the person", async () => {
    const c = await connect("build");
    const made = await call(c.access, "make_upload_address", {
      recordId: ids.a1,
      expectedVersion: 1,
    });
    expect(made.isError).toBe(false);
    const url = made.value.url as string;
    expect(url.startsWith(`${ADMIN}${UPLOAD_ADDRESS_PATH}/`)).toBe(true);
    const sent = await send(url, PNG);
    expect(sent.status).toBe(201);
    expect(sent.json).toMatchObject({ created: true, file: { name: "Invented scan 1931.png" } });
    // The same content again is the file already there.
    expect((await send(url, PNG)).status).toBe(200);
    expect(await fileCount(ids.a1 ?? "")).toBe(1);
    const actions = ok(
      await service.listAssistantActions(
        { organizationId: w.a, actor: actorOf(w.root) },
        { userId: w.cataloger },
      ),
    );
    expect(actions.actions.map((a) => a.tool)).toEqual(
      expect.arrayContaining(["make_upload_address", "upload_address"]),
    );
  });

  it("are refused for an asset beyond the person's Claude level, or at an old version", async () => {
    const c = await connect("build");
    // Site A2 is outside the cataloger's Claude level.
    expect(
      (await call(c.access, "make_upload_address", { recordId: ids.a2, expectedVersion: 1 }))
        .isError,
    ).toBe(true);
    expect(
      (await call(c.access, "make_upload_address", { recordId: ids.a1b, expectedVersion: 7 }))
        .isError,
    ).toBe(true);
  });

  it("answer 404 when changed, run out, or once the connection ends", async () => {
    const c = await connect("build");
    const made = await call(c.access, "make_upload_address", {
      recordId: ids.a1b,
      expectedVersion: 1,
    });
    const url = made.value.url as string;
    const token = url.split("/").pop() ?? "";
    // Changed by one character.
    const middle = token.charAt(10);
    const flipped = `${token.slice(0, 10)}${middle === "A" ? "B" : "A"}${token.slice(11)}`;
    expect(flipped).not.toBe(token);
    expect((await send(url.replace(token, flipped), PNG)).status).toBe(404);
    // Run out.
    const old = sealUploadAddress(keyring, {
      grantId: c.grantId,
      target: { kind: "record", recordId: ids.a1b as RecordId, version: 1 },
      expiresAt: Date.now() - 1000,
    }).token;
    expect((await send(url.replace(token, old), PNG)).status).toBe(404);
    expect(openUploadAddress(keyring, c.grantId, old, Date.now())).toBeUndefined();
    // Moved to another connection: the token is bound to its own.
    const other = await connect("build");
    expect((await send(url.replace(c.grantId, other.grantId), PNG)).status).toBe(404);
    // Sealed under another server's key.
    const otherKeys = loadSecretKeyring({
      OCULUS_SECRET_KEY: randomBytes(32).toString("base64url"),
    });
    const foreign = sealUploadAddress(otherKeys, {
      grantId: c.grantId,
      target: { kind: "record", recordId: ids.a1b as RecordId, version: 1 },
      expiresAt: Date.now() + 60_000,
    }).token;
    expect((await send(url.replace(token, foreign), PNG)).status).toBe(404);
    // The connection ended.
    await w.db.execute(sql`
      UPDATE public.connector_grants SET ended_at = clock_timestamp() WHERE id = ${c.grantId}::uuid`);
    expect((await send(url, PNG)).status).toBe(404);
    expect(await fileCount(ids.a1b ?? "")).toBe(0);
  });

  it("refuse a request a web page sent (with an Origin)", async () => {
    const c = await connect("build");
    const made = await call(c.access, "make_upload_address", {
      recordId: ids.a1b,
      expectedVersion: 1,
    });
    const sent = await send(made.value.url as string, PNG, { origin: SAME_ORIGIN.origin });
    expect(sent.status).toBe(403);
    expect(await fileCount(ids.a1b ?? "")).toBe(0);
  });
});

describe("downloading from an address", () => {
  it("refuses addresses that aren't public, before connecting", () => {
    for (const bad of [
      "ftp://files.example/scan.png",
      "file:///etc/passwd",
      "http://localhost/scan.png",
      "http://127.0.0.1/scan.png",
      "http://10.1.2.3/scan.png",
      "http://169.254.169.254/latest/meta-data",
      "http://[::1]/scan.png",
      "http://[::ffff:127.0.0.1]/scan.png",
      "https://files.example:8443/scan.png",
      "https://user:pass@files.example/scan.png",
      "not an address",
    ]) {
      expect(() => checkedUrl(bad), bad).toThrow(DownloadError);
    }
    expect(checkedUrl("https://files.example/a%20scan.png").hostname).toBe("files.example");
  });

  it("follows redirects, checking each one again", async () => {
    const asked: string[] = [];
    const get = fakeGet(
      {
        "https://files.example/a": { status: 302, headers: { location: "/b" } },
        "https://files.example/b": { status: 302, headers: { location: "http://10.0.0.5/x" } },
      },
      asked,
    );
    await expect(
      startDownload("https://files.example/a", {
        signal: AbortSignal.timeout(5000),
        maxBytes: MAX_FILE,
        get,
      }),
    ).rejects.toMatchObject({ code: "not_public" });
    // The private address was never asked for.
    expect(asked).toEqual(["https://files.example/a", "https://files.example/b"]);
  });

  it("refuses a reply that says it is too large, and a missing file", async () => {
    const get = fakeGet({
      "https://files.example/big": {
        status: 200,
        headers: { "content-length": String(MAX_FILE + 1) },
      },
      "https://files.example/gone": { status: 404 },
    });
    const opts = { signal: AbortSignal.timeout(5000), maxBytes: MAX_FILE, get };
    await expect(startDownload("https://files.example/big", opts)).rejects.toMatchObject({
      code: "too_large",
    });
    await expect(startDownload("https://files.example/gone", opts)).rejects.toMatchObject({
      code: "not_found",
    });
  });

  it("queues a download and runs it in the background, with the name the server gives", async () => {
    const c = await connect("build");
    far["https://files.example/download?id=7"] = {
      status: 200,
      headers: {
        "content-type": "image/png",
        "content-length": String(PNG.length),
        "content-disposition": 'attachment; filename="Invented depot 1912.png"',
      },
      body: PNG,
    };
    const id = await makeAs(w, w.a, w.a1, assetDraft("An invented depot scan"));
    const done = await call(c.access, "upload_from_url", {
      recordId: id,
      expectedVersion: 1,
      url: "https://files.example/download?id=7",
    });
    expect(done.isError).toBe(false);
    // Quick, so the tool waited for it.
    expect(done.value).toMatchObject({
      done: true,
      created: true,
      file: { name: "Invented depot 1912.png" },
    });
    expect(await fileCount(id)).toBe(1);
    const status = await call(c.access, "download_status", { downloadId: done.value.downloadId });
    expect(status.value).toMatchObject({ state: "done" });
    // Another connection can't read it.
    const other = await connect("build");
    expect(
      (await call(other.access, "download_status", { downloadId: done.value.downloadId })).isError,
    ).toBe(true);
    // A private address is refused at once, and nothing is queued.
    const refused = await call(c.access, "upload_from_url", {
      recordId: id,
      expectedVersion: 1,
      url: "http://192.168.1.10/x.png",
    });
    expect(refused.isError).toBe(true);
    expect(JSON.stringify(refused.value)).toContain("not_public");
    // A download that fails says why in download_status.
    const gone = await call(c.access, "upload_from_url", {
      recordId: id,
      expectedVersion: 1,
      url: "https://files.example/missing.png",
    });
    expect(gone.isError).toBe(true);
    const actions = ok(
      await service.listAssistantActions(
        { organizationId: w.a, actor: actorOf(w.root) },
        { userId: w.cataloger },
      ),
    );
    expect(actions.actions.map((a) => a.tool)).toContain("download_finished");
    // Only the host is logged, never the address.
    expect(JSON.stringify(actions.actions)).not.toContain("id=7");
  });

  it("queues many downloads in one call, reading each asset's version (S-434)", async () => {
    const c = await connect("build");
    far["https://files.example/web-1.png"] = {
      status: 200,
      headers: { "content-type": "image/png", "content-length": String(PNG.length) },
      body: PNG,
    };
    const one = await makeAs(w, w.a, w.a1, assetDraft("An invented bulk scan 1"));
    const two = await makeAs(w, w.a, w.a1, assetDraft("An invented bulk scan 2"));
    const item = await makeAs(w, w.a, w.a1, {
      kind: "object",
      title: "An invented item, not a scan",
      templateKey: "t-object",
      fields: { rights: { uri: INC } },
    });
    const done = await call(c.access, "upload_many_from_urls", {
      files: [
        { recordId: one, url: "https://files.example/web-1.png" },
        { recordId: two, url: "https://files.example/web-1.png", name: "Invented web copy.png" },
        { recordId: two, url: "http://192.168.1.10/x.png" },
        { recordId: "not-an-id", url: "https://files.example/web-1.png" },
        { recordId: item, url: "https://files.example/web-1.png" },
      ],
    });
    expect(done.isError).toBe(false);
    expect(done.value).toMatchObject({ queued: 2, refused: 3 });
    const results = (done.value as { results: { downloadId?: string; refused?: string }[] })
      .results;
    expect(results[2]?.refused).toBe("not_public");
    expect(results[3]?.refused).toBe("invalid_id");
    // Why, as it is: not "you may not" for every reason (S-1500).
    expect(results[4]?.refused).toBe("not_an_asset");
    for (const r of results.slice(0, 2)) {
      let state: unknown;
      for (let i = 0; i < 40; i += 1) {
        state = (await call(c.access, "download_status", { downloadId: r.downloadId })).value;
        if ((state as { state?: string }).state === "done") break;
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      expect(state).toMatchObject({ state: "done" });
    }
    expect(await fileCount(one)).toBe(1);
    expect(await fileCount(two)).toBe(1);
  });

  it("refuses a name too long to keep, rather than losing the download (S-1410)", async () => {
    const c = await connect("build");
    const id = await makeAs(w, w.a, w.a1, assetDraft("An invented long-named scan"));
    const name = `${"n".repeat(70_000)}.png`;
    const url = "https://files.example/web-1.png";
    const one = await call(c.access, "upload_from_url", {
      recordId: id,
      expectedVersion: 1,
      url,
      name,
    });
    expect(one).toMatchObject({ isError: true, value: { refused: "name_too_long" } });
    const many = await call(c.access, "upload_many_from_urls", {
      files: [{ recordId: id, url, name }],
    });
    expect(many.value).toMatchObject({ queued: 0, results: [{ refused: "name_too_long" }] });
  });

  it("needs the files ability in the person's Claude level", async () => {
    const ctx = { organizationId: w.a, actor: actorOf(w.root) };
    ok(
      await service.setAssistantLevel(ctx, w.cataloger, {
        reach: "sites",
        sites: [w.a1],
        abilities: ["read", "catalog"],
      }),
    );
    try {
      const c = await connect("build");
      const made = await call(c.access, "make_upload_address", {
        recordId: ids.a1b,
        expectedVersion: 1,
      });
      expect(made.isError).toBe(true);
      expect(JSON.stringify(made.value)).toContain("not_permitted");
    } finally {
      ok(
        await service.setAssistantLevel(ctx, w.cataloger, {
          reach: "sites",
          sites: [w.a1],
          abilities: ["read", "catalog", "files"],
        }),
      );
    }
  });
});

describe("site images and the logo", () => {
  it("are full access only, ask first, and take an image with its description", async () => {
    const build = await connect("build", "root");
    const listed = await machine(
      "/api/mcp",
      { jsonrpc: "2.0", id: nextId++, method: "tools/list", params: {} },
      false,
      build.access,
    );
    const names = (listed.json.result as { tools: { name: string }[] }).tools.map((t) => t.name);
    expect(names).not.toContain("make_site_upload_address");
    expect(names).not.toContain("site_image_from_url");
    const full = await connect("full", "root");
    const asked = await call(full.access, "make_site_upload_address", {
      siteId: w.a1,
      use: "media",
    });
    expect(asked.value).toMatchObject({ notDone: true });
    const made = await call(full.access, "make_site_upload_address", {
      siteId: w.a1,
      use: "media",
      confirm: true,
    });
    expect(made.isError).toBe(false);
    const url = made.value.url as string;
    // No description: refused by the service (D-027).
    expect((await send(url, IMAGE)).status).toBe(422);
    const sent = await send(
      `${url}?description=${encodeURIComponent("An invented depot at dusk")}`,
      IMAGE,
    );
    expect(sent.status).toBe(201);
    expect(sent.json).toMatchObject({ media: { description: "An invented depot at dusk" } });
    // From an address too, as the logo.
    far["https://files.example/logo.png"] = {
      status: 200,
      headers: { "content-type": "image/png" },
      body: IMAGE,
    };
    const logo = await call(full.access, "site_image_from_url", {
      siteId: w.a1,
      use: "logo",
      description: "The invented society's seal",
      url: "https://files.example/logo.png",
      confirm: true,
    });
    expect(logo.isError).toBe(false);
    expect(logo.value).toMatchObject({
      done: true,
      logo: { description: "The invented society's seal" },
    });
  });
});

describe("the server's logs (S-952)", () => {
  const switchLogs = async (serverLogs: boolean) => {
    const ctx = { organizationId: w.a, actor: actorOf(w.root) };
    const { version, settings } = ok(await service.readAssistantSettings(ctx));
    ok(
      await service.changeAssistantSettings(
        ctx,
        { settings: { ...settings, serverLogs } },
        { expectedVersion: version },
        keyring,
      ),
    );
  };

  it("are read only while the switch is on, by a system manager, cleaned, and logged", async () => {
    writeFileSync(
      join(gitStatusDir, "oculus-cgi.log"),
      "sign-in with invented-pass\nFATAL ERROR: JavaScript heap out of memory\n",
    );
    const root = await connect("read", "root");
    const off = await call(root.access, "read_server_log", { log: "pages" });
    expect(off.isError).toBe(true);
    expect(JSON.stringify(off.value)).toContain("server_logs_off");
    expect(JSON.stringify(off.value)).not.toContain("FATAL");

    await switchLogs(true);
    const read = await call(root.access, "read_server_log", { log: "pages" });
    expect(read.isError).toBe(false);
    expect(read.value.lines).toEqual([
      "sign-in with [hidden]",
      "FATAL ERROR: JavaScript heap out of memory",
    ]);
    const none = await call(root.access, "read_server_log", { log: "jobs" });
    expect(JSON.stringify(none.value)).toContain("no_log");

    // Someone who isn't a system manager, whatever their connection.
    const cataloger = await connect("full");
    const refused = await call(cataloger.access, "read_server_log", { log: "pages" });
    expect(refused.isError).toBe(true);
    expect(JSON.stringify(refused.value)).not.toContain("FATAL");
    // Never a path.
    const path = await call(root.access, "read_server_log", { log: "../oculus.env" });
    expect(path.isError).toBe(true);

    const [action] = await w.db.rows<{ n: string }>(sql`
      SELECT count(*)::text AS n FROM public.assistant_actions WHERE tool = 'read_server_log'`);
    expect(Number(action?.n)).toBeGreaterThanOrEqual(2);
    await switchLogs(false);
    expect((await call(root.access, "read_server_log", { log: "pages" })).isError).toBe(true);
  });
});

describe("updates", () => {
  it("read the status and ask for a check, for system managers at full access", async () => {
    const cataloger = await connect("full");
    expect((await call(cataloger.access, "update_status", {})).isError).toBe(true);
    const root = await connect("full", "root");
    expect((await call(root.access, "update_status", {})).value).toMatchObject({
      from: "github_branch",
      status: { state: "never_run" },
    });
    expect((await call(root.access, "check_for_updates", {})).value).toMatchObject({
      notDone: true,
    });
    const asked = await call(root.access, "check_for_updates", { confirm: true });
    expect(asked.isError).toBe(false);
    expect(asked.value.requestedAt).toEqual(expect.any(String));
  });
});
