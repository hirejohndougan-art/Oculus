// start-oculus.cmd's question before it installs or builds (S-034e): is
// Oculus already running here? Only a server that proves the lock's token
// counts; a stale lock is left for the launcher; nothing is ever started.
import { spawn } from "node:child_process";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer as createHttpServer } from "node:http";
import { join } from "node:path";
import { privateTempFolder } from "./desktop-folder.fixtures.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  anyFreePort,
  appWindowArgs,
  databaseLabel,
  instanceProof,
  probeLock,
  windowProfileFolder,
} from "./desktop.js";
import {
  NOT_RUNNING,
  OTHER_DATABASE,
  runDesktopProbe,
  type ProbeOptions,
} from "./desktop-probe-cli.js";

let folder: string;
beforeEach(() => {
  folder = privateTempFolder("oculus-probe-");
});
afterEach(() => {
  rmSync(folder, { recursive: true, force: true });
});

const token = "p".repeat(43);
const lockFile = () => join(folder, "desktop.lock");
const writeLock = (value: object) => {
  writeFileSync(lockFile(), JSON.stringify(value));
};
const DATABASE_URL = "postgresql://oculus_app@localhost:5432/oculus";
const DATABASE = databaseLabel(DATABASE_URL);

/** A server answering the launcher's `/desktop/instance` challenge as `answer` says. */
async function instanceServer(
  answer: (challenge: string) => unknown,
  delayMs = 0,
): Promise<{ url: string; close: () => Promise<void> }> {
  const server = createHttpServer((request, reply) => {
    const challenge = new URL(request.url ?? "/", "http://x").searchParams.get("challenge") ?? "";
    setTimeout(() => {
      reply.setHeader("content-type", "application/json");
      reply.end(JSON.stringify(answer(challenge)));
    }, delayMs);
  });
  const port = await new Promise<number>((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      resolve(typeof address === "object" && address !== null ? address.port : 0);
    });
  });
  return {
    url: `http://127.0.0.1:${String(port)}/`,
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections();
        server.close(() => {
          resolve();
        });
      }),
  };
}

/** Runs the probe for `folder`, recording what it printed and opened. */
async function probe(over: Partial<ProbeOptions> = {}): Promise<{
  code: number;
  out: string[];
  err: string[];
  windows: { command: string; args: readonly string[] }[];
  defaults: string[];
}> {
  const out: string[] = [];
  const err: string[] = [];
  const windows: { command: string; args: readonly string[] }[] = [];
  const defaults: string[] = [];
  const code = await runDesktopProbe({
    env: { OCULUS_DESKTOP_HOME: folder, OCULUS_DESKTOP_OPEN_IN: "window" },
    platform: "linux",
    out: (line) => out.push(line),
    err: (line) => err.push(line),
    findBrowser: () => "/invented/browser",
    openWindow: (command, args) => {
      windows.push({ command, args });
      return { once: () => undefined, kill: () => undefined };
    },
    openDefault: (url) => defaults.push(url),
    ...over,
  });
  return { code, out, err, windows, defaults };
}

describe("asking whether Oculus already runs (S-034e)", () => {
  it("answers not running when there is no lock, and makes none", async () => {
    expect(await probeLock(folder)).toEqual({ kind: "free" });
    const result = await probe();
    expect(result).toMatchObject({ code: NOT_RUNNING, out: [], err: [], windows: [] });
    expect(existsSync(lockFile())).toBe(false);
  });

  it("answers not running for a missing settings folder", async () => {
    const result = await probe({ env: { OCULUS_DESKTOP_HOME: join(folder, "not-made") } });
    expect(result.code).toBe(NOT_RUNNING);
    expect(existsSync(join(folder, "not-made"))).toBe(false);
  });

  it("leaves a stale lock where it is for the launcher to take", async () => {
    const port = await anyFreePort();
    writeLock({
      pid: 1,
      token,
      database: DATABASE,
      started: Date.now(),
      url: `http://127.0.0.1:${String(port)}/`,
    });
    const before = readFileSync(lockFile(), "utf8");
    expect((await probe()).code).toBe(NOT_RUNNING);
    expect(readFileSync(lockFile(), "utf8")).toBe(before);
  });

  it("opens nothing for a program on the lock's port that doesn't know the token", async () => {
    const impostor = await instanceServer(() => ({ proof: "0".repeat(64) }));
    try {
      writeLock({ pid: 1, token, database: DATABASE, started: Date.now(), url: impostor.url });
      const result = await probe();
      expect(result).toMatchObject({ code: NOT_RUNNING, windows: [], defaults: [] });
    } finally {
      await impostor.close();
    }
  });

  it("says a start is still starting, and changes nothing", async () => {
    const child = spawn(process.execPath, ["-e", "setTimeout(() => {}, 30000)"], {
      stdio: "ignore",
    });
    try {
      writeLock({ pid: child.pid, token, database: DATABASE, started: Date.now() });
      const result = await probe();
      expect(result.code).toBe(4);
      expect(result.out.join("\n")).toMatch(/already starting/);
      expect(result.windows).toEqual([]);
    } finally {
      child.kill();
      await new Promise((resolve) => child.once("exit", resolve));
    }
  });

  it("says a running Oculus that's slow to answer is busy", async () => {
    const slow = await instanceServer(
      (challenge) => ({ proof: instanceProof(token, challenge) }),
      1500,
    );
    try {
      writeLock({ pid: 1, token, database: DATABASE, started: Date.now(), url: slow.url });
      const result = await probe({ timeoutMs: 200 });
      expect(result.code).toBe(4);
      expect(result.out.join("\n")).toMatch(/busy/);
      expect(result.windows).toEqual([]);
    } finally {
      await slow.close();
    }
  });

  it("opens another window on a running Oculus with the same database", async () => {
    const real = await instanceServer((challenge) => ({ proof: instanceProof(token, challenge) }));
    try {
      writeFileSync(join(folder, "desktop.json"), JSON.stringify({ databaseUrl: DATABASE_URL }));
      writeLock({ pid: 1, token, database: DATABASE, started: Date.now(), url: real.url });
      const before = readFileSync(lockFile(), "utf8");
      const result = await probe();
      expect(result.code).toBe(0);
      expect(result.out.join("\n")).toContain(`already running at ${real.url}`);
      expect(result.windows).toEqual([
        {
          command: "/invented/browser",
          args: appWindowArgs(real.url, windowProfileFolder("linux", {}, folder)),
        },
      ]);
      expect(readFileSync(lockFile(), "utf8")).toBe(before);
      // No app-window browser: the default browser instead.
      const plain = await probe({ findBrowser: () => undefined });
      expect(plain).toMatchObject({ code: 0, windows: [], defaults: [real.url] });
      // Unless it opens in a window of its own, always the person's browser (S-3790).
      const browser = await probe({ env: { OCULUS_DESKTOP_HOME: folder } });
      expect(browser).toMatchObject({ code: 0, windows: [], defaults: [real.url] });
    } finally {
      await real.close();
    }
  });

  it("opens a window when no desktop.json says which database (OCULUS_DATABASE_URL elsewhere)", async () => {
    const real = await instanceServer((challenge) => ({ proof: instanceProof(token, challenge) }));
    try {
      writeLock({ pid: 1, token, database: DATABASE, started: Date.now(), url: real.url });
      expect((await probe()).windows).toHaveLength(1);
    } finally {
      await real.close();
    }
  });

  it("refuses to open a running Oculus that uses another database", async () => {
    const real = await instanceServer((challenge) => ({ proof: instanceProof(token, challenge) }));
    try {
      writeLock({
        pid: 1,
        token,
        database: "other@elsewhere/x",
        started: Date.now(),
        url: real.url,
      });
      const result = await probe({
        env: { OCULUS_DESKTOP_HOME: folder, OCULUS_DATABASE_URL: DATABASE_URL },
      });
      expect(result.code).toBe(OTHER_DATABASE);
      expect(result.err.join("\n")).toMatch(/another database \(other@elsewhere\/x\)/);
      expect(result.windows).toEqual([]);
    } finally {
      await real.close();
    }
  });
});
