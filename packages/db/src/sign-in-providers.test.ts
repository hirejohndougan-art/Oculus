// Single sign-on providers (T-156a, D-417, migration 0569): storing a
// provider with its sealed secret, the started sign-ins (state hash, PKCE
// challenge, single use, 10 minutes), and the session waiting for its
// second step made for an existing, active account in the provider's
// domains. Every person and address is invented (example.org, RFC 2606).
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { newOrganizationId, type OrganizationId, type UserId, type Validated } from "@oculus/core";
import {
  acceptInvitation,
  createFirstSystemAdmin,
  createInvitation,
  type InvitationMessage,
} from "./accounts.js";
import { insertOrganization } from "./catalog.js";
import { openDatabase, type Database, type Queryable } from "./client.js";
import { migrate } from "./migrate.js";
import { readSystemSettings, writeSystemSettings } from "./permissions.js";
import { checkWriterConnection, grantWriterRole } from "./roles.js";
import { completePasswordOnlySignIn, completeSecondStep } from "./second-factor.js";
import { giveTestFactor, testKeyring } from "./second-factor.fixtures.js";
import { beginSession, readPendingSession, resolveSession } from "./sessions.js";
import { pendingSignInState } from "./sign-in-screens.js";
import {
  MAX_SIGN_IN_PROVIDERS,
  PROVIDER_SIGN_IN_FAILED,
  beginProviderSession,
  deleteSignInProvider,
  enabledSignInProviders,
  listSignInProviders,
  openSignInProvider,
  pkceChallenge,
  readSignInProvider,
  startProviderSignIn,
  takeProviderSignIn,
  writeSignInProvider,
  type SignInProviderFields,
} from "./sign-in-providers.js";
import { sql } from "./sql.js";
import { freshDatabase, testServerUrl, type TestDatabase } from "./test-database.fixtures.js";

const keys = testKeyring();
let testDb: TestDatabase;
let db: Database;
let writer: Database;
let admin: UserId;
let org: OrganizationId;
const cleanups: (() => Promise<void>)[] = [];

function ok<T>(result: Validated<T>): T {
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return result.value;
}

const random43 = (): string => randomBytes(32).toString("base64url");

const FIELDS: SignInProviderFields = Object.freeze({
  label: "Invented Workspace",
  issuer: "https://accounts.example.org",
  clientId: "invented-client-id.example.org",
  emailDomains: ["example.org"],
  trustUnverifiedEmail: false,
  enabled: true,
});

let counter = 0;
async function member(
  domain = "example.org",
  withApp = true,
): Promise<{ userId: UserId; email: string; codes: readonly string[] }> {
  counter += 1;
  const email = `sso.person${String(counter)}@${domain}`;
  const box: InvitationMessage[] = [];
  ok(
    await createInvitation(db, { organizationId: org, email, invitedBy: admin }, (m) => {
      box.push(m);
      return Promise.resolve();
    }),
  );
  const userId = ok(
    await acceptInvitation(db, {
      token: box[0]?.token ?? "",
      organizationId: org,
      email,
      displayName: "Invented SSO Person",
      password: "an invented passphrase for single sign-on",
    }),
  ).userId;
  const codes = withApp ? (await giveTestFactor(db, keys, userId, 1)).codes : [];
  return { userId, email, codes };
}

async function addProvider(
  q: Queryable | undefined,
  fields: Partial<SignInProviderFields> = {},
): Promise<string> {
  if (q === undefined) return db.transaction((tx) => addProvider(tx, fields));
  counter += 1;
  const written = await writeSignInProvider(
    q,
    {
      fields: { ...FIELDS, clientId: `client-${String(counter)}`, ...fields },
      secret: { value: `an-invented-client-secret-${String(counter)}`, keyring: keys },
    },
    admin,
  );
  if (!written.ok) throw new Error(written.code);
  return written.provider.id;
}

async function writerDatabase(): Promise<Database> {
  const role = `oculus_test_t156w_${String(process.pid)}`;
  const run = async (statement: string, q: Queryable): Promise<void> => {
    await q.rows(sql`SELECT set_config('oculus_test.role', ${role}, true),
                            set_config('oculus_test.statement', ${statement}, true)`);
    await q.execute(sql`DO $$ BEGIN
      EXECUTE format(current_setting('oculus_test.statement'), current_setting('oculus_test.role'));
    END $$`);
  };
  const server = openDatabase(testServerUrl(), { max: 1 });
  try {
    await server.transaction((q) => run("CREATE ROLE %I LOGIN", q));
  } finally {
    await server.close();
  }
  cleanups.push(async () => {
    const s = openDatabase(testServerUrl(), { max: 1 });
    try {
      await s.transaction((q) => run("DROP ROLE IF EXISTS %I", q));
    } finally {
      await s.close();
    }
  });
  await db.transaction((q) => grantWriterRole(q, role));
  const url = new URL(testDb.url);
  url.username = role;
  const w = openDatabase(url.toString(), { max: 2 });
  expect(await checkWriterConnection(w)).toEqual([]);
  return w;
}

beforeAll(async () => {
  testDb = await freshDatabase();
  await migrate({ connectionString: testDb.url });
  db = openDatabase(testDb.url, { max: 4 });
  admin = ok(
    await createFirstSystemAdmin(db, {
      email: "sso.admin@example.org",
      displayName: "SSO Admin",
      password: "an invented single sign-on admin passphrase",
    }),
  ).userId;
  org = newOrganizationId();
  ok(await insertOrganization(db, { id: org, name: "Invented Single Sign-On Society" }));
  writer = await writerDatabase();
}, 120_000);

afterAll(async () => {
  await writer.close();
  await db.close();
  await testDb.drop();
  for (const cleanup of cleanups) await cleanup();
});

/** Starts a sign-in with `providerId`; gives the state and the browser's verifier. */
async function started(
  providerId: string,
  q: Queryable = db,
): Promise<{ state: string; verifier: string; nonce: string }> {
  const state = random43();
  const verifier = random43();
  const nonce = random43();
  expect(
    await startProviderSignIn(q, {
      providerId,
      state,
      codeChallenge: pkceChallenge(verifier),
      nonce,
      redirectUri: "https://admin.example.org/api/sign-in/provider/callback",
    }),
  ).toBe(true);
  return { state, verifier, nonce };
}

describe("sign-in providers: storing them", () => {
  it("keeps the secret sealed, shows only its last four characters, and logs every change", async () => {
    const id = await addProvider(undefined, { label: "Stored Workspace" });
    const listed = (await listSignInProviders(db)).find((p) => p.id === id);
    expect(listed).toMatchObject({ label: "Stored Workspace", enabled: true, version: 1 });
    expect(JSON.stringify(listed)).not.toContain("an-invented-client-secret");
    expect(listed?.secretHint).toHaveLength(4);
    const [raw] = await db.rows<{ sealed: Buffer }>(sql`
      SELECT client_secret_sealed AS sealed FROM public.sign_in_providers WHERE id = ${id}::uuid`);
    expect(raw?.sealed.toString("latin1")).not.toContain("invented-client-secret");
    const opened = await openSignInProvider(db, keys, id);
    expect(opened?.clientSecret).toMatch(/^an-invented-client-secret-\d+$/);
    // Sealed for its own row: copied into another provider, it doesn't open.
    const other = await addProvider(undefined);
    await db.execute(sql`
      UPDATE public.sign_in_providers SET client_secret_sealed = ${raw?.sealed ?? Buffer.alloc(0)}
      WHERE id = ${other}::uuid`);
    expect(await openSignInProvider(db, keys, other)).toBeUndefined();

    // A change: a new secret, a new domain, turned off.
    const changed = await db.transaction((tx) =>
      writeSignInProvider(
        tx,
        {
          id,
          fields: {
            ...FIELDS,
            clientId: listed?.clientId ?? "",
            label: "Stored Workspace",
            emailDomains: ["example.org", "example.net"],
            enabled: false,
          },
          secret: { value: "a-second-invented-secret-WXYZ", keyring: keys },
          expectedVersion: 1,
        },
        admin,
      ),
    );
    expect(changed.ok && changed.provider).toMatchObject({
      version: 2,
      secretHint: "WXYZ",
      enabled: false,
    });
    // Off: not on the sign-in screen and its secret isn't opened.
    expect((await enabledSignInProviders(db)).some((p) => p.id === id)).toBe(false);
    expect(await openSignInProvider(db, keys, id)).toBeUndefined();
    // A stale version is refused.
    expect(
      await db.transaction((tx) =>
        writeSignInProvider(tx, { id, fields: FIELDS, expectedVersion: 1 }, admin),
      ),
    ).toEqual({ ok: false, code: "version_conflict" });
    const events = await db.rows<{ kind: string; after: Record<string, unknown> }>(sql`
      SELECT kind, after FROM public.sign_in_provider_events
      WHERE provider_id = ${id}::uuid ORDER BY changed_at, kind`);
    expect(events.map((e) => e.kind).sort()).toEqual(
      ["added", "changed", "secret_changed", "turned_off", "turned_on"].sort(),
    );
    expect(JSON.stringify(events)).not.toMatch(/secret-|WXYZ|secretHint/);
    expect(await db.transaction((tx) => deleteSignInProvider(tx, id, admin))).toBe(true);
    expect(await db.transaction((tx) => deleteSignInProvider(tx, id, admin))).toBe(false);
    const [removed] = await db.rows<{ n: number }>(sql`
      SELECT count(*)::int AS n FROM public.sign_in_provider_events
      WHERE provider_id = ${id}::uuid AND kind = 'removed'`);
    expect(removed?.n).toBe(1);
  });

  it("refuses a second provider for the same client, more than the limit, and bad fields", async () => {
    const id = await addProvider(undefined, { clientId: "the-same-invented-client" });
    expect(
      await db.transaction((tx) =>
        writeSignInProvider(
          tx,
          {
            fields: { ...FIELDS, clientId: "the-same-invented-client" },
            secret: { value: "another-invented-secret", keyring: keys },
          },
          admin,
        ),
      ),
    ).toEqual({ ok: false, code: "already_added" });
    await db.transaction((tx) => deleteSignInProvider(tx, id, admin));
    for (const bad of [
      { issuer: "http://accounts.example.org" },
      { issuer: "https://accounts.example.org/?x=1" },
      { emailDomains: [] },
      { emailDomains: ["Example.org"] },
      { emailDomains: ["example.org", "example.org"] },
      { emailDomains: ["localhost"] },
      { label: " padded " },
    ]) {
      await expect(addProvider(undefined, bad)).rejects.toThrow(/sign_in_providers/);
    }
    // The limit.
    await db
      .transaction(async (tx) => {
        const [n] = await tx.rows<{ n: number }>(
          sql`SELECT count(*)::int AS n FROM public.sign_in_providers`,
        );
        for (let i = n?.n ?? 0; i < MAX_SIGN_IN_PROVIDERS; i += 1) await addProvider(tx);
        const over = await writeSignInProvider(
          tx,
          {
            fields: { ...FIELDS, clientId: "one-too-many" },
            secret: { value: "x-secret", keyring: keys },
          },
          admin,
        );
        expect(over).toEqual({ ok: false, code: "too_many" });
        throw new Error("roll back");
      })
      .catch((error: unknown) => {
        if (!(error instanceof Error) || error.message !== "roll back") throw error;
      });
  });
});

describe("sign-in providers: signing in", () => {
  it("makes a session waiting for its second step for an existing account in the domains", async () => {
    const provider = await addProvider(undefined);
    const person = await member();
    const begun = await started(provider);
    const taken = await takeProviderSignIn(db, begun.state, begun.verifier);
    expect(taken).toMatchObject({ ok: true, providerId: provider, nonce: begun.nonce });
    const session = await beginProviderSession(db, {
      providerId: provider,
      email: person.email.toUpperCase(),
      subject: `sub-${person.email.toUpperCase().toLowerCase()}`,
      clientLabel: "Invented Browser",
    });
    if (!session.ok) throw new Error(session.code);
    expect(session.session.userId).toBe(person.userId);
    // Waiting for its second step: readable as pending, never as a full session.
    expect((await readPendingSession(db, session.token)).ok).toBe(true);
    expect((await resolveSession(db, session.token)).ok).toBe(false);
  });

  it("uses a started sign-in once, only with the same browser's verifier, before it runs out", async () => {
    const provider = await addProvider(undefined);
    const a = await started(provider);
    // Another browser (no verifier, or another one) can't use it, nor a wrong state.
    expect(await takeProviderSignIn(db, a.state, random43())).toEqual(PROVIDER_SIGN_IN_FAILED);
    expect(await takeProviderSignIn(db, a.state, undefined)).toEqual(PROVIDER_SIGN_IN_FAILED);
    expect(await takeProviderSignIn(db, random43(), a.verifier)).toEqual(PROVIDER_SIGN_IN_FAILED);
    expect((await takeProviderSignIn(db, a.state, a.verifier)).ok).toBe(true);
    // Used once.
    expect(await takeProviderSignIn(db, a.state, a.verifier)).toEqual(PROVIDER_SIGN_IN_FAILED);
    // Run out.
    const b = await started(provider);
    await db.transaction(async (tx) => {
      await tx.execute(
        sql`ALTER TABLE public.sign_in_provider_states DISABLE TRIGGER sign_in_provider_states_guard`,
      );
      await tx.execute(sql`
        UPDATE public.sign_in_provider_states
        SET created_at = created_at - interval '11 minutes', expires_at = expires_at - interval '11 minutes'
        WHERE code_challenge = ${pkceChallenge(b.verifier)}`);
      await tx.execute(
        sql`ALTER TABLE public.sign_in_provider_states ENABLE ALWAYS TRIGGER sign_in_provider_states_guard`,
      );
    });
    expect(await takeProviderSignIn(db, b.state, b.verifier)).toEqual(PROVIDER_SIGN_IN_FAILED);
    // The provider turned off meanwhile: its started sign-ins end.
    const c = await started(provider);
    const [row] = await db.rows<{ version: number }>(sql`
      SELECT version FROM public.sign_in_providers WHERE id = ${provider}::uuid`);
    const listed = (await listSignInProviders(db)).find((p) => p.id === provider);
    await db.transaction((tx) =>
      writeSignInProvider(
        tx,
        {
          id: provider,
          fields: { ...FIELDS, clientId: listed?.clientId ?? "", enabled: false },
          expectedVersion: row?.version ?? 0,
        },
        admin,
      ),
    );
    expect(await takeProviderSignIn(db, c.state, c.verifier)).toEqual(PROVIDER_SIGN_IN_FAILED);
    // A disabled provider can't start one either.
    expect(
      await startProviderSignIn(db, {
        providerId: provider,
        state: random43(),
        codeChallenge: random43(),
        nonce: random43(),
        redirectUri: "https://admin.example.org/api/sign-in/provider/callback",
      }),
    ).toBe(false);
  });

  it("refuses an address outside the domains, an unknown one, a disabled account and a provider turned off", async () => {
    const provider = await addProvider(undefined, { emailDomains: ["example.org"] });
    const outside = await member("example.net");
    expect(
      await beginProviderSession(db, {
        providerId: provider,
        email: outside.email,
        subject: `sub-${outside.email.toLowerCase()}`,
      }),
    ).toEqual(PROVIDER_SIGN_IN_FAILED);
    expect(
      await beginProviderSession(db, {
        providerId: provider,
        email: "nobody.here@example.org",
        subject: `sub-${"nobody.here@example.org".toLowerCase()}`,
      }),
    ).toEqual(PROVIDER_SIGN_IN_FAILED);
    // A look-alike domain isn't the domain.
    expect(
      await beginProviderSession(db, {
        providerId: provider,
        email: "sso.person1@example.org.example.net",
        subject: `sub-${"sso.person1@example.org.example.net".toLowerCase()}`,
      }),
    ).toEqual(PROVIDER_SIGN_IN_FAILED);
    const disabled = await member();
    await db.execute(sql`
      UPDATE public.users SET disabled_at = clock_timestamp() WHERE id = ${disabled.userId}::uuid`);
    expect(
      await beginProviderSession(db, {
        providerId: provider,
        email: disabled.email,
        subject: `sub-${disabled.email.toLowerCase()}`,
      }),
    ).toEqual(PROVIDER_SIGN_IN_FAILED);
    const fine = await member();
    await db.execute(sql`
      UPDATE public.sign_in_providers SET enabled = false WHERE id = ${provider}::uuid`);
    expect(
      await beginProviderSession(db, {
        providerId: provider,
        email: fine.email,
        subject: `sub-${fine.email.toLowerCase()}`,
      }),
    ).toEqual(PROVIDER_SIGN_IN_FAILED);
  });
});

describe("sign-in providers: who a provider's account may sign in", () => {
  it("needs an authenticator app, a plain ASCII address, and ties the provider's account to one person", async () => {
    const provider = await addProvider(undefined);
    const noApp = await member("example.org", false);
    expect(
      await beginProviderSession(db, {
        providerId: provider,
        email: noApp.email,
        subject: "s-noapp",
      }),
    ).toEqual(PROVIDER_SIGN_IN_FAILED);
    const kate = await member();
    // U+212A KELVIN SIGN lower-cases to "k": refused before it can match.
    const kelvin = kate.email.replace(/^s/, "\u212a");
    expect(
      await beginProviderSession(db, { providerId: provider, email: kelvin, subject: "s-kelvin" }),
    ).toEqual(PROVIDER_SIGN_IN_FAILED);
    expect(
      (
        await beginProviderSession(db, {
          providerId: provider,
          email: kate.email,
          subject: "s-kate",
        })
      ).ok,
    ).toBe(true);
    // Another account at the provider claiming her address: refused.
    expect(
      await beginProviderSession(db, {
        providerId: provider,
        email: kate.email,
        subject: "s-other",
      }),
    ).toEqual(PROVIDER_SIGN_IN_FAILED);
    // Her provider account now claiming someone else's address: refused.
    const ben = await member();
    expect(
      await beginProviderSession(db, { providerId: provider, email: ben.email, subject: "s-kate" }),
    ).toEqual(PROVIDER_SIGN_IN_FAILED);
    expect(
      (
        await beginProviderSession(db, {
          providerId: provider,
          email: kate.email,
          subject: "s-kate",
        })
      ).ok,
    ).toBe(true);
  });

  // Found by R1 (2026-12-16): a `sub` is unique only within one issuer (and
  // Microsoft Entra ID's is per client), so the ties made under the old
  // issuer or client mean nothing under the new one and would lock every
  // tied person out of it. A change of issuer or client unties them all; a
  // change of label, domains or secret keeps them.
  it("unties every provider account when the issuer or the client changes, and only then", async () => {
    const provider = await addProvider(undefined);
    const ann = await member();
    const begin = (subject: string) =>
      beginProviderSession(db, { providerId: provider, email: ann.email, subject });
    expect((await begin("s-ann-old")).ok).toBe(true);
    const change = async (fields: Partial<SignInProviderFields>, secret?: string) => {
      await db.transaction(async (tx) => {
        const now = (await listSignInProviders(tx)).find((p) => p.id === provider);
        if (now === undefined) throw new Error("no provider");
        const written = await writeSignInProvider(
          tx,
          {
            id: provider,
            fields: {
              label: now.label,
              issuer: now.issuer,
              clientId: now.clientId,
              emailDomains: now.emailDomains,
              trustUnverifiedEmail: now.trustUnverifiedEmail,
              enabled: now.enabled,
              ...fields,
            },
            ...(secret === undefined ? {} : { secret: { value: secret, keyring: keys } }),
            expectedVersion: now.version,
          },
          admin,
        );
        if (!written.ok) throw new Error(written.code);
      });
    };
    // Label, domains and secret: the tie stays (another account still refused).
    await change({
      label: "Invented Workspace, renamed",
      emailDomains: ["example.org", "example.net"],
    });
    await change({}, "another-invented-client-secret");
    expect(await begin("s-ann-other")).toEqual(PROVIDER_SIGN_IN_FAILED);
    expect((await begin("s-ann-old")).ok).toBe(true);
    // A new issuer: her account there is a new `sub`, and it may be tied.
    await change({ issuer: "https://accounts.example.net" }, "a-secret-from-the-new-issuer");
    expect((await begin("s-ann-new-issuer")).ok).toBe(true);
    expect(await begin("s-ann-old")).toEqual(PROVIDER_SIGN_IN_FAILED);
    // A new client: likewise.
    await change({ clientId: `client-renamed-${String(counter)}` }, "a-secret-for-the-new-client");
    expect((await begin("s-ann-new-client")).ok).toBe(true);
    expect(await begin("s-ann-new-issuer")).toEqual(PROVIDER_SIGN_IN_FAILED);
  });
});

// Full review run F03 (S-1522): the provider's word alone never signs anyone
// in (D-417), whatever the sign-in rules say of the password alone (S-366).
describe("a sign-in with a provider while the rules allow the password alone", () => {
  const setRule = async (rule: readonly string[]): Promise<void> => {
    const current = ok(await readSystemSettings(db));
    ok(
      await writeSystemSettings(
        db,
        { ...current.settings, secondStepMethods: rule },
        current.version,
        admin,
      ),
    );
  };

  it("still asks for the person's own code", async () => {
    const provider = await addProvider(undefined);
    const person = await member();
    await setRule(["password"]);
    try {
      const begun = await beginProviderSession(db, {
        providerId: provider,
        email: person.email,
        subject: "sub-password-only",
      });
      if (!begun.ok) throw new Error(begun.code);
      // The code screen, not a way past it.
      expect(await pendingSignInState(db, begun.token)).toMatchObject({
        next: "code",
        method: "authenticator",
        passwordOnly: false,
      });
      expect(
        await completePasswordOnlySignIn(db, begun.token, { source: "10.45.0.1" }),
      ).toMatchObject({ ok: false, code: "code_required" });
      // The database says so too, whoever writes the pass.
      await expect(
        writer.execute(sql`
          INSERT INTO public.second_step_passes
            (id, user_id, factor_id, session_id, purpose, method, created_at, created_xact)
          VALUES (gen_random_uuid(), ${person.userId}::uuid, NULL,
                  ${begun.session.sessionId}::uuid, 'sign_in', 'password', clock_timestamp(),
                  pg_current_xact_id())`),
      ).rejects.toMatchObject({ constraint: "second_step_passes_password" });
      // Their code signs them in, and the password alone still does after a password.
      expect(
        await completeSecondStep(db, keys, begun.token, {
          source: "10.45.0.2",
          recoveryCode: person.codes[0] ?? "",
        }),
      ).toMatchObject({ ok: true });
      const typed = await beginSession(db, {
        email: person.email,
        password: "an invented passphrase for single sign-on",
        source: "10.45.0.3",
      });
      if (!typed.ok) throw new Error(typed.code);
      expect(await pendingSignInState(db, typed.token)).toMatchObject({ passwordOnly: true });
      expect(
        await completePasswordOnlySignIn(db, typed.token, { source: "10.45.0.3" }),
      ).toMatchObject({ ok: true });
    } finally {
      await setRule(["authenticator", "email"]);
    }
  });
});

// Full review run F03 (S-1523): as for a site's visitors (S-655), a secret
// belongs to its client at its issuer and is never sent for another.
describe("a provider's kept secret", () => {
  it("is asked for again with a new issuer or client ID, and never sent to the new one", async () => {
    const id = await addProvider(undefined);
    const now = await readSignInProvider(db, id);
    if (now === undefined) throw new Error("no provider");
    const fields: SignInProviderFields = {
      label: now.label,
      issuer: now.issuer,
      clientId: now.clientId,
      emailDomains: now.emailDomains,
      trustUnverifiedEmail: now.trustUnverifiedEmail,
      enabled: now.enabled,
    };
    for (const moved of [
      { issuer: "https://elsewhere.example.net" },
      { clientId: "another-invented-client" },
    ]) {
      expect(
        await db.transaction((tx) =>
          writeSignInProvider(
            tx,
            { id, fields: { ...fields, ...moved }, expectedVersion: now.version },
            admin,
          ),
        ),
      ).toEqual({ ok: false, code: "secret_required" });
    }
    expect(await readSignInProvider(db, id)).toEqual(now);
  });
});

describe("sign-in providers: the database's guards (the writer role)", () => {
  it("lets the writer do what signing in needs and no more", async () => {
    const provider = await addProvider(undefined);
    const person = await member();
    // The writer's own path works end to end.
    const begun = await started(provider, writer);
    expect((await takeProviderSignIn(writer, begun.state, begun.verifier)).ok).toBe(true);
    const session = await beginProviderSession(writer, {
      providerId: provider,
      email: person.email,
      subject: `sub-${person.email.toLowerCase()}`,
    });
    expect(session.ok).toBe(true);
    // A used state can't be made unused, re-dated or used again.
    await expect(
      writer.execute(sql`
        UPDATE public.sign_in_provider_states SET used_at = NULL
        WHERE code_challenge = ${pkceChallenge(begun.verifier)}`),
    ).rejects.toMatchObject({ constraint: "sign_in_provider_states_once" });
    // A state can't be made already used, or longer than 10 minutes.
    await expect(
      writer.execute(sql`
        INSERT INTO public.sign_in_provider_states
          (state_hash, provider_id, code_challenge, nonce, redirect_uri, expires_at, used_at)
        VALUES (${randomBytes(32)}, ${provider}::uuid, ${random43()}, ${random43()},
                'https://admin.example.org/x', clock_timestamp() + interval '5 minutes',
                clock_timestamp())`),
    ).rejects.toMatchObject({ constraint: "sign_in_provider_states_new" });
    await expect(
      writer.execute(sql`
        INSERT INTO public.sign_in_provider_states
          (state_hash, provider_id, code_challenge, nonce, redirect_uri, expires_at)
        VALUES (${randomBytes(32)}, ${provider}::uuid, ${random43()}, ${random43()},
                'https://admin.example.org/x', clock_timestamp() + interval '1 day')`),
    ).rejects.toMatchObject({ constraint: "sign_in_provider_states_life" });
    // A tie is never moved to another person (only removed, on a new issuer or client).
    await expect(
      writer.execute(sql`
        UPDATE public.sign_in_provider_accounts SET user_id = ${admin}::uuid
        WHERE provider_id = ${provider}::uuid`),
    ).rejects.toThrow();
    // The change log is append-only.
    await expect(writer.execute(sql`DELETE FROM public.sign_in_provider_events`)).rejects.toThrow();
    await expect(
      writer.execute(sql`UPDATE public.sign_in_provider_events SET kind = 'added'`),
    ).rejects.toThrow();
  });
});
