// Every command starts when it is named through a link (S-1537): Node gives a
// module its real path, so one that compares that with the path as typed
// does nothing at all through `current/` or a linked folder, and still ends
// as if it had worked.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const PACKAGES = fileURLToPath(new URL("../../", import.meta.url));

describe("commands named through a link", () => {
  it("compare the real path of what was started", () => {
    const commands: string[] = [];
    const wrong: string[] = [];
    for (const folder of ["api/src", "db/src"]) {
      for (const name of readdirSync(join(PACKAGES, folder))) {
        if (!name.endsWith(".ts") || name.endsWith(".test.ts")) continue;
        const text = readFileSync(join(PACKAGES, folder, name), "utf8");
        if (!text.includes("import.meta.url === pathToFileURL(")) continue;
        commands.push(name);
        if (!text.includes("import.meta.url === pathToFileURL(realpathSync(")) wrong.push(name);
      }
    }
    expect(commands.length).toBeGreaterThan(20);
    expect(wrong).toEqual([]);
  });
});
