// Attack tests for the narrow route API (D-058): routes can't carry their own
// error handlers, hooks, limits, timeouts or prefixes.
import { afterEach, describe, expect, it } from "vitest";
import type { FastifyReply, RouteOptions } from "fastify";
import { CREDENTIALS_BODY_LIMIT, DEFAULT_BODY_LIMIT } from "./body.js";
import { Refusal } from "./errors.js";
import { checkRoute, oculusReply, routeOptionsProblem, type OculusRoute } from "./routes.js";
import { buildServer } from "./server.js";
import { TEST_ENV } from "./test-server.fixtures.js";

const handler = () => ({});

function fastifyRoute(extra: Record<string, unknown>): RouteOptions {
  return {
    method: "GET",
    url: "/x",
    path: "/x",
    routePath: "/x",
    prefix: "",
    handler,
    ...extra,
  } as RouteOptions;
}

describe("routeOptionsProblem (onRoute)", () => {
  it("accepts what the narrow API registers", () => {
    expect(
      routeOptionsProblem(
        fastifyRoute({ config: { oculus: {} }, logLevel: "", attachValidation: false }),
      ),
    ).toBeUndefined();
    expect(
      routeOptionsProblem(
        fastifyRoute({
          bodyLimit: CREDENTIALS_BODY_LIMIT,
          config: { oculus: { credentials: true } },
        }),
      ),
    ).toBeUndefined();
    expect(
      routeOptionsProblem(fastifyRoute({ method: "HEAD", onSend: [() => undefined] })),
    ).toBeUndefined();
  });

  it.each([
    [{ errorHandler: () => "leak" }],
    [{ handlerTimeout: 600_000 }],
    [{ handlerTimeout: 1 }],
    [{ schema: { body: {} } }],
    [{ validatorCompiler: () => () => true }],
    [{ serializerCompiler: () => () => "" }],
    [{ schemaErrorFormatter: () => new Error("x") }],
    [{ childLoggerFactory: () => undefined }],
    [{ preParsing: [() => undefined] }],
    [{ onRequest: [() => undefined] }],
    [{ preHandler: [() => undefined] }],
    [{ onSend: [() => undefined] }],
    [{ onError: [() => undefined] }],
    [{ constraints: { host: "evil.example" } }],
    [{ exposeHeadRoute: false }],
    [{ prefix: "/admin" }],
    [{ attachValidation: true }],
    [{ bodyLimit: DEFAULT_BODY_LIMIT * 10 }],
    [{ bodyLimit: 1 }],
    [{ bodyLimit: DEFAULT_BODY_LIMIT, config: { oculus: { credentials: true } } }],
    [{ config: { oculus: { credentials: true } } }],
    [{ method: "TRACE" }],
    [{ method: "CONNECT" }],
    [{ method: "PROPFIND" }],
    [{ method: ["GET", "TRACE"] }],
  ])("refuses %j", (extra) => {
    expect(routeOptionsProblem(fastifyRoute(extra))).toBeDefined();
  });
});

describe("checkRoute", () => {
  it.each([
    [null],
    [{ method: "GET", path: "/x" }],
    [{ method: "TRACE", path: "/x", handler }],
    [{ method: "get", path: "/x", handler }],
    [{ method: "GET", path: 1, handler }],
    [{ method: "GET", path: "/x", handler, form: "yes" }],
    [{ method: "GET", path: "/x", handler, credentials: 1 }],
    [{ method: "GET", path: "/x", handler, prefix: "/a" }],
  ])("refuses %j", (route) => {
    expect(() => checkRoute(route)).toThrow();
  });
});

describe("checkRoute's copy", () => {
  let app: Awaited<ReturnType<typeof buildServer>> | undefined;
  afterEach(async () => {
    await app?.close();
    app = undefined;
  });

  /** A route whose `method` says GET when checked and something else afterwards. */
  function shiftingRoute(later: string): { route: OculusRoute; reads: () => number } {
    let reads = 0;
    const route = {
      get method() {
        reads++;
        return reads === 1 ? "GET" : later;
      },
      path: "/shift",
      handler: () => ({ ok: true }),
    } as unknown as OculusRoute;
    return { route, reads: () => reads };
  }

  it("reads each field once and returns a frozen copy", () => {
    const { route, reads } = shiftingRoute("TRACE");
    const copy = checkRoute(route);
    expect(reads()).toBe(1);
    expect(Object.isFrozen(copy)).toBe(true);
    expect(copy === route).toBe(false);
    expect(copy.method).toBe("GET");
    expect(copy.method).toBe("GET");
    expect(reads()).toBe(1);
  });

  it.each(["TRACE", "PROPFIND", "POST"])(
    "registers the method that was checked, not a getter's later %s",
    async (later) => {
      const { route } = shiftingRoute(later);
      app = await buildServer({ env: TEST_ENV, routes: [route] });
      const ok = await app.inject({ method: "GET", url: "/shift" });
      expect(ok.statusCode).toBe(200);
      expect(ok.json()).toEqual({ ok: true });
      const other = await app.inject({ method: later as "POST", url: "/shift" });
      expect(other.statusCode).not.toBe(200);
    },
  );
});

describe("oculusReply", () => {
  it.each([
    "Set-Cookie",
    "set-cookie",
    "SET-COOKIE",
    "Content-Length",
    "Transfer-Encoding",
    "Connection",
  ])("refuses to write %s", (name) => {
    const fake = { header: () => fake } as unknown as FastifyReply;
    expect(() => oculusReply(fake).header(name, "x")).toThrow(/not allowed/);
  });

  it("has no hijack, raw or plugin cookie writer", () => {
    const fake = { header: () => fake } as unknown as FastifyReply;
    const reply = oculusReply(fake) as unknown as Record<string, unknown>;
    expect(reply.hijack).toBeUndefined();
    expect(reply.raw).toBeUndefined();
    expect(Object.isFrozen(reply)).toBe(true);
    expect(() => oculusReply(fake).status(101)).toThrow();
  });
});

// S-089b2: an image service route's redirect and the spec's refusals carry
// CORS; its other refusals, and every other route's, don't.
describe("imageService routes", () => {
  it("is refused on anything but a plain GET route, and must be true or false", () => {
    for (const route of [
      { method: "POST", path: "/x", imageService: true, handler },
      { method: "GET", path: "/x", imageService: true, form: true, handler },
      { method: "GET", path: "/x", imageService: true, credentials: true, handler },
      { method: "GET", path: "/x", imageService: true, upload: { maxBytes: 1024 }, handler },
      { method: "GET", path: "/x", imageService: 1, handler },
    ]) {
      expect(() => checkRoute(route)).toThrow();
    }
    expect(
      checkRoute({ method: "GET", path: "/x", imageService: true, handler }).imageService,
    ).toBe(true);
    expect("imageService" in checkRoute({ method: "GET", path: "/x", handler })).toBe(false);
  });

  it("adds CORS to its 303, 400 and 501 only", async () => {
    const statusRoute = (path: string, status: number, imageService: boolean): OculusRoute => ({
      method: "GET",
      path,
      ...(imageService ? { imageService: true } : {}),
      handler: (_request, reply) => {
        if (status === 303) reply.header("location", "/elsewhere");
        if (status >= 400 && status !== 400 && status !== 501) {
          throw new Refusal(status, "refused");
        }
        reply.status(status);
        return { status };
      },
    });
    const statuses = [200, 303, 400, 501, 404, 429, 503];
    const app = await buildServer({
      env: TEST_ENV,
      logger: false,
      routes: [
        ...statuses.map((status) => statusRoute(`/service-${String(status)}`, status, true)),
        ...statuses.map((status) => statusRoute(`/plain-${String(status)}`, status, false)),
        {
          method: "GET",
          path: "/service-thrown",
          imageService: true,
          handler: () => {
            throw new Error("boom");
          },
        },
      ],
    });
    try {
      for (const status of statuses) {
        const r = await app.inject({ method: "GET", url: `/service-${String(status)}` });
        expect(r.statusCode).toBe(status);
        expect(r.headers["access-control-allow-origin"], String(status)).toBe(
          [303, 400, 501].includes(status) ? "*" : undefined,
        );
        expect(r.headers["access-control-allow-credentials"]).toBeUndefined();
        const plain = await app.inject({ method: "GET", url: `/plain-${String(status)}` });
        expect(plain.statusCode).toBe(status);
        expect(plain.headers["access-control-allow-origin"], String(status)).toBeUndefined();
      }
      const thrown = await app.inject({ method: "GET", url: "/service-thrown" });
      expect([thrown.statusCode, thrown.headers["access-control-allow-origin"]]).toEqual([
        500,
        undefined,
      ]);
    } finally {
      await app.close();
    }
  });
});

// T-058f (D-131): CORS only through `anyOrigin`, on GET routes, on their
// successful replies, never an error's, a handler's own header or another
// route's.
describe("anyOrigin routes", () => {
  it("is refused on anything but a plain GET route, and must be true or false", () => {
    for (const route of [
      { method: "POST", path: "/x", anyOrigin: true, handler },
      { method: "GET", path: "/x", anyOrigin: true, form: true, handler },
      { method: "GET", path: "/x", anyOrigin: true, credentials: true, handler },
      { method: "GET", path: "/x", anyOrigin: true, upload: { maxBytes: 1024 }, handler },
      { method: "GET", path: "/x", anyOrigin: "yes", handler },
    ]) {
      expect(() => checkRoute(route)).toThrow();
    }
    expect(checkRoute({ method: "GET", path: "/x", anyOrigin: true, handler }).anyOrigin).toBe(
      true,
    );
    expect("anyOrigin" in checkRoute({ method: "GET", path: "/x", handler })).toBe(false);
  });

  it("adds Access-Control-Allow-Origin: * to that route's successful replies only", async () => {
    const app = await buildServer({
      env: TEST_ENV,
      logger: false,
      routes: [
        { method: "GET", path: "/open", anyOrigin: true, handler: () => ({ ok: true }) },
        {
          method: "GET",
          path: "/open-refused",
          anyOrigin: true,
          handler: () => {
            throw new Error("boom");
          },
        },
        { method: "GET", path: "/closed", handler: () => ({ ok: true }) },
        // Stage 2 review (W11 second run): refusals of every kind on a marked route.
        ...([404, 429, 503] as const).map((status): OculusRoute => ({
          method: "GET",
          path: `/open-${String(status)}`,
          anyOrigin: true,
          handler: () => {
            throw new Refusal(status, status === 404 ? "not_found" : "busy");
          },
        })),
        {
          method: "GET",
          path: "/sneaky",
          handler: (_request, reply) => {
            reply.header("Access-Control-Allow-Origin", "*");
            return {};
          },
        },
      ],
    });
    try {
      const open = await app.inject({ method: "GET", url: "/open" });
      expect(open.statusCode).toBe(200);
      expect(open.headers["access-control-allow-origin"]).toBe("*");
      expect(open.headers["access-control-allow-credentials"]).toBeUndefined();
      const head = await app.inject({ method: "HEAD", url: "/open" });
      expect(head.headers["access-control-allow-origin"]).toBe("*");
      const refused = await app.inject({ method: "GET", url: "/open-refused" });
      expect(refused.statusCode).toBe(500);
      expect(refused.headers["access-control-allow-origin"]).toBeUndefined();
      for (const status of [404, 429, 503]) {
        const r = await app.inject({ method: "GET", url: `/open-${String(status)}` });
        expect([r.statusCode, r.headers["access-control-allow-origin"]]).toEqual([
          status,
          undefined,
        ]);
      }
      expect(head.statusCode).toBe(200);
      const closed = await app.inject({ method: "GET", url: "/closed" });
      expect(closed.statusCode).toBe(200);
      expect(closed.headers["access-control-allow-origin"]).toBeUndefined();
      const unknown = await app.inject({ method: "GET", url: "/nowhere" });
      expect(unknown.statusCode).toBe(404);
      expect(unknown.headers["access-control-allow-origin"]).toBeUndefined();
      // A preflight gets nothing either: only simple GETs are open.
      const preflight = await app.inject({
        method: "OPTIONS",
        url: "/open",
        headers: { origin: "https://viewer.example", "access-control-request-method": "GET" },
      });
      expect(preflight.statusCode).toBeGreaterThanOrEqual(400);
      expect(preflight.headers["access-control-allow-origin"]).toBeUndefined();
      // A handler still can't write it itself (D-058).
      const sneaky = await app.inject({ method: "GET", url: "/sneaky" });
      expect(sneaky.statusCode).toBe(500);
      expect(sneaky.headers["access-control-allow-origin"]).toBeUndefined();
    } finally {
      await app.close();
    }
  });
});
