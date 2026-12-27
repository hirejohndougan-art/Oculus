// The Claude connector's connections and the sign-in they came from (review
// run 2, S-1410): a connection lasts only while the person could still have
// made it. One allowed after the password alone ends with the rule that let
// the password alone in, or once the person sets up two-step sign-in; a code
// given before a password change is worth nothing after it. And the action
// log keeps what Claude was asked, whatever characters it held. Every person
// and address is invented (example.org, RFC 2606).
import { createHash, randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { newOrganizationId, type OrganizationId, type UserId, type Validated } from "@oculus/core";
import {
  acceptInvitation,
  createFirstSystemAdmin,
  createInvitation,
  type InvitationMessage,
} from "./accounts.js";
import { listAssistantActions, logAssistantAction, writeAssistantSettings } from "./assistant.js";
import { insertOrganization } from "./catalog.js";
import { openDatabase, type Database } from "./client.js";
import {
  allowConnectorRequest,
  listConnectorGrants,
  liveConnectorGrant,
  redeemConnectorCode,
  refreshConnectorGrant,
  registerConnectorClient,
  resolveConnectorToken,
  startConnectorRequest,
  type ConnectorTokens,
} from "./connector.js";
import { migrate } from "./migrate.js";
import { readSystemSettings, writeSystemSettings } from "./permissions.js";
import { giveTestFactor, testKeyring } from "./second-factor.fixtures.js";
import { sql } from "./sql.js";
import { freshDatabase, type TestDatabase } from "./test-database.fixtures.js";

const CALLBACK = "https://claude.example/callback";
const RESOURCE = "https://admin.example.org/api/mcp";
const keys = testKeyring();
let testDb: TestDatabase;
let db: Database;
let admin: UserId;
let org: OrganizationId;
let client: string;

function ok<T>(result: Validated<T>): T {
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return result.value;
}

let counter = 0;
async function member(): Promise<UserId> {
  counter += 1;
  const email = `connected.person${String(counter)}@example.org`;
  const box: InvitationMessage[] = [];
  ok(
    await createInvitation(db, { organizationId: org, email, invitedBy: admin }, (m) => {
      box.push(m);
      return Promise.resolve();
    }),
  );
  return ok(
    await acceptInvitation(db, {
      token: box[0]?.token ?? "",
      organizationId: org,
      email,
      displayName: "Invented Connected Person",
      password: "an invented passphrase for the connector",
    }),
  ).userId;
}

async function setRule(rule: unknown): Promise<void> {
  const current = ok(await readSystemSettings(db));
  ok(
    await writeSystemSettings(
      db,
      { sessionIdleMinutes: 30, sessionAbsoluteMinutes: 720, secondStepMethods: rule },
      current.version,
      admin,
    ),
  );
}

/** A code the person allowed, and how to trade it. */
async function allowed(userId: UserId) {
  const verifier = randomBytes(40).toString("base64url");
  const request = await startConnectorRequest(db, {
    clientId: client,
    redirectUri: CALLBACK,
    state: null,
    codeChallenge: createHash("sha256").update(verifier).digest("base64url"),
    resource: RESOURCE,
  });
  const code = await allowConnectorRequest(db, request, {
    userId,
    organizationId: org,
    access: "read",
  });
  return () =>
    redeemConnectorCode(db, {
      code,
      clientId: client,
      redirectUri: CALLBACK,
      verifier,
      resource: RESOURCE,
    });
}

async function connect(userId: UserId): Promise<ConnectorTokens> {
  const done = await (await allowed(userId))();
  if (!done.ok) throw new Error(done.code);
  return done.tokens;
}

const works = async (tokens: ConnectorTokens): Promise<boolean> =>
  (await resolveConnectorToken(db, tokens.accessToken)) !== undefined;

/** Everything a connection opens is shut: its token, its refresh, its queued work; and it says so. */
async function expectEnded(userId: UserId, tokens: ConnectorTokens): Promise<void> {
  expect(await works(tokens)).toBe(false);
  expect(await refreshConnectorGrant(db, { token: tokens.refreshToken, clientId: client })).toEqual(
    { ok: false, code: "invalid_grant" },
  );
  const [listed] = await listConnectorGrants(db, org, userId);
  expect(listed?.endedAt).toEqual(expect.any(String));
  expect(await liveConnectorGrant(db, listed?.id)).toBeUndefined();
}

beforeAll(async () => {
  testDb = await freshDatabase();
  await migrate({ connectionString: testDb.url });
  db = openDatabase(testDb.url, { max: 4 });
  admin = ok(
    await createFirstSystemAdmin(db, {
      email: "connector.admin@example.org",
      displayName: "Connector Admin",
      password: "a connector admin passphrase, invented",
    }),
  ).userId;
  org = newOrganizationId();
  ok(await insertOrganization(db, { id: org, name: "Invented Connected Society" }));
  const saved = await writeAssistantSettings(
    db,
    org,
    {
      enabled: false,
      model: "claude-opus-5-5",
      confirm: "every_change",
      connector: true,
      serverLogs: false,
    },
    undefined,
    0,
    admin,
  );
  expect(saved.ok).toBe(true);
  client = (
    await registerConnectorClient(db, { name: "Invented Claude", redirectUris: [CALLBACK] })
  ).id;
}, 120_000);

afterAll(async () => {
  await db.close();
  await testDb.drop();
});

describe("a connection allowed after the password alone", () => {
  it("ends when the sign-in rule stops letting the password alone in", async () => {
    await setRule(["password", "authenticator"]);
    const person = await member();
    const tokens = await connect(person);
    expect(await works(tokens)).toBe(true);
    await setRule(["authenticator"]);
    await expectEnded(person, tokens);
  });

  it("ends once the person sets up two-step sign-in, as their other sign-ins do", async () => {
    await setRule(["password", "authenticator"]);
    const person = await member();
    const tokens = await connect(person);
    expect(await works(tokens)).toBe(true);
    await giveTestFactor(db, keys, person, 1);
    await expectEnded(person, tokens);
  });
});

describe("a connection allowed after a code", () => {
  it("lasts through a change of the rule, and refreshes", async () => {
    await setRule(["password", "authenticator"]);
    const person = await member();
    await giveTestFactor(db, keys, person, 1);
    const tokens = await connect(person);
    await setRule(["authenticator"]);
    expect(await works(tokens)).toBe(true);
    const next = await refreshConnectorGrant(db, { token: tokens.refreshToken, clientId: client });
    expect(next.ok && (await works(next.tokens))).toBe(true);
    const [listed] = await listConnectorGrants(db, org, person);
    expect(listed?.endedAt).toBeNull();
    expect(await liveConnectorGrant(db, listed?.id)).toBeDefined();
  });

  it("isn't made with a code given before a password change", async () => {
    const person = await member();
    await giveTestFactor(db, keys, person, 1);
    const trade = await allowed(person);
    await db.execute(sql`
      UPDATE public.users SET sessions_valid_after = clock_timestamp()
      WHERE id = ${person}::uuid`);
    await new Promise((resolve) => setTimeout(resolve, 1200));
    expect(await trade()).toEqual({ ok: false, code: "invalid_grant" });
  });
});

describe("an answer lost on its way (S-1411)", () => {
  const refresh = (token: string, clientId = client) =>
    refreshConnectorGrant(db, { token, clientId });
  const renewed = async (token: string): Promise<ConnectorTokens> => {
    const done = await refresh(token);
    if (!done.ok) throw new Error(done.code);
    return done.tokens;
  };
  const connected = async () => {
    const person = await member();
    await giveTestFactor(db, keys, person, 1);
    return { person, first: await connect(person) };
  };
  const REFUSED = { ok: false, code: "invalid_grant" };

  it("is given again, once, and the lost one's tokens stop working", async () => {
    const { person, first } = await connected();
    const lost = await renewed(first.refreshToken);
    const again = await renewed(first.refreshToken);
    expect([await works(lost), await works(again)]).toEqual([false, true]);
    // It goes on as any other.
    const next = await renewed(again.refreshToken);
    expect(await works(next)).toBe(true);
    // Whoever kept the first token has nothing with it, and ends nothing.
    expect(await refresh(first.refreshToken)).toEqual(REFUSED);
    expect(await works(next)).toBe(true);
    const [listed] = await listConnectorGrants(db, org, person);
    expect(listed?.endedAt).toBeNull();
  });

  it("ends the connection when someone holds the tokens said to be lost", async () => {
    const { person, first } = await connected();
    const taken = await renewed(first.refreshToken);
    const again = await renewed(first.refreshToken);
    expect(await refresh(taken.refreshToken)).toEqual(REFUSED);
    await expectEnded(person, again);
  });

  it("is given only within the minute, and only to the app it was for", async () => {
    const late = await connected();
    const next = await renewed(late.first.refreshToken);
    await db.execute(sql`
      UPDATE public.connector_grants SET refreshed_at = refreshed_at - interval '61 seconds'
      WHERE user_id = ${late.person}::uuid`);
    expect(await refresh(late.first.refreshToken)).toEqual(REFUSED);
    await expectEnded(late.person, next);

    const other = await registerConnectorClient(db, {
      name: "Another invented app",
      redirectUris: [CALLBACK],
    });
    const taken = await connected();
    const kept = await renewed(taken.first.refreshToken);
    expect(await refresh(taken.first.refreshToken, other.id)).toEqual(REFUSED);
    await expectEnded(taken.person, kept);
  });

  it("is given to one of two that ask at once", async () => {
    const { first } = await connected();
    await renewed(first.refreshToken);
    const both = await Promise.all([refresh(first.refreshToken), refresh(first.refreshToken)]);
    expect(both.filter((r) => r.ok)).toHaveLength(1);
  });
});

describe("the action log", () => {
  it("keeps an action whose summary holds characters the database can't", async () => {
    await logAssistantAction(db, {
      organizationId: org,
      userId: admin,
      conversationId: null,
      tool: "create_record",
      summary: { kind: "ob\u0000ject", fields: ["a\ud800b"], site: "a\\u0000 typed out" },
      confirmed: null,
      outcome: "invalid_field",
    });
    const { actions } = await listAssistantActions(db, org, { userId: admin });
    expect(actions[0]).toMatchObject({
      tool: "create_record",
      summary: { kind: "ob\ufffdject", fields: ["a\ufffdb"], site: "a\\u0000 typed out" },
    });
  });

  it("starts from the top for a page marker that isn't one", async () => {
    const before = Buffer.from(JSON.stringify({ at: "yesterday-ish", id: admin })).toString(
      "base64url",
    );
    const { actions } = await listAssistantActions(db, org, { before });
    expect(actions.length).toBeGreaterThan(0);
  });
});
