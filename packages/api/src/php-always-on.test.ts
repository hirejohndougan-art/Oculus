// deploy/siteground/index.php and the always-running app (S-186b, D-254): the
// request goes to the app when it takes it, and to one-request mode (a new
// Node process) whenever it doesn't, so the site never goes dark; a change
// cut off after it reached the app is never done twice. Run with the php
// command line where it is installed (with curl), against stand-ins for the
// app and for Node. Every value is invented.
import { execFileSync, spawn } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const INDEX = fileURLToPath(new URL("../../../deploy/siteground/index.php", import.meta.url));
const TOKEN = "test-token-not-a-secret-0123456789abcdef";
const SHA = "0123456789abcdef0123456789abcdef01234567";

function hasPhpCurl(): boolean {
  try {
    return execFileSync("php", ["-m"], { encoding: "utf8" }).split("\n").includes("curl");
  } catch {
    return false;
  }
}

let home: string;
let web: string;
let kept: string;
let app: Server;
let appUrl: string;
/** What the stand-in app does with the next request. */
let behave: (req: IncomingMessage, res: ServerResponse, body: string) => void;
const seen: { headers: IncomingMessage["headers"]; body: Record<string, unknown> }[] = [];

/** Runs index.php for one request, as the web server would; resolves with its output. */
function run(method: string, uri: string): Promise<string> {
  return new Promise((resolve) => {
    const child = spawn("php", [join(web, "index.php")], {
      env: {
        PATH: process.env.PATH ?? "/usr/bin:/bin",
        REQUEST_METHOD: method,
        REQUEST_URI: uri,
        REMOTE_ADDR: "192.0.2.7",
        CONTENT_LENGTH: "0",
      },
    });
    let out = "";
    child.stdout.on("data", (chunk: Buffer) => (out += chunk.toString()));
    child.on("close", () => {
      resolve(out);
    });
  });
}

const nodeCalls = (): number =>
  existsSync(kept) ? readFileSync(kept, "utf8").split("\n").filter(Boolean).length : 0;
const down = () => join(home, ".oculus-always-on-down");
const clearDown = () => {
  rmSync(down(), { force: true });
};

describe.skipIf(!hasPhpCurl())("index.php and the always-running app (S-186b)", () => {
  beforeAll(async () => {
    home = mkdtempSync(join(tmpdir(), "oculus-php-always-"));
    web = join(home, "www", "site", "public_html");
    mkdirSync(web, { recursive: true });
    writeFileSync(join(web, "index.php"), readFileSync(INDEX));
    mkdirSync(join(home, ".git"));
    writeFileSync(join(home, ".git", "HEAD"), `${SHA}\n`);
    const files = join(home, "files");
    mkdirSync(files);
    writeFileSync(join(files, ".oculus-store-id"), "v2.invented\n");
    kept = join(home, "node-calls.log");
    const fakeNode = join(home, "fake-node.sh");
    writeFileSync(
      fakeNode,
      `#!/bin/sh\ncat >/dev/null\necho call >> '${kept}'\nprintf '{"status":200,"headers":{"content-type":"text/plain"},"body":"%s"}' "$(printf 'from one-request mode' | base64)"\n`,
    );
    chmodSync(fakeNode, 0o700);
    app = createServer((req, res) => {
      let body = "";
      req.on("data", (c: Buffer) => (body += c.toString()));
      req.on("end", () => {
        try {
          seen.push({ headers: req.headers, body: JSON.parse(body) as Record<string, unknown> });
        } catch {
          // A health check or nonsense: not an envelope.
        }
        behave(req, res, body);
      });
    });
    await new Promise<void>((resolve) => app.listen(0, "127.0.0.1", resolve));
    const address = app.address();
    appUrl = `http://127.0.0.1:${String(typeof address === "object" && address !== null ? address.port : 0)}`;
    writeFileSync(
      join(home, "oculus.env"),
      [
        `OCULUS_NODE_BIN='${fakeNode}'`,
        `OCULUS_APP_DIR='${home}'`,
        `OCULUS_FILES_DIR='${files}'`,
        `OCULUS_ALWAYS_ON_URL='${appUrl}'`,
        `OCULUS_ALWAYS_ON_TOKEN='${TOKEN}'`,
        "",
      ].join("\n"),
    );
  });

  afterAll(() => {
    app.close();
    rmSync(home, { recursive: true, force: true });
  });

  const answer = (text: string) => (_req: IncomingMessage, res: ServerResponse) => {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(
      JSON.stringify({
        status: 200,
        headers: { "content-type": "text/plain" },
        body: Buffer.from(text).toString("base64"),
      }),
    );
  };

  it("hands the request to the app with the token, its version and files folder", async () => {
    clearDown();
    seen.length = 0;
    behave = answer("from the always-running app");
    const before = nodeCalls();
    expect(await run("GET", "/records")).toBe("from the always-running app");
    expect(nodeCalls()).toBe(before);
    expect(seen).toHaveLength(1);
    expect(seen[0]?.headers["x-oculus-always-on-token"]).toBe(TOKEN);
    expect(seen[0]?.body).toMatchObject({
      method: "GET",
      url: "/records",
      remoteAddress: "192.0.2.7",
      frontVersion: SHA,
    });
    expect(String(seen[0]?.body.filesId)).toMatch(/^[0-9a-f]{16}$/);
  });

  it("answers in one-request mode when the app refuses, and skips it for 30 seconds", async () => {
    clearDown();
    seen.length = 0;
    behave = (_req, res) => {
      res.writeHead(409, { "content-type": "application/json" });
      res.end('{"error":"version_mismatch"}');
    };
    const before = nodeCalls();
    expect(await run("POST", "/api/x")).toBe("from one-request mode");
    expect(nodeCalls()).toBe(before + 1);
    expect(readFileSync(down(), "utf8")).toBe("status 409");
    // Skipped while the note is fresh: the app isn't asked at all.
    behave = answer("from the always-running app");
    expect(await run("GET", "/")).toBe("from one-request mode");
    expect(seen).toHaveLength(1);
    // After 30 seconds it is asked again, and the note goes once it answers.
    const old = new Date(Date.now() - 60_000);
    utimesSync(down(), old, old);
    expect(await run("GET", "/")).toBe("from the always-running app");
    expect(existsSync(down())).toBe(false);
  });

  it("leaves a body file the app can't take to one-request mode, without skipping the app (S-199)", async () => {
    clearDown();
    seen.length = 0;
    behave = (_req, res) => {
      res.writeHead(409, { "content-type": "application/json" });
      res.end('{"error":"body_file_unusable"}');
    };
    const before = nodeCalls();
    expect(await run("POST", "/api/x")).toBe("from one-request mode");
    expect(nodeCalls()).toBe(before + 1);
    expect(existsSync(down())).toBe(false);
    expect(seen[0]?.body).toMatchObject({
      answerToFile: join(home, ".oculus-bodies"),
      bodyFile: null,
    });
    behave = answer("from the always-running app");
    expect(await run("GET", "/")).toBe("from the always-running app");
  });

  it("answers in one-request mode when the app isn't running", async () => {
    clearDown();
    const env = readFileSync(join(home, "oculus.env"), "utf8");
    writeFileSync(join(home, "oculus.env"), env.replace(appUrl, "http://127.0.0.1:1"));
    try {
      const before = nodeCalls();
      expect(await run("POST", "/api/x")).toBe("from one-request mode");
      expect(nodeCalls()).toBe(before + 1);
      expect(readFileSync(down(), "utf8")).toMatch(/^error \d+$/);
    } finally {
      writeFileSync(join(home, "oculus.env"), env);
    }
  });

  it("never does a change twice: one cut off after it reached the app is a 502", async () => {
    clearDown();
    behave = (_req, res) => {
      res.destroy();
    };
    const before = nodeCalls();
    expect(await run("POST", "/api/x")).toBe("Oculus gave no answer.");
    expect(nodeCalls()).toBe(before);
    // A read is simply answered again in one-request mode.
    clearDown();
    expect(await run("GET", "/records")).toBe("from one-request mode");
    expect(nodeCalls()).toBe(before + 1);
  });

  it("logs why one-request mode gave no answer: Node's exit status, never the request (S-438)", async () => {
    clearDown();
    const env = readFileSync(join(home, "oculus.env"), "utf8");
    const killed = join(home, "killed-node.sh");
    // As a host stopping Node for its memory would leave it: nothing written.
    writeFileSync(killed, "#!/bin/sh\ncat >/dev/null\nexit 137\n");
    chmodSync(killed, 0o700);
    writeFileSync(
      join(home, "oculus.env"),
      env
        .replace(/^OCULUS_ALWAYS_ON_TOKEN=.*$/m, "")
        .replace(/^OCULUS_NODE_BIN=.*$/m, `OCULUS_NODE_BIN='${killed}'`),
    );
    try {
      expect(await run("GET", "/records/invented/files/invented")).toBe("Oculus gave no answer.");
      const log = readFileSync(join(home, "oculus-cgi.log"), "utf8");
      expect(log).toMatch(/Oculus gave no answer \(exit status 137, 0 bytes written, GET\)/);
      expect(log).not.toContain("/records/invented");
    } finally {
      writeFileSync(join(home, "oculus.env"), env);
    }
  });

  it("starts Oculus itself, as before, when no app is set up", async () => {
    clearDown();
    const env = readFileSync(join(home, "oculus.env"), "utf8");
    writeFileSync(join(home, "oculus.env"), env.replace(/^OCULUS_ALWAYS_ON_TOKEN=.*$/m, ""));
    seen.length = 0;
    try {
      expect(await run("GET", "/")).toBe("from one-request mode");
      expect(seen).toHaveLength(0);
    } finally {
      writeFileSync(join(home, "oculus.env"), env);
    }
  });
});
