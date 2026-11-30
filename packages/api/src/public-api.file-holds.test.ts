// Files of a published asset behind the approval step (S-082, D-181,
// migration 0132), tried from both sides: staff attach and remove over the
// staff routes, and a visitor reads the public host through the public
// reader. While the step is on, a Scanner's upload to a published asset is
// not listed, not downloadable and not an image service until someone who
// may publish approves it; a rejected one never is; a removal doesn't take a
// public file away until approved; and none of it can be decided by someone
// without the publish permission, by another organization, or without CSRF.
// Every person, record and file is invented.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, newSiteId, type OrganizationId, type UserId } from "@oculus/core";
import {
  checkPublicReaderConnection,
  grantPublicReaderRole,
  openDatabase,
  sql,
  type Database,
  type Queryable,
} from "@oculus/db";
import {
  createService,
  createThumbnailRenderer,
  openFileStore,
  type FileStore,
  type ThumbnailRenderer,
} from "@oculus/service";
import type { FastifyInstance } from "fastify";
import { testServerUrl } from "../../db/src/test-database.fixtures.js";
import { grant } from "../../service/src/people.fixtures.js";
import { pngOf } from "../../service/src/images.fixtures.js";
import { OCULUS_COOKIES } from "./cookies.js";
import { publicApiRoutes } from "./public-api.js";
import { checkPublicSites } from "./public-sites.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, FILE_NAME_HEADER, staffApiRoutes } from "./staff-api.js";
import {
  INC,
  actorOf,
  fullSession,
  makeAs,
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
let filesDir: string;
let store: FileStore;
let renderer: ThumbnailRenderer;
let staff: FastifyInstance;
let site: FastifyInstance;
let scanner: UserId;
const tokens: Record<string, string> = {};
let seq = 0;

async function withRole(q: Queryable, statement: string, role: string): Promise<void> {
  await q.rows(sql`SELECT set_config('oculus_test.role', ${role}, true),
                          set_config('oculus_test.statement', ${statement}, true)`);
  await q.execute(sql`DO $$ BEGIN
    EXECUTE format(current_setting('oculus_test.statement'), current_setting('oculus_test.role'));
  END $$`);
}

const asset = (title: string, mediaType = "text/plain") => ({
  kind: "digital_asset",
  mediaType,
  title,
  templateKey: "t-asset",
  fields: { rights: { uri: INC } },
});

function headers(as: string, csrf = true): Record<string, string> {
  const token = tokens[as] ?? "";
  return {
    host: "localhost",
    origin: ADMIN,
    cookie: `${OCULUS_COOKIES.session}=${token}`,
    ...(csrf ? { [CSRF_HEADER]: csrfTokenFor(token) ?? "" } : {}),
  };
}

interface Reply {
  status: number;
  json: Record<string, unknown>;
}

const replyOf = (r: { statusCode: number; body: string }): Reply => ({
  status: r.statusCode,
  json: (r.body === "" ? {} : JSON.parse(r.body)) as Record<string, unknown>,
});

/** Uploads to an asset; a published one is at version 2 (publishing made it). */
async function upload(
  record: string,
  body: Buffer,
  name: string,
  as: string,
  version = 2,
): Promise<Reply> {
  return replyOf(
    await staff.inject({
      method: "POST",
      url: `/api/records/${record}/files`,
      headers: {
        ...headers(as),
        "content-type": "application/octet-stream",
        "if-match": `"v${String(version)}"`,
        [FILE_NAME_HEADER]: encodeURIComponent(name),
      },
      payload: body,
    }),
  );
}

const fileIdOf = (r: Reply): string => (r.json.file as { id: string }).id;

async function remove(record: string, fileId: string, as: string): Promise<Reply> {
  return replyOf(
    await staff.inject({
      method: "DELETE",
      url: `/api/records/${record}/files/${fileId}`,
      headers: { ...headers(as), "if-match": '"v2"' },
    }),
  );
}

async function decide(
  holdId: string,
  move: "approve" | "reject" | "withdraw",
  as: string,
  csrf = true,
): Promise<Reply> {
  return replyOf(
    await staff.inject({
      method: "POST",
      url: `/api/file-holds/${holdId}/${move}`,
      headers: headers(as, csrf),
    }),
  );
}

interface Hold {
  id: string;
  change: string;
  own: boolean;
  mayDecide: boolean;
  fileId?: string;
  recordId?: string;
}

/** The asset's files as staff list them. */
async function staffFiles(record: string, as: string): Promise<{ id: string; hold?: Hold }[]> {
  const r = replyOf(
    await staff.inject({
      method: "GET",
      url: `/api/records/${record}/files`,
      headers: headers(as, false),
    }),
  );
  expect(r.status).toBe(200);
  return r.json.files as { id: string; hold?: Hold }[];
}

async function holdOf(record: string, fileId: string, as = "manager"): Promise<Hold> {
  const hold = (await staffFiles(record, as)).find((f) => f.id === fileId)?.hold;
  if (hold === undefined) throw new Error("The file has no waiting hold.");
  return hold;
}

async function queue(as: string): Promise<Hold[]> {
  const r = replyOf(
    await staff.inject({ method: "GET", url: "/api/file-holds", headers: headers(as, false) }),
  );
  expect(r.status).toBe(200);
  return r.json.holds as Hold[];
}

const visit = (url: string) => site.inject({ method: "GET", url, headers: { host: "127.0.0.1" } });

/** The IDs of the files the public record lists. */
async function publicFiles(record: string): Promise<string[]> {
  const r = await visit(`/records/${record}`);
  expect(r.statusCode, r.body).toBe(200);
  return (r.json<{ files?: { id: string }[] }>().files ?? []).map((f) => f.id);
}

const text = (what: string): Buffer => Buffer.from(`An invented file: ${what} ${String(++seq)}.`);

const step = async (on: boolean): Promise<void> => {
  ok(await w.service.changeApprovalStep({ organizationId: w.a, actor: actorOf(w.root) }, on));
};

/** A published asset on A1 with one public file, made with the step off; the step is on after. */
async function publishedAsset(mediaType = "text/plain"): Promise<{ id: string; first: string }> {
  await step(false);
  const id = await makeAs(
    w,
    w.a,
    w.a1,
    asset(`An invented held letter ${String(++seq)}`, mediaType),
  );
  const first = fileIdOf(await upload(id, text("the first"), "first.txt", "cataloger", 1));
  await publishAs(w, w.a, id);
  await step(true);
  return { id, first };
}

beforeAll(async () => {
  w = await makeWorld();
  readerRole = `oculus_s082_reader_${newSiteId().slice(0, 8)}`;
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
  await checkPublicReaderConnection(reader);

  filesDir = mkdtempSync(join(tmpdir(), "oculus-s082-files-"));
  store = await openFileStore({ dir: filesDir, maxFileBytes: 8 * 1024 * 1024 });
  const service = createService(w.db, { files: store });
  expect(await service.bindFileStore()).toEqual({ ok: true });
  staff = await buildServer({
    env: { OCULUS_ORIGINS: ADMIN },
    logger: false,
    routes: staffApiRoutes({ db: w.db, service, files: store }),
  });
  scanner = await w.member(w.a, "Scanner");
  await grant(w.service, w.root, w.a, { userId: scanner, role: "scanner", siteId: w.a1 });
  const make = async (name: string, user: UserId, org: OrganizationId) => {
    tokens[name] = (await fullSession(w.db, user, org)).token;
  };
  await make("root", w.root, w.a);
  await make("manager", w.manager, w.a);
  await make("cataloger", w.cataloger, w.a);
  await make("scanner", scanner, w.a);
  await make("reader", w.reader, w.a);
  await make("other", w.other, w.a);
  await make("stranger", w.stranger, w.b);
  ok(
    await w.service.saveDublinCoreMapping(
      { organizationId: w.a, actor: actorOf(w.root) },
      "t-asset",
      { entries: [{ field: "rights", term: "rights" }] },
      { expectedVersion: 0 },
    ),
  );
  renderer = createThumbnailRenderer({ maxQueued: 8 });
  const sites = await checkPublicSites(w.db, reader, [{ origin: PUBLIC, siteId: w.a1 }]);
  site = await buildServer({
    env: { OCULUS_ORIGINS: `${ADMIN},${PUBLIC}` },
    logger: false,
    routes: publicApiRoutes({ db: reader, sites, files: { store, iiif: renderer } }),
  });
}, 120_000);

afterAll(async () => {
  await staff.close();
  await site.close();
  await renderer.close();
  await reader.close();
  await w.db.close();
  await w.testDb.drop();
  rmSync(filesDir, { recursive: true, force: true });
  const server = openDatabase(testServerUrl(), { max: 1 });
  try {
    await server.transaction((q) => withRole(q, "DROP ROLE IF EXISTS %I", readerRole));
  } finally {
    await server.close();
  }
});

describe("a file attached to a published asset while the approval step is on (S-082)", () => {
  it("is not public until someone who may publish approves it", async () => {
    const { id, first } = await publishedAsset();
    const body = text("a Scanner's upload");
    const up = await upload(id, body, "scan.txt", "scanner");
    expect(up.status).toBe(201);
    expect(up.json.held).toBe(true);
    const fileId = fileIdOf(up);

    // A visitor: not listed, and its address is the unknown path's 404.
    expect(await publicFiles(id)).toEqual([first]);
    const unknown = await visit(
      `/records/${id}/files/${"0".repeat(8)}-0000-4000-8000-${"0".repeat(12)}`,
    );
    const held = await visit(`/records/${id}/files/${fileId}`);
    expect(held.statusCode).toBe(404);
    expect(held.body).toBe(unknown.body);

    // Staff see it, marked as waiting; only the publisher is offered the decision.
    const hold = await holdOf(id, fileId, "scanner");
    expect(hold).toMatchObject({ change: "attach", own: true, mayDecide: false });
    expect(await holdOf(id, fileId, "manager")).toMatchObject({ own: false, mayDecide: true });
    expect((await queue("manager")).map((h) => h.id)).toContain(hold.id);

    // Who may not approve: the Scanner, a cataloger, a reader, a cataloger of
    // another site, another organization, and nobody without the CSRF token.
    expect((await decide(hold.id, "approve", "scanner")).status).toBe(403);
    expect((await decide(hold.id, "approve", "cataloger")).status).toBe(403);
    expect((await decide(hold.id, "approve", "reader")).status).toBe(403);
    expect((await decide(hold.id, "approve", "other")).status).toBe(404);
    expect((await decide(hold.id, "approve", "stranger")).status).toBe(404);
    expect((await decide(hold.id, "approve", "manager", false)).status).toBe(403);
    expect((await queue("stranger")).map((h) => h.id)).not.toContain(hold.id);
    expect((await queue("other")).map((h) => h.id)).not.toContain(hold.id);
    expect(await publicFiles(id)).toEqual([first]);

    const approved = await decide(hold.id, "approve", "manager");
    expect(approved.status).toBe(200);
    expect(approved.json).toMatchObject({ fileKept: true, hold: { state: "approved" } });
    expect(await publicFiles(id)).toEqual([first, fileId]);
    const sent = await visit(`/records/${id}/files/${fileId}`);
    expect(sent.statusCode).toBe(200);
    expect(sent.rawPayload.equals(body)).toBe(true);
    // Decided once.
    expect((await decide(hold.id, "approve", "manager")).status).toBe(409);
    expect((await decide(hold.id, "reject", "manager")).json.error).toBe("not_pending");
    expect((await staffFiles(id, "manager")).find((f) => f.id === fileId)?.hold).toBeUndefined();
  });

  it("is held for a cataloger and for a publisher too, and for an image is no image service", async () => {
    const { id } = await publishedAsset("image/png");
    const up = await upload(id, pngOf(64, 48, new Uint8Array([7])), "scan.png", "manager");
    expect(up.json.held).toBe(true);
    const fileId = fileIdOf(up);
    expect(await publicFiles(id)).not.toContain(fileId);
    // No image service and no canvas for it (the routes exist: after the
    // approval below they answer).
    const info = `/records/${id}/files/${fileId}/iiif/info.json`;
    expect((await visit(info)).statusCode).toBe(404);
    expect((await visit(`/records/${id}/files/${fileId}/iiif`)).statusCode).toBe(404);
    expect(
      (await visit(`/records/${id}/files/${fileId}/iiif/full/max/0/default.jpg`)).statusCode,
    ).toBe(404);
    expect((await visit(`/iiif/${id}/manifest`)).body).not.toContain(fileId);
    const record = await visit(`/records/${id}`);
    expect(record.body).not.toContain(fileId);
    expect((await decide((await holdOf(id, fileId)).id, "approve", "manager")).status).toBe(200);
    expect((await visit(info)).statusCode).toBe(200);
    expect((await visit(`/iiif/${id}/manifest`)).body).toContain(fileId);
    const byCataloger = await upload(id, text("a cataloger's"), "c.txt", "cataloger");
    expect(byCataloger.json.held).toBe(true);
    expect(await publicFiles(id)).not.toContain(fileIdOf(byCataloger));
  });

  it("when rejected is taken off the asset and never public", async () => {
    const { id, first } = await publishedAsset();
    const fileId = fileIdOf(await upload(id, text("to reject"), "no.txt", "scanner"));
    const hold = await holdOf(id, fileId);
    expect((await decide(hold.id, "reject", "cataloger")).status).toBe(403);
    const rejected = await decide(hold.id, "reject", "manager");
    expect(rejected.status).toBe(200);
    expect(rejected.json).toMatchObject({ fileKept: false, hold: { state: "rejected" } });
    expect((await staffFiles(id, "manager")).map((f) => f.id)).toEqual([first]);
    expect(await publicFiles(id)).toEqual([first]);
    expect((await visit(`/records/${id}/files/${fileId}`)).statusCode).toBe(404);
  });

  it("can be taken back by whoever attached it, and by nobody else", async () => {
    const { id, first } = await publishedAsset();
    const fileId = fileIdOf(await upload(id, text("to withdraw"), "back.txt", "scanner"));
    const hold = await holdOf(id, fileId);
    expect((await decide(hold.id, "withdraw", "cataloger")).status).toBe(403);
    expect((await decide(hold.id, "withdraw", "manager")).status).toBe(403);
    expect((await decide(hold.id, "withdraw", "stranger")).status).toBe(404);
    const back = await decide(hold.id, "withdraw", "scanner");
    expect(back.json).toMatchObject({ fileKept: false, hold: { state: "withdrawn" } });
    expect((await staffFiles(id, "manager")).map((f) => f.id)).toEqual([first]);

    // Removing one's own waiting file is the same thing: at once, never public.
    const again = fileIdOf(await upload(id, text("removed while waiting"), "w.txt", "scanner"));
    const waiting = await holdOf(id, again);
    const removed = await remove(id, again, "scanner");
    expect(removed.status).toBe(200);
    expect(removed.json).toEqual({ removed: true });
    expect((await decide(waiting.id, "approve", "manager")).status).toBe(409);
    expect(await publicFiles(id)).toEqual([first]);
  });

  it("stays held when the step is turned off, the asset withdrawn and published again", async () => {
    const { id, first } = await publishedAsset();
    const fileId = fileIdOf(await upload(id, text("held across changes"), "h.txt", "scanner"));
    const hold = await holdOf(id, fileId);
    await step(false);
    expect(await publicFiles(id)).toEqual([first]);
    ok(
      await w.service.withdraw({ organizationId: w.a, actor: actorOf(w.root) }, id as never, {
        expectedVersion: 2,
      }),
    );
    await publishAs(w, w.a, id, 3);
    expect(await publicFiles(id)).toEqual([first]);
    expect((await decide(hold.id, "approve", "manager")).status).toBe(200);
    expect(await publicFiles(id)).toEqual([first, fileId]);
  });

  it("is public at once on a draft, and with the step off", async () => {
    await step(true);
    const draft = await makeAs(w, w.a, w.a1, asset("An invented draft with a file"));
    const onDraft = await upload(draft, text("on a draft"), "d.txt", "scanner", 1);
    expect(onDraft.json.held).toBe(false);
    const { id, first } = await publishedAsset();
    await step(false);
    const up = await upload(id, text("with the step off"), "off.txt", "scanner");
    expect(up.json.held).toBe(false);
    expect(await publicFiles(id)).toEqual([first, fileIdOf(up)]);
    await step(true);
  });
});

describe("taking a file off a published asset while the approval step is on (S-082)", () => {
  it("waits for approval, and the file stays public meanwhile", async () => {
    const { id, first } = await publishedAsset();
    const asked = await remove(id, first, "cataloger");
    expect(asked.status).toBe(202);
    expect(asked.json).toMatchObject({
      removed: false,
      hold: { change: "remove", state: "pending" },
    });
    const holdId = (asked.json.hold as { id: string }).id;
    expect(await publicFiles(id)).toEqual([first]);
    expect((await visit(`/records/${id}/files/${first}`)).statusCode).toBe(200);
    // A second ask while one waits.
    const second = await remove(id, first, "manager");
    expect(second.status).toBe(409);
    expect(second.json.error).toBe("already_pending");
    expect((await decide(holdId, "approve", "cataloger")).status).toBe(403);
    expect((await decide(holdId, "approve", "stranger")).status).toBe(404);

    const approved = await decide(holdId, "approve", "manager");
    expect(approved.json).toMatchObject({ fileKept: false, hold: { state: "approved" } });
    expect(await publicFiles(id)).toEqual([]);
    expect((await visit(`/records/${id}/files/${first}`)).statusCode).toBe(404);
    // In the file log as the approver's removal.
    const events = await w.db.rows<{ kind: string; actor: string }>(sql`
      SELECT kind, actor FROM public.stored_file_events
      WHERE file_id = ${first}::uuid ORDER BY occurred_at DESC LIMIT 1`);
    expect(events[0]).toEqual({ kind: "removed", actor: actorOf(w.manager) });
  });

  it("when rejected or taken back leaves the file where it is", async () => {
    const { id, first } = await publishedAsset();
    const one = await remove(id, first, "cataloger");
    const rejected = await decide((one.json.hold as { id: string }).id, "reject", "manager");
    expect(rejected.json).toMatchObject({ fileKept: true, hold: { state: "rejected" } });
    const two = await remove(id, first, "cataloger");
    expect(two.status).toBe(202);
    const back = await decide((two.json.hold as { id: string }).id, "withdraw", "cataloger");
    expect(back.json).toMatchObject({ fileKept: true, hold: { state: "withdrawn" } });
    expect(await publicFiles(id)).toEqual([first]);
  });

  it("is made at once when nothing is reviewed any more, ending the waiting ask", async () => {
    const { id, first } = await publishedAsset();
    const asked = await remove(id, first, "cataloger");
    expect(asked.status).toBe(202);
    const holdId = (asked.json.hold as { id: string }).id;
    // The step goes off: the file comes off like any other, by anyone who may.
    await step(false);
    const removed = await remove(id, first, "manager");
    expect(removed.status).toBe(200);
    expect(removed.json).toEqual({ removed: true });
    expect(await publicFiles(id)).toEqual([]);
    const rows = await w.db.rows<{ state: string; decided_by: string }>(sql`
      SELECT state, decided_by FROM public.stored_file_holds WHERE id = ${holdId}::uuid`);
    expect(rows).toEqual([{ state: "withdrawn", decided_by: actorOf(w.manager) }]);
    await step(true);
  });

  it("is not asked of a Scanner for someone else's file", async () => {
    const { id, first } = await publishedAsset();
    expect((await remove(id, first, "scanner")).status).toBe(403);
    expect(await queue("manager")).not.toContainEqual(expect.objectContaining({ fileId: first }));
  });
});

describe("the hold rows (0132)", () => {
  it("refuse a bad address, a body, and a hold that doesn't exist alike", async () => {
    expect((await decide("not-an-id", "approve", "manager")).status).toBe(404);
    expect((await decide(newSiteId(), "approve", "manager")).status).toBe(404);
    const withBody = await staff.inject({
      method: "POST",
      url: `/api/file-holds/${newSiteId()}/approve`,
      headers: { ...headers("manager"), "content-type": "application/json" },
      payload: "{}",
    });
    expect(withBody.statusCode).toBe(400);
  });

  it("are written by the database for any insert of a file on a published asset, and can't be undone", async () => {
    const { id, first } = await publishedAsset();
    // A file row stored some other way than the service's attach.
    const fileId = newSiteId();
    await w.db.transaction(async (tx) => {
      await tx.execute(sql`
        INSERT INTO public.stored_files (organization_id, id, record_id, sha256, byte_size,
          media_type, original_name, created_by, created_at)
        VALUES (${w.a}::uuid, ${fileId}::uuid, ${id}::uuid, ${"ab".repeat(32)}, 5, 'text/plain',
          'direct.txt', ${actorOf(scanner)}, date_trunc('milliseconds', now()))`);
    });
    expect(await publicFiles(id)).toEqual([first]);
    const attempt = (statement: ReturnType<typeof sql>) =>
      w.db
        .transaction((tx) => tx.execute(statement))
        .then(
          () => "done",
          (e: unknown) => (e as { constraint?: string }).constraint ?? String(e),
        );
    // Not deleted, not pointed elsewhere, not made already approved; and
    // once decided, never decided again or moved back to waiting.
    expect(
      await attempt(sql`DELETE FROM public.stored_file_holds WHERE file_id = ${fileId}::uuid`),
    ).not.toBe("done");
    expect(
      await attempt(sql`UPDATE public.stored_file_holds SET file_id = ${first}::uuid
        WHERE file_id = ${fileId}::uuid`),
    ).toBe("stored_file_holds_guard");
    expect(
      await attempt(sql`INSERT INTO public.stored_file_holds (organization_id, id, record_id,
          file_id, change, proposed_by, state, decided_by, decided_at)
        VALUES (${w.a}::uuid, ${newSiteId()}::uuid, ${id}::uuid, ${first}::uuid, 'attach',
          ${actorOf(scanner)}, 'approved', ${actorOf(scanner)}, now())`),
    ).toBe("stored_file_holds_guard");
    expect(await publicFiles(id)).toEqual([first]);
    // Rejected as the database alone would leave it (the file's row still
    // there): it can't be turned into an approval, and stays out.
    const set = (state: string, from: string) =>
      attempt(sql`UPDATE public.stored_file_holds
        SET state = ${state}, decided_by = ${actorOf(scanner)}
        WHERE file_id = ${fileId}::uuid AND state = ${from}`);
    expect(await set("rejected", "pending")).toBe("done");
    expect(await set("approved", "rejected")).toBe("stored_file_holds_guard");
    expect(
      await attempt(sql`UPDATE public.stored_file_holds
        SET state = 'pending', decided_by = NULL, decided_at = NULL
        WHERE file_id = ${fileId}::uuid`),
    ).toBe("stored_file_holds_guard");
    expect(await publicFiles(id)).toEqual([first]);
  });
});
