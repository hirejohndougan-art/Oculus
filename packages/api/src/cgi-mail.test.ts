// Email from one-request mode (review run 2, S-1410): each request is a
// process of its own, which closes its pools and its outbox once it has
// answered, so what it was asked to send must be sent first. A new password's
// link, made in the background after the answer so its time says nothing of
// the address, and an email handed to the outbox both reach the mail server;
// one that has stopped answering holds the process a bounded time. Every
// person and address is invented.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { csrfTokenFor } from "@oculus/core";
import { grantWriterRole, openDatabase, sql } from "@oculus/db";
import {
  FAKE_TEST_SECRET_KEY,
  giveTestFactor,
  testKeyring,
} from "../../db/src/second-factor.fixtures.js";
import { testServerUrl } from "../../db/src/test-database.fixtures.js";
import { runCgiCron } from "./cgi-cron.js";
import { answerCgiRequest, RESET_HOLD_MS } from "./cgi.js";
import { parseMail, startFakeSmtp, type FakeSmtp } from "./smtp-server.fixtures.js";
import { fullSession, makeWorld, type World } from "./staff-api.fixtures.js";
import { CSRF_HEADER } from "./staff-api.js";
import { OCULUS_COOKIES } from "./cookies.js";

const ADMIN = "https://oculus.example.org";
let w: World;
let smtp: FakeSmtp;
let files: string;
let email: string;
let writerUrl: string;
const writer = `oculus_test_cgimail_${String(process.pid)}`;

/** Makes or drops the plain writer role the server insists on (D-067). */
async function asOwner(statement: string): Promise<void> {
  const admin = openDatabase(testServerUrl(), { max: 1 });
  try {
    await admin.transaction(async (q) => {
      await q.rows(sql`SELECT set_config('oculus_test.role', ${writer}, true),
                              set_config('oculus_test.statement', ${statement}, true)`);
      await q.execute(sql`DO $$ BEGIN
        EXECUTE format(current_setting('oculus_test.statement'), current_setting('oculus_test.role'));
      END $$`);
    });
  } finally {
    await admin.close();
  }
}

beforeAll(async () => {
  w = await makeWorld();
  smtp = await startFakeSmtp();
  files = mkdtempSync(join(tmpdir(), "oculus-cgi-mail-"));
  await asOwner("CREATE ROLE %I LOGIN");
  await w.db.transaction((q) => grantWriterRole(q, writer));
  const url = new URL(w.testDb.url);
  url.username = writer;
  writerUrl = url.toString();
  // The host's cron run binds the files folder first.
  expect(
    await runCgiCron(
      { ...env(), OCULUS_UPDATE_SOURCE: "off", OCULUS_CRON_SECONDS: "2" },
      () => undefined,
      { adminFiles: new Map() },
    ),
  ).toBe(0);
  await giveTestFactor(w.db, testKeyring(), w.manager, 1);
  const [row] = await w.db.rows<{ email: string }>(
    sql`SELECT email FROM public.users WHERE id = ${w.manager}::uuid`,
  );
  email = row?.email ?? "";
}, 120_000);

afterAll(async () => {
  await smtp.close();
  await w.db.close();
  await w.testDb.drop();
  await asOwner("DROP ROLE IF EXISTS %I");
  rmSync(files, { recursive: true, force: true });
});

beforeEach(() => {
  smtp.reset();
});

/** The settings a shared host gives each request. */
const env = () => ({
  NODE_ENV: "development",
  OCULUS_ORIGINS: ADMIN,
  OCULUS_ADMIN_ORIGIN: ADMIN,
  OCULUS_SECRET_KEY: FAKE_TEST_SECRET_KEY,
  OCULUS_FILES_DIR: files,
  OCULUS_DATABASE_URL: writerUrl,
  OCULUS_SMTP_HOST: "127.0.0.1",
  OCULUS_SMTP_PORT: String(smtp.port),
  OCULUS_SMTP_TLS: "none",
  OCULUS_MAIL_FROM: "oculus@invented.example",
});

/** One post from the admin, answered by a process of its own as the PHP front starts it. */
async function post(
  url: string,
  body: unknown,
  remoteAddress: string,
  headers: Record<string, string> = {},
) {
  const started = Date.now();
  const answer = await answerCgiRequest(
    {
      method: "POST",
      url,
      headers: {
        host: "oculus.example.org",
        "content-type": "application/json",
        origin: ADMIN,
        ...headers,
      },
      body: Buffer.from(JSON.stringify(body)).toString("base64"),
      remoteAddress,
      https: true,
    },
    env(),
    () => undefined,
    new Map(),
  );
  return { status: answer.status, ms: Date.now() - started };
}

/** Asks for a new password as the sign-in page does. */
const ask = (typed: string, remoteAddress: string) =>
  post("/api/password-reset", { email: typed }, remoteAddress);

describe("email from one-request mode", () => {
  it("sends what a request handed over before the request's process ends", async () => {
    const { token } = await fullSession(w.db, w.root, w.a);
    const sent = await post(
      "/api/invitations",
      { email: "invited.person@example.org" },
      "10.62.0.9",
      {
        cookie: `${OCULUS_COOKIES.session}=${token}`,
        [CSRF_HEADER]: csrfTokenFor(token) ?? "",
      },
    );
    expect(sent.status).toBe(201);
    expect(smtp.messages.map((m) => m.to)).toEqual([["invited.person@example.org"]]);
  }, 60_000);

  it("keeps one the mail server didn't take, sealed, and the cron run sends it (S-1412)", async () => {
    const { token } = await fullSession(w.db, w.root, w.a);
    const headers = {
      cookie: `${OCULUS_COOKIES.session}=${token}`,
      [CSRF_HEADER]: csrfTokenFor(token) ?? "",
    };
    const invite = (address: string) =>
      post("/api/invitations", { email: address }, "10.62.0.8", headers);
    const kept = () =>
      w.db.rows<{ sealed: Buffer; attempts: number }>(
        sql`SELECT sealed, attempts::int4 AS attempts FROM public.unsent_mail`,
      );
    const cron = () =>
      runCgiCron(
        { ...env(), OCULUS_UPDATE_SOURCE: "off", OCULUS_CRON_SECONDS: "2" },
        () => undefined,
        { adminFiles: new Map() },
      );
    const due = () => w.db.execute(sql`UPDATE public.unsent_mail SET next_at = now()`);
    smtp.refuseNext(1, "451 4.3.0 try later");
    expect((await invite("late.person@example.org")).status).toBe(201);
    const [row, ...more] = await kept();
    expect([more.length, row?.attempts]).toEqual([0, 1]);
    // Nothing of it can be read: not who it is for, nor its link.
    expect(row?.sealed.toString("latin1")).not.toMatch(/late\.person|invit|https?:/i);
    // Refused again, it is kept again, tried once more.
    await due();
    smtp.reset();
    smtp.refuseNext(1, "451 4.3.0 try later");
    expect(await cron()).toBe(0);
    expect((await kept()).map((r) => r.attempts)).toEqual([2]);
    await due();
    smtp.reset();
    expect(await cron()).toBe(0);
    expect(smtp.messages.map((m) => m.to)).toEqual([["late.person@example.org"]]);
    expect(parseMail(smtp.messages[0]?.data ?? "").text).toContain(ADMIN);
    expect(await kept()).toEqual([]);
    // One refused for good isn't kept.
    smtp.reset();
    smtp.refuseNext(1, "550 5.1.1 no such person");
    expect((await invite("nobody.there@example.org")).status).toBe(201);
    expect(await kept()).toEqual([]);
  }, 90_000);

  it("sends a new password's link before the request's process ends", async () => {
    expect((await ask(email, "10.62.0.1")).status).toBe(202);
    expect(smtp.messages.map((m) => m.to)).toEqual([[email]]);
    expect(parseMail(smtp.messages[0]?.data ?? "").text).toContain(`${ADMIN}/reset`);
  }, 60_000);

  it("answers alike, and as soon, for an address with no account and a mail server that hangs", async () => {
    const known = await ask(email, "10.62.0.2");
    const unknown = await ask("nobody@example.org", "10.62.0.3");
    expect(smtp.messages).toHaveLength(1);
    smtp.stallNext(1);
    const hung = await ask(email, "10.62.0.4");
    expect(smtp.messages).toHaveLength(1);
    // Nor is the password's link kept for later (S-1412).
    expect(await w.db.rows(sql`SELECT id FROM public.unsent_mail`)).toEqual([]);
    for (const one of [known, unknown, hung]) {
      expect(one.status).toBe(202);
      // The hold, and no part of the email's own time after it.
      expect(one.ms).toBeGreaterThanOrEqual(RESET_HOLD_MS);
      expect(one.ms).toBeLessThan(RESET_HOLD_MS + 5_000);
    }
  }, 90_000);
});
