// Changes of a public recording's captions, subtitles, descriptions and
// chapters behind the approval step (S-523), end to end through the staff
// and public servers: held while the step is on, never public until someone
// who may publish approves them, taken back or rejected without a trace on
// the public page, and refused by the database whatever path tries to save
// one. Every record, file and caption is invented.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  csrfTokenFor,
  newRecordId,
  newSiteId,
  type OrganizationId,
  type UserId,
} from "@oculus/core";
import {
  grantPublicReaderRole,
  openDatabase,
  sql,
  type Database,
  type Queryable,
} from "@oculus/db";
import { insertFileTrack } from "@oculus/db/on-demand";
import { createService, openFileStore, type FileStore } from "@oculus/service";
import type { FastifyInstance } from "fastify";
import { testServerUrl } from "../../db/src/test-database.fixtures.js";
import { OCULUS_COOKIES } from "./cookies.js";
import { publicApiRoutes } from "./public-api.js";
import { publicPages } from "./public-pages.js";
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
  type World,
} from "./staff-api.fixtures.js";

const ADMIN = "http://localhost";
const PUBLIC = "http://127.0.0.1";
let w: World;
let readerRole: string;
let reader: Database;
let filesDir: string;
let store: FileStore;
let staff: FastifyInstance;
let site: FastifyInstance;
const tokens: Record<string, string> = {};
let seq = 0;

async function withRole(q: Queryable, statement: string, role: string): Promise<void> {
  await q.rows(sql`SELECT set_config('oculus_test.role', ${role}, true),
                          set_config('oculus_test.statement', ${statement}, true)`);
  await q.execute(sql`DO $$ BEGIN
    EXECUTE format(current_setting('oculus_test.statement'), current_setting('oculus_test.role'));
  END $$`);
}

interface Reply {
  status: number;
  json: Record<string, unknown>;
  body: string;
}

async function ask(
  as: string,
  method: "GET" | "POST" | "PUT" | "DELETE",
  url: string,
  body?: object,
): Promise<Reply> {
  const token = tokens[as] ?? "";
  const r = await staff.inject({
    method,
    url,
    headers: {
      host: "localhost",
      origin: ADMIN,
      cookie: `${OCULUS_COOKIES.session}=${token}`,
      [CSRF_HEADER]: csrfTokenFor(token) ?? "",
    },
    ...(body === undefined ? {} : { payload: body }),
  });
  let json: Record<string, unknown> = {};
  try {
    json = JSON.parse(r.body) as Record<string, unknown>;
  } catch {
    // A track's text, or nothing.
  }
  return { status: r.statusCode, json, body: r.body };
}

const vttOf = (words: string) => `WEBVTT\n\n00:00:01.000 --> 00:00:03.000\n${words}\n`;
const captions = (words: string, more: object = {}) => ({
  track: { kind: "captions", language: "en", label: "English", vtt: vttOf(words), ...more },
});
const step = async (on: boolean): Promise<void> => {
  ok(await w.service.changeApprovalStep({ organizationId: w.a, actor: actorOf(w.root) }, on));
};

interface Recording {
  readonly id: string;
  readonly file: string;
  readonly tracks: string;
}

/** A recording on A1 with nothing on it; published, and the step on, unless told otherwise. */
async function recording(options: { published?: boolean } = {}): Promise<Recording> {
  await step(false);
  const id = await makeAs(w, w.a, w.a1, {
    kind: "digital_asset",
    mediaType: "audio/mpeg",
    title: `An invented interview ${String(++seq)}`,
    templateKey: "t-asset",
    fields: { rights: { uri: INC } },
  });
  const file = await upload(id, 1);
  if (options.published !== false) {
    ok(
      await w.service.publish({ organizationId: w.a, actor: actorOf(w.root) }, id as never, {
        expectedVersion: 1,
        confirm: true,
      }),
    );
  }
  await step(true);
  return { id, file, tracks: `/api/records/${id}/files/${file}/tracks` };
}

async function upload(id: string, version: number): Promise<string> {
  const token = tokens.cataloger ?? "";
  const r = await staff.inject({
    method: "POST",
    url: `/api/records/${id}/files`,
    headers: {
      host: "localhost",
      origin: ADMIN,
      cookie: `${OCULUS_COOKIES.session}=${token}`,
      [CSRF_HEADER]: csrfTokenFor(token) ?? "",
      "content-type": "application/octet-stream",
      "if-match": `"v${String(version)}"`,
      [FILE_NAME_HEADER]: "interview.mp3",
    },
    payload: Buffer.concat([
      Buffer.from("ID3\x04\x00\x00\x00\x00\x00\x00", "latin1"),
      Buffer.alloc(2000, ++seq % 250),
    ]),
  });
  expect(r.statusCode, r.body).toBe(201);
  return r.json<{ file: { id: string } }>().file.id;
}

/** What a visitor's item page says, and what a track's own address answers. */
const page = async (r: Recording): Promise<string> => {
  const got = await site.inject({
    method: "GET",
    url: `/records/${r.id}`,
    headers: { host: "127.0.0.1", accept: "text/html" },
  });
  expect(got.statusCode, got.body).toBe(200);
  return got.body;
};
const publicTrack = (r: Recording, trackId: string) =>
  site.inject({
    method: "GET",
    url: `/records/${r.id}/files/${r.file}/tracks/${trackId}`,
    headers: { host: "127.0.0.1" },
  });

interface Hold {
  id: string;
  trackId: string;
  change: string;
  label: string;
  own: boolean;
  mayDecide: boolean;
}
const heldOf = (r: Reply): Hold => {
  expect(r.status, r.body).toBe(202);
  return r.json.held as Hold;
};
const decide = (as: string, hold: Hold, move: "approve" | "reject" | "withdraw") =>
  ask(as, "POST", `/api/track-holds/${hold.id}/${move}`);
const waiting = async (as: string, r: Recording): Promise<Hold[]> =>
  (await ask(as, "GET", `/api/track-holds?file=${r.file}`)).json.holds as Hold[];

beforeAll(async () => {
  w = await makeWorld();
  readerRole = `oculus_s523_reader_${newSiteId().slice(0, 8)}`;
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
  filesDir = mkdtempSync(join(tmpdir(), "oculus-s523-files-"));
  store = await openFileStore({ dir: filesDir, maxFileBytes: 8 * 1024 * 1024 });
  const service = createService(w.db, { files: store });
  expect(await service.bindFileStore()).toEqual({ ok: true });
  staff = await buildServer({
    env: { OCULUS_ORIGINS: ADMIN },
    logger: false,
    routes: staffApiRoutes({ db: w.db, service, files: store }),
  });
  const make = async (name: string, user: UserId, org: OrganizationId) => {
    tokens[name] = (await fullSession(w.db, user, org)).token;
  };
  await make("manager", w.manager, w.a);
  await make("cataloger", w.cataloger, w.a);
  await make("reader", w.reader, w.a);
  await make("stranger", w.stranger, w.b);
  ok(
    await w.service.saveDublinCoreMapping(
      { organizationId: w.a, actor: actorOf(w.root) },
      "t-asset",
      { entries: [{ field: "rights", term: "rights" }] },
      { expectedVersion: 0 },
    ),
  );
  const sites = await checkPublicSites(w.db, reader, [{ origin: PUBLIC, siteId: w.a1 }]);
  const pages = publicPages({ db: reader, sites, listDb: w.db });
  site = await buildServer({
    env: { OCULUS_ORIGINS: `${ADMIN},${PUBLIC}` },
    logger: false,
    routes: [
      ...publicApiRoutes({
        db: reader,
        sites,
        files: { store },
        staffDb: w.db,
        pages: pages.hooks,
      }),
      ...pages.routes,
    ],
  });
}, 120_000);

afterAll(async () => {
  await staff.close();
  await site.close();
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

describe("a public recording's tracks while the approval step is on (S-523)", () => {
  it("shows a new track to visitors only once someone who may publish approves it", async () => {
    const r = await recording();
    const hold = heldOf(await ask("cataloger", "POST", r.tracks, captions("Secret first words")));
    expect(hold).toMatchObject({ change: "add", label: "English", state: "pending" });
    // Nothing of it for a visitor, on the page or at the address it will have.
    expect(await page(r)).not.toContain("Secret first words");
    expect(await page(r)).not.toContain("<track");
    expect((await publicTrack(r, hold.trackId)).statusCode).toBe(404);
    expect((await publicTrack(r, hold.id)).statusCode).toBe(404);
    // Staff see it waiting, with its words; the tracks themselves are unchanged.
    expect((await ask("cataloger", "GET", r.tracks)).json.tracks).toEqual([]);
    expect(await waiting("cataloger", r)).toEqual([
      expect.objectContaining({ id: hold.id, own: true, mayDecide: false }),
    ]);
    expect(await waiting("manager", r)).toEqual([
      expect.objectContaining({ id: hold.id, own: false, mayDecide: true }),
    ]);
    const words = await ask("manager", "GET", `/api/track-holds/${hold.id}/vtt`);
    expect(words.body).toContain("Secret first words");
    // The one who asked can't approve it; people who can't see or change the record learn nothing.
    expect((await decide("cataloger", hold, "approve")).status).toBe(403);
    expect((await decide("stranger", hold, "approve")).status).toBe(404);
    expect((await ask("stranger", "GET", `/api/track-holds/${hold.id}/vtt`)).status).toBe(404);
    expect(await waiting("stranger", r)).toEqual([]);
    expect(await waiting("reader", r)).toEqual([]);
    expect((await ask("reader", "GET", `/api/track-holds/${hold.id}/vtt`)).status).toBe(404);
    expect((await decide("manager", hold, "withdraw")).status).toBe(403);
    expect(await page(r)).not.toContain("<track");

    const approved = await decide("manager", hold, "approve");
    expect(approved.status, approved.body).toBe(200);
    expect(await page(r)).toContain(`/tracks/${hold.trackId}`);
    expect(await page(r)).toContain("Secret first words");
    expect((await publicTrack(r, hold.trackId)).body).toContain("Secret first words");
    // Decided once; its text isn't kept beside the track's.
    expect((await decide("manager", hold, "reject")).status).toBe(409);
    expect((await ask("manager", "GET", `/api/track-holds/${hold.id}/vtt`)).status).toBe(404);
    expect(await waiting("manager", r)).toEqual([]);
  });

  it("keeps the public words while a change or a removal waits, is rejected or taken back", async () => {
    const r = await recording();
    const first = heldOf(await ask("cataloger", "POST", r.tracks, captions("The approved words")));
    expect((await decide("manager", first, "approve")).status).toBe(200);
    const one = `${r.tracks}/${first.trackId}`;

    const change = heldOf(await ask("cataloger", "PUT", one, captions("The changed words")));
    expect(change).toMatchObject({ change: "replace", trackId: first.trackId });
    expect((await publicTrack(r, first.trackId)).body).toContain("The approved words");
    expect(await page(r)).not.toContain("The changed words");
    // One change of a track waits at a time, whoever asks.
    const second = await ask("manager", "DELETE", one);
    expect([second.status, second.json.error]).toEqual([409, "already_pending"]);
    expect((await decide("manager", change, "reject")).status).toBe(200);
    expect((await publicTrack(r, first.trackId)).body).toContain("The approved words");

    const removal = heldOf(await ask("cataloger", "DELETE", one));
    expect(removal.change).toBe("remove");
    expect((await publicTrack(r, first.trackId)).statusCode).toBe(200);
    expect((await decide("cataloger", removal, "withdraw")).status).toBe(200);
    expect((await publicTrack(r, first.trackId)).statusCode).toBe(200);

    const again = heldOf(await ask("cataloger", "PUT", one, captions("The changed words")));
    expect((await decide("manager", again, "approve")).status).toBe(200);
    expect((await publicTrack(r, first.trackId)).body).toContain("The changed words");
    const gone = heldOf(await ask("manager", "DELETE", one));
    // Someone who may publish still asks first, then approves their own.
    expect((await publicTrack(r, first.trackId)).statusCode).toBe(200);
    expect((await decide("manager", gone, "approve")).status).toBe(200);
    expect((await publicTrack(r, first.trackId)).statusCode).toBe(404);

    // The change log names what was asked and decided, and by whom.
    const log = await w.db.rows<{ kind: string; actor: string }>(sql`
      SELECT kind, actor FROM public.recording_track_events
      WHERE record_id = ${r.id}::uuid ORDER BY id`);
    const cataloger = actorOf(w.cataloger);
    const manager = actorOf(w.manager);
    expect(log.map((l) => [l.kind, l.actor])).toEqual([
      ["asked_add", cataloger],
      ["approved", manager],
      ["added", cataloger],
      ["asked_replace", cataloger],
      ["rejected", manager],
      ["asked_remove", cataloger],
      ["withdrawn", cataloger],
      ["asked_replace", cataloger],
      ["approved", manager],
      ["replaced", cataloger],
      ["asked_remove", manager],
      ["approved", manager],
      ["removed", manager],
    ]);
    // And the change log's own screen reads it.
    const trail = await w.service.auditTrail(
      { organizationId: w.a, actor: manager },
      { record: r.id, limit: 100 },
    );
    if (!trail.ok) throw new Error("no trail");
    const lines = trail.value.entries.filter((e) => e.type === "track").map((e) => e.kind);
    expect(lines).toEqual(log.map((l) => l.kind).reverse());
  });

  it("refuses a second track of the same kind and language when asked, and when approved", async () => {
    const r = await recording();
    const first = heldOf(await ask("cataloger", "POST", r.tracks, captions("One")));
    const twice = await ask("cataloger", "POST", r.tracks, captions("Two"));
    expect([twice.status, twice.json.error]).toEqual([409, "already_pending"]);
    const spanish = heldOf(
      await ask(
        "cataloger",
        "POST",
        r.tracks,
        captions("Uno", { language: "es", label: "Español" }),
      ),
    );
    expect((await decide("manager", first, "approve")).status).toBe(200);
    const clash = await ask("cataloger", "POST", r.tracks, captions("Three"));
    expect(clash.status).toBe(422);
    expect(clash.body).toContain("track_exists");
    // The English one asked to become Spanish while the Spanish one still waits: the later approval is refused whole.
    const becomes = heldOf(
      await ask(
        "cataloger",
        "PUT",
        `${r.tracks}/${first.trackId}`,
        captions("Otro", { language: "es", label: "Otro" }),
      ),
    );
    expect((await decide("manager", becomes, "approve")).status).toBe(200);
    const refused = await decide("manager", spanish, "approve");
    expect(refused.status).toBe(422);
    expect(await waiting("manager", r)).toEqual([
      expect.objectContaining({ id: spanish.id, state: "pending" }),
    ]);
    expect((await decide("cataloger", spanish, "withdraw")).status).toBe(200);
  });

  it("saves at once on a draft, on a file still waiting itself, and with the step off", async () => {
    const draft = await recording({ published: false });
    expect((await ask("cataloger", "POST", draft.tracks, captions("Draft words"))).status).toBe(
      201,
    );

    const r = await recording();
    const file = await upload(r.id, 2);
    const held = { id: r.id, file, tracks: `/api/records/${r.id}/files/${file}/tracks` };
    // The file isn't public until approved, and its tracks are reviewed with it.
    const early = await ask("cataloger", "POST", held.tracks, captions("Early words"));
    expect(early.status, early.body).toBe(201);
    expect(await page(r)).not.toContain("Early words");
    const trackId = (early.json.track as { id: string }).id;
    expect((await publicTrack(held, trackId)).statusCode).toBe(404);

    const change = heldOf(await ask("cataloger", "POST", r.tracks, captions("Asked words")));
    await step(false);
    const now = await ask("cataloger", "POST", r.tracks, captions("Words saved at once"));
    expect(now.status, now.body).toBe(201);
    // What waited for the same track ends with it.
    expect(await waiting("manager", r)).toEqual([]);
    expect((await decide("manager", change, "approve")).status).toBe(409);
    expect(await page(r)).toContain("Words saved at once");
  });

  it("ends a waiting change when its recording is taken away", async () => {
    const r = await recording();
    const hold = heldOf(await ask("cataloger", "POST", r.tracks, captions("Never shown")));
    await step(false);
    ok(
      await createService(w.db, { files: store }).removeFile(
        { organizationId: w.a, actor: actorOf(w.root) },
        r.id as never,
        r.file,
        { expectedVersion: 2 },
      ),
    );
    const [row] = await w.db.rows<{
      state: string;
      vtt: string | null;
      decided_by: string | null;
    }>(sql`
      SELECT state, vtt, decided_by::text FROM public.recording_track_holds
      WHERE id = ${hold.id}::uuid`);
    expect(row).toEqual({ state: "closed", vtt: null, decided_by: null });
    expect((await decide("manager", hold, "approve")).status).toBe(404);
  });

  it("is held by the database too: no path makes a track public unreviewed", async () => {
    const r = await recording();
    const track = {
      organizationId: w.a,
      id: newRecordId(),
      fileId: r.file,
      kind: "captions",
      language: "en",
      label: "English",
      vtt: vttOf("Slipped in"),
      cueCount: 1,
      savedBy: w.root,
    };
    await expect(insertFileTrack(w.db, track)).rejects.toMatchObject({
      constraint: "recording_tracks_need_approval",
    });
    const hold = heldOf(await ask("cataloger", "POST", r.tracks, captions("Asked")));
    // An approval from an earlier transaction, or of other words, opens nothing.
    expect((await decide("manager", hold, "approve")).status).toBe(200);
    await expect(
      w.db.execute(sql`UPDATE public.recording_tracks SET label = 'Changed'
        WHERE id = ${hold.trackId}::uuid`),
    ).rejects.toMatchObject({ constraint: "recording_tracks_need_approval" });
    // Decided once, never deleted; the public reader can't read them at all.
    await expect(
      w.db.execute(sql`UPDATE public.recording_track_holds SET state = 'rejected'
        WHERE id = ${hold.id}::uuid`),
    ).rejects.toThrow();
    await expect(
      w.db.execute(sql`DELETE FROM public.recording_track_holds WHERE id = ${hold.id}::uuid`),
    ).rejects.toThrow();
    await expect(
      reader.rows(sql`SELECT vtt FROM public.recording_track_holds LIMIT 1`),
    ).rejects.toThrow();
  });

  it("lists the site's waiting changes a page at a time, and refuses a bad cursor", async () => {
    const r = await recording();
    const hold = heldOf(await ask("cataloger", "POST", r.tracks, captions("Waiting")));
    const all = await ask("manager", "GET", "/api/track-holds");
    expect(all.json.next).toBeNull();
    expect((all.json.holds as Hold[]).map((h) => h.id)).toContain(hold.id);
    const after = await ask("manager", "GET", `/api/track-holds?after=${hold.id}`);
    expect((after.json.holds as Hold[]).map((h) => h.id)).not.toContain(hold.id);
    expect((await ask("manager", "GET", "/api/track-holds?after=x")).status).toBe(422);
    expect((await ask("manager", "POST", "/api/track-holds/not-an-id/approve")).status).toBe(404);
  });
});
