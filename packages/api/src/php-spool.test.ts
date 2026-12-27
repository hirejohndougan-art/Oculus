// deploy/siteground/index.php spooling large bodies (S-199, D-282): a body
// over 256 KiB is copied to a private file in the body folder and only its
// path is passed to Oculus; smaller ones stay inline; the file is gone when
// the request ends; PHP's limits say memory_limit no longer caps uploads;
// post_max_size is still answered 413. Run with PHP's own web server where
// the php command line is installed (skipped otherwise), against a stand-in
// for Node that keeps what it was given. Every value is invented.
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { request as httpRequest } from "node:http";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { phpLimitsFrom, phpUploadBytes } from "./php-limits.js";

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
let web: string;
let php: ChildProcess | undefined;
let port = 0;
const kept = () => join(home, "kept");

function post(
  body: Buffer,
  type = "application/pdf",
  path = "/api/files",
): Promise<{ status: number; text: string }> {
  return new Promise((resolve, reject) => {
    const req = httpRequest(
      {
        host: "127.0.0.1",
        port,
        method: "POST",
        path,
        headers: { "content-type": type, "content-length": String(body.length) },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("end", () => {
          resolve({ status: res.statusCode ?? 0, text: Buffer.concat(chunks).toString("utf8") });
        });
      },
    );
    req.on("error", reject);
    req.end(body);
  });
}

describe.skipIf(!hasPhp())("index.php spools large bodies (S-199)", () => {
  beforeAll(async () => {
    home = mkdtempSync(join(tmpdir(), "oculus-php-spool-"));
    web = join(home, "www", "site", "public_html");
    mkdirSync(web, { recursive: true });
    writeFileSync(join(web, "index.php"), readFileSync(INDEX));
    mkdirSync(kept());
    const fakeNode = join(home, "fake-node.sh");
    // Keeps the request, and while the request is still running, the body
    // file's bytes and the modes of the file and its folder.
    writeFileSync(
      fakeNode,
      [
        "#!/bin/sh",
        `k='${kept()}'`,
        'cat > "$k/request.json"',
        `f=$(sed -n 's/.*"bodyFile":"\\([^"]*\\)".*/\\1/p' "$k/request.json" | sed 's#\\\\/#/#g')`,
        'if [ -n "$f" ]; then cp "$f" "$k/body"; stat -c %a "$f" > "$k/file-mode"; stat -c %a "$(dirname "$f")" > "$k/dir-mode"; fi',
        // An answer in a file (S-199): written where Oculus would, or elsewhere.
        `d='${join(home, ".oculus-bodies")}'`,
        `a="$d/body-${"9".repeat(32)}.tmp"`,
        `o='${join(home, `body-${"8".repeat(32)}.tmp`)}'`,
        `if grep -qF 'answer-file' "$k/request.json"; then mkdir -p -m 700 "$d"; head -c 600000 /dev/zero | tr '\\000' q > "$a"; chmod 600 "$a"; printf '{"status":200,"headers":{"content-type":"application/pdf"},"body":"","bodyFile":"%s"}' "$a"; exit 0; fi`,
        `if grep -qF 'answer-outside' "$k/request.json"; then printf 'secret' > "$o"; printf '{"status":200,"headers":{},"body":"","bodyFile":"%s"}' "$o"; exit 0; fi`,
        `printf '{"status":200,"headers":{"content-type":"text/plain"},"body":"b2s="}'`,
        "",
      ].join("\n"),
    );
    chmodSync(fakeNode, 0o700);
    writeFileSync(
      join(home, "oculus.env"),
      `OCULUS_NODE_BIN='${fakeNode}'\nOCULUS_APP_DIR='${home}'\n`,
    );
    port = await freePort();
    php = spawn(
      "php",
      [
        "-d",
        "post_max_size=8M",
        "-d",
        "memory_limit=16M",
        "-S",
        `127.0.0.1:${String(port)}`,
        "-t",
        web,
        join(web, "index.php"),
      ],
      { env: { PATH: process.env.PATH ?? "/usr/bin:/bin" }, stdio: "ignore" },
    );
    for (let i = 0; i < 100; i++) {
      try {
        await post(Buffer.from("x"));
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

  const request = () =>
    JSON.parse(readFileSync(join(kept(), "request.json"), "utf8")) as Record<string, unknown>;
  const clearKept = () => {
    for (const name of readdirSync(kept())) rmSync(join(kept(), name));
  };

  it("keeps a small body inline", async () => {
    clearKept();
    const body = Buffer.alloc(256 * 1024, 0x41);
    expect((await post(body)).text).toBe("ok");
    const r = request();
    expect(r.bodyFile).toBeNull();
    expect(Buffer.from(String(r.body), "base64").equals(body)).toBe(true);
    expect(existsSync(join(kept(), "body"))).toBe(false);
  });

  it("spools a larger body to a private file in the body folder, deleted after", async () => {
    clearKept();
    // Larger than PHP's whole memory_limit (16M) would allow four times over.
    const body = Buffer.alloc(7 * 1024 * 1024 + 3);
    for (let i = 0; i < body.length; i++) body[i] = (i * 7) & 0xff;
    expect((await post(body)).text).toBe("ok");
    const r = request();
    expect(r.body).toBe("");
    const dir = join(home, ".oculus-bodies");
    expect(String(r.bodyFile)).toMatch(
      new RegExp(`^${dir.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}/body-[0-9a-f]{32}\\.tmp$`),
    );
    expect(readFileSync(join(kept(), "body")).equals(body)).toBe(true);
    expect(readFileSync(join(kept(), "file-mode"), "utf8").trim()).toBe("600");
    expect(readFileSync(join(kept(), "dir-mode"), "utf8").trim()).toBe("700");
    // Deleted when the request ended.
    expect(readdirSync(dir)).toEqual([]);
    // Only post_max_size limits uploads now.
    const limits = phpLimitsFrom(r.phpLimits);
    expect(limits).toMatchObject({ spoolsBodies: true, memoryLimitBytes: 16 * 1024 * 1024 });
    expect(phpUploadBytes(limits)).toBe(8 * 1024 * 1024);
  }, 20_000);

  it("sends a large answer from Oculus's file a piece at a time, then deletes it", async () => {
    clearKept();
    const got = await post(Buffer.from("x"), "application/json", "/answer-file");
    expect(got.status).toBe(200);
    expect(got.text).toBe("q".repeat(600000));
    expect(request().answerToFile).toBe(join(home, ".oculus-bodies"));
    // Deleted once the last piece is sent, so the answer can get here a moment before.
    await expect.poll(() => readdirSync(join(home, ".oculus-bodies"))).toEqual([]);
  }, 20_000);

  it("sends a file answer through PHP's own compression when that is on", async () => {
    // A second PHP server with zlib.output_compression on.
    const zport = await freePort();
    const z = spawn(
      "php",
      [
        "-d",
        "zlib.output_compression=4096",
        "-S",
        `127.0.0.1:${String(zport)}`,
        "-t",
        web,
        join(web, "index.php"),
      ],
      { env: { PATH: process.env.PATH ?? "/usr/bin:/bin" }, stdio: "ignore" },
    );
    try {
      let text = "";
      for (let i = 0; i < 100 && text === ""; i++) {
        text = await new Promise<string>((resolve) => {
          const req = httpRequest(
            {
              host: "127.0.0.1",
              port: zport,
              method: "POST",
              path: "/answer-file",
              headers: { "content-type": "application/json", "accept-encoding": "gzip" },
            },
            (res) => {
              const chunks: Buffer[] = [];
              res.on("data", (c: Buffer) => chunks.push(c));
              res.on("end", () => {
                const raw = Buffer.concat(chunks);
                resolve(
                  res.headers["content-encoding"] === "gzip"
                    ? gunzipSync(raw).toString()
                    : raw.toString(),
                );
              });
            },
          );
          req.on("error", () => {
            setTimeout(() => {
              resolve("");
            }, 50);
          });
          req.end("x");
        });
      }
      expect(text).toBe("q".repeat(600000));
    } finally {
      z.kill();
    }
  }, 20_000);

  it("never sends a file outside the body folder as an answer", async () => {
    clearKept();
    const got = await post(Buffer.from("x"), "application/json", "/answer-outside");
    expect(got.status).toBe(502);
    expect(got.text).not.toContain("secret");
    expect(existsSync(join(home, `body-${"8".repeat(32)}.tmp`))).toBe(true);
  }, 20_000);

  it("still answers 413 for a body over post_max_size, never starting Oculus", async () => {
    clearKept();
    const got = await post(Buffer.alloc(8 * 1024 * 1024 + 1));
    expect(got).toEqual({ status: 413, text: '{"error":"payload_too_large"}' });
    expect(existsSync(join(kept(), "request.json"))).toBe(false);
  }, 20_000);

  it("answers 503 when the body can't be spooled, never starting Oculus", async () => {
    clearKept();
    const dir = join(home, ".oculus-bodies");
    rmSync(dir, { recursive: true, force: true });
    writeFileSync(dir, "not a folder");
    const got = await post(Buffer.alloc(300 * 1024));
    rmSync(dir);
    expect(got.status).toBe(503);
    expect(got.text).toMatch(/could not take this upload/);
    expect(existsSync(join(kept(), "request.json"))).toBe(false);
  }, 20_000);
});
