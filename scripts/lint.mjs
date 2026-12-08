// Runs ESLint over the whole tree (S-350). The whole-tree run needs about
// 6.5 GB of heap, more than the old fixed 4 GB, so the heap is sized to the
// machine: 8 GB where the machine has it (GitHub's runners for public
// repositories have 16 GB), less on a small machine, never more than 70% of
// the memory. OCULUS_LINT_HEAP_MB overrides it. The ESLint cache
// (.eslintcache, not committed) lets a second run skip files that did not
// change. No rule and no file is dropped. Extra arguments go to ESLint.
import { spawnSync } from "node:child_process";
import { totalmem } from "node:os";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const totalMb = Math.floor(totalmem() / 1024 / 1024);
const fromEnv = Number(process.env.OCULUS_LINT_HEAP_MB);
const heapMb =
  Number.isFinite(fromEnv) && fromEnv > 0
    ? fromEnv
    : Math.max(4096, Math.min(8192, Math.floor(totalMb * 0.7)));

const args = [
  `--max-old-space-size=${heapMb}`,
  join(root, "node_modules", "eslint", "bin", "eslint.js"),
  "--cache",
  "--cache-location",
  join(root, ".eslintcache"),
  ...(process.argv.length > 2 ? process.argv.slice(2) : ["."]),
];
const result = spawnSync(process.execPath, args, { cwd: root, stdio: "inherit" });
process.exit(result.status ?? 1);
