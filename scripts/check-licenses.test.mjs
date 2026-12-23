import { Buffer } from "node:buffer";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  checkFonts,
  checkVendored,
  findFontFiles,
  findVendoredFiles,
  isAllowed,
} from "./check-licenses.mjs";

describe("license check (D-002)", () => {
  it.each(["MIT", "ISC", "BSD-3-Clause", "Apache-2.0", "0BSD", "BlueOak-1.0.0"])(
    "allows %s",
    (license) => {
      expect(isAllowed(license)).toBe(true);
    },
  );

  it.each([
    "GPL-3.0",
    "GPL-2.0-only",
    "AGPL-3.0-or-later",
    "LGPL-2.1",
    "MPL-2.0",
    "EPL-2.0",
    "UNLICENSED",
    "SEE LICENSE IN LICENSE.md",
    "",
    "Apache-2.0 WITH LLVM-exception",
  ])("rejects %j", (license) => {
    expect(isAllowed(license)).toBe(false);
  });

  it("rejects a missing license", () => {
    expect(isAllowed(undefined)).toBe(false);
  });

  it("allows a choice when any option is permissive", () => {
    expect(isAllowed("(MIT OR GPL-3.0)")).toBe(true);
    expect(isAllowed("GPL-3.0 OR Apache-2.0")).toBe(true);
  });

  it("requires every part of an AND to be permissive", () => {
    expect(isAllowed("MIT AND BSD-3-Clause")).toBe(true);
    expect(isAllowed("MIT AND GPL-3.0")).toBe(false);
  });

  it("follows SPDX precedence and parentheses", () => {
    // AND binds tighter: GPL-3.0 OR (MIT AND ISC) -> allowed through the right side
    expect(isAllowed("GPL-3.0 OR MIT AND ISC")).toBe(true);
    // (MIT OR GPL) AND LGPL -> LGPL is required, so not allowed
    expect(isAllowed("(MIT OR GPL-3.0) AND LGPL-2.1")).toBe(false);
    expect(isAllowed("(MIT OR GPL-3.0) AND (ISC OR AGPL-3.0)")).toBe(true);
  });

  it("fails closed on malformed expressions", () => {
    expect(isAllowed("(MIT OR")).toBe(false);
    expect(isAllowed("MIT)")).toBe(false);
    expect(isAllowed("MIT ISC")).toBe(false);
    expect(isAllowed("OR MIT")).toBe(false);
  });
});

describe("font files (D-073)", () => {
  const dirs = [];
  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });
  const fontBytes = Buffer.from("not really a font");
  const sha = createHash("sha256").update(fontBytes).digest("hex");
  function tree(manifest, { license = true } = {}) {
    const root = mkdtempSync(join(tmpdir(), "oculus-fonts-"));
    dirs.push(root);
    const fonts = join(root, "public", "fonts");
    mkdirSync(fonts, { recursive: true });
    writeFileSync(join(fonts, "a.woff2"), fontBytes);
    if (license) writeFileSync(join(fonts, "OFL.txt"), "SIL Open Font License 1.1");
    if (manifest !== undefined) writeFileSync(join(fonts, "FONTS.json"), manifest);
    // Fonts inside dependencies and builds are not the repository's.
    mkdirSync(join(root, "node_modules", "x"), { recursive: true });
    writeFileSync(join(root, "node_modules", "x", "b.ttf"), "dependency font");
    return root;
  }
  const entry = (over = {}) =>
    JSON.stringify({
      files: { "a.woff2": { license: "OFL-1.1", licenseFile: "OFL.txt", sha256: sha, ...over } },
    });

  it("passes a listed OFL-1.1 font with its license text and hash", () => {
    const root = tree(entry());
    expect(findFontFiles(root)).toHaveLength(1);
    expect(checkFonts(root)).toEqual([]);
  });

  it("refuses an unlisted font, a copyleft font, a missing license text and a changed file", () => {
    expect(checkFonts(tree(undefined))[0]).toMatch(/not listed/);
    expect(checkFonts(tree("{"))[0]).toMatch(/can't be read/);
    expect(checkFonts(tree(entry({ license: "GPL-3.0" })))[0]).toMatch(/not allowed/);
    expect(checkFonts(tree(entry(), { license: false }))[0]).toMatch(/license text/);
    expect(checkFonts(tree(entry({ licenseFile: "../OFL.txt" })))[0]).toMatch(/license text/);
    expect(checkFonts(tree(entry({ sha256: "0".repeat(64) })))[0]).toMatch(/SHA-256/);
  });

  it("keeps OFL-1.1 out of the dependency rule", () => {
    expect(isAllowed("OFL-1.1")).toBe(false);
  });

  it("finds the admin's fonts in this repository, all passing", () => {
    const root = join(import.meta.dirname, "..");
    expect(findFontFiles(root).length).toBeGreaterThan(0);
    expect(checkFonts(root)).toEqual([]);
  });
});

describe("vendored WebAssembly (S-057, D-125)", () => {
  const dirs = [];
  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });
  const wasmBytes = Buffer.from([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0]);
  const sha = createHash("sha256").update(wasmBytes).digest("hex");
  function tree(manifest, { license = true } = {}) {
    const root = mkdtempSync(join(tmpdir(), "oculus-vendored-"));
    dirs.push(root);
    const vendor = join(root, "vendor", "x");
    mkdirSync(vendor, { recursive: true });
    writeFileSync(join(vendor, "x.wasm"), wasmBytes);
    if (license) writeFileSync(join(vendor, "COPYING"), "BSD-3-Clause");
    writeFileSync(join(vendor, "PATENTS"), "patent grant");
    if (manifest !== undefined) writeFileSync(join(vendor, "VENDORED.json"), manifest);
    // A dependency's own WebAssembly is checked as the dependency.
    mkdirSync(join(root, "node_modules", "y"), { recursive: true });
    writeFileSync(join(root, "node_modules", "y", "y.wasm"), wasmBytes);
    return root;
  }
  const entry = (over = {}) =>
    JSON.stringify({
      files: {
        "x.wasm": {
          license: "BSD-3-Clause AND MIT",
          licenseFiles: ["COPYING", "PATENTS"],
          sha256: sha,
          ...over,
        },
      },
    });

  it("passes a listed file under a code license with its license texts and hash", () => {
    const root = tree(entry());
    expect(findVendoredFiles(root)).toHaveLength(1);
    expect(checkVendored(root)).toEqual([]);
  });

  it("refuses an unlisted, copyleft, font-only-licensed, unexplained or changed file", () => {
    expect(checkVendored(tree(undefined))[0]).toMatch(/not listed in a VENDORED.json/);
    expect(checkVendored(tree("{"))[0]).toMatch(/can't be read/);
    expect(checkVendored(tree(entry({ license: "LGPL-2.1" })))[0]).toMatch(/not allowed/);
    expect(checkVendored(tree(entry({ license: "OFL-1.1" })))[0]).toMatch(/not allowed/);
    expect(checkVendored(tree(entry(), { license: false }))[0]).toMatch(/license text/);
    expect(checkVendored(tree(entry({ licenseFiles: [] })))[0]).toMatch(/license text/);
    expect(checkVendored(tree(entry({ licenseFiles: ["../COPYING"] })))[0]).toMatch(/license text/);
    expect(checkVendored(tree(entry({ sha256: "0".repeat(64) })))[0]).toMatch(/SHA-256/);
  });

  it("takes a US Government work for a schema file only, never for WebAssembly (D-545)", () => {
    const government = entry({ license: "LicenseRef-US-Government-Work" });
    expect(checkVendored(tree(government))[0]).toMatch(/not allowed/);
    const root = tree(undefined);
    const vendor = join(root, "vendor", "x");
    const schema = Buffer.from("<xs:schema/>");
    writeFileSync(join(vendor, "x.xsd"), schema);
    const listing = (license) =>
      JSON.stringify({
        files: {
          "x.wasm": { license: "BSD-3-Clause", licenseFile: "COPYING", sha256: sha },
          "x.xsd": {
            license,
            licenseFile: "COPYING",
            sha256: createHash("sha256").update(schema).digest("hex"),
          },
        },
      });
    writeFileSync(join(vendor, "VENDORED.json"), listing("LicenseRef-US-Government-Work"));
    expect(checkVendored(root)).toEqual([]);
    writeFileSync(join(vendor, "VENDORED.json"), listing("LicenseRef-Anything-Else"));
    expect(checkVendored(root)[0]).toMatch(/x\.xsd: license .* not allowed/);
  });

  it("finds the EAD3, MARCXML and PREMIS schemas, the WebP decoder and the OCR models in this repository, passing", () => {
    const root = join(import.meta.dirname, "..");
    expect(
      findVendoredFiles(root)
        .map((file) => file.slice(root.length + 1))
        .sort(),
    ).toEqual([
      join("packages", "api", "vendor", "tessdata", "eng.traineddata"),
      join("packages", "api", "vendor", "tessdata", "spa.traineddata"),
      join("packages", "core", "vendor", "ead3", "ead3.xsd"),
      join("packages", "core", "vendor", "marcxml", "MARC21slim.xsd"),
      join("packages", "core", "vendor", "mods", "mods-3-8.xsd"),
      join("packages", "core", "vendor", "premis", "premis-v3-0.xsd"),
      join("packages", "service", "vendor", "libwebp", "webp_dec.wasm"),
      join("packages", "service", "vendor", "schemas", "mets.xsd"),
      join("packages", "service", "vendor", "schemas", "premis-v3-0.xsd"),
      join("packages", "service", "vendor", "schemas", "xlink-attributes.xsd"),
    ]);
    expect(checkVendored(root)).toEqual([]);
  });

  // S-068 (D-184): someone else's schema file needs its license listed too.
  // T-117c (D-438): a Tesseract model is someone else's work, listed the same way.
  it.each(["ead.xsd", "ead3.rng", "ead3.rnc", "EAD.DTD", "ead.sch", "fra.traineddata"])(
    "refuses the schema file %s until it is listed with an allowed license",
    (name) => {
      const root = tree(entry());
      const folder = join(root, "vendor", "schemas");
      mkdirSync(folder);
      const bytes = Buffer.from("<schema/>");
      writeFileSync(join(folder, name), bytes);
      expect(checkVendored(root)).toEqual([
        `${join("vendor", "schemas", name)}: not listed in a VENDORED.json beside it`,
      ]);
      const listed = (license) =>
        writeFileSync(
          join(folder, "VENDORED.json"),
          JSON.stringify({
            files: {
              [name]: {
                license,
                licenseFile: "LICENSE",
                sha256: createHash("sha256").update(bytes).digest("hex"),
              },
            },
          }),
        );
      listed("CC0-1.0");
      expect(checkVendored(root)[0]).toMatch(/license text/);
      writeFileSync(join(folder, "LICENSE"), "CC0 1.0 Universal");
      expect(checkVendored(root)).toEqual([]);
      listed("CC-BY-NC-4.0");
      expect(checkVendored(root)[0]).toMatch(/not allowed/);
    },
  );
});
