// Tests for passwordFromEnvironment (S-034d item 9, D-127): the password
// file is read by Oculus, not by pg's deprecated pgpass path.
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { openDatabase } from "./client.js";
import { passwordFromEnvironment } from "./password-file.js";
import { sql } from "./sql.js";

const ORIGINAL = { file: process.env.PGPASSFILE, password: process.env.PGPASSWORD };
function restore(name: "PGPASSFILE" | "PGPASSWORD", value: string | undefined): void {
  if (value === undefined) Reflect.deleteProperty(process.env, name);
  else process.env[name] = value;
}

let folder: string;
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "oculus-pgpass-"));
  Reflect.deleteProperty(process.env, "PGPASSWORD");
  process.env.PGPASSFILE = join(folder, "pgpass");
});
afterEach(() => {
  restore("PGPASSFILE", ORIGINAL.file);
  restore("PGPASSWORD", ORIGINAL.password);
  rmSync(folder, { recursive: true, force: true });
});

function passwordFile(text: string): void {
  writeFileSync(join(folder, "pgpass"), text, { mode: 0o600 });
}

const info = { host: "db.invalid", port: 5432, database: "oculus", user: "oculus_app" };

describe("passwordFromEnvironment", () => {
  it("finds the matching line of the password file", async () => {
    passwordFile(
      [
        "db.invalid:5432:oculus:someone_else:wrong",
        "db.invalid:5432:oculus:oculus_app:invented\\:pass",
        "*:*:*:*:fallback",
      ].join("\n") + "\n",
    );
    expect(await passwordFromEnvironment(info)).toBe("invented:pass");
    expect(await passwordFromEnvironment({ ...info, user: "other" })).toBe("fallback");
  });

  it("prefers PGPASSWORD, as libpq and pg do", async () => {
    passwordFile("*:*:*:*:from-file\n");
    process.env.PGPASSWORD = "from-variable";
    expect(await passwordFromEnvironment(info)).toBe("from-variable");
  });

  it("gives nothing for a missing file or no matching line", async () => {
    expect(await passwordFromEnvironment(info)).toBeUndefined();
    passwordFile("elsewhere.invalid:5432:oculus:oculus_app:x\n");
    expect(await passwordFromEnvironment(info)).toBeUndefined();
  });

  it.runIf(process.platform !== "win32")(
    "ignores a file others can read, as libpq does",
    async () => {
      passwordFile("*:*:*:*:exposed\n");
      chmodSync(join(folder, "pgpass"), 0o644);
      expect(await passwordFromEnvironment(info)).toBeUndefined();
    },
  );

  it("looks a socket in a usual default folder up as localhost, first match, as libpq (Stage 2 review)", async () => {
    const socket = { ...info, host: "/run/postgresql" };
    passwordFile("localhost:5432:oculus:oculus_app:local\n");
    expect(await passwordFromEnvironment(socket)).toBe("local");
    // First match wins in one pass: the localhost line, not a later `*` one.
    passwordFile("localhost:5432:oculus:oculus_app:right\n*:*:*:*:other\n");
    expect(await passwordFromEnvironment(socket)).toBe("right");
    expect(await passwordFromEnvironment({ ...info, host: "/var/run/postgresql/" })).toBe("right");
    // Another socket folder is looked up by its own path: no localhost password goes to it.
    passwordFile("localhost:5432:oculus:oculus_app:local\n");
    expect(await passwordFromEnvironment({ ...info, host: "/tmp/other-cluster" })).toBeUndefined();
    passwordFile("/tmp/other-cluster:5432:oculus:oculus_app:own\n");
    expect(await passwordFromEnvironment({ ...info, host: "/tmp/other-cluster" })).toBe("own");
    // Not for a TCP host.
    passwordFile("localhost:5432:oculus:oculus_app:local\n");
    expect(await passwordFromEnvironment(info)).toBeUndefined();
  });

  it("takes an empty PGPASSWORD as unset, as libpq does", async () => {
    passwordFile("*:*:*:*:from-file\n");
    process.env.PGPASSWORD = "";
    expect(await passwordFromEnvironment(info)).toBe("from-file");
  });
});

describe("a connection with its password in the password file", () => {
  const PASSWORD = "invented-server-password";
  let server: { url: string; stop: () => void };
  const warnings: string[] = [];
  const onWarning = (warning: Error): void => {
    warnings.push(warning.message);
  };

  beforeAll(async () => {
    const helper = (await import(
      join(
        dirname(fileURLToPath(import.meta.url)),
        "..",
        "..",
        "..",
        "scripts",
        "test-database.mjs",
      )
    )) as {
      findPostgresBin: () => string | undefined;
      startTestDatabase: (o: { bin: string; log: () => void; password: string }) => {
        url: string;
        stop: () => void;
      };
    };
    const bin = helper.findPostgresBin();
    if (bin === undefined) throw new Error("No initdb and pg_ctl for a password server.");
    server = helper.startTestDatabase({ bin, log: () => undefined, password: PASSWORD });
    process.on("warning", onWarning);
  }, 120_000);
  afterAll(() => {
    process.off("warning", onWarning);
    server.stop();
  });

  it("signs in with it, with no deprecation warning from pg", async () => {
    // The test server listens on a socket in a folder of its own, not a
    // usual default one, so (as in libpq) its line names that folder.
    // (This line said localhost before the Stage 2 review: only libpq's
    // default socket folder is looked up as localhost.)
    const socketFolder = new URL(server.url).searchParams.get("host") ?? "";
    passwordFile(`${socketFolder.replace(/:/g, "\\:")}:*:*:postgres:${PASSWORD}\n`);
    const db = openDatabase(server.url, { max: 1 });
    try {
      const rows = await db.rows<{ one: number }>(sql`SELECT 1 AS one`);
      expect(rows[0]?.one).toBe(1);
    } finally {
      await db.close();
    }
    await new Promise((r) => setTimeout(r, 50));
    expect(warnings.filter((w) => /pgpass/i.test(w))).toEqual([]);
  });

  it("is refused without it", async () => {
    passwordFile(`localhost:*:*:postgres:wrong\n`);
    const db = openDatabase(server.url, { max: 1 });
    try {
      await expect(db.rows(sql`SELECT 1`)).rejects.toThrow();
    } finally {
      await db.close();
    }
  });
});
