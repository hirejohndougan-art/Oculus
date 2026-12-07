// One-request mode with a spooled body (S-199, D-282): index.php passes the
// path of a file it copied a large body to, and cgi.ts streams that file
// into the route a piece at a time. The route's own limits still hold: the
// upload cap (413) and the type list (415). A bad path is refused before
// any server or database is started. No database; every file is invented.
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { answerCgiRequest, answerDirFor, answerWithServer, requestBodyFile } from "./cgi.js";
import type { OculusRoute } from "./routes.js";
import { openSpooledBody } from "./spooled-body.js";
import { testServer } from "./test-server.fixtures.js";

const root = mkdtempSync(join(tmpdir(), "oculus-cgi-spool-"));
const dir = join(root, ".oculus-bodies");
const MAX = 2 * 1024 * 1024;
let app: FastifyInstance;
const seen: { bytes: number; declared: number | null; first: number; last: number }[] = [];

beforeAll(async () => {
  mkdirSync(dir, { mode: 0o700 });
  chmodSync(dir, 0o700);
  const route: OculusRoute = {
    method: "POST",
    path: "/upload",
    upload: { maxBytes: MAX },
    handler: async (request) => {
      const upload = request.upload;
      if (upload === undefined) return { got: null };
      let bytes = 0;
      let first = -1;
      let last = -1;
      for await (const chunk of upload.chunks()) {
        if (first < 0) first = chunk[0] ?? -1;
        last = chunk[chunk.byteLength - 1] ?? -1;
        bytes += chunk.byteLength;
      }
      seen.push({ bytes, declared: upload.declaredBytes ?? null, first, last });
      return { bytes, type: upload.contentType };
    },
  };
  const big: OculusRoute = {
    method: "GET",
    path: "/big",
    handler: (request) => ({ pad: "z".repeat(Number(request.query.n ?? "0")) }),
  };
  ({ app } = await testServer({}, [route, big]));
});

afterAll(async () => {
  await app.close();
  rmSync(root, { recursive: true, force: true });
});

let n = 0;
function spool(bytes: Buffer): string {
  n++;
  const path = join(dir, `body-${n.toString(16).padStart(32, "0")}.tmp`);
  writeFileSync(path, bytes, { mode: 0o600 });
  return path;
}

async function send(path: string, type: string, length?: string) {
  const opened = await openSpooledBody(path, dir);
  if (!opened.ok) throw new Error(opened.reason);
  const request = {
    method: "POST",
    url: "/upload",
    headers: {
      host: "localhost",
      origin: "http://localhost",
      "content-type": type,
      ...(length === undefined ? {} : { "content-length": length }),
    },
    body: "",
    bodyFile: path,
  };
  try {
    const answer = await answerWithServer(
      app,
      undefined,
      { kind: "other" },
      "POST",
      request,
      opened.body,
    );
    return {
      status: answer.status,
      json: JSON.parse(Buffer.from(answer.body, "base64").toString("utf8")) as unknown,
    };
  } finally {
    await opened.body.close();
  }
}

describe("a spooled body in one-request mode (S-199)", () => {
  it("reaches the upload route whole, with the file's length", async () => {
    const bytes = Buffer.alloc(MAX, 0x11);
    bytes[0] = 0x25;
    bytes[bytes.length - 1] = 0x46;
    // The client's Content-Length is replaced by the file's.
    const got = await send(spool(bytes), "application/pdf", "12");
    expect(got).toEqual({ status: 200, json: { bytes: MAX, type: "application/pdf" } });
    expect(seen.at(-1)).toEqual({ bytes: MAX, declared: MAX, first: 0x25, last: 0x46 });
  });

  it("keeps the route's upload cap: one byte over is refused", async () => {
    const got = await send(spool(Buffer.alloc(MAX + 1, 1)), "application/octet-stream");
    expect(got.status).toBe(413);
    expect(got.json).toEqual({ error: "payload_too_large" });
  });

  it("keeps the route's type list: an active type is refused", async () => {
    for (const type of ["text/html", "image/svg+xml", "application/json"]) {
      const got = await send(spool(Buffer.alloc(300 * 1024, 0x20)), type);
      expect(got.status, type).toBe(415);
    }
  });
});

describe("a body file index.php didn't make", () => {
  it("is refused, the reason logged without the path", async () => {
    const lines: string[] = [];
    const err = (line: string) => lines.push(line);
    const env = { OCULUS_BODY_DIR: dir };
    const outside = join(root, `body-${"0".repeat(32)}.tmp`);
    writeFileSync(outside, "x", { mode: 0o600 });
    expect(await requestBodyFile({ bodyFile: outside }, env, err)).toBe("refused");
    expect(await requestBodyFile({ bodyFile: join(root, "oculus.env") }, env, err)).toBe("refused");
    // Never a body and a body file together.
    const path = spool(Buffer.from("y"));
    expect(await requestBodyFile({ body: "eA==", bodyFile: path }, env, err)).toBe("refused");
    expect(await requestBodyFile({ body: "eA==" }, env, err)).toBeUndefined();
    expect(await requestBodyFile({ body: "", bodyFile: null }, env, err)).toBeUndefined();
    expect(lines).toHaveLength(3);
    for (const line of lines) expect(line).not.toContain(root);
    const opened = await requestBodyFile({ body: "", bodyFile: path }, env, err);
    expect(typeof opened === "object" && opened.size).toBe(1);
    if (typeof opened === "object") await opened.close();
  });

  it("is refused by cgi.js with a 503 before the database is opened", async () => {
    const lines: string[] = [];
    const answer = await answerCgiRequest(
      {
        method: "POST",
        url: "/api/x",
        headers: { "content-type": "application/octet-stream" },
        bodyFile: "/etc/passwd",
      },
      // A database address nothing listens on: it is never reached.
      { OCULUS_DATABASE_URL: "postgres://nobody@127.0.0.1:1/none", OCULUS_BODY_DIR: dir },
      (line) => lines.push(line),
    );
    expect(answer.status).toBe(503);
    expect(Buffer.from(answer.body, "base64").toString("utf8")).toBe(
      "Oculus could not read this request's body.",
    );
    expect(lines).toEqual(["Oculus refused a request's body file: not a body file's name."]);
  });
});

describe("a large answer in one-request mode (S-199)", () => {
  const get = (n: number, answerDir?: string) =>
    answerWithServer(
      app,
      undefined,
      { kind: "other" },
      "GET",
      { method: "GET", url: `/big?n=${String(n)}`, headers: { host: "localhost" } },
      undefined,
      answerDir,
    );

  it("goes back in a private file of the body folder when the front takes one", async () => {
    const n = 3 * 1024 * 1024;
    const answer = await get(n, dir);
    expect(answer.status).toBe(200);
    expect(answer.body).toBe("");
    const file = String(answer.bodyFile);
    expect(file.startsWith(`${dir}/body-`)).toBe(true);
    expect(statSync(file).mode & 0o777).toBe(0o600);
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({ pad: "z".repeat(n) });
    rmSync(file);
  });

  it("stays inline when small, when the front takes no file, or the folder isn't private", async () => {
    expect((await get(10, dir)).bodyFile).toBeUndefined();
    const old = await get(300 * 1024);
    expect(old.bodyFile).toBeUndefined();
    expect(Buffer.from(old.body, "base64").length).toBeGreaterThan(300 * 1024);
    chmodSync(dir, 0o777);
    try {
      expect((await get(300 * 1024, dir)).bodyFile).toBeUndefined();
    } finally {
      chmodSync(dir, 0o700);
    }
    expect((await get(300 * 1024, "relative/bodies")).bodyFile).toBeUndefined();
  });
});

describe("whether an answer may go back in a file", () => {
  it("only when the front names this process's own body folder", () => {
    const env = { OCULUS_BODY_DIR: "/home/u/.oculus-bodies" };
    expect(answerDirFor({ answerToFile: "/home/u/.oculus-bodies" }, env)).toBe(
      "/home/u/.oculus-bodies",
    );
    expect(answerDirFor({ answerToFile: "/home/u/./.oculus-bodies/" }, env)).toBe(
      "/home/u/.oculus-bodies",
    );
    expect(answerDirFor({ answerToFile: "/home/other/.oculus-bodies" }, env)).toBeUndefined();
    expect(answerDirFor({ answerToFile: true }, env)).toBeUndefined();
    expect(answerDirFor({}, env)).toBeUndefined();
    expect(
      answerDirFor({ answerToFile: "relative" }, { OCULUS_BODY_DIR: "relative" }),
    ).toBeUndefined();
  });
});
