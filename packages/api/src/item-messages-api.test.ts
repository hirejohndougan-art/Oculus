// Messages from the public about an item over HTTP (T-196a), for a site's
// managers: listed urgent first with the sender's details, marked and
// noted, counted on a record, deleted; a cataloger or another site's
// person gets 404, as for a missing site. Every name and address is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, newRecordId, type OrganizationId, type UserId } from "@oculus/core";
import { PUBLIC_ITEM_MESSAGE_ACTOR } from "@oculus/core/item-messages";
import type { FastifyInstance } from "fastify";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, staffApiRoutes } from "./staff-api.js";
import { fullSession, makeWorld, publishAs, type World } from "./staff-api.fixtures.js";
import { SAME_ORIGIN, TEST_ENV } from "./test-server.fixtures.js";

let w: World;
let app: FastifyInstance;
const tokens: Record<string, string> = {};
let unit = "";
let n = 0;

beforeAll(async () => {
  w = await makeWorld();
  app = await buildServer({
    env: TEST_ENV,
    routes: staffApiRoutes({ db: w.db, service: w.service, log: () => undefined }),
  });
  const make = async (name: string, user: UserId, org: OrganizationId) => {
    tokens[name] = (await fullSession(w.db, user, org)).token;
  };
  await make("manager", w.manager, w.a);
  await make("cataloger", w.cataloger, w.a);
  await make("root", w.root, w.a);
  const ctx = { organizationId: w.a, actor: `user:${w.root}`, siteId: w.a1 };
  const made = await w.service.createRecord(ctx, {
    kind: "archival_unit",
    level: "item",
    title: "Invented picnic photograph",
    templateKey: "t-unit",
    fields: { rights: { uri: "http://rightsstatements.org/vocab/InC/1.0/" } },
  });
  if (!made.ok) throw new Error(JSON.stringify(made.issues));
  unit = made.value.record.id;
  await publishAs(w, w.a, unit);
  for (const kind of ["know_more", "privacy"]) {
    n += 1;
    const sent = await w.service.receiveItemMessage(
      { organizationId: w.a, actor: PUBLIC_ITEM_MESSAGE_ACTOR },
      w.a1,
      unit,
      {
        kind,
        name: "Invented Visitor",
        email: "visitor@example.org",
        message: `Invented message ${String(n)}`,
      },
      n.toString(16).padStart(32, "0"),
    );
    if (!sent.ok) throw new Error(JSON.stringify(sent.issues));
  }
}, 120_000);

afterAll(async () => {
  await app.close();
  await w.db.close();
  await w.testDb.drop();
});

async function call(method: "GET" | "PUT" | "DELETE", url: string, as: string, body?: unknown) {
  const token = tokens[as] ?? "";
  const res = await app.inject({
    method,
    url,
    headers: {
      origin: SAME_ORIGIN.origin,
      cookie: `${OCULUS_COOKIES.session}=${token}`,
      ...(method === "GET" ? {} : { [CSRF_HEADER]: csrfTokenFor(token) ?? "" }),
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(body === undefined ? {} : { payload: JSON.stringify(body) }),
  });
  return {
    status: res.statusCode,
    json: res.body === "" ? {} : res.json<Record<string, unknown>>(),
  };
}

describe("item messages over HTTP (T-196a)", () => {
  it("lists a site's messages for its managers, urgent first, and pages them", async () => {
    const listed = await call("GET", `/api/sites/${w.a1}/item-messages`, "manager");
    expect(listed.status).toBe(200);
    const messages = listed.json.messages as { kind: string; senderEmail: string; id: string }[];
    expect(messages.map((m) => m.kind)).toEqual(["privacy", "know_more"]);
    expect(messages[0]?.senderEmail).toBe("visitor@example.org");
    const first = await call("GET", `/api/sites/${w.a1}/item-messages?limit=1`, "manager");
    const next = first.json.next as Record<string, unknown>;
    const rest = await call(
      "GET",
      `/api/sites/${w.a1}/item-messages?limit=1&before=${encodeURIComponent(JSON.stringify(next))}`,
      "manager",
    );
    expect((rest.json.messages as { kind: string }[]).map((m) => m.kind)).toEqual(["know_more"]);
    expect(
      (await call("GET", `/api/sites/${w.a1}/item-messages?before=nonsense`, "manager")).status,
    ).toBe(422);
    expect(
      (await call("GET", `/api/sites/${w.a1}/item-messages?record=${unit}&state=new`, "manager"))
        .status,
    ).toBe(200);
    const urgent = await call("GET", `/api/sites/${w.a1}/item-messages?kind=privacy`, "manager");
    expect((urgent.json.messages as { kind: string }[]).map((m) => m.kind)).toEqual(["privacy"]);
    // A cataloger, and a site out of reach, answer as no site.
    expect((await call("GET", `/api/sites/${w.a1}/item-messages`, "cataloger")).status).toBe(404);
    expect((await call("GET", `/api/sites/${w.a2}/item-messages`, "manager")).status).toBe(404);
  });

  it("marks, notes, counts and deletes one", async () => {
    const listed = await call("GET", `/api/sites/${w.a1}/item-messages`, "manager");
    const id = (listed.json.messages as { id: string }[])[1]?.id ?? "";
    const path = `/api/sites/${w.a1}/item-messages/${id}`;
    const count = await call("GET", `/api/records/${unit}/item-messages/count`, "manager");
    expect(count.json).toEqual({ all: 2, unread: 2 });
    const marked = await call("PUT", path, "manager", { state: "read", note: "Called back." });
    expect(marked.status).toBe(200);
    expect(marked.json.message).toMatchObject({ state: "read", note: "Called back." });
    expect((await call("PUT", path, "manager", { message: "changed" })).status).toBe(422);
    expect((await call("GET", path, "manager")).json.message).toMatchObject({ state: "read" });
    expect((await call("GET", `/api/records/${unit}/item-messages/count`, "manager")).json).toEqual(
      { all: 2, unread: 1 },
    );
    expect((await call("DELETE", path, "cataloger")).status).toBe(404);
    expect((await call("DELETE", path, "manager")).status).toBe(204);
    expect((await call("GET", path, "manager")).status).toBe(404);
    expect(
      (
        await call("PUT", `/api/sites/${w.a1}/item-messages/${newRecordId()}`, "root", {
          state: "read",
        })
      ).status,
    ).toBe(404);
  });

  it("lets a manager choose who else reads them (T-196c5)", async () => {
    const readers = `/api/sites/${w.a1}/item-message-readers`;
    const access = `/api/sites/${w.a1}/item-message-access`;
    expect((await call("GET", access, "manager")).json).toEqual({ read: true, manage: true });
    expect((await call("GET", access, "cataloger")).json).toEqual({ read: false, manage: false });
    const listed = await call("GET", readers, "manager");
    expect(listed.status).toBe(200);
    expect(listed.json.readers).toEqual([]);
    expect((listed.json.candidates as { userId: string }[]).map((c) => c.userId)).toContain(
      w.cataloger,
    );
    expect((await call("GET", readers, "cataloger")).status).toBe(404);
    expect((await call("PUT", `${readers}/${w.other}`, "manager")).status).toBe(422);
    const added = await call("PUT", `${readers}/${w.cataloger}`, "manager");
    expect(added.status).toBe(200);
    expect((added.json.readers as { userId: string }[]).map((r) => r.userId)).toEqual([
      w.cataloger,
    ]);
    expect((await call("GET", access, "cataloger")).json).toEqual({ read: true, manage: false });
    expect((await call("GET", `/api/sites/${w.a1}/item-messages`, "cataloger")).status).toBe(200);
    const removed = await call("DELETE", `${readers}/${w.cataloger}`, "manager");
    expect(removed.json.readers).toEqual([]);
    expect((await call("GET", `/api/sites/${w.a1}/item-messages`, "cataloger")).status).toBe(404);
  });
});
