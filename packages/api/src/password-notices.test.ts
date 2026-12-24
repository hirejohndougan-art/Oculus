// The email to people whose password is still stored the old way (S-139,
// D-870): once to each who could sign in, never to anyone else, tried again
// when it couldn't be handed over, and nothing but the sign-in page in it.
// Emails go to a list here only. Every person and password is invented.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { UserId } from "@oculus/core";
import { sql } from "@oculus/db";
import { FAKE_TEST_SECRET_KEY } from "../../db/src/second-factor.fixtures.js";
import { loadAdminFiles } from "./admin-files.js";
import { buildAdminServer } from "./admin-server.js";
import { renderOldPassword } from "./mail-messages.js";
import { laneOf, type MailTransport } from "./mail-outbox.js";
import { createMailer } from "./mail.js";
import { sendPasswordNotices, startPasswordNotices } from "./password-notices.js";
import { makeWorld, type World } from "./staff-api.fixtures.js";

const ORIGIN = "https://admin.example.org";
const SCRYPT = "$scrypt$ln=14,r=8,p=5$" + "A".repeat(22) + "$" + "A".repeat(43);
let w: World;
let told: string[] = [];

const look = (extra: Partial<Parameters<typeof sendPasswordNotices>[0]> = {}) =>
  sendPasswordNotices({
    db: w.db,
    deliver: (m) => {
      told.push(m.email);
      return Promise.resolve();
    },
    log: () => undefined,
    ...extra,
  });

async function email(id: UserId): Promise<string> {
  const [row] = await w.db.rows<{ email: string }>(
    sql`SELECT email FROM public.users WHERE id = ${id}::uuid`,
  );
  return row?.email ?? "";
}

/** As if the person hadn't signed in since before U-004. */
const oldHash = (id: UserId) =>
  w.db.execute(sql`
    UPDATE public.users SET password_hash = ${SCRYPT}, password_notice_at = NULL
    WHERE id = ${id}::uuid`);

beforeAll(async () => {
  w = await makeWorld();
}, 120_000);

beforeEach(() => {
  told = [];
});

afterAll(async () => {
  await w.db.close();
  await w.testDb.drop();
});

describe("the email about a password stored the old way (S-139)", () => {
  it("goes once to each person who still has one and could sign in", async () => {
    expect(await look()).toBe(0);
    for (const id of [w.root, w.cataloger, w.reader]) await oldHash(id);
    await w.db.execute(
      sql`UPDATE public.users SET disabled_at = clock_timestamp() WHERE id = ${w.reader}::uuid`,
    );
    expect(await look()).toBe(2);
    expect([...told].sort()).toEqual([await email(w.root), await email(w.cataloger)].sort());
    // Not again, whoever looks.
    const [a, b] = await Promise.all([look(), look()]);
    expect(a + b).toBe(0);
  });

  it("tells nobody twice from two servers, and leaves the rest when there is no room", async () => {
    for (const id of [w.manager, w.other, w.donor]) await oldHash(id);
    expect(await look({ room: () => 0 })).toBe(0);
    expect(await look({ room: () => 1 })).toBe(1);
    const [a, b] = await Promise.all([look(), look()]);
    expect(a + b).toBe(2);
    expect(new Set(told).size).toBe(3);
  });

  it("tries again for a person whose email couldn't be handed over, and logs no address", async () => {
    await oldHash(w.manager);
    const logged: string[] = [];
    const runner = startPasswordNotices({
      db: w.db,
      deliver: () => Promise.reject(new Error("invented refusal for someone@example.org")),
      log: (r) => logged.push(JSON.stringify(r)),
      intervalMs: 60_000,
    });
    await runner.runNow();
    await runner.stop();
    expect(logged).toHaveLength(1);
    expect(logged[0]).toContain("passwordNotices");
    expect(logged[0]).not.toContain("@");
    expect(await look()).toBe(1);
    expect(told).toEqual([await email(w.manager)]);
  });

  it("says to sign in once, with the sign-in page and nothing secret, in English and Spanish", () => {
    const mail = renderOldPassword({ email: "ada@example.org" }, ORIGIN);
    expect(mail.kind).toBe("old_password");
    expect(laneOf(mail.kind)).toBe("notice");
    expect(mail.subject).toBe("Sign in to Oculus soon to keep your password");
    expect(mail.text).toContain("Please sign in once in the next few weeks.");
    expect(mail.text).toContain('"Forgot your password?"');
    expect(mail.text.match(/https?:\/\/\S+/g)).toEqual([`${ORIGIN}/sign-in`]);
    expect(mail.secrets).toEqual([]);
  });

  it("is sent by the server's background job, in the person's language, once email is set up", async () => {
    await oldHash(w.cataloger);
    await w.db.execute(
      sql`UPDATE public.users SET language = 'es' WHERE id = ${w.cataloger}::uuid`,
    );
    const dir = mkdtempSync(join(tmpdir(), "oculus-password-notices-"));
    const files = join(dir, "files");
    mkdirSync(files);
    const build = mkdtempSync(join(dir, "admin-"));
    writeFileSync(join(build, "index.html"), "<!doctype html><title>Oculus</title>");
    const run = async (sender: "development" | "smtp"): Promise<string[]> => {
      const subjects: string[] = [];
      const transport: MailTransport = {
        sender,
        send: (mail) => {
          subjects.push(mail.subject);
          return Promise.resolve();
        },
      };
      const mailer = createMailer({
        transport,
        adminOrigin: ORIGIN,
        production: true,
        log: () => undefined,
      });
      const app = await buildAdminServer({
        db: w.db,
        env: {
          NODE_ENV: "development",
          OCULUS_ORIGINS: "http://localhost",
          OCULUS_ADMIN_ORIGIN: "http://localhost",
          OCULUS_SECRET_KEY: FAKE_TEST_SECRET_KEY,
          OCULUS_FILES_DIR: files,
        },
        adminFiles: loadAdminFiles(build),
        log: () => undefined,
        mailer,
        housekeeping: { noticesEveryMs: 20 },
      });
      try {
        const until = Date.now() + (sender === "smtp" ? 15_000 : 400);
        while (subjects.length === 0 && Date.now() < until) {
          await new Promise((r) => setTimeout(r, 20));
        }
      } finally {
        await app.close();
        await mailer.close();
      }
      return subjects;
    };
    try {
      expect(await run("development")).toEqual([]);
      expect(await run("smtp")).toEqual([
        "Inicie sesión pronto en Oculus para conservar su contraseña",
      ]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 60_000);
});
