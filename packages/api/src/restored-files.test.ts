// A full backup put back on a new server (S-1440): the restored database and
// the restored files folder belong together, so Oculus starts on them, and
// what was in the database when it was backed up is in the files too. Every
// record and file is invented.
import { createHash, randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  backup,
  fullBackup,
  openDatabase,
  readFileStoreBinding,
  readFileStoreLease,
} from "@oculus/db";
import { createService, openFileStore } from "@oculus/service";
import { restoreFullBackup } from "../../db/src/full-restore.js";
import { freshDatabase } from "../../db/src/test-database.fixtures.js";
import { makeWorld } from "./staff-api.fixtures.js";

describe("a full backup put back", () => {
  it("starts on the restored database and files, with nothing more to run", async () => {
    const w = await makeWorld();
    const home = mkdtempSync(join(tmpdir(), "oculus-restored-"));
    const target = await freshDatabase();
    try {
      const files = join(home, "files");
      mkdirSync(files, { mode: 0o700 });
      const store = await openFileStore({ dir: files });
      expect(await createService(w.db, { files: store }).bindFileStore()).toEqual({ ok: true });
      const body = "an invented scan";
      const sha = createHash("sha256").update(body).digest("hex");
      mkdirSync(join(files, w.a, "sha256", sha.slice(0, 2)), { recursive: true, mode: 0o700 });
      writeFileSync(store.pathFor(w.a, sha), body, { mode: 0o600 });
      const file = join(home, "full.oculus-full.tar");
      await fullBackup({ connectionString: w.testDb.url, file, filesDir: files, env: {} });

      const into = join(home, "restored");
      await restoreFullBackup({
        connectionString: target.url,
        file,
        filesInto: into,
        allowSuperuser: true,
      });

      const db = openDatabase(target.url, { max: 2 });
      try {
        const restored = await openFileStore({ dir: into });
        const service = createService(db, { files: restored });
        expect(await service.bindFileStore()).toEqual({ ok: true });
        expect(restored.boundTo()).toBe(await readFileStoreBinding(w.db));
        // Nothing removed before the restore counts towards a clean-up, as after an adopt.
        const lease = await readFileStoreLease(db);
        expect(lease?.since).not.toBeNull();
        expect((await service.purgeFiles({ apply: false })).ok).toBe(true);
        // The folder the backup was made from still belongs to its own database.
        expect(await createService(w.db, { files: store }).bindFileStore()).toEqual({ ok: true });
      } finally {
        await db.close();
      }
    } finally {
      await w.db.close();
      await w.testDb.drop();
      await target.drop();
      rmSync(home, { recursive: true, force: true });
    }
  }, 180_000);

  it("holds a file added while the database was being backed up", async () => {
    const w = await makeWorld();
    const home = mkdtempSync(join(tmpdir(), "oculus-during-"));
    try {
      const files = join(home, "files");
      const body = `an invented scan ${randomUUID()}`;
      const sha = createHash("sha256").update(body).digest("hex");
      mkdirSync(join(files, w.a, "sha256", sha.slice(0, 2)), { recursive: true, mode: 0o700 });
      const file = join(home, "full.oculus-full.tar");
      const { manifest } = await fullBackup({
        connectionString: w.testDb.url,
        file,
        filesDir: files,
        env: {},
        makeDatabase: async (to) => {
          // The upload finishes before the database is read, so its row is in the backup.
          writeFileSync(join(files, w.a, "sha256", sha.slice(0, 2), sha), body, { mode: 0o600 });
          await backup({ connectionString: w.testDb.url, file: to });
        },
      });
      expect(manifest.entries.map((e) => e.path)).toContain(
        `oculus-full/files/${w.a}/sha256/${sha.slice(0, 2)}/${sha}`,
      );
    } finally {
      await w.db.close();
      await w.testDb.drop();
      rmSync(home, { recursive: true, force: true });
    }
  }, 120_000);
});
