// Deed scans and the purge of removed files (T-066a's Stage 2 review, D-130,
// S-052): content a deed scan names is never trashed or deleted, whichever
// kind of file removed it first. Against a fresh migrated database and a
// throwaway files folder (never OCULUS_FILES_DIR). Every record, accession
// and file is invented.
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, rmSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { RecordId } from "@oculus/core";
import { purgeCandidates, sql } from "@oculus/db";
import { createService, openFileStore, type FileStore, type RecordService } from "@oculus/service";
import { actorOf } from "../../service/src/people.fixtures.js";
import { INC, makeAs, makeWorld, type World } from "./staff-api.fixtures.js";

const DAY = 86_400_000;
let w: World;
let dir: string;
let store: FileStore;
let service: RecordService;
let asset: RecordId;

const sha = (b: Buffer): string => createHash("sha256").update(b).digest("hex");
const bytes = (): Buffer => Buffer.concat([Buffer.from("%PDF-1.7\ninvented "), randomBytes(300)]);
const ctx = () => ({ organizationId: w.a, actor: actorOf(w.root) });

async function accession(number: string): Promise<string> {
  const id = randomUUID();
  const definition = {
    id,
    organizationId: w.a,
    number: { type: "accession_number", value: number },
    receivedOn: "2026-03-14",
    method: "gift",
    deedStatus: "signed",
    deedSignedOn: "2026-03-20",
    records: [],
  };
  await w.db.execute(sql`INSERT INTO public.accessions
    (organization_id, id, definition, number_key, created_by, updated_by)
    VALUES (${w.a}::uuid, ${id}::uuid, ${JSON.stringify(definition)}::jsonb, ${number},
            ${w.root}::uuid, ${w.root}::uuid)`);
  return id;
}

async function receive(body: Buffer) {
  const received = await store.receive(
    w.a,
    (async function* () {
      await Promise.resolve();
      yield body;
    })(),
  );
  if (!received.ok) throw new Error(received.code);
  return received.file;
}

async function attachDeed(accessionId: string, body: Buffer): Promise<string> {
  const made = await service.attachAccessionFile(ctx(), accessionId, await receive(body), {
    name: "deed.pdf",
  });
  if (!made.ok) throw new Error(JSON.stringify(made.issues));
  return made.value.file.id;
}

async function attachAsset(body: Buffer): Promise<string> {
  const made = await service.attachFile(ctx(), asset, await receive(body), {
    name: "scan.bin",
    expectedVersion: 1,
  });
  if (!made.ok) throw new Error(JSON.stringify(made.issues));
  return made.value.file.id;
}

/** Makes a content's events in one of the two logs `days` older (owner SQL; the logs are append-only). */
async function age(
  log: "stored_file_events" | "accession_file_events",
  body: Buffer,
  days: number,
) {
  await w.db.transaction(async (q) => {
    if (log === "stored_file_events") {
      await q.execute(
        sql`ALTER TABLE public.stored_file_events DISABLE TRIGGER stored_file_events_append_only`,
      );
      await q.execute(sql`UPDATE public.stored_file_events
        SET occurred_at = occurred_at - make_interval(days => ${days}) WHERE sha256 = ${sha(body)}`);
      await q.execute(
        sql`ALTER TABLE public.stored_file_events ENABLE ALWAYS TRIGGER stored_file_events_append_only`,
      );
    } else {
      await q.execute(
        sql`ALTER TABLE public.accession_file_events DISABLE TRIGGER accession_file_events_append_only`,
      );
      await q.execute(sql`UPDATE public.accession_file_events
        SET occurred_at = occurred_at - make_interval(days => ${days}) WHERE sha256 = ${sha(body)}`);
      await q.execute(
        sql`ALTER TABLE public.accession_file_events ENABLE ALWAYS TRIGGER accession_file_events_append_only`,
      );
    }
  });
}

/** Makes every purge step so far a day and an hour older, so step 2 may run. */
async function ageSteps(): Promise<void> {
  await w.db.transaction(async (q) => {
    await q.execute(
      sql`ALTER TABLE public.file_purge_steps DISABLE TRIGGER file_purge_steps_append_only`,
    );
    await q.execute(
      sql`UPDATE public.file_purge_steps SET occurred_at = occurred_at - interval '25 hours'`,
    );
    await q.execute(
      sql`ALTER TABLE public.file_purge_steps ENABLE ALWAYS TRIGGER file_purge_steps_append_only`,
    );
  });
}

const copy = (body: Buffer): string => store.pathFor(w.a, sha(body));
const trash = (body: Buffer): string => join(dir, w.a, "trash", sha(body));
function ageCopy(body: Buffer, days: number): void {
  const past = new Date(Date.now() - days * DAY);
  utimesSync(copy(body), past, past);
}

async function purge() {
  const report = await service.purgeFiles({ apply: true });
  if (!report.ok) throw new Error(report.problem);
  return report.value;
}

async function candidates(): Promise<string[]> {
  return (await purgeCandidates(w.db, w.a, null)).map((c) => c.sha256);
}

beforeAll(async () => {
  w = await makeWorld();
  dir = mkdtempSync(join(tmpdir(), "oculus-deed-purge-"));
  store = await openFileStore({ dir });
  service = createService(w.db, { files: store });
  expect(await service.bindFileStore()).toEqual({ ok: true });
  asset = (await makeAs(w, w.a, w.a1, {
    kind: "digital_asset",
    mediaType: "image/tiff",
    title: "An invented scan",
    templateKey: "t-asset",
    fields: { rights: { uri: INC } },
  })) as RecordId;
});

afterAll(async () => {
  await w.db.close();
  await w.testDb.drop();
  rmSync(dir, { recursive: true, force: true });
});

describe("the purge never takes content a deed scan names (T-066a, D-130)", () => {
  it("a deed attached after an asset's old removal takes the content off the purge", async () => {
    const accessionId = await accession("2026.801");
    const body = bytes();
    const fileId = await attachAsset(body);
    ageCopy(body, 10);
    expect((await service.removeFile(ctx(), asset, fileId, { expectedVersion: 1 })).ok).toBe(true);
    await age("stored_file_events", body, 8);
    expect(await candidates()).toContain(sha(body));
    await attachDeed(accessionId, body);
    expect(await candidates()).not.toContain(sha(body));
    expect((await purge()).trashed.files).toBe(0);
    expect(existsSync(copy(body))).toBe(true);
  });

  it("a deed's placing alone (its row not yet written) stops the purge", async () => {
    const accessionId = await accession("2026.802");
    const body = bytes();
    const fileId = await attachAsset(body);
    ageCopy(body, 10);
    expect((await service.removeFile(ctx(), asset, fileId, { expectedVersion: 1 })).ok).toBe(true);
    await age("stored_file_events", body, 8);
    await w.db.execute(sql`INSERT INTO public.accession_file_events
      (organization_id, id, kind, file_id, accession_id, sha256, byte_size, actor)
      VALUES (${w.a}::uuid, gen_random_uuid(), 'placing', gen_random_uuid(), ${accessionId}::uuid,
              ${sha(body)}, ${body.length}, 'system:test')`);
    expect((await purge()).trashed.files).toBe(0);
    expect(existsSync(copy(body))).toBe(true);
  });

  it("content only a deed named is trashed once removed long ago, and a new deed takes it back for good", async () => {
    const accessionId = await accession("2026.803");
    const body = bytes();
    const fileId = await attachDeed(accessionId, body);
    ageCopy(body, 10);
    expect((await service.removeAccessionFile(ctx(), accessionId, fileId)).ok).toBe(true);
    await age("accession_file_events", body, 8);
    expect((await purge()).trashed.files).toBe(1);
    expect(existsSync(copy(body))).toBe(false);
    expect(existsSync(trash(body))).toBe(true);
    const again = await attachDeed(accessionId, body);
    expect(existsSync(copy(body))).toBe(true);
    await ageSteps();
    expect((await purge()).deleted.files).toBe(0);
    expect(existsSync(copy(body))).toBe(true);
    expect((await service.accessionFileContent(ctx(), accessionId, again, "download")).ok).toBe(
      true,
    );
  });

  it("a deed row naming content already in the trash is put back, not deleted", async () => {
    const accessionId = await accession("2026.804");
    const body = bytes();
    const fileId = await attachAsset(body);
    ageCopy(body, 10);
    expect((await service.removeFile(ctx(), asset, fileId, { expectedVersion: 1 })).ok).toBe(true);
    await age("stored_file_events", body, 8);
    expect((await purge()).trashed.files).toBe(1);
    // The row alone, as a crash between the row and the restore would leave it.
    await w.db.execute(sql`INSERT INTO public.accession_files
      (organization_id, id, accession_id, sha256, byte_size, media_type, original_name,
       created_by, created_at)
      VALUES (${w.a}::uuid, gen_random_uuid(), ${accessionId}::uuid, ${sha(body)}, ${body.length},
              'application/pdf', 'deed.pdf', 'system:test', date_trunc('milliseconds', now()))`);
    await ageSteps();
    const past = new Date(Date.now() - 25 * 3_600_000);
    utimesSync(join(trash(body), "marked"), past, past);
    expect((await purge()).deleted.files).toBe(0);
    expect(existsSync(copy(body))).toBe(true);
  });

  it("one content has one size across assets' files and deed scans, and a name holds no path", async () => {
    const accessionId = await accession("2026.805");
    const body = bytes();
    await attachAsset(body);
    await expect(
      w.db.execute(sql`INSERT INTO public.accession_files
        (organization_id, id, accession_id, sha256, byte_size, media_type, original_name,
         created_by, created_at)
        VALUES (${w.a}::uuid, gen_random_uuid(), ${accessionId}::uuid, ${sha(body)},
                ${body.length + 1}, 'application/pdf', 'deed.pdf', 'system:test',
                date_trunc('milliseconds', now()))`),
    ).rejects.toThrow();
    await expect(
      w.db.execute(sql`INSERT INTO public.accession_files
        (organization_id, id, accession_id, sha256, byte_size, media_type, original_name,
         created_by, created_at)
        VALUES (${w.a}::uuid, gen_random_uuid(), ${accessionId}::uuid, ${sha(bytes())}, 5,
                'application/pdf', ${"a/b"}, 'system:test', date_trunc('milliseconds', now()))`),
    ).rejects.toThrow();
  });
});
