// The kept fixity queue (S-537, D-780): what is due and what still needs a
// second copy are read from `file_fixity_due` by an index, never by sorting
// every file. The sweep takes in files attached, attached again and removed,
// in slices that go on where the last pass stopped; a check or copy that ends
// writes its content's row at once. Every file is invented.
import { createHash, randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { RecordId } from "@oculus/core";
import { sql } from "@oculus/db";
import {
  contentsDueForFixity,
  contentsNeedingSecondCopy,
  dropFixityDue,
  overdueFixityCount,
  saveFixityCheck,
  sweepFixityDue,
} from "@oculus/db/on-demand";
import { createService, openFileStore, type FileStore, type RecordService } from "@oculus/service";
import { actorOf } from "../../service/src/people.fixtures.js";
import { INC, makeAs, makeWorld, type World } from "./staff-api.fixtures.js";

const DAY = 86_400_000;
const sha = (b: Buffer): string => createHash("sha256").update(b).digest("hex");
const later = (days: number) => new Date(Date.now() + days * DAY);

let w: World;
let dir: string;
let store: FileStore;
let service: RecordService;
let asset: RecordId;
let other: RecordId;
const ctx = () => ({ organizationId: w.a, actor: actorOf(w.root) });

async function version(of: RecordId = asset): Promise<number> {
  const rows = await w.db.rows<{ version: number }>(
    sql`SELECT version FROM public.records WHERE organization_id = ${w.a}::uuid AND id = ${of}::uuid`,
  );
  return rows[0]?.version ?? 1;
}

async function attach(body: Buffer, name: string, to: RecordId = asset): Promise<string> {
  const received = await store.receive(
    w.a,
    (async function* () {
      await Promise.resolve();
      yield body;
    })(),
  );
  if (!received.ok) throw new Error(received.code);
  const done = await service.attachFile(ctx(), to, received.file, {
    name,
    expectedVersion: await version(to),
  });
  if (!done.ok) throw new Error(JSON.stringify(done.issues));
  return sha(body);
}

/** The queue's rows of a content, the files folder's first. */
async function queued(content: string) {
  return w.db.rows<{
    location: string;
    failing: boolean;
    copy_needed: boolean;
    days: number | null;
  }>(sql`
    SELECT location, failing, copy_needed,
           round(extract(epoch FROM due_at - clock_timestamp()) / 86400)::int AS days
    FROM public.file_fixity_due
    WHERE organization_id = ${w.a}::uuid AND sha256 = ${content} ORDER BY location`);
}

/** The plan's text for the due and copy queries' own shapes. */
async function plan(query: ReturnType<typeof sql>): Promise<string> {
  const rows = await w.db.rows<Record<string, string>>(sql`EXPLAIN ${query}`);
  return rows.map((r) => Object.values(r)[0]).join("\n");
}

beforeAll(async () => {
  w = await makeWorld();
  dir = mkdtempSync(join(tmpdir(), "oculus-fixity-queue-"));
  store = await openFileStore({ dir });
  service = createService(w.db, { files: store });
  expect(await service.bindFileStore()).toEqual({ ok: true });
  const draft = {
    kind: "digital_asset",
    mediaType: "image/tiff",
    templateKey: "t-asset",
    fields: { rights: { uri: INC } },
  };
  asset = (await makeAs(w, w.a, w.a1, { ...draft, title: "An invented scan" })) as RecordId;
  other = (await makeAs(w, w.a, w.a1, { ...draft, title: "Another one" })) as RecordId;
}, 120_000);

afterAll(async () => {
  await w.db.close();
  await w.testDb.drop();
  rmSync(dir, { recursive: true, force: true });
});

describe("the kept fixity queue (S-537)", () => {
  it("takes in a file attached, due 83 days later, and waiting for a second copy", async () => {
    const one = await attach(randomBytes(900), "one.tif");
    expect(await queued(one)).toEqual([]);
    expect(await sweepFixityDue(w.db)).toBe(true);
    // With no second location, only the files folder's copy.
    expect(await queued(one)).toEqual([
      { location: "primary", failing: false, copy_needed: false, days: 83 },
    ]);
    expect(await sweepFixityDue(w.db, { second: true })).toBe(true);
    expect(await queued(one)).toEqual([
      { location: "primary", failing: false, copy_needed: false, days: 83 },
      { location: "second", failing: false, copy_needed: true, days: null },
    ]);
    const due = (days: number) =>
      contentsDueForFixity(w.db, 50, { asOf: later(days), second: true });
    expect((await due(82)).map((c) => c.sha256)).not.toContain(one);
    expect((await due(84)).map((c) => [c.sha256, c.location])).toContainEqual([one, "primary"]);
  });

  it("writes a content's place at once when a check or a copy ends", async () => {
    const two = await attach(randomBytes(800), "two.tif");
    await sweepFixityDue(w.db, { second: true });
    await saveFixityCheck(w.db, w.a, two, "ok", undefined, "second");
    expect(await queued(two)).toEqual([
      { location: "primary", failing: false, copy_needed: false, days: 83 },
      { location: "second", failing: false, copy_needed: false, days: 83 },
    ]);
    // A failing copy: again in a week, and never the source of a second one.
    await saveFixityCheck(w.db, w.a, two, "missing", undefined, "second");
    expect((await queued(two))[1]).toMatchObject({ copy_needed: true, days: null });
    await saveFixityCheck(w.db, w.a, two, "unreadable");
    expect(await queued(two)).toEqual([
      { location: "primary", failing: true, copy_needed: false, days: 7 },
      { location: "second", failing: false, copy_needed: false, days: null },
    ]);
    // A second copy found changed is a person's to look at: not queued again.
    await saveFixityCheck(w.db, w.a, two, "ok");
    await saveFixityCheck(w.db, w.a, two, "mismatch", { sha256: null, bytes: 1 }, "second");
    expect((await queued(two))[1]).toEqual({
      location: "second",
      failing: true,
      copy_needed: false,
      days: 7,
    });
  });

  it("counts a file attached again from that upload, and lets go of one no longer held", async () => {
    const body = randomBytes(700);
    const three = await attach(body, "three.tif");
    await sweepFixityDue(w.db, { second: true });
    await saveFixityCheck(w.db, w.a, three, "missing");
    expect((await queued(three))[0]).toMatchObject({ failing: true, days: 7 });
    await attach(body, "three-again.tif", other);
    await sweepFixityDue(w.db, { second: true });
    expect((await queued(three))[0]).toMatchObject({ failing: false, days: 83 });

    // Still held: never dropped by asking.
    await dropFixityDue(w.db, w.a, three);
    expect(await queued(three)).toHaveLength(2);
    const files = await w.db.rows<{ id: string; record: RecordId }>(sql`
      SELECT id::text AS id, record_id::text AS record FROM public.stored_files
      WHERE organization_id = ${w.a}::uuid AND sha256 = ${three}`);
    expect(files).toHaveLength(2);
    for (const { id, record } of files) {
      const gone = await service.removeFile(ctx(), record, id, {
        expectedVersion: await version(record),
      });
      if (!gone.ok) throw new Error(JSON.stringify(gone));
    }
    await sweepFixityDue(w.db);
    // Both rows, though this sweep was of the files folder's only.
    expect(await queued(three)).toEqual([]);
  });

  it("goes on in the next pass where its time ran out, and puts right a row that is wrong", async () => {
    for (let i = 0; i < 12; i++) await attach(randomBytes(300 + i), `many-${String(i)}.tif`);
    await sweepFixityDue(w.db, { second: true });
    const before = await w.db.rows(sql`SELECT * FROM public.file_fixity_due ORDER BY 1, 2, 3`);
    expect(before.length).toBeGreaterThan(24);
    await w.db.execute(sql`DELETE FROM public.file_fixity_due WHERE location = 'second'`);
    await w.db.execute(sql`
      UPDATE public.file_fixity_due SET due_at = 'infinity', failing = true WHERE sha256 > '8'`);
    // Next to no time, so a slice or so each pass: it still gets to the end.
    const unswept = async () =>
      (
        await w.db.rows<{ n: number }>(sql`
          SELECT count(*)::int AS n FROM public.file_fixity_sweeps
          WHERE next_from <> '' OR swept_at IS NULL OR swept_at < ${began}::timestamptz`)
      )[0]?.n;
    const began = new Date().toISOString();
    let passes = 0;
    while ((await unswept()) !== 0 && passes < 500) {
      expect(await sweepFixityDue(w.db, { second: true, slice: 1, budgetMs: 1 })).toBe(false);
      passes++;
    }
    expect(await unswept()).toBe(0);
    expect(passes).toBeGreaterThan(1);
    expect(await w.db.rows(sql`SELECT * FROM public.file_fixity_due ORDER BY 1, 2, 3`)).toEqual(
      before,
    );
  });

  it("reads a batch by the index at any size, in the copy queue's order", async () => {
    // Thirty thousand invented contents, straight into the queue.
    await w.db.execute(sql`
      INSERT INTO public.file_fixity_due
        (organization_id, sha256, location, byte_size, stored_at, due_at, copy_needed)
      SELECT ${w.a}::uuid, encode(sha256(convert_to('invented ' || i, 'UTF8')), 'hex'), l,
             1000 + i, now() - interval '1 day' * (i % 80),
             CASE l WHEN 'primary' THEN now() + interval '1 day' * (3 + i % 80) END, l = 'second'
      FROM generate_series(1, 30000) i, unnest(ARRAY['primary', 'second']) l`);
    await w.db.execute(sql`ANALYZE public.file_fixity_due`);
    const due = await plan(sql`
      SELECT * FROM public.file_fixity_due d
      WHERE d.location = 'primary' AND d.due_at < now()
      ORDER BY d.due_at, d.organization_id, d.sha256 LIMIT 200`);
    expect(due).toContain("file_fixity_due_next");
    expect(due).not.toMatch(/Sort|Seq Scan/);
    const copies = await plan(sql`
      SELECT * FROM public.file_fixity_due d WHERE d.location = 'second' AND d.copy_needed
      ORDER BY d.byte_size, d.stored_at, d.organization_id, d.sha256 LIMIT 200`);
    expect(copies).toContain("file_fixity_due_copies");
    expect(copies).not.toMatch(/Sort|Seq Scan/);

    // sweepMs 0: these rows have no file behind them, so a sweep drops them.
    const batch = await contentsDueForFixity(w.db, 500, { asOf: later(4), sweepMs: 0 });
    expect(batch.length).toBeGreaterThan(300);
    expect(await overdueFixityCount(w.db, { asOf: later(300) })).toBeGreaterThan(29_000);
    const first = await contentsNeedingSecondCopy(w.db, 100, { sweepMs: 0 });
    const last = first.at(-1);
    if (last === undefined) throw new Error("no copies queued");
    const next = await contentsNeedingSecondCopy(w.db, 100, { after: last });
    const sizes = [...first, ...next].map((c) => c.bytes);
    expect(sizes).toEqual([...sizes].sort((a, b) => a - b));
    expect(new Set([...first, ...next].map((c) => c.sha256)).size).toBe(200);
    await sweepFixityDue(w.db, { second: true, budgetMs: 60_000 });
    expect(await overdueFixityCount(w.db, { asOf: later(300) })).toBeLessThan(100);
  });
});
