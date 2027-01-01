// Opening the desktop version without signing in (S-3760, D-1510): only from
// the launcher's server, only on a database with the owner's mark, only for
// the one person who uses it with no second step of their own; and what asks
// for a password just entered still asks. Every person is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { markDesktopInstall, sql, unmarkDesktopInstall } from "@oculus/db";
import type { FastifyInstance } from "fastify";
import { TEST_PASSWORD } from "../../service/src/people.fixtures.js";
import { giveTestFactor, testKeyring } from "../../db/src/second-factor.fixtures.js";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { signInRoutes } from "./sign-in-api.js";
import { CSRF_HEADER, staffApiRoutes } from "./staff-api.js";
import { makeWorld, type World } from "./staff-api.fixtures.js";
import { SAME_ORIGIN, TEST_ENV } from "./test-server.fixtures.js";

const OPEN = "/api/sign-in/desktop/open";
const keys = testKeyring();
let w: World;
const servers: Record<string, FastifyInstance> = {};

beforeAll(async () => {
  w = await makeWorld();
  const make = (extra: { desktop?: boolean; desktopOpens?: boolean; desktopNoAccount?: boolean }) =>
    buildServer({
      env: TEST_ENV,
      routes: [
        ...staffApiRoutes({ db: w.db, service: w.service, log: () => undefined }),
        ...signInRoutes({
          db: w.db,
          keys,
          service: w.service,
          deliverReset: () => Promise.resolve(),
          log: () => undefined,
          ...extra,
        }),
      ],
    });
  servers.desktop = await make({ desktop: true, desktopOpens: true });
  servers.noAccount = await make({ desktop: true, desktopOpens: true, desktopNoAccount: true });
  servers.asks = await make({ desktop: true });
  servers.web = await make({ desktopOpens: true });
  // One person uses this computer's Oculus.
  await w.db.execute(sql`
    UPDATE public.users SET disabled_at = clock_timestamp() WHERE id <> ${w.root}::uuid`);
}, 120_000);

afterAll(async () => {
  for (const s of Object.values(servers)) await s.close();
  await w.db.close();
  await w.testDb.drop();
});

async function call(
  on: string,
  method: "GET" | "POST",
  url: string,
  options: { body?: unknown; cookie?: string; csrf?: string; origin?: string } = {},
) {
  const server = servers[on];
  if (server === undefined) throw new Error("no such server");
  const res = await server.inject({
    method,
    url,
    headers: {
      origin: options.origin ?? SAME_ORIGIN.origin,
      ...(method === "POST" ? { "content-type": "application/json" } : {}),
      ...(options.cookie === undefined
        ? {}
        : { cookie: `${OCULUS_COOKIES.session}=${options.cookie}` }),
      ...(options.csrf === undefined ? {} : { [CSRF_HEADER]: options.csrf }),
    },
    ...(method === "POST" ? { payload: JSON.stringify(options.body ?? {}) } : {}),
  });
  const set = res.headers["set-cookie"];
  const cookie = /^__Host-oculus_session=([A-Za-z0-9_-]+);/.exec(
    (Array.isArray(set) ? set[0] : set) ?? "",
  )?.[1];
  return { status: res.statusCode, cookie, body: res.json<Record<string, unknown>>() };
}
const sessions = async () =>
  (await w.db.rows<{ n: number }>(sql`SELECT count(*)::int AS n FROM public.sessions`))[0]?.n;

describe("opening Oculus without signing in", () => {
  it("is refused on a database without the owner's desktop mark", async () => {
    expect(await call("desktop", "POST", OPEN)).toMatchObject({
      status: 409,
      cookie: undefined,
      body: { error: "sign_in_needed" },
    });
    expect(await sessions()).toBe(0);
  });

  it("is never there on a web server, nor where desktop.json asks for the password", async () => {
    await markDesktopInstall(w.db);
    for (const on of ["web", "asks"]) {
      expect((await call(on, "POST", OPEN)).status).toBe(404);
      expect((await call(on, "GET", "/api/sign-in/providers")).body).toEqual({ providers: [] });
    }
    expect((await call("desktop", "GET", "/api/sign-in/providers")).body).toEqual({
      providers: [],
      opens: true,
    });
  });

  it("is refused to another website's page", async () => {
    const other = await call("desktop", "POST", OPEN, { origin: "http://elsewhere.example" });
    expect(other.status).toBe(403);
    expect(await sessions()).toBe(0);
  });

  it("lets the one person in, and still asks for the password for a sensitive step", async () => {
    const opened = await call("desktop", "POST", OPEN);
    expect(opened.status, JSON.stringify(opened.body)).toBe(200);
    const cookie = opened.cookie ?? "";
    const me = await call("desktop", "GET", "/api/me", { cookie });
    expect(me.body).toMatchObject({ userId: w.root });
    const [row] = await w.db.rows<{ recent: boolean }>(sql`
      SELECT bool_or(password_at > clock_timestamp() - interval '10 minutes') AS recent
      FROM public.sessions`);
    expect(row?.recent).toBe(false);
    const csrf = String(me.body.csrfToken);
    const backup = () =>
      call("desktop", "POST", "/api/system/backups/run", { cookie, csrf, body: {} });
    expect((await backup()).body).toMatchObject({ error: "reauthentication_required" });
    const wrong = await call("desktop", "POST", "/api/reauthenticate", {
      cookie,
      csrf,
      body: { password: "not the invented one" },
    });
    expect(wrong.status).toBe(403);
    const again = await call("desktop", "POST", "/api/reauthenticate", {
      cookie,
      csrf,
      body: { password: TEST_PASSWORD },
    });
    expect(again.status, JSON.stringify(again.body)).toBe(200);
    const fresh = await call("desktop", "GET", "/api/me", { cookie: again.cookie ?? "" });
    const run = await call("desktop", "POST", "/api/system/backups/run", {
      cookie: again.cookie ?? "",
      csrf: String(fresh.body.csrfToken),
      body: {},
    });
    expect(run.status, JSON.stringify(run.body)).toBe(202);
  });

  it("with no account on this computer, a sensitive step asks only for a yes (S-3790)", async () => {
    const yes = (on: string, who: { cookie: string; csrf: string }) =>
      call(on, "POST", "/api/reauthenticate", { ...who, body: { with: "yes" } });
    const enter = async () => {
      const cookie = (await call("noAccount", "POST", OPEN)).cookie ?? "";
      const me = await call("noAccount", "GET", "/api/me", { cookie });
      return { cookie, csrf: String(me.body.csrfToken), me: me.body };
    };
    const first = await enter();
    expect(first.me.noPassword).toBe(true);
    // Where there is an account, a yes is no answer.
    expect((await call("desktop", "GET", "/api/me", first)).body.noPassword).toBeUndefined();
    expect((await yes("desktop", first)).status).toBe(400);
    expect((await yes("asks", first)).status).toBe(400);
    expect((await yes("web", first)).status).toBe(400);
    // Nor once a second person uses it.
    await w.db.execute(
      sql`UPDATE public.users SET disabled_at = NULL WHERE id = ${w.cataloger}::uuid`,
    );
    expect((await yes("noAccount", first)).status).toBe(400);
    await w.db.execute(
      sql`UPDATE public.users SET disabled_at = clock_timestamp() WHERE id = ${w.cataloger}::uuid`,
    );
    // Nor for a session that someone signed in to.
    const [root] = await w.db.rows<{ email: string }>(
      sql`SELECT email FROM public.users WHERE id = ${w.root}::uuid`,
    );
    const half = await call("noAccount", "POST", "/api/sign-in", {
      body: { email: root?.email, password: TEST_PASSWORD },
    });
    const full = await call("noAccount", "POST", "/api/sign-in/desktop", {
      cookie: half.cookie ?? "",
      csrf: String(half.body.csrfToken),
    });
    expect(full.status, JSON.stringify([half.body, full.body])).toBe(200);
    const typed = {
      cookie: full.cookie ?? "",
      csrf: String(
        (await call("noAccount", "GET", "/api/me", { cookie: full.cookie ?? "" })).body.csrfToken,
      ),
    };
    expect((await yes("noAccount", typed)).status).toBe(400);
    const done = await yes("noAccount", first);
    expect(done.status, JSON.stringify(done.body)).toBe(200);
    const cookie = done.cookie ?? "";
    const csrf = String((await call("noAccount", "GET", "/api/me", { cookie })).body.csrfToken);
    const run = await call("noAccount", "POST", "/api/system/backups/run", {
      cookie,
      csrf,
      body: {},
    });
    expect(run.body).not.toMatchObject({ error: "reauthentication_required" });
  });

  it("asks who it is once there is a second person", async () => {
    const before = await sessions();
    await w.db.execute(
      sql`UPDATE public.users SET disabled_at = NULL WHERE id = ${w.cataloger}::uuid`,
    );
    expect((await call("desktop", "POST", OPEN)).body).toMatchObject({ error: "sign_in_needed" });
    await w.db.execute(
      sql`UPDATE public.users SET disabled_at = clock_timestamp() WHERE id = ${w.cataloger}::uuid`,
    );
    expect(await sessions()).toBe(before);
  });

  it("asks someone who turned on a second step for themselves", async () => {
    await giveTestFactor(w.db, keys, w.root);
    expect((await call("desktop", "POST", OPEN)).body).toMatchObject({ error: "sign_in_needed" });
    await unmarkDesktopInstall(w.db);
  });
});
