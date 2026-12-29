// The "server build" workflow's last step (S-1698), run as it stands in the
// file with a stand-in for `gh` that keeps a release's files in a folder and,
// like GitHub, refuses a name it already has unless told to replace it. Every
// other step needs GitHub's own machines.
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { URL, fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

const WORKFLOW = readFileSync(
  fileURLToPath(new URL("../.github/workflows/server-build.yml", import.meta.url)),
  "utf8",
);

/** The publishing step's script, as GitHub would run it. */
function publishScript() {
  const step = WORKFLOW.slice(WORKFLOW.indexOf("- name: Publish on the rolling release"));
  const lines = step.slice(step.indexOf("run: |\n") + "run: |\n".length).split("\n");
  const end = lines.findIndex((l) => l !== "" && !l.startsWith("          "));
  return (end < 0 ? lines : lines.slice(0, end)).map((l) => l.slice(10)).join("\n");
}

const GH = `#!/usr/bin/env bash
set -euo pipefail
case "$1 $2" in
  "release view") [ "\${4:-}" = --json ] && [[ "$*" == *".assets[].name"* ]] && ls "$STORE"; exit 0 ;;
  "release upload")
    name="$(basename "$4")"
    if [ "$name" = "\${FAIL_ON:-}" ]; then echo "connection reset" >&2; exit 1; fi
    if [ -e "$STORE/$name" ] && [ "\${5:-}" != --clobber ]; then echo "asset under the same name already exists" >&2; exit 1; fi
    cp "$4" "$STORE/$name" ;;
  *) exit 1 ;;
esac
`;

let work;
afterEach(() => {
  rmSync(work, { recursive: true, force: true });
});

const COMMIT = "a".repeat(40);
const NAME = `oculus-build-${COMMIT}.tar.gz`;

function setUp() {
  work = mkdtempSync(path.join(tmpdir(), "oculus-publish-"));
  for (const dir of ["bin", "store", "out"]) mkdirSync(path.join(work, dir));
  writeFileSync(path.join(work, "bin", "gh"), GH);
  chmodSync(path.join(work, "bin", "gh"), 0o755);
}
function built(words) {
  writeFileSync(path.join(work, "out", NAME), words);
  writeFileSync(path.join(work, "out", `${NAME}.sha256`), `sum of ${words}`);
}
const publish = (extra = {}) =>
  spawnSync("bash", ["-c", publishScript()], {
    cwd: work,
    encoding: "utf8",
    env: {
      PATH: `${path.join(work, "bin")}:${process.env.PATH}`,
      STORE: path.join(work, "store"),
      COMMIT,
      ...extra,
    },
  });
const stored = (name) => readFileSync(path.join(work, "store", name), "utf8");

describe("publishing a server build", () => {
  it("finishes when run again after stopping between the checksum and the archive", () => {
    setUp();
    built("first");
    expect(publish({ FAIL_ON: NAME }).status).not.toBe(0);
    expect(existsSync(path.join(work, "store", `${NAME}.sha256`))).toBe(true);
    expect(existsSync(path.join(work, "store", NAME))).toBe(false);
    built("second");
    const again = publish();
    expect(again.stderr).toBe("");
    expect(again.status).toBe(0);
    expect(stored(NAME)).toBe("second");
    // The checksum beside it is this archive's, not the first try's.
    expect(stored(`${NAME}.sha256`)).toBe("sum of second");
  });

  it("never replaces an archive a host may be downloading", () => {
    setUp();
    built("first");
    expect(publish().status).toBe(0);
    built("second");
    const again = publish();
    expect(again.stdout).toContain("Already published.");
    expect(stored(NAME)).toBe("first");
  });

  it("gives up long before GitHub would on a build that hangs", () => {
    expect(WORKFLOW.match(/^ {4}timeout-minutes: \d+$/gm)).toHaveLength(2);
  });
});
