// The handwriting reader for another computer (T-217): a stand-in for the
// kraken command answers as Kraken 7 writes ALTO, and the results file is one
// Oculus takes. No model and no part of Kraken is in the repository.
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { checkReading } from "../packages/core/src/handwriting.ts";

const SCRIPT = fileURLToPath(
  new globalThis.URL("../tools/handwriting/read_handwriting.py", import.meta.url),
);
const ONE = "6a2f4c1e-3b5d-4e7f-8a9b-0c1d2e3f4a5b";
const TWO = "1d2c3b4a-5e6f-4a7b-8c9d-0e1f2a3b4c5d";
let dir;

/** The stand-in: it writes what it was asked beside itself, and fails on the picture marked "blot". */
const KRAKEN = `#!/usr/bin/env python3
import sys
args = sys.argv[1:]
if args == ["--version"]:
    print("kraken, version 7.3")
    sys.exit(0)
with open(__file__ + ".asked", "a") as f:
    f.write(" ".join(args[:1] + args[4:]) + "\\n")
picture, out = args[2], args[3]
if open(picture, "rb").read() == b"blot":
    print("something\\nthe picture is damaged", file=sys.stderr)
    sys.exit(1)
open(out, "w").write('''<?xml version="1.0" encoding="UTF-8"?>
<alto xmlns="http://www.loc.gov/standards/alto/ns-v4#"><Layout><Page WIDTH="1200" HEIGHT="1600" ID="page_0">
<PrintSpace HPOS="0" VPOS="0" WIDTH="1200" HEIGHT="1600"><TextBlock ID="b">
<TextLine ID="l1" HPOS="100" VPOS="200" WIDTH="500" HEIGHT="60">
<Shape><Polygon POINTS="1 1 2 2"/></Shape>
<String ID="s0" CONTENT="Dear" HPOS="100" VPOS="200" WIDTH="200" HEIGHT="60" WC="0.9"><Glyph CONTENT="D" GC="0.9"/></String>
<SP ID="s1" HPOS="300" VPOS="200" WIDTH="20" HEIGHT="60"/>
<String ID="s2" CONTENT="Ada &amp; Co" HPOS="320" VPOS="200" WIDTH="280" HEIGHT="60" WC="0.5"/></TextLine>
<TextLine ID="l2" HPOS="100" VPOS="300" WIDTH="500" HEIGHT="60"><String CONTENT=""/></TextLine>
</TextBlock></PrintSpace></Page></Layout></alto>''')
`;

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "oculus-handwriting-"));
  writeFileSync(join(dir, "kraken"), KRAKEN);
  chmodSync(join(dir, "kraken"), 0o755);
});
afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

function makeSet(name, list, pictures) {
  const file = join(dir, name);
  execFileSync("python3", [
    "-c",
    `import json,sys,zipfile
z=zipfile.ZipFile(sys.argv[1],"w")
z.writestr("pages.json",sys.argv[2])
for n,b in json.loads(sys.argv[3]).items(): z.writestr(n,b)`,
    file,
    JSON.stringify(list),
    JSON.stringify(pictures),
  ]);
  return file;
}
const run = (...args) =>
  spawnSync(
    "python3",
    [SCRIPT, "--kraken", join(dir, "kraken"), "--model", "old hand.mlmodel", ...args],
    {
      encoding: "utf8",
      cwd: dir,
    },
  );
const page = (id, title) => ({ id, file: `pictures/${id}.jpg`, title, languages: "eng" });

describe("reading a set of handwriting on another computer (T-217)", () => {
  it("writes what each page says and where, leaves out one it can't read, and Oculus takes it", () => {
    const set = makeSet(
      "set.zip",
      {
        format: "oculus-handwriting-pages",
        version: 1,
        pages: [page(ONE, "An invented letter"), page(TWO, "A blotted one")],
      },
      { [`pictures/${ONE}.jpg`]: "a picture", [`pictures/${TWO}.jpg`]: "blot" },
    );
    const out = join(dir, "results.json");
    const done = run("--out", out, set);
    expect([done.status, done.stderr]).toEqual([
      0,
      "2 of 2: A blotted one: Kraken couldn't read it: the picture is damaged\n",
    ]);
    const results = JSON.parse(readFileSync(out, "utf8"));
    expect([results.format, results.version, results.pages.length]).toEqual([
      "oculus-handwriting-results",
      1,
      1,
    ]);
    const [{ id, ...reading }] = results.pages;
    expect(id).toBe(ONE);
    expect(checkReading(reading)).toEqual({
      ok: true,
      value: {
        engine: "kraken 7.3 (old hand)",
        width: 1200,
        height: 1600,
        // Three words and two boxes: the line keeps its place, not theirs.
        lines: [{ text: "Dear Ada & Co", box: [100, 200, 500, 60], sure: 63 }],
      },
    });
    expect(readFileSync(join(dir, "kraken.asked"), "utf8").split("\n")[0]).toBe(
      "-a segment -bl ocr -m old hand.mlmodel",
    );
  });

  it("refuses anything that isn't a set from Oculus, and says when kraken is missing", () => {
    const other = makeSet("other.zip", { format: "x", version: 1, pages: [] }, {});
    expect(run(other).status).toBe(1);
    const away = makeSet(
      "away.zip",
      {
        format: "oculus-handwriting-pages",
        version: 1,
        pages: [{ ...page(ONE, "x"), file: "../../etc/passwd" }],
      },
      {},
    );
    expect(run(away).stderr).toContain("names a picture it can't have");
    const none = spawnSync(
      "python3",
      [SCRIPT, "--kraken", join(dir, "no-such"), "--model", "m", other],
      {
        encoding: "utf8",
      },
    );
    expect([none.status, none.stderr.includes("isn't here")]).toEqual([2, true]);
  });
});
