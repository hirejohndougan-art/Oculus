// deploy/siteground/index.php's PHP limits (T-111g, D-245): read with
// ini_get, passed to Oculus with the request, and a body over post_max_size
// answered 413 before Oculus is started. Run with the php command line where
// it is installed (skipped otherwise), against a stand-in for Node that
// keeps the request it was given. Every value is invented.
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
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

const home = mkdtempSync(join(tmpdir(), "oculus-php-"));
afterAll(() => {
  rmSync(home, { recursive: true, force: true });
});

/** Runs index.php as the web server would, with these ini settings and server variables. */
function run(
  ini: Record<string, string>,
  server: Record<string, string>,
  /** Variables whose bytes aren't UTF-8, as printf writes them. */
  bytes: Record<string, string> = {},
) {
  const web = join(home, "www", "site", "public_html");
  mkdirSync(web, { recursive: true });
  writeFileSync(join(web, "index.php"), readFileSync(INDEX));
  const kept = join(home, "request.json");
  rmSync(kept, { force: true });
  const fakeNode = join(home, "fake-node.sh");
  writeFileSync(
    fakeNode,
    `#!/bin/sh\ncat > '${kept}'\nprintf '{"status":200,"headers":{},"body":""}'\n`,
  );
  chmodSync(fakeNode, 0o700);
  writeFileSync(
    join(home, "oculus.env"),
    `OCULUS_NODE_BIN='${fakeNode}'\nOCULUS_APP_DIR='${home}'\n`,
  );
  const args = Object.entries(ini).flatMap(([k, v]) => ["-d", `${k}=${v}`]);
  const set = Object.entries(bytes).map(([k, v]) => `${k}="$(printf '${v}')"; export ${k}; `);
  const script = `${set.join("")}exec php "$@"`;
  const result = spawnSync("sh", ["-c", script, "sh", ...args, join(web, "index.php")], {
    env: {
      PATH: process.env.PATH ?? "/usr/bin:/bin",
      REQUEST_METHOD: "POST",
      REQUEST_URI: "/api/x",
      ...server,
    },
    encoding: "utf8",
  });
  let request: Record<string, unknown> | undefined;
  try {
    request = JSON.parse(readFileSync(kept, "utf8")) as Record<string, unknown>;
  } catch {
    request = undefined;
  }
  return { out: result.stdout, request };
}

describe.skipIf(!hasPhp())("index.php and PHP's limits (T-111g)", () => {
  it("passes PHP's limits with the request, read from the ini settings", () => {
    const { request } = run(
      {
        post_max_size: "64M",
        upload_max_filesize: "2M",
        memory_limit: "256M",
        max_execution_time: "120",
      },
      { CONTENT_LENGTH: "10" },
    );
    expect(request?.phpLimits).toEqual({
      postMaxBytes: 64 * 1024 * 1024,
      uploadMaxBytes: 2 * 1024 * 1024,
      memoryLimitBytes: 256 * 1024 * 1024,
      maxExecutionSeconds: 120,
      spoolsBodies: true,
    });
    const limits = phpLimitsFrom(request?.phpLimits);
    // Since S-199 index.php spools large bodies to a file, so memory_limit
    // no longer caps uploads: post_max_size alone (D-282).
    expect(phpUploadBytes(limits)).toBe(64 * 1024 * 1024);
    // An index.php from before S-199 (no spoolsBodies): the smaller of
    // post_max_size and a quarter of what memory_limit leaves.
    expect(phpUploadBytes({ ...limits, spoolsBodies: false })).toBe(
      Math.floor((248 * 1024 * 1024) / 4),
    );
  });

  it("hands on a request whose headers or address aren't UTF-8 (S-1556)", () => {
    const { request } = run(
      {},
      { REQUEST_METHOD: "GET" },
      {
        REQUEST_URI: "/archives/caf\\351",
        HTTP_USER_AGENT: "Invented\\351 Browser",
        HTTP_COOKIE: "other=\\377; __Host-oculus_session=abc",
      },
    );
    expect(request?.method).toBe("GET");
    expect(request?.url).toBe("/archives/caf\ufffd");
    const headers = request?.headers as Record<string, string>;
    expect(headers["user-agent"]).toBe("Invented\ufffd Browser");
    expect(headers.cookie).toBe("other=\ufffd; __Host-oculus_session=abc");
  });

  it("reads no limit as none, and shorthand in G and K", () => {
    const { request } = run(
      { post_max_size: "1G", upload_max_filesize: "512K", memory_limit: "-1" },
      {},
    );
    expect(request?.phpLimits).toMatchObject({
      postMaxBytes: 1024 ** 3,
      uploadMaxBytes: 512 * 1024,
      memoryLimitBytes: -1,
    });
    expect(phpUploadBytes(phpLimitsFrom(request?.phpLimits))).toBe(1024 ** 3);
  });

  it("answers 413 for a body over post_max_size, never starting Oculus", () => {
    const { out, request } = run(
      { post_max_size: "1M", memory_limit: "128M" },
      { CONTENT_LENGTH: String(1024 * 1024 + 1) },
    );
    expect(out).toBe('{"error":"payload_too_large"}');
    expect(request).toBeUndefined();
  });
});

describe("PHP's limits as Oculus reads them (T-111g)", () => {
  it("keeps only whole numbers in range", () => {
    expect(phpLimitsFrom(undefined)).toBeUndefined();
    expect(phpLimitsFrom([])).toBeUndefined();
    expect(phpLimitsFrom({ postMaxBytes: "64M", memoryLimitBytes: 1.5 })).toBeUndefined();
    expect(phpLimitsFrom({ postMaxBytes: -5, memoryLimitBytes: -1 })).toEqual({
      memoryLimitBytes: -1,
    });
    expect(phpLimitsFrom({ postMaxBytes: 2 ** 60 })).toBeUndefined();
    // Spooling is said only with true (S-199).
    expect(phpLimitsFrom({ spoolsBodies: true })).toEqual({ spoolsBodies: true });
    expect(phpLimitsFrom({ spoolsBodies: "true", postMaxBytes: 5 })).toEqual({ postMaxBytes: 5 });
    expect(phpLimitsFrom({ spoolsBodies: 1 })).toBeUndefined();
  });

  it("leaves memory_limit out of the cap when index.php spools bodies (S-199)", () => {
    const MIB = 1024 * 1024;
    expect(phpUploadBytes({ postMaxBytes: 256 * MIB, memoryLimitBytes: 128 * MIB })).toBe(30 * MIB);
    expect(
      phpUploadBytes({ postMaxBytes: 256 * MIB, memoryLimitBytes: 128 * MIB, spoolsBodies: true }),
    ).toBe(256 * MIB);
    expect(phpUploadBytes({ memoryLimitBytes: 128 * MIB, spoolsBodies: true })).toBeUndefined();
  });

  it("takes the smaller of post_max_size and memory, never below 1, none when neither applies", () => {
    expect(phpUploadBytes(undefined)).toBeUndefined();
    expect(phpUploadBytes({ postMaxBytes: 0, memoryLimitBytes: -1 })).toBeUndefined();
    expect(phpUploadBytes({ uploadMaxBytes: 1024, maxExecutionSeconds: 30 })).toBeUndefined();
    expect(phpUploadBytes({ postMaxBytes: 8 * 1024 * 1024 })).toBe(8 * 1024 * 1024);
    expect(phpUploadBytes({ postMaxBytes: 0, memoryLimitBytes: 40 * 1024 * 1024 })).toBe(
      8 * 1024 * 1024,
    );
    expect(phpUploadBytes({ memoryLimitBytes: 1024 })).toBe(1);
  });
});

describe("the files cap under PHP's limits (T-111g)", () => {
  it("takes the smaller of Oculus's own cap and the host's, never a larger one", async () => {
    const { fileStoreFromEnv } = await import("./admin-server.js");
    const dir = mkdtempSync(join(tmpdir(), "oculus-php-files-"));
    try {
      const own = await fileStoreFromEnv({ OCULUS_FILES_DIR: dir, OCULUS_FILE_MAX_MIB: "100" });
      expect(own.maxFileBytes).toBe(100 * 1024 * 1024);
      const host = await fileStoreFromEnv(
        { OCULUS_FILES_DIR: dir, OCULUS_FILE_MAX_MIB: "100" },
        8 * 1024 * 1024,
      );
      expect(host.maxFileBytes).toBe(8 * 1024 * 1024);
      const larger = await fileStoreFromEnv(
        { OCULUS_FILES_DIR: dir, OCULUS_FILE_MAX_MIB: "100" },
        900 * 1024 * 1024,
      );
      expect(larger.maxFileBytes).toBe(100 * 1024 * 1024);
      // No cap of its own: the file store's default, still lowered by the host's.
      const fallback = await fileStoreFromEnv({ OCULUS_FILES_DIR: dir }, 3 * 1024 * 1024);
      expect(fallback.maxFileBytes).toBe(3 * 1024 * 1024);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
