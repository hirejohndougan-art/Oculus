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

  it("matches localhost for a Unix-domain socket, as libpq does, after the folder itself", async () => {
    const socket = { ...info, host: "/run/postgresql" };
    passwordFile("localhost:5432:oculus:oculus_app:local\n");
    expect(await passwordFromEnvironment(socket)).toBe("local");
    passwordFile(
      "/run/postgresql:5432:oculus:oculus_app:by-folder\nlocalhost:5432:oculus:oculus_app:local\n",
    );
    expect(await passwordFromEnvironment(socket)).toBe("by-folder");
    // Not for a TCP host.
    passwordFile("localhost:5432:oculus:oculus_app:local\n");
    expect(await passwordFromEnvironment(info)).toBeUndefined();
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
    // The test server listens on a socket only: libpq's localhost rule.
    passwordFile(`localhost:*:*:postgres:${PASSWORD}\n`);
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
