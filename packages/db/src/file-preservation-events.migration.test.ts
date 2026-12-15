// The preservation history's migration (T-144b3, D-545): every format
// reading already saved becomes its content's first event, at the time it
// was made, an identifier ending in a space included (0534 allows one;
// independent review). Runs the migrations before 0565, adds readings, then
// 0565 alone.
import { copyFileSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, expect, it } from "vitest";
import { openDatabase } from "./client.js";
import { migrate } from "./migrate.js";
import { sql } from "./sql.js";
import { freshDatabase, type TestDatabase } from "./test-database.fixtures.js";

const MIGRATIONS = new URL("../migrations/", import.meta.url);
const THIS = "0565_file_preservation_events.sql";
const ORG = "11111111-1111-4111-8111-111111111111";
const A = "a".repeat(64);
const B = "b".repeat(64);

let db: TestDatabase | undefined;
let dir: string | undefined;

afterAll(async () => {
  await db?.drop();
  if (dir !== undefined) rmSync(dir, { recursive: true, force: true });
});

it("turns every saved format reading into its content's first event", async () => {
  db = await freshDatabase();
  dir = mkdtempSync(join(tmpdir(), "oculus-0565-"));
  const all = readdirSync(MIGRATIONS)
    .filter((f) => f.endsWith(".sql"))
    .sort();
  for (const name of all.filter((f) => f < THIS)) {
    copyFileSync(new URL(name, MIGRATIONS), join(dir, name));
  }
  await migrate({ connectionString: db.url, dir, log: () => undefined });
  const conn = openDatabase(db.url, { max: 1 });
  try {
    await conn.execute(
      sql`INSERT INTO public.organizations (id, name) VALUES (${ORG}::uuid, 'Invented')`,
    );
    await conn.execute(sql`
      INSERT INTO public.file_formats (organization_id, sha256, puid, name, version, media_type, risk, identifier)
      VALUES (${ORG}::uuid, ${A}, 'fmt/353', 'Tagged Image File Format', '6', 'image/tiff', 'acceptable', 'siegfried 1.11.1 '),
             (${ORG}::uuid, ${B}, NULL, 'Unknown', NULL, 'application/octet-stream', 'unidentified', 'oculus-signatures 1')`);
    copyFileSync(new URL(THIS, MIGRATIONS), join(dir, THIS));
    const result = await migrate({ connectionString: db.url, dir, log: () => undefined });
    expect(result.applied).toEqual([THIS]);
    const rows = await conn.rows<{
      sha256: string;
      outcome: string;
      agent: string;
      risk: string;
      same: boolean;
    }>(sql`
      SELECT e.sha256, e.outcome, e.agent, e.format_risk AS risk, e.occurred_at = f.identified_at AS same
      FROM public.file_preservation_events e
      JOIN public.file_formats f USING (organization_id, sha256)
      ORDER BY e.sha256`);
    expect(rows).toEqual([
      { sha256: A, outcome: "success", agent: "siegfried 1.11.1", risk: "acceptable", same: true },
      {
        sha256: B,
        outcome: "success",
        agent: "oculus-signatures 1",
        risk: "unidentified",
        same: true,
      },
    ]);
  } finally {
    await conn.close();
  }
}, 300_000);
