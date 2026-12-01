// Rows planted in the file store's lease log before a server first starts
// (S-141, on D-190 and D-205): what each kind could make the purge do. Setup
// lets `file_store_epochs` rows through only beside a binding (a started
// server writes the two together); these tests read the purge's checks for
// when one gets past it anyway. A planted `bind`, `renew`, `purge` or
// `adopt` row never lets the purge take anything: the lease is the newest
// epoch, which must equal the epoch in the folder's marker, and the marker
// is in the files folder, which the database can't write. The worst a
// planted row does is stop the purge (the server says the folder is shared
// or restored), keeping every file. Every record and file is invented.
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { readFileStoreBinding, readFileStoreLease, sql } from "@oculus/db";
import { createService, openFileStore } from "@oculus/service";
import { makeWorld } from "./staff-api.fixtures.js";

const KINDS = ["bind", "renew", "purge", "adopt"] as const;

describe("file_store_epochs rows planted before the first start (S-141)", () => {
  for (const kind of KINDS) {
    it(`a planted ${kind} row alone: the first start can't hold the lease, so the purge never runs`, async () => {
      const w = await makeWorld();
      const dir = mkdtempSync(join(tmpdir(), "oculus-s141-files-"));
      try {
        const planted = randomUUID();
        await w.db.execute(sql`INSERT INTO public.file_store_epochs (epoch, kind, database_identity)
                               VALUES (${planted}::uuid, ${kind}, 'test:1')`);
        const store = await openFileStore({ dir });
        const service = createService(w.db, { files: store });
        // The start binds the folder but writes no epoch of its own beside a
        // planted one: the marker and the database disagree, so it says the
        // folder is shared and poisons the marker.
        expect(await service.bindFileStore()).toEqual({
          ok: true,
          warning: "files_shared_or_restored",
        });
        expect(await readFileStoreBinding(w.db)).toBe(store.boundTo());
        expect((await readFileStoreLease(w.db))?.epoch).toBe(planted);
        // Neither a dry run nor a real one: nothing can be taken.
        for (const apply of [false, true]) {
          expect(await service.purgeFiles({ apply })).toEqual({
            ok: false,
            problem: "lease_mismatch",
          });
        }
        expect((await readFileStoreLease(w.db))?.epoch).toBe(planted);
        expect(await service.renewFileLease()).toBe(false);
      } finally {
        rmSync(dir, { recursive: true, force: true });
        await w.db.close();
        await w.testDb.drop();
      }
    }, 60_000);
  }

  it("a planted binding and epoch together: the start refuses the folder, and the purge has none", async () => {
    const w = await makeWorld();
    const dir = mkdtempSync(join(tmpdir(), "oculus-s141-files-"));
    try {
      await w.db.execute(sql`INSERT INTO public.file_store_binding (singleton, store_id)
                             VALUES (true, ${randomUUID()}::uuid)`);
      await w.db.execute(sql`INSERT INTO public.file_store_epochs (epoch, kind, database_identity)
                             VALUES (${randomUUID()}::uuid, 'purge', 'test:1')`);
      const store = await openFileStore({ dir });
      const service = createService(w.db, { files: store });
      // The folder has no marker naming that binding: refused, never adopted silently.
      expect(await service.bindFileStore()).toEqual({ ok: false, problem: "marker_missing" });
      expect(store.boundTo()).toBeUndefined();
      expect(await service.purgeFiles({ apply: true })).toEqual({
        ok: false,
        problem: "other_install",
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
      await w.db.close();
      await w.testDb.drop();
    }
  }, 60_000);
});
