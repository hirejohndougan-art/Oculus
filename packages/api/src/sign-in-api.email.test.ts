// Emailed two-step codes over HTTP (T-104b, D-215): the sign-in replies say
// how the code comes and which methods set-up may offer; set-up by email
// and signing in with a code sent again; the send limits as 429; the
// full-session sends for a re-entry; no emailed codes without real mail
// (the rule "emailed code only" refused too); nothing sent to someone with
// an authenticator; and the code never in a reply or a log. Every person
// and address is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { UserId } from "@oculus/core";
import { sql, type EmailCodeMessage } from "@oculus/db";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { TEST_PASSWORD } from "../../service/src/people.fixtures.js";
import { giveTestFactor, testKeyring } from "../../db/src/second-factor.fixtures.js";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { signInRoutes } from "./sign-in-api.js";
import { CSRF_HEADER, staffApiRoutes, type ApiLogRecord } from "./staff-api.js";
import { makeWorld, type World } from "./staff-api.fixtures.js";
import { SAME_ORIGIN, TEST_ENV } from "./test-server.fixtures.js";

const keys = testKeyring();
let w: World;
let mailing: FastifyInstance;
let noMail: FastifyInstance;
const logged: ApiLogRecord[] = [];
const sent: EmailCodeMessage[] = [];
let nextAddress = 0;

function address(): string {
  nextAddress += 1;
  return `198.51.100.${String(1 + (nextAddress % 250))}`;
}

interface Call {
  readonly cookie?: string;
  readonly csrf?: string;
  readonly server?: FastifyInstance;
  readonly headers?: Record<string, string>;
}

function send(
  method: "POST" | "PUT",
  path: string,
  body: unknown,
  call: Call = {},
): Promise<LightMyRequestResponse> {
  const headers: Record<string, string> = {
    "content-type": "application/json",
    origin: SAME_ORIGIN.origin,
    ...call.headers,
  };
  if (call.cookie !== undefined) headers.cookie = `${OCULUS_COOKIES.session}=${call.cookie}`;
  if (call.csrf !== undefined) headers[CSRF_HEADER] = call.csrf;
  return (call.server ?? mailing).inject({
    method,
    url: path,
    headers,
    payload: JSON.stringify(body),
    remoteAddress: address(),
  });
}

function cookieOf(response: LightMyRequestResponse): string | undefined {
  const header = response.headers["set-cookie"];
  const text = Array.isArray(header) ? header[0] : header;
  return /^__Host-oculus_session=([A-Za-z0-9_-]+);/.exec(text ?? "")?.[1];
}

async function emailOf(userId: UserId): Promise<string> {
  const rows = await w.db.rows<{ email: string }>(
    sql`SELECT email FROM public.users WHERE id = ${userId}::uuid`,
  );
  return rows[0]?.email ?? "";
}

/** The password step; the waiting session's cookie, CSRF token and reply. */
async function password(userId: UserId, server = mailing) {
  const response = await send(
    "POST",
    "/api/sign-in",
    { email: await emailOf(userId), password: TEST_PASSWORD },
    { server },
  );
  expect(response.statusCode).toBe(200);
  const cookie = cookieOf(response);
  if (cookie === undefined) throw new Error("no cookie");
  const body = response.json<{
    csrfToken: string;
    next: string;
    method: string | null;
    sentTo: string | null;
    methods: string[];
  }>();
  return { cookie, csrf: body.csrfToken, body };
}

function lastCode(): string {
  const code = sent.at(-1)?.code;
  if (code === undefined) throw new Error("nothing sent");
  return code;
}

/** Sets up by email through the routes; the full session. */
async function setUpByEmail(userId: UserId) {
  const waiting = await password(userId);
  const started = await send("POST", "/api/sign-in/set-up", { method: "email" }, waiting);
  expect(started.statusCode).toBe(200);
  const confirmed = await send(
    "POST",
    "/api/sign-in/set-up/confirm",
    { code: lastCode() },
    waiting,
  );
  expect(confirmed.statusCode).toBe(200);
  const cookie = cookieOf(confirmed);
  if (cookie === undefined) throw new Error("no cookie");
  return { cookie, csrf: confirmed.json<{ session: { csrfToken: string } }>().session.csrfToken };
}

beforeAll(async () => {
  w = await makeWorld();
  const routes = (mail: boolean) => [
    ...staffApiRoutes({ db: w.db, service: w.service, log: () => undefined, mailAvailable: mail }),
    ...signInRoutes({
      db: w.db,
      keys,
      service: w.service,
      deliverReset: () => Promise.resolve(),
      deliverTwoStepCode: (message) => {
        sent.push(message);
        return Promise.resolve();
      },
      mailAvailable: mail,
      log: (record) => logged.push(record),
    }),
  ];
  mailing = await buildServer({ env: TEST_ENV, routes: routes(true) });
  noMail = await buildServer({ env: TEST_ENV, routes: routes(false) });
}, 120_000);

afterAll(async () => {
  await mailing.close();
  await noMail.close();
  await w.db.close();
  await w.testDb.drop();
});

describe("the warning for system managers at set-up (S-163)", () => {
  // Runs first: the install's system manager (w.root) has no set-up yet.
  it("tells a system manager at set-up, when email is offered, and nobody else", async () => {
    const root = await password(w.root);
    expect(root.body).toMatchObject({ next: "set_up", emailWarning: true });
    // The waiting session's state says the same (the set-up screen reads it).
    const read = await mailing.inject({
      method: "GET",
      url: "/api/sign-in/pending",
      headers: { cookie: `${OCULUS_COOKIES.session}=${root.cookie}` },
      remoteAddress: address(),
    });
    expect(read.json()).toMatchObject({ next: "set_up", emailWarning: true });
    // Without mail, email isn't offered: nothing to warn about.
    expect((await password(w.root, noMail)).body).toMatchObject({
      methods: ["authenticator"],
      emailWarning: false,
    });
    // Someone who isn't a system manager is never told.
    const person = await w.member(w.a, "NotAManager");
    expect((await password(person)).body).toMatchObject({ next: "set_up", emailWarning: false });
  });
});

describe("emailed codes over HTTP", () => {
  it("offers both methods with mail, only an authenticator without it", async () => {
    const a = await w.member(w.a, "OfferA");
    expect((await password(a)).body).toMatchObject({
      next: "set_up",
      method: null,
      sentTo: null,
      methods: ["authenticator", "email"],
    });
    const b = await w.member(w.a, "OfferB");
    const waiting = await password(b, noMail);
    expect(waiting.body.methods).toEqual(["authenticator"]);
    const refused = await send(
      "POST",
      "/api/sign-in/set-up",
      { method: "email" },
      { ...waiting, server: noMail },
    );
    expect(refused.statusCode).toBe(409);
    expect(refused.json()).toEqual({ error: "method_not_allowed" });
    expect(
      (await send("POST", "/api/sign-in/send-code", {}, { ...waiting, server: noMail })).statusCode,
    ).toBe(409);
    expect(
      (await send("POST", "/api/sign-in/set-up", { method: "carrier pigeon" }, waiting)).statusCode,
    ).toBe(400);
  });

  it("sets up by email, then signs in with a code sent again; the code is never in a reply or a log", async () => {
    const person = await w.member(w.a, "EmailedPerson");
    const waiting = await password(person);
    const started = await send("POST", "/api/sign-in/set-up", { method: "email" }, waiting);
    expect(started.statusCode).toBe(200);
    expect(started.json()).toEqual({
      method: "email",
      sentTo: expect.stringMatching(/^.•••@example\.org$/) as unknown,
      expiresAt: expect.any(String) as unknown,
    });
    const first = lastCode();
    expect(started.body).not.toContain(first);
    const confirmed = await send("POST", "/api/sign-in/set-up/confirm", { code: first }, waiting);
    expect(confirmed.statusCode).toBe(200);
    expect(confirmed.json<{ recoveryCodes: string[] }>().recoveryCodes).toHaveLength(10);

    const again = await password(person);
    expect(again.body).toMatchObject({ next: "code", method: "email" });
    expect(again.body.sentTo).toMatch(/•••@example\.org$/);
    const resent = await send("POST", "/api/sign-in/send-code", {}, again);
    expect(resent.statusCode).toBe(200);
    const code = lastCode();
    expect(resent.body).not.toContain(code);
    // Too soon for another: 429 with the wait.
    const soon = await send("POST", "/api/sign-in/send-code", {}, again);
    expect(soon.statusCode).toBe(429);
    expect(Number(soon.headers["retry-after"])).toBeGreaterThanOrEqual(1);
    const done = await send("POST", "/api/sign-in/code", { code }, again);
    expect(done.statusCode).toBe(200);
    // Used once.
    const reused = await password(person);
    expect((await send("POST", "/api/sign-in/code", { code }, reused)).statusCode).toBe(422);
    for (const message of sent) {
      expect(JSON.stringify(logged)).not.toContain(message.code);
    }
  });

  it("sends nothing to someone with an authenticator", async () => {
    const person = await w.member(w.a, "AuthenticatorPerson");
    await giveTestFactor(w.db, keys, person, 3);
    const before = sent.length;
    const waiting = await password(person);
    expect(waiting.body).toMatchObject({ next: "code", method: "authenticator", sentTo: null });
    const refused = await send("POST", "/api/sign-in/send-code", {}, waiting);
    expect(refused.statusCode).toBe(409);
    expect(refused.json()).toEqual({ error: "not_by_email" });
    expect(sent.length).toBe(before);
  });

  it("sends a code for re-entering the password from a full session, only for its purposes", async () => {
    const person = await w.member(w.a, "ReentryPerson");
    const full = await setUpByEmail(person);
    expect(
      (await send("POST", "/api/two-step/send-code", { purpose: "sign_in" }, full)).statusCode,
    ).toBe(400);
    const asked = await send("POST", "/api/two-step/send-code", { purpose: "reauth" }, full);
    expect(asked.statusCode).toBe(200);
    expect(sent.at(-1)?.purpose).toBe("reauth");
    const again = await send(
      "POST",
      "/api/reauthenticate",
      { password: TEST_PASSWORD, code: lastCode() },
      full,
    );
    expect(again.statusCode).toBe(200);
    // Without a session, nothing.
    expect(
      (await send("POST", "/api/two-step/send-code", { purpose: "reauth" }, {})).statusCode,
    ).toBe(401);
  });

  it('refuses the rule "emailed code only" while mail isn\'t set up', async () => {
    const factor = await giveTestFactor(w.db, keys, w.root, 3);
    const signIn = async (server: FastifyInstance) => {
      const waiting = await password(w.root, server);
      const done = await send(
        "POST",
        "/api/sign-in/code",
        { recoveryCode: factor.codes.pop(), organizationId: w.a },
        { ...waiting, server },
      );
      expect(done.statusCode).toBe(200);
      return {
        cookie: cookieOf(done) ?? "",
        csrf: done.json<{ session: { csrfToken: string } }>().session.csrfToken,
      };
    };
    const settings = {
      sessionIdleMinutes: 30,
      sessionAbsoluteMinutes: 720,
      secondStepMethods: "email",
    };
    const without = await signIn(noMail);
    const refused = await send(
      "PUT",
      "/api/system-settings",
      { settings },
      { ...without, server: noMail, headers: { "if-none-match": "*" } },
    );
    expect(refused.statusCode).toBe(409);
    expect(refused.json()).toEqual({ error: "mail_not_set_up" });
    const withMail = await signIn(mailing);
    const taken = await send(
      "PUT",
      "/api/system-settings",
      { settings },
      { ...withMail, headers: { "if-none-match": "*" } },
    );
    expect(taken.statusCode).toBe(200);
    // Under "email only", the set-up offer is email alone.
    const person = await w.member(w.a, "EmailOnlyPerson");
    expect((await password(person)).body.methods).toEqual(["email"]);
    expect((await password(person, noMail)).body.methods).toEqual(["authenticator"]);
  });
});

describe("the warning once set up (S-163)", () => {
  // Runs last: by now w.root has an authenticator (the test above gave one).
  it("says nothing at the code step, so the password alone never says whose account it is", async () => {
    const root = await password(w.root);
    expect(root.body).toMatchObject({ next: "code", emailWarning: false });
  });
});
