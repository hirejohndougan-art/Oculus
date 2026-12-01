// S-163 (John, 2026-12-01 14:15 CT; D-215): a system manager setting up
// two-step sign-in with email offered is warned that emailed codes are
// weaker; nobody else is. The warning is said only at set-up and never
// while a reset's emailed set-up code is still needed, so someone who has
// only an account's password (set up, or reset) learns nothing about its
// rights. After a reset, it comes with the set-up by email, once the set-up
// code was accepted. Every person and address is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { UserId } from "@oculus/core";
import {
  completeSecondStep,
  pendingSignInState,
  resetSecondFactor,
  sql,
  type EmailCodeMessage,
  type EnrolmentMessage,
} from "@oculus/db";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { TEST_PASSWORD } from "../../service/src/people.fixtures.js";
import { giveTestFactor, testKeyring } from "../../db/src/second-factor.fixtures.js";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { signInRoutes } from "./sign-in-api.js";
import { CSRF_HEADER, staffApiRoutes } from "./staff-api.js";
import { makeWorld, pendingSession, type World } from "./staff-api.fixtures.js";
import { SAME_ORIGIN, TEST_ENV } from "./test-server.fixtures.js";

const keys = testKeyring();
let w: World;
let mailing: FastifyInstance;
let noMail: FastifyInstance;
const sent: EmailCodeMessage[] = [];
let nextAddress = 0;

function address(): string {
  nextAddress += 1;
  return `203.0.113.${String(1 + (nextAddress % 250))}`;
}

interface Call {
  readonly cookie?: string;
  readonly csrf?: string;
  readonly server?: FastifyInstance;
}

function post(path: string, body: unknown, call: Call = {}): Promise<LightMyRequestResponse> {
  const headers: Record<string, string> = {
    "content-type": "application/json",
    origin: SAME_ORIGIN.origin,
  };
  if (call.cookie !== undefined) headers.cookie = `${OCULUS_COOKIES.session}=${call.cookie}`;
  if (call.csrf !== undefined) headers[CSRF_HEADER] = call.csrf;
  return (call.server ?? mailing).inject({
    method: "POST",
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

async function password(userId: UserId, server = mailing) {
  const response = await post(
    "/api/sign-in",
    { email: await emailOf(userId), password: TEST_PASSWORD },
    { server },
  );
  expect(response.statusCode).toBe(200);
  const cookie = cookieOf(response);
  if (cookie === undefined) throw new Error("no cookie");
  const body = response.json<Record<string, unknown> & { csrfToken: string }>();
  return { cookie, csrf: body.csrfToken, body, server };
}

function pendingOf(cookie: string) {
  return mailing.inject({
    method: "GET",
    url: "/api/sign-in/pending",
    headers: { cookie: `${OCULUS_COOKIES.session}=${cookie}` },
    remoteAddress: address(),
  });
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
      log: () => undefined,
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

describe("the warning for system managers about emailed codes (S-163)", () => {
  it("the database says who is a system manager", async () => {
    const root = await pendingSession(w.db, w.root, w.a);
    const rootState = await pendingSignInState(w.db, root.token);
    expect(rootState.ok && rootState.systemManager).toBe(true);
    const member = await w.member(w.a, "StateMember");
    const memberSession = await pendingSession(w.db, member, w.a);
    const memberState = await pendingSignInState(w.db, memberSession.token);
    expect(memberState.ok && memberState.systemManager).toBe(false);
  });

  it("tells a system manager at set-up when email is offered, and nobody else", async () => {
    const root = await password(w.root);
    expect(root.body).toMatchObject({ next: "set_up", emailWarning: true });
    expect((await pendingOf(root.cookie)).json()).toMatchObject({ emailWarning: true });
    // Without mail, email isn't offered: nothing to warn about.
    expect((await password(w.root, noMail)).body).toMatchObject({
      methods: ["authenticator"],
      emailWarning: false,
    });
    const person = await w.member(w.a, "NotAManager");
    expect((await password(person)).body).toMatchObject({ next: "set_up", emailWarning: false });
  });

  it("never says it while a reset's set-up code is needed; says it once that code is accepted", async () => {
    // The system manager, set up with an authenticator, resets their own two-step sign-in.
    const factor = await giveTestFactor(w.db, keys, w.root, 4);
    const atCode = await password(w.root);
    expect(atCode.body).toMatchObject({ next: "code", emailWarning: false });
    const waiting = await pendingSession(w.db, w.root, w.a);
    const full = await completeSecondStep(w.db, keys, waiting.token, {
      recoveryCode: factor.codes.pop() ?? "",
      source: address(),
    });
    if (!full.ok) throw new Error(JSON.stringify(full));
    const links: EnrolmentMessage[] = [];
    const reset = await resetSecondFactor(
      w.db,
      keys,
      full.token,
      w.root,
      { recoveryCode: factor.codes.pop() ?? "", source: address() },
      (message) => {
        links.push(message);
        return Promise.resolve();
      },
    );
    expect(reset.ok).toBe(true);

    // The attack: someone with only the password, after the reset.
    const stolen = await password(w.root);
    expect(stolen.body).toMatchObject({
      next: "set_up",
      setUpLinkRequired: true,
      emailWarning: false,
    });
    expect((await pendingOf(stolen.cookie)).json()).toMatchObject({ emailWarning: false });
    const refused = await post("/api/sign-in/set-up", { method: "email" }, stolen);
    expect(refused.statusCode).toBe(403);
    expect(refused.body).not.toContain("emailWarning");

    // The system manager, with the set-up code from the email.
    const started = await post(
      "/api/sign-in/set-up",
      { method: "email", setUpLink: links[0]?.token },
      stolen,
    );
    expect(started.statusCode).toBe(200);
    expect(started.json()).toMatchObject({ method: "email", emailWarning: true });
    const code = sent.at(-1)?.code ?? "";
    const confirmed = await post(
      "/api/sign-in/set-up/confirm",
      { code, organizationId: w.a },
      stolen,
    );
    expect(confirmed.statusCode, confirmed.body).toBe(200);

    // On emailed codes now: the code step says nothing.
    const later = await password(w.root);
    expect(later.body).toMatchObject({ next: "code", method: "email", emailWarning: false });
    expect((await pendingOf(later.cookie)).json()).toMatchObject({ emailWarning: false });
  });

  it("says no warning with someone else's set-up by email", async () => {
    const person = await w.member(w.a, "EmailMember");
    const waiting = await password(person);
    const started = await post("/api/sign-in/set-up", { method: "email" }, waiting);
    expect(started.statusCode).toBe(200);
    expect(started.json()).toMatchObject({ method: "email", emailWarning: false });
  });
});
