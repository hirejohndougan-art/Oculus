// A template saved while published records use it (review run F17): the
// records stay on the public sites when a mapped field goes or becomes
// staff-only (S-1660); a kind records still use can't be left out (S-1663);
// and with more published records than can be listed the change is confirmed
// by their number (S-1662). Every person and record is invented.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { csrfTokenFor, type RecordId } from "@oculus/core";
import type { FastifyInstance } from "fastify";
import { insertTemplateVersion, readPublicRecord } from "@oculus/db";
import { createService } from "@oculus/service";
import { addStarterLinks } from "../../service/src/omeka-details.js";
import { actorOf } from "../../service/src/people.fixtures.js";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, staffApiRoutes } from "./staff-api.js";
import {
  INC,
  OBJECT_FIELDS,
  field,
  fullSession,
  makeAs,
  makeWorld,
  publishAs,
  type World,
} from "./staff-api.fixtures.js";
import { SAME_ORIGIN, TEST_ENV } from "./test-server.fixtures.js";

let w: World;
/** The routes over a service that lists one published record at most. */
let small: FastifyInstance;
let app: FastifyInstance;
let token = "";
let key = "";
let made = 0;

const ctx = () => ({ organizationId: w.a, actor: actorOf(w.root) });
const RIGHTS = { field: "rights", term: "rights" };
const NOTE = { field: "note", term: "description" };

beforeAll(async () => {
  w = await makeWorld();
  const over = (service: World["service"]) =>
    buildServer({
      env: TEST_ENV,
      routes: staffApiRoutes({ db: w.db, service, log: () => undefined }),
    });
  app = await over(w.service);
  small = await over(createService(w.db, { maxListedPublished: 1 }));
  token = (await fullSession(w.db, w.root, w.a)).token;
}, 120_000);

afterAll(async () => {
  await app.close();
  await small.close();
  await w.db.close();
  await w.testDb.drop();
});

/** A template of its own for each test, for objects and events, with a mapping. */
beforeEach(async () => {
  made += 1;
  key = `t-changes-${String(made)}`;
  const stored = await insertTemplateVersion(w.db, {
    key,
    organizationId: w.a,
    label: "Invented things",
    appliesTo: ["object", "event"],
    fields: OBJECT_FIELDS,
  });
  if (!stored.ok) throw new Error(JSON.stringify(stored.issues));
  const mapped = await w.service.saveDublinCoreMapping(
    ctx(),
    key,
    { entries: [RIGHTS, NOTE] },
    { expectedVersion: 0 },
  );
  if (!mapped.ok) throw new Error(JSON.stringify(mapped.issues));
});

const make = async (title: string, kind = "object") => {
  const id = (await makeAs(w, w.a, w.a1, {
    kind,
    title,
    templateKey: key,
    fields: { rights: { uri: INC }, note: `Seen: ${title}`, secret: "Back room." },
  })) as RecordId;
  await publishAs(w, w.a, id);
  return id;
};

async function put(
  body: Record<string, unknown>,
  tag: number,
  on: FastifyInstance = app,
): Promise<{ status: number; issues: { code: string; path: unknown[]; message: string }[] }> {
  const res = await on.inject({
    method: "PUT",
    url: `/api/templates/${key}`,
    headers: {
      origin: SAME_ORIGIN.origin,
      cookie: `${OCULUS_COOKIES.session}=${token}`,
      [CSRF_HEADER]: csrfTokenFor(token) ?? "",
      "content-type": "application/json",
      "if-match": `"v${String(tag)}"`,
    },
    payload: JSON.stringify(body),
  });
  const { issues = [] } = res.json<{
    issues?: { code: string; path: unknown[]; message: string }[];
  }>();
  return { status: res.statusCode, issues };
}

const template = (fields: unknown[], appliesTo = ["object", "event"]) => ({
  label: "Invented things",
  appliesTo,
  fields,
});
const [rights, note, secret] = OBJECT_FIELDS;
const shown = (id: RecordId) =>
  readPublicRecord(w.db, w.a, w.a1, id, { baseUrl: "https://example.org/records/" });
const mapping = async () => {
  const read = await w.service.readDublinCoreMapping(ctx(), key);
  if (!read.ok) throw new Error("no mapping");
  return read.value as { version: number; mapping: { entries: unknown[] } };
};

describe("a mapped field taken off a template, or made staff-only (S-1660)", () => {
  for (const [what, fields, code] of [
    ["taken off", [rights, secret], "key_removed"],
    [
      "made staff-only",
      [rights, field("note", "text", { visibility: "staff" }), secret],
      "made_staff",
    ],
  ] as const) {
    it(`${what}: published records stay public, without that field`, async () => {
      const id = await make("An invented churn");
      const before = await shown(id);
      expect(JSON.stringify(before)).toContain("Seen: An invented churn");
      const asked = await put({ template: template([...fields]) }, 1);
      expect(asked.status).toBe(409);
      const saved = await put(
        {
          template: template([...fields]),
          confirmPublished: true,
          confirm: code === "key_removed" ? [{ code, key: "note" }] : [],
        },
        1,
      );
      expect([saved.status, saved.issues]).toEqual([200, []]);
      const after = await shown(id);
      expect(after.ok).toBe(true);
      expect(JSON.stringify(after)).not.toContain("Seen: An invented churn");
      expect(await mapping()).toMatchObject({ version: 2, mapping: { entries: [RIGHTS] } });
    });
  }

  it("leaves a mapping alone that still fits, and one that would lose the rights", async () => {
    expect((await put({ template: template([rights, note]), confirm: [] }, 1)).status).toBe(200);
    expect((await mapping()).version).toBe(1);
    // Nothing using it can be published without its rights: they come back with the field.
    expect((await put({ template: template([note]), confirm: [] }, 2)).status).toBe(200);
    expect(await mapping()).toMatchObject({ version: 1, mapping: { entries: [RIGHTS, NOTE] } });
  });
});

describe("a kind of record taken off a template (S-1663)", () => {
  it("is refused while records of that kind use it, and taken once none does", async () => {
    await make("An invented parade", "event");
    const body = { template: template([rights, note, secret], ["object"]), confirmPublished: true };
    const refused = await put(body, 1);
    expect(refused.status).toBe(422);
    expect(refused.issues).toMatchObject([{ path: ["appliesTo"], code: "kind_in_use" }]);
    expect(refused.issues[0]?.message).toMatch(/^1 record /);
    const other = { template: template([rights, note, secret], ["event"]), confirmPublished: true };
    expect((await put(other, 1)).status).toBe(200);
  });

  it("is refused while a record type of that kind starts from it", async () => {
    const type = {
      key: `parade-${String(made)}`,
      label: "Invented parade",
      kind: "event",
      defaultTemplateKey: key,
    };
    const saved = await w.service.saveRecordType(ctx(), type, { expectedVersion: 0 });
    expect(saved.ok).toBe(true);
    const refused = await put({ template: template([rights, note, secret], ["object"]) }, 1);
    expect(refused.status).toBe(422);
    expect(refused.issues).toMatchObject([{ path: ["appliesTo"], code: "kind_in_use" }]);
    expect(refused.issues[0]?.message).toContain("Invented parade");
  });
});

describe("a template with more published records than can be listed (S-1662)", () => {
  const added = [rights, note, secret, field("size", "text")];

  it("is changed by confirming their number, asked again when it is out of date", async () => {
    await make("An invented plough");
    await make("An invented harrow");
    const asked = await put({ template: template(added) }, 1, small);
    expect(asked.status).toBe(409);
    expect(asked.issues.map((i) => i.code)).toEqual([
      "publishes_records",
      "published_records_counted",
    ]);
    expect(asked.issues[1]?.path).toEqual(["publishedRecordCount", 2]);
    expect(
      (await put({ template: template(added), confirmPublished: true }, 1, small)).status,
    ).toBe(409);
    expect(
      (await put({ template: template(added), confirmPublishedCount: "2" }, 1, small)).status,
    ).toBe(422);
    await make("An invented seeder");
    const stale = await put({ template: template(added), confirmPublishedCount: 2 }, 1, small);
    expect(stale.issues[1]?.path).toEqual(["publishedRecordCount", 3]);
    const saved = await put({ template: template(added), confirmPublishedCount: 3 }, 1, small);
    expect(saved.status).toBe(200);
  });

  it("below the limit a number confirms nothing", async () => {
    await make("An invented yoke");
    const asked = await put({ template: template(added), confirmPublishedCount: 1 }, 1);
    expect(asked.issues.map((i) => i.code)).toContain("published_record_affected");
  });

  it("still takes the fields Oculus adds by itself", async () => {
    await make("An invented sickle");
    await make("An invented scythe");
    const service = createService(w.db, { maxListedPublished: 1 });
    const plan = await service.planStarterLinks(ctx(), { templateKey: key });
    if (!plan.ok) throw new Error(JSON.stringify(plan.issues));
    const done = await addStarterLinks(service, ctx(), {
      templateKey: key,
      expectedTemplateVersion: plan.value.templateVersion,
    });
    expect(done.ok || done.issues).toBe(true);
    expect(done.ok && done.value.fieldsAdded.length).toBeGreaterThan(0);
  });
});
