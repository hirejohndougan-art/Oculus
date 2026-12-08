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
    { method: "GET", path: "/x", handler: () => ({ ok: true }) },
    { method: "POST", path: "/x", handler: () => ({ ok: true }) },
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
    { method, url: "/x", headers: { host: "localhost" } },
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
});
