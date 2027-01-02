// The shared-hosting settings file's one rule (with-env.ts, D-225): what
// index.php and the cron launcher both read. Every value is invented.
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import {
  JOBS_WASM_PAGES,
  JOBS_HEAP_MB,
  jobsCommand,
  parseEnvFile,
  runAsCommand,
  runWithEnv,
} from "./with-env.js";
import { JOBS_WASM_PAGES as READER_JOBS_PAGES } from "./worker-memory.js";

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

describe("update.sh reads a setting with parseEnvFile without running with-env as a command (S-329)", () => {
  it("prints no stray usage line", () => {
    // with-env.ts as update.sh meets it: built, an ES module, at <copy>/packages/api/dist/with-env.js.
    const next = mkdtempSync(join(tmpdir(), "oculus-with-env-"));
    const dist = join(next, "packages/api/dist");
    mkdirSync(dist, { recursive: true });
    writeFileSync(join(next, "packages/api/package.json"), '{ "type": "module" }\n');
    const source = readFileSync(fileURLToPath(new URL("./with-env.ts", import.meta.url)), "utf8");
    const built = ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    }).outputText;
    writeFileSync(join(dist, "with-env.js"), built);
    // The very line update.sh runs to read the writer's role from the owner's settings.
    const script = readFileSync(
      fileURLToPath(new URL("../../../deploy/siteground/update.sh", import.meta.url)),
      "utf8",
    );
    const line = script.split("\n").find((l) => l.includes("OCULUS_WRITER_ROLE??"));
    expect(line).toBeDefined();
    const command = (line ?? "")
      .replace(/^\s*WRITER="\$\(owner_text \| /, "")
      .replace(/\)"\s*$/, "");
    const r = spawnSync(
      "bash",
      ["-c", `printf 'OCULUS_WRITER_ROLE=oculus_writer\\n' | ${command}`],
      {
        env: { PATH: process.env.PATH ?? "/usr/bin:/bin", NODE: process.execPath, NEXT: next },
        encoding: "utf8",
      },
    );
    expect(r.stderr).toBe("");
    expect(r.stdout).toBe("oculus_writer");
    expect(r.status).toBe(0);
  });

  it("knows when it is the command run", () => {
    const self = fileURLToPath(new URL("./with-env.ts", import.meta.url));
    const url = new URL("./with-env.ts", import.meta.url).href;
    expect(runAsCommand(["node", self, "a.env", "--", "true"], [], url)).toBe(true);
    expect(runAsCommand(["node", self], ["-e", "import(process.argv[1])"], url)).toBe(false);
    expect(runAsCommand(["node", self], ["--eval=x"], url)).toBe(false);
    expect(runAsCommand(["node", self], ["-p", "1"], url)).toBe(false);
    expect(runAsCommand(["node", "/nowhere/at/all.js"], [], url)).toBe(false);
    expect(runAsCommand(["node"], [], url)).toBe(false);
  });
});

describe("the background jobs' WebAssembly memory on shared hosting (S-1001)", () => {
  const line = (pages: string, script = "packages/api/dist/cgi-cron.js") => [
    "--v8-pool-size=1",
    "--disable-wasm-trap-handler",
    `--wasm-max-mem-pages=${pages}`,
    script,
  ];

  const heap = `--max-old-space-size=${String(JOBS_HEAP_MB)}`;

  it("is made smaller than the host's cron line says, for that command only", () => {
    expect(jobsCommand(line("16384"), {})).toEqual([heap, ...line("2048")]);
    expect(JOBS_WASM_PAGES).toBe(READER_JOBS_PAGES);
    expect(jobsCommand(line("1024"), {})).toEqual([heap, ...line("1024")]);
    expect(jobsCommand(line("16384", "other.js"), {})).toEqual(line("16384", "other.js"));
    expect(jobsCommand(line("16384"), { OCULUS_OCR_MEMORY_MB: "1024" })).toEqual([
      heap,
      ...line("16384"),
    ]);
    expect(jobsCommand([], {})).toEqual([]);
  });

  it("leaves the jobs' heap as the cron line or NODE_OPTIONS says it (S-3810)", () => {
    for (const said of ["--max-old-space-size=1500", "--max_old_space_size=1500"]) {
      expect(jobsCommand([said, ...line("2048")], {})).toEqual([said, ...line("2048")]);
      expect(jobsCommand(line("2048"), { NODE_OPTIONS: `--no-warnings ${said}` })).toEqual(
        line("2048"),
      );
    }
    // With what Node takes before any work, under SiteGround's 1,977 MB.
    expect(JOBS_HEAP_MB + 1040).toBeLessThan(1977 - 100);
  });

  it("reaches the command it starts", async () => {
    const dir = mkdtempSync(join(tmpdir(), "oculus-with-env-"));
    try {
      const seen = join(dir, "seen");
      const script = join(dir, "cgi-cron.js");
      writeFileSync(join(dir, "oculus.env"), `SEEN='${seen}'\n`);
      writeFileSync(
        script,
        'require("node:fs").writeFileSync(process.env.SEEN, process.execArgv.join(" ") + " " + ' +
          'String(require("node:v8").getHeapStatistics().heap_size_limit < 900 * 1024 * 1024));',
      );
      const code = await runWithEnv(
        [join(dir, "oculus.env"), "--", process.execPath, "--wasm-max-mem-pages=16384", script],
        { PATH: process.env.PATH },
        () => undefined,
      );
      expect(code).toBe(0);
      expect(readFileSync(seen, "utf8")).toBe(`${heap} --wasm-max-mem-pages=2048 true`);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
