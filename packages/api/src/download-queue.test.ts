// The connector's download queue (T-128d, D-246): sealed job files, claimed
// by rename so two workers never take one, put back when a worker died,
// results kept a day and readable only by their own connection. Every
// address and ID here is invented.
import { randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadSecretKeyring } from "@oculus/db";
import {
  DONE_KEPT_MS,
  DownloadQueue,
  MAX_DOWNLOAD_TRIES,
  MAX_WAITING_PER_CONNECTION,
  STALE_RUNNING_MS,
  startDownloadWorker,
} from "./download-queue.js";

const keyring = loadSecretKeyring({ OCULUS_SECRET_KEY: randomBytes(32).toString("base64url") });
const grant = randomUUID();
const target = { kind: "record" as const, recordId: randomUUID(), version: 1 };
let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "oculus-queue-test-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("the queue", () => {
  it("seals jobs: the file holds no address, and two workers never take the same one", async () => {
    const a = new DownloadQueue(dir, keyring);
    const b = new DownloadQueue(dir, keyring);
    const id = await a.add({
      grantId: grant,
      url: "https://files.example/secret-name.tif",
      target,
    });
    expect(typeof id).toBe("string");
    if (id === undefined) return;
    const [file] = readdirSync(dir);
    expect(file).toBe(`${grant}.${id}.job`);
    expect(readFileSync(join(dir, file ?? ""), "utf8")).not.toContain("secret-name");
    const [first, second] = await Promise.all([a.claim(), b.claim()]);
    expect([first, second].filter((j) => j !== undefined)).toHaveLength(1);
    expect(await a.state(grant, id)).toEqual({ state: "running" });
  });

  it("puts back a job a stopped worker left, and drops old results", async () => {
    let now = Date.now();
    const q = new DownloadQueue(dir, keyring, () => now);
    const id = (await q.add({ grantId: grant, url: "https://files.example/a", target })) ?? "";
    const job = await q.claim();
    expect(job?.id).toBe(id);
    expect(await q.claim()).toBeUndefined();
    // The worker died: once stale, the job waits again.
    const stale = new Date(now - STALE_RUNNING_MS - 1000);
    utimesSync(join(dir, `${grant}.${id}.running`), stale, stale);
    expect((await q.claim())?.id).toBe(id);
    await q.finish(job ?? (undefined as never), true, { file: { name: "a.tif" } });
    expect(await q.state(grant, id)).toMatchObject({ state: "done", ok: true });
    // A day later the result is gone.
    now += DONE_KEPT_MS + 60_000;
    const old = new Date(now - DONE_KEPT_MS - 1000);
    utimesSync(join(dir, `${grant}.${id}.done`), old, old);
    await q.claim();
    expect(await q.state(grant, id)).toEqual({ state: "unknown" });
  });

  it("gives up on a job whose worker dies every time, and says so (S-1410)", async () => {
    const q = new DownloadQueue(dir, keyring);
    const id = (await q.add({ grantId: grant, url: "https://files.example/huge", target })) ?? "";
    const next =
      (await q.add({ grantId: grant, url: "https://files.example/after", target })) ?? "";
    const claimed: string[] = [];
    for (let day = 0; day < 10; day += 1) {
      const job = await q.claim();
      if (job === undefined) break;
      claimed.push(job.id);
      // The one after it is downloaded; the huge one ends its worker each time.
      if (job.id === next) {
        await q.finish(job, true, {});
        continue;
      }
      const stale = new Date(Date.now() - STALE_RUNNING_MS - 1000);
      utimesSync(join(dir, `${grant}.${id}.running`), stale, stale);
    }
    expect(claimed.filter((c) => c === id)).toHaveLength(MAX_DOWNLOAD_TRIES);
    expect(claimed).toContain(next);
    expect(await q.state(grant, id)).toMatchObject({
      state: "done",
      ok: false,
      result: { refused: "stopped_each_time" },
    });
    expect(await q.claim()).toBeUndefined();
  });

  it("refuses a job too long to keep, rather than losing it (S-1410)", async () => {
    const q = new DownloadQueue(dir, keyring);
    await expect(
      q.add({ grantId: grant, url: "https://files.example/d", name: "n".repeat(70_000), target }),
    ).rejects.toThrow();
    expect(readdirSync(dir)).toEqual([]);
  });

  it("answers another connection's job as unknown, and removes a job that doesn't open", async () => {
    const q = new DownloadQueue(dir, keyring);
    const id = (await q.add({ grantId: grant, url: "https://files.example/b", target })) ?? "";
    expect(await q.state(randomUUID(), id)).toEqual({ state: "unknown" });
    // Changed on disk: never run, and removed.
    const path = join(dir, `${grant}.${id}.job`);
    const text = readFileSync(path, "utf8");
    const changed = `${text.slice(0, 20)}${text.charAt(20) === "A" ? "B" : "A"}${text.slice(21)}`;
    expect(changed).not.toBe(text);
    writeFileSync(path, changed);
    expect(await q.claim()).toBeUndefined();
    expect(readdirSync(dir)).toEqual([]);
  });

  it("holds at most so many waiting jobs for one connection", async () => {
    const q = new DownloadQueue(dir, keyring);
    for (let i = 0; i < MAX_WAITING_PER_CONNECTION; i += 1) {
      expect(await q.add({ grantId: grant, url: "https://files.example/c", target })).toEqual(
        expect.any(String),
      );
    }
    expect(await q.add({ grantId: grant, url: "https://files.example/c", target })).toBeUndefined();
    expect(await q.add({ grantId: randomUUID(), url: "https://files.example/c", target })).toEqual(
      expect.any(String),
    );
  });
});

describe("the worker", () => {
  it("drains the queue when asked to, and records each result", async () => {
    const q = new DownloadQueue(dir, keyring);
    const ids = [
      (await q.add({ grantId: grant, url: "https://files.example/1", target })) ?? "",
      (await q.add({ grantId: grant, url: "https://files.example/2", target })) ?? "",
    ];
    const ran: string[] = [];
    const worker = startDownloadWorker({
      queue: q,
      run: (job) => {
        ran.push(job.url);
        return Promise.resolve({ ok: job.url.endsWith("1"), result: { url: "kept sealed" } });
      },
    });
    await worker.stop({ drain: true });
    expect(ran.sort()).toEqual(["https://files.example/1", "https://files.example/2"]);
    expect(await q.state(grant, ids[0])).toMatchObject({ state: "done", ok: true });
    expect(await q.state(grant, ids[1])).toMatchObject({ state: "done", ok: false });
  });

  it("leaves the rest to the next run once it has used enough of its time (S-1444)", async () => {
    const q = new DownloadQueue(dir, keyring);
    const ids: string[] = [];
    for (const n of [1, 2, 3]) {
      ids.push(
        (await q.add({
          grantId: grant,
          url: `https://files.example/${String(n)}`,
          target,
        })) ?? "",
      );
    }
    let ran = 0;
    const worker = startDownloadWorker({
      queue: q,
      run: () => {
        ran += 1;
        return Promise.resolve({ ok: true, result: {} });
      },
      enough: () => ran >= 2,
    });
    await worker.stop({ drain: true });
    expect(ran).toBe(2);
    const states = await Promise.all(ids.map(async (id) => (await q.state(grant, id)).state));
    expect(states.sort()).toEqual(["done", "done", "waiting"]);
  });

  it("puts the running job back when stopped without draining", async () => {
    const q = new DownloadQueue(dir, keyring);
    const id = (await q.add({ grantId: grant, url: "https://files.example/slow", target })) ?? "";
    let started!: () => void;
    const running = new Promise<void>((resolve) => {
      started = resolve;
    });
    const worker = startDownloadWorker({
      queue: q,
      run: (_job, signal) =>
        new Promise((resolve) => {
          started();
          signal.addEventListener("abort", () => {
            resolve({ ok: false, result: { refused: "stopped" } });
          });
        }),
    });
    worker.kick();
    await running;
    await worker.stop();
    expect(await q.state(grant, id)).toEqual({ state: "waiting" });
  });
});
