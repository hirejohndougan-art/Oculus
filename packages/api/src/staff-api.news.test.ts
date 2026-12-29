// A site's news posts and events (T-088j1, D-176, migration 0241) over the
// staff API against a fresh migrated database: made as drafts or published,
// listed, saved again from the version read, deleted; checked whole by core;
// an address one post per site; only for people who manage that site
// (another site's, another organization's or none to manage: 404); where an
// import came from never sent by a save. Every name is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor } from "@oculus/core";
import { sql, writePublicAccess } from "@oculus/db";
import { publishPagesHeader } from "@oculus/db/on-demand";
import { createService } from "@oculus/service";
import type { FastifyInstance } from "fastify";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, serviceErrorLogger, staffApiRoutes } from "./staff-api.js";
import { fullSession, makeWorld, type World } from "./staff-api.fixtures.js";

const ORIGIN = "http://localhost";

let w: World;
let app: FastifyInstance;
const tokens: Record<string, string> = {};

function call(
  method: "GET" | "POST" | "PUT" | "DELETE",
  url: string,
  as: string,
  options: { body?: Record<string, unknown>; ifMatch?: string } = {},
) {
  const token = tokens[as] ?? "";
  const headers: Record<string, string> = {
    host: "localhost",
    origin: ORIGIN,
    cookie: `${OCULUS_COOKIES.session}=${token}`,
  };
  if (method !== "GET") headers[CSRF_HEADER] = csrfTokenFor(token) ?? "";
  if (options.ifMatch !== undefined) headers["if-match"] = options.ifMatch;
  let payload: string | undefined;
  if (options.body !== undefined) {
    headers["content-type"] = "application/json";
    payload = JSON.stringify(options.body);
  }
  return app.inject({ method, url, headers, ...(payload === undefined ? {} : { payload }) });
}

const codesOf = (r: { body: string }): string[] =>
  (JSON.parse(r.body) as { issues?: { code: string }[] }).issues?.map((i) => i.code) ?? [];

const POST = {
  title: "The reading room reopens",
  slug: "reading-room-reopens",
  date: "2026-12-01",
  paragraphs: ["After the invented flood, the room is open <again>."],
  state: "published",
};
const EVENT = {
  title: "An invented lantern talk",
  startsAt: "2026-12-10T18:00:00.000Z",
  endsAt: "2026-12-10T19:30:00.000Z",
  place: "The reading room",
  state: "draft",
};

beforeAll(async () => {
  w = await makeWorld();
  const service = createService(w.db, { onError: serviceErrorLogger(() => undefined) });
  app = await buildServer({
    env: { OCULUS_ORIGINS: ORIGIN },
    logger: false,
    routes: staffApiRoutes({ db: w.db, service, rateLimits: { write: 10_000, read: 10_000 } }),
  });
  for (const [name, user, org] of [
    ["root", w.root, w.a],
    ["manager", w.manager, w.a],
    ["cataloger", w.cataloger, w.a],
    ["stranger", w.stranger, w.b],
    ["rootB", w.root, w.b],
  ] as const) {
    tokens[name] = (await fullSession(w.db, user, org)).token;
  }
}, 120_000);

afterAll(async () => {
  await app.close();
  await w.db.close();
  await w.testDb.drop();
});

describe("a site's news posts", () => {
  it("are made, listed newest first, saved again from the version read, and deleted", async () => {
    const url = `/api/sites/${w.a1}/news`;
    expect((await call("GET", url, "manager")).json()).toEqual({ posts: [] });
    const made = await call("POST", url, "manager", { body: POST });
    expect(made.statusCode, made.body).toBe(201);
    expect(made.headers.etag).toBe('"v1"');
    const post = made.json<{ post: { id: string; version: number } }>().post;
    expect(post).toMatchObject({
      post: {
        title: POST.title,
        slug: POST.slug,
        date: POST.date,
        paragraphs: POST.paragraphs,
      },
      state: "published",
      version: 1,
    });
    const older = await call("POST", url, "manager", {
      body: { ...POST, slug: "older-news", date: "2026-01-05", state: "draft" },
    });
    expect(older.statusCode).toBe(201);
    const list = (await call("GET", url, "manager")).json<{
      posts: { post: { slug: string } }[];
    }>();
    expect(list.posts.map((p) => p.post.slug)).toEqual(["reading-room-reopens", "older-news"]);
    // Saved again from the version read; a stale version is refused.
    const saved = await call("PUT", `${url}/${post.id}`, "manager", {
      body: { ...POST, title: "The reading room is open again", state: "draft" },
      ifMatch: '"v1"',
    });
    expect(saved.statusCode, saved.body).toBe(200);
    expect(saved.json<{ post: { version: number; state: string } }>().post).toMatchObject({
      version: 2,
      state: "draft",
    });
    const stale = await call("PUT", `${url}/${post.id}`, "manager", {
      body: POST,
      ifMatch: '"v1"',
    });
    expect(stale.statusCode).toBe(412);
    expect((await call("PUT", `${url}/${post.id}`, "manager", { body: POST })).statusCode).toBe(
      428,
    );
    // One address per site: another post can't take it; another site's post may.
    const taken = await call("POST", url, "manager", { body: { ...POST, title: "Again" } });
    expect([taken.statusCode, codesOf(taken)]).toEqual([422, ["slug_taken"]]);
    expect((await call("POST", `/api/sites/${w.a2}/news`, "root", { body: POST })).statusCode).toBe(
      201,
    );
    // Deleted from the version read.
    expect(
      (await call("DELETE", `${url}/${post.id}`, "manager", { ifMatch: '"v1"' })).statusCode,
    ).toBe(412);
    const deleted = await call("DELETE", `${url}/${post.id}`, "manager", { ifMatch: '"v2"' });
    expect([deleted.statusCode, deleted.json()]).toEqual([200, { deleted: true }]);
    expect(
      (await call("DELETE", `${url}/${post.id}`, "manager", { ifMatch: '"v2"' })).statusCode,
    ).toBe(404);
  });

  it("refuses what core refuses, an unknown state, and anything else in the body", async () => {
    const url = `/api/sites/${w.a1}/news`;
    for (const [what, body, code] of [
      ["no title", { ...POST, slug: "a", title: "" }, "empty"],
      ["a path in the address", { ...POST, slug: "../admin" }, "invalid_slug"],
      ["a made-up day", { ...POST, slug: "b", date: "2026-02-30" }, "invalid_date"],
      ["no paragraphs", { ...POST, slug: "c", paragraphs: [] }, "invalid_paragraphs"],
      ["another state", { ...POST, slug: "d", state: "live" }, "invalid_state"],
    ] as const) {
      const r = await call("POST", url, "manager", { body: body });
      expect([what, r.statusCode, codesOf(r)]).toEqual([what, 422, [code]]);
    }
    const extra = await call("POST", url, "manager", { body: { ...POST, slug: "e", id: "x" } });
    expect([extra.statusCode, codesOf(extra)]).toEqual([422, ["unknown_property"]]);
  });

  it("are for the site's managers only; others' sites and posts answer 404", async () => {
    const mine = await call("POST", `/api/sites/${w.a1}/news`, "manager", {
      body: { ...POST, slug: "managers-only" },
    });
    const id = mine.json<{ post: { id: string } }>().post.id;
    expect((await call("GET", `/api/sites/${w.a2}/news`, "manager")).statusCode).toBe(404);
    expect((await call("GET", `/api/sites/${w.a1}/news`, "cataloger")).statusCode).toBe(404);
    expect(
      (await call("POST", `/api/sites/${w.a1}/news`, "cataloger", { body: POST })).statusCode,
    ).toBe(404);
    for (const site of [w.b1, "00000000-0000-4000-8000-000000000999", "not-a-site"]) {
      expect([site, (await call("GET", `/api/sites/${site}/news`, "root")).statusCode]).toEqual([
        site,
        404,
      ]);
    }
    expect((await call("GET", `/api/sites/${w.a1}/news`, "stranger")).statusCode).toBe(404);
    // A1's post through A2 (which root manages): the same 404 as none.
    for (const postId of [id, "00000000-0000-4000-8000-000000000999", "not-an-id"]) {
      const r = await call("PUT", `/api/sites/${w.a2}/news/${postId}`, "root", {
        body: { ...POST, slug: "moved" },
        ifMatch: '"v1"',
      });
      expect([postId, r.statusCode]).toEqual([postId, 404]);
    }
  });
});

describe("a site's events", () => {
  it("are made, listed soonest first, saved again, and deleted, with UTC times", async () => {
    const url = `/api/sites/${w.a1}/events`;
    const made = await call("POST", url, "manager", { body: EVENT });
    expect(made.statusCode, made.body).toBe(201);
    const event = made.json<{ event: { id: string } }>().event;
    expect(event).toMatchObject({
      event: {
        title: EVENT.title,
        startsAt: EVENT.startsAt,
        endsAt: EVENT.endsAt,
        place: EVENT.place,
        paragraphs: [],
      },
      state: "draft",
      importedFrom: null,
      version: 1,
    });
    expect(
      (
        await call("POST", url, "manager", {
          body: {
            ...EVENT,
            title: "Sooner",
            startsAt: "2026-12-01T10:00Z",
            endsAt: "2026-12-01T11:00Z",
          },
        })
      ).statusCode,
    ).toBe(201);
    const list = (await call("GET", url, "manager")).json<{
      events: { event: { title: string } }[];
    }>();
    expect(list.events.map((e) => e.event.title)).toEqual(["Sooner", EVENT.title]);
    const saved = await call("PUT", `${url}/${event.id}`, "manager", {
      body: { ...EVENT, state: "published" },
      ifMatch: '"v1"',
    });
    expect(saved.json<{ event: { state: string; version: number } }>().event).toMatchObject({
      state: "published",
      version: 2,
    });
    const deleted = await call("DELETE", `${url}/${event.id}`, "manager", { ifMatch: '"v2"' });
    expect(deleted.statusCode).toBe(200);
  });

  it("refuses bad times and where an import came from in what is sent", async () => {
    const url = `/api/sites/${w.a1}/events`;
    for (const [what, body, code] of [
      ["a spoken time", { ...EVENT, startsAt: "10 December" }, "invalid_event_time"],
      ["an end first", { ...EVENT, endsAt: "2026-12-10T17:00Z" }, "ends_before_start"],
    ] as const) {
      const r = await call("POST", url, "manager", { body: body });
      expect([what, r.statusCode, codesOf(r)]).toEqual([what, 422, [code]]);
    }
    const forged = await call("POST", url, "manager", {
      body: { ...EVENT, importedFrom: { site: "Somewhere else" } },
    });
    expect([forged.statusCode, codesOf(forged)]).toEqual([422, ["unknown_property"]]);
  });

  it("are guarded by the database: versions step by one, and an import's source never changes", async () => {
    const made = await call("POST", `/api/sites/${w.a1}/events`, "manager", { body: EVENT });
    const id = made.json<{ event: { id: string } }>().event.id;
    await expect(
      w.db.execute(sql`UPDATE public.site_events SET version = version + 2,
        changed_at = clock_timestamp() WHERE id = ${id}::uuid`),
    ).rejects.toMatchObject({ constraint: "site_news_events_version" });
    await expect(
      w.db.execute(sql`UPDATE public.site_events SET imported_from = '{"site":"x"}'::jsonb,
        version = version + 1, changed_at = clock_timestamp() WHERE id = ${id}::uuid`),
    ).rejects.toMatchObject({ constraint: "site_events_imported_from_fixed" });
    await expect(
      w.db.execute(sql`UPDATE public.site_events SET ends_at = starts_at,
        version = version + 1, changed_at = clock_timestamp() WHERE id = ${id}::uuid`),
    ).rejects.toMatchObject({ constraint: "site_events_span" });
    // A stored event core refuses is never shown as it is.
    await w.db.execute(sql`UPDATE public.site_events SET document = '{"title":""}'::jsonb,
      version = version + 1, changed_at = clock_timestamp() WHERE id = ${id}::uuid`);
    const list = await call("GET", `/api/sites/${w.a1}/events`, "manager");
    expect([list.statusCode, codesOf(list)]).toEqual([422, ["unreadable_event"]]);
  });
});

describe("importing another site's published events (T-088j3, D-178, D-028)", () => {
  const day = 86_400_000;
  const at = (days: number, hours = 0) =>
    new Date(Math.floor(Date.now() / day) * day + days * day + hours * 3_600_000).toISOString();
  const event = (title: string, days: number, state: string) => ({
    title,
    startsAt: at(days, 18),
    endsAt: at(days, 20),
    place: "An invented hall",
    paragraphs: ["Bring a <lantern>."],
    state,
  });
  const ids: Record<string, string> = {};

  beforeAll(async () => {
    const make = async (as: string, site: string, body: Record<string, unknown>) => {
      const r = await call("POST", `/api/sites/${site}/events`, as, { body });
      expect(r.statusCode, r.body).toBe(201);
      return r.json<{ event: { id: string } }>().event.id;
    };
    ids.other = await make("rootB", w.b1, event("An invented library fair", 20, "published"));
    ids.otherDraft = await make("rootB", w.b1, event("An invented secret draft", 21, "draft"));
    ids.otherPast = await make("rootB", w.b1, event("An invented past fair", -20, "published"));
    ids.sister = await make("root", w.a1, event("An invented sister-site walk", 10, "published"));
    ids.own = await make("root", w.a2, event("An invented own talk", 5, "published"));
  });

  it("lists other sites' published, coming events, with their site and organization only", async () => {
    const r = await call("GET", `/api/sites/${w.a2}/events/importable`, "root");
    expect(r.statusCode, r.body).toBe(200);
    const events = r.json<{ events: Record<string, unknown>[] }>().events;
    const ours = events.filter((e) => [ids.other, ids.sister].includes(String(e.eventId)));
    expect(ours.map((e) => e.eventId)).toEqual([ids.sister, ids.other]);
    expect(ours[1]).toEqual({
      sourceSiteId: w.b1,
      eventId: ids.other,
      site: "Invented library site",
      organization: "Invented Library",
      event: {
        title: "An invented library fair",
        startsAt: at(20, 18),
        endsAt: at(20, 20),
        place: "An invented hall",
        paragraphs: ["Bring a <lantern>."],
      },
    });
    // Never a draft, an ended event, or the site's own.
    for (const hidden of [ids.otherDraft, ids.otherPast, ids.own]) {
      expect(r.body).not.toContain(hidden ?? "none");
    }
    expect(r.body).not.toContain("secret draft");
    // Nothing about who wrote it, or its versions.
    expect(r.body).not.toMatch(/changed|version|createdAt|importedFrom/);
  });

  it("imports one as a draft copy this site owns, noting where it came from, linked to nothing", async () => {
    const r = await call("POST", `/api/sites/${w.a2}/events/import`, "root", {
      body: { sourceSiteId: w.b1, eventId: ids.other ?? "" },
    });
    expect(r.statusCode, r.body).toBe(201);
    const copy = r.json<{
      event: { id: string; state: string; version: number; importedFrom: unknown; event: unknown };
    }>().event;
    expect(copy.id).not.toBe(ids.other);
    expect(copy).toMatchObject({
      state: "draft",
      version: 1,
      importedFrom: { site: "Invented library site", organization: "Invented Library" },
      event: { title: "An invented library fair", place: "An invented hall" },
    });
    // The copy is the site's own: it shows in its list and can be edited.
    const mine = await call("GET", `/api/sites/${w.a2}/events`, "root");
    expect(mine.body).toContain(copy.id);
    const edited = await call("PUT", `/api/sites/${w.a2}/events/${copy.id}`, "root", {
      body: { ...event("Our own name for the fair", 20, "published") },
      ifMatch: '"v1"',
    });
    expect(edited.statusCode, edited.body).toBe(200);
    expect(edited.json<{ event: { importedFrom: unknown } }>().event.importedFrom).toEqual({
      site: "Invented library site",
      organization: "Invented Library",
    });
    // The source is untouched, and changing it doesn't change the copy.
    const source = await w.db.rows<{ title: string }>(
      sql`SELECT document ->> 'title' AS title FROM public.site_events WHERE id = ${ids.other ?? ""}::uuid`,
    );
    expect(source).toEqual([{ title: "An invented library fair" }]);
  });

  it("leaves out the events of a site that isn't open to the public (S-078)", async () => {
    const listed = async (): Promise<string[]> => {
      const r = await call("GET", `/api/sites/${w.a2}/events/importable`, "root");
      expect(r.statusCode, r.body).toBe(200);
      return r.json<{ events: { eventId: string }[] }>().events.map((e) => e.eventId);
    };
    const importable = async (): Promise<number> =>
      (
        await call("POST", `/api/sites/${w.a2}/events/import`, "root", {
          body: { sourceSiteId: w.b1, eventId: ids.other ?? "" },
        })
      ).statusCode;
    let version = 0;
    const setAccess = async (access: "open" | "password" | "restricted"): Promise<void> => {
      const result = await w.db.transaction((tx) =>
        writePublicAccess(tx, w.b, w.b1, access, version, w.root),
      );
      expect(result.ok).toBe(true);
      version += 1;
    };
    // Never given a setting: open, as before.
    expect(await listed()).toContain(ids.other);
    try {
      for (const access of ["restricted", "password"] as const) {
        await setAccess(access);
        // The source is hidden from the list and refused like a missing event (404, no hint).
        expect([access, (await listed()).includes(ids.other ?? "")]).toEqual([access, false]);
        expect([access, await importable()]).toEqual([access, 404]);
        // A site that stays open still offers its events.
        expect(await listed()).toContain(ids.sister);
      }
    } finally {
      await setAccess("open");
    }
    // Open again: offered again (the next test imports it).
    expect(await listed()).toContain(ids.other);
  });

  it("leaves out the events of a site that hides its Events page (S-1927)", async () => {
    const hide = (hidden: readonly string[]) =>
      w.db.transaction((tx) => publishPagesHeader(tx, w.b, w.b1, { hidden }, w.root));
    const offered = async (): Promise<boolean> =>
      (await call("GET", `/api/sites/${w.a2}/events/importable`, "root")).body.includes(
        ids.other ?? "none",
      );
    const importing = async (): Promise<number> =>
      (
        await call("POST", `/api/sites/${w.a2}/events/import`, "root", {
          body: { sourceSiteId: w.b1, eventId: ids.other ?? "" },
        })
      ).statusCode;
    try {
      await hide(["events"]);
      expect([await offered(), await importing()]).toEqual([false, 404]);
    } finally {
      await hide(["news"]);
    }
    expect(await offered()).toBe(true);
  });

  it("refuses what isn't offered as a missing event, and anything else in the body", async () => {
    const url = `/api/sites/${w.a2}/events/import`;
    const missing = await call("POST", url, "root", {
      body: { sourceSiteId: w.b1, eventId: "00000000-0000-4000-8000-000000000998" },
    });
    expect(missing.statusCode).toBe(404);
    for (const [sourceSiteId, eventId] of [
      [w.b1, ids.otherDraft],
      [w.b1, ids.otherPast],
      [w.a2, ids.own],
      [w.a1, ids.other],
      [w.b1, "00000000-0000-4000-8000-000000000999"],
      ["not-a-site", ids.other],
    ]) {
      const r = await call("POST", url, "root", { body: { sourceSiteId, eventId } });
      expect([eventId, r.statusCode, r.body]).toEqual([eventId, 404, missing.body]);
    }
    const extra = await call("POST", url, "root", {
      body: { sourceSiteId: w.b1, eventId: ids.other ?? "", importedFrom: { site: "Forged" } },
    });
    expect(extra.statusCode).toBe(422);
  });

  it("is for the site's managers only", async () => {
    for (const [as, site] of [
      ["cataloger", w.a1],
      ["manager", w.a2],
      ["stranger", w.a1],
      ["stranger", w.b1],
    ] as const) {
      expect([
        as,
        (await call("GET", `/api/sites/${site}/events/importable`, as)).statusCode,
      ]).toEqual([as, 404]);
      expect([
        as,
        (
          await call("POST", `/api/sites/${site}/events/import`, as, {
            body: { sourceSiteId: w.b1, eventId: ids.other ?? "" },
          })
        ).statusCode,
      ]).toEqual([as, 404]);
    }
  });
});
