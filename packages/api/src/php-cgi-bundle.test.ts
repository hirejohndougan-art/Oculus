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

  it("stays with one version when an update switches during the request (S-3371)", () => {
    const root = mkdtempSync(join(home, "switch-"));
    for (const slot of ["a", "b"]) {
      mkdirSync(join(root, slot, "packages", "api", "dist"), { recursive: true });
      writeFileSync(join(root, slot, "packages", "api", "dist", "cgi.js"), `// ${slot}\n`);
    }
    const link = join(root, "app");
    symlinkSync(join(root, "a"), link);
    const web = join(root, "www", "site", "public_html");
    mkdirSync(web, { recursive: true });
    writeFileSync(join(web, "index.php"), readFileSync(INDEX));
    const fakeNode = join(root, "fake-node.sh");
    // The switch lands as Node starts; the script it was given is read after it.
    writeFileSync(
      fakeNode,
      `#!/bin/sh\nfor a in "$@"; do script="$a"; done\ncat > /dev/null\nln -sfn '${join(root, "b")}' '${link}'\ncat "$script" > '${join(root, "ran.txt")}'\nprintf '{"status":200,"headers":{},"body":""}'\n`,
    );
    chmodSync(fakeNode, 0o700);
    writeFileSync(
      join(root, "oculus.env"),
      `OCULUS_NODE_BIN='${fakeNode}'\nOCULUS_APP_DIR='${link}'\n`,
    );
    const env = {
      PATH: process.env.PATH ?? "/usr/bin:/bin",
      HOME: root,
      REQUEST_METHOD: "GET",
      REQUEST_URI: "/",
    };
    spawnSync("php", [join(web, "index.php")], { env });
    expect(readFileSync(join(root, "ran.txt"), "utf8")).toBe("// a\n");
    // The next request gets the new one.
    spawnSync("php", [join(web, "index.php")], { env });
    expect(readFileSync(join(root, "ran.txt"), "utf8")).toBe("// b\n");
  });

  it("never starts a bundle that is a link", () => {
    expect(started({ bundle: "link" })).toBe("/packages/api/dist/cgi.js");
  });

  it("starts cgi.js when oculus.env says OCULUS_CGI_BUNDLE=off", () => {
    expect(started({ bundle: "newer", envLine: "OCULUS_CGI_BUNDLE='off'" })).toBe(
      "/packages/api/dist/cgi.js",
    );
  });

  describe("when the bundle dies without an answer (S-560)", () => {
    /**
     * Runs index.php `times` times against a stand-in for Node that dies
     * (aborts, status 134, nothing written) when asked to run the bundle and
     * answers when asked to run cgi.js, keeping each start's script and
     * request. `bundleLeft` is how the bundle sits at each start.
     */
    function twice(times: number, method = "GET", { heavy = false } = {}) {
      const app = mkdtempSync(join(home, "dies-"));
      const dist = join(app, "packages", "api", "dist");
      mkdirSync(dist, { recursive: true });
      writeFileSync(join(dist, "cgi.js"), "// plain\n");
      utimesSync(
        join(dist, "cgi.js"),
        new Date("2026-12-14T08:00:00Z"),
        new Date("2026-12-14T08:00:00Z"),
      );
      writeFileSync(join(dist, "cgi.bundle.js"), "// bundle\n");
      utimesSync(
        join(dist, "cgi.bundle.js"),
        new Date("2026-12-14T08:05:00Z"),
        new Date("2026-12-14T08:05:00Z"),
      );
      const web = join(app, "www", "site", "public_html");
      mkdirSync(web, { recursive: true });
      writeFileSync(join(web, "index.php"), readFileSync(INDEX));
      const starts = join(app, "starts.txt");
      const fakeNode = join(app, "fake-node.sh");
      writeFileSync(
        fakeNode,
        [
          "#!/bin/sh",
          'script=""; for a in "$@"; do script="$a"; done',
          "req=$(cat)",
          `printf '%s %s\\n' "$script" "$req" >> '${starts}'`,
          // A heavy request (its address says so) kills whichever answers it.
          'case "$req" in *heavy*) kill -ABRT $$ ;; esac',
          heavy ? "" : 'case "$script" in *cgi.bundle.js) kill -ABRT $$ ;; esac',
          `printf '{"status":200,"headers":{},"body":""}'`,
          "",
        ].join("\n"),
      );
      chmodSync(fakeNode, 0o700);
      writeFileSync(
        join(app, "oculus.env"),
        `OCULUS_NODE_BIN='${fakeNode}'\nOCULUS_APP_DIR='${app}'\n`,
      );
      const results = [];
      for (let i = 0; i < times; i += 1) {
        results.push(
          spawnSync("php", [join(web, "index.php")], {
            env: {
              PATH: process.env.PATH ?? "/usr/bin:/bin",
              HOME: app,
              REQUEST_METHOD: i === 0 ? method : "GET",
              REQUEST_URI: heavy && i === 0 ? "/heavy" : "/",
            },
            encoding: "utf8",
          }),
        );
      }
      const lines = readFileSync(starts, "utf8").trim().split("\n");
      return { app, results, lines, log: readFileSync(join(app, "oculus-cgi.log"), "utf8") };
    }

    it("answers the same request again with cgi.js, tells it, and notes it in the log", () => {
      const run = twice(1);
      expect(run.results[0]?.status).toBe(0);
      expect(run.lines).toHaveLength(2);
      expect(run.lines[0]).toContain("/packages/api/dist/cgi.bundle.js ");
      expect(run.lines[1]).toContain("/packages/api/dist/cgi.js ");
      expect(run.lines[0]).not.toContain("bundleFailed");
      expect(run.lines[1]).toMatch(/"bundleFailed":\d+/);
      expect(run.log).toContain("the bundle gave no answer");
      expect(run.log).not.toContain("Oculus gave no answer");
    });

    it("never runs a request that may write twice: a POST is refused, the bundle still turned off", () => {
      const run = twice(2, "POST");
      expect(run.results[0]?.stdout).toContain("Oculus could not finish that");
      // The POST ran once, in the bundle; the next request went to cgi.js.
      expect(run.lines.map((l) => l.split(" ")[0]?.slice(run.app.length))).toEqual([
        "/packages/api/dist/cgi.bundle.js",
        "/packages/api/dist/cgi.js",
      ]);
      expect(run.lines[0]).toContain('"method":"POST"');
      expect(run.lines[1]).toContain('"method":"GET"');
      expect(run.log).toContain("the bundle gave no answer");
    });

    it("keeps the bundle on when cgi.js dies of the same request (S-1429)", () => {
      const run = twice(2, "GET", { heavy: true });
      expect(run.results[0]?.stdout).toContain("Oculus gave no answer.");
      expect(run.lines.map((l) => l.split(" ")[0]?.slice(run.app.length))).toEqual([
        "/packages/api/dist/cgi.bundle.js",
        "/packages/api/dist/cgi.js",
        "/packages/api/dist/cgi.bundle.js",
      ]);
      expect(run.log).toContain("the bundle stays on");
    });

    it("starts cgi.js straight away afterwards, until a newer bundle is built", () => {
      const run = twice(3);
      // First request: bundle then cgi.js; the next two: cgi.js only.
      expect(run.lines.map((l) => l.split(" ")[0]?.slice(run.app.length))).toEqual([
        "/packages/api/dist/cgi.bundle.js",
        "/packages/api/dist/cgi.js",
        "/packages/api/dist/cgi.js",
        "/packages/api/dist/cgi.js",
      ]);
      // A bundle built after the mark is tried again.
      const bundle = join(run.app, "packages", "api", "dist", "cgi.bundle.js");
      const later = new Date(Date.now() + 60_000);
      utimesSync(bundle, later, later);
      const again = spawnSync("php", [join(run.app, "www", "site", "public_html", "index.php")], {
        env: {
          PATH: process.env.PATH ?? "/usr/bin:/bin",
          HOME: run.app,
          REQUEST_METHOD: "GET",
          REQUEST_URI: "/",
        },
        encoding: "utf8",
      });
      expect(again.status).toBe(0);
      const lines = readFileSync(join(run.app, "starts.txt"), "utf8").trim().split("\n");
      expect(lines[4]).toContain("/packages/api/dist/cgi.bundle.js ");
    });
  });
});
