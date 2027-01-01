// Oculus with no window of its own (S-3790): the three processes, run for
// real with a stand-in for Oculus.
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { privateTempFolder } from "./desktop-folder.fixtures.js";
import { afterEach, describe, expect, it } from "vitest";
import { LOG_FILE, startInBackground } from "./desktop-background.js";

const MODULE = pathToFileURL(
  fileURLToPath(new URL("./desktop-background.ts", import.meta.url)),
).href;
const started: number[] = [];
const folders: string[] = [];
const made = (prefix: string) => {
  const folder = privateTempFolder(prefix);
  folders.push(folder);
  return folder;
};
afterEach(() => {
  for (const pid of started.splice(0)) {
    try {
      process.kill(pid);
    } catch {
      // Ended already.
    }
  }
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

/** desktop-cli.js's own two lines for `--hold`, and `oculus` for `--tray`. */
function program(folder: string, oculus: string): string {
  const file = join(folder, "program.mjs");
  writeFileSync(
    file,
    `import { holdOculus } from ${JSON.stringify(MODULE)};
if (process.argv[2] === "--hold") process.exitCode = await holdOculus(process.argv[1], process.env);
else { ${oculus} }
`,
  );
  return file;
}
const env = { ...process.env, NODE_OPTIONS: "--experimental-strip-types --no-warnings" };

describe("running with no window", () => {
  it("lets the black window go once Oculus runs, and Oculus stays", async () => {
    const folder = made("oculus-background-");
    const lines: string[] = [];
    const code = await startInBackground({
      program: program(
        folder,
        `console.log("pid " + process.pid);
         process.send({ "oculus-running": "http://127.0.0.1:4780/" });
         setInterval(() => console.log("still here"), 100);`,
      ),
      folder,
      env,
      out: (line) => lines.push(line),
    });
    expect(code).toBe(0);
    expect(lines[0]).toBe("Oculus is running at http://127.0.0.1:4780/");
    const log = () => readFileSync(join(folder, LOG_FILE), "utf8");
    started.push(Number(/pid (\d+)/.exec(log())?.[1]));
    const before = log().length;
    await expect.poll(() => log().length, { timeout: 5000 }).toBeGreaterThan(before);
  });

  it("shows why Oculus didn't start, with its exit code", async () => {
    const folder = made("oculus-background-");
    const lines: string[] = [];
    const code = await startInBackground({
      program: program(folder, `console.error("The invented reason."); process.exitCode = 3;`),
      folder,
      env,
      out: (line) => lines.push(line),
    });
    expect(code).toBe(3);
    expect(lines).toEqual(["The invented reason."]);
  });
});
