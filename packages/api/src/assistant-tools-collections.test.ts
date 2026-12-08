// S-373c (D-373): Claude's connector files items (object records) in a
// collection, takes them out, and checks first; the save's rules hold
// (permissions, sites, levels). Every name and record here is invented.
import { randomBytes } from "node:crypto";
import { loadSecretKeyring } from "@oculus/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ASSISTANT_TOOLS, claudeContext, type ToolOutcome } from "./assistant-tools.js";
import { actorOf, makeAs, makeObject, makeWorld, ok, type World } from "./staff-api.fixtures.js";
import type { RecordId, UserId } from "@oculus/core";

let w: World;

beforeAll(async () => {
  w = await makeWorld();
  const root = { organizationId: w.a, actor: actorOf(w.root) };
  // The connector switched on, as T-128's tests do: Claude acts only then.
  const current = ok(await w.service.readAssistantSettings(root));
  ok(
    await w.service.changeAssistantSettings(
      root,
      {
        settings: {
          enabled: false,
          model: "claude-opus-5-5",
          confirm: "every_change",
          connector: true,
        },
      },
      { expectedVersion: current.version },
      loadSecretKeyring({ OCULUS_SECRET_KEY: randomBytes(32).toString("base64url") }),
    ),
  );
  ok(await w.service.setAssistantLevel(root, w.root, { reach: "system" }));
  ok(
    await w.service.setAssistantLevel(root, w.cataloger, {
      reach: "sites",
      sites: [w.a1],
      abilities: ["read", "catalog"],
    }),
  );
}, 120_000);

afterAll(async () => {
  await w.db.close();
  await w.testDb.drop();
});

/** Runs a tool as Claude for `who`. */
async function tool(
  name: string,
  input: Record<string, unknown>,
  who: UserId = w.root,
): Promise<ToolOutcome> {
  const t = ASSISTANT_TOOLS.find((x) => x.name === name);
  if (t === undefined) throw new Error(`no tool ${name}`);
  // Through the connector, as the claude.ai chat comes (the panel is off).
  const context = {
    ...claudeContext({ organizationId: w.a, actor: actorOf(who) }),
    assistantVia: "connector" as const,
  };
  return t.run(w.service, context, input);
}

function value(out: ToolOutcome): unknown {
  if (!out.ok) throw new Error(JSON.stringify(out));
  return out.value;
}

const unit = (title: string, level: string) => ({
  kind: "archival_unit",
  title,
  level,
  templateKey: "t-unit",
  fields: {},
});

const parentOf = async (id: string) => {
  const record = ok(
    await w.service.readRecord({ organizationId: w.a, actor: actorOf(w.root) }, id as RecordId),
  ).record;
  return "parentId" in record ? record.parentId : undefined;
};

interface Outcome {
  recordId: string;
  outcome: string;
  issues?: { code: string }[];
}

describe("file_in_collection (S-373c)", () => {
  it("checks, files items, leaves a filed one, refuses a scan and an unknown record", async () => {
    const collection = await makeAs(
      w,
      w.a,
      w.a1,
      unit("Invented Lighthouse collection", "collection"),
    );
    const lantern = (await makeObject(w, w.a, w.a1, "Invented lantern to file")).id;
    const bell = (await makeObject(w, w.a, w.a1, "Invented bell to file")).id;
    const scan = await makeAs(w, w.a, w.a1, {
      kind: "digital_asset",
      title: "Invented scan",
      mediaType: "image/tiff",
      templateKey: "t-asset",
      fields: {},
    });
    const missing = "00000000-0000-4000-8000-000000000000";
    const checked = value(
      await tool(
        "file_in_collection",
        { collectionId: collection, recordIds: [lantern, scan, missing], check: true },
        w.cataloger,
      ),
    ) as Outcome[];
    expect(checked.map((r) => r.outcome)).toEqual(["would_save", "refused", "refused"]);
    expect(checked[1]?.issues?.map((i) => i.code)).toEqual(["not_a_unit"]);
    expect(checked[2]?.issues?.map((i) => i.code)).toEqual(["unknown_record"]);
    expect(await parentOf(lantern)).toBeUndefined();

    const done = value(
      await tool(
        "file_in_collection",
        { collectionId: collection, recordIds: [lantern, bell], reason: "Omeka item sets" },
        w.cataloger,
      ),
    ) as Outcome[];
    expect(done.map((r) => r.outcome)).toEqual(["saved", "saved"]);
    expect(await parentOf(lantern)).toBe(collection);
    const again = value(
      await tool("file_in_collection", { collectionId: collection, recordIds: [lantern] }),
    ) as Outcome[];
    expect(again.map((r) => r.outcome)).toEqual(["unchanged"]);

    const taken = value(
      await tool(
        "file_in_collection",
        { collectionId: collection, recordIds: [bell], action: "take" },
        w.cataloger,
      ),
    ) as Outcome[];
    expect(taken.map((r) => r.outcome)).toEqual(["saved"]);
    expect(await parentOf(bell)).toBeUndefined();
  });

  it("refuses an item-level unit, an object or another site's unit as the collection, and a reader", async () => {
    const item = await makeAs(w, w.a, w.a1, unit("Invented single letter", "item"));
    const other = await makeAs(w, w.a, w.a2, unit("Invented Site Two collection", "collection"));
    const lantern = (await makeObject(w, w.a, w.a1, "Invented lantern kept loose")).id;
    const oar = (await makeObject(w, w.a, w.a1, "Invented oar")).id;
    const atItem = value(
      await tool("file_in_collection", { collectionId: item, recordIds: [lantern] }, w.cataloger),
    ) as Outcome[];
    expect(atItem[0]?.outcome).toBe("refused");
    expect(atItem[0]?.issues?.map((i) => i.code)).toContain("wrong_level");
    for (const collectionId of [oar, other]) {
      const out = await tool(
        "file_in_collection",
        { collectionId, recordIds: [lantern] },
        w.cataloger,
      );
      expect(out.ok ? "" : out.code).toBe("unknown_collection");
    }
    const collection = await makeAs(w, w.a, w.a1, unit("Invented Harbor collection", "collection"));
    const reader = await tool(
      "file_in_collection",
      { collectionId: collection, recordIds: [lantern] },
      w.reader,
    );
    const outcomes = reader.ok ? (reader.value as Outcome[]).map((r) => r.outcome) : ["refused"];
    expect(outcomes).toEqual(["refused"]);
    expect(await parentOf(lantern)).toBeUndefined();
  });

  it("refuses what isn't a list of up to 25 record IDs", async () => {
    const collection = await makeAs(w, w.a, w.a1, unit("Invented Bay collection", "collection"));
    for (const recordIds of [[], ["x"], Array.from({ length: 26 }, () => collection)]) {
      const out = await tool("file_in_collection", { collectionId: collection, recordIds });
      expect(out.ok ? "" : out.code).toBe("invalid_records");
    }
  });
});
