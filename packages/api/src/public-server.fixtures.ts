/**
 * The real admin server with one of a test world's sites on its public host,
 * read by a real public reader role, for the exhibits' tests (T-207e,
 * T-207f). Every look is read afresh.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { newSiteId } from "@oculus/core";
import {
  grantPublicReaderRole,
  openDatabase,
  sql,
  type Database,
  type Queryable,
} from "@oculus/db";
import type { FastifyInstance } from "fastify";
import { testServerUrl } from "../../db/src/test-database.fixtures.js";
import { FAKE_TEST_SECRET_KEY } from "../../db/src/second-factor.fixtures.js";
import { loadAdminFiles } from "./admin-files.js";
import { buildAdminServer } from "./admin-server.js";
import type { World } from "./staff-api.fixtures.js";

export const ADMIN = "http://localhost";
export const PUBLIC = "http://127.0.0.1";

export interface PublicServer {
  readonly app: FastifyInstance;
  /** Stops it, and drops the world's database. */
  readonly close: () => Promise<void>;
}

/** Serves the world's site A1 at `PUBLIC`, and the admin at `ADMIN`. */
export async function servePublicSite(
  w: World,
  /** The public reader's connection as the server is given it (to count what it is asked). */
  watched: (reader: Database) => Database = (reader) => reader,
): Promise<PublicServer> {
  const role = `oculus_exhibits_${newSiteId().slice(0, 8)}`;
  const onServer = async (statement: string) => {
    const server = openDatabase(testServerUrl(), { max: 1 });
    try {
      await server.transaction(async (q: Queryable) => {
        await q.rows(sql`SELECT set_config('oculus_test.role', ${role}, true),
                                set_config('oculus_test.statement', ${statement}, true)`);
        await q.execute(sql`DO $$ BEGIN
          EXECUTE format(current_setting('oculus_test.statement'),
                         current_setting('oculus_test.role'));
        END $$`);
      });
    } finally {
      await server.close();
    }
  };
  await onServer("CREATE ROLE %I LOGIN");
  await w.db.transaction((q) => grantPublicReaderRole(q, role));
  const url = new URL(w.testDb.url);
  url.username = role;
  const reader = openDatabase(url.toString(), { max: 2 });
  const dir = mkdtempSync(join(tmpdir(), "oculus-exhibits-"));
  const filesDir = mkdtempSync(join(tmpdir(), "oculus-exhibits-files-"));
  writeFileSync(join(dir, "index.html"), "<!doctype html><title>Oculus admin</title>");
  mkdirSync(join(dir, "assets"));
  const app = await buildAdminServer({
    db: w.db,
    publicDb: watched(reader),
    env: {
      NODE_ENV: "development",
      OCULUS_ORIGINS: `${ADMIN},${PUBLIC}`,
      OCULUS_ADMIN_ORIGIN: ADMIN,
      OCULUS_SECRET_KEY: FAKE_TEST_SECRET_KEY,
      OCULUS_PUBLIC_SITES: `${PUBLIC}=${w.a1}`,
      OCULUS_PUBLIC_LOOK_CACHE_MS: "0",
      OCULUS_FILES_DIR: filesDir,
    },
    adminFiles: loadAdminFiles(dir),
    log: () => undefined,
  });
  return {
    app,
    close: async () => {
      await app.close();
      rmSync(dir, { recursive: true, force: true });
      rmSync(filesDir, { recursive: true, force: true });
      await reader.close();
      await w.db.close();
      await w.testDb.drop();
      await onServer("DROP ROLE IF EXISTS %I");
    },
  };
}
