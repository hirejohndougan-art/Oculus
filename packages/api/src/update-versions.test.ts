// S-330 (D-349): readable versions and what an update brings, for the
// Updates tab on shared hosting. Every commit and task here is invented.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  MAX_CHANGES,
  changesFromRoadmapDiff,
  collectVersions,
  databaseVersion,
  markInstallSeen,
  readInstallSeen,
  readUpdateVersions,
  runVersionsCli,
  taskOf,
  updateVersionsFrom,
  versionLabel,
  VERSIONS_FILE,
  collectHistory,
  readUpdateHistory,
  updateHistoryFrom,
  writeUpdateHistory,
  installNotice,
} from "./update-versions.js";

const BY = "11111111-2222-4333-8444-555555555555";

describe("the words", () => {
  it("a version from the commit's time, in UTC", () => {
    expect(versionLabel("2026-12-07T16:20:31-06:00")).toBe("2026.12.07.2220");
    expect(versionLabel("2026-01-02T03:04:05Z")).toBe("2026.01.02.0304");
    expect(versionLabel("not a date")).toBeNull();
  });

  it("the database's version is its newest migration's number", () => {
    expect(databaseVersion(["0001_first.sql", "0351_volunteers.sql", "0099_x.sql"])).toBe(351);
    expect(databaseVersion(["README.md"])).toBeNull();
  });

  it("a task line's ID and plain title", () => {
    expect(
      taskOf(
        "- [x] S-327 MERGED, NOT REVIEWED (U1): **HIGH PRIORITY (John, 2026-12-07 16:30 CT). Backups without any XML function.** (risky)",
      ),
    ).toEqual({ id: "S-327", title: "Backups without any XML function." });
    expect(
      taskOf(
        "  - [x] S-188c MERGED: **For John:** the workflow. **Updates download a `release` built once.**",
      ),
    ).toEqual({ id: "S-188c", title: "Updates download a release built once." });
    expect(taskOf("- [ ] S-400 **Not done yet.**")).toBeNull();
    expect(taskOf("- [x] S-401 no bold title")).toBeNull();
    // The lines written since late December have none (S-3130).
    expect(
      taskOf(
        "  - [x] S-1790 MERGED, NOT REVIEWED (John's list, 2026-12-29; full review run F30): loans due, saving a loan, and lists: read at once.",
      ),
    ).toEqual({ id: "S-1790", title: "Loans due, saving a loan, and lists: read at once." });
    expect(taskOf("- [x] S-402 MERGED: a plain line.")).toEqual({
      id: "S-402",
      title: "A plain line.",
    });
    const long = taskOf(`- [x] T-9 **${"word ".repeat(80)}**`);
    expect(long?.title.length).toBeLessThanOrEqual(160);
  });

  it("only tasks newly marked done, once each", () => {
    const diff = [
      "--- a/docs/ROADMAP.md",
      "+++ b/docs/ROADMAP.md",
      "-- [~] S-1 **One.** Building",
      "+- [x] S-1 **One.** MERGED",
      "-- [x] S-2 **Two.** MERGED (G1)",
      "+- [x] S-2 **Two.** MERGED (G1), reviewed",
      "+- [x] S-3 **Three.**",
      "+- [x] S-3 **Three again.**",
      "+- [ ] S-4 **Four.**",
    ].join("\n");
    expect(changesFromRoadmapDiff(diff)).toEqual({
      changes: [
        { id: "S-1", title: "One." },
        { id: "S-3", title: "Three." },
      ],
      more: 0,
    });
    // Up to MAX_CHANGES listed, so See what's new shows everything (S-365).
    const many = Array.from(
      { length: MAX_CHANGES + 5 },
      (_, i) => `+- [x] T-${String(i + 1)} **Task.**`,
    ).join("\n");
    expect(changesFromRoadmapDiff(many)).toMatchObject({ more: 5 });
    expect(MAX_CHANGES).toBeGreaterThanOrEqual(200);
  });

  it("reads the file strictly", () => {
    const good = {
      version: 1,
      at: "2026-12-07T22:00:00Z",
      running: { commit: "a".repeat(40), version: "2026.12.07.1620", database: 351 },
      latest: { commit: "b".repeat(40), version: "2026.12.07.2200", database: 352 },
      databaseChanges: 1,
      changes: [{ id: "S-327", title: "Backups" }],
      more: 0,
    };
    expect(updateVersionsFrom(good)).toMatchObject({ databaseChanges: 1 });
    expect(updateVersionsFrom({ ...good, extra: 1 })).toBeNull();
    expect(
      updateVersionsFrom({ ...good, changes: [{ id: "S-327", title: "a\u0007b" }] }),
    ).toBeNull();
    expect(updateVersionsFrom({ ...good, changes: [{ id: "<b>", title: "x" }] })).toBeNull();
    expect(
      updateVersionsFrom({ ...good, running: { ...good.running, version: "<script>" } }),
    ).toBeNull();
    expect(updateVersionsFrom({ ...good, more: -1 })).toBeNull();
  });
});

describe("from a repository", () => {
  let dir: string;
  const git = (...args: string[]) =>
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.org", ...args], {
      cwd: dir,
      encoding: "utf8",
      env: {
        ...process.env,
        GIT_COMMITTER_DATE: "2026-12-07T16:20:00Z",
        GIT_AUTHOR_DATE: "2026-12-07T16:20:00Z",
      },
    }).trim();

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "oculus-versions-"));
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it("works out both versions, the database changes and the tasks done", async () => {
    git("init", "-q", "-b", "main");
    mkdirSync(join(dir, "docs"));
    mkdirSync(join(dir, "packages/db/migrations"), { recursive: true });
    writeFileSync(join(dir, "docs/ROADMAP.md"), "- [ ] S-9 **Card pictures.**\n");
    writeFileSync(join(dir, "packages/db/migrations/0350_a.sql"), "-- a\n");
    git("add", "-A");
    git("commit", "-q", "-m", "one");
    const running = git("rev-parse", "HEAD");
    writeFileSync(join(dir, "docs/ROADMAP.md"), "- [x] S-9 MERGED **Card pictures.**\n");
    writeFileSync(join(dir, "packages/db/migrations/0351_b.sql"), "-- b\n");
    git("add", "-A");
    execFileSync(
      "git",
      ["-c", "user.name=t", "-c", "user.email=t@example.org", "commit", "-q", "-m", "two"],
      {
        cwd: dir,
        env: { ...process.env, GIT_COMMITTER_DATE: "2026-12-07T22:05:00Z" },
      },
    );
    const latest = git("rev-parse", "HEAD");
    const v = await collectVersions(dir, running, latest);
    expect(v.running).toEqual({ commit: running, version: "2026.12.07.1620", database: 350 });
    expect(v.latest).toEqual({ commit: latest, version: "2026.12.07.2205", database: 351 });
    expect(v.databaseChanges).toBe(1);
    expect(v.changes).toEqual([{ id: "S-9", title: "Card pictures." }]);

    const statusFile = join(dir, "oculus-update-status.json");
    expect(
      await runVersionsCli([
        "--repo",
        dir,
        "--running",
        running,
        "--latest",
        latest,
        "--status",
        statusFile,
      ]),
    ).toBe(0);
    expect(statSync(join(dir, VERSIONS_FILE)).mode & 0o777).toBe(0o600);
    expect(await readUpdateVersions(statusFile)).toMatchObject({ databaseChanges: 1 });
    // Commits are checked before git is run.
    expect(
      await runVersionsCli([
        "--repo",
        dir,
        "--running",
        "--upload-pack=x",
        "--latest",
        latest,
        "--status",
        statusFile,
      ]),
    ).toBe(2);
    expect(readFileSync(join(dir, VERSIONS_FILE), "utf8")).toContain("2026.12.07.2205");
  });

  it("tells what each of the last installs brought, from the update log (S-3130)", async () => {
    const add = (name: string, text: string): string => {
      mkdirSync(join(dir, name, ".."), { recursive: true });
      writeFileSync(join(dir, name), text);
      git("add", "-A");
      git("commit", "-q", "-m", name);
      return git("rev-parse", "HEAD");
    };
    git("init", "-q", "-b", "main");
    const one = add("app.txt", "1");
    writeFileSync(join(dir, "docs-later"), "x");
    mkdirSync(join(dir, "docs"));
    writeFileSync(join(dir, "docs/ROADMAP.md"), "- [x] S-9 MERGED (x): card pictures.\n");
    const two = add("app.txt", "2");
    const three = add("docs/PLAN.md", "notes");
    const short = (commit: string) => commit.slice(0, 8);
    const line = (at: string, to: string, from: string) =>
      `${at} update: now running ${short(to)} (was ${short(from)}).`;
    const log = [
      "2026-12-29T01:00:00Z update: building something.",
      line("2026-12-29T01:00:10Z", one, "f".repeat(40)),
      line("2026-12-29T02:00:10Z", two, one),
      line("2026-12-29T03:00:10Z", three, two),
      "2026-12-29T03:00:10Z update: now running $(rm -rf x) (was y).",
    ].join("\n");
    const history = await collectHistory(dir, three, log);
    // The notes alone are no update to tell of; a commit not here is passed over.
    expect(history).toEqual({
      running: three,
      runningChanged: false,
      updates: [
        {
          at: "2026-12-29T02:00:10Z",
          version: "2026.12.07.1620",
          commit: two,
          changes: [{ id: "S-9", title: "Card pictures." }],
          more: 0,
        },
      ],
    });
    const statusFile = join(dir, "oculus-update-status.json");
    await writeUpdateHistory(statusFile, history);
    expect(await readUpdateHistory(statusFile)).toEqual(history);
    expect(updateHistoryFrom({ ...history, format: 1, extra: 1 })).toBeNull();
    expect(
      updateHistoryFrom({ ...history, format: 1, updates: [{ ...history.updates[0], more: "1" }] }),
    ).toBeNull();
    // The bell says nothing of an install that brought only notes.
    const done = { version: 1, at: "2026-12-29T03:00:10Z", state: "updated", step: "", backup: "" };
    const at = new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
    const progress = join(dir, "oculus-update-db-progress.json");
    writeFileSync(progress, JSON.stringify({ ...done, at, commit: three }));
    expect(await installNotice(statusFile, BY)).toBeNull();
    writeFileSync(progress, JSON.stringify({ ...done, at, commit: two }));
    expect(await installNotice(statusFile, BY)).toMatchObject({ state: "updated" });
  });

  it("remembers who closed the notice of which install", async () => {
    const statusFile = join(dir, "oculus-update-status.json");
    expect(await readInstallSeen(statusFile)).toEqual({});
    await markInstallSeen(statusFile, BY, "2026-12-07T22:00:00Z");
    expect(await readInstallSeen(statusFile)).toEqual({ [BY]: "2026-12-07T22:00:00Z" });
    // Two system managers may close it at the same moment (S-1869).
    await Promise.all([
      markInstallSeen(statusFile, BY, "2026-12-07T22:00:00Z"),
      markInstallSeen(statusFile, BY, "2026-12-07T22:00:00Z"),
    ]);
    await expect(
      markInstallSeen(statusFile, "not-a-user", "2026-12-07T22:00:00Z"),
    ).rejects.toThrow();
    writeFileSync(join(dir, "oculus-update-install-seen.json"), '{"__proto__": "x", "bad": 1}');
    expect(await readInstallSeen(statusFile)).toEqual({});
  });
});
