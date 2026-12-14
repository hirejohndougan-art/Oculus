// "Lost your code?" over HTTP (S-422, D-414): the code screen offers it
// only with real mail; asking always answers the same; the link goes to the
// account's own address; opening it in the waiting sign-in starts the set-up
// over with the link's token as the set-up code; a wrong, reused or another
// person's link is one answer; the token never reaches a reply or a log.
// Every person and address is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { UserId } from "@oculus/core";
import { sql, type LostCodeLinkMessage, type LostCodeResetMessage } from "@oculus/db";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { TEST_PASSWORD } from "../../service/src/people.fixtures.js";
import { giveTestFactor, testKeyring } from "../../db/src/second-factor.fixtures.js";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { signInRoutes } from "./sign-in-api.js";
import { CSRF_HEADER, type ApiLogRecord } from "./staff-api.js";
import { makeWorld, type World } from "./staff-api.fixtures.js";
import { SAME_ORIGIN, TEST_ENV } from "./test-server.fixtures.js";

const keys = testKeyring();
let w: World;
let mailing: FastifyInstance;
let noMail: FastifyInstance;
const logged: ApiLogRecord[] = [];
const links: LostCodeLinkMessage[] = [];
const notices: LostCodeResetMessage[] = [];
let nextAddress = 0;

function address(): string {
  nextAddress += 1;
  return `198.51.100.${String(1 + (nextAddress % 250))}`;
}

interface Call {
  readonly cookie?: string;
  readonly csrf?: string;
  readonly server?: FastifyInstance;
}

function send(path: string, body: unknown, call: Call = {}): Promise<LightMyRequestResponse> {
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

/** The password step; the waiting session's cookie, CSRF token and reply. */
async function password(userId: UserId, server = mailing) {
  const response = await send(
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
    lostCode: boolean;
    setUpLinkRequired: boolean;
  }>();
  return { cookie, csrf: body.csrfToken, body, server };
}

async function personWithApp(name: string): Promise<UserId> {
  const userId = await w.member(w.a, name);
  await giveTestFactor(w.db, keys, userId, 3);
  return userId;
}

beforeAll(async () => {
  w = await makeWorld();
  const routes = (mail: boolean) =>
    signInRoutes({
      db: w.db,
      keys,
      service: w.service,
      deliverReset: () => Promise.resolve(),
      deliverTwoStepCode: () => Promise.resolve(),
      deliverLostCodeLink: (message) => {
        links.push(message);
        return Promise.resolve();
      },
      deliverLostCodeReset: (message) => {
        notices.push(message);
        return Promise.resolve();
      },
      mailAvailable: mail,
      log: (record) => logged.push(record),
    });
  mailing = await buildServer({ env: TEST_ENV, routes: routes(true) });
  noMail = await buildServer({ env: TEST_ENV, routes: routes(false) });
}, 120_000);

afterAll(async () => {
  await mailing.close();
  await noMail.close();
  await w.db.close();
  await w.testDb.drop();
});

describe("lost code over HTTP", () => {
  it("is offered on the code screen only with real mail", async () => {
    const person = await personWithApp("LostOffer");
    expect((await password(person)).body).toMatchObject({ next: "code", lostCode: true });
    const without = await password(person, noMail);
    expect(without.body).toMatchObject({ next: "code", lostCode: false });
    const refused = await send("/api/sign-in/lost-code", {}, without);
    expect(refused.statusCode).toBe(409);
    expect(refused.json()).toEqual({ error: "method_not_allowed" });
    // Someone with no set-up isn't offered it.
    const fresh = await w.member(w.a, "LostFresh");
    expect((await password(fresh)).body).toMatchObject({ next: "set_up", lostCode: false });
  });

  it("asks, opens the link, sets up again with it; the token never in a reply or a log", async () => {
    const person = await personWithApp("LostWhole");
    const waiting = await password(person);
    links.length = 0;
    notices.length = 0;
    const asked = await send("/api/sign-in/lost-code", {}, waiting);
    expect(asked.statusCode).toBe(200);
    expect(asked.json()).toEqual({ asked: true });
    expect(links).toHaveLength(1);
    expect(links[0]?.email).toBe(await emailOf(person));
    const token = links[0]?.token ?? "";
    // At once again: the same answer, nothing sent.
    const again = await send("/api/sign-in/lost-code", {}, waiting);
    expect(again.json()).toEqual({ asked: true });
    expect(links).toHaveLength(1);

    // Another person's waiting sign-in can't use it.
    const stranger = await password(await personWithApp("LostStranger"));
    const wrong = await send("/api/sign-in/lost-code/use", { link: token }, stranger);
    expect(wrong.statusCode).toBe(403);
    expect(wrong.json()).toEqual({ error: "link_not_valid" });
    // Nor no session at all.
    expect((await send("/api/sign-in/lost-code/use", { link: token })).statusCode).toBe(401);

    const used = await send("/api/sign-in/lost-code/use", { link: token }, waiting);
    expect(used.statusCode).toBe(200);
    expect(used.json()).toEqual({ setUpBy: expect.any(String) as unknown });
    expect(notices.map((n) => n.to)).toEqual(["person", "system_admin"]);
    // Used once.
    const reused = await send("/api/sign-in/lost-code/use", { link: token }, waiting);
    expect(reused.json()).toEqual({ error: "link_not_valid" });

    // Now the set-up, which needs the link's token.
    const pending = await mailing.inject({
      method: "GET",
      url: "/api/sign-in/pending",
      headers: { cookie: `${OCULUS_COOKIES.session}=${waiting.cookie}` },
      remoteAddress: address(),
    });
    expect(pending.json()).toMatchObject({ next: "set_up", setUpLinkRequired: true });
    const without = await send("/api/sign-in/set-up", {}, waiting);
    expect(without.json()).toEqual({ error: "set_up_link_required" });
    const started = await send("/api/sign-in/set-up", { setUpLink: token }, waiting);
    expect(started.statusCode).toBe(200);
    expect(started.json()).toHaveProperty("secret");

    for (const response of [asked, again, used, reused, started]) {
      expect(response.body).not.toContain(token);
    }
    expect(JSON.stringify(logged)).not.toContain(token);
  });

  it("refuses a malformed body", async () => {
    const waiting = await password(await personWithApp("LostBody"));
    expect((await send("/api/sign-in/lost-code/use", {}, waiting)).statusCode).toBe(400);
    expect(
      (await send("/api/sign-in/lost-code/use", { link: "not a token" }, waiting)).json(),
    ).toEqual({ error: "link_not_valid" });
  });
});
