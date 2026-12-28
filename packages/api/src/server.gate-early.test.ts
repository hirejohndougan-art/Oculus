// A closed site's page-not-found page (S-1550, review run F06). Some
// addresses are refused before the site's lock is asked (an address with an
// empty part, `/api` on a public host), and since S-1426 a person's browser
// was then sent the site's own page-not-found page, with its name, menus and
// look, though the site is locked. Every value is invented.
import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { html, pageReply } from "./pages.js";
import { visitorRequest } from "./public-words.js";
import { Refusal } from "./errors.js";
import { buildServer, type ServerOptions } from "./server.js";

const PUBLIC = "http://127.0.0.1";
const ADMIN = "http://localhost";

let app: FastifyInstance | undefined;
afterEach(async () => {
  await app?.close();
  app = undefined;
});

const page = (status: 200 | 403 | 404, words: string) =>
  pageReply(
    status,
    html`<!doctype html><title>${words}</title>
      <p>${words}</p>`,
  );

async function serve(options: Partial<ServerOptions>) {
  app = await buildServer({
    env: { OCULUS_ORIGINS: `${PUBLIC},${ADMIN}` },
    admin: { origin: ADMIN, files: new Map() },
    routes: [
      { method: "GET", path: "/records/:id", handler: () => ({ record: true }) },
      {
        method: "GET",
        path: "/gone",
        handler: () => {
          throw new Refusal(404, "not_found");
        },
      },
    ],
    notFoundPage: () => Promise.resolve(page(404, "Invented Mill Society: menu, exhibits")),
    ...options,
  });
  return (url: string, method: "GET" | "HEAD" = "GET") =>
    app?.inject({ method, url, headers: { host: "127.0.0.1", accept: "text/html" } });
}

describe("a closed site's addresses that are refused early", () => {
  const EARLY = ["/records/", "/api", "/api/items", "/api/items?x=1"];

  it.each(EARLY)("answers %s with the lock's page, never the site's own", async (url) => {
    let drawn = 0;
    const ask = await serve({
      publicGate: () => Promise.resolve({ page: page(403, "This site needs a password") }),
      notFoundPage: () => {
        drawn++;
        return Promise.resolve(page(404, "Invented Mill Society: menu, exhibits"));
      },
    });
    for (const at of [url, "/nothing-here", "/gone"]) {
      const res = await ask(at);
      expect([at, res?.statusCode]).toEqual([at, 403]);
      expect(res?.body).toContain("This site needs a password");
      expect(res?.body).not.toContain("Invented Mill");
    }
    expect(drawn).toBe(0);
  });

  it("answers a lock that can't be asked with 503, never a page", async () => {
    const ask = await serve({ publicGate: () => Promise.reject(new Error("invented")) });
    const res = await ask("/records/");
    expect(res?.statusCode).toBe(503);
    expect(res?.json()).toEqual({ error: "unavailable" });
  });

  it("answers the lock's own refusal as it is", async () => {
    const ask = await serve({
      publicGate: () => Promise.resolve({ status: 429, json: { error: "rate_limited" } }),
    });
    const res = await ask("/records/");
    expect(res?.statusCode).toBe(429);
    expect(res?.json()).toEqual({ error: "rate_limited" });
  });

  it("asks the lock once for each request, and draws an open site's page in the visitor's language", async () => {
    let asked = 0;
    const seen: (string | undefined)[] = [];
    const ask = await serve({
      publicGate: () => {
        asked++;
        return Promise.resolve(undefined);
      },
      notFoundPage: () => {
        seen.push(visitorRequest()?.lang);
        return Promise.resolve(page(404, "Invented Mill Society"));
      },
    });
    for (const url of ["/records/?lang=es", "/gone?lang=es", "/nothing-here?lang=es"]) {
      const res = await ask(url);
      expect(res?.statusCode).toBe(404);
      expect(res?.body).toContain("Invented Mill Society");
    }
    expect(asked).toBe(3);
    expect(seen).toEqual(["es", "es", "es"]);
  });
});

describe("a page-not-found page that can't be finished", () => {
  // Drawn while a refusal is answered, so a failure there went to Fastify's
  // own error answer, which holds the error's message.
  it.each(["/gone", "/records/", "/nothing-here"])("tells nothing of why (%s)", async (url) => {
    const failures: string[] = [];
    const ask = await serve({
      pageBody: () => Promise.reject(new Error("too many connections for role invented_secret")),
      onFailure: (f) => failures.push(f.code),
    });
    const res = await ask(url);
    expect(res?.statusCode).toBe(500);
    expect(res?.body).toBe('{"error":"internal_error"}');
    expect(res?.headers["content-security-policy"]).toContain("default-src 'none'");
    expect(failures).toEqual(["internal_error"]);
  });
});
