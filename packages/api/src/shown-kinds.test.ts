// The kind of record stored with each datestamp (S-501, migration 0823):
// the background pass writes it, so the public /people and /places lists
// read the rows of their kind from an index and never ask the records table
// about the rest; a row without one gets it at the next pass without its
// datestamp moving; what stops being shown leaves the lists. Against a
// fresh migrated database; every record is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  countShownOnSite,
  insertTemplateVersion,
  listShownOnSite,
  sql,
  writeOaiStamps,
} from "@oculus/db";
import { INC, field, makeAs, makeObject, makeWorld, ok, type World } from "./staff-api.fixtures.js";

let w: World;
let chair: string;
let maker: string;
let family: string;
let town: string;
const print = "a".repeat(64);

const pass = (...ids: string[]) =>
  writeOaiStamps(w.db, w.a, w.a1, new Map(ids.map((id) => [id, print])));
const shown = async (kinds?: readonly ("agent" | "place")[]) =>
  (
    await listShownOnSite(w.db, w.a, w.a1, {
      limit: 100,
      ...(kinds === undefined ? {} : { kinds }),
    })
  )
    .map((r) => r.id)
    .sort();
const stored = () =>
  w.db.rows<{ id: string; kind: string | null; stamp: string; deleted: boolean }>(sql`
    SELECT record_id::text AS id, kind, stamp::text AS stamp, deleted
    FROM public.oai_datestamps ORDER BY record_id`);

beforeAll(async () => {
  w = await makeWorld();
  for (const kind of ["agent", "place"] as const) {
    ok(
      await insertTemplateVersion(w.db, {
        key: `t-${kind}`,
        organizationId: w.a,
        label: kind,
        appliesTo: [kind],
        fields: [field("rights", "rights")],
      }),
    );
  }
  const rights = { rights: { uri: INC } };
  chair = (await makeObject(w, w.a, w.a1, "An invented chair")).id;
  const agent = (title: string, agentType: string) =>
    makeAs(w, w.a, w.a1, {
      kind: "agent",
      agentType,
      title,
      templateKey: "t-agent",
      fields: rights,
    });
  maker = await agent("Ada Invented", "person");
  family = await agent("The Invented family", "family");
  town = await makeAs(w, w.a, w.a1, {
    kind: "place",
    title: "Invented Bend",
    templateKey: "t-place",
    fields: rights,
  });
}, 120_000);

afterAll(async () => {
  await w.db.close();
  await w.testDb.drop();
});

describe("the kind stored with each datestamp", () => {
  it("is written by the pass, and the lists of a kind read it", async () => {
    await pass(chair, maker, family, town);
    expect(new Map((await stored()).map((r) => [r.id, r.kind]))).toEqual(
      new Map([
        [chair, "object"],
        [maker, "agent"],
        [family, "agent"],
        [town, "place"],
      ]),
    );
    expect(await shown(["agent"])).toEqual([maker, family].sort());
    expect(await shown(["place"])).toEqual([town]);
    expect(await shown(["agent", "place"])).toEqual([maker, family, town].sort());
    expect(await shown()).toEqual([chair, maker, family, town].sort());
    expect(await countShownOnSite(w.db, w.a, w.a1, { kinds: ["agent"] })).toBe(2);
    expect(await countShownOnSite(w.db, w.a, w.a1, { kinds: ["place"] })).toBe(1);
    // Nothing on another site.
    expect(await countShownOnSite(w.db, w.a, w.a2, { kinds: ["agent"] })).toBe(0);
  });

  it("is given to a row left without one, and no datestamp moves for it", async () => {
    await w.db.execute(sql`UPDATE public.oai_datestamps SET kind = NULL`);
    const before = await stored();
    expect(await pass(chair, maker, family, town)).toBe(0);
    const after = await stored();
    expect(after.map((r) => r.stamp)).toEqual(before.map((r) => r.stamp));
    expect(after.every((r) => r.kind !== null)).toBe(true);
  });

  it("leaves the lists with its record, and comes back with it", async () => {
    await pass(chair, maker, town);
    expect(await shown(["agent"])).toEqual([maker]);
    expect(await countShownOnSite(w.db, w.a, w.a1, { kinds: ["agent"] })).toBe(1);
    await pass(chair, maker, family, town);
    expect(await shown(["agent"])).toEqual([maker, family].sort());
  });

  it("is asked of the index alone: a page of one kind touches no record and sorts nothing", async () => {
    const plan = await w.db.transaction(async (tx) => {
      await tx.execute(sql`SELECT set_config('enable_seqscan', 'off', true),
                                  set_config('enable_bitmapscan', 'off', true)`);
      const rows = await tx.rows<Record<string, unknown>>(sql`
        EXPLAIN SELECT d.record_id FROM public.oai_datestamps d
        WHERE d.organization_id = ${w.a}::uuid AND d.site_id = ${w.a1}::uuid AND NOT d.deleted
          AND d.kind = 'agent'
        ORDER BY d.stamp DESC, d.record_id DESC LIMIT 24`);
      return rows.map((r) => String(r["QUERY PLAN"])).join("\n");
    });
    expect(plan).toContain("oai_datestamps_by_kind");
    expect(plan).not.toContain("Sort");
  });

  it("refuses any other kind", async () => {
    await expect(shown(["object"] as never)).rejects.toThrow();
    await expect(shown([])).rejects.toThrow();
  });
});
