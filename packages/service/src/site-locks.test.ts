// Site passwords in the service (T-019d2, D-052, D-128): with the request's
// session in the context, a person's grants leave out every site with a
// password that session hasn't unlocked, in every operation (the working
// site, records there, the person's own access); a grant on every site
// still reaches the others; an unlock opens the site for that session only;
// a change of password closes it again; system managers and jobs are never
// limited; a context naming a session that isn't the person's unlocks
// nothing. Every person, site, record and password here is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  newOrganizationId,
  type Issue,
  type OrganizationId,
  type RecordId,
  type SessionId,
  type SiteId,
  type UserId,
  type Validated,
} from "@oculus/core";
import {
  beginSession,
  completeSecondStep,
  insertOrganization,
  insertTemplateVersion,
  migrate,
  openDatabase,
  resolveSession,
  setSitePassword,
  unlockSite,
  sql,
  type Database,
} from "@oculus/db";
import {
  giveTestFactor,
  testKeyring,
  type TestFactor,
} from "../../db/src/second-factor.fixtures.js";
import { freshDatabase, type TestDatabase } from "../../db/src/test-database.fixtures.js";
import { contextFromSession } from "./access.js";
import { TEST_PASSWORD, actorOf, grant, makeSite, people, type People } from "./people.fixtures.js";
import { createService, type RecordService, type ServiceResult } from "./service.js";

const SITE_PASSWORD = "harbor kettle orchard 1909";
const NEW_SITE_PASSWORD = "copper meadow ferry 1887";

let testDb: TestDatabase;
let db: Database;
let service: RecordService;
let folks: People;
const keys = testKeyring();
const factors = new Map<UserId, TestFactor>();

let org: OrganizationId;
let locked: SiteId;
let open: SiteId;
let record: RecordId;
let person: UserId;

function ok<T>(result: Validated<T> | ServiceResult<T>): T {
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return result.value;
}

function codes(result: { ok: boolean; issues?: readonly Issue[] }): string[] {
  return result.ok ? [] : (result.issues ?? []).map((i) => i.code);
}

/** A full session through a real sign-in and second step; its token and ID. */
async function signIn(userId: UserId): Promise<{ token: string; sessionId: SessionId }> {
  const [row] = await db.rows<{ email: string }>(sql`
    SELECT email FROM public.users WHERE id = ${userId}::uuid`);
  if (!factors.has(userId)) factors.set(userId, await giveTestFactor(db, keys, userId));
  const started = await beginSession(db, {
    email: row?.email ?? "",
    password: TEST_PASSWORD,
    source: "10.73.0.1",
    organizationId: org,
  });
  if (!started.ok) throw new Error(JSON.stringify(started));
  const code = factors.get(userId)?.codes.pop();
  if (code === undefined) throw new Error("no recovery code left");
  const done = await completeSecondStep(db, keys, started.token, {
    recoveryCode: code,
    source: "10.73.0.1",
  });
  if (!done.ok) throw new Error(JSON.stringify(done));
  const resolved = await resolveSession(db, done.token);
  if (!resolved.ok) throw new Error("no session");
  return { token: done.token, sessionId: resolved.session.sessionId };
}

beforeAll(async () => {
  testDb = await freshDatabase();
  await migrate({ connectionString: testDb.url });
  db = openDatabase(testDb.url, { max: 6 });
  service = createService(db);
  org = newOrganizationId();
  ok(await insertOrganization(db, { id: org, name: "Invented Lantern Society" }));
  ok(
    await insertTemplateVersion(db, {
      key: "t-object",
      organizationId: org,
      label: "Object",
      appliesTo: ["object"],
      fields: [
        {
          key: "note",
          label: "Note",
          kind: "text",
          required: false,
          repeatable: false,
          visibility: "staff",
          inherited: false,
        },
      ],
    }),
  );
  folks = await people(db, org);
  locked = await makeSite(service, folks.root, org, "Invented Reading Room");
  open = await makeSite(service, folks.root, org, "Invented Annex");
  // A record on the site that will have a password, made by the system manager.
  record = ok(
    await service.createRecord(
      { organizationId: org, actor: actorOf(folks.root), siteId: locked },
      { kind: "object", title: "Invented Brass Lantern", templateKey: "t-object", fields: {} },
    ),
  ).record.id;
  person = await folks.member(org, "Cataloger");
  // A role on every site of the organization.
  await grant(service, folks.root, org, { userId: person, role: "cataloger", siteId: null });
  ok(
    await setSitePassword(db, (await signIn(folks.root)).token, {
      organizationId: org,
      siteId: locked,
      password: SITE_PASSWORD,
    }),
  );
}, 120_000);

afterAll(async () => {
  await db.close();
  await testDb.drop();
});

describe("a site with a password, in the service", () => {
  it("is closed to a session that hasn't unlocked it, and the other sites stay open", async () => {
    const { sessionId } = await signIn(person);
    const context = contextFromSession({ userId: person, organizationId: org, sessionId });
    expect(context).toEqual({ organizationId: org, actor: actorOf(person), sessionId });
    // The working site: answered as a site that doesn't exist.
    expect(codes(await service.siteAbilities({ ...context, siteId: locked }))).toEqual([
      "unknown_site",
    ]);
    expect(ok(await service.siteAbilities({ ...context, siteId: open })).createKinds).toContain(
      "object",
    );
    // A record there: the same as one that doesn't exist.
    expect(codes(await service.readRecord(context, record))).toEqual(["unknown_record"]);
    // A new record there.
    expect(
      codes(
        await service.createRecord(
          { ...context, siteId: locked },
          { kind: "object", title: "Invented Tin Cup", templateKey: "t-object", fields: {} },
        ),
      ).length,
    ).toBeGreaterThan(0);
    // The person's grants: the role on every site now names only the open one.
    const access = ok(await service.myAccess(context));
    expect(access.grants).toEqual([{ role: "cataloger", siteId: open, scope: null }]);
  });

  it("opens for the session that unlocked it, only that one, until the password changes", async () => {
    const first = await signIn(person);
    const second = await signIn(person);
    const unlocked = await unlockSite(db, first.token, { siteId: locked, password: SITE_PASSWORD });
    if (!unlocked.ok) throw new Error(JSON.stringify(unlocked));
    const context = contextFromSession(unlocked.session);
    expect(ok(await service.readRecord(context, record)).record.title).toBe(
      "Invented Brass Lantern",
    );
    expect(ok(await service.myAccess(context)).grants).toEqual([
      { role: "cataloger", siteId: null, scope: null },
    ]);
    const other = contextFromSession({ userId: person, organizationId: org, ...second });
    expect(codes(await service.readRecord(other, record))).toEqual(["unknown_record"]);
    // A system manager is never limited, whatever the session.
    const root = contextFromSession({
      userId: folks.root,
      organizationId: org,
      sessionId: unlocked.session.sessionId,
    });
    expect(ok(await service.readRecord(root, record)).record.id).toBe(record); // a system manager
    const colleague = await folks.member(org, "Colleague");
    await grant(service, folks.root, org, { userId: colleague, role: "cataloger", siteId: null });
    const borrowed = {
      organizationId: org,
      actor: actorOf(colleague),
      sessionId: unlocked.session.sessionId,
    };
    expect(codes(await service.readRecord(borrowed, record))).toEqual(["unknown_record"]);
    // A new password closes it again.
    ok(
      await setSitePassword(db, (await signIn(folks.root)).token, {
        organizationId: org,
        siteId: locked,
        password: NEW_SITE_PASSWORD,
      }),
    );
    expect(codes(await service.readRecord(context, record))).toEqual(["unknown_record"]);
  });

  it("doesn't limit system managers or a context with no session (jobs, commands)", async () => {
    const { sessionId } = await signIn(folks.root);
    const root = contextFromSession({ userId: folks.root, organizationId: org, sessionId });
    expect(ok(await service.readRecord(root, record)).record.id).toBe(record);
    // No session: nothing is locked.
    const plain = { organizationId: org, actor: actorOf(person) };
    expect(ok(await service.readRecord(plain, record)).record.id).toBe(record);
  });

  it("refuses a malformed session ID in the context", async () => {
    const context = {
      organizationId: org,
      actor: actorOf(person),
      sessionId: "not-a-session" as SessionId,
    };
    expect(codes(await service.readRecord(context, record))).toEqual(["invalid_session"]);
    const upper = { ...context, sessionId: "0B5E3C1A-7D2F-4A6B-8C9D-1E2F3A4B5C6D" as SessionId };
    expect(codes(await service.readRecord(upper, record))).toEqual(["invalid_session"]);
  });
  it("an approver's session doesn't decide the proposer's rights on a site with a password (S-086a)", async () => {
    const root = { organizationId: org, actor: actorOf(folks.root) };
    ok(
      await setSitePassword(db, (await signIn(folks.root)).token, {
        organizationId: org,
        siteId: locked,
        password: SITE_PASSWORD,
      }),
    );
    // A record that can be published (a rights statement, D-015), on the locked site.
    ok(
      await insertTemplateVersion(db, {
        key: "t-public-object",
        organizationId: org,
        label: "Public object",
        appliesTo: ["object"],
        fields: ["rights", "note"].map((key) => ({
          key,
          label: key,
          kind: key === "rights" ? "rights" : "text",
          required: false,
          repeatable: false,
          visibility: "public",
          inherited: false,
        })),
      }),
    );
    const draft = {
      kind: "object",
      title: "Invented Tin Lantern",
      templateKey: "t-public-object",
      fields: { rights: { uri: "http://rightsstatements.org/vocab/InC/1.0/" }, note: "Tin." },
    };
    const made = ok(await service.createRecord({ ...root, siteId: locked }, draft));
    const shown = made.record.id;
    const published = ok(await service.publish(root, shown, { expectedVersion: made.version }));
    ok(await service.changeApprovalStep(root, true));
    try {
      // The cataloger proposes in her own session, the site unlocked.
      const hers = await unlockSite(db, (await signIn(person)).token, {
        siteId: locked,
        password: SITE_PASSWORD,
      });
      if (!hers.ok) throw new Error(JSON.stringify(hers));
      const proposed = ok(
        await service.proposeRecordChange(
          contextFromSession(hers.session),
          shown,
          { ...draft, fields: { ...draft.fields, note: "Proposed behind the site's password." } },
          { expectedVersion: published.version },
        ),
      );
      // A site manager approves in his session, which unlocked the site for him only.
      const manager = await folks.member(org, "Manager");
      await grant(service, folks.root, org, {
        userId: manager,
        role: "site_manager",
        siteId: locked,
      });
      const his = await unlockSite(db, (await signIn(manager)).token, {
        siteId: locked,
        password: SITE_PASSWORD,
      });
      if (!his.ok) throw new Error(JSON.stringify(his));
      const approved = ok(
        await service.approveRecordChange(contextFromSession(his.session), proposed.id),
      );
      expect(approved.change.state).toBe("approved");
    } finally {
      ok(await service.changeApprovalStep(root, false));
    }
  }, 60_000);
});
