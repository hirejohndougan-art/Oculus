// Cached public Subjects counts (S-038, D-106): worked out in the background
// on a pool of their own, served from memory by `GET /subjects` on a public
// host (never per request), counted again when what public output reads
// changes or the counts grow old, the last good result kept through a
// refused or failed count; staff see when they were made and how many
// public records were left out and why. Every person and record is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, type OrganizationId, type UserId } from "@oculus/core";
import { insertTemplateVersion, openDatabase, sql, type Database } from "@oculus/db";
import type { FastifyInstance } from "fastify";
import { OCULUS_COOKIES } from "./cookies.js";
import { html, pageReply } from "./pages.js";
import { PublicSubjects, publicSubjectsRoutes } from "./public-subjects.js";
import type { PublicSite } from "./public-sites.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, staffApiRoutes } from "./staff-api.js";
import {
  INC,
  actorOf,
  field,
  fullSession,
  makeObject,
  makeWorld,
  ok,
  publishAs,
  type World,
} from "./staff-api.fixtures.js";
import { SAME_ORIGIN, TEST_ENV } from "./test-server.fixtures.js";

const PUBLIC = "http://127.0.0.1";
const LIGHT = "http://id.loc.gov/authorities/subjects/sh85077022";

let w: World;
let counts: Database;
let site: PublicSite;
let now = 1_800_000_000_000;
let subjects: PublicSubjects;
let pub: FastifyInstance;
let staff: FastifyInstance;
const tokens: Record<string, string> = {};

const term = (label: string, uri?: string) =>
  uri === undefined ? { label } : { label, uri, vocabulary: "lcsh" };

async function subjectRecord(siteId: string, title: string, subject: unknown[], publish = true) {
  const made = ok(
    await w.service.createRecord(
      { organizationId: w.a, actor: actorOf(w.root), siteId: siteId as never },
      {
        kind: "object",
        title,
        templateKey: "t-subj",
        fields: { rights: { uri: INC }, subject, hidden: term("Secret staff term") },
      },
    ),
  );
  if (publish) await publishAs(w, w.a, made.record.id);
  return made.record.id;
}

beforeAll(async () => {
  w = await makeWorld();
  counts = openDatabase(w.testDb.url, { max: 1 });
  ok(
    await insertTemplateVersion(w.db, {
      key: "t-subj",
      organizationId: w.a,
      label: "Subject object",
      appliesTo: ["object"],
      fields: [
        field("rights", "rights"),
        field("subject", "controlled_term", { repeatable: true }),
        field("hidden", "controlled_term", { visibility: "staff" }),
      ],
    }),
  );
  ok(
    await w.service.saveDublinCoreMapping(
      { organizationId: w.a, actor: actorOf(w.root) },
      "t-subj",
      {
        entries: [
          { field: "rights", term: "rights" },
          { field: "subject", term: "subject" },
        ],
      },
      { expectedVersion: 0 },
    ),
  );
  await subjectRecord(w.a1, "An invented lantern", [term("Lighthouses", LIGHT), term("Fishing")]);
  await subjectRecord(w.a1, "An invented net", [term("Fishing")]);
  await subjectRecord(w.a1, "An invented draft", [term("Unpublished term")], false);
  await subjectRecord(w.a2, "An invented lantern on A2", [term("Other site term")]);
  // Published on A1, but held back: t-object has no stored mapping.
  const held = await makeObject(w, w.a, w.a1, "An invented held-back lamp");
  await publishAs(w, w.a, held.id);

  site = { origin: PUBLIC, siteId: w.a1, organizationId: w.a };
  subjects = new PublicSubjects({ db: counts, sites: [site], clock: () => now, minGapMs: 0 });
  pub = await buildServer({
    env: { OCULUS_ORIGINS: PUBLIC },
    routes: publicSubjectsRoutes({ subjects }),
  });
  staff = await buildServer({
    env: TEST_ENV,
    routes: staffApiRoutes({
      db: w.db,
      service: w.service,
      log: () => undefined,
      publicSubjects: subjects,
    }),
  });
  const make = async (name: string, user: UserId, org: OrganizationId) => {
    tokens[name] = (await fullSession(w.db, user, org)).token;
  };
  await make("root", w.root, w.a);
  await make("manager", w.manager, w.a);
  await make("cataloger", w.cataloger, w.a);
  await make("stranger", w.stranger, w.b);
}, 180_000);

afterAll(async () => {
  await subjects.stop();
  await pub.close();
  await staff.close();
  await counts.close();
  await w.db.close();
  await w.testDb.drop();
});

const get = (host = "127.0.0.1") =>
  pub.inject({ method: "GET", url: "/subjects", headers: { host } });

async function status(as: string, siteId: string) {
  const token = tokens[as] ?? "";
  const res = await staff.inject({
    method: "GET",
    url: `/api/sites/${siteId}/public-subjects`,
    headers: {
      origin: SAME_ORIGIN.origin,
      cookie: `${OCULUS_COOKIES.session}=${token}`,
      [CSRF_HEADER]: csrfTokenFor(token) ?? "",
    },
  });
  return { code: res.statusCode, json: res.json<Record<string, unknown>>() };
}

describe("GET /subjects on a public host", () => {
  it("is not ready before the first count, then shows the public records' subjects only", async () => {
    // No records for the sitemap before the first count either (T-088c4a).
    expect(subjects.shownFor(PUBLIC)).toBeNull();
    expect(subjects.shownFor("http://unlisted.example.org")).toBeUndefined();
    const before = await get();
    expect([before.statusCode, before.headers["retry-after"], before.json()]).toEqual([
      503,
      "30",
      { error: "not_ready" },
    ]);
    await subjects.check();
    const reply = await get();
    expect(reply.statusCode).toBe(200);
    const body = reply.json<{ subjects: unknown[]; recordsCounted: number; asOf: string }>();
    expect(body.subjects).toEqual([
      { label: "Fishing", records: 2 },
      { label: "Lighthouses", uri: LIGHT, records: 1 },
    ]);
    expect(body.recordsCounted).toBe(2);
    expect(body.asOf).toBe(`${new Date(now).toISOString().slice(0, 19)}Z`);
    for (const hidden of [
      "Secret staff term",
      "Unpublished term",
      "Other site term",
      "held-back",
    ]) {
      expect(reply.body).not.toContain(hidden);
    }
    // Nothing about records left out reaches the public.
    expect(reply.body).not.toMatch(/leftOut|recordsLeftOut|[0-9a-f]{8}-[0-9a-f]{4}-4/);
  });

  it("is the unknown path's 404 on any other host", async () => {
    for (const host of ["localhost", "unlisted.example.org"]) {
      const reply = await get(host);
      expect([host, reply.statusCode, reply.json()]).toEqual([host, 404, { error: "not_found" }]);
    }
  });

  it("serves the last result until a check sees a change, and counts again only then or when old", async () => {
    await subjects.check();
    const first = (await get()).json<{ asOf: string }>().asOf;
    // Nothing changed: a check keeps the counts it has.
    now += 120_000;
    await subjects.check();
    expect((await get()).json<{ asOf: string }>().asOf).toBe(first);
    // Publishing changes the counts, but only at the next check.
    await subjectRecord(w.a1, "An invented buoy", [term("Buoys")]);
    expect(JSON.stringify((await get()).json())).not.toContain("Buoys");
    now += 60_000;
    await subjects.check();
    const after = (await get()).json<{ subjects: { label: string }[]; asOf: string }>();
    expect(after.subjects.map((s) => s.label)).toContain("Buoys");
    expect(after.asOf).not.toBe(first);
    // A draft saved elsewhere moves the marker, but the public result is the
    // same, so its asOf doesn't move: the public can't watch staff work.
    await subjectRecord(w.a2, "An invented draft elsewhere", [term("Draft term")], false);
    now += 60_000;
    await subjects.check();
    expect((await get()).json<{ asOf: string }>().asOf).toBe(after.asOf);
    // Withdrawing takes the record's subject away at the next count.
    const buoy =
      (
        await w.db.rows<{ id: string }>(
          sql`SELECT id::text AS id FROM public.records WHERE title = 'An invented buoy'`,
        )
      )[0]?.id ?? "";
    ok(
      await w.service.withdraw({ organizationId: w.a, actor: actorOf(w.root) }, buoy as never, {
        expectedVersion: 2,
      }),
    );
    // The sitemap's records (T-088c4a) follow the same counts.
    expect(subjects.shownFor(PUBLIC)).toContain(buoy);
    now += 60_000;
    await subjects.check();
    expect(JSON.stringify((await get()).json())).not.toContain("Buoys");
    const shown = subjects.shownFor(PUBLIC) ?? [];
    expect(shown).not.toContain(buoy);
    expect(shown.length).toBeGreaterThan(0);
    expect([...shown].sort()).toEqual(shown);
  });

  it("waits minGapMs between counts after a change, and counts old results again only when due", async () => {
    let t = now;
    const gap = new PublicSubjects({
      db: counts,
      sites: [site],
      clock: () => t,
      minGapMs: 300_000,
    });
    await gap.check();
    const first = gap.statusFor(w.a, w.a1)?.asOf;
    await subjectRecord(w.a1, "An invented anchor", [term("Anchors")]);
    t += 60_000;
    await gap.check();
    expect(JSON.stringify(gap.forOrigin(PUBLIC))).not.toContain("Anchors");
    t += 300_000;
    await gap.check();
    expect(JSON.stringify(gap.forOrigin(PUBLIC))).toContain("Anchors");
    expect(gap.statusFor(w.a, w.a1)?.asOf).not.toBe(first);
    await gap.stop();
  });

  it("writes the search index again soon after a write that failed, once, not an hour later (S-1585)", async () => {
    const away = () =>
      w.db.execute(sql`ALTER TABLE public.public_search_documents RENAME TO documents_away`);
    const back = () =>
      w.db.execute(sql`ALTER TABLE public.documents_away RENAME TO public_search_documents`);
    const failures: string[] = [];
    const run = (mode: "count" | "store") =>
      new PublicSubjects({
        db: counts,
        sites: [site],
        clock: () => now,
        minGapMs: 60_000,
        searchIndex: true,
        mode,
        log: (r) => failures.push("operation" in r ? String(r.operation) : r.event),
      });
    const indexed = async () =>
      (
        await w.db.rows<{ n: number }>(
          sql`SELECT count(*)::int AS n FROM public.public_search_documents WHERE site_id = ${w.a1}::uuid`,
        )
      )[0]?.n ?? 0;
    for (const mode of ["count", "store"] as const) {
      now += 7_200_000;
      failures.length = 0;
      await w.db.execute(sql`DELETE FROM public.public_search_documents`);
      let own = run(mode);
      const next = async () => {
        now += 61_000;
        // On shared hosting each run is a process of its own.
        if (mode === "store") {
          await own.stop();
          own = run(mode);
        }
        await own.check();
      };
      await away();
      try {
        await own.check();
        expect(failures).toEqual(["publicSearchIndex"]);
        await next();
        expect(failures.length).toBe(2);
        // A write that always fails is not tried at every pass.
        await next();
        expect(failures.length).toBe(2);
      } finally {
        await back();
      }
      // A change, whose write fails once: the next pass puts it right.
      await subjectRecord(w.a1, `An invented bell, ${mode}`, [term("Bells")]);
      await away();
      try {
        await next();
        expect(failures.length).toBe(3);
      } finally {
        await back();
      }
      expect(await indexed()).toBe(0);
      await next();
      expect(await indexed()).toBeGreaterThan(0);
      expect(failures.length).toBe(3);
      await own.stop();
    }
  });

  it("keeps the last good result when a count fails, and says so to staff", async () => {
    const pool = openDatabase(w.testDb.url, { max: 1 });
    const logged: string[] = [];
    const own = new PublicSubjects({
      db: pool,
      sites: [site],
      clock: () => now,
      log: (r) => logged.push(r.event),
    });
    await own.check();
    const good = own.forOrigin(PUBLIC);
    expect(good?.recordsCounted).toBeGreaterThan(0);
    await pool.close();
    now += 60_000;
    await own.check();
    // For a while the last good counts are still shown...
    expect(own.forOrigin(PUBLIC)).toEqual(good);
    expect(own.statusFor(w.a, w.a1)?.lastProblem?.code).toBe("unavailable");
    expect(logged).toContain("service_error");
    // ...but not once they may be out of date for longer than staleMs.
    expect(own.shownFor(PUBLIC)?.length).toBeGreaterThan(0);
    now += 1_800_001;
    expect(own.forOrigin(PUBLIC)).toBeNull();
    expect(own.shownFor(PUBLIC)).toBeNull();
    expect(own.statusFor(w.a, w.a1)?.shown).toBe(false);
    await own.stop();
  });
});

describe("the staff view of the counts", () => {
  it("shows a system manager and the site's manager when they were made and what was left out", async () => {
    await subjects.check();
    for (const who of ["root", "manager"]) {
      const r = await status(who, w.a1);
      expect([who, r.code]).toEqual([who, 200]);
      expect(r.json.recordsLeftOut).toBe(1);
      expect(Object.values(r.json.leftOut as Record<string, number>)).toContain(1);
      expect(r.json.lastProblem).toBeNull();
      expect(typeof r.json.asOf).toBe("string");
      // Codes and counts only: no record ID or title.
      expect(JSON.stringify(r.json)).not.toMatch(/held-back|[0-9a-f]{8}-[0-9a-f]{4}-4/);
    }
  });

  it("refuses everyone else, and a site that isn't public is not found", async () => {
    expect((await status("cataloger", w.a1)).code).toBe(403);
    expect((await status("stranger", w.a1)).code).toBe(403);
    expect((await status("root", w.a2)).code).toBe(404);
  });
});

describe("PublicSubjects", () => {
  // T-041a's review: the route asked for the role named site_manager, so
  // a custom role holding site.settings was refused (D-072: by permission).
  it("shows it to someone whose custom role holds site.settings on that site, and to no other custom role", async () => {
    const rootIn = { organizationId: w.a, actor: actorOf(w.root) };
    for (const [key, permissions] of [
      ["site_keeper", ["site.settings"]],
      ["just_looks", ["records.view"]],
    ] as const) {
      const made = await w.service.saveCustomRole(
        rootIn,
        { key, label: key, permissions },
        { expectedVersion: 0 },
      );
      expect(made.ok).toBe(true);
      const person = await w.member(w.a, key);
      const granted = await w.service.grantRole(rootIn, {
        userId: person,
        role: key,
        siteId: w.a1,
        scope: null,
      });
      expect(granted.ok).toBe(true);
      tokens[key] = (await fullSession(w.db, person, w.a)).token;
    }
    expect((await status("site_keeper", w.a1)).code).toBe(200);
    expect((await status("just_looks", w.a1)).code).toBe(403);
  });

  it("refuses settings out of range, and stop() ends the background checks", async () => {
    expect(() => new PublicSubjects({ db: counts, sites: [], checkEveryMs: 10 })).toThrow(
      RangeError,
    );
    expect(() => new PublicSubjects({ db: counts, sites: [], timeLimitMs: 400_000 })).toThrow(
      RangeError,
    );
    const quiet = new PublicSubjects({ db: counts, sites: [site], checkEveryMs: 1000 });
    quiet.start();
    await new Promise((resolve) => setTimeout(resolve, 50));
    await quiet.stop();
    // Stopped: a check does nothing, so nothing runs on a closed pool.
    await quiet.check();
  });

  it("a refused count isn't tried again at the same marker until it is maxAgeMs old", async () => {
    let t = now;
    const refused = new PublicSubjects({
      db: counts,
      sites: [site],
      clock: () => t,
      timeLimitMs: 1,
    });
    await refused.check();
    const first = refused.statusFor(w.a, w.a1)?.lastProblem;
    expect(first?.code).toBe("too_slow");
    t += 600_000;
    await refused.check();
    expect(refused.statusFor(w.a, w.a1)?.lastProblem).toEqual(first);
    t += 3_600_000;
    await refused.check();
    expect(refused.statusFor(w.a, w.a1)?.lastProblem?.at).not.toBe(first?.at);
    await refused.stop();
    expect(
      () => new PublicSubjects({ db: counts, sites: [], minGapMs: 600_000, staleMs: 60_000 }),
    ).toThrow(RangeError);
  });

  it("stop() ends a count in progress at its next record", async () => {
    const slow = new PublicSubjects({ db: counts, sites: [site] });
    const pass = slow.check();
    await slow.stop();
    await pass;
    // Either finished first or stopped: never left running.
    expect(slow.statusFor(w.a, w.a1)?.counting).toBe(false);
  });
});

describe("a visitor's browser at /subjects (T-205e)", () => {
  it("gets the page, drawn from the same counts, and data only when it asks for data", async () => {
    const subjects = new PublicSubjects({ db: counts, sites: [site] });
    const asked: unknown[] = [];
    const front = await buildServer({
      env: { OCULUS_ORIGINS: PUBLIC },
      routes: publicSubjectsRoutes({
        subjects,
        page: (request, list) => {
          asked.push([request.query.page, list === null ? null : list.length]);
          return Promise.resolve(
            request.query.page === "9"
              ? undefined
              : pageReply(
                  list === null ? 503 : 200,
                  html`<!doctype html>
                    <p>Drawn</p>`,
                ),
          );
        },
      }),
    });
    const ask = (url: string, accept: string) =>
      front.inject({ method: "GET", url, headers: { host: "127.0.0.1", accept } });
    try {
      // Before the first count: the page says so.
      expect((await ask("/subjects", "text/html")).statusCode).toBe(503);
      await subjects.check();
      const page = await ask("/subjects?page=2", "text/html");
      expect([page.statusCode, page.body.includes("Drawn")]).toEqual([200, true]);
      expect(String(page.headers["content-type"])).toContain("text/html");
      const data = await ask("/subjects", "application/json");
      const listed = data.json<{ subjects: unknown[] }>().subjects.length;
      expect(asked).toEqual([
        [undefined, null],
        ["2", listed],
      ]);
      expect((await ask("/subjects?page=9", "text/html")).statusCode).toBe(404);
    } finally {
      await front.close();
      await subjects.stop();
    }
  });
});

describe("one-request mode (S-447, D-560): the counts kept in the database", () => {
  it("the cron run stores them and each request serves them, under the same freshness rules", async () => {
    await counts.execute(sql`DELETE FROM public.public_subject_counts`);
    let t = now + 10_000_000;
    const reader = new PublicSubjects({ db: counts, sites: [site], clock: () => t, mode: "read" });
    const front = await buildServer({
      env: { OCULUS_ORIGINS: PUBLIC },
      routes: publicSubjectsRoutes({ subjects: reader }),
    });
    const ask = () =>
      front.inject({ method: "GET", url: "/subjects", headers: { host: "127.0.0.1" } });
    interface Body {
      subjects: { label: string }[];
      asOf: string;
    }
    try {
      // A request counts nothing: with nothing stored, not ready.
      reader.start();
      await reader.check();
      expect((await ask()).statusCode).toBe(503);
      expect((await reader.statusNow(w.a, w.a1))?.shown).toBe(false);
      expect(
        (await front.inject({ method: "GET", url: "/subjects", headers: { host: "localhost" } }))
          .statusCode,
      ).toBe(404);

      // The cron run counts and stores them; a request (another process) serves them.
      const cron = () =>
        new PublicSubjects({
          db: counts,
          sites: [site],
          clock: () => t,
          mode: "store",
          minGapMs: 0,
        });
      await cron().check();
      const first = await ask();
      expect(first.statusCode).toBe(200);
      const body = first.json<Body>();
      expect(body.subjects.map((s) => s.label)).toContain("Fishing");
      expect(first.body).not.toMatch(/leftOut|Secret staff term|[0-9a-f]{8}-[0-9a-f]{4}-4/);
      const staffView = await reader.statusNow(w.a, w.a1);
      expect(staffView).toMatchObject({ shown: true, asOf: body.asOf, counting: false });
      expect(staffView?.lastCounted).toBe(body.asOf);

      // The next cron run starts from the stored counts: nothing changed, so
      // nothing is counted again, and asOf stays.
      t += 120_000;
      await cron().check();
      expect((await ask()).json<Body>().asOf).toBe(body.asOf);
      expect((await reader.statusNow(w.a, w.a1))?.lastCounted).toBe(body.asOf);

      // No cron run vouching for them within staleMs: a change could have
      // been made unseen, so they aren't shown; the next run shows them again.
      t += 1_800_001;
      expect((await ask()).statusCode).toBe(503);
      await cron().check();
      expect((await ask()).json<Body>().asOf).toBe(body.asOf);

      // A change whose recount is refused: the old counts are shown only
      // until staleMs after the change was first seen, across cron runs.
      await subjectRecord(w.a1, "An invented oar", [term("Oars")]);
      t += 1000;
      const refused = () =>
        new PublicSubjects({
          db: counts,
          sites: [site],
          clock: () => t,
          mode: "store",
          timeLimitMs: 1,
        });
      await refused().check();
      expect(JSON.stringify((await ask()).json())).not.toContain("Oars");
      t += 1_000_000;
      await refused().check();
      expect((await ask()).statusCode).toBe(200);
      t += 800_001;
      await refused().check();
      expect((await ask()).statusCode).toBe(503);
      // A good recount shows the change, with a new asOf.
      await cron().check();
      const after = (await ask()).json<Body>();
      expect(after.subjects.map((s) => s.label)).toContain("Oars");
      expect(after.asOf).not.toBe(body.asOf);

      // Never counts a day old.
      await counts.execute(
        sql`UPDATE public.public_subject_counts SET counted_at = counted_at - interval '25 hours'`,
      );
      expect((await ask()).statusCode).toBe(503);
    } finally {
      await front.close();
    }
  });
});
