// @vitest-environment node
// T-145a (D-300): the service worker (public/sw.js) keeps only the built
// admin's own files and its start page fetched by name, never a page the
// browser opens (public sites share the admin's origin on shared hosting),
// an /api/ reply or anything of another origin; answers offline with the
// start page; falls back to the network when its cache fails; and empties
// itself when a session ends. Run here with stand-ins for the worker's globals.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CLEAR_MESSAGE } from "./serviceWorker";

const SOURCE = readFileSync(new URL("../public/sw.js", import.meta.url), "utf8");
const ORIGIN = "https://admin.example.org";

interface FakeRequest {
  method: string;
  url: string;
  mode: string;
}

type Handler = (event: Record<string, unknown>) => void;
type Network = (url: string) => Promise<Response>;

function basic(body: string, status = 200): Response {
  return Object.defineProperty(new Response(body, { status }), "type", { value: "basic" });
}

function worker(network: Network, { brokenCache = false } = {}) {
  const handlers = new Map<string, Handler>();
  const stores = new Map<string, Map<string, Response>>();
  const key = (r: FakeRequest | string) =>
    typeof r === "string" ? new URL(r, ORIGIN).href : r.url;
  const caches = {
    open: (name: string) => {
      if (brokenCache) return Promise.reject(new Error("QuotaExceededError"));
      let store = stores.get(name);
      if (store === undefined) {
        store = new Map();
        stores.set(name, store);
      }
      const s = store;
      return Promise.resolve({
        match: (r: FakeRequest | string) => Promise.resolve(s.get(key(r))?.clone()),
        put: (r: FakeRequest | string, res: Response) => {
          s.set(key(r), res);
          return Promise.resolve();
        },
        keys: () => Promise.resolve([...s.keys()].map((url) => ({ url }))),
        delete: (k: FakeRequest) => Promise.resolve(s.delete(k.url)),
      });
    },
    keys: () => Promise.resolve([...stores.keys()]),
    delete: (name: string) => Promise.resolve(stores.delete(name)),
  };
  const self = {
    location: { origin: ORIGIN },
    addEventListener: (type: string, fn: Handler) => handlers.set(type, fn),
    skipWaiting: () => Promise.resolve(),
    clients: { claim: () => Promise.resolve() },
  };
  const fetched: string[] = [];
  const fetch = (r: FakeRequest | string) => {
    const url = key(r);
    fetched.push(url);
    return network(url);
  };
  // eslint-disable-next-line @typescript-eslint/no-implied-eval
  const run = new Function("self", "caches", "fetch", "Response", "URL", SOURCE) as (
    ...args: unknown[]
  ) => void;
  run(self, caches, fetch, Response, URL);
  async function lifecycle(type: string, extra: Record<string, unknown> = {}) {
    const waits: Promise<unknown>[] = [];
    handlers.get(type)?.({ ...extra, waitUntil: (p: Promise<unknown>) => waits.push(p) });
    await Promise.all(waits);
  }
  async function request(path: string, init: Partial<FakeRequest> = {}) {
    const req: FakeRequest = {
      method: "GET",
      url: new URL(path, ORIGIN).href,
      mode: "cors",
      ...init,
    };
    let answer: Promise<Response> | undefined;
    const waits: Promise<unknown>[] = [];
    handlers.get("fetch")?.({
      request: req,
      respondWith: (p: Promise<Response>) => (answer = p),
      waitUntil: (p: Promise<unknown>) => waits.push(p),
    });
    const reply = answer === undefined ? undefined : await answer;
    await Promise.all(waits);
    return reply;
  }
  const message = (data: unknown, origin = ORIGIN) => lifecycle("message", { data, origin });
  const kept = () => [...stores.values()].flatMap((s) => [...s.keys()]).sort();
  return { request, message, lifecycle, kept, fetched };
}

describe("the admin's service worker (T-145a)", () => {
  it("keeps the start page by name at install, and only that", async () => {
    const w = worker((url) => Promise.resolve(basic(`page ${url}`)));
    await w.lifecycle("install");
    expect(w.kept()).toEqual([`${ORIGIN}/index.html`]);
  });

  it("leaves the API, other origins, other methods and odd queries to the browser", async () => {
    const w = worker((url) => Promise.resolve(basic(url)));
    for (const [path, init] of [
      ["/api/records", {}],
      ["/api/session", { mode: "navigate" }],
      ["/health", { mode: "navigate" }],
      ["https://other.example.org/assets/a.js", {}],
      ["/assets/a.js", { method: "POST" }],
      ["/assets/a.js?x=1", {}],
      ["/sw.js", {}],
      ["/archives/records/1/ead", {}],
    ] as const) {
      expect(await w.request(path, init)).toBeUndefined();
    }
    expect(w.kept()).toEqual([]);
  });

  it("passes pages to the network and never keeps one, a public site's above all", async () => {
    const w = worker((url) => Promise.resolve(basic(`private page ${url}`)));
    const reply = await w.request("/archives/records/1", { mode: "navigate" });
    expect(await reply?.text()).toContain("private page");
    await w.request("/records/1", { mode: "navigate" });
    expect(w.kept()).toEqual([]);
  });

  it("keeps built files, and answers offline with the start page kept", async () => {
    let online = true;
    const w = worker((url) =>
      online
        ? Promise.resolve(basic(`from network ${url}`))
        : Promise.reject(new TypeError("offline")),
    );
    await w.lifecycle("install");
    await w.request("/assets/index-abc.js");
    await w.request("/react-aria.css?v=123");
    await w.request("/icon-192.png");
    expect(w.kept()).toEqual([
      `${ORIGIN}/assets/index-abc.js`,
      `${ORIGIN}/icon-192.png`,
      `${ORIGIN}/index.html`,
      `${ORIGIN}/react-aria.css?v=123`,
    ]);
    online = false;
    expect(await (await w.request("/assets/index-abc.js"))?.text()).toContain("index-abc.js");
    expect(await (await w.request("/icon-192.png"))?.text()).toContain("icon-192.png");
    const offline = await w.request("/sites/2", { mode: "navigate" });
    expect(await offline?.text()).toBe(`from network ${ORIGIN}/index.html`);
  });

  it("asks the network first for files whose names don't change", async () => {
    let version = 1;
    const w = worker((url) => Promise.resolve(basic(`${url} v${String(version)}`)));
    await w.request("/manifest.webmanifest");
    version = 2;
    expect(await (await w.request("/manifest.webmanifest"))?.text()).toContain("v2");
  });

  it("never keeps a failed reply, and says so offline with nothing kept", async () => {
    const w = worker(() => Promise.resolve(basic("no", 500)));
    await w.lifecycle("install");
    await w.request("/assets/x.js");
    expect(w.kept()).toEqual([]);
    const down = worker(() => Promise.reject(new TypeError("offline")));
    const reply = await down.request("/", { mode: "navigate" });
    expect(reply?.status).toBe(503);
    expect(reply?.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
  });

  it("falls back to the network when the cache fails", async () => {
    const w = worker((url) => Promise.resolve(basic(`from network ${url}`)), {
      brokenCache: true,
    });
    await w.lifecycle("install");
    expect(await (await w.request("/assets/a.js"))?.text()).toContain("from network");
    expect(await (await w.request("/favicon.ico"))?.text()).toContain("from network");
  });

  it("empties everything on the session-end message from its own origin, then keeps the start page", async () => {
    const w = worker((url) => Promise.resolve(basic(url)));
    await w.request("/assets/a.js");
    await w.message(CLEAR_MESSAGE, "https://evil.example.org");
    expect(w.kept()).toEqual([`${ORIGIN}/assets/a.js`]);
    await w.message("something else");
    expect(w.kept()).toEqual([`${ORIGIN}/assets/a.js`]);
    await w.message(CLEAR_MESSAGE);
    expect(w.kept()).toEqual([`${ORIGIN}/index.html`]);
  });

  /** A server of one build: its start page names a script and a stylesheet. */
  const START =
    '<link rel="stylesheet" href="/assets/index-1.css"><script type="module" src="/assets/index-1.js"></script>';
  const build = (url: string) =>
    Promise.resolve(basic(url.endsWith("/index.html") ? START : `from network ${url}`));

  it("keeps the start page's own files with it, so the app opens offline after a sign-in (S-2014)", async () => {
    let online = true;
    const w = worker((url) => (online ? build(url) : Promise.reject(new TypeError("offline"))));
    await w.lifecycle("install");
    await w.request("/assets/index-1.js");
    // Signing in or out empties what is kept; the page isn't loaded again.
    await w.message(CLEAR_MESSAGE);
    online = false;
    expect(await (await w.request("/", { mode: "navigate" }))?.text()).toBe(START);
    for (const path of ["/assets/index-1.js", "/assets/index-1.css"]) {
      expect(await (await w.request(path))?.text()).toContain(path);
    }
  });

  it("says it can't reach the server rather than show a start page whose files are gone (S-2014)", async () => {
    let online = true;
    const w = worker((url) => {
      if (!online) return Promise.reject(new TypeError("offline"));
      return url.endsWith(".css") ? Promise.resolve(basic("gone", 404)) : build(url);
    });
    await w.lifecycle("install");
    online = false;
    const reply = await w.request("/", { mode: "navigate" });
    expect(reply?.status).toBe(503);
    expect(await reply?.text()).toContain("can't reach the server");
  });

  it("drops the oldest files past the most it keeps, never the start page and its own (S-2014)", async () => {
    let online = true;
    const w = worker((url) => (online ? build(url) : Promise.reject(new TypeError("offline"))));
    await w.lifecycle("install");
    for (let i = 0; i < 310; i += 1) await w.request(`/assets/screen-${String(i)}.js`);
    expect(w.kept()).toHaveLength(300);
    expect(w.kept()).not.toContain(`${ORIGIN}/assets/screen-0.js`);
    expect(w.kept()).toContain(`${ORIGIN}/assets/screen-309.js`);
    online = false;
    expect(await (await w.request("/", { mode: "navigate" }))?.text()).toBe(START);
  });
});
