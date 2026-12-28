// deploy/siteground/update.sh --migrate run for real against local git
// copies, with stand-ins for the built tools (with-env.js, backup-cli.js,
// migrate-cli.js, grant-cli.js): the database is backed up before any change,
// and without a backup nothing changes unless the person confirms their host's
// own backup (S-175, D-271). Skipped where bash or git is missing. Every value
// is invented.
import { execFileSync, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const UPDATE = fileURLToPath(new URL("../../../deploy/siteground/update.sh", import.meta.url));

function has(command: string): boolean {
  try {
    execFileSync(command, ["--version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

// CommonJS stand-ins (the test copies have no package.json, so .js is CommonJS).
const WITH_ENV = `const fs = require("fs");
const { spawnSync } = require("child_process");
exports.parseEnvFile = (t) =>
  Object.fromEntries(t.split("\\n").filter((l) => l.includes("=")).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));
if (require.main === module) {
  const a = process.argv.slice(2);
  const env = { ...process.env, ...exports.parseEnvFile(fs.readFileSync(a[0], "utf8")) };
  const r = spawnSync(a[2], a.slice(3), { stdio: "inherit", env });
  process.exit(r.status === null ? 1 : r.status);
}
`;
const BACKUP_CLI = `const fs = require("fs");
if (process.env.FAKE_BACKUP !== "ok") { console.error("Backup refused (no_tools): Could not find pg_dump."); process.exit(1); }
fs.writeFileSync(process.argv[3], "backup of " + (process.env.OCULUS_DATABASE_URL || process.env.OCULUS_DATABASE_URL_LABEL), { mode: 0o600, flag: "wx" });
console.log("Backed up.");
`;
const MIGRATE_CLI = `require("fs").writeFileSync(process.env.HOME + "/migrated", "yes");
console.log("Done: 1 applied");
`;
const GRANT_CLI = `process.exit(0);\n`;

let home: string;
const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.org", ...args], {
    cwd,
    encoding: "utf8",
  });

function commit(origin: string, files: Record<string, string>, message: string): void {
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(join(origin, name, ".."), { recursive: true });
    writeFileSync(join(origin, name), text);
  }
  git(origin, "add", "-A");
  git(origin, "commit", "-q", "-m", message);
}

function runUpdate(args: string[], env: Record<string, string> = {}, cwd?: string) {
  return spawnSync("bash", [UPDATE, ...args], {
    ...(cwd === undefined ? {} : { cwd }),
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
const backups = () => {
  const dir = join(home, "oculus-backups");
  return existsSync(dir) ? readdirSync(dir) : [];
};

describe.skipIf(!has("git") || !has("bash"))("update.sh --migrate backs up first (S-175)", () => {
  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), "oculus-update-backup-"));
    const origin = join(home, "origin");
    mkdirSync(origin);
    git(origin, "init", "-q", "-b", "main");
    commit(
      origin,
      {
        "deploy/siteground/index.php": "<?php // Oculus\n",
        "packages/api/dist/with-env.js": WITH_ENV,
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
    // A database change arrives.
    commit(origin, { "packages/db/migrations/0002_second.sql": "-- second\n" }, "two");
    writeFileSync(
      join(home, "owner.env"),
      "OCULUS_DATABASE_URL_LABEL=the-owner\nOCULUS_WRITER_ROLE=writer\n",
    );
  });

  afterEach(() => {
    rmSync(home, { recursive: true, force: true });
  });

  it("backs up into a private folder, then migrates and switches over", () => {
    const r = runUpdate(["--migrate", join(home, "owner.env")], { FAKE_BACKUP: "ok" });
    expect(r.stdout).toContain("the database is backed up in");
    expect(r.status).toBe(0);
    const files = backups();
    expect(files).toHaveLength(1);
    expect(files[0]).toMatch(/^before-[0-9a-f]{8}-\d{8}T\d{6}Z\.oculus-backup$/);
    // The backup ran with the owner's settings.
    expect(readFileSync(join(home, "oculus-backups", files[0] ?? ""), "utf8")).toBe(
      "backup of the-owner",
    );
    expect(statSync(join(home, "oculus-backups")).mode & 0o777).toBe(0o700);
    expect(existsSync(join(home, "migrated"))).toBe(true);
    expect(running()).toBe(join(home, "oculus-b"));
    // No always-running app here: nothing about its missing process file (S-329).
    expect(existsSync(join(home, ".oculus-always-on.pid"))).toBe(false);
    expect(r.stderr).not.toMatch(/No such file|oculus-always-on\.pid|Usage:/);
  });

  it("finds the owner's settings named from the folder it is run in (S-1551)", () => {
    const r = runUpdate(["--migrate", "owner.env"], { FAKE_BACKUP: "ok" }, home);
    expect(r.stdout).toContain("the database is backed up in");
    expect(r.status).toBe(0);
    expect(existsSync(join(home, "migrated"))).toBe(true);
  });

  it("keeps the newest five it made, and nothing else is removed (S-1446)", () => {
    const dir = join(home, "oculus-backups");
    mkdirSync(dir, { mode: 0o700 });
    const names = [1, 2, 3, 4, 5, 6].map(
      (day) => `before-0a1b2c3d-2026010${String(day)}T000000Z.oculus-backup`,
    );
    const others = ["oculus-database-20260101T000000Z-0a1b2c3d.oculus-backup", "mine.txt"];
    // Not on the list: made before Oculus kept one, or by another copy.
    const unlisted = "before-0a1b2c3d-20250101T000000Z.oculus-backup";
    for (const name of [...names, ...others, unlisted]) writeFileSync(join(dir, name), "x");
    writeFileSync(
      join(home, ".oculus-update-backups"),
      [...names.map((n) => join(dir, n)), ""].join("\n"),
    );
    const failed = runUpdate(["--migrate", join(home, "owner.env")]);
    expect(failed.status).toBe(1);
    expect(backups()).toHaveLength(9);
    const r = runUpdate(["--migrate", join(home, "owner.env")], { FAKE_BACKUP: "ok" });
    expect(r.status).toBe(0);
    const left = backups();
    expect(left).toHaveLength(8);
    expect(left).toEqual(expect.arrayContaining([...others, unlisted, ...names.slice(2)]));
    expect(readFileSync(join(home, ".oculus-update-backups"), "utf8").trim().split("\n")).toEqual([
      ...names.slice(2).map((n) => join(dir, n)),
      expect.stringMatching(/oculus-backups\/before-[0-9a-f]{8}-/),
    ]);
  });

  it("without a backup, changes nothing and says how to go on", () => {
    const r = runUpdate(["--migrate", join(home, "owner.env")]);
    expect(r.status).toBe(1);
    expect(r.stdout).toContain("couldn't back up the database");
    expect(r.stdout).toContain("--host-backup-confirmed");
    expect(existsSync(join(home, "migrated"))).toBe(false);
    expect(running()).toBe(join(home, "oculus-src"));
    expect(backups()).toEqual([]);
  });

  it("without a backup, goes on only when the person confirms their host's backup", () => {
    const r = runUpdate(["--migrate", join(home, "owner.env"), "--host-backup-confirmed"]);
    expect(r.stdout).toContain("you confirmed your host's own backup");
    expect(r.status).toBe(0);
    expect(existsSync(join(home, "migrated"))).toBe(true);
    expect(running()).toBe(join(home, "oculus-b"));
    expect(readFileSync(join(home, "oculus-update.log"), "utf8")).toContain(
      "--host-backup-confirmed",
    );
  });

  it("refuses anything else after the settings file", () => {
    const r = runUpdate(["--migrate", join(home, "owner.env"), "--yes"]);
    expect(r.status).toBe(2);
    expect(existsSync(join(home, "migrated"))).toBe(false);
  });
});

describe.skipIf(!has("git") || !has("bash"))(
  "Install's backup first, for an update with no database changes (S-365)",
  () => {
    beforeEach(() => {
      home = mkdtempSync(join(tmpdir(), "oculus-update-backup-"));
      const origin = join(home, "origin");
      mkdirSync(origin);
      git(origin, "init", "-q", "-b", "main");
      commit(
        origin,
        {
          "deploy/siteground/index.php": "<?php // Oculus\n",
          "packages/api/dist/with-env.js": WITH_ENV,
          "packages/db/dist/backup-cli.js": BACKUP_CLI,
        },
        "one",
      );
      git(home, "clone", "-q", origin, join(home, "oculus-src"));
      git(home, "clone", "-q", origin, join(home, "oculus-b"));
      symlinkSync(join(home, "oculus-src"), join(home, "oculus-app"));
      commit(origin, { "notes.txt": "two\n" }, "two");
      writeFileSync(join(home, "site.env"), "OCULUS_DATABASE_URL_LABEL=the-writer\n");
    });

    afterEach(() => {
      rmSync(home, { recursive: true, force: true });
    });

    const ask = (backup: boolean) => {
      writeFileSync(
        join(home, "oculus-update-request"),
        `2026-12-07T22:50:00Z\n${backup ? "backup\n" : ""}`,
      );
    };
    const progress = () =>
      JSON.parse(readFileSync(join(home, "oculus-update-db-progress.json"), "utf8")) as {
        state: string;
        kind: string;
        backup: string;
        steps: { step: string }[];
      };

    it("backs up as the site's own database user, then switches", () => {
      ask(true);
      const r = runUpdate([], { FAKE_BACKUP: "ok", OCULUS_ENV_FILE: join(home, "site.env") });
      expect(r.stdout).toContain("the database is backed up in");
      expect(r.status).toBe(0);
      const files = backups();
      expect(files).toHaveLength(1);
      expect(readFileSync(join(home, "oculus-backups", files[0] ?? ""), "utf8")).toBe(
        "backup of the-writer",
      );
      expect(running()).toBe(join(home, "oculus-b"));
      const p = progress();
      expect(p.state).toBe("updated");
      expect(p.kind).toBe("code");
      expect(p.backup).toContain("oculus-backups/before-");
      expect(p.steps.map((s) => s.step)).toContain("backing_up");
    });

    it("backs up over the backups' own connection when there is one (S-1445)", () => {
      ask(true);
      writeFileSync(
        join(home, "site.env"),
        [
          "OCULUS_DATABASE_URL=postgresql://writer@localhost/invented",
          "OCULUS_BACKUP_DATABASE_URL=postgresql://owner@localhost/invented",
          "",
        ].join("\n"),
      );
      const r = runUpdate([], { FAKE_BACKUP: "ok", OCULUS_ENV_FILE: join(home, "site.env") });
      expect(r.status).toBe(0);
      expect(readFileSync(join(home, "oculus-backups", backups()[0] ?? ""), "utf8")).toBe(
        "backup of postgresql://owner@localhost/invented",
      );
    });

    it("changes nothing when the backup can't be made", () => {
      ask(true);
      const r = runUpdate([], { OCULUS_ENV_FILE: join(home, "site.env") });
      expect(r.status).toBe(1);
      expect(r.stdout).toContain("couldn't back up the database");
      expect(running()).toBe(join(home, "oculus-src"));
      expect(progress()).toMatchObject({ state: "failed", step: "backing_up" });
    });

    it("makes none when Install said not to", () => {
      ask(false);
      const r = runUpdate([], { FAKE_BACKUP: "ok", OCULUS_ENV_FILE: join(home, "site.env") });
      expect(r.status).toBe(0);
      expect(backups()).toEqual([]);
      expect(running()).toBe(join(home, "oculus-b"));
      expect(progress().steps.map((s) => s.step)).not.toContain("backing_up");
    });
  },
);
