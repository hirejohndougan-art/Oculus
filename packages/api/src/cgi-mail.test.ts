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
import { grantPublicReaderRole, grantWriterRole, openDatabase, sealKeyFor, sql } from "@oculus/db";
import {
  FAKE_TEST_SECRET_KEY,
  giveTestFactor,
  testKeyring,
} from "../../db/src/second-factor.fixtures.js";
import { testServerUrl } from "../../db/src/test-database.fixtures.js";
import { runCgiCron } from "./cgi-cron.js";
import { answerCgiRequest, RESET_HOLD_MS } from "./cgi.js";
import { FormSeal } from "./deed-form-page.js";
import { parseMail, startFakeSmtp, type FakeSmtp } from "./smtp-server.fixtures.js";
import { actorOf, fullSession, makeWorld, ok, type World } from "./staff-api.fixtures.js";
import { CSRF_HEADER } from "./staff-api.js";
import { OCULUS_COOKIES } from "./cookies.js";

const ADMIN = "https://oculus.example.org";
let w: World;
let smtp: FakeSmtp;
let files: string;
let email: string;
let writerUrl: string;
const writer = `oculus_test_cgimail_${String(process.pid)}`;
const reader = `oculus_test_cgimail_r_${String(process.pid)}`;

/** Makes or drops the plain writer role the server insists on (D-067), or the public reader (D-080). */
async function asOwner(statement: string, role = writer): Promise<void> {
  const admin = openDatabase(testServerUrl(), { max: 1 });
  try {
    await admin.transaction(async (q) => {
      await q.rows(sql`SELECT set_config('oculus_test.role', ${role}, true),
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
  await asOwner("DROP ROLE IF EXISTS %I", reader);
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

  it("holds the address of the link however it is written (S-1543)", async () => {
    // Someone who hasn't asked yet: each address may ask only a few times.
    await giveTestFactor(w.db, testKeyring(), w.donor, 1);
    const [donor] = await w.db.rows<{ email: string }>(
      sql`SELECT email FROM public.users WHERE id = ${w.donor}::uuid`,
    );
    // The server reads this as /api/password-reset.
    smtp.stallNext(1);
    const hung = await post("/api/password-reset#x", { email: donor?.email }, "10.62.1.1");
    expect(hung.status).toBe(202);
    expect(hung.ms).toBeLessThan(RESET_HOLD_MS + 5_000);
    // Not waited for, and not kept for later, which takes time too: either
    // would tell that this address has an account.
    expect(await w.db.rows(sql`SELECT id FROM public.unsent_mail`)).toEqual([]);
  }, 60_000);

  it("sends a donor their copy of the deed form, made after the reply, before the process ends", async () => {
    await asOwner("CREATE ROLE %I LOGIN", reader);
    await w.db.transaction((q) => grantPublicReaderRole(q, reader));
    const readerUrl = new URL(w.testDb.url);
    readerUrl.username = reader;
    const donors = { organizationId: w.a, actor: actorOf(w.donor) };
    const made = ok(
      await w.service.createDeedTemplate(donors, { copyOf: { starter: "standard-deed" } }),
    );
    const approved = ok(
      await w.service.approveDeedTemplate(donors, made.id, {
        expectedVersion: 1,
        recentlySignedIn: true,
      }),
    );
    ok(
      await w.service.setSiteDeedTemplates({ organizationId: w.a, actor: actorOf(w.root) }, w.a1, {
        templateIds: [made.id],
      }),
    );
    const key = { siteId: w.a1, templateId: made.id, version: approved.approvedVersion ?? 1 };
    const fields = {
      seal: new FormSeal(sealKeyFor(testKeyring(), "deed form")).seal(key, Date.now() - 60_000),
      website: "",
      "a.donor-name": "Invented Ada Example",
      "a.donor-email": "ada.invented@example.org",
      "a.donor-address": "1 Invented Lane",
      "a.items.0.description": "Invented family letters",
      "a.restriction": "none",
      "a.disposal": "return",
      "a.ownership": "yes",
      "a.electronic-signature-consent": "yes",
      "a.donor-signature": "Invented Ada Example",
    };
    const sent = await answerCgiRequest(
      {
        method: "POST",
        url: `/archives/deed-of-gift/${made.id}`,
        headers: {
          host: "oculus.example.org",
          "content-type": "application/x-www-form-urlencoded",
          origin: ADMIN,
          accept: "text/html",
        },
        body: Buffer.from(new URLSearchParams(fields).toString()).toString("base64"),
        remoteAddress: "10.62.0.20",
        https: true,
      },
      {
        ...env(),
        OCULUS_PUBLIC_DATABASE_URL: readerUrl.toString(),
        OCULUS_PATH_SITES: `archives=${w.a1}`,
      },
      () => undefined,
      new Map(),
    );
    const page = Buffer.from(sent.body, "base64").toString("utf8");
    expect(sent.status, page).toBe(200);
    expect(smtp.messages.map((m) => m.to)).toEqual([["ada.invented@example.org"]]);
  }, 60_000);
});
