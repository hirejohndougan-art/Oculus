// `npm run reseal-secrets` (S-119): against a real throwaway database, with
// invented people and fake keys that protect nothing.
import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { OrganizationId, SiteId, UserId } from "@oculus/core";
import { acceptInvitation, createInvitation, type InvitationMessage } from "./accounts.js";
import { openDatabase, type Database } from "./client.js";
import { migrate } from "./migrate.js";
import { runReseal, runResealCli, resealUntilDone } from "./reseal-secrets-cli.js";
import { secondFactorKeyUse } from "./second-factor-key-loss.js";
import {
  FAKE_TEST_SECRET_KEY,
  FAKE_TEST_SECRET_KEY_2,
  giveTestFactor,
  testKeyring,
} from "./second-factor.fixtures.js";
import { loadSecretKeyring, sealSecret } from "./secret-key.js";
import { openSignInProvider, writeSignInProvider } from "./sign-in-providers.js";
import { sql } from "./sql.js";
import { openVisitorProvider, visitorProviderSecretContext } from "./visitor-providers.js";
import { openAssistantApiKey, writeAssistantSettings } from "./assistant.js";
import { setUpFirstInstall } from "./first-setup.js";
import { freshDatabase, type TestDatabase } from "./test-database.fixtures.js";

/** A third fake key: one the command is never given. */
const FAKE_LOST_KEY = createHash("sha256")
  .update("THIRD FAKE OCULUS TEST KEY - LOST - NOT A SECRET", "utf8")
  .digest("base64url");

const id = (key: string): string => loadSecretKeyring({ OCULUS_SECRET_KEY: key }).currentKeyId;

let database: TestDatabase;
let db: Database;
let people = 0;

// A new database for each test, so each starts with no set-ups.
beforeEach(async () => {
  database = await freshDatabase();
  await migrate({ connectionString: database.url });
  db = openDatabase(database.url, { max: 2 });
  const result = await setUpFirstInstall(db, {
    email: "reseal.root@example.org",
    displayName: "Invented Root",
    password: "Invented reseal lantern 2026",
    organizationName: "Invented Reseal Society",
    siteName: "Invented Archive",
  });
  if (!result.ok) throw new Error("setup failed");
  root = result.value.userId;
  organization = result.value.organizationId;
}, 120_000);
afterEach(async () => {
  await db.close();
  await database.drop();
});

let root: UserId;
let organization: OrganizationId;

/** A new invented person with a factor sealed under `key`. */
async function personWithFactor(key: string): Promise<UserId> {
  people += 1;
  const email = `reseal.person${String(people)}@example.org`;
  const box: InvitationMessage[] = [];
  const invited = await createInvitation(
    db,
    { organizationId: organization, email, invitedBy: root },
    (m) => {
      box.push(m);
      return Promise.resolve();
    },
  );
  if (!invited.ok) throw new Error("invitation failed");
  const accepted = await acceptInvitation(db, {
    token: box[0]?.token ?? "",
    organizationId: organization,
    email,
    displayName: "Invented Person",
    password: "an invented passphrase for tests",
  });
  if (!accepted.ok) throw new Error("acceptance failed");
  await giveTestFactor(
    db,
    loadSecretKeyring({ OCULUS_SECRET_KEY: key }),
    accepted.value.userId,
    1,
    2,
  );
  return accepted.value.userId;
}

/** Live set-ups per key fingerprint. */
async function keyUse(): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  for (const [k, use] of await secondFactorKeyUse(db)) out[k] = use.factors;
  return out;
}

function run(keys: Record<string, string>, open?: (url: string) => Database) {
  const lines: string[] = [];
  const done = runReseal({
    url: database.url,
    keys,
    out: (l) => lines.push(l),
    err: (l) => lines.push(`ERR ${l}`),
    ...(open === undefined ? {} : { open }),
  });
  return { done, lines };
}

describe("npm run reseal-secrets", () => {
  it("moves every set-up under an old key to the new one and says the old key may go", async () => {
    await personWithFactor(FAKE_TEST_SECRET_KEY);
    await personWithFactor(FAKE_TEST_SECRET_KEY);
    await personWithFactor(FAKE_TEST_SECRET_KEY_2);
    expect(await keyUse()).toEqual({
      [id(FAKE_TEST_SECRET_KEY)]: 2,
      [id(FAKE_TEST_SECRET_KEY_2)]: 1,
    });

    const { done, lines } = run({
      OCULUS_SECRET_KEY: FAKE_TEST_SECRET_KEY_2,
      OCULUS_SECRET_KEY_PREVIOUS: FAKE_TEST_SECRET_KEY,
    });
    expect(await done).toBe(0);
    // Nothing is left that the old key opens: a leaked old key opens nothing live.
    expect(await keyUse()).toEqual({ [id(FAKE_TEST_SECRET_KEY_2)]: 3 });
    const text = lines.join("\n");
    expect(text).toContain("Re-sealed 2 two-step sign-in set-ups");
    expect(text).toContain("The old key may now be removed");
    expect(text).not.toContain("ERR");
    // The keys themselves are never printed.
    expect(text).not.toContain(FAKE_TEST_SECRET_KEY);
    expect(text).not.toContain(FAKE_TEST_SECRET_KEY_2);

    // Run again: nothing to do, still done.
    const again = run({
      OCULUS_SECRET_KEY: FAKE_TEST_SECRET_KEY_2,
      OCULUS_SECRET_KEY_PREVIOUS: FAKE_TEST_SECRET_KEY,
    });
    expect(await again.done).toBe(0);
    expect(again.lines.join("\n")).toContain("Re-sealed 0 two-step sign-in set-ups");
  });

  it("names set-ups no given key opens, leaves them alone, and doesn't call that a failure", async () => {
    await personWithFactor(FAKE_TEST_SECRET_KEY);
    await personWithFactor(FAKE_LOST_KEY);
    const { done, lines } = run({
      OCULUS_SECRET_KEY: FAKE_TEST_SECRET_KEY_2,
      OCULUS_SECRET_KEY_PREVIOUS: FAKE_TEST_SECRET_KEY,
    });
    expect(await done).toBe(0);
    expect(await keyUse()).toEqual({
      [id(FAKE_TEST_SECRET_KEY_2)]: 1,
      [id(FAKE_LOST_KEY)]: 1,
    });
    const text = lines.join("\n");
    expect(text).toContain("1 set-up (1 person) open with none of the keys given here");
    expect(text).toContain("add it to OCULUS_SECRET_KEY_PREVIOUS");
  });

  it("without OCULUS_SECRET_KEY_PREVIOUS, says how to change the key and changes nothing", async () => {
    await personWithFactor(FAKE_TEST_SECRET_KEY);
    const { done, lines } = run({ OCULUS_SECRET_KEY: FAKE_TEST_SECRET_KEY_2 });
    expect(await done).toBe(0);
    expect(await keyUse()).toEqual({ [id(FAKE_TEST_SECRET_KEY)]: 1 });
    const text = lines.join("\n");
    expect(text).toContain("OCULUS_SECRET_KEY_PREVIOUS isn't set");
    expect(text).not.toContain("may now be removed");
  });

  it("keeps the old key when a set-up is still under it after the passes (exit 1)", async () => {
    await personWithFactor(FAKE_TEST_SECRET_KEY);
    // A database where every re-seal loses its race (the box changed under it).
    const racing = (url: string): Database => {
      const real = openDatabase(url, { max: 1 });
      return {
        rows: (q) => real.rows(q),
        execute: () => Promise.resolve(0),
        transaction: (work) => real.transaction(work),
        close: () => real.close(),
      };
    };
    const { done, lines } = run(
      {
        OCULUS_SECRET_KEY: FAKE_TEST_SECRET_KEY_2,
        OCULUS_SECRET_KEY_PREVIOUS: FAKE_TEST_SECRET_KEY,
      },
      racing,
    );
    expect(await done).toBe(1);
    const text = lines.join("\n");
    expect(text).toContain("ERR 1 set-up is still sealed with an old key");
    expect(text).toContain("Keep OCULUS_SECRET_KEY_PREVIOUS");
    expect(text).not.toContain("may now be removed");
  });

  it("counts what is left after the passes with resealUntilDone", async () => {
    await personWithFactor(FAKE_TEST_SECRET_KEY);
    const rotated = loadSecretKeyring({
      OCULUS_SECRET_KEY: FAKE_TEST_SECRET_KEY_2,
      OCULUS_SECRET_KEY_PREVIOUS: FAKE_TEST_SECRET_KEY,
    });
    const report = await resealUntilDone(db, rotated, new Set([id(FAKE_TEST_SECRET_KEY)]));
    expect(report).toEqual({
      resealed: 1,
      underOldKey: 0,
      unopenable: { factors: 0, people: 0 },
      claudeKeys: { resealed: 0, underOldKey: 0, unopenable: 0 },
      more: report.more.map((kind) => ({ ...kind, resealed: 0, underOldKey: 0, unopenable: [] })),
    });
    expect(report.more.map((kind) => kind.many)).toEqual([
      "single sign-on secrets",
      "visitors' sign-in secrets",
    ]);
    // Back under the test key for anything after.
    await resealUntilDone(
      db,
      loadSecretKeyring({
        OCULUS_SECRET_KEY: FAKE_TEST_SECRET_KEY,
        OCULUS_SECRET_KEY_PREVIOUS: FAKE_TEST_SECRET_KEY_2,
      }),
      new Set([id(FAKE_TEST_SECRET_KEY_2)]),
    );
    expect(testKeyring().currentKeyId).toBe(id(FAKE_TEST_SECRET_KEY));
  });

  it("reseals the organization's Claude API key too, and says when one opens with no given key (S-142)", async () => {
    const claude = `sk-ant-api03-invented${"r".repeat(40)}WxYz`;
    const saved = await writeAssistantSettings(
      db,
      organization,
      { enabled: true, model: "claude-opus-5-5", confirm: "every_change", connector: false },
      {
        value: claude,
        hint: "WxYz",
        keyring: loadSecretKeyring({ OCULUS_SECRET_KEY: FAKE_TEST_SECRET_KEY }),
      },
      0,
      root,
    );
    expect(saved.ok).toBe(true);
    const rotated = {
      OCULUS_SECRET_KEY: FAKE_TEST_SECRET_KEY_2,
      OCULUS_SECRET_KEY_PREVIOUS: FAKE_TEST_SECRET_KEY,
    };
    const { done, lines } = run(rotated);
    expect(await done).toBe(0);
    expect(lines.join("\n")).toContain("Re-sealed 1 Claude API key with the current key.");
    expect(lines.join("\n")).not.toContain("sk-ant");
    // It opens with the new key alone, and no longer with the old one.
    expect(
      await openAssistantApiKey(
        db,
        organization,
        loadSecretKeyring({ OCULUS_SECRET_KEY: FAKE_TEST_SECRET_KEY_2 }),
      ),
    ).toBe(claude);
    expect(
      await openAssistantApiKey(
        db,
        organization,
        loadSecretKeyring({ OCULUS_SECRET_KEY: FAKE_TEST_SECRET_KEY }),
      ),
    ).toBeUndefined();
    // Sealed under a key the command isn't given: it says to paste it again.
    await writeAssistantSettings(
      db,
      organization,
      { enabled: true, model: "claude-opus-5-5", confirm: "every_change", connector: false },
      {
        value: claude,
        hint: "WxYz",
        keyring: loadSecretKeyring({ OCULUS_SECRET_KEY: FAKE_LOST_KEY }),
      },
      saved.ok ? saved.value.version : 0,
      root,
    );
    const again = run(rotated);
    expect(await again.done).toBe(0);
    expect(again.lines.join("\n")).toContain("pastes the key again in System settings › Claude");
  });

  describe("sign-in providers' secrets (S-445)", () => {
    const under = (key: string) => loadSecretKeyring({ OCULUS_SECRET_KEY: key });
    const rotated = {
      OCULUS_SECRET_KEY: FAKE_TEST_SECRET_KEY_2,
      OCULUS_SECRET_KEY_PREVIOUS: FAKE_TEST_SECRET_KEY,
    };

    /** A staff provider, its made-up secret sealed under `key`. */
    async function provider(label: string, key: string): Promise<string> {
      const written = await db.transaction((tx) =>
        writeSignInProvider(
          tx,
          {
            fields: {
              label,
              issuer: "https://idp.example.org",
              clientId: `client-${label}`,
              emailDomains: ["example.org"],
              trustUnverifiedEmail: false,
              enabled: true,
            },
            secret: { value: `an-invented-secret-of-${label}`, keyring: under(key) },
          },
          root,
        ),
      );
      if (!written.ok) throw new Error(written.code);
      return written.provider.id;
    }
    const opens = async (id: string, key: string) =>
      (await openSignInProvider(db, under(key), id))?.clientSecret;

    it("reseals the staff's and the visitors', changing nothing else of them", async () => {
      const id = await provider("Workspace", FAKE_TEST_SECRET_KEY);
      const [site] = await db.rows<{ id: string }>(
        sql`SELECT id::text AS id FROM public.sites WHERE organization_id = ${organization}::uuid`,
      );
      await db.execute(sql`
        INSERT INTO public.visitor_providers
          (organization_id, provider, client_id, client_secret_sealed, client_secret_hint, changed_by)
        VALUES (${organization}::uuid, 'google', 'client',
                ${sealSecret(
                  under(FAKE_TEST_SECRET_KEY),
                  Buffer.from("an-invented-visitor-secret"),
                  visitorProviderSecretContext(organization, "google"),
                )}, 'cret', ${root}::uuid)`);
      const rest = () =>
        db.rows(sql`
          SELECT to_jsonb(p) - 'client_secret_sealed' AS row FROM public.sign_in_providers p
          UNION ALL
          SELECT to_jsonb(v) - 'client_secret_sealed' FROM public.visitor_providers v`);
      const before = await rest();
      const { done, lines } = run(rotated);
      expect(await done).toBe(0);
      const text = lines.join("\n");
      expect(text).toContain("Re-sealed 1 single sign-on secret with the current key.");
      expect(text).toContain("Re-sealed 1 visitors' sign-in secret with the current key.");
      expect(text).toContain("The old key may now be removed");
      expect(text).not.toContain("invented");
      // Each opens with the new key alone, and no longer with the old one.
      expect(await opens(id, FAKE_TEST_SECRET_KEY_2)).toBe("an-invented-secret-of-Workspace");
      expect(await opens(id, FAKE_TEST_SECRET_KEY)).toBeUndefined();
      await db.execute(sql`
        INSERT INTO public.visitor_provider_sites
          (organization_id, site_id, provider, enabled, changed_by)
        VALUES (${organization}::uuid, ${site?.id ?? ""}::uuid, 'google', true, ${root}::uuid)`);
      const visitors = (key: string) =>
        openVisitorProvider(db, under(key), organization, (site?.id ?? "") as SiteId, "google");
      expect((await visitors(FAKE_TEST_SECRET_KEY_2))?.clientSecret).toBe(
        "an-invented-visitor-secret",
      );
      expect(await visitors(FAKE_TEST_SECRET_KEY)).toBeUndefined();
      expect(await rest()).toEqual(before);
      const again = run(rotated);
      expect(await again.done).toBe(0);
      expect(again.lines.join("\n")).not.toContain("single sign-on");
    });

    it("names those no given key opens, one moved from another row too, and leaves them alone", async () => {
      const good = await provider("Good", FAKE_TEST_SECRET_KEY);
      const lost = await provider("Lost", FAKE_LOST_KEY);
      const moved = await provider("Moved", FAKE_TEST_SECRET_KEY);
      await db.execute(sql`
        UPDATE public.sign_in_providers
        SET client_secret_sealed = (SELECT client_secret_sealed FROM public.sign_in_providers
                                    WHERE id = ${good}::uuid)
        WHERE id = ${moved}::uuid`);
      const { done, lines } = run(rotated);
      expect(await done).toBe(0);
      const text = lines.join("\n");
      expect(text).toContain("Re-sealed 1 single sign-on secret with the current key.");
      expect(text).toContain(
        "2 single sign-on secrets open with none of the keys given here (Lost, Moved): a system manager pastes each again in Settings › Sign-in rules.",
      );
      expect(await opens(good, FAKE_TEST_SECRET_KEY_2)).toBe("an-invented-secret-of-Good");
      expect(await opens(lost, FAKE_LOST_KEY)).toBe("an-invented-secret-of-Lost");
      expect(await opens(moved, FAKE_TEST_SECRET_KEY_2)).toBeUndefined();
    });

    it("keeps the old key while one is still under it (exit 1)", async () => {
      const id = await provider("Raced", FAKE_TEST_SECRET_KEY);
      const { done, lines } = run(rotated, (url) => {
        const real = openDatabase(url, { max: 1 });
        return {
          rows: (q) => real.rows(q),
          execute: () => Promise.resolve(0),
          transaction: (work) => real.transaction(work),
          close: () => real.close(),
        };
      });
      expect(await done).toBe(1);
      const text = lines.join("\n");
      expect(text).toContain("ERR 1 single sign-on secret is still sealed with an old key");
      expect(text).not.toContain("may now be removed");
      expect(await opens(id, FAKE_TEST_SECRET_KEY)).toBe("an-invented-secret-of-Raced");
    });
  });

  it("refuses a bad key or no database without changing anything or printing values", async () => {
    await personWithFactor(FAKE_TEST_SECRET_KEY);
    const bad = run({ OCULUS_SECRET_KEY: "too-short" });
    expect(await bad.done).toBe(2);
    expect(bad.lines.join("\n")).not.toContain("too-short");
    const badPrevious = run({
      OCULUS_SECRET_KEY: FAKE_TEST_SECRET_KEY_2,
      OCULUS_SECRET_KEY_PREVIOUS: `${FAKE_TEST_SECRET_KEY}, not-a-key`,
    });
    expect(await badPrevious.done).toBe(2);
    expect(badPrevious.lines.join("\n")).not.toContain(FAKE_TEST_SECRET_KEY);
    expect(await keyUse()).toEqual({ [id(FAKE_TEST_SECRET_KEY)]: 1 });

    const lines: string[] = [];
    const code = await runResealCli(
      { OCULUS_SECRET_KEY: FAKE_TEST_SECRET_KEY_2 },
      (l) => lines.push(l),
      (l) => lines.push(l),
    );
    expect(code).toBe(2);
    expect(lines.join("\n")).toContain("OCULUS_DATABASE_URL is not set");
  });
});
