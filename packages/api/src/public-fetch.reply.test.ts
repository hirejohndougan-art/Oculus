// How `publicFetch` sends and answers (S-443, D-741), against a local server
// over plain HTTP: only the connection is swapped (Node's https for http, to
// this server), after the module's own checks of the address.
import {
  createServer,
  request as httpRequest,
  type IncomingMessage,
  type RequestOptions,
} from "node:http";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { publicFetch } from "./public-fetch.js";

let port = 0;
let looked: unknown;
vi.mock("node:https", async (original) => ({
  ...(await original<object>()),
  request: (url: URL, options: RequestOptions, done: (res: IncomingMessage) => void) => {
    looked = options.lookup;
    const local = new URL(url.pathname, `http://127.0.0.1:${String(port)}`);
    return httpRequest(local, { ...options, lookup: undefined }, done);
  },
}));

const server = createServer((req, res) => {
  if (req.url === "/moved") {
    res.writeHead(302, { location: "https://10.0.0.1/" }).end();
  } else if (req.url === "/slow") {
    res.writeHead(200).write("{");
  } else {
    let body = "";
    req.on("data", (d: Buffer) => (body += d.toString()));
    req.on("end", () => {
      res.writeHead(req.url === "/bad" ? 400 : 200, { "content-type": "application/json" });
      res.end(JSON.stringify({ method: req.method, body, sent: req.headers }));
    });
  }
});
beforeAll(async () => {
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const address = server.address();
  port = typeof address === "object" && address !== null ? address.port : 0;
});
afterAll(async () => {
  server.closeAllConnections();
  await new Promise((done) => server.close(done));
});

describe("publicFetch's request and reply", () => {
  it("sends the method, headers and body, through the lookup that takes public addresses only", async () => {
    const reply = await publicFetch("https://idp.example.org/token", {
      method: "POST",
      headers: { accept: "application/json", authorization: "Basic x" },
      body: "code=é",
    });
    expect(reply.status).toBe(200);
    expect(await reply.json()).toMatchObject({
      method: "POST",
      body: "code=é",
      sent: { authorization: "Basic x", "content-length": "7", accept: "application/json" },
    });
    expect(looked).toBeTypeOf("function");
    expect((await publicFetch("https://idp.example.org/bad")).ok).toBe(false);
  });

  it("follows no redirect, and stops at the signal while reading too", async () => {
    await expect(publicFetch("https://idp.example.org/moved")).rejects.toThrow(/redirected/);
    const reply = await publicFetch("https://idp.example.org/slow", {
      signal: AbortSignal.timeout(200),
    });
    await expect(reply.text()).rejects.toThrow();
  });
});
