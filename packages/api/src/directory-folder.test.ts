// The repository's own add-on directory (T-123c, D-283): every file in
// `directory/` is listed in its index with its exact size and SHA-256, and
// passes the install check its kind gets on a server (core's parsePack for
// a pack, parseTheme for a theme), so the gate runs D-132's theme check and
// D-283's pack check on every addition. The index is signed at release
// (S-521); here it is checked as the signed bytes will be.
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { parseTheme } from "@oculus/core";
import { parsePack } from "@oculus/core/packs";
import { DIRECTORY_FORMAT, DIRECTORY_FORMAT_VERSION } from "./directory.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "directory");

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory()
      ? files(path)
      : [relative(ROOT, path).split("\\").join("/")];
  });
}

interface Entry {
  kind: string;
  key: string;
  name: string;
  version: string;
  file: string;
  sha256: string;
  bytes: number;
}

describe("the repository's directory of themes and packs", () => {
  const index = JSON.parse(readFileSync(join(ROOT, "index.json"), "utf8")) as {
    format: string;
    formatVersion: number;
    entries: Entry[];
  };

  it("lists every file, and only files that are there, with their size and SHA-256", () => {
    expect([index.format, index.formatVersion]).toEqual([
      DIRECTORY_FORMAT,
      DIRECTORY_FORMAT_VERSION,
    ]);
    const listed = index.entries.map((e) => e.file).sort();
    const present = files(ROOT)
      .filter((f) => f !== "index.json" && f !== "index.sig" && f !== "README.md")
      .sort();
    expect(listed).toEqual(present);
    for (const e of index.entries) {
      const bytes = readFileSync(join(ROOT, e.file));
      expect([e.file, e.bytes, e.sha256]).toEqual([
        e.file,
        bytes.length,
        createHash("sha256").update(bytes).digest("hex"),
      ]);
      expect(e.file).toBe(`${e.kind}s/${e.key}.json`);
    }
  });

  it("passes the install check a server runs on each file, its key, name and version the index's", () => {
    for (const e of index.entries) {
      const text = readFileSync(join(ROOT, e.file), "utf8");
      const checked = e.kind === "pack" ? parsePack(text) : parseTheme(text);
      expect([e.file, checked.ok ? [] : checked.issues]).toEqual([e.file, []]);
      if (!checked.ok) continue;
      const value = "pack" in checked.value ? checked.value.pack : checked.value;
      expect([value.key, value.name, value.version]).toEqual([e.key, e.name, e.version]);
    }
  });
});
