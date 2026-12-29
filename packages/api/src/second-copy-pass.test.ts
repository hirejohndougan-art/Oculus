// The second storage location (T-144b7, D-549): the background job copies
// every stored content there, verified, and marks the folder as this
// install's; the fixity pass then checks those copies too, and when one copy
// fails it checks the other at once, so the Problems list says which copy is
// good; a second copy found missing is made again, a changed one is never
// touched; a removed file's copy is removed; a folder that lost its mark
// while copies are recorded there (a disk not mounted) is refused, never
// filled again; the Fixity report and a file's history show the second
// copies; the host check warns until one is set. Every file is invented.
import { createHash, randomBytes, randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, type RecordId } from "@oculus/core";
import { sql } from "@oculus/db";
import {
  failingContents,
  fileHistory,
  saveFixityCheck,
  secondCopySummary,
} from "@oculus/db/on-demand";
import { createService, openFileStore, type FileStore, type RecordService } from "@oculus/service";
import type { FastifyInstance } from "fastify";
import { actorOf } from "../../service/src/people.fixtures.js";
import { OCULUS_COOKIES } from "./cookies.js";
import { checkFixity, type FixityProblem } from "./fixity-pass.js";
import { defaultHostCheckDeps, secondLocationProbe } from "./host-check.js";
import {
  copyToSecondLocation,
  openSecondStore,
  type SecondCopyProblem,
} from "./second-copy-pass.js";
import { SECOND_MARKER } from "./second-location.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, SITE_HEADER, staffApiRoutes } from "./staff-api.js";
import { fullSession, INC, makeAs, makeWorld, type World } from "./staff-api.fixtures.js";
import { SAME_ORIGIN, TEST_ENV } from "./test-server.fixtures.js";

let w: World;
let root: string;
let filesDir: string;
let secondDir: string;
let store: FileStore;
let second: FileStore;
let service: RecordService;
let app: FastifyInstance;
let asset: RecordId;
let token = "";
let install: string = randomUUID();
let env: Record<string, string>;

const DAY = 24 * 60 * 60 * 1000;
const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");
const ctx = () => ({ organizationId: w.a, actor: actorOf(w.root) });

const ONE = randomBytes(4000);
const TWO = randomBytes(2500);
const THREE = randomBytes(3333);
const LATER = randomBytes(1500);

async function version(id: RecordId): Promise<number> {
  const rows = await w.db.rows<{ version: number }>(
    sql`SELECT version FROM public.records WHERE organization_id = ${w.a}::uuid AND id = ${id}::uuid`,
  );
  return rows[0]?.version ?? 1;
}

async function attach(body: Buffer, name: string): Promise<string> {
  const received = await store.receive(
    w.a,
    (async function* () {
      await Promise.resolve();
      yield body;
    })(),
  );
  if (!received.ok) throw new Error(received.code);
  const done = await service.attachFile(ctx(), asset, received.file, {
    name,
    expectedVersion: await version(asset),
  });
  if (!done.ok) throw new Error(JSON.stringify(done.issues));
  const rows = await w.db.rows<{ id: string }>(sql`
    SELECT id::text AS id FROM public.stored_files
    WHERE organization_id = ${w.a}::uuid AND sha256 = ${sha(body)} ORDER BY created_at DESC LIMIT 1`);
  return rows[0]?.id ?? "";
}

async function secondCheckOf(body: Buffer) {
  const rows = await w.db.rows<{ outcome: string }>(sql`
    SELECT outcome FROM public.file_fixity
    WHERE organization_id = ${w.a}::uuid AND sha256 = ${sha(body)} AND location = 'second'`);
  return rows[0]?.outcome;
}

const copy = (extra: { problems?: SecondCopyProblem[] } = {}) =>
  copyToSecondLocation({
    db: w.db,
    store,
    env,
    installId: install,
    report: (p) => extra.problems?.push(p),
  });

const fixity = (asOf: Date, problems: FixityProblem[]) =>
  checkFixity({
    db: w.db,
    store,
    second,
    asOf,
    report: (p, times) => {
      for (let i = 0; i < times; i++) problems.push(p);
    },
  });

beforeAll(async () => {
  w = await makeWorld();
  root = mkdtempSync(join(tmpdir(), "oculus-second-"));
  filesDir = join(root, "files");
  secondDir = join(root, "second");
  mkdirSync(filesDir, { mode: 0o700 });
  mkdirSync(secondDir, { mode: 0o700 });
  env = {
    OCULUS_FILES_DIR: filesDir,
    OCULUS_SECOND_COPY_DIR: secondDir,
    OCULUS_BACKUP_DIR: join(root, "backups"),
    // The test's folders share one disk: meant here.
    OCULUS_SECOND_COPY_SAME_DISK: "on",
  };
  store = await openFileStore({ dir: filesDir });
  second = await openSecondStore(secondDir);
  service = createService(w.db, { files: store });
  expect(await service.bindFileStore()).toEqual({ ok: true });
  // The install the files folder is bound to, as its marker says.
  install = (await store.readMarker())?.storeId ?? install;
  asset = (await makeAs(w, w.a, w.a1, {
    kind: "digital_asset",
    mediaType: "image/tiff",
    templateKey: "t-asset",
    fields: { rights: { uri: INC } },
    title: "An invented scan",
  })) as RecordId;
  app = await buildServer({
    env: TEST_ENV,
    routes: staffApiRoutes({
      db: w.db,
      service,
      log: () => undefined,
      secondLocationEnv: env,
      files: store,
    }),
  });
  token = (await fullSession(w.db, w.root, w.a)).token;
  await attach(ONE, "invented-one.tif");
  await attach(TWO, "invented-two.tif");
  await attach(THREE, "invented-three.tif");
}, 120_000);

afterAll(async () => {
  await app.close();
  await w.db.close();
  await w.testDb.drop();
  rmSync(root, { recursive: true, force: true });
});

async function report() {
  const res = await app.inject({
    method: "GET",
    url: "/api/system/preservation/fixity",
    headers: {
      origin: SAME_ORIGIN.origin,
      [SITE_HEADER]: w.a1,
      cookie: `${OCULUS_COOKIES.session}=${token}`,
      [CSRF_HEADER]: csrfTokenFor(token) ?? "",
    },
  });
  return { status: res.statusCode, json: res.json<Record<string, unknown>>() };
}

describe("the second storage location (T-144b7)", () => {
  it("does nothing with no second location set, or before the files folder is bound", async () => {
    const none = await copyToSecondLocation({
      db: w.db,
      store,
      env: { OCULUS_FILES_DIR: filesDir },
      installId: install,
    });
    expect(none).toEqual({ copied: 0, removed: 0, failed: 0 });
    const unbound = await copyToSecondLocation({ db: w.db, store, env, installId: undefined });
    expect(unbound).toEqual({ copied: 0, removed: 0, failed: 0 });
    expect(existsSync(join(secondDir, SECOND_MARKER))).toBe(false);
  });

  it("copies every content, verified, marks the folder, and records each copy", async () => {
    const problems: SecondCopyProblem[] = [];
    const done = await copy({ problems });
    expect(problems).toEqual([]);
    expect(done).toEqual({ copied: 3, removed: 0, failed: 0 });
    for (const body of [ONE, TWO, THREE]) {
      const path = second.pathFor(w.a, sha(body));
      expect(readFileSync(path).equals(body)).toBe(true);
      expect(await secondCheckOf(body)).toBe("ok");
    }
    const mark = JSON.parse(readFileSync(join(secondDir, SECOND_MARKER), "utf8")) as unknown;
    expect(mark).toEqual({ install });
    const events = await w.db.rows<{ n: string }>(sql`
      SELECT count(*)::text AS n FROM public.file_preservation_events
      WHERE organization_id = ${w.a}::uuid AND event_type = 'replication'`);
    expect(events[0]?.n).toBe("3");
    // Nothing waits now: a second pass copies nothing.
    expect(await copy()).toEqual({ copied: 0, removed: 0, failed: 0 });
    expect(await secondCopySummary(w.db, w.a)).toMatchObject({ copied: 3, waiting: 0, failing: 0 });
  });

  it("checks both copies on the cycle", async () => {
    const problems: FixityProblem[] = [];
    const done = await fixity(new Date(Date.now() + 85 * DAY), problems);
    expect(done).toMatchObject({ ok: 6, failed: 0 });
    expect(problems).toEqual([]);
  });

  it("says which copy is good when one fails, and never touches either", async () => {
    const changed = Buffer.from(ONE);
    changed[10] = (changed[10] ?? 0) ^ 0xff;
    writeFileSync(store.pathFor(w.a, sha(ONE)), changed);
    const otherChanged = Buffer.from(TWO);
    otherChanged[5] = (otherChanged[5] ?? 0) ^ 0xff;
    writeFileSync(second.pathFor(w.a, sha(TWO)), otherChanged);
    const problems: FixityProblem[] = [];
    const done = await fixity(new Date(Date.now() + 170 * DAY), problems);
    expect(done.failed).toBe(2);
    const places = problems.map((p) => p.place).sort();
    expect(places).toEqual([
      `fixity: copy changed: ${w.a}; the second location's copy was found unchanged`,
      `fixity: second location: copy changed: ${w.a}; the files folder's copy was found unchanged`,
    ]);
    expect(problems.map((p) => p.errorCode).sort()).toEqual([
      "fixity_mismatch",
      "fixity_second_mismatch",
    ]);
    // Neither copy was touched.
    expect(readFileSync(store.pathFor(w.a, sha(ONE))).equals(changed)).toBe(true);
    expect(readFileSync(second.pathFor(w.a, sha(TWO))).equals(otherChanged)).toBe(true);
    // The Fixity report names both, with the other copy's state.
    const failing = await failingContents(w.db, w.a);
    expect(failing.map((f) => [f.sha256, f.location, f.outcome, f.otherOutcome]).sort()).toEqual(
      [
        [sha(ONE), "primary", "mismatch", "ok"],
        [sha(TWO), "second", "mismatch", "ok"],
      ].sort(),
    );
    // The copy pass doesn't copy from a files folder copy found wrong, nor
    // over a changed second copy.
    expect(await copy()).toEqual({ copied: 0, removed: 0, failed: 0 });
    expect(readFileSync(second.pathFor(w.a, sha(TWO))).equals(otherChanged)).toBe(true);
    // Nor when the same bytes are attached again (the content stored anew):
    // the changed second copy stays a person's to look at (no repair).
    await attach(TWO, "same-bytes-again.tif");
    expect(await copy()).toEqual({ copied: 0, removed: 0, failed: 0 });
    expect(readFileSync(second.pathFor(w.a, sha(TWO))).equals(otherChanged)).toBe(true);
    expect((await failingContents(w.db, w.a)).map((f) => f.location).sort()).toEqual([
      "primary",
      "second",
    ]);
    // Put right by hand, as the screen says: each from the good copy.
    writeFileSync(store.pathFor(w.a, sha(ONE)), ONE);
    writeFileSync(second.pathFor(w.a, sha(TWO)), TWO);
  });

  it("makes a second copy found missing again, from the files folder", async () => {
    unlinkSync(second.pathFor(w.a, sha(THREE)));
    const problems: FixityProblem[] = [];
    await fixity(new Date(Date.now() + 260 * DAY), problems);
    expect(problems.map((p) => p.place)).toContain(
      `fixity: second location: copy missing: ${w.a}; the files folder's copy was found unchanged`,
    );
    expect(await secondCheckOf(THREE)).toBe("missing");
    expect(await copy()).toMatchObject({ copied: 1 });
    expect(readFileSync(second.pathFor(w.a, sha(THREE))).equals(THREE)).toBe(true);
    expect(await secondCheckOf(THREE)).toBe("ok");
  });

  it("copies a later upload, and shows the second copy in the file's history", async () => {
    const fileId = await attach(LATER, "invented-later.tif");
    expect(await secondCopySummary(w.db, w.a)).toMatchObject({ waiting: 1 });
    expect(await copy()).toMatchObject({ copied: 1 });
    const history = await fileHistory(w.db, w.a, asset, fileId);
    expect(history?.secondFixity).toMatchObject({ outcome: "ok" });
    expect(history?.events.some((e) => e.type === "replication")).toBe(true);
  });

  it("keeps a removed file's copy until the purge deletes the files folder's, then removes it", async () => {
    const rows = await w.db.rows<{ id: string }>(sql`
      SELECT id::text AS id FROM public.stored_files
      WHERE organization_id = ${w.a}::uuid AND sha256 = ${sha(LATER)}`);
    const removed = await service.removeFile(ctx(), asset, rows[0]?.id ?? "", {
      expectedVersion: await version(asset),
    });
    expect(removed.ok).toBe(true);
    const kept = await w.db.rows<{ kept: boolean }>(
      sql`SELECT public.stored_content_kept(${w.a}::uuid, ${sha(LATER)}) AS kept`,
    );
    expect(kept[0]?.kept).toBe(false);
    // The files folder keeps it a week, then a day in the trash: so does the second location.
    expect(await copy()).toMatchObject({ removed: 0 });
    expect(existsSync(second.pathFor(w.a, sha(LATER)))).toBe(true);
    await w.db.execute(sql`
      INSERT INTO public.file_purge_steps
        (organization_id, id, kind, sha256, byte_size, removal_id, copy_mtime_ns, epoch, actor)
      VALUES (${w.a}::uuid, ${randomUUID()}::uuid, 'deleted', ${sha(LATER)}, ${LATER.length},
              ${randomUUID()}::uuid, 1, ${randomUUID()}::uuid, 'system:files-purge')`);
    expect(await copy()).toMatchObject({ removed: 1 });
    expect(existsSync(second.pathFor(w.a, sha(LATER)))).toBe(false);
    expect(await secondCheckOf(LATER)).toBe("missing");
    expect(await copy()).toEqual({ copied: 0, removed: 0, failed: 0 });
  });

  it("refuses a folder that lost its mark while copies are recorded there (a disk not mounted)", async () => {
    const moved = `${secondDir}-unmounted`;
    renameSync(secondDir, moved);
    mkdirSync(secondDir, { mode: 0o700 });
    try {
      const problems: SecondCopyProblem[] = [];
      expect(await copy({ problems })).toEqual({ copied: 0, removed: 0, failed: 0 });
      expect(problems.map((p) => p.errorCode)).toEqual(["second_copy_folder_lost"]);
      expect(existsSync(join(secondDir, SECOND_MARKER))).toBe(false);
      // The Fixity report says so too.
      expect((await report()).json.secondLocation).toEqual({
        state: "problem",
        problem: "folder_lost",
      });
    } finally {
      rmSync(secondDir, { recursive: true, force: true });
      renameSync(moved, secondDir);
    }
  });

  it("abandons a copy that stops answering, and the pass ends", async () => {
    const body = randomBytes(2048);
    await attach(body, "invented-stuck.tif");
    const problems: SecondCopyProblem[] = [];
    const started = Date.now();
    const done = await copyToSecondLocation({
      db: w.db,
      store,
      env,
      installId: install,
      stallMs: 40,
      report: (p) => problems.push(p),
      // A store whose writes never answer, nor its stop (a hung mount).
      openSecond: async (dir) => {
        const real = await openSecondStore(dir);
        return {
          ...real,
          receive: () => new Promise<never>(() => undefined),
          staleIncoming: () => new Promise<never>(() => undefined),
        };
      },
    });
    expect(done).toMatchObject({ copied: 0, failed: 1 });
    expect(problems.map((p) => p.errorCode)).toEqual(["second_copy_stalled"]);
    expect(Date.now() - started).toBeLessThan(15_000);
    // Copied normally afterwards.
    expect(await copy()).toMatchObject({ copied: 1 });
  }, 30_000);

  it("never replaces another file found where a copy belongs", async () => {
    const body = randomBytes(999);
    await attach(body, "invented-occupied.tif");
    const path = second.pathFor(w.a, sha(body));
    mkdirSync(join(path, ".."), { recursive: true, mode: 0o700 });
    writeFileSync(path, "someone else's bytes", { mode: 0o600 });
    const problems: SecondCopyProblem[] = [];
    expect(await copy({ problems })).toMatchObject({ copied: 0, failed: 1 });
    expect(problems.map((p) => p.errorCode)).toEqual(["second_copy_occupied"]);
    expect(readFileSync(path, "utf8")).toBe("someone else's bytes");
    // Cleared by a person: copied.
    unlinkSync(path);
    expect(await copy()).toMatchObject({ copied: 1 });
  });

  it("refuses a folder marked as another install's", async () => {
    const problems: SecondCopyProblem[] = [];
    const done = await copyToSecondLocation({
      db: w.db,
      store,
      env,
      installId: randomUUID(),
      report: (p) => problems.push(p),
    });
    expect(done).toEqual({ copied: 0, removed: 0, failed: 0 });
    expect(problems.map((p) => p.errorCode)).toEqual(["second_copy_folder_shared"]);
  });

  it("shows the second location on the Fixity report, never its path", async () => {
    const { status, json } = await report();
    expect(status).toBe(200);
    expect(json.secondLocation).toEqual({ state: "ready", sameDisk: true });
    // ONE, TWO (found right again after it was put back), THREE, the
    // once-stuck and the once-occupied file; LATER was removed.
    expect(json.second).toMatchObject({ copied: 5, waiting: 0, failing: 0 });
    expect(JSON.stringify(json)).not.toContain(root);
  });

  it("warns in the host check until a second location is set", async () => {
    const probe = (e: Record<string, string>) =>
      secondLocationProbe({ env: e, mode: "port", adminDir: root }, defaultHostCheckDeps);
    const unset = await probe({ OCULUS_FILES_DIR: filesDir });
    expect(unset).toMatchObject({ status: "warning", using: "none" });
    expect(unset.fix).toContain("OCULUS_SECOND_COPY_DIR");
    expect(unset.accepted).toBeUndefined();
    const same = await probe(env);
    expect(same).toMatchObject({ status: "warning" });
    expect(same.detail).toContain("same disk");
    const missing = await probe({ ...env, OCULUS_SECOND_COPY_DIR: join(root, "nowhere") });
    expect(missing).toMatchObject({ status: "warning" });
    expect(missing.detail).toContain("doesn't exist");
  });

  it("lets go of removed files' copies whose folder is gone, and never stops at odd ones (S-1882)", async () => {
    const purged = async (hash: string) => {
      await saveFixityCheck(w.db, w.a, hash, "ok", undefined, "second");
      await w.db.execute(sql`
        INSERT INTO public.file_purge_steps
          (organization_id, id, kind, sha256, byte_size, removal_id, copy_mtime_ns, epoch, actor,
           occurred_at)
        VALUES (${w.a}::uuid, ${randomUUID()}::uuid, 'deleted', ${hash}, 10, ${randomUUID()}::uuid,
                1, ${randomUUID()}::uuid, 'system:files-purge',
                clock_timestamp() + interval '1 minute')`);
    };
    const shas = join(secondDir, w.a, "sha256");
    const free = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, "0")).filter(
      (xx) => !existsSync(join(shas, xx)),
    );
    // Its folder was taken away by hand: the copy went with it.
    const gone = `${free[0] ?? ""}${"a".repeat(62)}`;
    await purged(gone);
    const problems: SecondCopyProblem[] = [];
    expect(await copy({ problems })).toMatchObject({ removed: 1 });
    expect(problems).toEqual([]);
    // A hundred whose folder is a link: left, said once, and new files still get their copy.
    // Not the folder the new file's own copy goes in, which one random file in 256 would hit.
    const fresh = randomBytes(900);
    const odd = free.slice(1).find((xx) => !sha(fresh).startsWith(xx)) ?? "";
    symlinkSync(root, join(shas, odd));
    const names = Array.from({ length: 100 }, (_, i) => odd + String(i).padStart(62, "0"));
    for (const name of names) await purged(name);
    await attach(fresh, "invented-fresh.tif");
    const started = Date.now();
    expect(await copy({ problems })).toMatchObject({ removed: 0, copied: 1 });
    expect(Date.now() - started).toBeLessThan(9_000);
    expect(problems.map((p) => p.errorCode)).toEqual(["second_copy_odd"]);
    unlinkSync(join(shas, odd));
    expect(await copy()).toMatchObject({ removed: 100 });
  });
});

describe("large copies in parts across runs (S-541)", () => {
  const inParts = (
    extra: {
      problems?: SecondCopyProblem[];
      openSecond?: (dir: string) => Promise<FileStore>;
    } = {},
  ) =>
    copyToSecondLocation({
      db: w.db,
      store,
      env,
      installId: install,
      resumableFromBytes: 1000,
      partBytes: 1000,
      report: (p) => extra.problems?.push(p),
      ...(extra.openSecond === undefined ? {} : { openSecond: extra.openSecond }),
    });
  const progressOf = async (body: Buffer) => {
    const rows = await w.db.rows<{ done_bytes: string; part_stamp: string | null }>(sql`
      SELECT done_bytes::text AS done_bytes, part_stamp FROM public.second_copy_progress
      WHERE organization_id = ${w.a}::uuid AND sha256 = ${sha(body)}`);
    return rows[0];
  };
  const partFile = (body: Buffer) => join(secondDir, w.a, "incoming", `${sha(body)}.resume`);

  it("copies a large file a part a run, each part kept, and places it whole at the end", async () => {
    const big = randomBytes(2600);
    await attach(big, "invented-large.tif");
    const problems: SecondCopyProblem[] = [];
    expect(await inParts({ problems })).toEqual({ copied: 0, removed: 0, failed: 0 });
    expect((await progressOf(big))?.done_bytes).toBe("960");
    expect(readFileSync(partFile(big)).equals(big.subarray(0, 960))).toBe(true);
    expect(existsSync(second.pathFor(w.a, sha(big)))).toBe(false);
    expect(await inParts({ problems })).toEqual({ copied: 0, removed: 0, failed: 0 });
    expect((await progressOf(big))?.done_bytes).toBe("1920");
    expect(await inParts({ problems })).toEqual({ copied: 1, removed: 0, failed: 0 });
    expect(problems).toEqual([]);
    expect(readFileSync(second.pathFor(w.a, sha(big))).equals(big)).toBe(true);
    expect(await secondCheckOf(big)).toBe("ok");
    expect(await progressOf(big)).toBeUndefined();
    expect(existsSync(partFile(big))).toBe(false);
    const events = await w.db.rows<{ note: string }>(sql`
      SELECT note FROM public.file_preservation_events
      WHERE organization_id = ${w.a}::uuid AND sha256 = ${sha(big)} AND event_type = 'replication'`);
    expect(events.map((e) => e.note)).toEqual([expect.stringContaining("in parts")]);
  });

  it("starts again when the partial file was changed between runs", async () => {
    const big = randomBytes(2200);
    await attach(big, "invented-large-two.tif");
    expect(await inParts()).toMatchObject({ copied: 0, failed: 0 });
    expect((await progressOf(big))?.done_bytes).toBe("960");
    // Someone's bytes in the partial file: never taken up.
    const tampered = Buffer.from(big.subarray(0, 960));
    tampered[3] = (tampered[3] ?? 0) ^ 0xff;
    writeFileSync(partFile(big), tampered);
    expect(await inParts()).toMatchObject({ copied: 0, failed: 0 });
    // Started again from the beginning, so the first part is right again.
    expect((await progressOf(big))?.done_bytes).toBe("960");
    expect(readFileSync(partFile(big)).equals(big.subarray(0, 960))).toBe(true);
    expect(await inParts()).toMatchObject({ copied: 0 });
    expect(await inParts()).toMatchObject({ copied: 1 });
    expect(readFileSync(second.pathFor(w.a, sha(big))).equals(big)).toBe(true);
  });

  it("keeps what earlier runs copied when a part fails to write", async () => {
    const big = randomBytes(2100);
    await attach(big, "invented-large-three.tif");
    expect(await inParts()).toMatchObject({ copied: 0, failed: 0 });
    expect((await progressOf(big))?.done_bytes).toBe("960");
    const problems: SecondCopyProblem[] = [];
    const done = await inParts({
      problems,
      // A disk that refuses the next part's write.
      openSecond: async (dir) => {
        const real = await openSecondStore(dir);
        return {
          ...real,
          appendPart: async (org, digest, from, chunks, options) =>
            real.appendPart(
              org,
              digest,
              from,
              (async function* () {
                for await (const chunk of chunks) {
                  yield chunk;
                  throw new Error("invented write failure");
                }
              })(),
              options,
            ),
        };
      },
    });
    expect(done).toMatchObject({ copied: 0, failed: 1 });
    expect(problems.map((p) => p.errorCode)).toEqual(["second_copy_write"]);
    // The first part stays, with its stamp, so the next run goes on from it.
    expect((await progressOf(big))?.done_bytes).toBe("960");
    expect(readFileSync(partFile(big)).equals(big.subarray(0, 960))).toBe(true);
    expect(await inParts()).toMatchObject({ copied: 0 });
    expect((await progressOf(big))?.done_bytes).toBe("1920");
    expect(await inParts()).toMatchObject({ copied: 1 });
    expect(readFileSync(second.pathFor(w.a, sha(big))).equals(big)).toBe(true);
  });

  it("leaves a copy another run holds, and drops a removed content's partial file", async () => {
    const big = randomBytes(3000);
    const fileId = await attach(big, "invented-large-four.tif");
    expect(await inParts()).toMatchObject({ copied: 0 });
    // Another server's run holds it now.
    await w.db.execute(sql`
      UPDATE public.second_copy_progress
      SET claim_token = ${randomUUID()}::uuid, claimed_until = clock_timestamp() + interval '1 hour'
      WHERE organization_id = ${w.a}::uuid AND sha256 = ${sha(big)}`);
    expect(await inParts()).toEqual({ copied: 0, removed: 0, failed: 0 });
    expect((await progressOf(big))?.done_bytes).toBe("960");
    await w.db.execute(sql`
      UPDATE public.second_copy_progress SET claimed_until = '-infinity'
      WHERE organization_id = ${w.a}::uuid AND sha256 = ${sha(big)}`);
    // Removed before its copy was made: the partial file goes.
    const removed = await service.removeFile(ctx(), asset, fileId, {
      expectedVersion: await version(asset),
    });
    expect(removed.ok).toBe(true);
    expect(await inParts()).toMatchObject({ copied: 0, failed: 0 });
    expect(await progressOf(big)).toBeUndefined();
    expect(existsSync(partFile(big))).toBe(false);
  });

  it("the file store's partial files: cut back on a failed part, swept only after a week", async () => {
    const digest = sha(Buffer.from("an invented partial file"));
    const first = await second.appendPart(
      w.a,
      digest,
      0,
      (async function* () {
        await Promise.resolve();
        yield Buffer.alloc(128, 1);
      })(),
    );
    expect(first).toMatchObject({ ok: true, size: 128 });
    await expect(
      second.appendPart(
        w.a,
        digest,
        128,
        (async function* () {
          await Promise.resolve();
          yield Buffer.alloc(64, 2);
          throw new Error("invented broken stream");
        })(),
      ),
    ).rejects.toThrow("invented broken stream");
    expect(readFileSync(join(secondDir, w.a, "incoming", `${digest}.resume`)).length).toBe(128);
    // Asked to go on past what the file holds: start again.
    expect(
      await second.appendPart(
        w.a,
        digest,
        4096,
        (async function* () {
          await Promise.resolve();
          yield Buffer.alloc(64);
        })(),
      ),
    ).toEqual({ ok: false, code: "restart" });
    // The six-hour sweep of uploads leaves it; a week's sweep takes it.
    expect(await second.staleIncoming(0)).toBe(0);
    expect(await second.partStamp(w.a, digest)).toMatch(/^\d+:128$/);
    const old = (Date.now() - 8 * DAY) / 1000;
    const { utimesSync } = await import("node:fs");
    utimesSync(join(secondDir, w.a, "incoming", `${digest}.resume`), old, old);
    expect(await second.staleIncoming(0)).toBe(1);
    expect(await second.partStamp(w.a, digest)).toBeUndefined();
  });
});

describe("putting a damaged copy back from the other copy (S-542)", () => {
  const ask = async (body: Record<string, unknown>) => {
    const res = await app.inject({
      method: "POST",
      url: "/api/system/preservation/fixity/repair",
      headers: {
        origin: SAME_ORIGIN.origin,
        [SITE_HEADER]: w.a1,
        cookie: `${OCULUS_COOKIES.session}=${token}`,
        [CSRF_HEADER]: csrfTokenFor(token) ?? "",
        "content-type": "application/json",
      },
      payload: JSON.stringify(body),
    });
    return { status: res.statusCode, json: res.json<Record<string, unknown>>() };
  };
  const checkOf = async (body: Buffer, location: "primary" | "second") => {
    const rows = await w.db.rows<{ outcome: string }>(sql`
      SELECT outcome FROM public.file_fixity
      WHERE organization_id = ${w.a}::uuid AND sha256 = ${sha(body)} AND location = ${location}`);
    return rows[0]?.outcome;
  };
  const codes = (json: Record<string, unknown>) =>
    ((json.issues ?? []) as { code: string }[]).map((i) => i.code);

  it("puts the files folder's damaged copy back from the second location's, with who did it", async () => {
    const changed = Buffer.from(ONE);
    changed[7] = (changed[7] ?? 0) ^ 0xff;
    writeFileSync(store.pathFor(w.a, sha(ONE)), changed);
    await saveFixityCheck(w.db, w.a, sha(ONE), "mismatch", { sha256: sha(changed), bytes: 4000 });
    const { status, json } = await ask({ sha256: sha(ONE), damaged: "primary" });
    expect(status).toBe(200);
    expect(json).toEqual({ repaired: "primary", bytes: ONE.length });
    expect(readFileSync(store.pathFor(w.a, sha(ONE))).equals(ONE)).toBe(true);
    expect(await checkOf(ONE, "primary")).toBe("ok");
    expect(await checkOf(ONE, "second")).toBe("ok");
    const events = await w.db.rows<{ agent: string; note: string }>(sql`
      SELECT agent, note FROM public.file_preservation_events
      WHERE organization_id = ${w.a}::uuid AND sha256 = ${sha(ONE)} AND event_type = 'replication'
      ORDER BY id DESC LIMIT 1`);
    expect(events[0]?.agent).toBe(`user:${w.root}`);
    expect(events[0]?.note).toContain("found mismatch, put back from the second location's copy");
    // Off the failing list.
    expect((await failingContents(w.db, w.a)).some((f) => f.sha256 === sha(ONE))).toBe(false);
  });

  it("puts the second location's damaged copy back from the files folder's", async () => {
    const changed = Buffer.from(TWO);
    changed[1] = (changed[1] ?? 0) ^ 0xff;
    writeFileSync(second.pathFor(w.a, sha(TWO)), changed);
    await saveFixityCheck(w.db, w.a, sha(TWO), "unreadable", undefined, "second");
    const { status } = await ask({ sha256: sha(TWO), damaged: "second" });
    expect(status).toBe(200);
    expect(readFileSync(second.pathFor(w.a, sha(TWO))).equals(TWO)).toBe(true);
    expect(await checkOf(TWO, "second")).toBe("ok");
  });

  it("writes nothing when the other copy, read again, has changed too", async () => {
    const mine = Buffer.from(THREE);
    mine[2] = (mine[2] ?? 0) ^ 0xff;
    const theirs = Buffer.from(THREE);
    theirs[9] = (theirs[9] ?? 0) ^ 0xff;
    writeFileSync(store.pathFor(w.a, sha(THREE)), mine);
    await saveFixityCheck(w.db, w.a, sha(THREE), "mismatch", { sha256: sha(mine), bytes: 3333 });
    // Changed since its last check, which found it right.
    writeFileSync(second.pathFor(w.a, sha(THREE)), theirs);
    const { status, json } = await ask({ sha256: sha(THREE), damaged: "primary" });
    expect(status).toBe(422);
    expect(codes(json)).toEqual(["other_copy_changed"]);
    expect(readFileSync(store.pathFor(w.a, sha(THREE))).equals(mine)).toBe(true);
    expect(await checkOf(THREE, "second")).toBe("mismatch");
    // Nothing to copy from now.
    const again = await ask({ sha256: sha(THREE), damaged: "primary" });
    expect(codes(again.json)).toEqual(["other_copy_not_right"]);
    writeFileSync(store.pathFor(w.a, sha(THREE)), THREE);
    writeFileSync(second.pathFor(w.a, sha(THREE)), THREE);
  });

  it("refuses a copy not recorded as damaged, and a content nothing holds", async () => {
    await saveFixityCheck(w.db, w.a, sha(THREE), "ok");
    const fine = await ask({ sha256: sha(ONE), damaged: "second" });
    expect(fine.status).toBe(422);
    expect(codes(fine.json)).toEqual(["not_failing"]);
    const unknown = await ask({ sha256: "e".repeat(64), damaged: "primary" });
    expect(codes(unknown.json)).toEqual(["unknown_content"]);
    const odd = await ask({ sha256: sha(ONE), damaged: "both" });
    expect(codes(odd.json)).toEqual(["invalid_location"]);
    const extra = await ask({ sha256: sha(ONE), damaged: "primary", force: true });
    expect(extra.status).toBe(422);
  });
});
