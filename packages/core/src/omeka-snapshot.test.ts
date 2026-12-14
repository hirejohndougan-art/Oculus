import { describe, expect, it } from "vitest";
import {
  MAX_OMEKA_PROBLEMS,
  newOmekaManifest,
  omekaOriginalFile,
  omekaPageFile,
  omekaSource,
  validateOmekaManifest,
  withOmekaProblem,
} from "./omeka-snapshot.js";

describe("omekaSource", () => {
  it("keeps the scheme, host and path only", () => {
    expect(omekaSource("https://archive.example.org/omeka/api/")).toBe(
      "https://archive.example.org/omeka",
    );
    expect(
      omekaSource("https://who:secret@archive.example.org/?key_identity=a&key_credential=b#x"),
    ).toBe("https://archive.example.org");
    expect(omekaSource("http://127.0.0.1:8080/omeka")).toBe("http://127.0.0.1:8080/omeka");
  });
  it("refuses anything that isn't an http or https address", () => {
    for (const bad of ["", "ftp://example.org", "not an address", 5, null, "x".repeat(2001)]) {
      expect(omekaSource(bad)).toBeUndefined();
    }
  });
});

describe("the manifest", () => {
  const fresh = newOmekaManifest("https://archive.example.org", "2026-12-14T10:00:00.000Z", 25);

  it("round-trips through JSON", () => {
    const m = withOmekaProblem(
      {
        ...fresh,
        files: { "30": { bytes: 12, sha256: "a".repeat(64) } },
        resources: { ...fresh.resources, items: { pages: 2, count: 30, done: true, total: 30 } },
      },
      { code: "file_missing", resource: "media", id: 32 },
    );
    const back = validateOmekaManifest(JSON.parse(JSON.stringify(m)));
    expect(back).toEqual({ ok: true, value: m });
  });

  it("refuses a source holding a key, another format, bad files and bad counts", () => {
    const withKey = { ...fresh, source: "https://archive.example.org/?key_credential=x" };
    expect(validateOmekaManifest(withKey).ok).toBe(false);
    expect(validateOmekaManifest({ ...fresh, format: "other" }).ok).toBe(false);
    expect(validateOmekaManifest({ ...fresh, version: 2 }).ok).toBe(false);
    expect(validateOmekaManifest({ ...fresh, perPage: 0 }).ok).toBe(false);
    expect(
      validateOmekaManifest({ ...fresh, files: { "../x": { bytes: 1, sha256: "a".repeat(64) } } })
        .ok,
    ).toBe(false);
    expect(
      validateOmekaManifest({ ...fresh, files: { "3": { bytes: 1, sha256: "nope" } } }).ok,
    ).toBe(false);
    expect(
      validateOmekaManifest({
        ...fresh,
        resources: { ...fresh.resources, items: { pages: -1, count: 0, done: false } },
      }).ok,
    ).toBe(false);
    expect(
      validateOmekaManifest({ ...fresh, resources: { ...fresh.resources, users: {} } }).ok,
    ).toBe(false);
    expect(validateOmekaManifest([]).ok).toBe(false);
  });

  it("keeps at most MAX_OMEKA_PROBLEMS problems but counts them all", () => {
    let m = fresh;
    for (let i = 0; i < MAX_OMEKA_PROBLEMS + 5; i += 1)
      m = withOmekaProblem(m, { code: "file_missing" });
    expect(m.problems).toHaveLength(MAX_OMEKA_PROBLEMS);
    expect(m.problemCount).toBe(MAX_OMEKA_PROBLEMS + 5);
  });

  it("names its files", () => {
    expect(omekaPageFile("items", 3)).toBe("items/page-0003.json");
    expect(omekaOriginalFile(30)).toBe("files/30");
  });
});
