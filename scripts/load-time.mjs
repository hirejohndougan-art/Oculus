// How long the server takes to load, measured so the machine it runs on
// doesn't decide the answer (S-550, D-760).
//
// A one-request host starts Oculus afresh for every request, so what counts
// is how long Node takes to read, compile and run the one-file bundle
// (packages/api/dist/cgi.app.bundle.js, S-268). Milliseconds alone would fail on
// a slow or busy computer and pass on a fast one. So each measurement is
// taken next to a yardstick: a made-up module of a fixed size and shape,
// written here from a fixed recipe, which Node loads in the same way, right
// before the bundle. The budget is the bundle's time as a multiple of the
// yardstick's, the middle one of several pairs, and a measurement over the
// budget is taken again before it counts, so one busy moment fails nothing.
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

/** The middle value of a list (the higher middle one of an even list). */
export function median(values) {
  return [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
}

/**
 * The yardstick's text: functions, classes and tables like the server's own
 * code, most never called and some run as the module loads. Always the same
 * text, so its time says how fast the machine is and nothing else. Changing
 * it changes what the budget means: measure and set the budget again.
 */
export function yardstickSource(parts = 6000) {
  const lines = ["const out = [];"];
  for (let i = 0; i < parts; i += 1) {
    const n = String(i);
    lines.push(
      `function read${n}(value, options = {}) {`,
      `  if (value === null || typeof value !== "object") return { ok: false, reason: "not_object_${n}" };`,
      `  const seen = new Set(Object.keys(value));`,
      `  for (const key of seen) if (options.keys !== undefined && !options.keys.includes(key)) return { ok: false, reason: key };`,
      `  return { ok: true, value: { ...value, number: ${n}, label: "Part ${n}" } };`,
      `}`,
      `class Part${n} extends Error { constructor(message) { super(message); this.name = "Part${n}"; } get part() { return ${n}; } }`,
      `const table${n} = Object.freeze({ id: ${n}, name: "Table ${n}", read: read${n}, kind: Part${n}, words: ["a${n}", "b${n}", "c${n}"] });`,
      `out.push(table${n});`,
    );
  }
  lines.push(
    "const byName = new Map(out.map((t) => [t.name, t.read({ id: t.id }, { keys: ['id'] })]));",
    "export const size = byName.size;",
  );
  return `${lines.join("\n")}\n`;
}

/** Milliseconds a fresh Node takes to load one module file. */
export function loadMs(file, run = execFileSync) {
  const out = run(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `const t = performance.now(); await import(${JSON.stringify(pathToFileURL(file).href)}); process.stdout.write(String(performance.now() - t)); process.exit(0);`,
    ],
    {
      encoding: "utf8",
      // Only what Node needs: none of the caller's settings or secrets.
      env: { PATH: process.env.PATH ?? "" },
      stdio: ["ignore", "pipe", "ignore"],
    },
  );
  const ms = Number(out);
  if (!Number.isFinite(ms) || ms <= 0) throw new Error(`No load time for ${file}`);
  return ms;
}

/**
 * The file's load time next to the yardstick's: `pairs` pairs, one after the
 * other, and the middle ratio. The first load of each is thrown away (the
 * files come off the disk, which says nothing about the code).
 */
export function measureLoad(file, { pairs = 7, measure = loadMs } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "oculus-yardstick-"));
  try {
    const yardstick = join(dir, "yardstick.mjs");
    writeFileSync(yardstick, yardstickSource());
    measure(yardstick);
    measure(file);
    const own = [];
    const yard = [];
    const ratios = [];
    for (let i = 0; i < pairs; i += 1) {
      const y = measure(yardstick);
      const f = measure(file);
      yard.push(y);
      own.push(f);
      ratios.push(f / y);
    }
    return { ms: median(own), yardstickMs: median(yard), ratio: median(ratios) };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Holds a file's load time to a budget in yardsticks. Over it, measure again,
 * up to `tries` times in all: a change that makes the server slower is over
 * every time, a busy moment isn't.
 */
export function checkLoadTime(file, budget, { tries = 3, ...options } = {}) {
  let best;
  for (let i = 0; i < tries; i += 1) {
    const now = measureLoad(file, options);
    if (best === undefined || now.ratio < best.ratio) best = now;
    if (best.ratio <= budget) return { ok: true, ...best };
  }
  return { ok: false, ...best };
}
