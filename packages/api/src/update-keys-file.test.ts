// The publisher's public update keys shipped in the repository (S-150,
// Q-26: B). The variable wins over the file and `none` trusts nothing; an
// empty or missing file trusts nothing; anything shaped like a private key,
// a malformed line, too many keys, a link, a folder or a huge file is
// refused, naming the line but never its text; and the file the repository
// ships parses and holds no private key.
import { mkdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { generateKeyPairSync } from "node:crypto";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  MAX_UPDATE_KEYS_FILE_BYTES,
  UPDATE_KEYS_FILE,
  parseUpdateKeysFile,
  readUpdateKeysFile,
  trustedUpdateKeys,
} from "./update-keys-file.js";
import { updateKeysFromEnv, updateManagerFromEnv } from "./update-manager.js";
import { PackageError, generateSigningKey } from "./update-package.js";
import { tempDir } from "./update.fixtures.js";

let dir: string;
let file: string;
const main = generateSigningKey();
const backup = generateSigningKey();
const other = generateSigningKey();

beforeEach(async () => {
  dir = await tempDir("keys");
  file = join(dir, "update-keys.txt");
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const ids = (keys: readonly { keyId: string }[] | undefined) => keys?.map((k) => k.keyId);

function refused(fn: () => unknown, code: string): PackageError {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(PackageError);
    expect((error as PackageError).code).toBe(code);
    return error as PackageError;
  }
  throw new Error("expected a refusal");
}

describe("the shipped keys file", () => {
  it("trusts nothing when it lists no keys, or is missing", async () => {
    await writeFile(file, "# no keys yet\n\n   \n");
    expect(readUpdateKeysFile(file)).toBeUndefined();
    expect(trustedUpdateKeys(undefined, file)).toBeUndefined();
    await writeFile(file, "");
    expect(readUpdateKeysFile(file)).toBeUndefined();
    expect(readUpdateKeysFile(join(dir, "missing.txt"))).toBeUndefined();
    expect(updateKeysFromEnv({}, join(dir, "missing.txt"))).toBeUndefined();
  });

  it("reads the main and backup keys, with comments, blank lines, CRLF and a BOM", async () => {
    await writeFile(
      file,
      `\uFEFF# main\r\n${main.publicKey}\r\n\r\n  # backup\r\n  ${backup.publicKey}  \r\n${main.publicKey}\r\n`,
    );
    expect(ids(readUpdateKeysFile(file))).toEqual([main.keyId, backup.keyId]);
    expect(ids(trustedUpdateKeys(undefined, file))).toEqual([main.keyId, backup.keyId]);
    expect(ids(trustedUpdateKeys("  ", file))).toEqual([main.keyId, backup.keyId]);
  });

  it("is overridden by OCULUS_UPDATE_KEYS, and `none` trusts nothing", async () => {
    await writeFile(file, `${main.publicKey}\n${backup.publicKey}\n`);
    expect(ids(trustedUpdateKeys(other.publicKey, file))).toEqual([other.keyId]);
    expect(ids(updateKeysFromEnv({ OCULUS_UPDATE_KEYS: other.publicKey }, file))).toEqual([
      other.keyId,
    ]);
    expect(trustedUpdateKeys("none", file)).toBeUndefined();
    expect(trustedUpdateKeys(" NONE ", file)).toBeUndefined();
    expect(updateKeysFromEnv({ OCULUS_UPDATE_KEYS: "none" }, file)).toBeUndefined();
    // A malformed variable is refused, never quietly replaced by the file.
    expect(() => updateKeysFromEnv({ OCULUS_UPDATE_KEYS: "ed25519:nope" }, file)).toThrow(
      /OCULUS_UPDATE_KEYS must list/,
    );
  });

  it("gives the updates folder its keys when the variable is unset, and refuses it with none", async () => {
    await writeFile(file, `${main.publicKey}\n`);
    const m = updateManagerFromEnv({ OCULUS_UPDATE_DIR: "/srv/oculus" }, {}, file);
    expect(m?.home).toBe("/srv/oculus");
    await writeFile(file, "# none yet\n");
    expect(() => updateManagerFromEnv({ OCULUS_UPDATE_DIR: "/srv/oculus" }, {}, file)).toThrow(
      /OCULUS_UPDATE_KEYS must list.*update-keys\.txt/,
    );
    await writeFile(file, `${main.publicKey}\n`);
    expect(() =>
      updateManagerFromEnv(
        { OCULUS_UPDATE_DIR: "/srv/oculus", OCULUS_UPDATE_KEYS: "none" },
        {},
        file,
      ),
    ).toThrow(/OCULUS_UPDATE_KEYS/);
  });
});

describe("attacks and mistakes", () => {
  const pem = () =>
    generateKeyPairSync("ed25519").privateKey.export({ format: "pem", type: "pkcs8" });

  it("refuses a pasted private key in every shape, without echoing it", () => {
    const privatePem = pem();
    const body = privatePem.split("\n")[1] ?? "";
    const jwk = JSON.stringify(generateKeyPairSync("ed25519").privateKey.export({ format: "jwk" }));
    const cases = [
      privatePem,
      `${main.publicKey}\n${privatePem}`,
      body,
      `# ${body}`,
      `# old key:\n# ${privatePem.replace(/\n/g, "\n# ")}`,
      jwk,
      "-----BEGIN OPENSSH PRIVATE KEY-----",
    ];
    for (const text of cases) {
      const e = refused(() => parseUpdateKeysFile(text), "private_key_in_file");
      expect(e.message).toMatch(/line \d+ looks like a private key/);
      expect(e.message).not.toContain(body.slice(0, 20));
      expect(e.message).not.toContain("MC4C");
    }
  });

  it("refuses malformed lines, naming the line number only", () => {
    const secretish = "ed25519:" + "Z".repeat(42) + "!";
    for (const [text, line] of [
      [`${main.publicKey}\n${secretish}`, 2],
      [`${main.publicKey} ${backup.publicKey}`, 1],
      [`${main.publicKey},`, 1],
      ["ed25519:short", 1],
      [`rsa:${"A".repeat(43)}`, 1],
      [`\n\n${main.publicKey.toUpperCase()}x`, 3],
      ["<script>alert(1)</script>", 1],
    ] as const) {
      const e = refused(() => parseUpdateKeysFile(text), "bad_key_file");
      expect(e.message).toContain(`line ${String(line)} `);
      expect(e.message).not.toContain(secretish);
      expect(e.message).not.toContain("script");
    }
  });

  it("refuses more than eight keys", () => {
    const nine = Array.from({ length: 9 }, () => generateSigningKey().publicKey).join("\n");
    refused(() => parseUpdateKeysFile(nine), "bad_key_file");
  });

  it("refuses standard base64's letters, which never reach the key parser", () => {
    refused(() => parseUpdateKeysFile(`ed25519:${"/".repeat(43)}`), "bad_key_file");
    refused(() => parseUpdateKeysFile(`ed25519:${"+".repeat(43)}`), "bad_key_file");
  });

  it.skipIf(process.platform === "win32")("refuses a link, even to a good keys file", async () => {
    const real = join(dir, "real.txt");
    await writeFile(real, `${other.publicKey}\n`);
    await symlink(real, file);
    refused(() => readUpdateKeysFile(file), "bad_key_file");
    expect(() => updateKeysFromEnv({}, file)).toThrow(/update-keys\.txt can't be read/);
  });

  it("refuses a folder and a file too large to be a key list", async () => {
    await mkdir(file);
    refused(() => readUpdateKeysFile(file), "bad_key_file");
    await rm(file, { recursive: true });
    await writeFile(file, `# ${"x".repeat(MAX_UPDATE_KEYS_FILE_BYTES)}\n${other.publicKey}\n`);
    expect(() => updateKeysFromEnv({}, file)).toThrow(/too large/);
  });
});

describe("the file in this repository", () => {
  it("is packages/api/update-keys.txt, parses, and holds public keys only", async () => {
    expect(UPDATE_KEYS_FILE.replace(/\\/g, "/")).toMatch(/\/packages\/api\/update-keys\.txt$/);
    const text = await readFile(UPDATE_KEYS_FILE, "utf8");
    // Throws for a private key or a malformed line: the gate fails before release.
    const keys = parseUpdateKeysFile(text);
    expect((keys ?? []).length).toBeLessThanOrEqual(8);
    expect(text).not.toMatch(/PRIVATE KEY|-----BEGIN|MC4CAQAwBQYDK2Vw/);
  });
});
