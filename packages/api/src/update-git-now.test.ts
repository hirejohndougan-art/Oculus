// "Check now" on the Updates tab (T-125a, D-431): GitHub asked at once for
// the newest commit on the branch the site follows, at most once a minute
// for the whole server (the answer kept in a file, so one-request mode holds
// to it too), every reply read strictly. No real network: a fake transport.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  CHECK_NOW_MIN_MS,
  branchHead,
  checkGitNow,
  gitCheckNowFile,
  readGitCheckNow,
  type GitHeadSource,
} from "./update-git-now.js";
import type { HttpGet, HttpReply } from "./update-github.js";

const RUNNING = "a".repeat(40);
const LATEST = "b".repeat(40);

let dir: string;
let statusFile: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "oculus-check-now-"));
  statusFile = join(dir, "oculus-update-status.json");
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function status(now: number, branch = "main"): void {
  writeFileSync(
    statusFile,
    JSON.stringify({
      version: 1,
      checkedAt: new Date(now).toISOString().replace(/\.\d{3}Z$/, "Z"),
      state: "up_to_date",
      branch,
      running: RUNNING,
      latest: RUNNING,
      migrations: 0,
    }),
  );
}

/** A transport answering `status` and `body`, and noting what was asked. */
function fake(
  answer: { status: number; body?: string; headers?: Record<string, string> } | Error,
): { get: HttpGet; asked: { url: string; headers: Record<string, string> }[] } {
  const asked: { url: string; headers: Record<string, string> }[] = [];
  const get: HttpGet = (url, headers) => {
    asked.push({ url: url.toString(), headers: { ...headers } });
    if (answer instanceof Error) return Promise.reject(answer);
    const reply: HttpReply = {
      status: answer.status,
      header: (name) => answer.headers?.[name.toLowerCase()],
      body: (async function* () {
        await Promise.resolve();
        if (answer.body !== undefined) yield Buffer.from(answer.body, "latin1");
      })(),
      close: () => undefined,
    };
    return Promise.resolve(reply);
  };
  return { get, asked };
}

const source = (get: HttpGet, token?: string): GitHeadSource => ({
  owner: "hirejohndougan-art",
  repo: "Oculus",
  ...(token === undefined ? {} : { token }),
  get,
});

describe("branchHead", () => {
  it("asks GitHub's API for the branch's commit SHA alone, with the token to the API only", async () => {
    const t = fake({ status: 200, body: `${LATEST}\n` });
    expect(await branchHead(source(t.get, "ghp_fake0123456789"), "main")).toEqual({
      commit: LATEST,
    });
    expect(t.asked).toHaveLength(1);
    expect(t.asked[0]?.url).toBe(
      "https://api.github.com/repos/hirejohndougan-art/Oculus/commits/main",
    );
    expect(t.asked[0]?.headers.Accept).toBe("application/vnd.github.sha");
    expect(t.asked[0]?.headers.Authorization).toBe("Bearer ghp_fake0123456789");
  });

  it("names every way it can fail, and never reads a long answer", async () => {
    const cases: [Parameters<typeof fake>[0], string][] = [
      [{ status: 404 }, "branch_not_found"],
      [{ status: 422 }, "branch_not_found"],
      [{ status: 403 }, "github_rate_limited"],
      [{ status: 429 }, "github_rate_limited"],
      [{ status: 500 }, "github_unreachable"],
      [{ status: 200, body: "not a commit" }, "bad_answer"],
      [{ status: 200, body: "x".repeat(10_000) }, "bad_answer"],
      [new Error("ECONNRESET"), "github_unreachable"],
    ];
    for (const [answer, problem] of cases) {
      expect(await branchHead(source(fake(answer).get), "main")).toEqual({ problem });
    }
    // A branch name that could leave the path is never asked for.
    const t = fake({ status: 200, body: LATEST });
    expect(await branchHead(source(t.get), "../../users")).toEqual({
      problem: "branch_not_found",
    });
    expect(t.asked).toHaveLength(0);
  });

  it("follows a redirect only to GitHub's own hosts", async () => {
    const asked: string[] = [];
    const get: HttpGet = (url) => {
      asked.push(url.toString());
      return Promise.resolve({
        status: 302,
        header: (name: string) =>
          name === "location" ? "https://example.org/elsewhere" : undefined,
        body: (async function* () {
          // No body: a redirect.
        })(),
        close: () => undefined,
      });
    };
    expect(await branchHead(source(get), "main")).toEqual({ problem: "github_unreachable" });
    expect(asked).toEqual(["https://api.github.com/repos/hirejohndougan-art/Oculus/commits/main"]);
  });
});

describe("checkGitNow", () => {
  it("answers two people who ask at the same moment (S-1869)", async () => {
    const now = Date.parse("2026-12-14T09:00:00Z");
    status(now, "main");
    const t = fake({ status: 200, body: LATEST });
    const both = await Promise.all([
      checkGitNow(statusFile, source(t.get), now),
      checkGitNow(statusFile, source(t.get), now),
    ]);
    expect(both.map((b) => b.check.latest)).toEqual([LATEST, LATEST]);
  });

  it("says a newer commit is on the branch the site follows, and keeps the answer", async () => {
    const now = Date.parse("2026-12-14T09:00:00Z");
    status(now, "main");
    const t = fake({ status: 200, body: LATEST });
    const first = await checkGitNow(statusFile, source(t.get), now);
    expect(first).toEqual({
      fresh: true,
      check: {
        checkedAt: "2026-12-14T09:00:00Z",
        branch: "main",
        latest: LATEST,
        running: RUNNING,
        newer: true,
        problem: null,
      },
    });
    expect(await readGitCheckNow(statusFile)).toEqual(first.check);
  });

  it("asks GitHub at most once a minute for the whole server", async () => {
    const now = Date.parse("2026-12-14T09:00:00Z");
    status(now);
    const t = fake({ status: 200, body: RUNNING });
    const first = await checkGitNow(statusFile, source(t.get), now);
    expect(first.check.newer).toBe(false);
    const again = await checkGitNow(statusFile, source(t.get), now + CHECK_NOW_MIN_MS - 1);
    expect(again).toEqual({ check: first.check, fresh: false });
    expect(t.asked).toHaveLength(1);
    const later = await checkGitNow(statusFile, source(t.get), now + CHECK_NOW_MIN_MS);
    expect(later.fresh).toBe(true);
    expect(t.asked).toHaveLength(2);
  });

  it("follows main and knows no running commit before the update job has run", async () => {
    const t = fake({ status: 200, body: LATEST });
    const answer = await checkGitNow(statusFile, source(t.get), Date.now());
    expect(answer.check).toMatchObject({
      branch: "main",
      latest: LATEST,
      running: null,
      newer: null,
    });
  });

  it("keeps a failure too, so a stuck GitHub isn't asked again and again", async () => {
    const now = Date.parse("2026-12-14T09:00:00Z");
    status(now);
    const t = fake({ status: 403 });
    const first = await checkGitNow(statusFile, source(t.get), now);
    expect(first.check).toMatchObject({
      latest: null,
      newer: null,
      problem: "github_rate_limited",
    });
    expect((await checkGitNow(statusFile, source(t.get), now + 1000)).fresh).toBe(false);
    expect(t.asked).toHaveLength(1);
  });

  it("tells a second person a check is under way while the first waits for GitHub", async () => {
    const now = Date.parse("2026-12-14T09:00:00Z");
    status(now);
    let release: (() => void) | undefined;
    const slow: HttpGet = () =>
      new Promise((done) => {
        release = () => {
          done({
            status: 200,
            header: () => undefined,
            body: (async function* () {
              await Promise.resolve();
              yield Buffer.from(LATEST);
            })(),
            close: () => undefined,
          });
        };
      });
    const first = checkGitNow(statusFile, source(slow), now);
    await new Promise((done) => setTimeout(done, 20));
    const second = await checkGitNow(statusFile, source(fake({ status: 500 }).get), now + 10);
    expect(second).toMatchObject({ fresh: false, check: { problem: "checking" } });
    release?.();
    expect((await first).check.latest).toBe(LATEST);
  });

  it("reads the kept answer strictly: anything off is no answer", async () => {
    const file = gitCheckNowFile(statusFile);
    const good = {
      checkedAt: "2026-12-14T09:00:00Z",
      branch: "main",
      latest: LATEST,
      running: RUNNING,
      newer: true,
      problem: null,
    };
    writeFileSync(file, JSON.stringify(good));
    expect(await readGitCheckNow(statusFile)).toEqual(good);
    for (const bad of [
      { ...good, extra: 1 },
      { ...good, latest: "nope" },
      { ...good, branch: "a b" },
      { ...good, problem: "github_unreachable" },
      { ...good, latest: null },
      { ...good, newer: "yes" },
      { ...good, checkedAt: "yesterday" },
      [good],
    ]) {
      writeFileSync(file, JSON.stringify(bad));
      expect(await readGitCheckNow(statusFile), JSON.stringify(bad)).toBeNull();
    }
    writeFileSync(file, "x".repeat(2000));
    expect(await readGitCheckNow(statusFile)).toBeNull();
    expect(readFileSync(file, "utf8")).toHaveLength(2000);
  });
});
