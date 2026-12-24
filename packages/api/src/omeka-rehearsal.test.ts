import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { migrate, openDatabase, setUpFirstInstall, sql, type Database } from "@oculus/db";
import { createService, openFileStore, type RecordService } from "@oculus/service";
import { freshDatabase, type TestDatabase } from "../../db/src/test-database.fixtures.js";
import { omekaImports } from "./omeka-import-jobs.js";
import { OMEKA_SITE_KEY, startOmekaStandIn, type OmekaStandIn } from "./omeka-site.fixtures.js";
let testDb: TestDatabase, db: Database, service: RecordService, omeka: OmekaStandIn;
import { appendFileSync } from "node:fs";
const plog = (...a: unknown[]) => {
  appendFileSync("/tmp/reh.txt", a.join(" ") + "\n");
};
const dirs: string[] = [];
const tmp = (n: string) => {
  const d = mkdtempSync(join(tmpdir(), n));
  dirs.push(d);
  return d;
};
beforeAll(async () => {
  testDb = await freshDatabase();
  await migrate({ connectionString: testDb.url });
  db = openDatabase(testDb.url, { max: 4 });
  omeka = await startOmekaStandIn();
}, 120000);
afterAll(async () => {
  await omeka.close();
  await db.close();
  await testDb.drop();
  dirs.forEach((d) => rmSync(d, { recursive: true, force: true }));
});
const ok = <T>(r: any): T => {
  if (!r.ok) throw new Error(JSON.stringify(r));
  return r.value;
};
it("x", async () => {
  const f: any = ok(
    await setUpFirstInstall(db, {
      email: "root@example.org",
      displayName: "R",
      password: "Invented river bend lantern 2026",
      organizationName: "Inv",
      siteName: "Arch",
    }),
  );
  const store = await openFileStore({ dir: tmp("f-") });
  service = createService(db, { files: store });
  ok(await service.bindFileStore().then((r: any) => ({ ...r, value: 1 })));
  const org: any = (await db.rows(sql`select id from organizations`))[0];
  const site: any = (await db.rows(sql`select id from sites`))[0];
  const ctx: any = { organizationId: org.id, siteId: site.id, actor: `user:${f.userId}` };
  const jobs = omekaImports({ root: tmp("o-"), service, files: store });
  ok(
    await jobs.startRead(ctx, {
      address: omeka.address,
      keyIdentity: OMEKA_SITE_KEY.identity,
      keyCredential: OMEKA_SITE_KEY.credential,
      allowPrivate: true,
      pauseMs: 0,
    }),
  );
  await jobs.settled(org.id);
  plog(JSON.stringify(ok(await jobs.status(ctx)), null, 1));
  plog(JSON.stringify(ok(await jobs.readMapping(ctx)), null, 0));
  plog(JSON.stringify(ok(await jobs.dryRun(ctx)), null, 1));
  ok(await jobs.startImport(ctx));
  await jobs.settled(org.id);
  plog(JSON.stringify((ok(await jobs.report(ctx)) as any).result, null, 1));
  ok(await jobs.startImport(ctx));
  await jobs.settled(org.id);
  plog(JSON.stringify((ok(await jobs.report(ctx)) as any).result, null, 1));
  for (const id of [100, 200, 202, 203, 204, 205, 206, 207, 301]) {
    const r: any = ok(await service.findOmekaRecords(ctx, id));
    if (!r[0]) {
      plog(id, "none");
      continue;
    }
    const rec: any = ok(await service.readRecord(ctx, r[0]));
    plog(id, rec.state, rec.record.title, JSON.stringify(rec.record.fields));
  }
}, 120000);
