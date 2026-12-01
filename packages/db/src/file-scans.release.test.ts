// Releasing a false positive (S-040a, D-124, migration 0142): only
// release_file_quarantine takes a content out of quarantine, only while it
// is infected with the signature the caller saw, always with its `released`
// event (signature, reason, who), and back to pending with a new
// generation, so a fresh scan decides; every other way out stays refused,
// also with the release setting forged but the shape wrong. Every name and
// hash is invented; no real virus sample.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { newOrganizationId } from "@oculus/core";
import { insertOrganization } from "./catalog.js";
import { openDatabase, type Database } from "./client.js";
import {
  isReleaseReason,
  queueScan,
  recordScanResult,
  releaseQuarantine,
  scanState,
} from "./file-scans.js";
import { migrate } from "./migrate.js";
import { sql } from "./sql.js";
import { freshDatabase, type TestDatabase } from "./test-database.fixtures.js";

let testDb: TestDatabase;
let db: Database;
const org = newOrganizationId();
const other = newOrganizationId();
const MANAGER = "user:0f6b8a52-3c1e-4d7a-9b2f-5e8c1a7d3b90";
const SIGNATURE = "Oculus.Invented.Marker-1";
let next = 0;

/** A new invented content, queued and found infected. */
async function infected(organization = org): Promise<string> {
  next += 1;
  const sha = next.toString(16).padStart(64, "a");
  await db.transaction(async (tx) => {
    await queueScan(tx, organization, sha);
    const stored = await recordScanResult(
      tx,
      organization,
      sha,
      { state: "infected", signature: SIGNATURE },
      "system:virus-scan",
      0,
    );
    if (stored !== "stored") throw new Error("not stored");
  });
  return sha;
}

interface EventRow {
  kind: string;
  signature: string | null;
  reason: string | null;
  actor: string;
}

function events(sha: string): Promise<EventRow[]> {
  return db.rows<EventRow>(sql`
    SELECT kind, signature, reason, actor FROM public.file_scan_events
    WHERE organization_id = ${org}::uuid AND sha256 = ${sha} ORDER BY occurred_at, id`);
}

beforeAll(async () => {
  testDb = await freshDatabase();
  await migrate({ connectionString: testDb.url });
  db = openDatabase(testDb.url, { max: 2 });
  for (const [id, name] of [
    [org, "Invented Archive"],
    [other, "Invented Library"],
  ] as const) {
    const made = await insertOrganization(db, { id, name });
    if (!made.ok) throw new Error("no organization");
  }
}, 60_000);

afterAll(async () => {
  await db.close();
  await testDb.drop();
});

describe("releaseQuarantine", () => {
  it("releases an infected content to pending with a new generation, and logs why and who", async () => {
    const sha = await infected();
    const before = await db.rows<{ generation: number }>(sql`
      SELECT generation FROM public.file_scans
      WHERE organization_id = ${org}::uuid AND sha256 = ${sha}`);
    const outcome = await db.transaction((tx) =>
      releaseQuarantine(tx, org, sha, SIGNATURE, MANAGER, "The scanner's vendor confirmed it."),
    );
    expect(outcome).toBe("released");
    const state = await scanState(db, org, sha);
    expect(state).toMatchObject({
      state: "pending",
      signature: null,
      failure: null,
      attempts: 0,
      scannedAt: null,
    });
    expect(state?.nextAttemptAt).not.toBeNull();
    const after = await db.rows<{ generation: number; quarantined_at: string | null }>(sql`
      SELECT generation, quarantined_at FROM public.file_scans
      WHERE organization_id = ${org}::uuid AND sha256 = ${sha}`);
    expect(after[0]?.generation).toBe((before[0]?.generation ?? 0) + 1);
    expect(after[0]?.quarantined_at).toBeNull();
    expect(await events(sha)).toEqual([
      { kind: "infected", signature: SIGNATURE, reason: null, actor: "system:virus-scan" },
      {
        kind: "released",
        signature: SIGNATURE,
        reason: "The scanner's vendor confirmed it.",
        actor: MANAGER,
      },
    ]);
    // The settings the function used are cleared again in its transaction.
    const left = await db.transaction(async (tx) => {
      const other2 = await infected();
      await releaseQuarantine(tx, org, other2, SIGNATURE, MANAGER, "Checked by hand.");
      return tx.rows<{ target: string | null; reason: string | null }>(sql`
        SELECT current_setting('oculus.file_scan_release', true) AS target,
          current_setting('oculus.file_scan_release_reason', true) AS reason`);
    });
    expect(left).toEqual([{ target: "", reason: "" }]);
  });

  it("is quarantined again when the fresh scan still finds something", async () => {
    const sha = await infected();
    await db.transaction((tx) =>
      releaseQuarantine(tx, org, sha, SIGNATURE, MANAGER, "Thought to be a false positive."),
    );
    const generation = (
      await db.rows<{ generation: number }>(sql`
        SELECT generation FROM public.file_scans
        WHERE organization_id = ${org}::uuid AND sha256 = ${sha}`)
    )[0]?.generation;
    const again = await db.transaction((tx) =>
      recordScanResult(
        tx,
        org,
        sha,
        { state: "infected", signature: "Oculus.Invented.Marker-2" },
        "system:virus-scan",
        generation ?? 0,
      ),
    );
    expect(again).toBe("stored");
    expect(await scanState(db, org, sha)).toMatchObject({
      state: "infected",
      signature: "Oculus.Invented.Marker-2",
    });
    // The new verdict has its own quarantine time.
    const rows = await db.rows<{ quarantined: boolean }>(sql`
      SELECT quarantined_at IS NOT NULL AS quarantined FROM public.file_scans
      WHERE organization_id = ${org}::uuid AND sha256 = ${sha}`);
    expect(rows).toEqual([{ quarantined: true }]);
  });

  it("releases a content quarantined again a second time, each release logged and marked", async () => {
    // S-084: the fresh scan after a release found something else; that
    // verdict can be released in its turn, only under its own signature.
    const sha = await infected();
    await db.transaction((tx) =>
      releaseQuarantine(tx, org, sha, SIGNATURE, MANAGER, "First: the vendor confirmed it."),
    );
    await db.transaction((tx) =>
      recordScanResult(
        tx,
        org,
        sha,
        { state: "infected", signature: "Oculus.Invented.Marker-2" },
        "system:virus-scan",
        1,
      ),
    );
    // Quarantined again, still marked as released and never found clean.
    expect(await scanState(db, org, sha)).toMatchObject({ state: "infected", released: true });
    // The first signature is stale now.
    expect(
      await db.transaction((tx) =>
        releaseQuarantine(tx, org, sha, SIGNATURE, MANAGER, "Second, with the old signature."),
      ),
    ).toBe("changed");
    expect(
      await db.transaction((tx) =>
        releaseQuarantine(
          tx,
          org,
          sha,
          "Oculus.Invented.Marker-2",
          MANAGER,
          "Second: checked by hand.",
        ),
      ),
    ).toBe("released");
    expect(await scanState(db, org, sha)).toMatchObject({ state: "pending", released: true });
    const generation = await db.rows<{ generation: number }>(sql`
      SELECT generation FROM public.file_scans
      WHERE organization_id = ${org}::uuid AND sha256 = ${sha}`);
    expect(generation).toEqual([{ generation: 2 }]);
    expect((await events(sha)).map((e) => [e.kind, e.signature, e.reason])).toEqual([
      ["infected", SIGNATURE, null],
      ["released", SIGNATURE, "First: the vendor confirmed it."],
      ["infected", "Oculus.Invented.Marker-2", null],
      ["released", "Oculus.Invented.Marker-2", "Second: checked by hand."],
    ]);
    // A clean scan under the latest generation ends it; one claimed before
    // the second release doesn't.
    expect(
      await db.transaction((tx) =>
        recordScanResult(tx, org, sha, { state: "clean" }, "system:virus-scan", 1),
      ),
    ).toBe("stale");
    expect((await scanState(db, org, sha))?.released).toBe(true);
    await db.transaction((tx) =>
      recordScanResult(tx, org, sha, { state: "clean" }, "system:virus-scan", 2),
    );
    expect(await scanState(db, org, sha)).toMatchObject({ state: "clean", released: false });
  });

  it("starts a new row unmarked, whatever the INSERT says", async () => {
    // S-084: only the guard sets the released mark; a new row never has it.
    const sha = "f".repeat(64);
    await db.execute(sql`
      INSERT INTO public.file_scans (organization_id, sha256, state, released_at)
      VALUES (${org}::uuid, ${sha}, 'pending', clock_timestamp())`);
    expect(await scanState(db, org, sha)).toMatchObject({ state: "pending", released: false });
  });

  it("changes nothing for a content that isn't quarantined, or under another signature", async () => {
    const sha = await infected();
    expect(
      await db.transaction((tx) =>
        releaseQuarantine(tx, org, sha, "Oculus.Other.Marker", MANAGER, "Stale screen."),
      ),
    ).toBe("changed");
    expect((await scanState(db, org, sha))?.state).toBe("infected");
    // Released once; a second release (a double click) does nothing.
    expect(
      await db.transaction((tx) =>
        releaseQuarantine(tx, org, sha, SIGNATURE, MANAGER, "First release."),
      ),
    ).toBe("released");
    expect(
      await db.transaction((tx) =>
        releaseQuarantine(tx, org, sha, SIGNATURE, MANAGER, "Second release."),
      ),
    ).toBe("not_quarantined");
    expect((await events(sha)).filter((e) => e.kind === "released")).toHaveLength(1);
    // A content with no row at all.
    expect(
      await db.transaction((tx) =>
        releaseQuarantine(tx, org, "f".repeat(64), SIGNATURE, MANAGER, "No such content."),
      ),
    ).toBe("not_quarantined");
  });

  it("releases only the organization's own content", async () => {
    const sha = await infected(other);
    expect(
      await db.transaction((tx) =>
        releaseQuarantine(tx, org, sha, SIGNATURE, MANAGER, "Another organization's."),
      ),
    ).toBe("not_quarantined");
    expect((await scanState(db, other, sha))?.state).toBe("infected");
  });

  it("refuses a bad reason or actor before the database, and the database refuses them too", async () => {
    const sha = await infected();
    for (const reason of ["", "   ", "line\nbreak", "x".repeat(1001), "\u0085"]) {
      expect(isReleaseReason(reason), JSON.stringify(reason)).toBe(false);
      await expect(
        db.transaction((tx) => releaseQuarantine(tx, org, sha, SIGNATURE, MANAGER, reason)),
      ).rejects.toThrow(TypeError);
    }
    expect(isReleaseReason("é".repeat(1000))).toBe(true);
    // Code points, as char_length counts them: an emoji is one, not two.
    expect(isReleaseReason("\u{1F4DC}".repeat(1000))).toBe(true);
    expect(isReleaseReason("\u{1F4DC}".repeat(1001))).toBe(false);
    await expect(
      db.transaction((tx) => releaseQuarantine(tx, org, sha, SIGNATURE, "someone", "Fine.")),
    ).rejects.toThrow(TypeError);
    // Straight to the function: the event's checks refuse, and with them the release.
    for (const [who, why] of [
      [MANAGER, " "],
      [MANAGER, null],
      ["someone", "A reason."],
      [null, "A reason."],
    ] as const) {
      await expect(
        db.rows(sql`SELECT public.release_file_quarantine(${org}::uuid, ${sha}, ${SIGNATURE},
          ${who}::text, ${why}::text)`),
      ).rejects.toThrow(/file_scan_events|violates|null/);
    }
    expect((await scanState(db, org, sha))?.state).toBe("infected");
    expect((await events(sha)).map((e) => e.kind)).toEqual(["infected"]);
  });

  it("marks a released content until a scan finds it clean, and only the guard changes the mark", async () => {
    const sha = await infected();
    const where = sql`WHERE organization_id = ${org}::uuid AND sha256 = ${sha}`;
    expect((await scanState(db, org, sha))?.released).toBe(false);
    await db.transaction((tx) =>
      releaseQuarantine(tx, org, sha, SIGNATURE, MANAGER, "Checked by hand."),
    );
    expect((await scanState(db, org, sha))?.released).toBe(true);
    // A plain update can't clear it.
    await db.execute(sql`UPDATE public.file_scans SET released_at = NULL ${where}`);
    expect((await scanState(db, org, sha))?.released).toBe(true);
    // A failed fresh scan (the scanner down) leaves it marked.
    await db.transaction((tx) =>
      recordScanResult(
        tx,
        org,
        sha,
        { state: "failed", failure: "unavailable", retryInSeconds: 60 },
        "system:virus-scan",
        1,
      ),
    );
    expect(await scanState(db, org, sha)).toMatchObject({ state: "failed", released: true });
    // A clean scan clears it.
    await db.transaction((tx) =>
      recordScanResult(tx, org, sha, { state: "clean" }, "system:virus-scan", 1),
    );
    expect(await scanState(db, org, sha)).toMatchObject({ state: "clean", released: false });
    // And a plain update can't set it on a content never released.
    const never = await infected();
    await db.execute(sql`UPDATE public.file_scans SET released_at = clock_timestamp()
      WHERE organization_id = ${org}::uuid AND sha256 = ${never}`);
    expect((await scanState(db, org, never))?.released).toBe(false);
  });

  it("still refuses every other way out of quarantine, a forged setting included", async () => {
    const sha = await infected();
    const where = sql`WHERE organization_id = ${org}::uuid AND sha256 = ${sha}`;
    // A plain update, as 0048 refused.
    await expect(
      db.execute(sql`UPDATE public.file_scans SET state = 'clean', signature = NULL,
        quarantined_at = NULL ${where}`),
    ).rejects.toThrow(/stays quarantined/);
    // The setting forged, but not the release's shape: clean, not pending.
    await expect(
      db.transaction(async (tx) => {
        await tx.rows(sql`SELECT set_config('oculus.file_scan_release', ${`${org}/${sha}`}, true),
          set_config('oculus.file_scan_release_actor', ${MANAGER}, true),
          set_config('oculus.file_scan_release_reason', 'Forged.', true)`);
        await tx.execute(sql`UPDATE public.file_scans SET state = 'clean', signature = NULL,
          quarantined_at = NULL, scanned_at = NULL, next_attempt_at = NULL ${where}`);
      }),
    ).rejects.toThrow(/stays quarantined/);
    // The setting naming another content.
    await expect(
      db.transaction(async (tx) => {
        await tx.rows(sql`SELECT set_config('oculus.file_scan_release',
          ${`${org}/${"0".repeat(64)}`}, true)`);
        await tx.execute(sql`UPDATE public.file_scans SET state = 'pending', signature = NULL,
          quarantined_at = NULL, scanned_at = NULL, generation = generation + 1 ${where}`);
      }),
    ).rejects.toThrow(/stays quarantined/);
    // The signature or quarantine time still can't change in place.
    await expect(
      db.execute(sql`UPDATE public.file_scans SET signature = 'Oculus.Other' ${where}`),
    ).rejects.toThrow(/stays quarantined/);
    // Forged with the right shape, the guard still writes the event: never silent.
    await db.transaction(async (tx) => {
      await tx.rows(sql`SELECT set_config('oculus.file_scan_release', ${`${org}/${sha}`}, true),
        set_config('oculus.file_scan_release_actor', ${MANAGER}, true),
        set_config('oculus.file_scan_release_reason', 'By hand.', true)`);
      await tx.execute(sql`UPDATE public.file_scans SET state = 'pending', signature = NULL,
        quarantined_at = NULL, scanned_at = NULL, generation = generation + 1,
        next_attempt_at = clock_timestamp() ${where}`);
    });
    expect((await events(sha)).map((e) => [e.kind, e.reason])).toEqual([
      ["infected", null],
      ["released", "By hand."],
    ]);
    // Rows are still never deleted.
    await expect(db.execute(sql`DELETE FROM public.file_scans ${where}`)).rejects.toThrow(
      /never removed/,
    );
  });

  it("can't log a released event without a reason, or a reason on another kind", async () => {
    const sha = await infected();
    await expect(
      db.execute(sql`INSERT INTO public.file_scan_events (organization_id, id, kind, sha256,
        signature, actor) VALUES (${org}::uuid, gen_random_uuid(), 'released', ${sha},
        ${SIGNATURE}, ${MANAGER})`),
    ).rejects.toThrow(/file_scan_events_shape/);
    await expect(
      db.execute(sql`INSERT INTO public.file_scan_events (organization_id, id, kind, sha256,
        reason, actor) VALUES (${org}::uuid, gen_random_uuid(), 'clean', ${sha},
        'Not for this kind.', 'system:virus-scan')`),
    ).rejects.toThrow(/file_scan_events_shape/);
  });
});
