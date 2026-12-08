// deploy/siteground/update.sh installing a held database update asked for in
// the admin's Updates tab (T-126, D-308), run for real against local git
// copies, with stand-ins for the built tools. The stand-in for
// update-owner-handoff.js answers the request and the owner's settings as the
// real one does after the password arrived. Checked: the owner's settings
// reach every owner step through a pipe and never a file or the log; exactly
// the commit the person saw is installed; the backup comes first; on failure
// the site stays and the progress file names the backup. Skipped where bash
// or git is missing. Every value is invented.
import { execFileSync, spawnSync } from "node:child_process";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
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
import { dbUpdateProgressFrom } from "./update-owner-handoff.js";

const UPDATE = fileURLToPath(new URL("../../../deploy/siteground/update.sh", import.meta.url));

function has(command: string): boolean {
  try {
    execFileSync(command, ["--version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

/** The owner's password in these tests: it must never reach a file. */
const SECRET = "owner-secret-xyzzy";

// CommonJS stand-ins (the test copies have no package.json, so .js is CommonJS).
const WITH_ENV = `const fs = require("fs");
const { spawnSync } = require("child_process");
exports.parseEnvFile = (t) =>
  Object.fromEntries(t.split("\\n").filter((l) => l.includes("=")).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).replace(/^'(.*)'$/, "$1")]));
if (require.main === module) {
  const a = process.argv.slice(2);
  const env = { ...process.env, ...exports.parseEnvFile(fs.readFileSync(a[0] === "-" ? 0 : a[0], "utf8")) };
  const r = spawnSync(a[2], a.slice(3), { stdio: a[0] === "-" ? ["ignore", "inherit", "inherit"] : "inherit", env });
  process.exit(r.status === null ? 1 : r.status);
}
`;
const HANDOFF = `const fs = require("fs");
const home = process.env.HOME;
if (process.argv[2] === "request") {
  if (!fs.existsSync(home + "/fake-request")) process.exit(1);
  process.stdout.write(fs.readFileSync(home + "/fake-request", "utf8"));
  process.exit(0);
}
if (process.argv[2] === "receive") {
  if (!fs.existsSync(home + "/fake-owner-env")) { console.error("update: nobody sent the owner's password in time."); process.exit(1); }
  fs.rmSync(home + "/oculus-update-db-request", { force: true });
  process.stdout.write(fs.readFileSync(home + "/fake-owner-env", "utf8"));
  // The real one never leaves this behind; the stand-in removes its source.
  fs.rmSync(home + "/fake-owner-env");
  process.exit(0);
}
process.exit(2);
`;
const BACKUP_CLI = `const fs = require("fs");
if (process.env.FAKE_BACKUP !== "ok") { console.error("Backup refused (no_tools)."); process.exit(1); }
fs.writeFileSync(process.argv[3], "backup by " + process.env.OCULUS_OWNER_LABEL, { mode: 0o600, flag: "wx" });
`;
const MIGRATE_CLI = `if (process.env.FAKE_MIGRATE === "fail") { console.error("Migration failed: invented."); process.exit(1); }
require("fs").writeFileSync(process.env.HOME + "/migrated", process.env.OCULUS_OWNER_LABEL + " " + (process.env.OCULUS_DATABASE_URL === undefined ? "" : "with-url"));
console.log("Done: 1 applied");
`;
const GRANT_CLI = `require("fs").writeFileSync(process.env.HOME + "/granted", process.argv[2]);\n`;

let home: string;
let origin: string;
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

function runUpdate(args: string[], env: Record<string, string> = {}) {
  return spawnSync("bash", [UPDATE, ...args], {
    env: {
      PATH: process.env.PATH ?? "/usr/bin:/bin",
      HOME: home,
      OCULUS_NODE_BIN: process.execPath,
      OCULUS_ENV_FILE: join(home, "missing.env"),
      OCULUS_UPDATE_BUILD:
        "mkdir -p packages/api/dist packages/admin/dist && : > packages/api/dist/cgi.js && echo '<html></html>' > packages/admin/dist/index.html",
      ...env,
    },
    encoding: "utf8",
  });
}

const running = () => readlinkSync(join(home, "oculus-app"));
const head = (copy: string) => git(join(home, copy), "rev-parse", "HEAD");
const progress = () =>
  dbUpdateProgressFrom(
    JSON.parse(readFileSync(join(home, "oculus-update-db-progress.json"), "utf8")) as unknown,
  );

/** Every file under `root`, read whole, git's own folders skipped. */
function everyFileText(root: string): string {
  let text = "";
  for (const name of readdirSync(root)) {
    if (name === ".git" || name === "origin") continue;
    const path = join(root, name);
    const info = lstatSync(path);
    if (info.isDirectory()) text += everyFileText(path);
    else if (info.isFile()) text += readFileSync(path, "latin1");
  }
  return text;
}

let second = "";

describe.skipIf(!has("git") || !has("bash"))(
  "update.sh installs a database update asked for in the admin (T-126)",
  () => {
    beforeEach(() => {
      home = mkdtempSync(join(tmpdir(), "oculus-update-admin-"));
      origin = join(home, "origin");
      mkdirSync(origin);
      git(origin, "init", "-q", "-b", "main");
      commit(
        {
          "deploy/siteground/index.php": "<?php // Oculus\n",
          "packages/api/dist/with-env.js": WITH_ENV,
          "packages/api/dist/update-owner-handoff.js": HANDOFF,
          "packages/db/dist/backup-cli.js": BACKUP_CLI,
          "packages/db/dist/migrate-cli.js": MIGRATE_CLI,
          "packages/db/dist/grant-cli.js": GRANT_CLI,
          "packages/db/migrations/0001_first.sql": "-- first\n",
        },
        "one",
      );
      git(home, "clone", "-q", origin, join(home, "oculus-src"));
      git(home, "clone", "-q", origin, join(home, "oculus-b"));
      symlinkSync(join(home, "oculus-src"), join(home, "oculus-app"));
      // A database change arrives, then another after the person looked.
      second = commit({ "packages/db/migrations/0002_second.sql": "-- second\n" }, "two");
      commit({ "packages/db/migrations/0003_third.sql": "-- third\n" }, "three");
      // The request (the real one holds no password) and the settings the
      // stand-in answers once "the password arrived".
      writeFileSync(join(home, "oculus-update-db-request"), "{}\n");
      writeFileSync(join(home, "fake-request"), `${second} no\n`);
      writeFileSync(
        join(home, "fake-owner-env"),
        `OCULUS_DATABASE_URL='postgresql://oculus_owner:${SECRET}@localhost/oculus'\nOCULUS_WRITER_ROLE='oculus_writer'\nOCULUS_OWNER_LABEL='the-owner'\nOCULUS_UPDATE_COMMIT='${second}'\n`,
      );
    });

    afterEach(() => {
      rmSync(home, { recursive: true, force: true });
    });

    it("installs exactly the commit the person saw, owner steps fed through a pipe", () => {
      const r = runUpdate(["--when-due"], { FAKE_BACKUP: "ok" });
      expect(r.status).toBe(0);
      expect(running()).toBe(join(home, "oculus-b"));
      // Not the newer "three", which nobody was shown.
      expect(head("oculus-b")).toBe(second);
      expect(readFileSync(join(home, "migrated"), "utf8")).toBe("the-owner with-url");
      expect(readFileSync(join(home, "granted"), "utf8")).toBe("oculus_writer");
      const backups = readdirSync(join(home, "oculus-backups"));
      expect(backups).toHaveLength(1);
      expect(readFileSync(join(home, "oculus-backups", backups[0] ?? ""), "utf8")).toBe(
        "backup by the-owner",
      );
      const p = progress();
      expect(p).toMatchObject({ state: "updated", commit: second, kind: "database" });
      expect(p?.backup).toContain(backups[0]);
      // Each step with when it began (S-330), in order.
      expect(p?.steps.map((s) => s.step)).toEqual([
        "building",
        "backing_up",
        "migrating",
        "granting",
        "placing",
        "switching",
      ]);
      expect(p?.startedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
      // The password is in no file: not the log, the status or the progress.
      expect(everyFileText(home)).not.toContain(SECRET);
      expect(existsSync(join(home, "oculus-update-db-request"))).toBe(false);
    });

    it('"Update now" in the admin, without database changes: its progress for the tab, no wait for a published build (S-330)', () => {
      // Only a code change waits, and the tab asked for a check.
      rmSync(join(home, "oculus-update-db-request"));
      git(origin, "reset", "-q", "--hard", "HEAD~2");
      const codeOnly = commit({ "packages/api/src/new.ts": "export {};\n" }, "code only");
      writeFileSync(join(home, "oculus-update-request"), "");
      const r = runUpdate(["--when-due"], { OCULUS_BUILD_DOWNLOAD: "off" });
      expect(r.status).toBe(0);
      expect(head("oculus-b")).toBe(codeOnly);
      const p = progress();
      expect(p).toMatchObject({ state: "updated", commit: codeOnly, kind: "code" });
      expect(p?.steps.map((s) => s.step)).toEqual(["building", "placing", "switching"]);
    });

    it("stays held when the password never comes", () => {
      rmSync(join(home, "fake-owner-env"));
      const r = runUpdate(["--when-due"], { FAKE_BACKUP: "ok" });
      expect(r.status).toBe(0);
      expect(running()).toBe(join(home, "oculus-src"));
      expect(existsSync(join(home, "migrated"))).toBe(false);
      const status = JSON.parse(readFileSync(join(home, "oculus-update-status.json"), "utf8")) as {
        state: string;
      };
      expect(status.state).toBe("held");
    });

    it("keeps the old version when the migrations fail, and names the backup", () => {
      const r = runUpdate(["--when-due"], { FAKE_BACKUP: "ok", FAKE_MIGRATE: "fail" });
      expect(r.status).toBe(1);
      expect(running()).toBe(join(home, "oculus-src"));
      const backups = readdirSync(join(home, "oculus-backups"));
      expect(backups).toHaveLength(1);
      expect(progress()).toMatchObject({ state: "failed", step: "migrating", commit: second });
      expect(progress()?.backup).toBe(join(home, "oculus-backups", backups[0] ?? ""));
      expect(everyFileText(home)).not.toContain(SECRET);
    });

    it("changes nothing without a backup unless the person confirmed their host's", () => {
      const r = runUpdate(["--when-due"]);
      expect(r.status).toBe(1);
      expect(running()).toBe(join(home, "oculus-src"));
      expect(existsSync(join(home, "migrated"))).toBe(false);
      expect(progress()).toMatchObject({ state: "failed", step: "backing_up", backup: null });

      writeFileSync(join(home, "oculus-update-db-request"), "{}\n");
      writeFileSync(join(home, "fake-request"), `${second} no\n`);
      writeFileSync(
        join(home, "fake-owner-env"),
        `OCULUS_DATABASE_URL='postgresql://oculus_owner:${SECRET}@localhost/oculus'\nOCULUS_WRITER_ROLE='oculus_writer'\nOCULUS_OWNER_LABEL='the-owner'\nOCULUS_UPDATE_COMMIT='${second}'\nOCULUS_UPDATE_HOST_BACKUP_CONFIRMED='yes'\n`,
      );
      const again = runUpdate(["--when-due"]);
      expect(again.status).toBe(0);
      expect(again.stdout).toContain("you confirmed your host's own backup");
      expect(running()).toBe(join(home, "oculus-b"));
      expect(progress()).toMatchObject({ state: "updated" });
    });

    it("installs nothing when the password came with a request for another commit", () => {
      writeFileSync(
        join(home, "fake-owner-env"),
        `OCULUS_DATABASE_URL='postgresql://oculus_owner:${SECRET}@localhost/oculus'\nOCULUS_WRITER_ROLE='oculus_writer'\nOCULUS_UPDATE_COMMIT='${"c".repeat(40)}'\nOCULUS_UPDATE_HOST_BACKUP_CONFIRMED='yes'\n`,
      );
      const r = runUpdate(["--when-due"], { FAKE_BACKUP: "ok" });
      expect(r.status).toBe(0);
      expect(running()).toBe(join(home, "oculus-src"));
      expect(existsSync(join(home, "migrated"))).toBe(false);
      expect(readFileSync(join(home, "oculus-update.log"), "utf8")).toContain(
        "a request for another commit",
      );
    });

    it("withdraws a request for a commit that isn't waiting here", () => {
      writeFileSync(join(home, "fake-request"), `${"b".repeat(40)} no\n`);
      const r = runUpdate(["--when-due"], { FAKE_BACKUP: "ok" });
      expect(r.status).toBe(0);
      expect(running()).toBe(join(home, "oculus-src"));
      expect(existsSync(join(home, "oculus-update-db-request"))).toBe(false);
      expect(readFileSync(join(home, "oculus-update.log"), "utf8")).toContain(
        "isn't waiting here any more",
      );
    });
  },
);
