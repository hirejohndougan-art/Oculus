// Writes packages/db/src/catalog-fingerprints.ts again (S-080, D-190), and
// catalog-fingerprint-detail.ts (the last migration's per-table hashes, S-141): what
// the catalog is after each migration, which first-time setup compares a
// migrated, still empty database with. Run it after adding, renaming or
// renumbering a migration, and commit the file with the migration:
//
//   npm run db:fingerprints
//
// It uses the server in OCULUS_TEST_DATABASE_URL, or starts a throwaway one
// as the gate does, and runs catalog-fingerprint.test.ts in writing mode.
import { spawnSync } from "node:child_process";
import { findPostgresBin, startTestDatabase } from "./test-database.mjs";

let server;
let url = process.env.OCULUS_TEST_DATABASE_URL;
if (!url) {
  const bin = findPostgresBin();
  if (!bin) {
    console.error(
      "No PostgreSQL found. Install PostgreSQL 15 or newer, set PG_BIN to its bin directory, or set OCULUS_TEST_DATABASE_URL.",
    );
    process.exit(1);
  }
  server = startTestDatabase({ bin });
  url = server.url;
}
let status;
try {
  // npx is npx.cmd on Windows, which Node starts only through the shell;
  // the arguments are fixed words.
  const windows = process.platform === "win32";
  const run = spawnSync(
    windows ? "npx.cmd" : "npx",
    ["vitest", "run", "packages/db/src/catalog-fingerprint.test.ts"],
    {
      stdio: "inherit",
      shell: windows,
      env: { ...process.env, OCULUS_TEST_DATABASE_URL: url, OCULUS_WRITE_FINGERPRINTS: "1" },
    },
  );
  if (run.error) console.error(`Could not run vitest: ${run.error.message}`);
  status = run.status ?? 1;
} finally {
  server?.stop();
}
if (status === 0) {
  console.log("Wrote packages/db/src/catalog-fingerprints.ts and catalog-fingerprint-detail.ts.");
}
process.exit(status);
