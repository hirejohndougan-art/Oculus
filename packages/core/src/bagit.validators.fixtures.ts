// The BagIt validators for the tests (T-144b5, D-547): the Library of
// Congress's bagit-python (public domain, CC0) checks a bag against RFC 8493,
// and bagit-profiles-validator (`bagit_profile`, CC0) checks it against
// Oculus's BagIt profile. Both are Python programs installed with pip where
// the test machine allows (`pip install bagit bagit_profile`); tests only,
// never shipped. Where they are missing, the tests that need them say so and
// fall back to Oculus's own RFC checks (`ownBagProblems`).
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

const SCRIPT = `
import json, sys
import bagit, bagit_profile
bag = bagit.Bag(sys.argv[1])
problems = []
try:
    bag.validate()
except bagit.BagValidationError as e:
    problems.append("bagit: " + str(e))
profile = json.load(open(sys.argv[2], encoding="utf-8"))
p = bagit_profile.Profile(profile["BagIt-Profile-Info"]["BagIt-Profile-Identifier"], profile=profile)
if not p.validate(bag):
    problems.extend("profile: " + str(e) for e in p.report.errors)
if len(sys.argv) > 3 and not p.validate_serialization(sys.argv[3]):
    problems.append("profile: serialization")
print(json.dumps(problems))
`;

/** Whether bagit-python and the profile validator are installed here. */
export function pythonBagValidatorsInstalled(): boolean {
  const run = spawnSync("python3", ["-I", "-c", "import bagit, bagit_profile"], {
    encoding: "utf8",
    timeout: 20_000,
  });
  return run.status === 0;
}

/**
 * What bagit-python and the profile validator say is wrong with the bag in
 * `dir` (none when valid); `serialized`, a tar file of it, is checked
 * against the profile's Accept-Serialization too.
 */
export function pythonBagProblems(dir: string, profilePath: string, serialized?: string): string[] {
  const run = spawnSync(
    "python3",
    ["-I", "-c", SCRIPT, dir, profilePath, ...(serialized === undefined ? [] : [serialized])],
    { encoding: "utf8", timeout: 120_000 },
  );
  if (run.status !== 0) return [`validator failed: ${run.stderr.trim().slice(-2000)}`];
  return JSON.parse(run.stdout.trim().split("\n").pop() ?? "[]") as string[];
}

function filesUnder(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...filesUnder(path));
    else out.push(path);
  }
  return out;
}

function manifestOf(text: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const line of text.split("\n")) {
    if (line === "") continue;
    const m = /^([0-9a-f]+)[ \t]+(.+)$/.exec(line);
    if (m === null) throw new Error(`a malformed manifest line: ${line}`);
    const path = (m[2] ?? "").replace(/%0A/g, "\n").replace(/%0D/g, "\r").replace(/%25/g, "%");
    if (map.has(path)) throw new Error(`listed twice: ${path}`);
    map.set(path, m[1] ?? "");
  }
  return map;
}

/** Oculus's own reading of RFC 8493, for machines without bagit-python. */
export function ownBagProblems(dir: string): string[] {
  const problems: string[] = [];
  const all = filesUnder(dir).map((p) => relative(dir, p).split(sep).join("/"));
  const read = (p: string) => readFileSync(join(dir, p));
  if (
    read("bagit.txt").toString("utf8") !==
    "BagIt-Version: 1.0\nTag-File-Character-Encoding: UTF-8\n"
  ) {
    problems.push("bagit.txt");
  }
  const payload = all.filter((p) => p.startsWith("data/"));
  let bytes = 0;
  for (const p of payload) bytes += statSync(join(dir, p)).size;
  const info = read("bag-info.txt").toString("utf8");
  if (!info.includes(`Payload-Oxum: ${String(bytes)}.${String(payload.length)}\n`)) {
    problems.push("Payload-Oxum");
  }
  for (const alg of ["sha512", "sha256"]) {
    const listed = manifestOf(read(`manifest-${alg}.txt`).toString("utf8"));
    if (listed.size !== payload.length) problems.push(`manifest-${alg}: count`);
    for (const p of payload) {
      const sum = createHash(alg).update(read(p)).digest("hex");
      if (listed.get(p) !== sum) problems.push(`manifest-${alg}: ${p}`);
    }
    const tags = manifestOf(read(`tagmanifest-${alg}.txt`).toString("utf8"));
    for (const [p, sum] of tags) {
      if (p.startsWith("tagmanifest-")) problems.push(`tagmanifest-${alg} lists ${p}`);
      if (createHash(alg).update(read(p)).digest("hex") !== sum) {
        problems.push(`tagmanifest-${alg}: ${p}`);
      }
    }
    for (const m of ["manifest-sha512.txt", "manifest-sha256.txt"]) {
      if (!tags.has(m)) problems.push(`tagmanifest-${alg} misses ${m}`);
    }
  }
  return problems;
}
