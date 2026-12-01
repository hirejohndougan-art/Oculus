// An organization's EAD settings (S-071b, migration 0195), on a real
// database: read and replaced by version, every change in the change log,
// and the database's own checks behind the service's.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  newOrganizationId,
  type EadSettings,
  type OrganizationId,
  type UserId,
} from "@oculus/core";
import { createFirstSystemAdmin } from "./accounts.js";
import { openDatabase, type Database } from "./client.js";
import { insertOrganization } from "./catalog.js";
import { readEadSettings, writeEadSettings } from "./ead-settings.js";
import { migrate } from "./migrate.js";
import { sql } from "./sql.js";
import { freshDatabase, type TestDatabase } from "./test-database.fixtures.js";

let testDb: TestDatabase;
let db: Database;
let admin: UserId;

beforeAll(async () => {
  testDb = await freshDatabase();
  await migrate({ connectionString: testDb.url });
  db = openDatabase(testDb.url, { max: 3 });
  const made = await createFirstSystemAdmin(db, {
    email: "root@example.org",
    displayName: "Invented Root",
    password: "Invented river bend lantern 2026",
  });
  if (!made.ok) throw new Error("no admin");
  admin = made.value.userId;
}, 120_000);
afterAll(async () => {
  await db.close();
  await testDb.drop();
});

async function organization(): Promise<OrganizationId> {
  const id = newOrganizationId();
  const made = await insertOrganization(db, { id, name: "Invented Historical Society" });
  expect(made.ok).toBe(true);
  return id;
}

const FULL: EadSettings = {
  agencyCode: "US-TxAuHRH",
  countryCode: "US",
  agencyName: "Invented Historical Society",
  descriptionLanguage: { label: "English", code: "eng", scriptCode: "Latn" },
};

const write = (org: OrganizationId, settings: EadSettings, expected: number) =>
  db.transaction((tx) => writeEadSettings(tx, org, settings, expected, admin));

const log = (org: OrganizationId) =>
  db.rows<{ version: number; agency_code: string | null; agency_name: string | null; by: string }>(
    sql`SELECT version, agency_code, agency_name, changed_by::text AS by
        FROM public.ead_settings_events WHERE organization_id = ${org}::uuid ORDER BY version`,
  );

describe("an organization's EAD settings", () => {
  it("start empty at version 0, and are unknown for an unknown organization", async () => {
    const org = await organization();
    expect(await readEadSettings(db, org)).toEqual({
      settings: {},
      version: 0,
      changedBy: null,
      changedAt: null,
    });
    expect(await readEadSettings(db, newOrganizationId())).toBeUndefined();
    expect(await readEadSettings(db, "not-an-id" as OrganizationId)).toBeUndefined();
    const unknown = await write(newOrganizationId(), FULL, 0);
    expect(unknown.ok ? [] : unknown.issues.map((i) => i.code)).toEqual(["unknown_organization"]);
  });

  it("are replaced from the version read, each change in the log, one organization at a time", async () => {
    const org = await organization();
    const other = await organization();
    const first = await write(org, FULL, 0);
    if (!first.ok) throw new Error(JSON.stringify(first.issues));
    expect(first.value.settings).toEqual(FULL);
    expect([first.value.version, first.value.changedBy]).toEqual([1, admin]);
    expect(first.value.changedAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    expect(await readEadSettings(db, org)).toEqual(first.value);
    expect((await readEadSettings(db, other))?.version).toBe(0);

    // A change from a version already replaced is refused, and changes nothing.
    const stale = await write(org, { agencyCode: "US-other" }, 0);
    expect(stale.ok ? [] : stale.issues.map((i) => i.code)).toEqual(["version_conflict"]);
    // The same settings again: nothing changes, no new version, no log row.
    const same = await write(org, FULL, 1);
    expect(same.ok && same.value.version).toBe(1);
    // A setting left out is cleared.
    const fewer = await write(org, { agencyCode: "US-TxAuHRH", agencyName: "Invented Society" }, 1);
    if (!fewer.ok) throw new Error(JSON.stringify(fewer.issues));
    expect(fewer.value.settings).toEqual({
      agencyCode: "US-TxAuHRH",
      agencyName: "Invented Society",
    });
    expect(fewer.value.version).toBe(2);
    const cleared = await write(org, {}, 2);
    expect(cleared.ok && cleared.value.settings).toEqual({});

    expect(await log(org)).toEqual([
      { version: 1, agency_code: "US-TxAuHRH", agency_name: FULL.agencyName, by: admin },
      { version: 2, agency_code: "US-TxAuHRH", agency_name: "Invented Society", by: admin },
      { version: 3, agency_code: null, agency_name: null, by: admin },
    ]);
    expect(await log(other)).toEqual([]);
  });

  it("two changes from the same version: one is taken, the other told to reload", async () => {
    const org = await organization();
    const results = await Promise.all([
      write(org, { countryCode: "US" }, 0),
      write(org, { countryCode: "MX" }, 0),
    ]);
    expect(results.filter((r) => r.ok).length).toBe(1);
    expect(results.find((r) => !r.ok)?.ok === false).toBe(true);
    expect((await readEadSettings(db, org))?.version).toBe(1);
    expect((await log(org)).length).toBe(1);
  });
});

describe("the database's own rules for the settings (0195)", () => {
  const set = (org: OrganizationId, assignments: string) =>
    db.transaction(async (tx) => {
      await tx.rows(sql`SELECT set_config('oculus_test.org', ${org}, true),
                               set_config('oculus_test.by', ${admin}, true),
                               set_config('oculus_test.set', ${assignments}, true)`);
      await tx.execute(sql`DO $$ BEGIN
        EXECUTE 'UPDATE public.organizations SET ' || current_setting('oculus_test.set')
          || ' WHERE id = $1::uuid' USING current_setting('oculus_test.org');
      END $$`);
    });
  const STEP =
    ", ead_settings_version = ead_settings_version + 1, ead_settings_changed_at = clock_timestamp(), ead_settings_changed_by = current_setting('oculus_test.by')::uuid";

  it("refuses a code or name of the wrong shape", async () => {
    const org = await organization();
    for (const bad of [
      "ead_agency_code = 'US'",
      "ead_agency_code = 'US-Tx/AuHRH'",
      "ead_agency_code = 'US-ABCDEFGHIJKL'",
      "ead_country_code = 'usa'",
      "ead_agency_name = ''",
      "ead_agency_name = ' padded '",
      "ead_agency_name = E'two\\nlines'",
      `ead_agency_name = '${"x".repeat(201)}'`,
      "ead_language_name = 'English', ead_language_code = 'en'",
      "ead_language_name = 'English', ead_script_code = 'latn'",
      // A language's codes come with its name.
      "ead_language_code = 'eng'",
    ]) {
      await expect(set(org, bad + STEP), bad).rejects.toThrow(/organizations_ead_/);
    }
    await set(org, "ead_agency_code = 'US-TxAuHRH', ead_language_name = 'English'" + STEP);
    expect((await readEadSettings(db, org))?.settings).toEqual({
      agencyCode: "US-TxAuHRH",
      descriptionLanguage: { label: "English" },
    });
  });

  it("refuses a change that skips the version or names nobody, and a version moved on its own", async () => {
    const org = await organization();
    await expect(set(org, "ead_country_code = 'US'")).rejects.toThrow(
      /organizations_ead_settings_step|next version/,
    );
    await expect(
      set(
        org,
        "ead_country_code = 'US', ead_settings_version = 5, ead_settings_changed_at = clock_timestamp(), ead_settings_changed_by = current_setting('oculus_test.by')::uuid",
      ),
    ).rejects.toThrow(/next version/);
    await expect(
      set(org, "ead_country_code = 'US', ead_settings_version = ead_settings_version + 1"),
    ).rejects.toThrow(/names who made it/);
    await expect(set(org, "ead_settings_version = ead_settings_version + 1")).rejects.toThrow(
      /changes only with them/,
    );
    expect((await readEadSettings(db, org))?.version).toBe(0);
    expect(await log(org)).toEqual([]);
  });

  it("keeps the change log: no row changed, removed or emptied", async () => {
    const org = await organization();
    expect((await write(org, FULL, 0)).ok).toBe(true);
    await expect(
      db.execute(sql`UPDATE public.ead_settings_events SET agency_code = NULL
        WHERE organization_id = ${org}::uuid`),
    ).rejects.toThrow();
    await expect(
      db.execute(sql`DELETE FROM public.ead_settings_events WHERE organization_id = ${org}::uuid`),
    ).rejects.toThrow();
    await expect(db.execute(sql`TRUNCATE public.ead_settings_events`)).rejects.toThrow();
    expect((await log(org)).length).toBe(1);
  });
});
