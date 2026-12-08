// Screens per role (T-155e, D-318) over the staff API: a record's read
// names the simpler form its template has for the person's roles at the
// record's site; nobody else gets one; and a screen is no permission, so a
// cataloger using one still saves a field it hides. Harness as the
// duplicate test's. Every person, place and record here is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor } from "@oculus/core";
import { insertTemplateVersion } from "@oculus/db";
import { createService } from "@oculus/service";
import type { FastifyInstance } from "fastify";
import { grant } from "../../service/src/people.fixtures.js";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, staffApiRoutes } from "./staff-api.js";
import {
  OBJECT_FIELDS,
  actorOf,
  field,
  fullSession,
  makeWorld,
  ok,
  type World,
} from "./staff-api.fixtures.js";

const ORIGIN = "http://localhost";

let w: World;
let app: FastifyInstance;
const tokens: Record<string, string> = {};
const ids: Record<string, string> = {};
const at = (name: string): string => {
  const value = ids[name];
  if (value === undefined) throw new Error(`${name} isn't made yet`);
  return value;
};

interface Reply {
  status: number;
  headers: Record<string, unknown>;
  json: Record<string, unknown>;
}

async function send(
  path: string,
  s: {
    as?: string;
    method?: "GET" | "POST" | "PUT";
    body?: unknown;
    csrf?: boolean;
    headers?: Record<string, string>;
  } = {},
): Promise<Reply> {
  const method = s.method ?? "GET";
  const token = s.as === undefined ? undefined : tokens[s.as];
  const headers: Record<string, string> = { origin: ORIGIN, host: "localhost", ...s.headers };
  if (token !== undefined) headers.cookie = `${OCULUS_COOKIES.session}=${token}`;
  if ((s.csrf ?? method !== "GET") && token !== undefined) {
    headers[CSRF_HEADER] = csrfTokenFor(token) ?? "";
  }
  const r = await app.inject({
    method,
    url: path,
    headers,
    ...(s.body === undefined ? {} : { payload: s.body as Record<string, unknown> }),
  });
  let json: Record<string, unknown> = {};
  try {
    json = r.json<Record<string, unknown>>();
  } catch {
    // An empty reply.
  }
  return { status: r.statusCode, headers: r.headers, json };
}

const SCREEN = {
  key: "cataloging",
  label: "Quick cataloging",
  roles: ["cataloger", "volunteer"],
  fields: ["note", "rights"],
};

beforeAll(async () => {
  w = await makeWorld();
  const service = createService(w.db);
  app = await buildServer({
    env: { OCULUS_ORIGINS: ORIGIN },
    logger: false,
    routes: staffApiRoutes({
      db: w.db,
      service,
      log: () => undefined,
      rateLimits: { write: 10_000, read: 10_000 },
    }),
  });
  for (const [name, user] of [
    ["root", w.root],
    ["cataloger", w.cataloger],
    ["manager", w.manager],
    ["reader", w.reader],
  ] as const) {
    tokens[name] = (await fullSession(w.db, user, w.a)).token;
  }
  ok(
    await insertTemplateVersion(w.db, {
      key: "t-screened",
      organizationId: w.a,
      label: "Screened object",
      appliesTo: ["object"],
      fields: OBJECT_FIELDS,
      screens: [SCREEN],
    }),
  );
  const made = ok(
    await w.service.createRecord(
      { organizationId: w.a, actor: actorOf(w.root), siteId: w.a1 },
      {
        kind: "object",
        title: "Invented screened lantern",
        templateKey: "t-screened",
        fields: {
          rights: { uri: "http://rightsstatements.org/vocab/InC/1.0/" },
          note: "Tin.",
          secret: "Back room.",
        },
      },
    ),
  );
  ids.lantern = made.record.id;
}, 120_000);

afterAll(async () => {
  await app.close();
  await w.db.close();
  await w.testDb.drop();
});

describe("screens per role (T-155e)", () => {
  it("names the screen for a cataloger at the record's site", async () => {
    const read = await send(`/api/records/${at("lantern")}`, {
      as: "cataloger",
      headers: { "x-oculus-site": w.a1 },
    });
    expect(read.status, JSON.stringify(read.json)).toBe(200);
    expect(read.json.screen).toEqual({
      key: "cataloging",
      label: "Quick cataloging",
      fields: ["note", "rights"],
    });
  });

  it("gives the full form to a site manager, a system manager and a reader", async () => {
    for (const who of ["manager", "root", "reader"]) {
      const read = await send(`/api/records/${at("lantern")}`, {
        as: who,
        headers: { "x-oculus-site": w.a1 },
      });
      expect(read.status, who).toBe(200);
      expect(read.json.screen, who).toBeUndefined();
    }
  });

  it("is no permission: a cataloger still changes a field the screen hides", async () => {
    const read = await send(`/api/records/${at("lantern")}`, {
      as: "cataloger",
      headers: { "x-oculus-site": w.a1 },
    });
    const record = read.json.record as { fields: Record<string, unknown> };
    const saved = await send(`/api/records/${at("lantern")}`, {
      as: "cataloger",
      method: "PUT",
      body: { record: { ...record, fields: { ...record.fields, secret: "Front room." } } },
      headers: { "x-oculus-site": w.a1, "if-match": String(read.headers.etag) },
    });
    expect(saved.status, JSON.stringify(saved.json)).toBe(200);
    expect((saved.json.record as { fields: Record<string, unknown> }).fields.secret).toBe(
      "Front room.",
    );
  });

  it("refuses a screen that hides a required field, over the API", async () => {
    const saved = await send("/api/templates/t-screened", {
      as: "root",
      method: "PUT",
      body: {
        template: {
          key: "t-screened",
          label: "Screened object",
          appliesTo: ["object"],
          fields: [...OBJECT_FIELDS, field("must", "text", { required: true })],
          screens: [SCREEN],
        },
      },
      headers: { "x-oculus-site": w.a1, "if-match": '"v1"' },
    });
    expect(saved.status).toBe(422);
    expect(JSON.stringify(saved.json)).toContain("missing_required");
  });

  it("counts only roles on the record's site: a role elsewhere never changes the screen", async () => {
    // The cataloger also reviews on the second site; the screen lists only cataloger.
    await grant(w.service, w.root, w.a, { userId: w.cataloger, role: "reviewer", siteId: w.a2 });
    const read = await send(`/api/records/${at("lantern")}`, {
      as: "cataloger",
      headers: { "x-oculus-site": w.a1 },
    });
    expect(read.status).toBe(200);
    expect((read.json.screen as { key: string } | undefined)?.key).toBe("cataloging");
    const site = await send("/api/working-site", {
      as: "cataloger",
      headers: { "x-oculus-site": w.a1 },
    });
    expect(site.json.roles).toEqual(["cataloger"]);
  });
});
