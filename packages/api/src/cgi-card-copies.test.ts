// S-258 (D-390): after any change answered in one-request mode or by the
// always-running app, Oculus itself takes the web server's card copies
// away once the change is done, whatever happens to the PHP front; a GET
// or HEAD leaves them. No database; invented folders.
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { answerWithServer } from "./cgi.js";
import { testServer } from "./test-server.fixtures.js";

let app: FastifyInstance;
let web: string;

beforeAll(async () => {
  web = mkdtempSync(join(tmpdir(), "oculus-s258-cgi-"));
  ({ app } = await testServer({}, [
    { method: "GET", path: "/api/x", handler: () => ({ ok: true }) },
    { method: "POST", path: "/api/x", handler: () => ({ ok: true }) },
    {
      method: "POST",
      path: "/api/read",
      machine: true,
      handler: (_request, reply) => {
        reply.header("x-oculus-unchanged", "1");
        return { ok: true };
      },
    },
  ]));
});

afterAll(async () => {
  await app.close();
  rmSync(web, { recursive: true, force: true });
});

const card = () => join(web, "oculus-cache", "archives", "card");
const ask = (method: string, env: Record<string, string>) =>
  answerWithServer(
    app,
    undefined,
    { kind: "other" },
    method,
    { method, url: "/api/x", headers: { host: "localhost" } },
    undefined,
    undefined,
    env,
  );

describe("card copies after a change (S-258)", () => {
  it("leaves them for a GET or HEAD and takes them away after any other request", async () => {
    mkdirSync(card(), { recursive: true });
    await ask("GET", { OCULUS_WEB_DIR: web });
    await ask("HEAD", { OCULUS_WEB_DIR: web });
    expect(existsSync(card())).toBe(true);
    await ask("POST", {});
    expect(existsSync(card())).toBe(true);
    await ask("POST", { OCULUS_WEB_DIR: web });
    expect(existsSync(card())).toBe(false);
    expect(existsSync(join(web, "oculus-cache", ".cards-gen"))).toBe(true);
  });

  it("leaves them after an answer that says it only read, and tells only a front that asked", async () => {
    mkdirSync(card(), { recursive: true });
    const read = (more: object) =>
      answerWithServer(
        app,
        undefined,
        { kind: "other" },
        "POST",
        { method: "POST", url: "/api/read", headers: { host: "localhost" }, ...more },
        undefined,
        undefined,
        { OCULUS_WEB_DIR: web },
      );
    const old = await read({});
    expect([old.status, old.headers["x-oculus-unchanged"]]).toEqual([200, undefined]);
    expect((await read({ unchangedMarks: true })).headers["x-oculus-unchanged"]).toBe("1");
    expect(existsSync(card())).toBe(true);
  });
});
