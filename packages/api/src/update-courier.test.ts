// S-330 (D-349): the courier that holds the owner's password in memory until
// the update job listens, so the person may close the Updates tab. It takes
// the message only on its standard input, offers it to the job's socket as
// the browser did, only for the request it was started for, stops at the
// first refusal (never repeating a wrong password), when the request is
// withdrawn or lapses, and leaves no file holding the password. Every value
// is invented.
import { lstatSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  COURIER_FILE,
  courierMessageFrom,
  courierStateFrom,
  readCourierState,
  runCourier,
  runCourierCli,
  startCourier,
} from "./update-courier.js";
import {
  cancelDbUpdateRequest,
  handoffPaths,
  receiveOwnerPassword,
  writeDbUpdateRequest,
  type ReceiveResult,
} from "./update-owner-handoff.js";

const BY = "11111111-2222-4333-8444-555555555555";
const OTHER = "66666666-7777-4888-9999-aaaaaaaaaaaa";
const COMMIT = "a".repeat(40);
const PASSWORD = "Courier p@ss:w/rd#%'!-invented";
const WRITER_URL = "postgresql://oculus_writer:writer-secret@localhost:5432/oculus_db";

let dir: string;
let statusFile: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "oculus-courier-"));
  statusFile = join(dir, "oculus-update-status.json");
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function everyFileText(root: string): string {
  let text = "";
  for (const name of readdirSync(root)) {
    const path = join(root, name);
    const info = lstatSync(path);
    if (info.isDirectory()) text += everyFileText(path);
    else if (info.isFile()) text += readFileSync(path, "latin1");
  }
  return text;
}

let tries = 0;
function receive(): Promise<ReceiveResult> {
  return receiveOwnerPassword({
    statusFile,
    siteEnv: { OCULUS_DATABASE_URL: WRITER_URL },
    checkOwner: (url) => {
      tries += 1;
      return Promise.resolve(
        decodeURIComponent(new URL(url).password) === PASSWORD ? "ok" : "wrong_password",
      );
    },
    log: () => undefined,
  });
}

async function ask(): Promise<string> {
  return (
    await writeDbUpdateRequest(statusFile, { by: BY, commit: COMMIT, hostBackupConfirmed: false })
  ).ticket;
}

const fast = { retryMs: 30 };

describe("the courier", () => {
  it("holds the password until the job listens, then hands it over and is done", async () => {
    tries = 0;
    const ticket = await ask();
    const courier = runCourier({
      statusFile,
      message: { ticket, by: BY, owner: "oculus_owner", password: PASSWORD },
      ...fast,
    });
    // Holding, saying so, before the job starts.
    for (let i = 0; i < 100 && (await readCourierState(statusFile))?.state !== "holding"; i++) {
      await new Promise((r) => setTimeout(r, 10));
    }
    expect(await readCourierState(statusFile)).toMatchObject({
      state: "holding",
      commit: COMMIT,
      stale: false,
    });
    await new Promise((r) => setTimeout(r, 150));
    // The job's run (cron) starts and takes it.
    const received = await receive();
    expect(received.ok).toBe(true);
    if (received.ok) expect(received.ownerEnv).toContain(encodeURIComponent("Courier"));
    expect(await courier).toBe("delivered");
    expect(await readCourierState(statusFile)).toMatchObject({ state: "delivered" });
    expect(tries).toBe(1);
    // No file holds the password (the socket is gone with the run).
    expect(everyFileText(dir)).not.toContain(PASSWORD);
    expect(everyFileText(dir)).not.toContain(ticket);
    expect(lstatSync(join(dir, COURIER_FILE)).mode & 0o777).toBe(0o600);
  });

  it("stops at a wrong password instead of trying it again", async () => {
    tries = 0;
    const ticket = await ask();
    const job = receive();
    for (let i = 0; i < 200; i++) {
      try {
        if (lstatSync(handoffPaths(statusFile).socket).isSocket()) break;
      } catch {
        // not yet
      }
      await new Promise((r) => setTimeout(r, 10));
    }
    const ended = await runCourier({
      statusFile,
      message: { ticket, by: BY, owner: "oculus_owner", password: "not it" },
      ...fast,
    });
    expect(ended).toBe("refused");
    expect(await readCourierState(statusFile)).toMatchObject({
      state: "refused",
      reason: "wrong_password",
    });
    expect(tries).toBe(1);
    await cancelDbUpdateRequest(statusFile);
    expect((await job).ok).toBe(false);
  });

  it("only for the request it was started for: another person's or a guessed ticket holds nothing", async () => {
    const ticket = await ask();
    expect(
      await runCourier({
        statusFile,
        message: { ticket, by: OTHER, owner: "oculus_owner", password: PASSWORD },
        ...fast,
      }),
    ).toBe("withdrawn");
    expect(
      await runCourier({
        statusFile,
        message: { ticket: "x".repeat(43), by: BY, owner: "oculus_owner", password: PASSWORD },
        ...fast,
      }),
    ).toBe("withdrawn");
    // It never said it held anything.
    expect(await readCourierState(statusFile)).toBeNull();
  });

  it("gives up when the request is withdrawn, replaced or lapses", async () => {
    let ticket = await ask();
    let courier = runCourier({
      statusFile,
      message: { ticket, by: BY, owner: "oculus_owner", password: PASSWORD },
      ...fast,
    });
    await new Promise((r) => setTimeout(r, 100));
    await cancelDbUpdateRequest(statusFile);
    expect(await courier).toBe("withdrawn");

    ticket = await ask();
    courier = runCourier({
      statusFile,
      message: { ticket, by: BY, owner: "oculus_owner", password: PASSWORD },
      ...fast,
    });
    await new Promise((r) => setTimeout(r, 100));
    await ask(); // a new request replaces it
    expect(await courier).toBe("withdrawn");

    ticket = await ask();
    let clock = Date.now();
    courier = runCourier({
      statusFile,
      message: { ticket, by: BY, owner: "oculus_owner", password: PASSWORD },
      now: () => clock,
      sleep: () => {
        clock += 31 * 60 * 1000;
        return Promise.resolve();
      },
    });
    expect(await courier).toBe("expired");
  });

  it("a courier that goes quiet is shown as stale, and its file is read strictly", async () => {
    const old = "2026-01-01T00:00:00Z";
    writeFileSync(
      join(dir, COURIER_FILE),
      JSON.stringify({
        version: 1,
        at: old,
        startedAt: old,
        state: "holding",
        commit: COMMIT,
        reason: "",
        request: "0123456789abcdef",
      }),
    );
    expect(await readCourierState(statusFile)).toMatchObject({ state: "holding", stale: true });
    const base = {
      version: 1,
      at: old,
      startedAt: old,
      state: "holding",
      commit: COMMIT,
      reason: "",
      request: "0123456789abcdef",
    };
    expect(courierStateFrom(base)).not.toBeNull();
    expect(courierStateFrom({ ...base, request: "../x" })).toBeNull();
    expect(courierStateFrom({ ...base, password: "x" })).toBeNull();
    expect(courierStateFrom({ ...base, state: "sleeping" })).toBeNull();
    expect(courierStateFrom({ ...base, reason: "<script>" })).toBeNull();
    expect(courierStateFrom({ ...base, commit: "abc" })).toBeNull();
  });
});

describe("the courier's input", () => {
  it("takes exactly the four parts, as the web request checked them", () => {
    const good = { ticket: "t", by: BY, owner: "oculus_owner", password: PASSWORD };
    expect(courierMessageFrom(good)).toEqual(good);
    expect(courierMessageFrom({ ...good, extra: 1 })).toBeNull();
    expect(courierMessageFrom({ ...good, owner: "bad name" })).toBeNull();
    expect(courierMessageFrom({ ...good, password: "a\0b" })).toBeNull();
    expect(courierMessageFrom({ ...good, password: "x".repeat(1025) })).toBeNull();
    expect(courierMessageFrom([good])).toBeNull();
  });

  it("the command reads one line from standard input and refuses anything else", async () => {
    const big = new PassThrough();
    big.end(`${"x".repeat(5000)}\n`);
    expect(await runCourierCli(["--status", statusFile], big)).toBe(2);
    const bad = new PassThrough();
    bad.end("not json\n");
    expect(await runCourierCli(["--status", statusFile], bad)).toBe(2);
    const relative = new PassThrough();
    relative.end("{}\n");
    expect(await runCourierCli(["--status", "oculus-update-status.json"], relative)).toBe(2);
    // A good message for no request: nothing to hold.
    const none = new PassThrough();
    none.end(
      `${JSON.stringify({ ticket: "t", by: BY, owner: "oculus_owner", password: PASSWORD })}\n`,
    );
    expect(await runCourierCli(["--status", statusFile], none)).toBe(1);
  });
});

describe("starting a courier from the web request", () => {
  it("passes the message on standard input only, detached, and waits for its word", async () => {
    // A stand-in courier: records its arguments and environment, then says it holds.
    const script = join(dir, "fake-courier.cjs");
    writeFileSync(
      script,
      `const fs = require("fs");
let input = "";
process.stdin.on("data", (d) => { input += d; });
process.stdin.on("end", () => {
  fs.writeFileSync(${JSON.stringify(join(dir, "seen.json"))}, JSON.stringify({ argv: process.argv.slice(2), env: process.env, gotLine: input.endsWith("\\n") }));
  const at = new Date().toISOString().replace(/\\.\\d{3}Z$/, "Z");
  const ticket = JSON.parse(input).ticket;
  const request = require("crypto").createHash("sha256").update(ticket).digest("hex").slice(0, 16);
  fs.writeFileSync(${JSON.stringify(join(dir, COURIER_FILE))}, JSON.stringify({ version: 1, at, startedAt: at, state: "holding", commit: "${COMMIT}", reason: "", request }));
});
`,
    );
    const ticket = await ask();
    const message = { ticket, by: BY, owner: "oculus_owner", password: PASSWORD };
    const state = await startCourier(statusFile, message, { script });
    expect(state).toMatchObject({ state: "holding", commit: COMMIT });
    const seen = JSON.parse(readFileSync(join(dir, "seen.json"), "utf8")) as {
      argv: string[];
      env: Record<string, string>;
      gotLine: boolean;
    };
    expect(seen.gotLine).toBe(true);
    expect(seen.argv).toEqual(["--status", statusFile]);
    // Started as index.php starts Node on shared hosting: few threads (the review).
    expect(seen.env.UV_THREADPOOL_SIZE).toBe("1");
    expect(JSON.stringify(seen.argv)).not.toContain(PASSWORD);
    expect(JSON.stringify(seen.env)).not.toContain(PASSWORD);
    expect(Object.keys(seen.env).filter((k) => k.startsWith("OCULUS_"))).toEqual([]);
  });

  it("answers null when the host won't start it, or it never says it holds the message, and says so for the request", async () => {
    const ticket = await ask();
    const message = { ticket, by: BY, owner: "oculus_owner", password: PASSWORD };
    expect(
      await startCourier(statusFile, message, { node: join(dir, "no-such-node"), confirmMs: 500 }),
    ).toBeNull();
    const silent = join(dir, "silent.cjs");
    writeFileSync(silent, "setTimeout(() => {}, 60000);\n");
    expect(await startCourier(statusFile, message, { script: silent, confirmMs: 500 })).toBeNull();
    expect(await readCourierState(statusFile)).toMatchObject({ state: "unavailable" });
  });

  it("an old courier ending late never hides the new request's courier", async () => {
    const first = await ask();
    let clock = Date.now();
    const old = runCourier({
      statusFile,
      message: { ticket: first, by: BY, owner: "oculus_owner", password: PASSWORD },
      ...fast,
    });
    await new Promise((r) => setTimeout(r, 80));
    // A new request, and its courier, before the old one notices.
    const second = await ask();
    const fresh = runCourier({
      statusFile,
      message: { ticket: second, by: BY, owner: "oculus_owner", password: PASSWORD },
      now: () => clock,
      sleep: (ms) => {
        clock += ms;
        return new Promise((r) => setTimeout(r, ms));
      },
      retryMs: 30,
    });
    expect(await old).toBe("withdrawn");
    await new Promise((r) => setTimeout(r, 60));
    expect(await readCourierState(statusFile)).toMatchObject({ state: "holding" });
    await cancelDbUpdateRequest(statusFile);
    expect(await fresh).toBe("withdrawn");
  });
});
