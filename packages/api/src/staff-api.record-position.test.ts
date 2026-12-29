// A record's own position on a map over HTTP (S-493 part a, D-637): read
// with the record, set and taken off with `{ position }`, extra keys
// refused, and a record out of sight answered as missing. Everything here
// is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, type OrganizationId, type UserId } from "@oculus/core";
import { sql } from "@oculus/db";
import type { FastifyInstance } from "fastify";
import { ADMIN_CSP } from "./admin-files.js";
import { OCULUS_COOKIES } from "./cookies.js";
import { mapTileOriginReader } from "./map-tile-origin.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, SITE_HEADER, staffApiRoutes } from "./staff-api.js";
import { fullSession, makeObject, makeWorld, type World } from "./staff-api.fixtures.js";
import { SAME_ORIGIN, TEST_ENV } from "./test-server.fixtures.js";

let w: World;
let app: FastifyInstance;
const tokens: Record<string, string> = {};
let item = "";

beforeAll(async () => {
  w = await makeWorld();
  app = await buildServer({
    env: TEST_ENV,
    routes: staffApiRoutes({ db: w.db, service: w.service, log: () => undefined }),
  });
  const make = async (name: string, user: UserId, org: OrganizationId) => {
    tokens[name] = (await fullSession(w.db, user, org)).token;
  };
  await make("root", w.root, w.a);
  await make("stranger", w.stranger, w.b);
  item = (await makeObject(w, w.a, w.a1, "An invented headstone")).id;
}, 120_000);

afterAll(async () => {
  await app.close();
  await w.db.close();
  await w.testDb.drop();
});

async function call(method: "GET" | "PUT", as: string, body?: unknown, more = "") {
  const token = tokens[as] ?? "";
  const res = await app.inject({
    method,
    url: `/api/records/${item}/position${more}`,
    headers: {
      origin: SAME_ORIGIN.origin,
      [SITE_HEADER]: w.a1,
      cookie: `${OCULUS_COOKIES.session}=${token}`,
      [CSRF_HEADER]: csrfTokenFor(token) ?? "",
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(body === undefined ? {} : { payload: JSON.stringify(body) }),
  });
  return { status: res.statusCode, json: res.json<Record<string, unknown>>() };
}

describe("a record's position over HTTP (S-493)", () => {
  it("is read, set, refused with extra keys and taken off", async () => {
    expect((await call("GET", "root")).json).toEqual({
      recordId: item,
      position: null,
      canChange: true,
    });
    const set = await call("PUT", "root", {
      position: { latitude: 29.46, longitude: -95.05, precision: "blurred" },
    });
    expect(set.status).toBe(200);
    expect(set.json.position).toMatchObject({ latitude: 29.46, precision: "blurred" });
    expect((await call("PUT", "root", { position: null, x: 1 })).status).toBe(422);
    expect((await call("PUT", "root", { position: { latitude: 99, longitude: 0 } })).status).toBe(
      422,
    );
    expect((await call("GET", "stranger")).status).toBe(404);
    const off = await call("PUT", "root", { position: null });
    expect(off.json.position).toBeNull();
  });

  it("gives the map it is picked on, to someone who may change it (S-493b)", async () => {
    const map = await call("GET", "root", undefined, "/map");
    expect(map.status).toBe(200);
    expect(map.json).toEqual({
      tiles: {
        template: "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
        attribution: "© OpenStreetMap contributors",
        attributionUrl: "https://www.openstreetmap.org/copyright",
        maxZoom: 19,
      },
      linkedPlace: null,
    });
    expect((await call("GET", "stranger", undefined, "/map")).status).toBe(404);
    // The same provider for a place's own point (T-210i), signed in only.
    const placeMap = (cookie: string) =>
      app.inject({
        method: "GET",
        url: "/api/place-map",
        headers: { [SITE_HEADER]: w.a1, cookie },
      });
    const signed = await placeMap(`${OCULUS_COOKIES.session}=${tokens.root ?? ""}`);
    expect(signed.statusCode).toBe(200);
    expect(signed.json()).toEqual({ tiles: (map.json as { tiles: unknown }).tiles });
    expect((await placeMap("")).statusCode).toBe(401);
  });

  it("lets the admin's pages show the map provider's pictures, from its one host only (S-493b, D-640)", async () => {
    const page = { type: "text/html; charset=utf-8", body: Buffer.from("<!doctype html>") };
    const script = { type: "text/javascript; charset=utf-8", body: Buffer.from("1") };
    const admin = await buildServer({
      env: TEST_ENV,
      admin: {
        origin: SAME_ORIGIN.origin,
        files: new Map([
          ["/index.html", page],
          ["/assets/x.js", script],
        ]),
        imageOrigin: mapTileOriginReader(w.db),
      },
    });
    const policy = async (url = "/") => {
      const res = await admin.inject({
        method: "GET",
        url,
        headers: { host: new URL(SAME_ORIGIN.origin).host },
      });
      expect(res.statusCode, url).toBe(200);
      return String(res.headers["content-security-policy"]);
    };
    const as = { organizationId: w.a, actor: `user:${w.root}` as const, siteId: w.a1 };
    const current = await w.service.readSystemSettings(as);
    if (!current.ok) throw new Error("no settings");
    let version = current.value.version;
    const change = async (mapTiles?: unknown) => {
      const settings = {
        ...current.value.settings,
        ...(mapTiles === undefined ? {} : { mapTiles }),
      };
      const done = await w.service.changeSystemSettings(as, settings, {
        expectedVersion: version,
      });
      if (!done.ok) throw new Error(JSON.stringify(done.issues));
      version = done.value.version;
    };
    const provider = (template: string) => ({
      template,
      attribution: "© Invented Maps",
      maxZoom: 18,
    });
    try {
      expect(await policy()).toContain("img-src 'self' data: https://tile.openstreetmap.org;");
      await change(provider("https://tiles.example.org:8443/a/{z}/{x}/{y}.png?key=public"));
      for (const url of ["/", "/items", "/sites/x"]) {
        const csp = await policy(url);
        expect(csp).toContain("img-src 'self' data: https://tiles.example.org:8443;");
        // Nothing else is loosened.
        expect(csp.replace(" https://tiles.example.org:8443", "")).toBe(ADMIN_CSP);
      }
      expect(await policy("/assets/x.js")).toBe(ADMIN_CSP);
      // No maps, or a stored provider core refuses: no other host at all.
      await change(null);
      expect(await policy()).toBe(ADMIN_CSP);
      const refused = JSON.stringify(provider("https://{x}.example.org/{z}/{y}.png"));
      await w.db.execute(sql`
        UPDATE public.system_settings SET version = version + 1, changed_at = now(),
          settings = jsonb_set(settings, '{mapTiles}', ${refused}::jsonb)`);
      version += 1;
      expect(await policy()).toBe(ADMIN_CSP);
      await change();
      expect(await policy()).toContain("https://tile.openstreetmap.org;");
    } finally {
      await admin.close();
    }
  });
});
