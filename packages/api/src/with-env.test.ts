// The shared-hosting settings file's one rule (with-env.ts, D-225): what
// index.php and the cron launcher both read. Every value is invented.
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { parseEnvFile, runWithEnv } from "./with-env.js";

const FILE = [
  "# A comment",
  "",
  "OCULUS_MAIL_FROM_NAME=Invented County Historical Society",
  "OCULUS_SMTP_PASSWORD='p@ss#word!$HOME&more'",
  "  OCULUS_ADMIN_ORIGIN = 'https://oculus.example.org'  ",
  "OCULUS_DATABASE_URL='postgresql://writer:p%40ss%23w@localhost:5432/db'",
  "EMPTY=",
  "QUOTED_EMPTY=''",
  "ONE_QUOTE='",
  "INNER=it's kept",
  "NBSP=\u00a0kept\u00a0",
  "1BAD=skipped",
  "no equals sign",
  "WINDOWS_LINE='crlf'\r",
].join("\n");

describe("the shared-hosting settings file (D-225)", () => {
  it("reads values as written: spaces, # $ ! & @ kept, one pair of single quotes removed", () => {
    expect(parseEnvFile(FILE)).toEqual({
      OCULUS_MAIL_FROM_NAME: "Invented County Historical Society",
      OCULUS_SMTP_PASSWORD: "p@ss#word!$HOME&more",
      OCULUS_ADMIN_ORIGIN: "https://oculus.example.org",
      OCULUS_DATABASE_URL: "postgresql://writer:p%40ss%23w@localhost:5432/db",
      EMPTY: "",
      QUOTED_EMPTY: "",
      ONE_QUOTE: "'",
      INNER: "it's kept",
      NBSP: "\u00a0kept\u00a0",
      WINDOWS_LINE: "crlf",
    });
  });

  it("matches bash for values written NAME='value' (the setup wizard design's format, PR #2)", () => {
    const quoted = [
      "A='Invented County Historical Society'",
      "B='p@ss#word!$HOME&more `x`'",
      "C='postgresql://writer:p%40ss%23w@localhost:5432/db'",
    ].join("\n");
    const dir = mkdtempSync(join(tmpdir(), "oculus-env-"));
    const file = join(dir, "oculus.env");
    writeFileSync(file, `${quoted}\n`);
    const out = execFileSync(
      "bash",
      ["-c", 'set -a; . "$1"; printf "%s\\0%s\\0%s" "$A" "$B" "$C"', "bash", file],
      { encoding: "utf8" },
    );
    const [a, b, c] = out.split("\0");
    expect(parseEnvFile(quoted)).toEqual({ A: a, B: b, C: c });
  });

  it("runs a command with the file's values, and exits with its code", async () => {
    const dir = mkdtempSync(join(tmpdir(), "oculus-env-"));
    const file = join(dir, "oculus.env");
    const seen = join(dir, "seen.txt");
    writeFileSync(file, "OCULUS_MAIL_FROM_NAME='Invented Society & Friends'\n");
    const script = `require("fs").writeFileSync(${JSON.stringify(seen)}, process.env.OCULUS_MAIL_FROM_NAME); process.exit(3)`;
    const err: string[] = [];
    const code = await runWithEnv(
      [file, "--", process.execPath, "-e", script],
      { PATH: process.env.PATH },
      (line) => err.push(line),
    );
    expect([code, err]).toEqual([3, []]);
    expect(readFileSync(seen, "utf8")).toBe("Invented Society & Friends");
    expect(await runWithEnv([file, "node"], {}, (line) => err.push(line))).toBe(2);
    expect(await runWithEnv([join(dir, "missing"), "--", "node"], {}, () => undefined)).toBe(2);
  });

  it("reads the settings from standard input with -, and gives the command none (T-126)", () => {
    const withEnv = fileURLToPath(new URL("./with-env.ts", import.meta.url));
    const script =
      'let n = 0; process.stdin.on("data", (d) => { n += d.length; }).on("end", () => { console.log(process.env.OCULUS_DATABASE_URL + " " + String(n)); });';
    const r = spawnSync(process.execPath, [withEnv, "-", "--", process.execPath, "-e", script], {
      input: "OCULUS_DATABASE_URL='postgresql://owner:in%40vented@localhost/db'\n",
      encoding: "utf8",
      env: { PATH: process.env.PATH ?? "" },
    });
    expect(r.status).toBe(0);
    expect(r.stdout.trim()).toBe("postgresql://owner:in%40vented@localhost/db 0");
  });
});
