// Sign-in rules with the password alone over HTTP (S-309, D-342): while the
// rule allows it, someone with no set-up is signed in by the password step
// itself (or, when an organization must be chosen, by
// `POST /api/sign-in/password`), re-enters only the password, and a
// system manager who signs in that way resets someone without a code; anyone
// who set up a second step still uses it; once the rule no longer allows it,
// every one of those is refused; and "emailed code only" in the new form is
// refused while mail isn't set up. Every person is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { decodeBase32, totpAt, type UserId } from "@oculus/core";
import { readSystemSettings, sql, writeSystemSettings } from "@oculus/db";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { TEST_PASSWORD } from "../../service/src/people.fixtures.js";
import { giveTestFactor, testKeyring } from "../../db/src/second-factor.fixtures.js";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { signInRoutes } from "./sign-in-api.js";
import { CSRF_HEADER, staffApiRoutes } from "./staff-api.js";
import { makeWorld, type World } from "./staff-api.fixtures.js";
import { SAME_ORIGIN, TEST_ENV } from "./test-server.fixtures.js";

const keys = testKeyring();
let w: World;
let server: FastifyInstance;
let noMail: FastifyInstance;
let nextAddress = 0;
/** The set-up links a reset sent (S-390). */
const enrolmentLinks: { email: string; token: string }[] = [];

function address(): string {
  nextAddress += 1;
  return `192.0.2.${String(1 + (nextAddress % 250))}`;
}

interface Call {
  readonly cookie?: string;
  readonly csrf?: string;
  readonly app?: FastifyInstance;
  readonly headers?: Record<string, string>;
}

function send(
  method: "GET" | "POST" | "PUT",
  path: string,
  body: unknown,
  call: Call = {},
): Promise<LightMyRequestResponse> {
  const headers: Record<string, string> = { origin: SAME_ORIGIN.origin, ...call.headers };
  if (method !== "GET") headers["content-type"] = "application/json";
  if (call.cookie !== undefined) headers.cookie = `${OCULUS_COOKIES.session}=${call.cookie}`;
  if (call.csrf !== undefined) headers[CSRF_HEADER] = call.csrf;
  return (call.app ?? server).inject({
    method,
    url: path,
    headers,
    ...(method === "GET" ? {} : { payload: JSON.stringify(body) }),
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

/** The password step: its reply, the cookie it set and the CSRF token for what follows. */
async function password(userId: UserId, app = server) {
  const response = await send(
    "POST",
    "/api/sign-in",
    { email: await emailOf(userId), password: TEST_PASSWORD },
    { app },
  );
  expect(response.statusCode).toBe(200);
  const body = response.json<{
    next: string;
    csrfToken?: string;
    session?: { csrfToken: string };
    methods?: string[];
  }>();
  return {
    body,
    cookie: cookieOf(response) ?? "",
    csrf: body.session?.csrfToken ?? body.csrfToken ?? "",
  };
}

async function setRule(rule: unknown): Promise<void> {
  const current = await readSystemSettings(w.db);
  if (!current.ok) throw new Error("unreadable settings");
  const written = await writeSystemSettings(
    w.db,
    { sessionIdleMinutes: 30, sessionAbsoluteMinutes: 720, secondStepMethods: rule },
    current.value.version,
    w.root,
  );
  if (!written.ok) throw new Error(JSON.stringify(written.issues));
}

beforeAll(async () => {
  w = await makeWorld();
  const routes = (mail: boolean) => [
    ...staffApiRoutes({
      db: w.db,
      service: w.service,
      log: () => undefined,
      mailAvailable: mail,
      people: {
        keys,
        deliverEnrolment: (m: { readonly email: string; readonly token: string }) => {
          enrolmentLinks.push({ email: m.email, token: m.token });
          return Promise.resolve();
        },
      },
    }),
    ...signInRoutes({
      db: w.db,
      keys,
      service: w.service,
      deliverReset: () => Promise.resolve(),
      mailAvailable: mail,
      log: () => undefined,
    }),
  ];
  server = await buildServer({ env: TEST_ENV, routes: routes(true) });
  noMail = await buildServer({ env: TEST_ENV, routes: routes(false) });
}, 120_000);

afterAll(async () => {
  await server.close();
  await noMail.close();
  await w.db.close();
  await w.testDb.drop();
});

describe("the password alone over HTTP", () => {
  it("is refused while the rule doesn't allow it", async () => {
    const person = await w.member(w.a, "RuleOffPerson");
    const waiting = await password(person);
    expect(waiting.body.next).toBe("set_up");
    const refused = await send("POST", "/api/sign-in/password", {}, waiting);
    expect(refused.statusCode).toBe(409);
    expect(refused.json()).toEqual({ error: "code_required" });
  });

  it("signs in someone with no set-up at the password step, and asks only for the password again", async () => {
    await setRule(["password", "authenticator"]);
    const person = await w.member(w.a, "PasswordOnlyPerson");
    const done = await password(person);
    expect(done.body.next).toBe("signed_in");
    expect(done.body.session).toBeDefined();
    const me = await send("GET", "/api/me", undefined, done);
    expect(me.statusCode).toBe(200);
    expect(me.json<{ passwordOnly: boolean }>().passwordOnly).toBe(true);
    const again = await send("POST", "/api/reauthenticate", { password: TEST_PASSWORD }, done);
    expect(again.statusCode).toBe(200);
    const wrong = await send(
      "POST",
      "/api/reauthenticate",
      { password: "not the invented passphrase" },
      { cookie: cookieOf(again) ?? "", csrf: again.json<{ csrfToken: string }>().csrfToken },
    );
    expect(wrong.statusCode).toBe(403);
  });

  it("asks a system manager in no organization to choose one, then signs them in", async () => {
    await setRule(["password", "authenticator"]);
    const waiting = await password(w.root);
    expect(waiting.body.next).toBe("password");
    const choose = await send("POST", "/api/sign-in/password", {}, waiting);
    expect(choose.statusCode).toBe(409);
    expect(choose.json<{ error: string }>().error).toBe("choose_organization");
    const done = await send("POST", "/api/sign-in/password", { organizationId: w.a }, waiting);
    expect(done.statusCode).toBe(200);
    const session = {
      cookie: cookieOf(done) ?? "",
      csrf: done.json<{ session: { csrfToken: string } }>().session.csrfToken,
    };
    // With the password alone, they reset someone with no authenticator
    // without a code, never someone with one.
    const plain = await w.member(w.a, "ResetByPasswordPerson");
    const reset = await send("POST", `/api/people/${plain}/reset-two-step`, {}, session);
    expect(reset.statusCode).toBe(200);
    const withApp = await w.member(w.a, "AppPerson");
    await giveTestFactor(w.db, keys, withApp, 2);
    const refused = await send("POST", `/api/people/${withApp}/reset-two-step`, {}, session);
    expect(refused.statusCode).toBe(403);
  });

  it("still asks for the code of someone who set up a second step", async () => {
    await setRule(["password", "email", "authenticator"]);
    const person = await w.member(w.a, "SetUpPerson");
    await giveTestFactor(w.db, keys, person, 2);
    const waiting = await password(person);
    expect(waiting.body.next).toBe("code");
    const refused = await send("POST", "/api/sign-in/password", {}, waiting);
    expect(refused.statusCode).toBe(409);
    expect(refused.json()).toEqual({ error: "code_required" });
  });

  it("signs in someone with an authenticator with the password alone once only Password only is ticked (S-366, John 2026-12-07)", async () => {
    await setRule(["password"]);
    const person = await w.member(w.a, "AuthenticatorAfterwards");
    const factor = await giveTestFactor(w.db, keys, person, 2);
    // "Choosing password alone should let me in when I change to that option in settings."
    const signedIn = await password(person);
    expect(signedIn.body.next).toBe("signed_in");
    // With the authenticator ticked again, the code again, and it still works.
    await setRule(["password", "authenticator"]);
    const waiting = await password(person);
    expect(waiting.body.next).toBe("code");
    const code = await send(
      "POST",
      "/api/sign-in/code",
      { code: totpAt(factor.secret, Math.floor(Date.now() / 1000)) },
      waiting,
    );
    expect(code.statusCode).toBe(200);
  });

  it("is refused once the rule no longer allows it, for new sign-ins and re-entry", async () => {
    await setRule(["password", "authenticator"]);
    const person = await w.member(w.a, "NarrowedPerson");
    const before = await password(person);
    expect(before.body.next).toBe("signed_in");
    await setRule(["authenticator"]);
    const waiting = await password(person);
    expect(waiting.body).toMatchObject({ next: "set_up", methods: ["authenticator"] });
    const refused = await send("POST", "/api/sign-in/password", {}, waiting);
    expect(refused.statusCode).toBe(409);
    expect(
      (await send("POST", "/api/reauthenticate", { password: TEST_PASSWORD }, before)).statusCode,
    ).toBe(401);
    // The session let in by the password alone ended with the change (S-317),
    // so re-entry and every other call answer 401.
    expect((await send("GET", "/api/me", undefined, before)).statusCode).toBe(401);
  });

  it('refuses "emailed code only" in the new form while mail isn\'t set up, not with the password alone', async () => {
    await setRule(["password", "authenticator"]);
    const waiting = await password(w.root, noMail);
    const done = await send(
      "POST",
      "/api/sign-in/password",
      { organizationId: w.a },
      { ...waiting, app: noMail },
    );
    expect(done.statusCode).toBe(200);
    const session = {
      cookie: cookieOf(done) ?? "",
      csrf: done.json<{ session: { csrfToken: string } }>().session.csrfToken,
      app: noMail,
    };
    const version = await readSystemSettings(w.db);
    if (!version.ok) throw new Error("unreadable settings");
    const put = (rule: unknown) =>
      send(
        "PUT",
        "/api/system-settings",
        {
          settings: {
            sessionIdleMinutes: 30,
            sessionAbsoluteMinutes: 720,
            secondStepMethods: rule,
          },
        },
        { ...session, headers: { "if-match": `"v${String(version.value.version)}"` } },
      );
    const refused = await put(["email"]);
    expect(refused.statusCode).toBe(409);
    expect(refused.json()).toEqual({ error: "mail_not_set_up" });
    expect((await put(["password", "email"])).statusCode).toBe(200);
  });
});

describe("setting up from a signed-in account over HTTP (S-318)", () => {
  it("offers it to someone with none, sets up an app and gives recovery codes", async () => {
    await setRule(["password", "authenticator"]);
    const person = await w.member(w.a, "SetUpFromAccountPerson");
    const done = await password(person);
    expect(done.body.next).toBe("signed_in");
    const me = await send("GET", "/api/me", undefined, done);
    expect(me.json<{ twoStepSetUp: string[] }>().twoStepSetUp).toEqual(["authenticator"]);
    const status = await send("GET", "/api/two-step", undefined, done);
    expect(status.json<{ setUp: string[] }>().setUp).toEqual(["authenticator"]);
    // No mail here: emailed codes are refused.
    expect((await send("POST", "/api/two-step/set-up", { method: "email" }, done)).json()).toEqual({
      error: "method_not_allowed",
    });
    expect(
      (await send("POST", "/api/two-step/set-up", { method: "carrier pigeon" }, done)).statusCode,
    ).toBe(400);
    const started = await send("POST", "/api/two-step/set-up", { method: "authenticator" }, done);
    expect(started.statusCode).toBe(200);
    const secret = decodeBase32(started.json<{ secret: string }>().secret);
    if (secret === undefined) throw new Error("not base32");
    const confirmed = await send(
      "POST",
      "/api/two-step/set-up/confirm",
      { code: totpAt(secret, Math.floor(Date.now() / 1000)) },
      done,
    );
    expect(confirmed.statusCode).toBe(200);
    expect(confirmed.json<{ recoveryCodes: string[] }>().recoveryCodes).toHaveLength(10);
    const after = await send("GET", "/api/me", undefined, done);
    expect(after.json<{ twoStepSetUp: string[] }>().twoStepSetUp).toEqual([]);
    // Signing in again asks for the code.
    const next = await password(person);
    expect(next.body.next).toBe("code");
  });

  it("after a reset, offers it with the set-up code from the link, and takes only that code (S-390)", async () => {
    await setRule(["password", "authenticator"]);
    const waiting = await password(w.root);
    const admin = await send("POST", "/api/sign-in/password", { organizationId: w.a }, waiting);
    const adminSession = {
      cookie: cookieOf(admin) ?? "",
      csrf: admin.json<{ session: { csrfToken: string } }>().session.csrfToken,
    };
    const person = await w.member(w.a, "ResetThenAccountPerson");
    const email = await emailOf(person);
    const reset = await send("POST", `/api/people/${person}/reset-two-step`, {}, adminSession);
    expect(reset.statusCode).toBe(200);
    const link = enrolmentLinks.filter((m) => m.email === email).at(-1)?.token ?? "";
    expect(link).not.toBe("");
    const done = await password(person);
    expect(done.body.next).toBe("signed_in");
    const me = await send("GET", "/api/me", undefined, done);
    expect(me.json<{ twoStepSetUp: string[]; twoStepSetUpLinkRequired: boolean }>()).toMatchObject({
      twoStepSetUp: ["authenticator"],
      twoStepSetUpLinkRequired: true,
    });
    const status = await send("GET", "/api/two-step", undefined, done);
    expect(status.json<{ setUpLinkRequired: boolean }>().setUpLinkRequired).toBe(true);
    // Without the code, or a wrong one, refused.
    for (const body of [
      { method: "authenticator" },
      { method: "authenticator", setUpLink: "an-invented-wrong-code" },
    ]) {
      const refused = await send("POST", "/api/two-step/set-up", body, done);
      expect(refused.statusCode).toBe(403);
      expect(refused.json<{ error: string }>().error).toBe("set_up_link_required");
    }
    const started = await send(
      "POST",
      "/api/two-step/set-up",
      { method: "authenticator", setUpLink: link },
      done,
    );
    expect(started.statusCode, started.body).toBe(200);
    const secret = decodeBase32(started.json<{ secret: string }>().secret);
    if (secret === undefined) throw new Error("not base32");
    const confirmed = await send(
      "POST",
      "/api/two-step/set-up/confirm",
      { code: totpAt(secret, Math.floor(Date.now() / 1000)) },
      done,
    );
    expect(confirmed.statusCode).toBe(200);
    const after = await send("GET", "/api/me", undefined, done);
    expect(after.json<{ twoStepSetUpLinkRequired: boolean }>().twoStepSetUpLinkRequired).toBe(
      false,
    );
  });

  it("needs a signed-in session", async () => {
    const response = await send("POST", "/api/two-step/set-up", { method: "authenticator" });
    expect(response.statusCode).toBe(401);
  });
});
