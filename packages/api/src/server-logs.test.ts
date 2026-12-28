// The end of the server's log files, cleaned (S-952). Every name, password
// and address here is invented.
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  cleanLogText,
  MAX_LINES,
  MAX_TEXT_CHARS,
  READ_BYTES,
  readServerLog,
  serverLogFile,
} from "./server-logs.js";

let home: string;
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "oculus-logs-"));
});
afterEach(() => {
  rmSync(home, { recursive: true, force: true });
});

describe("a log with one enormous line (S-1553)", () => {
  // Node prints the whole line a crash came from, and a built file is one line.
  it.each([
    ["one word", "a"],
    ["dotted", "a."],
    ["dashed", "x-"],
    ["the word token", "token"],
    ["addresses", "http://"],
    ["a password sign", "p@"],
  ])("is read in a moment, whatever it holds: %s", async (_name, piece) => {
    const long = piece.repeat(Math.floor(READ_BYTES / piece.length) - 100);
    writeFileSync(join(home, "oculus-cgi.log"), `first\n${long}\nlast\n`);
    const started = performance.now();
    const read = await readServerLog({ HOME: home }, "pages");
    expect(performance.now() - started).toBeLessThan(3000);
    expect(read).toMatchObject({ ok: true });
    if (read.ok) expect(read.lines.at(-1)).toBe("last");
  });

  it("shows no part of a secret cut off with a line's end", async () => {
    const secret = "invented-words-of-a-key";
    for (let before = 980; before < 1010; before++) {
      writeFileSync(
        join(home, "oculus-cgi.log"),
        `${"b ".repeat(before / 2)}${secret}${" c".repeat(3000)}\n`,
      );
      const read = await readServerLog({ HOME: home, OCULUS_KEY: secret }, "pages");
      expect(read.ok && read.lines.join("")).not.toContain("invented");
    }
  });
});

describe("what is blanked out", () => {
  const hidden = (line: string, secret: string, env = {}) => {
    const clean = cleanLogText(line, env);
    expect(clean).not.toContain(secret);
    return clean;
  };

  it("takes out sign-ins, passwords, keys and addresses", () => {
    hidden("connect postgresql://owner:pa55%40word@127.0.0.1:5432/db failed", "pa55");
    hidden("GET https://someone:hunter2@files.example/x", "hunter2");
    hidden("GET https://files.example/x?sig=abc123&token=zz", "abc123");
    hidden("OCULUS_SMTP_PASSWORD='two words here'", "words here");
    hidden('{"password":"invented one","ok":true}', "invented one");
    hidden("Authorization: Bearer abcdef123456", "abcdef123456");
    hidden("apiKey=sk-ant-invented", "sk-ant");
    hidden("mail to person@example.org refused", "person@");
    hidden("from 203.0.113.9 refused", "203.0.113.9");
    hidden("from 2001:db8:0:1:2:3:4:5 refused", "2001:db8");
    // Written short, and with a port after them, as Node writes them (S-1553).
    hidden("from 2001:db8::1 refused", "2001:db8");
    hidden("connect ETIMEDOUT 2600:1700:abcd:12::1:443", "2600:1700");
    hidden("connect ECONNREFUSED [2600:1700:abcd:12:1:2:3:4]:443", "abcd:12");
    hidden("connect ETIMEDOUT 2600:1700:abcd:12:1:2:3:4:443", "abcd:12");
    hidden("client ::ffff:203.0.113.9 left", "203.0.113.9");
    hidden("ticket 9f86d081884c7d659a2feaa0c55ad015a3bf4f1b", "9f86d081");
    hidden("cookie Zx9aB3kLmN0pQ7rStUvWxYz12345678AbCd", "Zx9aB3");
    hidden("cd /home/u12-invented/oculus-app", "u12-invented");
    hidden("wrong: short1", "short1", { OCULUS_WRITER_PASSWORD: "short1" });
    hidden("\u001b[31mred\u001b[0m\u0007", "\u001b");
  });

  it("keeps what a crash is read by", () => {
    for (const line of [
      "FATAL ERROR: NewSpace::EnsureCurrentCapacity Allocation failed - JavaScript heap out of memory",
      " 9: 0x1428d78  [/usr/local/nodejs-22/bin/node]",
      "2026-12-24T00:04:03+00:00 index.php: Oculus gave no answer (exit status 6, 0 bytes written, POST).",
      "2026-12-23T23:35:21Z update: now running 5d05125a (was 87f2ec84).",
      "2026-12-24 00:04:03 std::bad_alloc, node::Abort() and 10:20:30",
      "Applied 0700_loan_agreements_and_reminders.sql",
      "record 0b0f7c0e-5d0a-4a54-9a43-2f6f1f1f0002",
      "    at run (/app/packages/api/dist/cgi-cron.js:101:23)",
    ]) {
      expect(cleanLogText(line, {})).toBe(line);
    }
  });
});

describe("reading a log", () => {
  it("gives the last lines, oldest first, and says there are more", async () => {
    writeFileSync(join(home, "oculus-cron.log"), "one\ntwo\nthree\n");
    const read = await readServerLog({ HOME: home }, "jobs", { lines: 2 });
    expect(read).toMatchObject({ ok: true, lines: ["two", "three"], more: true, bytes: 14 });
    const found = await readServerLog({ HOME: home }, "jobs", { contains: "TWO" });
    expect(found).toMatchObject({ ok: true, lines: ["two"], more: false });
  });

  it("reads only the end of a large file and keeps to its limits", async () => {
    const line = "x".repeat(99);
    writeFileSync(
      join(home, "oculus-cgi.log"),
      `the very first\n${`${line}\n`.repeat((READ_BYTES / 100) * 2)}`,
    );
    const read = await readServerLog({ HOME: home }, "pages", { lines: 1_000_000 });
    if (!read.ok) throw new Error("no log");
    expect(read.lines.length).toBeLessThanOrEqual(MAX_LINES);
    expect(read.lines.join("\n").length).toBeLessThanOrEqual(MAX_TEXT_CHARS);
    expect(read.lines.every((l) => l === line)).toBe(true);
    expect(read.more).toBe(true);
    const first = await readServerLog({ HOME: home }, "pages", { contains: "very first" });
    expect(first).toMatchObject({ lines: [], more: true });
  });

  it("never follows a link or opens anything but a file", async () => {
    writeFileSync(join(home, "oculus.env"), "SECRET=1");
    symlinkSync(join(home, "oculus.env"), join(home, "oculus-cgi.log"));
    mkdirSync(join(home, "oculus-cron.log"));
    expect(await readServerLog({ HOME: home }, "pages")).toEqual({ ok: false, code: "no_log" });
    expect(await readServerLog({ HOME: home }, "jobs")).toEqual({ ok: false, code: "no_log" });
    expect(await readServerLog({ HOME: home }, "updates")).toEqual({ ok: false, code: "no_log" });
    expect(await readServerLog({}, "pages")).toEqual({ ok: false, code: "no_log" });
  });

  it("looks where the settings say, by a whole path only", () => {
    expect(serverLogFile({ HOME: "/h", OCULUS_CRON_LOG: "/logs/c.log" }, "jobs")).toBe(
      "/logs/c.log",
    );
    expect(serverLogFile({ HOME: "/h", OCULUS_CRON_LOG: "c.log" }, "jobs")).toBeUndefined();
    expect(serverLogFile({ HOME: "/h" }, "updates")).toBe("/h/oculus-update.log");
  });
});
