// The staff EAC-CPF export (T-136c1, D-302): an agent the person may read, as
// EAC-CPF 2.0 or 1.x, as a download, naming related agents only when the
// person sees them on the working site. Every person here is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  ISAAR_CPF_AGENT_PRESET,
  readEacCpf,
  templateFromPreset,
  type OrganizationId,
  type UserId,
} from "@oculus/core";
import { insertTemplateVersion } from "@oculus/db";
import type { FastifyInstance } from "fastify";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { SITE_HEADER, staffApiRoutes } from "./staff-api.js";
import { fullSession, makeAs, makeWorld, ok, type World } from "./staff-api.fixtures.js";
import { SAME_ORIGIN, TEST_ENV } from "./test-server.fixtures.js";

let w: World;
let app: FastifyInstance;
const tokens: Record<string, string> = {};
let jane = "";
let ann = "";
let secret = "";
let lantern = "";

beforeAll(async () => {
  w = await makeWorld();
  app = await buildServer({
    env: TEST_ENV,
    routes: staffApiRoutes({ db: w.db, service: w.service, log: () => undefined }),
  });
  const make = async (name: string, user: UserId, org: OrganizationId) => {
    tokens[name] = (await fullSession(w.db, user, org)).token;
  };
  await make("cataloger", w.cataloger, w.a);
  await make("other", w.other, w.a);
  await make("stranger", w.stranger, w.b);
  ok(await insertTemplateVersion(w.db, ok(templateFromPreset(ISAAR_CPF_AGENT_PRESET, w.a))));
  const agent = (title: string, fields: Record<string, unknown> = {}) => ({
    kind: "agent",
    agentType: "person",
    title,
    templateKey: ISAAR_CPF_AGENT_PRESET.key,
    fields: { dates_of_existence: "1880/1950", ...fields },
  });
  ann = await makeAs(w, w.a, w.a1, agent("Example, Ann"));
  secret = await makeAs(w, w.a, w.a2, agent("Invented site-two spouse"));
  jane = await makeAs(
    w,
    w.a,
    w.a1,
    agent("Example, Jane, 1880-1950", {
      history: "Taught at an invented school.",
      sources: "Invented informant notes",
      children: [{ recordId: ann, label: "Ann" }],
      spouses: [{ recordId: secret, label: "Private label" }],
    }),
  );
  lantern = await makeAs(w, w.a, w.a1, {
    kind: "object",
    title: "Invented lantern",
    templateKey: "t-object",
    fields: { note: "Tin." },
  });
}, 120_000);

afterAll(async () => {
  await app.close();
  await w.db.close();
  await w.testDb.drop();
});

async function get(url: string, as: string, site = w.a1) {
  const res = await app.inject({
    method: "GET",
    url,
    headers: {
      origin: SAME_ORIGIN.origin,
      cookie: `${OCULUS_COOKIES.session}=${tokens[as] ?? ""}`,
      [SITE_HEADER]: site,
    },
  });
  return res;
}

describe("the staff EAC-CPF export", () => {
  it("downloads an agent as EAC-CPF 2.0, staff fields included, related agents seen here only", async () => {
    const res = await get(`/api/records/${jane}/eac-cpf`, "cataloger");
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-disposition"]).toMatch(/^attachment/);
    const read = ok(readEacCpf(res.body));
    expect(read.version).toBe("2");
    expect(read.record).toMatchObject({
      entityType: "person",
      authorizedName: "Example, Jane, 1880-1950",
      existDates: "1880/1950",
      history: "Taught at an invented school.",
      sources: ["Invented informant notes"],
      relations: [{ name: "Example, Ann", field: "children" }],
    });
    expect(res.body).not.toMatch(/site-two|Private label/);
  });

  it("writes EAC-CPF 1.x when asked, and refuses other versions", async () => {
    const res = await get(`/api/records/${jane}/eac-cpf?version=1`, "cataloger");
    expect(ok(readEacCpf(res.body)).version).toBe("1");
    expect((await get(`/api/records/${jane}/eac-cpf?version=3`, "cataloger")).statusCode).toBe(400);
  });

  it("refuses a record that isn't an agent, and agents the person can't read", async () => {
    expect((await get(`/api/records/${lantern}/eac-cpf`, "cataloger")).statusCode).toBe(422);
    expect((await get(`/api/records/${jane}/eac-cpf`, "other", w.a2)).statusCode).toBe(404);
    expect((await get(`/api/records/${jane}/eac-cpf`, "stranger", w.b1)).statusCode).toBe(404);
  });
});
