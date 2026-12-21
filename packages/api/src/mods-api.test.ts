// Staff MODS (S-491b): a record the person may view downloaded as MODS, staff
// fields included where they cite a Dublin Core term; and a MODS file
// imported into one new draft by the template's MODS citations. Every
// record here is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  STANDARD_PRESETS,
  csrfTokenFor,
  templateFromPreset,
  type OrganizationId,
  type RecordId,
  type UserId,
} from "@oculus/core";
import { readMods } from "@oculus/core/mods";
import { insertTemplateVersion } from "@oculus/db";
import type { FastifyInstance } from "fastify";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, SITE_HEADER, staffApiRoutes } from "./staff-api.js";
import { actorOf, fullSession, makeAs, makeWorld, ok, type World } from "./staff-api.fixtures.js";
import { SAME_ORIGIN, TEST_ENV } from "./test-server.fixtures.js";

let w: World;
let app: FastifyInstance;
const tokens: Record<string, string> = {};
let ledger = "";

const NS = "http://www.loc.gov/mods/v3";
const FILE = `<?xml version="1.0" encoding="UTF-8"?>
<mods xmlns="${NS}" version="3.8">
  <titleInfo><title>Invented creek survey</title></titleInfo>
  <name><namePart>Example, Ann</namePart></name>
  <originInfo><dateIssued>1923</dateIssued></originInfo>
  <physicalDescription><internetMediaType>application/pdf</internetMediaType></physicalDescription>
  <abstract>Notes on an invented creek.</abstract>
  <tableOfContents>Part one</tableOfContents>
</mods>`;
const MODS_ITEM_PRESET = (() => {
  const found = STANDARD_PRESETS.find((p) => p.key === "mods-item");
  if (found === undefined) throw new Error("no mods-item preset");
  return found;
})();
const T = `template=${MODS_ITEM_PRESET.key}`;

beforeAll(async () => {
  w = await makeWorld();
  app = await buildServer({
    env: TEST_ENV,
    routes: staffApiRoutes({
      db: w.db,
      service: w.service,
      log: () => undefined,
      rateLimits: { import: 1000, ead: 1000 },
    }),
  });
  const make = async (name: string, user: UserId, org: OrganizationId) => {
    tokens[name] = (await fullSession(w.db, user, org)).token;
  };
  await make("cataloger", w.cataloger, w.a);
  await make("other", w.other, w.a);
  await make("stranger", w.stranger, w.b);
  ok(await insertTemplateVersion(w.db, ok(templateFromPreset(MODS_ITEM_PRESET, w.a))));
  ledger = await makeAs(w, w.a, w.a1, {
    kind: "digital_asset",
    mediaType: "application/pdf",
    title: "Invented ledger",
    templateKey: MODS_ITEM_PRESET.key,
    fields: {
      names: [{ label: "Example, Jane" }],
      abstract: "An invented ledger of an invented store.",
    },
  });
}, 120_000);

afterAll(async () => {
  await app.close();
  await w.db.close();
  await w.testDb.drop();
});

async function get(url: string, as: string, site = w.a1) {
  return app.inject({
    method: "GET",
    url,
    headers: {
      origin: SAME_ORIGIN.origin,
      cookie: `${OCULUS_COOKIES.session}=${tokens[as] ?? ""}`,
      [SITE_HEADER]: site,
    },
  });
}

async function post(path: string, as: string, payload: string | Buffer, csrf = true) {
  const token = tokens[as] ?? "";
  const res = await app.inject({
    method: "POST",
    url: path,
    headers: {
      origin: SAME_ORIGIN.origin,
      cookie: `${OCULUS_COOKIES.session}=${token}`,
      [SITE_HEADER]: w.a1,
      "content-type": "application/octet-stream",
      ...(csrf ? { [CSRF_HEADER]: csrfTokenFor(token) ?? "" } : {}),
    },
    payload,
  });
  return { status: res.statusCode, json: res.json<Record<string, unknown>>() };
}

describe("the staff MODS download", () => {
  it("downloads an unpublished record as MODS the import reads back", async () => {
    const res = await get(`/api/records/${ledger}/mods`, "cataloger");
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-disposition"]).toMatch(/^attachment/);
    const read = ok(readMods(res.body));
    expect(read.title).toBe("Invented ledger");
    expect(read.values.get("name")).toEqual(["Example, Jane"]);
    expect(read.values.get("abstract")).toEqual(["An invented ledger of an invented store."]);
  });

  it("refuses records the person can't read", async () => {
    expect((await get(`/api/records/${ledger}/mods`, "other", w.a2)).statusCode).toBe(404);
    expect((await get(`/api/records/${ledger}/mods`, "stranger", w.b1)).statusCode).toBe(404);
  });
});

describe("MODS import", () => {
  it("plans without writing: the draft and what wasn't imported", async () => {
    const r = await post(`/api/mods/plan?${T}`, "cataloger", FILE);
    expect(r.status).toBe(200);
    expect(r.json).toMatchObject({
      kind: "digital_asset",
      title: "Invented creek survey",
      mediaType: "application/pdf",
      fields: {
        names: [{ label: "Example, Ann" }],
        date_issued: "1923",
        abstract: "Notes on an invented creek.",
      },
    });
    const notices = r.json.notices as { code: string; message: string }[];
    expect(notices.some((n) => n.code === "no_field" && n.message.includes("Part one"))).toBe(true);
  });

  it("imports one new draft on the working site", async () => {
    const r = await post(`/api/mods?${T}`, "cataloger", FILE);
    expect(r.status).toBe(201);
    const id = r.json.recordId as RecordId;
    const read = ok(
      await w.service.readRecord({ organizationId: w.a, actor: actorOf(w.root) }, id),
    );
    expect(read.state).toBe("draft");
    expect(read.record.title).toBe("Invented creek survey");
    expect(read.record.siteId).toBe(w.a1);
  });

  it("refuses hostile and wrong files, wrong kinds, no CSRF and people who may not make records", async () => {
    const xxe = `<?xml version="1.0"?><!DOCTYPE mods [<!ENTITY x SYSTEM "file:///etc/passwd">]><mods xmlns="${NS}">&x;</mods>`;
    expect((await post(`/api/mods/plan?${T}`, "cataloger", xxe)).status).toBe(422);
    expect((await post(`/api/mods/plan?${T}`, "cataloger", "<ead/>")).status).toBe(422);
    expect((await post(`/api/mods/plan?${T}&kind=object`, "cataloger", FILE)).status).toBe(422);
    expect((await post(`/api/mods/plan?${T}&kind=nope`, "cataloger", FILE)).status).toBe(400);
    expect((await post("/api/mods/plan?template=../x", "cataloger", FILE)).status).toBe(400);
    expect(
      (
        await post(
          `/api/mods/plan?${T}`,
          "cataloger",
          FILE.replace(/<titleInfo>.*<\/titleInfo>/, ""),
        )
      ).status,
    ).toBe(422);
    expect((await post(`/api/mods?${T}`, "cataloger", FILE, false)).status).toBe(403);
    expect(
      (await post(`/api/mods/plan?${T}`, "cataloger", Buffer.alloc(5 * 1024 * 1024 + 10, 32)))
        .status,
    ).toBe(413);
    expect((await post(`/api/mods?${T}`, "stranger", FILE)).status).not.toBe(201);
  });
});
