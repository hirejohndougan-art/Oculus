// The Claude Desktop extension (S-3410): the program Claude's app runs,
// started as it starts it and joined to a real Oculus on this computer, with
// the desktop's sign-in without a code. Every person, record and file here
// is invented.
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { randomBytes } from "node:crypto";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { createServer } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor } from "@oculus/core";
import { loadSecretKeyring, markDesktopInstall, sql } from "@oculus/db";
import { createService, openFileStore, type RecordService } from "@oculus/service";
import type { FastifyInstance } from "fastify";
import { claudeExtension, extensionManifest } from "./claude-extension.js";
import { OCULUS_COOKIES } from "./cookies.js";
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
import { TEST_ENV } from "./test-server.fixtures.js";
import { zipEntries } from "./zip.fixtures.js";

const PROGRAM = fileURLToPath(new URL("../claude-desktop/server.mjs", import.meta.url));
const keyring = loadSecretKeyring({ OCULUS_SECRET_KEY: randomBytes(32).toString("base64url") });
const PNG = Buffer.concat([
  Buffer.from("89504e470d0a1a0a0000000d49484452", "hex"),
  randomBytes(5000),
]);

let w: World;
let app: FastifyInstance;
let service: RecordService;
let origin: string;
let token: string;
let dir: string;
let photos: string;
let asset: string;

/** A free port, so the server's own address is known before it is made. */
async function freePort(): Promise<number> {
  const probe = createServer();
  await new Promise<void>((resolve) => probe.listen(0, "127.0.0.1", resolve));
  const { port } = probe.address() as AddressInfo;
  await new Promise((resolve) => probe.close(resolve));
  return port;
}

beforeAll(async () => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), "oculus-extension-")));
  photos = join(dir, "Photos");
  mkdirSync(photos);
  mkdirSync(join(dir, "files"));
  writeFileSync(join(photos, "Invented barn 1931.png"), PNG);
  writeFileSync(join(photos, "bowls.csv"), "title\nAn invented bowl\n");
  writeFileSync(join(dir, "private.txt"), "An invented secret");
  symlinkSync(join(dir, "private.txt"), join(photos, "innocent.txt"));
  w = await makeWorld();
  await markDesktopInstall(w.db);
  const files = await openFileStore({ dir: join(dir, "files"), maxFileBytes: 1024 * 1024 });
  service = createService(w.db, { files });
  expect(await service.bindFileStore()).toEqual({ ok: true });
  const port = await freePort();
  origin = `http://127.0.0.1:${String(port)}`;
  app = await buildServer({
    env: { ...TEST_ENV, OCULUS_ORIGINS: origin },
    routes: staffApiRoutes({
      db: w.db,
      service,
      files,
      log: () => undefined,
      connector: { adminOrigin: origin, keyring, desktop: true, version: "9.9.9" },
    }),
  });
  await app.listen({ host: "127.0.0.1", port });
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
  ok(await service.setAssistantLevel(ctx, w.root, { reach: "system" }));
  token = (await fullSession(w.db, w.root, w.a)).token;
  asset = await makeAs(w, w.a, w.a1, {
    kind: "digital_asset",
    mediaType: "image/png",
    title: "An invented scan",
    templateKey: "t-asset",
    fields: { rights: { uri: INC } },
  });
}, 120_000);

afterAll(async () => {
  for (const child of running) child.kill();
  await app.close();
  await w.db.close();
  await w.testDb.drop();
  rmSync(dir, { recursive: true, force: true });
});

const running: ChildProcessWithoutNullStreams[] = [];

/**
 * Claude's side: the program started with the folders chosen. `xdg-open`
 * is a stand-in that writes the address it was asked to open.
 */
function claude(folders: string[], address = origin, home = join(dir, "home")) {
  const bin = join(dir, "bin");
  mkdirSync(bin, { recursive: true });
  const opened = join(dir, "opened");
  writeFileSync(
    join(bin, "xdg-open"),
    `#!/bin/sh\nprintf %s "$1" > "${opened}.new"\nmv "${opened}.new" "${opened}"\n`,
    {
      mode: 0o755,
    },
  );
  const child = spawn(process.execPath, [PROGRAM, ...folders], {
    env: {
      PATH: `${bin}:${process.env.PATH ?? ""}`,
      OCULUS_ADDRESS: address,
      OCULUS_CLAUDE_HOME: home,
    },
  });
  running.push(child);
  const waiting = new Map<number, (reply: Record<string, unknown>) => void>();
  const notices: string[] = [];
  createInterface({ input: child.stdout }).on("line", (line) => {
    const message = JSON.parse(line) as Record<string, unknown>;
    if (typeof message.id === "number") waiting.get(message.id)?.(message);
    else notices.push(String(message.method));
  });
  let next = 1;
  const ask = (method: string, params: unknown = {}) =>
    new Promise<Record<string, unknown>>((resolve) => {
      const id = next++;
      waiting.set(id, resolve);
      child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
    });
  const use = async (name: string, args: Record<string, unknown> = {}) => {
    const reply = await ask("tools/call", { name, arguments: args });
    const result = reply.result as { isError: boolean; content: { text: string }[] };
    const text = result.content[0]?.text ?? "";
    let value: Record<string, unknown> = {};
    try {
      value = JSON.parse(text) as Record<string, unknown>;
    } catch {
      // Words, not data.
    }
    return { isError: result.isError, text, value };
  };
  const names = async () =>
    ((await ask("tools/list")).result as { tools: { name: string }[] }).tools.map((t) => t.name);
  return { ask, use, names, notices, opened, home };
}

/** The person: follows the opened page and presses Allow, as the "Connect Claude" page does. */
async function allow(openedFile: string, access: string): Promise<string> {
  let address = "";
  for (let i = 0; i < 100 && address === ""; i++) {
    await new Promise((resolve) => setTimeout(resolve, 100));
    try {
      address = readFileSync(openedFile, "utf8");
    } catch {
      // Not opened yet.
    }
  }
  rmSync(openedFile);
  const started = await fetch(address, { redirect: "manual" });
  const id = String(started.headers.get("location")).split("/").pop() ?? "";
  const allowed = await fetch(`${origin}/api/connector/requests/${id}/allow`, {
    method: "POST",
    headers: {
      origin,
      "sec-fetch-site": "same-origin",
      cookie: `${OCULUS_COOKIES.session}=${token}`,
      [CSRF_HEADER]: csrfTokenFor(token) ?? "",
      "content-type": "application/json",
    },
    body: JSON.stringify({ access }),
  });
  const { redirect } = (await allowed.json()) as { redirect: string };
  return (await fetch(redirect)).text();
}

describe("the extension", () => {
  it("offers its own tools before it is connected, and says how to connect", async () => {
    const c = claude([photos], origin, join(dir, "nobody"));
    const hello = await c.ask("initialize", { protocolVersion: "2025-06-18" });
    expect(hello.result).toMatchObject({ protocolVersion: "2025-06-18" });
    expect(await c.names()).toEqual([
      "connect_to_oculus",
      "list_computer_files",
      "add_files_from_computer",
      "add_site_image_from_computer",
      "send_file_to_action",
    ]);
    const refused = await c.use("my_access");
    expect(refused.isError).toBe(true);
    expect(refused.text).toContain("connect_to_oculus");
  });

  it("says plainly when Oculus isn't open, and never leaves this computer", async () => {
    const shut = claude(
      [photos],
      `http://127.0.0.1:${String(await freePort())}`,
      join(dir, "shut"),
    );
    expect((await shut.use("connect_to_oculus")).text).toContain("start Oculus");
    const far = claude([photos], "https://oculus.example.org", join(dir, "far"));
    expect((await far.use("connect_to_oculus")).text).toContain(
      "only works with an Oculus on this computer",
    );
  });

  it("connects, adds a photo from a chosen folder, and reads it back", async () => {
    const c = claude([photos]);
    const connecting = c.use("connect_to_oculus");
    expect(await allow(c.opened, "full")).toContain("Claude is connected to Oculus");
    expect((await connecting).text).toContain("Connected");
    expect(c.notices).toContain("notifications/tools/list_changed");
    expect(statSync(join(c.home, "connection.json")).mode & 0o077).toBe(0);
    expect(await c.names()).toEqual(
      expect.arrayContaining([
        "create_record",
        "find_actions",
        "run_action",
        "send_file_to_action",
      ]),
    );
    const listed = await c.use("list_computer_files");
    expect(listed.text).toContain("Invented barn 1931.png");
    const path = join(photos, "Invented barn 1931.png");
    const added = await c.use("add_files_from_computer", { files: [{ path, recordId: asset }] });
    expect(added.value, added.text).toMatchObject({ added: 1, of: 1 });
    const files = await c.use("list_files", { recordId: asset });
    expect(files.text).toContain("Invented barn 1931.png");
    expect(files.text).toContain(String(PNG.length));
    // Another copy of the app uses the same connection.
    expect((await claude([photos]).use("my_access")).isError).toBe(false);
  });

  it("sends a spreadsheet to the action that takes it", async () => {
    const c = claude([photos]);
    const sent = await c.use("send_file_to_action", {
      path: join(photos, "bowls.csv"),
      action: "POST /api/spreadsheet-imports/columns",
      query: { template: "t-object" },
      siteId: w.a1,
    });
    expect(sent.isError, sent.text).toBe(false);
    expect(sent.text).toContain("title");
    const asked = await c.use("send_file_to_action", {
      path: join(photos, "bowls.csv"),
      action: "POST /api/spreadsheet-imports",
    });
    expect(asked.value).toMatchObject({ notDone: true });
  });

  it("sends nothing from outside the chosen folders, through a link either", async () => {
    const c = claude([photos]);
    for (const path of [
      join(dir, "private.txt"),
      join(photos, "innocent.txt"),
      join(photos, "..", "private.txt"),
      "/etc/hostname",
    ]) {
      const sent = await c.use("add_files_from_computer", { files: [{ path, recordId: asset }] });
      expect(sent.isError, path).toBe(true);
      expect(sent.text, path).toContain("isn't in a folder the person chose");
      expect((await c.use("list_computer_files", { folder: path })).isError, path).toBe(true);
    }
    const none = claude([]);
    expect((await none.use("list_computer_files")).text).toContain("No folder has been chosen");
    // What Claude's app passes when nothing was chosen.
    const unset = claude(["${user_config.folders}"]);
    expect((await unset.use("list_computer_files")).text).toContain("No folder has been chosen");
  });

  it("renews its pass once however many copies need it", async () => {
    const file = join(dir, "home", "connection.json");
    const pass = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
    writeFileSync(file, JSON.stringify({ ...pass, renewAt: 0 }), { mode: 0o600 });
    const copies = [claude([photos]), claude([photos]), claude([photos])];
    const answers = await Promise.all(
      copies.flatMap((c) => [c.use("my_access"), c.use("list_sites")]),
    );
    expect(answers.map((a) => a.isError)).toEqual(answers.map(() => false));
    expect((JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>).refresh).not.toBe(
      pass.refresh,
    );
  });

  it("stops working when the person disconnects it in Oculus", async () => {
    const c = claude([photos]);
    await w.db.execute(sql`UPDATE public.connector_grants SET ended_at = clock_timestamp()`);
    const refused = await c.use("my_access");
    expect(refused.isError).toBe(true);
    expect(refused.text).toContain("connect_to_oculus");
  });
});

describe("the download", () => {
  const get = (cookie?: string) =>
    fetch(`${origin}/api/connector/claude-desktop.mcpb`, {
      headers: cookie === undefined ? {} : { cookie: `${OCULUS_COOKIES.session}=${cookie}` },
    });

  it("is the program and its manifest, for someone signed in", async () => {
    expect((await get()).status).toBe(401);
    const got = await get(token);
    expect(got.status).toBe(200);
    expect(got.headers.get("content-disposition")).toContain("Oculus.mcpb");
    const entries = new Map(Object.entries(zipEntries(Buffer.from(await got.arrayBuffer()))));
    expect(entries.get("server/index.mjs")?.equals(readFileSync(PROGRAM))).toBe(true);
    const manifest = JSON.parse(String(entries.get("manifest.json"))) as ReturnType<
      typeof extensionManifest
    >;
    expect(manifest.version).toBe("9.9.9");
    expect(manifest.user_config.address.default).toBe(origin);
    expect(entries.has(manifest.server.entry_point)).toBe(true);
  });

  it("has a version Claude's app takes, whatever Oculus's is", async () => {
    const zip = zipEntries(await claudeExtension(origin, "0.1.0+abc"));
    expect(String(zip["manifest.json"])).toContain('"version": "1.0.0"');
  });
});
