// The Claude connection through the service (T-107a, D-210), over a fresh
// database as the writer role: the switch, the sealed key, the levels, and
// above all the cap. A request marked as Claude's runs as the person with
// their access cut down to their level in every operation, nothing at all
// when the switch is off or they have no level, and Claude can never change
// its own settings or anyone's level. Every person, key and record here is
// invented.
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  newOrganizationId,
  newRecordId,
  type Issue,
  type OrganizationId,
  type SiteId,
  type UserId,
  type Validated,
} from "@oculus/core";
import {
  grantWriterRole,
  insertOrganization,
  insertTemplateVersion,
  loadSecretKeyring,
  migrate,
  openAssistantApiKey,
  openDatabase,
  sql,
  type Database,
  type Queryable,
} from "@oculus/db";
import {
  freshDatabase,
  testServerUrl,
  type TestDatabase,
} from "../../db/src/test-database.fixtures.js";
import { createService, type RecordService, type ServiceResult } from "./service.js";
import { actorOf, grant, makeSite, people, type People } from "./people.fixtures.js";

const keyring = loadSecretKeyring({ OCULUS_SECRET_KEY: randomBytes(32).toString("base64url") });
const API_KEY = `sk-ant-api03-invented${"x".repeat(40)}Q7z9`;

interface Setup {
  testDb: TestDatabase;
  owner: Database;
  writer: Database;
  role: string;
}

let setup: Promise<Setup> | undefined;
let s: Setup;
let service: RecordService;
let folks: People;
let peopleReady: Promise<People> | undefined;

async function withRole(q: Queryable, statement: string, role: string): Promise<void> {
  await q.rows(sql`SELECT set_config('oculus_test.role', ${role}, true),
                          set_config('oculus_test.statement', ${statement}, true)`);
  await q.execute(sql`DO $$ BEGIN
    EXECUTE format(current_setting('oculus_test.statement'), current_setting('oculus_test.role'));
  END $$`);
}

async function ready(): Promise<void> {
  setup ??= (async () => {
    const testDb = await freshDatabase();
    await migrate({ connectionString: testDb.url });
    const role = `oculus_t107a_writer_${newRecordId().slice(0, 8)}`;
    const server = openDatabase(testServerUrl(), { max: 1 });
    try {
      await server.transaction((q) => withRole(q, "CREATE ROLE %I LOGIN", role));
    } finally {
      await server.close();
    }
    const owner = openDatabase(testDb.url, { max: 4 });
    await owner.transaction((q) => grantWriterRole(q, role));
    const u = new URL(testDb.url);
    u.username = role;
    return { testDb, owner, writer: openDatabase(u.toString(), { max: 4 }), role };
  })();
  s = await setup;
  service = createService(s.writer);
  peopleReady ??= (async () => {
    const holding = newOrganizationId();
    ok(await insertOrganization(s.owner, { id: holding, name: "Invented Holding Society" }));
    return people(s.owner, holding);
  })();
  folks = await peopleReady;
}

beforeAll(() => ready().catch(() => undefined));

afterAll(async () => {
  const done = await setup?.catch(() => undefined);
  if (!done) return;
  for (const pool of [done.writer, done.owner]) await pool.close();
  await done.testDb.drop();
  const server = openDatabase(testServerUrl(), { max: 1 });
  try {
    await server.transaction((q) => withRole(q, "DROP ROLE IF EXISTS %I", done.role));
  } finally {
    await server.close();
  }
});

function ok<T>(result: Validated<T> | ServiceResult<T> | undefined): T {
  if (result === undefined) throw new Error("not found");
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return result.value;
}

function codes(result: { ok: boolean; issues?: readonly Issue[] }): string[] {
  return result.ok ? [] : (result.issues ?? []).map((i) => i.code);
}

interface World {
  org: OrganizationId;
  siteA: SiteId;
  siteB: SiteId;
  root: UserId;
  /** A reviewer on both sites (may create, edit and publish). */
  reviewer: UserId;
}

let count = 0;
async function world(): Promise<World> {
  await ready();
  count += 1;
  const org = newOrganizationId();
  ok(await insertOrganization(s.owner, { id: org, name: `Invented Society ${String(count)}` }));
  ok(
    await insertTemplateVersion(s.owner, {
      key: "t-object",
      organizationId: org,
      label: "Object",
      appliesTo: ["object"],
      fields: [
        {
          key: "description",
          label: "Description",
          kind: "text",
          required: false,
          repeatable: false,
          visibility: "public",
          inherited: false,
        },
      ],
    }),
  );
  const root = folks.root;
  const siteA = await makeSite(service, root, org, `Invented archive ${String(count)}`);
  const siteB = await makeSite(service, root, org, `Invented library ${String(count)}`);
  const reviewer = await folks.member(org, `reviewer-${String(count)}`);
  await grant(service, root, org, { userId: reviewer, role: "reviewer", siteId: null });
  return { org, siteA, siteB, root, reviewer };
}

const own = (w: World, userId: UserId, siteId: SiteId | null = null) => ({
  organizationId: w.org,
  actor: actorOf(userId),
  siteId,
});
const claude = (w: World, userId: UserId, siteId: SiteId | null = null) => ({
  ...own(w, userId, siteId),
  assistant: true as const,
});

async function turnOn(w: World, confirm: "every_change" | "risky_only" = "every_change") {
  const current = ok(await service.readAssistantSettings(own(w, w.root)));
  return ok(
    await service.changeAssistantSettings(
      own(w, w.root),
      {
        settings: { enabled: true, model: "claude-opus-5-5", confirm },
        ...(current.key === null ? { apiKey: API_KEY } : {}),
      },
      { expectedVersion: current.version },
      keyring,
    ),
  );
}

const draft = (title: string) => ({
  kind: "object",
  title,
  templateKey: "t-object",
  fields: { description: "Invented description" },
});

describe("settings and the key", () => {
  it("is off before the first save, and can't be turned on without a key", async () => {
    const w = await world();
    const first = ok(await service.readAssistantSettings(own(w, w.root)));
    expect(first).toMatchObject({ settings: { enabled: false }, key: null, version: 0 });
    const refused = await service.changeAssistantSettings(
      own(w, w.root),
      { settings: { enabled: true, model: "claude-opus-5-5", confirm: "every_change" } },
      { expectedVersion: 0 },
      keyring,
    );
    expect(codes(refused)).toEqual(["key_required"]);
  });

  it("seals the key, shows only its last four characters, and opens it only for its organization", async () => {
    const w = await world();
    const saved = await turnOn(w);
    expect(saved.settings.enabled).toBe(true);
    expect(saved.key?.hint).toBe("Q7z9");
    expect(JSON.stringify(saved)).not.toContain("invented");
    const [row] = await s.owner.rows<{ sealed: Buffer }>(sql`
      SELECT api_key_sealed AS sealed FROM public.assistant_settings
      WHERE organization_id = ${w.org}::uuid`);
    expect(row?.sealed.toString("latin1")).not.toContain("sk-ant");
    expect(await openAssistantApiKey(s.writer, w.org, keyring)).toBe(API_KEY);
    // Copied onto another organization's row, it doesn't open.
    const other = await world();
    await turnOn(other);
    await s.owner.execute(sql`
      UPDATE public.assistant_settings SET api_key_sealed = ${row?.sealed ?? null}
      WHERE organization_id = ${other.org}::uuid`);
    expect(await openAssistantApiKey(s.writer, other.org, keyring)).toBeUndefined();
    // Nothing of the key in the change log.
    const events = await s.owner.rows<{ after: unknown }>(sql`
      SELECT after FROM public.assistant_events WHERE organization_id = ${w.org}::uuid`);
    expect(JSON.stringify(events)).not.toContain("sk-ant");
  });

  it("removing the key turns Claude off, and a stale version is refused", async () => {
    const w = await world();
    const on = await turnOn(w);
    const stale = await service.changeAssistantSettings(
      own(w, w.root),
      { settings: on.settings },
      { expectedVersion: on.version - 1 },
      keyring,
    );
    expect(codes(stale)).toEqual(["version_conflict"]);
    const off = ok(
      await service.changeAssistantSettings(
        own(w, w.root),
        { settings: on.settings, apiKey: null },
        { expectedVersion: on.version },
        keyring,
      ),
    );
    expect(off).toMatchObject({ settings: { enabled: false }, key: null });
    expect(await openAssistantApiKey(s.writer, w.org, keyring)).toBeUndefined();
  });

  it("only system managers read or change the settings and levels", async () => {
    const w = await world();
    expect(codes(await service.readAssistantSettings(own(w, w.reviewer)))).toEqual([
      "not_permitted",
    ]);
    expect(
      codes(await service.setAssistantLevel(own(w, w.reviewer), w.reviewer, { reach: "system" })),
    ).toEqual(["not_permitted"]);
    expect(codes(await service.listAssistantLevels(own(w, w.reviewer)))).toEqual(["not_permitted"]);
  });
});

describe("the cap on every operation (D-210)", () => {
  it("does nothing for Claude while the switch is off, even at the whole-system level", async () => {
    const w = await world();
    ok(await service.setAssistantLevel(own(w, w.root), w.reviewer, { reach: "system" }));
    const made = await service.createRecord(claude(w, w.reviewer, w.siteA), draft("Invented bowl"));
    expect(codes(made)).toEqual(["not_permitted"]);
    // The person's own request is untouched.
    ok(await service.createRecord(own(w, w.reviewer, w.siteA), draft("Invented bowl")));
  });

  it("does nothing for someone with no level", async () => {
    const w = await world();
    await turnOn(w);
    const made = await service.createRecord(claude(w, w.reviewer, w.siteA), draft("Invented cup"));
    expect(codes(made)).toEqual(["not_permitted"]);
    const mine = ok(await service.myAssistant(own(w, w.reviewer)));
    expect(mine).toMatchObject({ enabled: true, level: { reach: "none" } });
  });

  it("keeps a sites level to its sites and abilities, and never beyond the person", async () => {
    const w = await world();
    await turnOn(w);
    ok(
      await service.setAssistantLevel(own(w, w.root), w.reviewer, {
        reach: "sites",
        sites: [w.siteA],
        abilities: ["catalog"],
      }),
    );
    // Catalog on site A: yes.
    const made = ok(
      await service.createRecord(claude(w, w.reviewer, w.siteA), draft("Invented lamp")),
    );
    // Site B: not a site Claude works on.
    expect(
      codes(await service.createRecord(claude(w, w.reviewer, w.siteB), draft("Invented jar"))),
    ).not.toEqual([]);
    // Publishing: the person may, the level doesn't allow it.
    const submitted = ok(
      await service.submitForReview(own(w, w.reviewer), made.record.id, {
        expectedVersion: made.version,
      }),
    );
    const publish = await service.publish(claude(w, w.reviewer), made.record.id, {
      expectedVersion: submitted.version,
    });
    expect(codes(publish)).toEqual(["not_permitted"]);
    // Deleting: neither.
    expect(
      codes(
        await service.deleteRecord(claude(w, w.reviewer), made.record.id, {
          expectedVersion: submitted.version,
        }),
      ),
    ).not.toEqual([]);
    // System settings: never on a sites level, even for a system manager.
    ok(
      await service.setAssistantLevel(own(w, w.root), w.root, {
        reach: "sites",
        sites: [w.siteA],
        abilities: ["catalog", "files", "publish", "delete", "donors", "site_setup", "people"],
      }),
    );
    expect(codes(await service.readEadSettings(claude(w, w.root)))).toEqual(["not_permitted"]);
    expect(
      codes(await service.createSite(claude(w, w.root), { organizationId: w.org, name: "x" })),
    ).toEqual(["not_permitted"]);
  });

  it("gives the whole-system level what the person has, and no more", async () => {
    const w = await world();
    await turnOn(w);
    ok(await service.setAssistantLevel(own(w, w.root), w.reviewer, { reach: "system" }));
    ok(await service.setAssistantLevel(own(w, w.root), w.root, { reach: "system" }));
    ok(await service.createRecord(claude(w, w.reviewer, w.siteB), draft("Invented clock")));
    // The reviewer isn't a system manager, so neither is their Claude.
    expect(codes(await service.readEadSettings(claude(w, w.reviewer)))).toEqual(["not_permitted"]);
    // A system manager's Claude at the whole-system level reads System settings.
    ok(await service.readEadSettings(claude(w, w.root)));
  });

  it("never lets Claude change its own settings or anyone's level", async () => {
    const w = await world();
    const on = await turnOn(w);
    ok(await service.setAssistantLevel(own(w, w.root), w.root, { reach: "system" }));
    expect(
      codes(await service.setAssistantLevel(claude(w, w.root), w.reviewer, { reach: "system" })),
    ).toEqual(["not_through_assistant"]);
    expect(
      codes(
        await service.changeAssistantSettings(
          claude(w, w.root),
          { settings: { ...on.settings, confirm: "risky_only" } },
          { expectedVersion: on.version },
          keyring,
        ),
      ),
    ).toEqual(["not_through_assistant"]);
    // Nor how a site's visitors sign in with Google or Microsoft (S-655).
    for (const refused of [
      await service.saveVisitorProvider(
        claude(w, w.root),
        "google",
        { clientId: "invented", clientSecret: "an-invented-secret-QRST", version: 0 },
        keyring,
      ),
      await service.removeVisitorProvider(claude(w, w.root), "google"),
      await service.setSiteVisitorProvider(claude(w, w.root), w.siteA, "google", { on: true }),
    ]) {
      expect(codes(refused)).toEqual(["not_through_assistant"]);
    }
  });

  it("refuses assistant on a job's context, or as anything but true", async () => {
    const w = await world();
    expect(
      codes(
        await service.myAssistant({
          organizationId: w.org,
          actor: "system:cleanup",
          assistant: true,
        }),
      ),
    ).toEqual(["invalid_assistant"]);
    expect(
      codes(await service.myAssistant({ ...own(w, w.root), assistant: "yes" } as never)),
    ).toEqual(["invalid_assistant"]);
  });

  it("refuses a level for someone outside the organization, or on another organization's site", async () => {
    const w = await world();
    const other = await world();
    const stranger = await folks.outsider(`stranger-${String(count)}`);
    expect(
      codes(await service.setAssistantLevel(own(w, w.root), stranger, { reach: "system" })),
    ).toEqual(["unknown_person"]);
    expect(
      codes(
        await service.setAssistantLevel(own(w, w.root), w.reviewer, {
          reach: "sites",
          sites: [other.siteA],
          abilities: [],
        }),
      ),
    ).toEqual(["unknown_site"]);
  });
});

describe("the action log", () => {
  it("logs actions, lets a person read only their own, and system managers everyone's", async () => {
    const w = await world();
    ok(
      await service.logAssistantAction(claude(w, w.reviewer), {
        conversationId: null,
        tool: "create_record",
        summary: { kind: "object" },
        confirmed: true,
        outcome: "ok",
      }),
    );
    ok(
      await service.logAssistantAction(claude(w, w.root), {
        conversationId: null,
        tool: "read_record",
        summary: {},
        confirmed: null,
        outcome: "not_permitted",
      }),
    );
    const mine = ok(await service.listAssistantActions(own(w, w.reviewer)));
    expect(mine.actions.map((a) => a.tool)).toEqual(["create_record"]);
    expect(
      codes(await service.listAssistantActions(own(w, w.reviewer), { userId: w.root })),
    ).toEqual(["not_permitted"]);
    const all = ok(await service.listAssistantActions(own(w, w.root)));
    expect(all.actions.map((a) => a.tool).sort()).toEqual(["create_record", "read_record"]);
    // Append-only.
    await expect(
      s.owner.execute(
        sql`DELETE FROM public.assistant_actions WHERE organization_id = ${w.org}::uuid`,
      ),
    ).rejects.toThrow();
  });
});
