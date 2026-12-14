// Moving from emailed codes to an authenticator app over HTTP (T-104d,
// D-220): `GET /api/two-step` and `/api/me` say whether the rule offers or
// requires it; `POST /api/two-step/move` needs a recent password and code
// and gives the new secret once; `POST /api/two-step/move/confirm` takes a
// code from the app and gives new recovery codes once, ending the other
// sessions; the sign-in reply says when one last emailed code leads to the
// move; someone with an authenticator is refused; CSRF and a session are
// required; nothing secret reaches a log. Every person and address is
// invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { decodeBase32, hotp, type UserId } from "@oculus/core";
import {
  readSystemSettings,
  sql,
  writeSystemSettings,
  type EmailCodeMessage,
  type TwoStepChangedMessage,
} from "@oculus/db";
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
let server: FastifyInstance;
const logged: ApiLogRecord[] = [];
const sent: EmailCodeMessage[] = [];
const notices: TwoStepChangedMessage[] = [];
let nextAddress = 0;

function address(): string {
  nextAddress += 1;
  return `198.51.100.${String(1 + (nextAddress % 250))}`;
}

interface Call {
  readonly cookie?: string;
  readonly csrf?: string;
}

function send(
  method: "POST" | "GET",
  path: string,
  body: unknown,
  call: Call = {},
): Promise<LightMyRequestResponse> {
  const headers: Record<string, string> = { origin: SAME_ORIGIN.origin };
  if (method === "POST") headers["content-type"] = "application/json";
  if (call.cookie !== undefined) headers.cookie = `${OCULUS_COOKIES.session}=${call.cookie}`;
  if (call.csrf !== undefined) headers[CSRF_HEADER] = call.csrf;
  return server.inject({
    method,
    url: path,
    headers,
    ...(method === "POST" ? { payload: JSON.stringify(body) } : {}),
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

async function password(userId: UserId) {
  const response = await send("POST", "/api/sign-in", {
    email: await emailOf(userId),
    password: TEST_PASSWORD,
  });
  expect(response.statusCode).toBe(200);
  const cookie = cookieOf(response);
  if (cookie === undefined) throw new Error("no cookie");
  const body = response.json<{ csrfToken: string; moveToAuthenticator: boolean }>();
  return { cookie, csrf: body.csrfToken, body };
}

function lastCode(): string {
  const code = sent.at(-1)?.code;
  if (code === undefined) throw new Error("nothing sent");
  return code;
}

function fullOf(response: LightMyRequestResponse): Call {
  expect(response.statusCode).toBe(200);
  return {
    cookie: cookieOf(response) ?? "",
    csrf: response.json<{ session: { csrfToken: string } }>().session.csrfToken,
  };
}

/** Sets up by email through the routes; the full session. */
async function setUpByEmail(userId: UserId): Promise<Call> {
  const waiting = await password(userId);
  expect((await send("POST", "/api/sign-in/set-up", { method: "email" }, waiting)).statusCode).toBe(
    200,
  );
  return fullOf(await send("POST", "/api/sign-in/set-up/confirm", { code: lastCode() }, waiting));
}

async function setRule(rule: unknown): Promise<void> {
  const current = await readSystemSettings(w.db);
  if (!current.ok) throw new Error("no settings");
  const done = await writeSystemSettings(
    w.db,
    { ...current.value.settings, secondStepMethods: rule },
    current.value.version,
    w.root,
  );
  if (!done.ok) throw new Error(JSON.stringify(done.issues));
}

async function stepNow(): Promise<bigint> {
  const rows = await w.db.rows<{ s: string }>(sql`SELECT public.totp_step_now()::text AS s`);
  return BigInt(rows[0]?.s ?? "0");
}

beforeAll(async () => {
  w = await makeWorld();
  server = await buildServer({
    env: TEST_ENV,
    routes: [
      ...staffApiRoutes({
        db: w.db,
        service: w.service,
        log: () => undefined,
        mailAvailable: true,
      }),
      ...signInRoutes({
        db: w.db,
        keys,
        service: w.service,
        deliverReset: () => Promise.resolve(),
        deliverTwoStepChanged: (message) => {
          notices.push(message);
          return Promise.resolve();
        },
        deliverTwoStepCode: (message) => {
          sent.push(message);
          return Promise.resolve();
        },
        mailAvailable: true,
        log: (record) => logged.push(record),
      }),
    ],
  });
}, 120_000);

afterAll(async () => {
  await server.close();
  await w.db.close();
  await w.testDb.drop();
});

describe("moving to an authenticator over HTTP", () => {
  it("offers the move, sets up the app beside the emailed codes and swaps them on its code", async () => {
    const person = await w.member(w.a, "MovingPerson");
    const full = await setUpByEmail(person);
    const status = await send("GET", "/api/two-step", undefined, full);
    expect(status.statusCode).toBe(200);
    expect(status.json()).toEqual({
      method: "email",
      enrolledAt: expect.any(String) as unknown,
      recoveryCodesLeft: 10,
      move: "offered",
      // S-318: nothing to set up from the account for someone with a set-up.
      setUp: [],
      // S-390: so no set-up code from a reset's link is asked for either.
      setUpLinkRequired: false,
    });
    expect((await send("GET", "/api/me", undefined, full)).json()).toMatchObject({
      twoStepMove: "offered",
    });
    // A second session, signed in by email.
    const waiting = await password(person);
    expect(waiting.body.moveToAuthenticator).toBe(false);
    expect((await send("POST", "/api/sign-in/send-code", {}, waiting)).statusCode).toBe(200);
    const second = fullOf(await send("POST", "/api/sign-in/code", { code: lastCode() }, waiting));

    // CSRF and a session first.
    expect(
      (await send("POST", "/api/two-step/move", {}, { cookie: full.cookie ?? "" })).statusCode,
    ).toBe(403);
    expect((await send("POST", "/api/two-step/move", {}, {})).statusCode).toBe(401);
    expect((await send("POST", "/api/two-step/move", { extra: "x" }, full)).statusCode).toBe(400);

    const started = await send("POST", "/api/two-step/move", {}, full);
    expect(started.statusCode).toBe(200);
    const { secret, otpauthUri } = started.json<{ secret: string; otpauthUri: string }>();
    expect(otpauthUri).toMatch(/^otpauth:\/\/totp\//);
    const bytes = decodeBase32(secret);
    if (bytes === undefined) throw new Error("not base32");
    // Until confirmed, emailed codes still work.
    expect((await send("GET", "/api/two-step", undefined, full)).json()).toMatchObject({
      method: "email",
    });
    const code = hotp(bytes, await stepNow());
    const wrong = code === "000000" ? "000001" : "000000";
    // The review's attack: the session and the new app, without the
    // person's current emailed code.
    const cookieOnly = await send("POST", "/api/two-step/move/confirm", { code }, full);
    expect(cookieOnly.statusCode).toBe(400);
    // The move's emailed code, only for the session that started it.
    const elsewhereCode = await send(
      "POST",
      "/api/two-step/send-code",
      { purpose: "move" },
      second,
    );
    expect(elsewhereCode.statusCode).toBe(409);
    expect(elsewhereCode.json()).toEqual({ error: "move_not_started" });
    const asked = await send("POST", "/api/two-step/send-code", { purpose: "move" }, full);
    expect(asked.statusCode).toBe(200);
    expect(sent.at(-1)?.purpose).toBe("move");
    const emailCode = lastCode();
    const otherDigits = emailCode === "000000" ? "000001" : "000000";
    const wrongEmail = await send(
      "POST",
      "/api/two-step/move/confirm",
      { code, emailCode: otherDigits },
      full,
    );
    expect(wrongEmail.statusCode).toBe(422);
    expect(wrongEmail.json()).toEqual({ error: "invalid_code" });
    const refused = await send(
      "POST",
      "/api/two-step/move/confirm",
      { code: wrong, emailCode },
      full,
    );
    expect(refused.statusCode).toBe(422);
    expect(refused.json()).toEqual({ error: "invalid_code" });
    // Only the session that started it confirms it.
    const elsewhere = await send("POST", "/api/two-step/move/confirm", { code, emailCode }, second);
    expect(elsewhere.statusCode).toBe(409);
    expect(elsewhere.json()).toEqual({ error: "move_not_started" });
    expect(notices).toHaveLength(0);

    const done = await send("POST", "/api/two-step/move/confirm", { code, emailCode }, full);
    expect(done.statusCode).toBe(200);
    const reply = done.json<{ recoveryCodes: string[]; ended: number }>();
    expect(reply.recoveryCodes).toHaveLength(10);
    expect(reply.ended).toBeGreaterThanOrEqual(1);
    expect((await send("GET", "/api/two-step", undefined, full)).json()).toEqual({
      method: "authenticator",
      enrolledAt: expect.any(String) as unknown,
      recoveryCodesLeft: 10,
      move: null,
      setUp: [],
      setUpLinkRequired: false,
    });
    // The other session ended; this one goes on.
    expect((await send("GET", "/api/me", undefined, second)).statusCode).toBe(401);
    expect((await send("GET", "/api/me", undefined, full)).json()).toMatchObject({
      twoStepMove: null,
    });
    // No move back, and no more emailed codes.
    const again = await send("POST", "/api/two-step/move", {}, full);
    expect(again.statusCode).toBe(409);
    expect(again.json()).toEqual({ error: "not_by_email" });
    const next = await password(person);
    expect(next.body).toMatchObject({ method: "authenticator" });
    expect((await send("POST", "/api/sign-in/send-code", {}, next)).statusCode).toBe(409);
    // The person is told, without any code.
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(notices).toEqual([
      { email: await emailOf(person), changedAt: expect.any(String) as unknown },
    ]);
    // Secrets and codes never reach a log.
    const log = JSON.stringify(logged);
    expect(log).not.toContain(secret);
    for (const c of reply.recoveryCodes) expect(log).not.toContain(c);
  });

  it("asks for the password and a code again after 10 minutes", async () => {
    const person = await w.member(w.a, "StaleMover");
    const full = await setUpByEmail(person);
    // The session's password and code 11 minutes ago (the owner, guards off
    // inside this transaction only).
    await w.db.transaction(async (q) => {
      await q.execute(sql`ALTER TABLE public.sessions DISABLE TRIGGER sessions_check_change`);
      await q.execute(sql`ALTER TABLE public.sessions DISABLE TRIGGER zzzz_sessions_keep_identity`);
      await q.execute(sql`UPDATE public.sessions SET
          password_at = password_at - interval '11 minutes',
          signed_in_at = signed_in_at - interval '11 minutes',
          created_at = created_at - interval '11 minutes',
          rotated_at = rotated_at - interval '11 minutes',
          second_step_at = second_step_at - interval '11 minutes',
          expires_at = expires_at - interval '11 minutes'
        WHERE user_id = ${person}::uuid`);
      await q.execute(sql`ALTER TABLE public.sessions ENABLE ALWAYS TRIGGER sessions_check_change`);
      await q.execute(
        sql`ALTER TABLE public.sessions ENABLE ALWAYS TRIGGER zzzz_sessions_keep_identity`,
      );
    });
    const refused = await send("POST", "/api/two-step/move", {}, full);
    expect(refused.statusCode).toBe(403);
    expect(refused.json()).toEqual({ error: "reauthentication_required" });
    expect(
      (await send("POST", "/api/two-step/send-code", { purpose: "reauth" }, full)).statusCode,
    ).toBe(200);
    const again = await send(
      "POST",
      "/api/reauthenticate",
      { password: TEST_PASSWORD, code: lastCode() },
      full,
    );
    const fresh = fullOf(again);
    expect((await send("POST", "/api/two-step/move", {}, fresh)).statusCode).toBe(200);
  });

  it("under authenticator only: one last emailed code, then the move is required", async () => {
    const person = await w.member(w.a, "RequiredMover");
    await setUpByEmail(person);
    try {
      await setRule("authenticator");
      const waiting = await password(person);
      expect(waiting.body).toMatchObject({ method: "email", moveToAuthenticator: true });
      expect((await send("POST", "/api/sign-in/send-code", {}, waiting)).statusCode).toBe(200);
      const full = fullOf(await send("POST", "/api/sign-in/code", { code: lastCode() }, waiting));
      expect((await send("GET", "/api/me", undefined, full)).json()).toMatchObject({
        twoStepMove: "required",
      });
      expect((await send("POST", "/api/two-step/move", {}, full)).statusCode).toBe(200);
    } finally {
      await setRule("either");
    }
  });

  it("refuses someone with an authenticator", async () => {
    const person = await w.member(w.a, "AppMover");
    const factor = await giveTestFactor(w.db, keys, person, 3);
    const waiting = await password(person);
    expect(waiting.body.moveToAuthenticator).toBe(false);
    const full = fullOf(
      await send("POST", "/api/sign-in/code", { recoveryCode: factor.codes[0] }, waiting),
    );
    expect((await send("GET", "/api/two-step", undefined, full)).json()).toMatchObject({
      method: "authenticator",
      move: null,
    });
    const refused = await send("POST", "/api/two-step/move", {}, full);
    expect(refused.statusCode).toBe(409);
    expect(refused.json()).toEqual({ error: "not_by_email" });
    const confirm = await send(
      "POST",
      "/api/two-step/move/confirm",
      { code: "123456", recoveryCode: factor.codes[1] },
      full,
    );
    expect(confirm.statusCode).toBe(409);
    expect(confirm.json()).toEqual({ error: "move_not_started" });
  });

  it("under authenticator only, refuses every staff request until the move; System settings stays open to a system manager (S-167)", async () => {
    const blocked = (r: LightMyRequestResponse): boolean =>
      r.statusCode === 403 && r.json<{ error?: string }>().error === "two_step_move_required";
    const person = await w.member(w.a, "BlockedMover");
    const before = await setUpByEmail(person);
    expect(blocked(await send("GET", "/api/templates", undefined, before))).toBe(false);
    const rootWaiting = await password(w.root);
    const rootSetUp = await send("POST", "/api/sign-in/set-up", { method: "email" }, rootWaiting);
    expect(rootSetUp.statusCode).toBe(200);
    // The system manager is in both organizations: they choose one.
    const root = fullOf(
      await send(
        "POST",
        "/api/sign-in/set-up/confirm",
        { code: lastCode(), organizationId: w.a },
        rootWaiting,
      ),
    );
    try {
      await setRule("authenticator");
      // Each signs in by one last emailed code.
      const signIn = async (userId: UserId): Promise<Call> => {
        const waiting = await password(userId);
        expect((await send("POST", "/api/sign-in/send-code", {}, waiting)).statusCode).toBe(200);
        return fullOf(
          await send(
            "POST",
            "/api/sign-in/code",
            { code: lastCode(), ...(userId === w.root ? { organizationId: w.a } : {}) },
            waiting,
          ),
        );
      };
      const full = await signIn(person);
      for (const path of ["/api/templates", "/api/identifier-types", "/api/system-settings"]) {
        const refused = await send("GET", path, undefined, full);
        expect([path, refused.statusCode, refused.json()]).toEqual([
          path,
          403,
          { error: "two_step_move_required" },
        ]);
      }
      // A session from before the rule changed is refused too.
      expect(blocked(await send("GET", "/api/templates", undefined, before))).toBe(true);
      // The sign-in routes stay open: who they are, the move, signing out.
      expect((await send("GET", "/api/me", undefined, full)).statusCode).toBe(200);
      expect((await send("GET", "/api/two-step", undefined, full)).statusCode).toBe(200);
      expect((await send("GET", "/api/session", undefined, full)).statusCode).toBe(200);
      // The system manager on email reaches System settings only, so they
      // can widen the rule again.
      const manager = await signIn(w.root);
      expect((await send("GET", "/api/system-settings", undefined, manager)).statusCode).toBe(200);
      expect(blocked(await send("GET", "/api/templates", undefined, manager))).toBe(true);
      expect(root.cookie).toBeDefined();
    } finally {
      await setRule("either");
    }
    // Once the rule allows emailed codes again, they work as before.
    expect(blocked(await send("GET", "/api/templates", undefined, before))).toBe(false);
  });
});

describe("a rule with no authenticator (S-309)", () => {
  it("never tells someone on emailed codes they are moving to an app it doesn't allow", async () => {
    const person = await w.member(w.a, "PasswordRulePerson");
    await setUpByEmail(person);
    try {
      // S-366: emailed codes unticked beside Password only, so their password
      // alone signs them in, and nobody is told to move anywhere.
      await setRule(["password"]);
      const waiting = await password(person);
      expect(waiting.body).toMatchObject({ next: "signed_in" });
      expect(waiting.body.moveToAuthenticator).not.toBe(true);
      await setRule(["password", "authenticator"]);
      expect((await password(person)).body).toMatchObject({ next: "signed_in" });
      // Without the password alone, the move to the app the rule allows.
      await setRule(["authenticator"]);
      expect((await password(person)).body.moveToAuthenticator).toBe(true);
    } finally {
      await setRule("either");
    }
  });
});
