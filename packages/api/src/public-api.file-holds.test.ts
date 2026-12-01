// Files of a published asset behind the approval step (S-082, D-181,
// migration 0144), tried from both sides: staff attach and remove over the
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

describe("the hold rows (0144)", () => {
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

// S-112 (D-200): what S-082's review left. Held file changes in the audit
// trail, holds closed with their asset, the waiting list paged, Remove for
// an editor, a held file on a receiving site, and the review queue's count
// of files added after a record was sent for review.
describe("held file changes after S-082 (S-112)", () => {
  interface Line {
    type: string;
    kind?: string;
    holdId?: string;
    actor?: string;
    [k: string]: unknown;
  }
  const trail = async (who: UserId, org: OrganizationId = w.a): Promise<Line[]> => {
    const r = await w.service.auditTrail(
      { organizationId: org, actor: actorOf(who) },
      {
        limit: 100,
      },
    );
    return r.ok ? (r.value.entries as unknown as Line[]) : [];
  };
  const holdLines = (lines: Line[], holdId: string) =>
    lines.filter((l) => l.type === "file_hold" && l.holdId === holdId);

  it("puts each held change and its decision in the audit trail, for those who see the asset only", async () => {
    const { id } = await publishedAsset();
    const fileId = fileIdOf(await upload(id, text("for the trail"), "trail.txt", "scanner"));
    const hold = await holdOf(id, fileId);
    expect((await decide(hold.id, "approve", "manager")).status).toBe(200);
    const asked = await remove(id, fileId, "cataloger");
    const removal = (asked.json.hold as { id: string }).id;
    expect((await decide(removal, "reject", "manager")).status).toBe(200);

    const lines = await trail(w.root);
    expect(holdLines(lines, hold.id)).toEqual([
      expect.objectContaining({
        kind: "approved",
        change: "attach",
        actor: actorOf(w.manager),
        recordId: id,
        fileId,
        fileName: "trail.txt",
        deleted: false,
      }),
      expect.objectContaining({ kind: "asked", change: "attach", actor: actorOf(scanner) }),
    ]);
    expect(holdLines(lines, removal).map((l) => [l.kind, l.change, l.actor])).toEqual([
      ["rejected", "remove", actorOf(w.manager)],
      ["asked", "remove", actorOf(w.cataloger)],
    ]);
    // The manager of A1 sees them; filtered by the record, and by the person.
    const record = await w.service.auditTrail(
      { organizationId: w.a, actor: actorOf(w.manager) },
      { record: id, limit: 100 },
    );
    if (!record.ok) throw new Error("no trail");
    expect(record.value.entries.filter((e) => e.type === "file_hold")).toHaveLength(4);
    const byScanner = await w.service.auditTrail(
      { organizationId: w.a, actor: actorOf(w.root) },
      { person: scanner, limit: 100 },
    );
    if (!byScanner.ok) throw new Error("no trail");
    const scannerHolds = byScanner.value.entries.filter((e) => e.type === "file_hold");
    expect(new Set(scannerHolds.map((e) => e.actor))).toEqual(new Set([actorOf(scanner)]));
    expect(scannerHolds).toContainEqual(
      expect.objectContaining({ holdId: hold.id, kind: "asked" }),
    );
    // A cataloger of A1 sees A1's history (records.history), as its file events.
    expect(holdLines(await trail(w.cataloger), hold.id)).toHaveLength(2);
    // The attack: someone without A1's history (a cataloger of A2 only, a
    // read-only person, the Scanner who asked, donor relations) and another
    // organization never read A1's held changes or their file names.
    for (const [who, org] of [
      [w.other, w.a],
      [w.reader, w.a],
      [scanner, w.a],
      [w.donor, w.a],
      [w.stranger, w.b],
    ] as const) {
      const theirs = await trail(who, org);
      expect(theirs.filter((l) => l.type === "file_hold" && l.recordId === id)).toEqual([]);
      expect(JSON.stringify(theirs)).not.toContain("trail.txt");
    }
  });

  it("pages the trail through held changes without losing or repeating one", async () => {
    const { id } = await publishedAsset();
    for (let i = 0; i < 3; i += 1) {
      await upload(id, text(`paged ${String(i)}`), `p${String(i)}.txt`, "scanner");
    }
    const seen: string[] = [];
    let after: string | undefined;
    for (let pages = 0; pages < 50; pages += 1) {
      const r = await w.service.auditTrail(
        { organizationId: w.a, actor: actorOf(w.root) },
        { record: id, limit: 2, ...(after === undefined ? {} : { after }) },
      );
      if (!r.ok) throw new Error("no trail");
      for (const e of r.value.entries) {
        if (e.type === "file_hold") seen.push(`${e.holdId}:${e.kind}`);
      }
      if (r.value.next === null) break;
      after = r.value.next;
    }
    expect(seen).toHaveLength(3);
    expect(new Set(seen).size).toBe(3);
  });

  it("closes a waiting hold when its asset is deleted, in the trail as automatic", async () => {
    const { id, first } = await publishedAsset();
    const fileId = fileIdOf(await upload(id, text("left behind"), "left.txt", "scanner"));
    const hold = await holdOf(id, fileId);
    // The files leave some way that doesn't decide the hold (straight SQL,
    // as an older path or a repair would), then the asset is withdrawn
    // and deleted.
    await w.db.execute(sql`DELETE FROM public.stored_files
      WHERE organization_id = ${w.a}::uuid AND record_id = ${id}::uuid`);
    const root = { organizationId: w.a, actor: actorOf(w.root) };
    ok(await w.service.withdraw(root, id as never, { expectedVersion: 2 }));
    ok(await w.service.deleteRecord(root, id as never, { expectedVersion: 3 }));
    const rows = await w.db.rows<{ state: string; decided_by: string | null; why: string | null }>(
      sql`SELECT state, decided_by, decision_reason AS why FROM public.stored_file_holds
          WHERE id = ${hold.id}::uuid`,
    );
    expect(rows).toEqual([{ state: "closed", decided_by: null, why: "record_deleted" }]);
    expect(holdLines(await trail(w.root), hold.id)).toEqual([
      expect.objectContaining({
        kind: "closed",
        actor: "automatic",
        reason: "record_deleted",
        deleted: true,
        title: null,
      }),
      expect.objectContaining({ kind: "asked" }),
    ]);
    // A site manager sees a deleted asset's lines no more than its file events.
    expect(holdLines(await trail(w.manager), hold.id)).toEqual([]);
    expect(first).not.toBe(fileId);
    // Closed is a decision: nothing reopens or changes it.
    await expect(
      w.db.execute(sql`UPDATE public.stored_file_holds SET state = 'pending', decided_at = NULL,
        decision_reason = NULL WHERE id = ${hold.id}::uuid`),
    ).rejects.toMatchObject({ constraint: "stored_file_holds_guard" });
    // And a closed hold says why; a person's decision never carries a reason.
    await expect(
      w.db.execute(sql`INSERT INTO public.stored_file_holds (organization_id, id, record_id,
          file_id, change, proposed_by) VALUES (${w.a}::uuid, ${newSiteId()}::uuid,
          ${newSiteId()}::uuid, ${newSiteId()}::uuid, 'attach', ${actorOf(scanner)})`),
    ).resolves.toBe(1);
    await expect(
      w.db.execute(sql`UPDATE public.stored_file_holds SET state = 'closed'
        WHERE organization_id = ${w.a}::uuid AND state = 'pending'
          AND NOT EXISTS (SELECT 1 FROM public.records r WHERE r.id = record_id)`),
    ).rejects.toMatchObject({ constraint: "stored_file_holds_decided" });
    await expect(
      w.db.execute(sql`UPDATE public.stored_file_holds SET state = 'rejected',
          decided_by = ${actorOf(w.root)}, decision_reason = 'record_deleted'
        WHERE organization_id = ${w.a}::uuid AND state = 'pending'
          AND NOT EXISTS (SELECT 1 FROM public.records r WHERE r.id = record_id)`),
    ).rejects.toMatchObject({ constraint: "stored_file_holds_decided" });
  });

  it("pages the waiting list, and lists nothing to someone who sees none of the assets", async () => {
    const { id } = await publishedAsset();
    const made: string[] = [];
    for (let i = 0; i < 4; i += 1) {
      made.push(
        fileIdOf(await upload(id, text(`queued ${String(i)}`), `q${String(i)}.txt`, "scanner")),
      );
    }
    const all = replyOf(
      await staff.inject({
        method: "GET",
        url: "/api/file-holds",
        headers: headers("manager", false),
      }),
    );
    expect(all.status).toBe(200);
    expect(all.json.next).toBeNull();
    const listed = all.json.holds as (Hold & { fileId: string; proposedAt: string })[];
    expect(made.every((f) => listed.some((h) => h.fileId === f))).toBe(true);
    // Oldest first, and `after` goes on after a hold.
    const times = listed.map((h) => h.proposedAt);
    expect([...times].sort()).toEqual(times);
    const cut = listed.findIndex((h) => h.fileId === made[1]);
    const rest = replyOf(
      await staff.inject({
        method: "GET",
        url: `/api/file-holds?after=${listed[cut]?.id ?? ""}`,
        headers: headers("manager", false),
      }),
    );
    expect((rest.json.holds as Hold[]).map((h) => h.id)).toEqual(
      listed.slice(cut + 1).map((h) => h.id),
    );
    // A bad cursor, and someone who sees none of A1's assets.
    const bad = replyOf(
      await staff.inject({
        method: "GET",
        url: "/api/file-holds?after=nope",
        headers: headers("manager", false),
      }),
    );
    expect(bad.status).toBe(422);
    expect(JSON.stringify(bad.json)).toContain("invalid_after");
    for (const who of ["other", "stranger", "reader"]) {
      expect((await queue(who)).filter((h) => made.includes(h.fileId ?? ""))).toEqual([]);
    }
    // The publisher is offered the decision; a cataloger sees the waiting
    // files without it.
    expect((await queue("cataloger")).filter((h) => made.includes(h.fileId ?? ""))).toEqual(
      expect.arrayContaining([expect.objectContaining({ mayDecide: false })]),
    );
    expect(listed.find((h) => h.fileId === made[0])).toMatchObject({ mayDecide: true });
  });

  it("offers Remove of someone else's waiting upload to an editor, never to a Scanner", async () => {
    const { id } = await publishedAsset();
    const fileId = fileIdOf(await upload(id, text("someone else's"), "else.txt", "scanner"));
    expect(await holdOf(id, fileId, "cataloger")).toMatchObject({
      own: false,
      mayDecide: false,
      mayRemove: true,
    });
    expect(await holdOf(id, fileId, "scanner")).toMatchObject({ own: true, mayRemove: true });
    // Another Scanner's upload: this Scanner may not remove it, and isn't told so.
    const byCataloger = fileIdOf(await upload(id, text("a cataloger's"), "cat.txt", "cataloger"));
    expect(await holdOf(id, byCataloger, "scanner")).toMatchObject({
      own: false,
      mayRemove: false,
    });
    expect((await remove(id, byCataloger, "scanner")).status).toBe(403);
    // The cataloger removes the Scanner's at once: it was never public.
    const holdId = (await holdOf(id, fileId)).id;
    const removed = await remove(id, fileId, "cataloger");
    expect(removed.json).toEqual({ removed: true });
    const rows = await w.db.rows<{ state: string }>(
      sql`SELECT state FROM public.stored_file_holds WHERE id = ${holdId}::uuid`,
    );
    expect(rows).toEqual([{ state: "withdrawn" }]);
    // A waiting removal is never "removable" from the list.
    const { id: other, first } = await publishedAsset();
    expect((await remove(other, first, "cataloger")).status).toBe(202);
    expect(await holdOf(other, first, "cataloger")).toMatchObject({
      change: "remove",
      mayRemove: false,
    });
  });

  it("keeps a held file off a receiving site until approved at home (D-111)", async () => {
    await step(false);
    const home = { organizationId: w.a, actor: actorOf(w.root), siteId: w.a2 };
    const item = await makeAs(w, w.a, w.a2, asset(`An invented shared letter ${String(++seq)}`));
    const first = fileIdOf(await upload(item, text("shared first"), "s1.txt", "other", 1));
    await publishAs(w, w.a, item);
    const share = ok(
      await w.service.offerRecord(home, {
        recordId: item,
        targetOrganizationId: w.a,
        targetSiteId: w.a1,
      }),
    );
    ok(
      await w.service.acceptShare(
        { organizationId: w.a, actor: actorOf(w.root), siteId: w.a1 },
        share.id,
      ),
    );
    await step(true);
    // The public host here is A1's: the item is shared into it.
    expect(await publicFiles(item)).toEqual([first]);
    const up = await upload(item, text("held at home"), "s2.txt", "other");
    expect(up.json.held).toBe(true);
    const fileId = fileIdOf(up);
    expect(await publicFiles(item)).toEqual([first]);
    const unknown = await visit(
      `/records/${item}/files/${"0".repeat(8)}-0000-4000-8000-${"0".repeat(12)}`,
    );
    const held = await visit(`/records/${item}/files/${fileId}`);
    expect(held.statusCode).toBe(404);
    expect(held.body).toBe(unknown.body);
    expect((await visit(`/iiif/${item}/manifest`)).body).not.toContain(fileId);
    // A1's manager (the receiving site) can't decide it: it is A2's.
    const hold = await holdOf(item, fileId, "root");
    expect((await decide(hold.id, "approve", "manager")).status).not.toBe(200);
    expect(await publicFiles(item)).toEqual([first]);
    expect((await decide(hold.id, "approve", "root")).status).toBe(200);
    expect(await publicFiles(item)).toEqual([first, fileId]);
    ok(await w.service.withdrawShare(home, share.id));
  });

  it("tells the review queue how many files came after a record was sent for review", async () => {
    await step(true);
    const id = await makeAs(w, w.a, w.a1, asset(`An invented asset for review ${String(++seq)}`));
    await upload(id, text("before sending"), "before.txt", "cataloger", 1);
    const cataloger = { organizationId: w.a, actor: actorOf(w.cataloger) };
    ok(await w.service.submitForReview(cataloger, id as never, { expectedVersion: 1 }));
    const entry = async () => {
      const r = await w.service.reviewQueue(
        { organizationId: w.a, actor: actorOf(w.manager) },
        {
          limit: 100,
        },
      );
      if (!r.ok) throw new Error("no queue");
      return r.value.records.find((x) => x.id === id);
    };
    expect(await entry()).toMatchObject({ filesSinceListed: 0 });
    // Not held: a draft's files aren't (D-140), so the queue says so instead.
    const late = await upload(id, text("after sending"), "after.txt", "scanner", 2);
    expect(late.json.held).toBe(false);
    expect(await entry()).toMatchObject({ filesSinceListed: 1 });
  });
});
