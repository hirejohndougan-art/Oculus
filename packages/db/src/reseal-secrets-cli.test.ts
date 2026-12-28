// `npm run reseal-secrets` (S-119): against a real throwaway database, with
// invented people and fake keys that protect nothing.
import { createHash, randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { OrganizationId, UserId } from "@oculus/core";
import { acceptInvitation, createInvitation, type InvitationMessage } from "./accounts.js";
import { archivematicaKeyContext } from "./archivematica.js";
import { offsiteSecretContext } from "./offsite.js";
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
import { loadSecretKeyring, openSecret, sealSecret } from "./secret-key.js";
import { openSignInProvider, writeSignInProvider } from "./sign-in-providers.js";
import { sql } from "./sql.js";
import { keepUnsentMail, takeUnsentMail } from "./unsent-mail.js";
import { syncLinkKeyContext } from "./sync-links.js";
import { visitorProviderSecretContext } from "./visitor-providers.js";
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
      "sync links' keys",
      "Archivematica keys",
      "off-site storage secrets",
      "emails waiting to be sent",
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
      {
        enabled: true,
        model: "claude-opus-5-5",
        confirm: "every_change",
        connector: false,
        serverLogs: false,
      },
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
      {
        enabled: true,
        model: "claude-opus-5-5",
        confirm: "every_change",
        connector: false,
        serverLogs: false,
      },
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
      const visitors = async (key: string) => {
        const [row] = await db.rows<{ sealed: Buffer }>(
          sql`SELECT client_secret_sealed AS sealed FROM public.visitor_providers`,
        );
        return openSecret(
          under(key),
          row?.sealed ?? Buffer.alloc(0),
          visitorProviderSecretContext(organization, "google"),
        )?.toString("utf8");
      };
      expect(await visitors(FAKE_TEST_SECRET_KEY_2)).toBe("an-invented-visitor-secret");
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
        "2 single sign-on secrets open with none of the keys given here (Lost, Moved): for each, a system manager pastes it again in Settings › Sign-in rules.",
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

  it("reseals emails waiting to be sent, so none is lost with the old key", async () => {
    const under = (k: string) => loadSecretKeyring({ OCULUS_SECRET_KEY: k });
    const hour = 3_600_000;
    const soon = { attempts: 2, nextAt: Date.now() - 1000, notAfter: Date.now() + hour };
    for (const [key, message] of [
      [FAKE_TEST_SECRET_KEY, "an invented invitation"],
      [FAKE_TEST_SECRET_KEY_2, "an invented receipt"],
      [FAKE_LOST_KEY, "an invented lost letter"],
    ] as const) {
      expect(await keepUnsentMail(db, under(key), { message, ...soon })).toBe(true);
    }
    const { done, lines } = run({
      OCULUS_SECRET_KEY: FAKE_TEST_SECRET_KEY_2,
      OCULUS_SECRET_KEY_PREVIOUS: FAKE_TEST_SECRET_KEY,
    });
    expect(await done).toBe(0);
    const text = lines.join("\n");
    expect(text).toContain("Re-sealed 1 email waiting to be sent with the current key.");
    expect(text).toMatch(
      /1 email waiting to be sent opens with none of the keys given here \(kept \d{4}-/,
    );
    expect(text).not.toContain("an invented");
    // With the old key gone, both that could be opened still go out, once each.
    const taken = await takeUnsentMail(db, under(FAKE_TEST_SECRET_KEY_2));
    expect(taken.map((m) => m.message).sort()).toEqual([
      "an invented invitation",
      "an invented receipt",
    ]);
    for (const mail of taken) {
      expect(mail.attempts).toBe(2);
      expect(Math.abs(mail.notAfter - soon.notAfter)).toBeLessThan(2);
    }
  });

  it("reseals the off-site storage's secret (S-594)", async () => {
    const context = offsiteSecretContext(organization);
    const old = loadSecretKeyring({ OCULUS_SECRET_KEY: FAKE_TEST_SECRET_KEY });
    await db.execute(sql`
      INSERT INTO public.offsite_settings
        (organization_id, enabled, address, region, key_id, secret_sealed, secret_hint, bags,
         target_id, version, changed_by)
      VALUES (${organization}::uuid, false, 'https://s3.example.org/invented', 'us-east-1',
              'AKIDFAKE', ${sealSecret(old, Buffer.from("invented-secret"), context)}, 'cret',
              false, ${randomUUID()}::uuid, 1, ${`user:${root}`})`);
    const { done, lines } = run({
      OCULUS_SECRET_KEY: FAKE_TEST_SECRET_KEY_2,
      OCULUS_SECRET_KEY_PREVIOUS: FAKE_TEST_SECRET_KEY,
    });
    expect(await done).toBe(0);
    expect(lines.join("\n")).toContain("Re-sealed 1 off-site storage secret with the current key.");
    expect(lines.join("\n")).not.toContain("invented-secret");
    const [row] = await db.rows<{ sealed: Buffer; version: number }>(
      sql`SELECT secret_sealed AS sealed, version FROM public.offsite_settings`,
    );
    const now = loadSecretKeyring({ OCULUS_SECRET_KEY: FAKE_TEST_SECRET_KEY_2 });
    expect(openSecret(now, row?.sealed ?? Buffer.alloc(0), context)?.toString()).toBe(
      "invented-secret",
    );
    expect(row?.version).toBe(1);
    expect(openSecret(old, row?.sealed ?? Buffer.alloc(0), context)).toBeUndefined();
    await db.execute(sql`DELETE FROM public.offsite_settings`);
  });

  it("reseals sync links' and Archivematica's keys, naming those no given key opens (S-496)", async () => {
    const [made, lost, key, set] = Array.from({ length: 4 }, () => randomUUID());
    const under = (k: string) => loadSecretKeyring({ OCULUS_SECRET_KEY: k });
    const box = (k: string, text: string, context: string) =>
      sealSecret(under(k), Buffer.from(text), context);
    await db.execute(sql`
      INSERT INTO public.sync_keys (organization_id, id, name, set_id, key_hash, hint, created_by)
      VALUES (${organization}::uuid, ${key ?? ""}::uuid, 'Ours', ${set ?? ""}::uuid,
              ${"a".repeat(64)}, 'AbCd', ${root}::uuid)`);
    for (const [id, name, sealedWith] of [
      [made, "Invented partner", FAKE_TEST_SECRET_KEY],
      [lost, "Invented lost partner", FAKE_LOST_KEY],
    ] as const) {
      await db.execute(sql`
        INSERT INTO public.sync_links
          (organization_id, id, name, base_url, remote_key_box, remote_key_hint, sync_key_id,
           direction, every_minutes, created_by)
        VALUES (${organization}::uuid, ${id ?? ""}::uuid, ${name}, 'https://partner.example.org',
                ${box(sealedWith, `os_${name}`, syncLinkKeyContext(organization, id ?? ""))}, 'WxYz',
                ${key ?? ""}::uuid, 'both', 60, ${root}::uuid)`);
    }
    await db.execute(sql`
      INSERT INTO public.archivematica_settings
        (organization_id, enabled, dashboard_url, dashboard_user, dashboard_key_sealed,
         dashboard_key_hint, storage_url, storage_user, storage_key_sealed, storage_key_hint,
         location_uuid, location_path, processing_config, version, changed_by)
      VALUES (${organization}::uuid, true, 'https://am.example.org', 'oculus',
              ${box(FAKE_TEST_SECRET_KEY, "invented-dashboard", archivematicaKeyContext(organization, "dashboard"))},
              'oard', 'https://ss.example.org', 'oculus',
              ${box(FAKE_TEST_SECRET_KEY, "invented-storage", archivematicaKeyContext(organization, "storage"))},
              'rage', ${randomUUID()}::uuid, '', 'automated', 1, ${`user:${root}`})`);
    const { done, lines } = run({
      OCULUS_SECRET_KEY: FAKE_TEST_SECRET_KEY_2,
      OCULUS_SECRET_KEY_PREVIOUS: FAKE_TEST_SECRET_KEY,
    });
    expect(await done).toBe(0);
    const text = lines.join("\n");
    expect(text).toContain("Re-sealed 1 sync link's key with the current key.");
    expect(text).toContain("Re-sealed 2 Archivematica keys with the current key.");
    expect(text).toContain(
      "1 sync link's key opens with none of the keys given here (Invented lost partner): for each, a system manager removes the link and makes it again",
    );
    expect(text).toContain("The old key may now be removed");
    expect(text).not.toMatch(/os_|invented-/);

    const opens = (k: string, sealed: Buffer | undefined, context: string) =>
      openSecret(under(k), sealed ?? Buffer.alloc(0), context)?.toString("utf8");
    const links = await db.rows<{ id: string; sealed: Buffer; version: number }>(sql`
      SELECT id::text AS id, remote_key_box AS sealed, version FROM public.sync_links`);
    const link = (id: string | undefined) => links.find((l) => l.id === id);
    const context = syncLinkKeyContext(organization, made ?? "");
    expect(opens(FAKE_TEST_SECRET_KEY_2, link(made)?.sealed, context)).toBe("os_Invented partner");
    expect(opens(FAKE_TEST_SECRET_KEY, link(made)?.sealed, context)).toBeUndefined();
    expect(link(made)?.version).toBe(1);
    expect(
      opens(FAKE_LOST_KEY, link(lost)?.sealed, syncLinkKeyContext(organization, lost ?? "")),
    ).toBe("os_Invented lost partner");
    // Each Archivematica key stays its own.
    const [am] = await db.rows<{ dashboard: Buffer; storage: Buffer }>(sql`
      SELECT dashboard_key_sealed AS dashboard, storage_key_sealed AS storage
      FROM public.archivematica_settings`);
    for (const which of ["dashboard", "storage"] as const) {
      const bound = archivematicaKeyContext(organization, which);
      expect(opens(FAKE_TEST_SECRET_KEY_2, am?.[which], bound)).toBe(`invented-${which}`);
      expect(opens(FAKE_TEST_SECRET_KEY, am?.[which], bound)).toBeUndefined();
    }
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
