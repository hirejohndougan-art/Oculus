// What shared hosting's update script did last (update-git-status.ts, D-229):
// read strictly, a missing file is "never run", anything off is "unreadable".
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  GIT_UPDATES_STALE_MS,
  GIT_UPDATES_STATUS_ENV,
  gitUpdateSelfCheck,
  gitUpdateRequestFile,
  gitUpdateStatusFrom,
  readGitUpdateRequest,
  readGitUpdateStatus,
  requestGitUpdateCheck,
  setUpdatesInstallThemselves,
  updatesInstallThemselves,
} from "./update-git-status.js";

const A = "a".repeat(40);
const B = "0123456789abcdef0123456789abcdef01234567";
const GOOD = {
  version: 1,
  checkedAt: "2026-12-02T05:00:00Z",
  state: "held",
  branch: "main",
  running: A,
  latest: B,
  migrations: 2,
};
const AT = Date.parse(GOOD.checkedAt);

describe("the update script's status (D-229)", () => {
  it("reads a good file, and says when the job hasn't run for over two hours", () => {
    expect(gitUpdateStatusFrom(GOOD, AT + 60_000)).toEqual({
      state: "held",
      checkedAt: GOOD.checkedAt,
      stale: false,
      branch: "main",
      running: A,
      latest: B,
      migrations: 2,
    });
    expect(gitUpdateStatusFrom(GOOD, AT + GIT_UPDATES_STALE_MS + 1)).toMatchObject({
      stale: true,
    });
    for (const state of ["up_to_date", "updated", "failed", "unreachable", "not_fast_forward"]) {
      expect(gitUpdateStatusFrom({ ...GOOD, state }, AT).state).toBe(state);
    }
  });

  it("calls anything else unreadable", () => {
    const bad: unknown[] = [
      null,
      [],
      "held",
      { ...GOOD, version: 2 },
      { ...GOOD, extra: "<script>" },
      { ...GOOD, state: "installed" },
      { ...GOOD, checkedAt: "yesterday" },
      { ...GOOD, checkedAt: "2026-13-45T99:99:99Z" },
      { ...GOOD, branch: "main; rm -rf ~" },
      { ...GOOD, branch: "" },
      { ...GOOD, running: "abc" },
      { ...GOOD, latest: A.toUpperCase() },
      { ...GOOD, migrations: -1 },
      { ...GOOD, migrations: 1.5 },
      { ...GOOD, migrations: "2" },
    ];
    for (const value of bad) {
      expect(gitUpdateStatusFrom(value, AT), JSON.stringify(value)).toEqual({
        state: "unreadable",
      });
    }
  });

  it("takes two requests made at the same moment (S-1869)", async () => {
    const file = join(mkdtempSync(join(tmpdir(), "oculus-git-status-")), "status.json");
    await expect(
      Promise.all([requestGitUpdateCheck(file, AT), requestGitUpdateCheck(file, AT)]),
    ).resolves.toEqual([GOOD.checkedAt, GOOD.checkedAt]);
    expect(await readGitUpdateRequest(file, AT)).toEqual({
      at: GOOD.checkedAt,
      check: false,
    });
  });

  it("reads the file: never run when it isn't there, unreadable when it's broken or too big", async () => {
    const dir = mkdtempSync(join(tmpdir(), "oculus-git-status-"));
    const file = join(dir, "status.json");
    expect(await readGitUpdateStatus(file, AT)).toEqual({ state: "never_run" });
    writeFileSync(file, JSON.stringify(GOOD));
    expect(await readGitUpdateStatus(file, AT)).toMatchObject({ state: "held", migrations: 2 });
    writeFileSync(file, "{ not json");
    expect(await readGitUpdateStatus(file, AT)).toEqual({ state: "unreadable" });
    writeFileSync(file, JSON.stringify({ ...GOOD, pad: "x".repeat(5000) }));
    expect(await readGitUpdateStatus(file, AT)).toEqual({ state: "unreadable" });
    expect(await readGitUpdateStatus(dir, AT)).toEqual({ state: "unreadable" });
  });
});

describe("Check for updates now (T-129)", () => {
  it("leaves a request beside the status file, read back until the script takes it", async () => {
    const dir = mkdtempSync(join(tmpdir(), "oculus-git-request-"));
    const file = join(dir, "oculus-update-status.json");
    expect(gitUpdateRequestFile(file)).toBe(join(dir, "oculus-update-request"));
    expect(await readGitUpdateRequest(file, AT)).toBeNull();
    const at = await requestGitUpdateCheck(file, AT);
    expect(at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
    expect(await readGitUpdateRequest(file, AT)).toEqual({ at, check: false });
    // An hour on, the job has clearly not taken it: no longer shown as waiting.
    expect(await readGitUpdateRequest(file, AT + 61 * 60 * 1000)).toBeNull();
    writeFileSync(gitUpdateRequestFile(file), "not a time");
    expect(await readGitUpdateRequest(file, AT)).toBeNull();
    // Install's backup first (S-365): a second line for the job; the time still reads.
    const backed = await requestGitUpdateCheck(file, AT, { backup: true });
    expect(readFileSync(gitUpdateRequestFile(file), "utf8")).toBe(`${backed}\nbackup\n`);
    expect(await readGitUpdateRequest(file, AT)).toEqual({ at: backed, check: false });
    // "Check for updates" only looks (S-3130): said to the job and the tab.
    const looked = await requestGitUpdateCheck(file, AT, { check: true });
    expect(readFileSync(gitUpdateRequestFile(file), "utf8")).toBe(`${looked}\ncheck\n`);
    expect(await readGitUpdateRequest(file, AT)).toEqual({ at: looked, check: true });
  });

  it("keeps whether updates install by themselves beside the status file (S-3130)", async () => {
    const file = join(mkdtempSync(join(tmpdir(), "oculus-git-choice-")), "status.json");
    expect(await updatesInstallThemselves(file)).toBe(true);
    await setUpdatesInstallThemselves(file, false);
    expect(await updatesInstallThemselves(file)).toBe(false);
    await setUpdatesInstallThemselves(file, true);
    await setUpdatesInstallThemselves(file, true);
    expect(await updatesInstallThemselves(file)).toBe(true);
  });
});

describe("the update job on the Problems screen (T-127)", () => {
  const now = Date.parse("2026-12-03T12:00:00Z");
  const run = (state: string, checkedAt: string, migrations = 0) =>
    gitUpdateStatusFrom(
      {
        version: 1,
        checkedAt,
        state,
        branch: "main",
        running: "a".repeat(40),
        latest: "b".repeat(40),
        migrations,
      },
      now,
    );

  it("is fine while the job runs and the site is up to date", () => {
    const check = gitUpdateSelfCheck(run("up_to_date", "2026-12-03T11:45:00Z"));
    expect(check.ok).toBe(true);
    expect(check.check).toBe("updates from GitHub");
  });

  it("fails with the fix when the job has stopped, whatever its last result", () => {
    for (const state of ["up_to_date", "updated", "held"]) {
      const check = gitUpdateSelfCheck(run(state, "2026-12-02T06:06:00Z"));
      expect([state, check.ok]).toEqual([state, false]);
      expect(check.detail).toContain("hasn't run since 2026-12-02T06:06:00Z");
      expect(check.detail).toContain("scheduled jobs (cron)");
    }
  });

  it("fails when the job never ran or its file can't be read", () => {
    expect(gitUpdateSelfCheck({ state: "never_run" }).ok).toBe(false);
    expect(gitUpdateSelfCheck({ state: "unreadable" }).detail).toContain(GIT_UPDATES_STATUS_ENV);
  });

  it("names a waiting update and where to install it", () => {
    const check = gitUpdateSelfCheck(run("held", "2026-12-03T11:45:00Z", 2));
    expect(check.ok).toBe(false);
    expect(check.detail).toContain("System settings > Updates");
    // One that only waits to be chosen is no fault (S-3130).
    expect(gitUpdateSelfCheck(run("held", "2026-12-03T11:45:00Z")).ok).toBe(true);
  });

  it("fails on a failed build, an unreachable GitHub and a rewritten branch", () => {
    for (const state of ["failed", "unreachable", "not_fast_forward"]) {
      expect([state, gitUpdateSelfCheck(run(state, "2026-12-03T11:45:00Z")).ok]).toEqual([
        state,
        false,
      ]);
    }
  });
});
