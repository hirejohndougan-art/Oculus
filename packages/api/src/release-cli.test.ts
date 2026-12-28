// The release command (T-060, D-092) on an invented repository: a package
// holds the built workspace packages (also as real copies where Node looks
// for them), the migrations, the built admin and the production
// dependencies only, never development ones or links; keygen, pack, verify
// and a first install work end to end, written into the change log as made
// on the command line (T-060a); and usage mistakes exit 2.
import { mkdir, readFile, readlink, rm, stat, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { collectRelease, productionDependencies, runReleaseCli } from "./release-cli.js";
import {
  checkSignedManifest,
  parseTrustedKeys,
  sha256Hex,
  verifyPackage,
} from "./update-package.js";
import { checkSignedIndex } from "./directory.js";
import { tempDir, testKey } from "./update.fixtures.js";
import { migrate, openDatabase, sql } from "@oculus/db";
import { freshDatabase } from "../../db/src/test-database.fixtures.js";

let repo: string;
let work: string;

async function put(path: string, text: string) {
  await mkdir(join(repo, path, ".."), { recursive: true });
  await writeFile(join(repo, path), text);
}

const pkg = (deps: Record<string, string> = {}, extra: Record<string, unknown> = {}) =>
  JSON.stringify({ name: "x", version: "0.0.0", dependencies: deps, ...extra });

beforeEach(async () => {
  repo = await tempDir("repo");
  work = await tempDir("work");
  await put(
    "package.json",
    JSON.stringify({ name: "oculus", version: "0.0.0", type: "module", license: "MIT" }),
  );
  await put("LICENSE", "MIT");
  await put("README.md", "# Invented");
  await put("packages/core/package.json", pkg());
  await put("packages/db/package.json", pkg({ "@oculus/core": "0.0.0", pg: "1" }));
  await put("packages/service/package.json", pkg({ "@oculus/db": "0.0.0" }));
  await put("packages/api/package.json", pkg({ fastify: "1", "tesseract.js-core": "7" }));
  await put("packages/admin/package.json", pkg({ react: "1" }));
  for (const p of ["core", "db", "service", "api"])
    await put(`packages/${p}/dist/index.js`, `// ${p}`);
  await put("packages/db/dist/migrate-cli.js", "process.exitCode = 0;");
  await put("packages/db/dist/grant-cli.js", "process.exitCode = 0;");
  await put("packages/api/src/secret-notes.ts", "// source isn't shipped");
  await put("packages/admin/dist/index.html", "<!doctype html>");
  await put("packages/db/migrations/0001_start.sql", "-- start");
  await put("packages/api/fonts/inter-latin-400-normal.woff2", "wOF2");
  await put("packages/api/fonts/FONTS.json", "{}");
  await put("packages/api/update-keys.txt", "# no keys yet\n");
  await put(
    "node_modules/pg/package.json",
    pkg({ "pg-types": "1" }, { optionalDependencies: { "pg-native": "1" } }),
  );
  await put("node_modules/pg/lib/index.js", "// pg");
  await put("node_modules/pg-types/package.json", pkg());
  await put("node_modules/pg-types/index.js", "// pg-types");
  await put("node_modules/fastify/package.json", pkg({ ajv: "2" }));
  await put("node_modules/fastify/fastify.js", "// fastify");
  // A nested copy wins for fastify; the top-level ajv is someone else's.
  await put("node_modules/fastify/node_modules/ajv/package.json", pkg());
  await put("node_modules/fastify/node_modules/ajv/index.js", "// ajv 2");
  await put("node_modules/ajv/package.json", pkg());
  await put("node_modules/tesseract.js-core/package.json", pkg());
  await put("node_modules/tesseract.js-core/LICENSE", "Apache-2.0");
  await put("node_modules/tesseract.js-core/tesseract-core-simd-lstm.js", "// simd lstm");
  await put("node_modules/tesseract.js-core/tesseract-core-simd-lstm.wasm", "wasm");
  await put("node_modules/tesseract.js-core/tesseract-core.wasm.js", "// unused build");
  await put("packages/api/vendor/tessdata/eng.traineddata", "model");
  await put("packages/api/vendor/tessdata/VENDORED.json", "{}");
  await put("packages/service/vendor/libwebp/webp_dec.wasm", "wasm");
  await put("node_modules/react/package.json", pkg());
  await put("node_modules/vitest/package.json", pkg());
  await mkdir(join(repo, "node_modules/@oculus"), { recursive: true });
  await symlink(join(repo, "packages/core"), join(repo, "node_modules/@oculus/core"));
});

afterEach(async () => {
  await rm(repo, { recursive: true, force: true });
  await rm(work, { recursive: true, force: true });
});

describe("what goes in a package", () => {
  it("lists the server's production dependencies, nested ones where Node finds them", async () => {
    expect(await productionDependencies(repo)).toEqual([
      "node_modules/fastify",
      "node_modules/fastify/node_modules/ajv",
      "node_modules/pg",
      "node_modules/pg-types",
      "node_modules/tesseract.js-core",
    ]);
  });

  it("holds the built packages, copies for node_modules, migrations, the public fonts and the admin, nothing else", async () => {
    const names = (await collectRelease(repo, "1.0.0", "2026-11-24T00:00:00Z")).map((f) => f.name);
    expect(names).toEqual(
      expect.arrayContaining([
        "oculus-release.json",
        "package.json",
        "packages/api/dist/index.js",
        "packages/db/migrations/0001_start.sql",
        "node_modules/@oculus/db/migrations/0001_start.sql",
        "packages/api/fonts/inter-latin-400-normal.woff2",
        "packages/api/fonts/FONTS.json",
        "packages/api/update-keys.txt",
        "node_modules/@oculus/api/update-keys.txt",
        "node_modules/@oculus/core/dist/index.js",
        "packages/admin/dist/index.html",
        "node_modules/fastify/fastify.js",
        "node_modules/fastify/node_modules/ajv/index.js",
        "node_modules/pg-types/index.js",
        // T-117c (D-438): the OCR models and the WebP decoder read from disk,
        // and only the engine build Oculus loads.
        "packages/api/vendor/tessdata/eng.traineddata",
        "packages/api/vendor/tessdata/VENDORED.json",
        "node_modules/@oculus/api/vendor/tessdata/eng.traineddata",
        "packages/service/vendor/libwebp/webp_dec.wasm",
        "node_modules/tesseract.js-core/LICENSE",
        "node_modules/tesseract.js-core/tesseract-core-simd-lstm.js",
        "node_modules/tesseract.js-core/tesseract-core-simd-lstm.wasm",
      ]),
    );
    expect(names).not.toContain("node_modules/tesseract.js-core/tesseract-core.wasm.js");
    expect(names.some((n) => n.includes("/src/"))).toBe(false);
    expect(
      names.some((n) => n.startsWith("node_modules/react") || n.startsWith("node_modules/vitest")),
    ).toBe(false);
    expect(names).not.toContain("node_modules/ajv/index.js");
  });

  it("writes the version into the release file and package.json", async () => {
    const files = await collectRelease(repo, "1.2.3", "2026-11-24T00:00:00Z");
    const read = (n: string) =>
      JSON.parse(Buffer.from(files.find((f) => f.name === n)?.data ?? []).toString()) as Record<
        string,
        unknown
      >;
    expect(read("oculus-release.json")).toEqual({
      version: "1.2.3",
      builtAt: "2026-11-24T00:00:00Z",
    });
    expect(read("package.json")).toMatchObject({
      version: "1.2.3",
      scripts: { start: "node packages/api/dist/admin-cli.js" },
    });
  });

  it("refuses a link inside a dependency, and a missing build or dependency", async () => {
    await symlink("/etc/passwd", join(repo, "node_modules/pg/lib/passwd"));
    await expect(collectRelease(repo, "1.0.0", "x")).rejects.toThrow(/link/);
    await rm(join(repo, "node_modules/pg/lib/passwd"));
    await rm(join(repo, "node_modules/pg-types"), { recursive: true });
    await expect(collectRelease(repo, "1.0.0", "x")).rejects.toThrow(/pg-types isn't installed/);
    await rm(join(repo, "packages/admin/dist"), { recursive: true });
    await expect(collectRelease(repo, "1.0.0", "x")).rejects.toThrow(/npm run build/);
  });
});

describe("the commands", () => {
  const lines: string[] = [];
  const out = (l: string) => lines.push(l);
  // The invented repository's packages/api/update-keys.txt lists no keys,
  // so `pack` says `--shipped-keys none` unless a test lists keys there
  // itself (S-150; the S-150 tests below check pack's refusals directly).
  const run = (args: string[], env: Record<string, string> = {}) =>
    runReleaseCli(
      args[0] === "pack" && !args.includes("--shipped-keys")
        ? [...args, "--shipped-keys", "none"]
        : args,
      { INIT_CWD: work, ...env },
      out,
      out,
      repo,
    );
  const runAsTyped = (args: string[], env: Record<string, string> = {}) =>
    runReleaseCli(args, { INIT_CWD: work, ...env }, out, out, repo);

  it("keygen, pack, verify and a first install", async () => {
    lines.length = 0;
    expect(await run(["keygen", "--out", "main.pem"])).toBe(0);
    expect((await stat(join(work, "main.pem"))).mode & 0o777).toBe(0o600);
    const publicKey = /ed25519:[A-Za-z0-9_-]{43}/.exec(lines.join("\n"))?.[0] ?? "";
    expect(await run(["keygen", "--out", "main.pem"])).toBe(1);

    expect(
      await run(["pack", "--key", "main.pem", "--version", "1.0.0", "--notes", "Invented."]),
    ).toBe(0);
    const verified = await verifyPackage(
      join(work, "oculus-1.0.0.zip"),
      parseTrustedKeys(publicKey),
    );
    expect(verified.manifest.notes).toBe("Invented.");
    // T-106 (D-207): the manifest and its signature beside the package, for
    // GitHub, are exactly the package's own and pass the same check.
    const published = checkSignedManifest(
      await readFile(join(work, "oculus-1.0.0.update.json")),
      await readFile(join(work, "oculus-1.0.0.update.sig")),
      parseTrustedKeys(publicKey),
    );
    expect(published.manifest).toEqual(verified.manifest);
    expect(published.keyId).toBe(verified.keyId);
    expect(await run(["pack", "--key", "main.pem", "--version", "1.0.0"])).toBe(1);
    // Under another name the package's control files still carry the version's names (review).
    expect(
      await run(["pack", "--key", "main.pem", "--version", "1.0.1", "--out", "renamed.zip"]),
    ).toBe(0);
    await stat(join(work, "oculus-1.0.1.update.json"));
    await stat(join(work, "oculus-1.0.1.update.sig"));
    // Notes servers would refuse are refused here.
    expect(
      await run(["pack", "--key", "main.pem", "--version", "1.0.2", "--notes", "x".repeat(4001)]),
    ).toBe(2);
    // A mistyped name is said, not left out of what is signed (S-1557).
    lines.length = 0;
    expect(
      await run(["pack", "--key", "main.pem", "--version", "1.0.2", "--note", "Invented"]),
    ).toBe(2);
    expect(lines.join("\n")).toContain("pack has no --note; nothing was done.");
    await expect(stat(join(work, "oculus-1.0.2.zip"))).rejects.toThrow();
    // A leftover control file stops it before anything is written.
    expect(
      await run(["pack", "--key", "main.pem", "--version", "1.0.1", "--out", "again.zip"]),
    ).toBe(1);
    await expect(stat(join(work, "again.zip"))).rejects.toThrow();

    expect(await run(["verify", "oculus-1.0.0.zip"], { OCULUS_UPDATE_KEYS: publicKey })).toBe(0);

    // A release that changes the database needs the writer role named (S-062):
    // without it nothing is changed and nothing is switched.
    const installEnv = {
      OCULUS_UPDATE_KEYS: publicKey,
      OCULUS_DATABASE_URL: "postgresql://owner@db.example.org/invented",
    };
    lines.length = 0;
    expect(await run(["install", "oculus-1.0.0.zip", "--dir", "updates"], installEnv)).toBe(1);
    expect(lines.join("\n")).toMatch(/Refused \(migrations_need_writer_role\)/);
    await expect(readlink(join(work, "updates", "current"))).rejects.toThrow();

    // The invented migrate and grant scripts really run, as child processes.
    expect(
      await run(["install", "oculus-1.0.0.zip", "--dir", "updates"], {
        ...installEnv,
        OCULUS_UPDATE_WRITER_ROLE: "oculus_writer",
      }),
    ).toBe(0);
    expect(await readlink(join(work, "updates", "current"))).toBe(join("releases", "1.0.0"));
    expect(
      await readFile(join(work, "updates", "current", "packages/api/dist/index.js"), "utf8"),
    ).toBe("// api");
    // That database can't be reached, so the change log has no row: it says so.
    expect(lines.join("\n")).toMatch(/couldn't be written into the change log/);
  }, 60_000);

  it("writes a first install into the change log, as made on the command line", async () => {
    const testDb = await freshDatabase();
    try {
      await migrate({ connectionString: testDb.url });
      lines.length = 0;
      await run(["keygen", "--out", "main.pem"]);
      const publicKey = /ed25519:[A-Za-z0-9_-]{43}/.exec(lines.join("\n"))?.[0] ?? "";
      await run(["pack", "--key", "main.pem", "--version", "1.0.0"]);
      lines.length = 0;
      expect(
        await run(["install", "oculus-1.0.0.zip", "--dir", "updates"], {
          OCULUS_UPDATE_KEYS: publicKey,
          OCULUS_DATABASE_URL: testDb.url,
          OCULUS_UPDATE_WRITER_ROLE: "oculus_writer",
        }),
      ).toBe(0);
      expect(lines.join("\n")).not.toMatch(/change log/);
      const db = openDatabase(testDb.url, { max: 1 });
      try {
        expect(
          await db.rows(
            sql`SELECT actor_id, kind, version, from_version FROM public.system_events`,
          ),
        ).toEqual([
          { actor_id: null, kind: "update_installed", version: "1.0.0", from_version: null },
        ]);
      } finally {
        await db.close();
      }
    } finally {
      await testDb.drop();
    }
  }, 60_000);

  it("refuses to verify against other keys", async () => {
    await run(["keygen", "--out", "a.pem"]);
    lines.length = 0;
    await run(["keygen", "--out", "b.pem"]);
    const other = /ed25519:[A-Za-z0-9_-]{43}/.exec(lines.join("\n"))?.[0] ?? "";
    await run(["pack", "--key", "a.pem", "--version", "1.0.0"]);
    lines.length = 0;
    expect(await run(["verify", "oculus-1.0.0.zip"], { OCULUS_UPDATE_KEYS: other })).toBe(1);
    expect(lines.join("\n")).toMatch(/unknown_key/);
  });

  it("trusts the running copy's shipped keys file when OCULUS_UPDATE_KEYS is unset (S-150)", async () => {
    await run(["keygen", "--out", "main.pem"]);
    const mainKey = /ed25519:[A-Za-z0-9_-]{43}/.exec(lines.join("\n"))?.[0] ?? "";
    await run(["pack", "--key", "main.pem", "--version", "1.0.0"]);
    // No keys anywhere: refused, as before.
    lines.length = 0;
    expect(await run(["verify", "oculus-1.0.0.zip"])).toBe(1);
    expect(lines.join("\n")).toMatch(/No update keys/);
    // The publisher's key in the shipped file: trusted.
    await put("packages/api/update-keys.txt", `# main\n${mainKey}\n`);
    expect(await run(["verify", "oculus-1.0.0.zip"])).toBe(0);
    // The variable wins over the file; `none` trusts nothing.
    lines.length = 0;
    await run(["keygen", "--out", "other.pem"]);
    const otherKey = /ed25519:[A-Za-z0-9_-]{43}/.exec(lines.join("\n"))?.[0] ?? "";
    expect(await run(["verify", "oculus-1.0.0.zip"], { OCULUS_UPDATE_KEYS: otherKey })).toBe(1);
    expect(await run(["verify", "oculus-1.0.0.zip"], { OCULUS_UPDATE_KEYS: "none" })).toBe(1);
    // A private key pasted into the file stops the command, without printing it.
    const pem = await readFile(join(work, "main.pem"), "utf8");
    await put("packages/api/update-keys.txt", `${mainKey}\n${pem}`);
    lines.length = 0;
    expect(await run(["verify", "oculus-1.0.0.zip"])).toBe(1);
    expect(lines.join("\n")).toMatch(/private_key_in_file/);
    expect(lines.join("\n")).not.toContain(pem.split("\n")[1] ?? "-");
  });

  it("packs only with a shipped keys file that lists the signing key, or --shipped-keys none (S-150's review)", async () => {
    await run(["keygen", "--out", "main.pem"]);
    const mainKey = /ed25519:[A-Za-z0-9_-]{43}/.exec(lines.join("\n"))?.[0] ?? "";
    lines.length = 0;
    await run(["keygen", "--out", "backup.pem"]);
    const backupKey = /ed25519:[A-Za-z0-9_-]{43}/.exec(lines.join("\n"))?.[0] ?? "";
    const pack = (version: string) =>
      runAsTyped(["pack", "--key", "main.pem", "--version", version]);
    // No keys listed: refused, nothing written.
    lines.length = 0;
    expect(await pack("1.0.0")).toBe(1);
    expect(lines.join("\n")).toMatch(/lists no update keys/);
    await expect(stat(join(work, "oculus-1.0.0.zip"))).rejects.toThrow();
    expect(
      await runAsTyped(["pack", "--key", "main.pem", "--version", "1.0.0", "--shipped-keys", "x"]),
    ).toBe(2);
    // A file without the signing key: refused (the next release would be refused).
    await put("packages/api/update-keys.txt", `${backupKey}\n`);
    lines.length = 0;
    expect(await pack("1.0.0")).toBe(1);
    expect(lines.join("\n")).toMatch(/doesn't list the public key of main\.pem/);
    // A malformed or private-key file: refused before anything is built.
    const pem = await readFile(join(work, "main.pem"), "utf8");
    await put("packages/api/update-keys.txt", `${mainKey}\n${pem}`);
    lines.length = 0;
    expect(await pack("1.0.0")).toBe(1);
    expect(lines.join("\n")).toMatch(/private_key_in_file/);
    await expect(stat(join(work, "oculus-1.0.0.zip"))).rejects.toThrow();
    await put("packages/api/update-keys.txt", `${mainKey}\nnot a key\n`);
    expect(await pack("1.0.0")).toBe(1);
    // collectRelease checks the bytes it ships, too.
    await expect(collectRelease(repo, "1.0.0", "x")).rejects.toThrow(/line 2/);
    // Main and backup listed: packed, and the package carries the file.
    await put("packages/api/update-keys.txt", `# main\n${mainKey}\n# backup\n${backupKey}\n`);
    expect(await pack("1.0.0")).toBe(0);
    const verified = await verifyPackage(join(work, "oculus-1.0.0.zip"), parseTrustedKeys(mainKey));
    expect(verified.manifest.files.map((f) => f.path)).toContain("packages/api/update-keys.txt");
  });

  it("never trusts a key a package brings in its own keys file (S-150)", async () => {
    await run(["keygen", "--out", "main.pem"]);
    const mainKey = /ed25519:[A-Za-z0-9_-]{43}/.exec(lines.join("\n"))?.[0] ?? "";
    lines.length = 0;
    await run(["keygen", "--out", "attacker.pem"]);
    const attackerKey = /ed25519:[A-Za-z0-9_-]{43}/.exec(lines.join("\n"))?.[0] ?? "";
    // The attacker's package lists the attacker's key in its update-keys.txt.
    await put("packages/api/update-keys.txt", `${attackerKey}\n`);
    await run(["pack", "--key", "attacker.pem", "--version", "9.9.9"]);
    // The running copy trusts the publisher's key only.
    await put("packages/api/update-keys.txt", `${mainKey}\n`);
    lines.length = 0;
    expect(await run(["verify", "oculus-9.9.9.zip"])).toBe(1);
    expect(lines.join("\n")).toMatch(/unknown_key/);
    lines.length = 0;
    expect(
      await run(["install", "oculus-9.9.9.zip", "--dir", "updates"], {
        OCULUS_DATABASE_URL: "postgresql://owner@db.example.org/invented",
      }),
    ).toBe(1);
    expect(lines.join("\n")).toMatch(/unknown_key/);
    await expect(readlink(join(work, "updates", "current"))).rejects.toThrow();
  });

  it.each([
    [[]],
    [["pack", "--key"]],
    [["pack", "--key", "k.pem"]],
    [["pack", "--key", "k.pem", "--version", "1.0"]],
    [["dance"]],
  ])("exits 2 for %j", async (args) => {
    expect(await run(args)).toBe(2);
  });
});

describe("signing the directory of themes and packs (S-521)", () => {
  const trusts = (...keys: { publicKey: string }[]) => ({
    OCULUS_UPDATE_KEYS: keys.map((k) => k.publicKey).join(","),
    INIT_CWD: work,
  });
  const pack = (version = "1.0.0") =>
    JSON.stringify({
      format: "oculus-pack",
      formatVersion: 1,
      key: "invented-hours",
      name: "Invented hours",
      version,
      license: "CC0-1.0",
      layoutFormat: 1,
      presets: [
        {
          key: "hours",
          name: "Hours",
          kind: "widget",
          node: {
            id: "hourhead",
            kind: "widget",
            widget: "heading",
            settings: { level: 2, text: "Opening hours" },
          },
        },
      ],
    });
  const index = (text: string, extra: Record<string, unknown> = {}) =>
    JSON.stringify(
      {
        format: "oculus-directory",
        formatVersion: 1,
        entries: [
          {
            kind: "pack",
            key: "invented-hours",
            name: "Invented hours",
            version: "1.0.0",
            file: "packs/invented-hours.json",
            sha256: sha256Hex(Buffer.from(text)),
            bytes: Buffer.byteLength(text),
            ...extra,
          },
        ],
      },
      null,
      2,
    ) + "\n";

  /** Runs the command on the invented repository: its exit code and what it said. */
  async function run(args: string[], env: Record<string, string>) {
    const said: string[] = [];
    const say = (line: string) => said.push(line);
    const code = await runReleaseCli(args, env, say, say, repo);
    return { code, said: said.join("\n") };
  }
  const signature = () => readFile(join(repo, "directory", "index.sig")).catch(() => undefined);
  let key: ReturnType<typeof testKey>;
  let keyFile: string;

  beforeEach(async () => {
    key = testKey();
    keyFile = join(work, "signing.pem");
    await writeFile(keyFile, key.pem);
    await put("directory/README.md", "# Invented");
    await put("directory/packs/invented-hours.json", pack());
    await put("directory/index.json", index(pack()));
  });

  it("writes a signature servers accept, and says when it no longer matches", async () => {
    const env = trusts(key);
    const unsigned = await run(["verify-directory"], env);
    expect([unsigned.code, unsigned.said]).toEqual([
      1,
      "Refused (bad_directory): The directory isn't signed: it has no index.sig.",
    ]);
    const signed = await run(["sign-directory", "--key", keyFile], env);
    expect([signed.code, signed.said]).toEqual([
      0,
      `Signed the directory: 1 file, key ${key.keyId}. Commit directory/index.sig and push it to main; servers read it from there.`,
    ]);
    // As a server reads the two files.
    const sig = (await signature()) ?? Buffer.alloc(0);
    const bytes = await readFile(join(repo, "directory", "index.json"));
    expect(checkSignedIndex(bytes, sig, key.trusted).entries).toHaveLength(1);
    expect((await run(["verify-directory"], env)).code).toBe(0);

    // The index changed, or a file under it did: the signature is of neither.
    await put("directory/index.json", index(pack(), { name: "Another name" }));
    expect((await run(["verify-directory"], env)).said).toContain("bad_signature");
    await put("directory/index.json", index(pack()));
    await put("directory/packs/invented-hours.json", pack("1.0.1"));
    expect((await run(["verify-directory"], env)).said).toContain("isn't the file the index lists");
    // Another publisher's server.
    await put("directory/packs/invented-hours.json", pack());
    expect((await run(["verify-directory"], trusts(testKey()))).said).toContain("unknown_key");
  });

  it("signs nothing with a key servers don't trust, and never prints the key", async () => {
    const refused = await run(["sign-directory", "--key", keyFile], trusts(testKey()));
    expect(refused.code).toBe(1);
    expect(refused.said).toContain("Refused (unknown_key)");
    expect(refused.said).not.toContain("PRIVATE");
    expect(await signature()).toBeUndefined();
  });

  it("signs nothing while the folder isn't what the index says", async () => {
    const sign = async () => {
      const { code, said } = await run(["sign-directory", "--key", keyFile], trusts(key));
      expect([code, await signature()]).toEqual([1, undefined]);
      return said;
    };
    await put("directory/themes/stray.json", "{}");
    expect(await sign()).toContain("doesn't list themes/stray.json");
    await rm(join(repo, "directory", "themes"), { recursive: true });
    await put("directory/index.json", index(pack(), { version: "2.0.0" }));
    expect(await sign()).toContain("another key, name or version");
    await put("directory/index.json", index(pack(), { sha256: "0".repeat(64) }));
    expect(await sign()).toContain("isn't the file the index lists");
    await put("directory/index.json", index(pack()).replaceAll("\n", "\r\n"));
    expect(await sign()).toContain("Windows line ends");
    // A pack a server would refuse.
    const bad = pack().replace("Opening hours", "See https://example.org");
    await put("directory/packs/invented-hours.json", bad);
    await put("directory/index.json", index(bad));
    expect(await sign()).toContain("would be refused");
    await rm(join(repo, "directory", "packs"), { recursive: true });
    expect(await sign()).toContain("isn't there");
    await put("directory/index.json", "{}");
    expect(await sign()).toContain("bad_index");
  });

  it("takes a key to sign and nothing to check", async () => {
    for (const args of [
      ["sign-directory"],
      ["sign-directory", "somewhere", "--key", keyFile],
      ["verify-directory", "--key", keyFile],
      ["sign-directory", "--key", keyFile, "--out", "x"],
    ]) {
      expect([args, (await run(args, trusts(key))).code]).toEqual([args, 2]);
    }
    expect(await signature()).toBeUndefined();
  });
});
