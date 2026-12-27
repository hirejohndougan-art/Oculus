// One-request mode's router (review run 3, S-1423): a server built for one
// address learns only the routes that could answer it, and answers exactly
// as one that knows them all: the same route, the same 404, the same 405.
import { describe, expect, it } from "vitest";
import { routesFor } from "./paths.js";
import type { OculusRoute } from "./routes.js";
import { buildServer } from "./server.js";

const ID = "0f0f0f0f-0f0f-4f0f-8f0f-0f0f0f0f0f0f";
const route = (method: OculusRoute["method"], path: string): OculusRoute => ({
  method,
  path,
  handler: (request) => ({ path, params: { ...request.params } }),
});
const ROUTES: readonly OculusRoute[] = [
  route("GET", "/browse"),
  route("GET", "/records/:id"),
  route("GET", "/records/recent"),
  route("GET", "/records/:id/files/:fileId"),
  route("POST", "/records/:id/files"),
  route("GET", "/site/heatmap"),
  route("GET", "/site/heatmap/:device"),
  route("GET", "/site/heatmap/:device/*"),
  route("GET", "/site.css"),
  route("GET", "/site/images/:recordId/:fileId"),
  route("GET", "/api/records/:id"),
  route("PUT", "/api/records/:id"),
];
const ADDRESSES = [
  "/",
  "/health",
  "/browse",
  "/browse?page=2&x=/records/1",
  "/browse/",
  "/Browse",
  "/records/recent",
  `/records/${ID}`,
  `/records/${ID}/`,
  `/records/${ID}/files`,
  `/records/${ID}/files/${ID}?download=1`,
  `/records/${"a".repeat(400)}`,
  "/records/caf%C3%A9%20one",
  "/records/%C0%AF",
  "/records/%2e%2e",
  "/rec%6Frds/recent",
  "/records//files",
  "/site/heatmap",
  "/site/heatmap/desktop",
  "/site/heatmap/desktop/",
  "/site/heatmap/desktop/exhibits/one",
  "/exhibits/open/touch/site.css",
  `/exhibits/open/touch/items/${ID}`,
  `/preview/${"s".repeat(43)}/site/images/${ID}/${ID}`,
  "/nothing/here",
  "/api/records/1",
  "/api/records",
];

describe("a server built for one address", () => {
  it("answers as one that knows every route", async () => {
    const env = { OCULUS_ORIGINS: "https://archives.example.org" };
    const headers = { host: "archives.example.org", "x-forwarded-proto": "https" };
    const trusted = { ...env, OCULUS_TRUSTED_PROXY: "loopback" };
    const all = await buildServer({ env: trusted, logger: false, routes: ROUTES });
    try {
      for (const url of ADDRESSES) {
        const one = await buildServer({
          env: trusted,
          logger: false,
          routes: ROUTES,
          onlyFor: url,
        });
        try {
          for (const method of ["GET", "HEAD", "POST", "PUT", "OPTIONS"] as const) {
            const ask = {
              method,
              url,
              remoteAddress: "127.0.0.1",
              headers: { ...headers, origin: "https://archives.example.org" },
            };
            const [a, b] = [await all.inject(ask), await one.inject(ask)];
            expect([method, url, b.statusCode, b.headers.allow, b.body]).toEqual([
              method,
              url,
              a.statusCode,
              a.headers.allow,
              a.body,
            ]);
          }
        } finally {
          await one.close();
        }
      }
    } finally {
      await all.close();
    }
  }, 60_000);

  it("knows only what could answer the address, and everything for one it can't read", () => {
    const paths = (url: string) => routesFor(ROUTES, url, 100).map((r) => r.path);
    expect(paths("/browse?page=2")).toEqual(["/browse"]);
    expect(paths("/records/recent")).toEqual(["/records/:id", "/records/recent"]);
    expect(paths("/exhibits/open/touch/site.css")).toEqual(["/site.css"]);
    expect(paths("/nothing/here")).toEqual([]);
    expect(paths("/records/%C0%AF")).toHaveLength(ROUTES.length);
  });
});
