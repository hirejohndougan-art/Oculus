// "Update now" started at once (T-125b, D-435): the update script run
// detached with `--when-due` and only cron's settings (PATH, HOME) and the
// status file's place; false, never a throw, where it can't start. The
// script here is a stand-in that writes what it was given.
import { existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startUpdateJobNow, updateScriptPath } from "./update-start-now.js";

let dir: string;

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "oculus-t125b-"));
});
afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

async function waitFor(file: string): Promise<string> {
  for (let i = 0; i < 100; i++) {
    if (existsSync(file)) {
      const text = readFileSync(file, "utf8");
      if (text.endsWith("done\n")) return text;
    }
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error("the stand-in never ran");
}

describe("startUpdateJobNow (T-125b)", () => {
  it("runs the script with --when-due, cron's settings and the status file's place", async () => {
    const out = join(dir, "ran.txt");
    const script = join(dir, "update.sh");
    writeFileSync(
      script,
      `printf '%s\\n' "$*" "$OCULUS_GIT_UPDATES_STATUS" "\${OCULUS_DATABASE_URL:-none}" "$HOME" done > "${out}"\n`,
    );
    process.env.OCULUS_DATABASE_URL = "postgres://invented@localhost/never";
    try {
      const status = join(dir, "oculus-update-status.json");
      expect(await startUpdateJobNow(status, { script, home: dir })).toBe(true);
      const lines = (await waitFor(out)).split("\n");
      expect(lines.slice(0, 4)).toEqual(["--when-due", status, "none", dir]);
    } finally {
      delete process.env.OCULUS_DATABASE_URL;
    }
  });

  it("starts nothing for a missing script, a link, or a shell that isn't there", async () => {
    const status = join(dir, "s.json");
    expect(await startUpdateJobNow(status, { script: join(dir, "missing.sh") })).toBe(false);
    const real = join(dir, "real.sh");
    writeFileSync(real, "exit 0\n");
    const link = join(dir, "link.sh");
    symlinkSync(real, link);
    expect(await startUpdateJobNow(status, { script: link })).toBe(false);
    expect(
      await startUpdateJobNow(status, { script: real, shell: join(dir, "no-such-shell") }),
    ).toBe(false);
  });

  it("finds the script in the running copy", () => {
    expect(updateScriptPath("/srv/oculus-src")).toBe("/srv/oculus-src/deploy/siteground/update.sh");
  });
});
