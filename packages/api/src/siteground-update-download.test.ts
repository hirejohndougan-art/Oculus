// deploy/siteground/update.sh using a build made once elsewhere (S-188c,
// D-309), run for real against local git copies, with the archives served
// from a folder (file://). A good archive is unpacked instead of building
// here; a wrong checksum, an entry outside the build's folders, a link, or an
// archive for another commit is refused and the copy is built here as before;
// a cron run waits a while for an archive not yet published, and a person's run waits a few minutes, then installs the newest published earlier build. Skipped where
// bash, git, curl, tar or sha256sum is missing. Every value is invented.
import { execFileSync, spawn, spawnSync } from "node:child_process";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readlinkSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const UPDATE = fileURLToPath(new URL("../../../deploy/siteground/update.sh", import.meta.url));

function has(command: string, arg = "--version"): boolean {
  try {
    execFileSync(command, [arg], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

let home: string;
let origin: string;
let builds: string;
let next = "";

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.org", ...args], {
    cwd,
    encoding: "utf8",
  }).trim();

function commit(files: Record<string, string>, message: string): string {
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(join(origin, name, ".."), { recursive: true });
    writeFileSync(join(origin, name), text);
  }
  git(origin, "add", "-A");
  git(origin, "commit", "-q", "-m", message);
  return git(origin, "rev-parse", "HEAD");
}

/** Makes the archive for `forCommit` as the workflow does, with `extra` files or links in it. */
function publish(
  forCommit: string,
  options: { claims?: string; extra?: (dir: string) => string[]; badSum?: boolean } = {},
): void {
  const stage = mkdtempSync(join(home, "stage-"));
  writeFileSync(
    join(stage, "oculus-build.json"),
    `{"version":1,"commit":"${options.claims ?? forCommit}"}\n`,
  );
  for (const [path, text] of Object.entries({
    "packages/api/dist/cgi.js": "// downloaded\n",
    "packages/api/dist/with-env.js": "",
    "packages/admin/dist/index.html": "<html>downloaded</html>",
    "node_modules/invented-dep/index.js": "module.exports = 1;\n",
    "node_modules/typescript/bin/tsc": "#!/usr/bin/env node\n",
  })) {
    mkdirSync(join(stage, path, ".."), { recursive: true });
    writeFileSync(join(stage, path), text);
  }
  const extra = options.extra?.(stage) ?? [];
  const name = `oculus-build-${forCommit}.tar.gz`;
  execFileSync("tar", [
    "-czf",
    join(builds, name),
    "-C",
    stage,
    "oculus-build.json",
    "node_modules",
    "packages/api/dist",
    "packages/admin/dist",
    ...extra,
  ]);
  const sum = options.badSum
    ? "0".repeat(64)
    : execFileSync("sha256sum", [join(builds, name)], { encoding: "utf8" }).slice(0, 64);
  writeFileSync(join(builds, `${name}.sha256`), `${sum}  ${name}\n`);
}

/** A run: cron's (`--when-due`, which waits for a published build) or a person's (none). */
function runUpdate(env: Record<string, string> = {}, args: string[] = []) {
  return spawnSync("bash", [UPDATE, ...args], {
    env: {
      PATH: process.env.PATH ?? "/usr/bin:/bin",
      HOME: home,
      OCULUS_NODE_BIN: process.execPath,
      OCULUS_ENV_FILE: join(home, "missing.env"),
      OCULUS_BUILD_DOWNLOAD: `file://${builds}`,
      OCULUS_UPDATE_BUILD: `touch ${JSON.stringify(join(home, "built-here"))} && mkdir -p packages/api/dist packages/admin/dist && echo '// built here' > packages/api/dist/cgi.js && echo '<html></html>' > packages/admin/dist/index.html`,
      ...env,
    },
    encoding: "utf8",
  });
}

const running = () => readlinkSync(join(home, "oculus-app"));
const log = () => readFileSync(join(home, "oculus-update.log"), "utf8");
const builtHere = () => existsSync(join(home, "built-here"));

describe.skipIf(!has("git") || !has("bash") || !has("curl") || !has("sha256sum") || !has("tar"))(
  "update.sh downloads a build made once (S-188c)",
  () => {
    beforeEach(() => {
      home = mkdtempSync(join(tmpdir(), "oculus-update-download-"));
      origin = join(home, "origin");
      builds = join(home, "builds");
      mkdirSync(origin);
      mkdirSync(builds);
      git(origin, "init", "-q", "-b", "main");
      commit(
        {
          "deploy/siteground/index.php": "<?php // Oculus\n",
          "packages/api/package.json": '{ "name": "@oculus/api" }\n',
          "packages/admin/package.json": '{ "name": "@oculus/admin" }\n',
        },
        "one",
      );
      git(home, "clone", "-q", origin, join(home, "oculus-src"));
      git(home, "clone", "-q", origin, join(home, "oculus-b"));
      symlinkSync(join(home, "oculus-src"), join(home, "oculus-app"));
      next = commit({ "packages/api/src/new.ts": "export {};\n" }, "two");
    });

    afterEach(() => {
      rmSync(home, { recursive: true, force: true });
    });

    it("unpacks a good archive instead of building, and makes the links it leaves out", () => {
      publish(next);
      const r = runUpdate();
      expect(r.status).toBe(0);
      expect(running()).toBe(join(home, "oculus-b"));
      expect(builtHere(), log()).toBe(false);
      const copy = join(home, "oculus-b");
      expect(readFileSync(join(copy, "packages/api/dist/cgi.js"), "utf8")).toBe("// downloaded\n");
      expect(readlinkSync(join(copy, "node_modules/@oculus/api"))).toBe("../../packages/api");
      expect(lstatSync(join(copy, "node_modules/.bin/tsc")).isSymbolicLink()).toBe(true);
      expect(log()).toContain("downloaded");
      expect(existsSync(join(home, ".oculus-build-download"))).toBe(false);
    });

    const refused: [string, Parameters<typeof publish>[1]][] = [
      ["a wrong checksum", { badSum: true }],
      ["another commit's build", { claims: "b".repeat(40) }],
      [
        "a file outside the build's folders",
        {
          extra: (dir) => {
            mkdirSync(join(dir, "deploy"));
            writeFileSync(join(dir, "deploy/evil.sh"), "echo invented\n");
            return ["deploy/evil.sh"];
          },
        },
      ],
      [
        "a link",
        {
          extra: (dir) => {
            symlinkSync("/etc", join(dir, "node_modules/escape"));
            return [];
          },
        },
      ],
    ];
    for (const [what, options] of refused) {
      it(`refuses ${what}, waits, then builds here instead`, () => {
        publish(next, options);
        const first = runUpdate({ OCULUS_BUILD_WAIT_MINUTES: "30" }, ["--when-due"]);
        expect(first.status).toBe(0);
        expect(builtHere()).toBe(false);
        expect(running()).toBe(join(home, "oculus-src"));
        const r = runUpdate({ OCULUS_BUILD_WAIT_MINUTES: "0" });
        expect(r.status).toBe(0);
        expect(builtHere()).toBe(true);
        expect(running()).toBe(join(home, "oculus-b"));
        expect(readFileSync(join(home, "oculus-b/packages/api/dist/cgi.js"), "utf8")).toBe(
          "// built here\n",
        );
        expect(existsSync(join(home, "oculus-b/deploy/evil.sh"))).toBe(false);
        expect(existsSync(join(home, "oculus-b/node_modules/escape"))).toBe(false);
        expect(log()).toMatch(/refused/);
      });
    }

    it("cron waits for an archive not published yet, then builds here once the wait is over", () => {
      const r = runUpdate({}, ["--when-due"]);
      expect(r.status).toBe(0);
      expect(running()).toBe(join(home, "oculus-src"));
      expect(builtHere()).toBe(false);
      expect(log()).toContain("isn't published yet");
      // The tab says so (and the wait counts from when this server first saw it).
      const status = JSON.parse(readFileSync(join(home, "oculus-update-status.json"), "utf8")) as {
        state: string;
        latest: string;
      };
      expect(status).toMatchObject({ state: "waiting_for_build", latest: next });
      expect(readFileSync(join(home, ".oculus-build-wait"), "utf8")).toMatch(
        new RegExp(`^${next} \\d+\n$`),
      );
      // Cron's next run is due (as "Check for updates now" makes it).
      writeFileSync(join(home, "oculus-update-request"), "");
      const later = runUpdate({ OCULUS_BUILD_WAIT_MINUTES: "0" }, ["--when-due"]);
      expect(later.status).toBe(0);
      expect(builtHere()).toBe(true);
      expect(running()).toBe(join(home, "oculus-b"));
    });

    it("a person's run waits for the published build, saying so, then installs it (S-347)", async () => {
      const run = new Promise<ReturnType<typeof runUpdate>>((resolve) => {
        const child = spawn("bash", [UPDATE], {
          env: {
            PATH: process.env.PATH ?? "/usr/bin:/bin",
            HOME: home,
            OCULUS_NODE_BIN: process.execPath,
            OCULUS_ENV_FILE: join(home, "missing.env"),
            OCULUS_BUILD_DOWNLOAD: `file://${builds}`,
            OCULUS_PERSON_BUILD_WAIT_SECONDS: "60",
            OCULUS_PERSON_BUILD_POLL_SECONDS: "1",
            OCULUS_UPDATE_BUILD: `touch ${JSON.stringify(join(home, "built-here"))}`,
          },
        });
        let stdout = "";
        child.stdout.on("data", (d: Buffer) => (stdout += d.toString()));
        child.on("close", (status) => {
          resolve({ status, stdout } as unknown as ReturnType<typeof runUpdate>);
        });
      });
      await new Promise((r) => setTimeout(r, 2500));
      publish(next);
      const r = await run;
      expect(r.status).toBe(0);
      expect(r.stdout).toContain("waiting up to");
      expect(builtHere(), log()).toBe(false);
      expect(running()).toBe(join(home, "oculus-b"));
      expect(readFileSync(join(home, "oculus-b/packages/api/dist/cgi.js"), "utf8")).toBe(
        "// downloaded\n",
      );
    }, 30_000);

    it("a person's run installs the newest published earlier build when the tip's never comes (S-347)", () => {
      const middle = next;
      publish(middle);
      const tip = commit({ "packages/api/src/newer.ts": "export {};\n" }, "three");
      const r = runUpdate({ OCULUS_PERSON_BUILD_WAIT_SECONDS: "0" });
      expect(r.status).toBe(0);
      expect(builtHere(), log()).toBe(false);
      expect(r.stdout).toContain("the newest that is, is installed instead");
      expect(running()).toBe(join(home, "oculus-b"));
      expect(git(join(home, "oculus-b"), "rev-parse", "HEAD")).toBe(middle);
      expect(git(join(home, "oculus-b"), "rev-parse", "HEAD")).not.toBe(tip);
    });

    it("a person's run builds here as the last fallback when no build is published (S-347)", () => {
      const r = runUpdate({ OCULUS_PERSON_BUILD_WAIT_SECONDS: "0" });
      expect(r.status).toBe(0);
      expect(builtHere()).toBe(true);
      expect(running()).toBe(join(home, "oculus-b"));
      expect(r.stdout).toContain("no earlier one can be installed instead; building it here now");
      const status = JSON.parse(readFileSync(join(home, "oculus-update-status.json"), "utf8")) as {
        state: string;
      };
      expect(status.state).toBe("updated");
    });

    it("builds here when downloads are off", () => {
      publish(next);
      const r = runUpdate({ OCULUS_BUILD_DOWNLOAD: "off" });
      expect(r.status).toBe(0);
      expect(builtHere()).toBe(true);
    });
  },
);
