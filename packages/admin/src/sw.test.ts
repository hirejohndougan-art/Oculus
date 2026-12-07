// @vitest-environment node
// T-145a (D-300): the service worker (public/sw.js) keeps only the built
// admin's own files and the start page, never an /api/ reply or anything of
// another origin, answers offline with the start page, and empties itself
// at sign-out. Run here with stand-ins for the worker's globals.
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

function worker(network: (req: FakeRequest) => Promise<Response>) {
  const handlers = new Map<string, Handler>();
  const stores = new Map<string, Map<string, Response>>();
  const key = (r: FakeRequest | string) =>
    typeof r === "string" ? new URL(r, ORIGIN).href : r.url;
  const caches = {
    open: (name: string) => {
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
        keys: () => Promise.resolve([...s.keys()]),
        delete: (k: string) => Promise.resolve(s.delete(k)),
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
  // eslint-disable-next-line @typescript-eslint/no-implied-eval
  const run = new Function("self", "caches", "fetch", "Response", "URL", SOURCE) as (
    ...args: unknown[]
  ) => void;
  run(self, caches, network, Response, URL);
  async function request(path: string, init: Partial<FakeRequest> = {}) {
    const req: FakeRequest = {
      method: "GET",
      url: new URL(path, ORIGIN).href,
      mode: "cors",
      ...init,
    };
    let answer: Promise<Response> | undefined;
    handlers.get("fetch")?.({ request: req, respondWith: (p: Promise<Response>) => (answer = p) });
    return answer === undefined ? undefined : await answer;
  }
  async function message(data: unknown, origin = ORIGIN) {
    let wait: Promise<unknown> | undefined;
    handlers.get("message")?.({ data, origin, waitUntil: (p: Promise<unknown>) => (wait = p) });
    await wait;
  }
  const kept = () => [...stores.values()].flatMap((s) => [...s.keys()]);
  return { request, message, kept };
}

const ok = (body: string) => () =>
  Promise.resolve(
    Object.defineProperty(new Response(body, { status: 200 }), "type", { value: "basic" }),
  );

describe("the admin's service worker (T-145a)", () => {
  it("leaves the API, other origins, other methods and queries to the browser", async () => {
    const w = worker(ok("x"));
    for (const [path, init] of [
      ["/api/records", {}],
      ["/api/session", { mode: "navigate" }],
      ["/health", {}],
      ["https://other.example.org/assets/a.js", {}],
      ["/assets/a.js", { method: "POST" }],
      ["/assets/a.js?x=1", {}],
      ["/records/123", {}],
      ["/sw.js", {}],
    ] as const) {
      expect(await w.request(path, init)).toBeUndefined();
    }
    expect(w.kept()).toEqual([]);
  });

  it("keeps built files and the start page, and answers offline with the start page", async () => {
    let online = true;
    const w = worker((req) =>
      online ? ok(`from network ${req.url}`)() : Promise.reject(new TypeError("offline")),
    );
    expect(await (await w.request("/assets/index-abc.js"))?.text()).toContain("from network");
    expect(await (await w.request("/records/1", { mode: "navigate" }))?.text()).toContain(
      "from network",
    );
    expect(w.kept().sort()).toEqual([`${ORIGIN}/`, `${ORIGIN}/assets/index-abc.js`]);
    online = false;
    expect(await (await w.request("/assets/index-abc.js"))?.text()).toContain("index-abc.js");
    const offline = await w.request("/sites/2", { mode: "navigate" });
    expect(await offline?.text()).toContain(`from network ${ORIGIN}/records/1`);
  });

  it("never keeps a failed or redirected reply, and says so offline with nothing kept", async () => {
    const w = worker(() => Promise.resolve(new Response("no", { status: 500 })));
    await w.request("/assets/x.js");
    await w.request("/", { mode: "navigate" });
    expect(w.kept()).toEqual([]);
    const down = worker(() => Promise.reject(new TypeError("offline")));
    const reply = await down.request("/", { mode: "navigate" });
    expect(reply?.status).toBe(503);
    expect(reply?.headers.get("content-security-policy")).toContain("default-src 'none'");
  });

  it("empties everything kept on the sign-out message from its own origin only", async () => {
    const w = worker(ok("x"));
    await w.request("/assets/a.js");
    await w.message(CLEAR_MESSAGE, "https://evil.example.org");
    expect(w.kept()).toHaveLength(1);
    await w.message("something else");
    expect(w.kept()).toHaveLength(1);
    await w.message(CLEAR_MESSAGE);
    expect(w.kept()).toEqual([]);
  });
});
