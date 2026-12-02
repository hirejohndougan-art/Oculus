// The case check (scripts/check-case.mjs): what clashes on Windows and macOS.
import { describe, expect, it } from "vitest";
import { caseClashes } from "./check-case.mjs";

describe("the case check", () => {
  it("finds paths that differ only by case", () => {
    expect(caseClashes(["a/Foo.md", "a/foo.md", "b/foo.md"])).toEqual([["a/Foo.md", "a/foo.md"]]);
  });

  it("finds modules an extension-less import can't tell apart", () => {
    expect(caseClashes(["src/printouts.ts", "src/Printouts.tsx"])).toEqual([
      ["src/Printouts.tsx", "src/printouts.ts"],
    ]);
    expect(caseClashes(["src/printouts.test.ts", "src/Printouts.test.tsx"])).toEqual([
      ["src/Printouts.test.tsx", "src/printouts.test.ts"],
    ]);
  });

  it("finds folders that differ only by case", () => {
    expect(caseClashes(["src/Records/a.ts", "src/records/b.ts"])).toEqual([]);
    expect(caseClashes(["src/Records/a.ts", "src/records/a.ts"])).toEqual([
      ["src/Records/a.ts", "src/records/a.ts"],
    ]);
  });

  it("leaves alone same-name files with different extensions and the same case", () => {
    expect(caseClashes(["src/a.ts", "src/a.tsx", "src/a.css", "src/A.css.map"])).toEqual([]);
    expect(caseClashes(["src/printoutData.ts", "src/Printouts.tsx"])).toEqual([]);
  });

  it("finds none in this repository", async () => {
    const { execFileSync } = await import("node:child_process");
    const files = execFileSync("git", ["ls-files", "-z"], { encoding: "utf8" })
      .split("\0")
      .filter((p) => p !== "");
    expect(caseClashes(files)).toEqual([]);
  });
});
