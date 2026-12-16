// A photo or document sent with a message from the public, downloaded over
// HTTP by the message's readers (T-196c2, D-610): always as a download,
// 404 for a message without a file or out of reach. Against a fresh
// database and a throwaway files folder (never OCULUS_FILES_DIR). Every
// name and address is invented.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, type OrganizationId, type UserId } from "@oculus/core";
import { PUBLIC_ITEM_MESSAGE_ACTOR } from "@oculus/core/item-messages";
import { openFileStore, type FileStore } from "@oculus/service";
import type { FastifyInstance } from "fastify";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, staffApiRoutes } from "./staff-api.js";
import { fullSession, makeWorld, publishAs, type World } from "./staff-api.fixtures.js";
import { SAME_ORIGIN, TEST_ENV } from "./test-server.fixtures.js";

let w: World;
let app: FastifyInstance;
let dir: string;
let store: FileStore;
const tokens: Record<string, string> = {};
let withFile = "";
let without = "";
const PDF = Buffer.from("%PDF-1.7\ninvented letter from a visitor\n%%EOF\n");

async function* chunksOf(bytes: Uint8Array): AsyncIterable<Uint8Array> {
  await Promise.resolve();
  yield bytes;
}

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "oculus-item-message-files-api-"));
  store = await openFileStore({ dir });
  w = await makeWorld({ files: store });
  app = await buildServer({
    env: TEST_ENV,
    routes: staffApiRoutes({ db: w.db, service: w.service, log: () => undefined }),
  });
  const make = async (name: string, user: UserId, org: OrganizationId) => {
    tokens[name] = (await fullSession(w.db, user, org)).token;
  };
  await make("manager", w.manager, w.a);
  await make("cataloger", w.cataloger, w.a);
  const ctx = { organizationId: w.a, actor: `user:${w.root}`, siteId: w.a1 };
  const made = await w.service.createRecord(ctx, {
    kind: "archival_unit",
    level: "item",
    title: "Invented picnic photograph",
    templateKey: "t-unit",
    fields: { rights: { uri: "http://rightsstatements.org/vocab/InC/1.0/" } },
  });
  if (!made.ok) throw new Error(JSON.stringify(made.issues));
  const unit = made.value.record.id;
  await publishAs(w, w.a, unit);
  const host = { organizationId: w.a, actor: PUBLIC_ITEM_MESSAGE_ACTOR };
  const message = {
    kind: "know_more",
    name: "Invented Visitor",
    email: "visitor@example.org",
    message: "Invented message with a letter.",
  };
  const got = await store.receive(w.a, chunksOf(PDF));
  if (!got.ok) throw new Error(got.code);
  const sent = await w.service.receiveItemMessageWithFile(
    host,
    w.a1,
    unit,
    message,
    "a".repeat(32),
    {
      received: got.file,
      name: "Letter from Aunt May.pdf",
    },
  );
  if (!sent.ok) throw new Error(JSON.stringify(sent.issues));
  withFile = sent.value.id;
  const plain = await w.service.receiveItemMessage(host, w.a1, unit, message, "b".repeat(32));
  if (!plain.ok) throw new Error(JSON.stringify(plain.issues));
  without = plain.value.id;
}, 120_000);

afterAll(async () => {
  await app.close();
  await w.db.close();
  await w.testDb.drop();
  rmSync(dir, { recursive: true, force: true });
});

async function get(url: string, as: string) {
  const token = tokens[as] ?? "";
  return app.inject({
    method: "GET",
    url,
    headers: {
      origin: SAME_ORIGIN.origin,
      cookie: `${OCULUS_COOKIES.session}=${token}`,
      [CSRF_HEADER]: csrfTokenFor(token) ?? "",
    },
  });
}

describe("a visitor's file over HTTP (T-196c2)", () => {
  it("is listed with its message and downloaded, always as an attachment", async () => {
    const read = await get(`/api/sites/${w.a1}/item-messages/${withFile}`, "manager");
    expect(read.statusCode).toBe(200);
    const file = read.json<{ message: { file: Record<string, unknown> } }>().message.file;
    expect(file).toMatchObject({ name: "Letter from Aunt May.pdf", mediaType: "application/pdf" });
    const res = await get(`/api/sites/${w.a1}/item-messages/${withFile}/file`, "manager");
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-disposition"]).toMatch(/^attachment/);
    expect(res.rawPayload.equals(PDF)).toBe(true);
  });

  it("answers 404 for a message without a file, one out of reach, and a cataloger", async () => {
    expect(
      (await get(`/api/sites/${w.a1}/item-messages/${without}/file`, "manager")).statusCode,
    ).toBe(404);
    expect(
      (await get(`/api/sites/${w.a2}/item-messages/${withFile}/file`, "manager")).statusCode,
    ).toBe(404);
    expect(
      (await get(`/api/sites/${w.a1}/item-messages/${withFile}/file`, "cataloger")).statusCode,
    ).toBe(404);
  });
});
