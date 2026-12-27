// S-1424: a request that can change nothing leaves the saved pages and cards
// where they are, so what counts as one must hold for every route there is:
// each that takes a change is asked for here, on the admin's own host and
// under a path site's name.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { OculusRoute } from "./routes.js";
import { makeSavedFront, type SavedFront } from "./saved-front.fixtures.js";
import { isStrayRequest } from "./static-cache.js";

const given: OculusRoute[] = [];
vi.mock("./server.js", async (original) => {
  const real = await original<typeof import("./server.js")>();
  return {
    ...real,
    buildServer: (options: Parameters<typeof real.buildServer>[0]) => {
      given.push(...(options?.routes ?? []));
      return real.buildServer(options);
    },
  };
});

describe("every route that takes a change", () => {
  let f: SavedFront;
  beforeAll(async () => {
    f = await makeSavedFront({ counts: true });
  }, 120_000);
  afterAll(async () => {
    await f.close();
  });

  it("is under an address that takes the copies away", () => {
    const changes = given.filter((r) => r.method !== "GET" && !r.path.includes("/site/insights/"));
    expect(changes.length).toBeGreaterThan(300);
    expect(changes.some((r) => r.path.startsWith("/site/forms/"))).toBe(true);
    expect(changes.some((r) => r.path.startsWith("/deed-of-gift/"))).toBe(true);
    const left = changes
      .flatMap((r) => [r, { method: r.method, path: `/archives${r.path}` }])
      .filter((r) => isStrayRequest(r.path, r.method))
      .map((r) => `${r.method} ${r.path}`);
    expect(left).toEqual([]);
  });
});
