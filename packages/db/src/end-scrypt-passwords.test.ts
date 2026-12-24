// The end of scrypt password hashes (S-139, D-870): 0891 on a database whose
// people still have them, and the way back in for each of them. What must
// never happen is the last system manager locked out: the update refuses
// first, a command sets their password, and later nobody can disable the
// only system manager who has one. Every person and password is invented.
import { copyFileSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import {
  newOrganizationId,
  newSiteId,
  type OrganizationId,
  type UserId,
  type Validated,
} from "@oculus/core";
import {
  INVALID_CREDENTIALS,
  acceptInvitation,
  createFirstSystemAdmin,
  createInvitation,
  signIn,
  type InvitationMessage,
} from "./accounts.js";
import { insertOrganization } from "./catalog.js";
import { openDatabase, type Database } from "./client.js";
import { runManagerPasswordCli } from "./manager-password-cli.js";
import { defaultMigrationsDir, migrate } from "./migrate.js";
import { MAX_PASSWORD_NOTICES, claimPasswordNotices } from "./password-notices.js";
import { completePasswordReset, requestPasswordReset } from "./password-resets.js";
import { giveTestFactor, testKeyring } from "./second-factor.fixtures.js";
import { readSiteProtection } from "./site-passwords.js";
import { sql, type Sql } from "./sql.js";
import {
  PLACEHOLDER_ARGON2ID,
  endPassword,
  freshDatabase,
  scryptHashAsBefore,
  type TestDatabase,
} from "./test-database.fixtures.js";

const PASSWORD = "an invented passphrase for tests";
const NEW_PASSWORD = "another invented passphrase, newer";
const LAST = "0891_end_scrypt_passwords.sql";
const keys = testKeyring();

let before: string;
const opened: { db: Database; test: TestDatabase }[] = [];

beforeAll(() => {
  before = mkdtempSync(join(tmpdir(), "oculus-before-0891-"));
  for (const name of readdirSync(defaultMigrationsDir())) {
    if (name < LAST) copyFileSync(join(defaultMigrationsDir(), name), join(before, name));
  }
});

afterEach(async () => {
  for (const { db, test } of opened.splice(0)) {
    await db.close();
    await test.drop();
  }
});

afterAll(() => {
  rmSync(before, { recursive: true, force: true });
});

function ok<T>(result: Validated<T>): T {
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return result.value;
}

let n = 0;
const source = (): string => `10.57.0.${String(1 + (n++ % 250))}`;

interface Old {
  db: Database;
  url: string;
  org: OrganizationId;
  admin: UserId;
  member: (name: string) => Promise<UserId>;
}

/** An install at the release before 0891, with one system manager who has signed in. */
async function oldInstall(): Promise<Old> {
  const test = await freshDatabase();
  await migrate({ connectionString: test.url, dir: before });
  const db = openDatabase(test.url, { max: 3 });
  opened.push({ db, test });
  const org = newOrganizationId();
  ok(await insertOrganization(db, { id: org, name: "Invented Society" }));
  const admin = ok(
    await createFirstSystemAdmin(db, {
      email: "root@example.org",
      displayName: "Invented Root",
      password: PASSWORD,
    }),
  ).userId;
  await giveTestFactor(db, keys, admin);
  const member = async (name: string): Promise<UserId> => {
    const email = `${name}@example.org`;
    const box: InvitationMessage[] = [];
    ok(
      await createInvitation(db, { organizationId: org, email, invitedBy: admin }, (m) => {
        box.push(m);
        return Promise.resolve();
      }),
    );
    const { userId } = ok(
      await acceptInvitation(db, {
        token: box[0]?.token ?? "",
        organizationId: org,
        email,
        displayName: `Invented ${name}`,
        password: PASSWORD,
      }),
    );
    await giveTestFactor(db, keys, userId);
    return userId;
  };
  return { db, url: test.url, org, admin, member };
}

/** As if they hadn't signed in since before U-004, their password unchanged. */
async function stillScrypt(db: Database, id: UserId): Promise<string> {
  const hash = await scryptHashAsBefore(PASSWORD);
  await db.execute(sql`UPDATE public.users SET password_hash = ${hash} WHERE id = ${id}::uuid`);
  return hash;
}

/** `change` as the owner, with these triggers of `users` set aside for it. */
async function without(
  db: Database,
  triggers: readonly (keyof typeof TRIGGER)[],
  change: Sql,
): Promise<void> {
  await db.transaction(async (tx) => {
    for (const t of triggers) await tx.execute(TRIGGER[t].off);
    await tx.execute(change);
    for (const t of triggers) await tx.execute(TRIGGER[t].on);
  });
}
const TRIGGER: Readonly<Record<"change" | "disabled" | "last", { off: Sql; on: Sql }>> = {
  change: {
    off: sql`ALTER TABLE public.users DISABLE TRIGGER users_system_admin_change`,
    on: sql`ALTER TABLE public.users ENABLE ALWAYS TRIGGER users_system_admin_change`,
  },
  disabled: {
    off: sql`ALTER TABLE public.users DISABLE TRIGGER users_system_admin_disabled`,
    on: sql`ALTER TABLE public.users ENABLE ALWAYS TRIGGER users_system_admin_disabled`,
  },
  last: {
    off: sql`ALTER TABLE public.users DISABLE TRIGGER users_last_system_admin`,
    on: sql`ALTER TABLE public.users ENABLE ALWAYS TRIGGER users_last_system_admin`,
  },
};

const hashOf = async (db: Database, id: UserId): Promise<string | null | undefined> =>
  (
    await db.rows<{ hash: string | null }>(
      sql`SELECT password_hash AS hash FROM public.users WHERE id = ${id}::uuid`,
    )
  )[0]?.hash;

const tries = (db: Database, name: string, password: string) =>
  signIn(db, { email: `${name}@example.org`, password, source: source() });

/** The link "Forgot your password?" emails, or undefined when none is sent. */
async function forgot(db: Database, name: string): Promise<string | undefined> {
  const tokens: string[] = [];
  await new Promise<void>((resolve, reject) => {
    requestPasswordReset(
      db,
      { email: `${name}@example.org`, source: source() },
      (m) => {
        tokens.push(m.token);
        return Promise.resolve();
      },
      {
        backgroundDelayMs: { min: 0, max: 0 },
        onSettled: () => {
          resolve();
        },
      },
    ).catch(reject);
  });
  return tokens[0];
}

async function setPassword(
  url: string,
  answers: string[],
): Promise<{ code: number; said: string }> {
  const said: string[] = [];
  const say = (line: string): void => {
    said.push(line);
  };
  const code = await runManagerPasswordCli(
    { OCULUS_DATABASE_URL: url },
    () => Promise.resolve(answers.shift()),
    say,
    say,
  );
  return { code, said: said.join("\n") };
}

describe("0891, the end of scrypt passwords (S-139)", { timeout: 120_000 }, () => {
  it("makes whoever still has one choose a new password, and leaves everyone else alone", async () => {
    const { db, url, org, admin, member } = await oldInstall();
    const late = await member("late");
    const current = await member("current");
    await stillScrypt(db, late);
    await db.execute(sql`UPDATE public.users SET password_notice_at = clock_timestamp()`);
    // It works until the update.
    expect(await tries(db, "current", PASSWORD)).toMatchObject({ ok: true });
    const kept = await hashOf(db, current);
    const rest = () =>
      db.rows(sql`
        SELECT to_jsonb(u) - 'password_hash' - 'password_notice_at' - 'sessions_valid_after' AS row
        FROM public.users u ORDER BY u.id`);
    const people = await rest();
    const others = () =>
      db.rows(sql`
        SELECT id, password_hash, password_notice_at, sessions_valid_after FROM public.users
        WHERE id <> ${late}::uuid ORDER BY id`);
    const untouched = await others();

    expect((await migrate({ connectionString: url })).applied).toEqual([LAST]);

    expect(await hashOf(db, late)).toBeNull();
    expect(await hashOf(db, current)).toBe(kept);
    expect(await rest()).toEqual(people);
    expect(await others()).toEqual(untouched);
    expect(await tries(db, "late", PASSWORD)).toEqual(INVALID_CREDENTIALS);
    expect(await tries(db, "current", PASSWORD)).toMatchObject({ ok: true, userId: current });
    expect(await tries(db, "root", PASSWORD)).toMatchObject({ ok: true, userId: admin });

    // Told once more, now that it has happened; nobody else is.
    expect(await claimPasswordNotices(db, MAX_PASSWORD_NOTICES)).toEqual([
      { userId: late, email: "late@example.org" },
    ]);
    expect(await claimPasswordNotices(db)).toEqual([]);

    // The ordinary "Forgot your password?" link is the way back.
    const token = await forgot(db, "late");
    expect(await completePasswordReset(db, { token: token ?? "", password: NEW_PASSWORD })).toEqual(
      { ok: true, value: { reset: true } },
    );
    expect(await tries(db, "late", NEW_PASSWORD)).toMatchObject({
      ok: true,
      userId: late,
      organizationIds: [org],
    });
  });

  it("ends the sessions of whoever must choose a new one, and nobody else's", async () => {
    const { db, url, admin, member } = await oldInstall();
    const late = await member("late");
    await stillScrypt(db, late);
    const validAfter = async (id: UserId) =>
      (
        await db.rows<{ moved: boolean }>(sql`
          SELECT sessions_valid_after > now() - interval '5 minutes' AS moved
          FROM public.users WHERE id = ${id}::uuid`)
      )[0]?.moved;
    expect(await validAfter(late)).toBe(false);
    await migrate({ connectionString: url });
    expect([await validAfter(late), await validAfter(admin)]).toEqual([true, false]);
  });

  it("keeps a site with a scrypt password locked, never open, until it is set again", async () => {
    const { db, url, org, admin } = await oldInstall();
    const [old, current] = [newSiteId(), newSiteId()];
    for (const [id, hash] of [
      [old, await scryptHashAsBefore(PASSWORD)],
      [current, PLACEHOLDER_ARGON2ID],
    ] as const) {
      await db.execute(sql`
        INSERT INTO public.sites (organization_id, id, name)
        VALUES (${org}::uuid, ${id}::uuid, ${`Invented site ${id}`})`);
      await db.execute(sql`
        INSERT INTO public.site_passwords (organization_id, site_id, password_hash, version, set_by)
        VALUES (${org}::uuid, ${id}::uuid, ${hash}, 1, ${admin}::uuid)`);
    }
    expect((await readSiteProtection(db, org, old))?.protected).toBe(true);
    await migrate({ connectionString: url });
    expect(await readSiteProtection(db, org, old)).toEqual({
      protected: true,
      version: 2,
      stored: "unusable",
    });
    expect(await readSiteProtection(db, org, current)).toEqual({
      protected: true,
      version: 1,
      stored: "current",
    });
  });

  it("refuses, changing nothing, when it would lock out every system manager; the command is the way through", async () => {
    const { db, url, admin, member } = await oldInstall();
    const late = await member("late");
    const hashes = [await stillScrypt(db, admin), await stillScrypt(db, late)];
    await expect(migrate({ connectionString: url })).rejects.toThrow(
      /No system manager has signed in since .*npm run db:manager-password/s,
    );
    expect([await hashOf(db, admin), await hashOf(db, late)]).toEqual(hashes);
    expect(
      await db.rows(sql`SELECT 1 FROM public.oculus_migrations WHERE name = ${LAST}`),
    ).toHaveLength(0);

    // Only a system manager who needs it, with a password that passes.
    const refusals: [string[], RegExp][] = [
      [["not an address"], /isn't an email address/],
      [["late@example.org", NEW_PASSWORD, NEW_PASSWORD], /No active system manager/],
      [["root@example.org", "short", "short"], /at least 8 characters/],
      [["root@example.org", NEW_PASSWORD, "something else entirely"], /aren't the same/],
      [["root@example.org"], /must be text/],
    ];
    for (const [answers, why] of refusals) {
      const { code, said } = await setPassword(url, [...answers]);
      expect(code, said).toBe(1);
      expect(said).toMatch(why);
      expect(said).not.toContain(NEW_PASSWORD);
    }
    expect(await hashOf(db, admin)).toBe(hashes[0]);

    const done = await setPassword(url, ["Root@Example.org", NEW_PASSWORD, NEW_PASSWORD]);
    expect(done.code, done.said).toBe(0);
    expect((await migrate({ connectionString: url })).applied).toEqual([LAST]);
    expect(await tries(db, "root", NEW_PASSWORD)).toMatchObject({ ok: true, userId: admin });
    expect(await tries(db, "root", PASSWORD)).toEqual(INVALID_CREDENTIALS);
    expect(await hashOf(db, late)).toBeNull();
    // Not a way to change a password that works.
    const again = await setPassword(url, ["root@example.org", PASSWORD, PASSWORD]);
    expect(again.code).toBe(1);
    expect(again.said).toMatch(/already works/);
    expect(await tries(db, "root", NEW_PASSWORD)).toMatchObject({ ok: true });
  });

  it("says what it needs without a usable database address, and never shows one", async () => {
    const said: string[] = [];
    const say = (line: string): void => {
      said.push(line);
    };
    const ask = () => Promise.reject(new Error("never asked"));
    expect(await runManagerPasswordCli({}, ask, say, say)).toBe(2);
    expect(
      await runManagerPasswordCli({ OCULUS_DATABASE_URL: "not a url, invented" }, ask, say, say),
    ).toBe(2);
    expect(said.join("\n")).not.toContain("invented");
  });

  it("goes through on an empty database, and on one whose system managers are all disabled", async () => {
    const test = await freshDatabase();
    const db = openDatabase(test.url, { max: 1 });
    opened.push({ db, test });
    expect((await migrate({ connectionString: test.url })).applied).toContain(LAST);

    const old = await oldInstall();
    await stillScrypt(old.db, old.admin);
    await without(
      old.db,
      ["disabled", "last"],
      sql`UPDATE public.users SET disabled_at = clock_timestamp()`,
    );
    expect((await migrate({ connectionString: old.url })).applied).toEqual([LAST]);
    expect(await hashOf(old.db, old.admin)).toBeNull();
  });

  it("then lets nobody disable or demote the only system manager who has a password", async () => {
    const { db, url, admin, member } = await oldInstall();
    const second = await member("second");
    await stillScrypt(db, second);
    // Two system managers: the guards that ask for a grant and a second
    // person's confirmation are set aside; what is tested is the last one's.
    await without(
      db,
      ["change"],
      sql`UPDATE public.users SET system_admin = true WHERE id = ${second}::uuid`,
    );
    await migrate({ connectionString: url });
    expect(await hashOf(db, second)).toBeNull();
    const disable = (id: UserId) =>
      without(
        db,
        ["disabled"],
        sql`UPDATE public.users SET disabled_at = clock_timestamp() WHERE id = ${id}::uuid`,
      );
    await expect(disable(admin)).rejects.toMatchObject({ constraint: "users_last_system_admin" });

    // Demoting is held the same way, whichever manager has the password.
    const demote = async (id: UserId): Promise<void> => {
      await db.transaction(async (tx) => {
        await tx.execute(
          sql`ALTER TABLE public.system_manager_removals DISABLE TRIGGER system_manager_removals_check_new`,
        );
        await tx.execute(sql`
          INSERT INTO public.system_manager_removals
            (id, user_id, action, requested_by, confirmed_by, confirmed_at)
          VALUES (gen_random_uuid(), ${id}::uuid, 'demote', ${second}::uuid, ${admin}::uuid, now())`);
        await tx.execute(
          sql`ALTER TABLE public.system_manager_removals ENABLE ALWAYS TRIGGER system_manager_removals_check_new`,
        );
        await tx.execute(sql`UPDATE public.users SET system_admin = false WHERE id = ${id}::uuid`);
      });
    };
    const token = await forgot(db, "second");
    ok(await completePasswordReset(db, { token: token ?? "", password: NEW_PASSWORD }));
    // Now the other way round: the first account without one, the second with.
    await endPassword(db, admin);
    await expect(demote(second)).rejects.toMatchObject({
      constraint: "users_last_system_admin_demoted",
    });
    expect(await tries(db, "second", NEW_PASSWORD)).toMatchObject({ ok: true, userId: second });
  });

  it("never takes a password away again, or makes an account without one", async () => {
    const { db, url, admin } = await oldInstall();
    await migrate({ connectionString: url });
    await expect(
      db.execute(sql`UPDATE public.users SET password_hash = NULL WHERE id = ${admin}::uuid`),
    ).rejects.toMatchObject({ constraint: "users_password_kept" });
    await expect(
      db.execute(sql`
        INSERT INTO public.users (id, email, display_name, password_hash, system_admin, bootstrap)
        VALUES (gen_random_uuid(), 'none@example.org', 'None', NULL, true, true)`),
    ).rejects.toMatchObject({ constraint: "users_password_kept" });
    await expect(
      db.execute(sql`
        UPDATE public.users SET password_hash = ${await scryptHashAsBefore(PASSWORD)}
        WHERE id = ${admin}::uuid`),
    ).rejects.toMatchObject({ code: "23514" });
  });
});
