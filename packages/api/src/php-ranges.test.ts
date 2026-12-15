// deploy/siteground/index.php and byte ranges (S-352, D-433): ranges are
// Oculus's alone. A 200 goes out with "Accept-Ranges: none", so Apache's
// byterange filter (or a front proxy) never cuts it into a 206 of its own;
// Oculus's own 206 (T-141a) passes as it is; Oculus's "Accept-Ranges: bytes"
// stands on a 200 only when the request carried no Range. Run with PHP's
// own web server where the php command line is installed (skipped
// otherwise), against a stand-in for Node. Every value is invented.
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { request as httpRequest, type IncomingHttpHeaders } from "node:http";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const INDEX = fileURLToPath(new URL("../../../deploy/siteground/index.php", import.meta.url));

function hasPhp(): boolean {
  try {
    execFileSync("php", ["-v"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

async function freePort(): Promise<number> {
  return new Promise((resolve) => {
    const s = createServer();
    s.listen(0, "127.0.0.1", () => {
      const { port } = s.address() as AddressInfo;
      s.close(() => {
        resolve(port);
      });
    });
  });
}

let home: string;
let php: ChildProcess | undefined;
let port = 0;

function get(
  path: string,
  headers: Record<string, string> = {},
): Promise<{ status: number; headers: IncomingHttpHeaders; text: string }> {
  return new Promise((resolve, reject) => {
    const req = httpRequest({ host: "127.0.0.1", port, path, method: "GET", headers }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (c: Buffer) => chunks.push(c));
      res.on("end", () => {
        resolve({
          status: res.statusCode ?? 0,
          headers: res.headers,
          text: Buffer.concat(chunks).toString("utf8"),
        });
      });
    });
    req.on("error", reject);
    req.end();
  });
}

describe.skipIf(!hasPhp())("index.php leaves byte ranges to Oculus (S-352)", () => {
  beforeAll(async () => {
    home = mkdtempSync(join(tmpdir(), "oculus-php-ranges-"));
    const web = join(home, "www", "site", "public_html");
    mkdirSync(web, { recursive: true });
    writeFileSync(join(web, "index.php"), readFileSync(INDEX));
    const fakeNode = join(home, "fake-node.sh");
    // Answers by the path asked for: a recording's 206, a 200 that says it
    // takes ranges, and a plain 200.
    writeFileSync(
      fakeNode,
      [
        "#!/bin/sh",
        `r='${join(home, "request.json")}'`,
        'cat > "$r"',
        `if grep -qF '/partial' "$r"; then printf '{"status":206,"headers":{"content-type":"audio/mpeg","content-range":"bytes 0-3/10","accept-ranges":"bytes"},"body":"YWJjZA=="}'; exit 0; fi`,
        `if grep -qF '/takes-ranges' "$r"; then printf '{"status":200,"headers":{"content-type":"audio/mpeg","accept-ranges":"bytes"},"body":"YWJjZGVmZ2hpag=="}'; exit 0; fi`,
        `printf '{"status":200,"headers":{"content-type":"image/jpeg"},"body":"YWJjZGVmZ2hpag=="}'`,
        "",
      ].join("\n"),
    );
    chmodSync(fakeNode, 0o700);
    writeFileSync(
      join(home, "oculus.env"),
      `OCULUS_NODE_BIN='${fakeNode}'\nOCULUS_APP_DIR='${home}'\n`,
    );
    port = await freePort();
    php = spawn("php", ["-S", `127.0.0.1:${String(port)}`, "-t", web, join(web, "index.php")], {
      env: { PATH: process.env.PATH ?? "/usr/bin:/bin" },
      stdio: "ignore",
    });
    for (let i = 0; i < 100; i++) {
      try {
        await get("/");
        break;
      } catch {
        await new Promise((r) => setTimeout(r, 50));
      }
    }
  }, 20_000);

  afterAll(() => {
    php?.kill();
    rmSync(home, { recursive: true, force: true });
  });

  it("marks a whole answer to a request carrying Range as not to be cut", async () => {
    const got = await get("/records/x/files/y", { range: "bytes=0-3" });
    expect(got.status).toBe(200);
    expect(got.headers["accept-ranges"]).toBe("none");
    expect(got.text).toBe("abcdefghij");
  });

  it("marks every whole answer that doesn't take ranges so, Range or not", async () => {
    const got = await get("/records/x/files/y");
    expect(got.headers["accept-ranges"]).toBe("none");
  });

  it("replaces Oculus's bytes with none on a 200 to a Range it declined", async () => {
    const declined = await get("/takes-ranges", { range: "bytes=0-3" });
    expect(declined.status).toBe(200);
    expect(declined.headers["accept-ranges"]).toBe("none");
    // Without Range in the request, Oculus's own word stands.
    const plain = await get("/takes-ranges");
    expect(plain.headers["accept-ranges"]).toBe("bytes");
  });

  it("passes Oculus's own 206 as it is", async () => {
    const got = await get("/partial", { range: "bytes=0-3" });
    expect(got.status).toBe(206);
    expect(got.headers["content-range"]).toBe("bytes 0-3/10");
    expect(got.headers["accept-ranges"]).toBe("bytes");
    expect(got.text).toBe("abcd");
  });
});
