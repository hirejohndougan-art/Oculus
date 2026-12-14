// S-268 (D-495): which file index.php starts for a request: the one-file
// bundle when it is there and no older than cgi.js, cgi.js otherwise (none,
// older, a link, or OCULUS_CGI_BUNDLE=off). Run with the php command line
// where it is installed (skipped otherwise), against a stand-in for Node
// that keeps the arguments it was started with. Every value is invented.
import { execFileSync, spawnSync } from "node:child_process";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";

const INDEX = fileURLToPath(new URL("../../../deploy/siteground/index.php", import.meta.url));

function hasPhp(): boolean {
  try {
    execFileSync("php", ["-v"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

const home = mkdtempSync(join(tmpdir(), "oculus-php-bundle-"));
afterAll(() => {
  rmSync(home, { recursive: true, force: true });
});

interface Files {
  readonly plain?: boolean;
  readonly bundle?: "newer" | "older" | "link";
  readonly envLine?: string;
}

/** Runs index.php once with the given build files; returns the script Node was told to run. */
function started(files: Files): string {
  const app = mkdtempSync(join(home, "app-"));
  const dist = join(app, "packages", "api", "dist");
  mkdirSync(dist, { recursive: true });
  const base = new Date("2026-12-14T08:00:00Z");
  const later = new Date("2026-12-14T08:05:00Z");
  const earlier = new Date("2026-12-14T07:55:00Z");
  if (files.plain !== false) {
    writeFileSync(join(dist, "cgi.js"), "// plain\n");
    utimesSync(join(dist, "cgi.js"), base, base);
  }
  if (files.bundle === "link") {
    writeFileSync(join(app, "elsewhere.js"), "// bundle\n");
    symlinkSync(join(app, "elsewhere.js"), join(dist, "cgi.bundle.js"));
  } else if (files.bundle !== undefined) {
    writeFileSync(join(dist, "cgi.bundle.js"), "// bundle\n");
    const when = files.bundle === "newer" ? later : earlier;
    utimesSync(join(dist, "cgi.bundle.js"), when, when);
  }
  const web = join(app, "www", "site", "public_html");
  mkdirSync(web, { recursive: true });
  writeFileSync(join(web, "index.php"), readFileSync(INDEX));
  const kept = join(app, "args.txt");
  const fakeNode = join(app, "fake-node.sh");
  writeFileSync(
    fakeNode,
    `#!/bin/sh\nfor a in "$@"; do echo "$a"; done > '${kept}'\ncat > /dev/null\nprintf '{"status":200,"headers":{},"body":""}'\n`,
  );
  chmodSync(fakeNode, 0o700);
  writeFileSync(
    join(app, "oculus.env"),
    `OCULUS_NODE_BIN='${fakeNode}'\nOCULUS_APP_DIR='${app}'\n${files.envLine ?? ""}\n`,
  );
  const result = spawnSync("php", [join(web, "index.php")], {
    env: {
      PATH: process.env.PATH ?? "/usr/bin:/bin",
      HOME: app,
      REQUEST_METHOD: "GET",
      REQUEST_URI: "/",
    },
    encoding: "utf8",
  });
  expect(result.status).toBe(0);
  const args = readFileSync(kept, "utf8").trim().split("\n");
  return (args.at(-1) ?? "").slice(app.length);
}

describe.skipIf(!hasPhp())("index.php and the one-file build (S-268)", () => {
  it("starts the bundle when it is there and no older than cgi.js", () => {
    expect(started({ bundle: "newer" })).toBe("/packages/api/dist/cgi.bundle.js");
  });

  it("starts cgi.js when there is no bundle", () => {
    expect(started({})).toBe("/packages/api/dist/cgi.js");
  });

  it("starts cgi.js when the bundle is older (an older build left behind)", () => {
    expect(started({ bundle: "older" })).toBe("/packages/api/dist/cgi.js");
  });

  it("never starts a bundle that is a link", () => {
    expect(started({ bundle: "link" })).toBe("/packages/api/dist/cgi.js");
  });

  it("starts cgi.js when oculus.env says OCULUS_CGI_BUNDLE=off", () => {
    expect(started({ bundle: "newer", envLine: "OCULUS_CGI_BUNDLE='off'" })).toBe(
      "/packages/api/dist/cgi.js",
    );
  });
});
