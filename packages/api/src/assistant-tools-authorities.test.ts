// S-371 (D-370): the agent and place templates installed through Claude's
// tools, and agent and place records made with them. Every name and place
// here is invented.
import { randomBytes } from "node:crypto";
import { insertTemplateVersion, loadSecretKeyring } from "@oculus/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ASSISTANT_TOOLS, claudeContext, type ToolOutcome } from "./assistant-tools.js";
import { actorOf, makeWorld, ok, type World } from "./staff-api.fixtures.js";
import type { UserId } from "@oculus/core";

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

interface Listed {
  key: string;
  installed: boolean;
  appliesTo: string[];
  fields: { key: string; kind: string; recordKinds?: string[] }[];
}

describe("list_presets and install_preset (S-371a)", () => {
  it("lists the presets, the place preset among them, none installed yet", async () => {
    const listed = value(await tool("list_presets", {})) as Listed[];
    const place = listed.find((p) => p.key === "place-authority");
    expect(place?.appliesTo).toEqual(["place"]);
    expect(place?.installed).toBe(false);
    expect(place?.fields.find((f) => f.key === "parent_place")?.recordKinds).toEqual(["place"]);
    expect(listed.find((p) => p.key === "isaar-cpf-agent")?.installed).toBe(false);
  });

  it("is risky, so the connector asks first", () => {
    expect(ASSISTANT_TOOLS.find((t) => t.name === "install_preset")?.kind).toBe("risky");
    expect(ASSISTANT_TOOLS.find((t) => t.name === "list_presets")?.kind).toBe("read");
  });

  it("refuses someone who may not change templates, and changes nothing", async () => {
    const refused = await tool("install_preset", { preset: "place-authority" }, w.cataloger);
    expect(refused.ok).toBe(false);
    const listed = value(await tool("list_presets", {})) as Listed[];
    expect(listed.find((p) => p.key === "place-authority")?.installed).toBe(false);
  });

  it("refuses a preset that doesn't exist", async () => {
    const refused = await tool("install_preset", { preset: "__proto__" });
    expect(refused.ok ? "" : refused.code).toBe("unknown_preset");
  });

  it("installs the agent and place templates with their mappings, once", async () => {
    const agent = value(await tool("install_preset", { preset: "isaar-cpf-agent" })) as {
      key: string;
      mappingVersion: number;
    };
    expect(agent.key).toBe("isaar-cpf-agent");
    expect(agent.mappingVersion).toBeGreaterThan(0);
    const place = value(
      await tool("install_preset", { preset: "place-authority", label: "Places" }),
    ) as { key: string; mappingVersion: number };
    expect(place.key).toBe("place-authority");
    expect(place.mappingVersion).toBeGreaterThan(0);
    const again = await tool("install_preset", { preset: "place-authority" });
    expect(again.ok ? "" : again.code).toBe("template_exists");
    const listed = value(await tool("list_presets", {})) as Listed[];
    expect(listed.find((p) => p.key === "place-authority")?.installed).toBe(true);
    // Under another key too: a second copy is a new template.
    const copy = value(
      await tool("install_preset", { preset: "place-authority", key: "places-two" }),
    ) as { key: string };
    expect(copy.key).toBe("places-two");
  });
});

describe("create_record and update_record with agentType, coordinates and links (S-371d)", () => {
  it("makes a person, a town and a building in the town, as drafts", async () => {
    const person = value(
      await tool("create_record", {
        siteId: w.a1,
        draft: {
          kind: "agent",
          agentType: "person",
          title: "Example, Jane, 1880-1950",
          templateKey: "isaar-cpf-agent",
          fields: { dates_of_existence: "XXXX" },
        },
      }),
    ) as { recordId: string; version: number; record: Record<string, unknown> };
    expect(person.record.agentType).toBe("person");
    const town = value(
      await tool("create_record", {
        siteId: w.a1,
        draft: { kind: "place", title: "Example Town", templateKey: "place-authority", fields: {} },
      }),
    ) as { recordId: string };
    const checked = value(
      await tool("check_record", {
        siteId: w.a1,
        draft: {
          kind: "place",
          title: "Example Depot",
          templateKey: "place-authority",
          coordinates: { lat: 29.46, lng: -95.05 },
          fields: { parent_place: { recordId: town.recordId, label: "Example Town" } },
        },
      }),
    );
    expect(checked).toBeDefined();
    const depot = value(
      await tool("create_record", {
        siteId: w.a1,
        draft: {
          kind: "place",
          title: "Example Depot",
          templateKey: "place-authority",
          coordinates: { lat: 29.46, lng: -95.05 },
          fields: {
            address: "100 Example Street",
            parent_place: { recordId: town.recordId, label: "Example Town" },
          },
        },
      }),
    ) as { recordId: string; version: number; record: Record<string, unknown> };
    expect(depot.record.coordinates).toEqual({ lat: 29.46, lng: -95.05 });
    // The organization becomes a family through update_record, kept as read otherwise.
    const read = value(await tool("read_record", { recordId: person.recordId })) as {
      record: Record<string, unknown>;
      version: number;
    };
    const changed = value(
      await tool("update_record", {
        recordId: person.recordId,
        expectedVersion: read.version,
        draft: { ...read.record, agentType: "family", title: "Example family" },
      }),
    ) as { version: number };
    expect(changed.version).toBeGreaterThan(read.version);
    const after = value(await tool("read_record", { recordId: person.recordId })) as {
      record: Record<string, unknown>;
    };
    expect(after.record.agentType).toBe("family");
  });

  it("refuses an agent without a type, a wrong type, and a place link to a person", async () => {
    const noType = await tool("create_record", {
      siteId: w.a1,
      draft: {
        kind: "agent",
        title: "Example Company",
        templateKey: "isaar-cpf-agent",
        fields: { dates_of_existence: "1900/1950" },
      },
    });
    expect(noType.ok).toBe(false);
    const wrongType = await tool("create_record", {
      siteId: w.a1,
      draft: {
        kind: "agent",
        agentType: "ship",
        title: "Example Company",
        templateKey: "isaar-cpf-agent",
        fields: { dates_of_existence: "1900/1950" },
      },
    });
    expect(wrongType.ok).toBe(false);
    const person = value(
      await tool("create_record", {
        siteId: w.a1,
        draft: {
          kind: "agent",
          agentType: "person",
          title: "Example, John",
          templateKey: "isaar-cpf-agent",
          fields: { dates_of_existence: "XXXX" },
        },
      }),
    ) as { recordId: string };
    const badLink = await tool("create_record", {
      siteId: w.a1,
      draft: {
        kind: "place",
        title: "Example Street",
        templateKey: "place-authority",
        fields: { parent_place: { recordId: person.recordId, label: "Example, John" } },
      },
    });
    expect(badLink.ok).toBe(false);
  });
});

describe("plan_link_fields and add_link_fields (S-371b)", () => {
  const dc = (element: string) => [
    { standard: "dcterms", element, uri: `http://purl.org/dc/terms/${element}` },
  ];
  const plain = (key: string, kind: string, visibility: string, extra = {}) => ({
    key,
    label: key,
    kind,
    required: false,
    repeatable: false,
    inherited: false,
    visibility,
    ...extra,
  });
  let itemRecord = "";

  beforeAll(async () => {
    // An organization set up before the link fields: the old starter's shape.
    const root = { organizationId: w.a, actor: actorOf(w.root) };
    ok(
      await insertTemplateVersion(w.db, {
        key: "item",
        organizationId: w.a,
        label: "Item",
        appliesTo: ["object", "archival_unit", "digital_asset"],
        fields: [
          plain("description", "long_text", "public", { standards: dc("description") }),
          plain("creator", "text", "public", { repeatable: true, standards: dc("creator") }),
          plain("rights", "rights", "public", { standards: dc("rights") }),
          plain("location", "text", "staff"),
          plain("staff_notes", "long_text", "staff"),
        ],
      }),
    );
    ok(
      await w.service.saveDublinCoreMapping(
        root,
        "item",
        {
          template: "item",
          organizationId: w.a,
          entries: [
            { field: "description", term: "description" },
            { field: "creator", term: "creator" },
            { field: "rights", term: "rights" },
          ],
        },
        { expectedVersion: 0 },
      ),
    );
    const made = ok(
      await w.service.createRecord(
        { ...root, siteId: w.a1 },
        {
          kind: "object",
          title: "Invented photograph of a depot",
          templateKey: "item",
          fields: {
            description: "An invented description.",
            creator: ["Invented Studio"],
            location: "Invented shelf",
            staff_notes: "Invented staff note.",
          },
        },
      ),
    );
    itemRecord = made.record.id;
  });

  it("plans the three fields and their Dublin Core entries, writing nothing", async () => {
    const plan = value(await tool("plan_link_fields", {})) as {
      templateVersion: number;
      fieldsToAdd: string[];
      fieldsInTheWay: string[];
      mappingToAdd: { field: string; term: string }[];
      mappingStored: boolean;
    };
    expect(plan.fieldsToAdd).toEqual(["creator_agent", "place_link", "related_items"]);
    expect(plan.fieldsInTheWay).toEqual([]);
    expect((plan as unknown as { fieldsHeld: string[] }).fieldsHeld).toEqual([]);
    expect(plan.mappingStored).toBe(true);
    expect(plan.mappingToAdd).toEqual([
      { field: "creator_agent", term: "creator" },
      { field: "place_link", term: "spatial" },
      { field: "related_items", term: "relation" },
    ]);
    const again = value(await tool("plan_link_fields", {})) as { templateVersion: number };
    expect(again.templateVersion).toBe(plan.templateVersion);
  });

  it("is only for item templates", async () => {
    const refused = await tool("plan_link_fields", { templateKey: "isaar-cpf-agent" });
    expect(refused.ok ? "" : refused.code).toBe("not_item_template");
  });

  it("is refused to a cataloger, and add_link_fields is risky", async () => {
    expect((await tool("plan_link_fields", {}, w.cataloger)).ok).toBe(false);
    expect(ASSISTANT_TOOLS.find((t) => t.name === "add_link_fields")?.kind).toBe("risky");
    const plan = value(await tool("plan_link_fields", {})) as { templateVersion: number };
    const refused = await tool(
      "add_link_fields",
      { templateVersion: plan.templateVersion },
      w.cataloger,
    );
    expect(refused.ok).toBe(false);
  });

  it("refuses a version the plan didn't show", async () => {
    const plan = value(await tool("plan_link_fields", {})) as { templateVersion: number };
    const refused = await tool("add_link_fields", { templateVersion: plan.templateVersion + 5 });
    expect(refused.ok ? "" : refused.code).toBe("version_conflict");
  });

  it("adds the fields and entries without changing any field or record, once", async () => {
    const before = value(await tool("read_record", { recordId: itemRecord })) as {
      record: Record<string, unknown>;
      version: number;
    };
    const plan = value(await tool("plan_link_fields", {})) as { templateVersion: number };
    const added = value(
      await tool("add_link_fields", { templateVersion: plan.templateVersion }),
    ) as { fieldsAdded: string[]; mappingAdded: unknown[]; templateVersion: number };
    expect(added.fieldsAdded).toEqual(["creator_agent", "place_link", "related_items"]);
    expect(added.mappingAdded).toHaveLength(3);
    expect(added.templateVersion).toBe(plan.templateVersion + 1);
    const root = { organizationId: w.a, actor: actorOf(w.root) };
    const template = ok(await w.service.readTemplate(root, "item")).template;
    expect(template.fields.map((f) => f.key)).toEqual([
      "description",
      "creator",
      "rights",
      "creator_agent",
      "place_link",
      "related_items",
      "location",
      "staff_notes",
    ]);
    const mapping = ok(await w.service.readDublinCoreMapping(root, "item")).mapping as {
      entries: { field: string }[];
    } | null;
    expect(mapping?.entries.map((e) => e.field)).toEqual([
      "description",
      "creator",
      "rights",
      "creator_agent",
      "place_link",
      "related_items",
    ]);
    // The record is untouched: same version, same values.
    const after = value(await tool("read_record", { recordId: itemRecord })) as {
      record: Record<string, unknown>;
      version: number;
    };
    expect(after.version).toBe(before.version);
    expect(after.record.fields).toEqual(before.record.fields);
    // Nothing more the second time.
    const plan2 = value(await tool("plan_link_fields", {})) as {
      templateVersion: number;
      fieldsToAdd: string[];
      mappingToAdd: unknown[];
    };
    expect([plan2.fieldsToAdd, plan2.mappingToAdd]).toEqual([[], []]);
    const twice = value(
      await tool("add_link_fields", { templateVersion: plan2.templateVersion }),
    ) as { fieldsAdded: string[]; mappingAdded: unknown[]; templateVersion: number };
    expect([twice.fieldsAdded, twice.mappingAdded, twice.templateVersion]).toEqual([
      [],
      [],
      plan2.templateVersion,
    ]);
  });

  it("then takes a person and a place as links on the item", async () => {
    const read = value(await tool("read_record", { recordId: itemRecord })) as {
      record: Record<string, unknown>;
      version: number;
    };
    const person = value(
      await tool("create_record", {
        siteId: w.a1,
        draft: {
          kind: "agent",
          agentType: "organization",
          title: "Invented Studio",
          templateKey: "isaar-cpf-agent",
          fields: { dates_of_existence: "1900/1950" },
        },
      }),
    ) as { recordId: string };
    const place = value(
      await tool("create_record", {
        siteId: w.a1,
        draft: {
          kind: "place",
          title: "Invented Depot",
          templateKey: "place-authority",
          fields: {},
        },
      }),
    ) as { recordId: string };
    const fields = read.record.fields as Record<string, unknown>;
    const saved = await tool("update_record", {
      recordId: itemRecord,
      expectedVersion: read.version,
      draft: {
        ...read.record,
        fields: {
          ...fields,
          creator_agent: [{ recordId: person.recordId, label: "Invented Studio" }],
          place_link: [{ recordId: place.recordId, label: "Invented Depot" }],
        },
      },
    });
    expect(saved.ok).toBe(true);
    // A link to a person isn't a place.
    const wrong = await tool("check_record", {
      recordId: itemRecord,
      draft: {
        ...read.record,
        fields: {
          ...fields,
          place_link: [{ recordId: person.recordId, label: "Invented Studio" }],
        },
      },
    });
    const issues = (value(wrong) as { issues: { path: unknown[] }[] }).issues;
    expect(issues.some((i) => i.path.includes("place_link"))).toBe(true);
  });
});

describe("boxes and folders through the tools (S-371c)", () => {
  let box = "";
  let folder = "";
  let onA1 = "";
  let onA2 = "";

  beforeAll(async () => {
    const root = { organizationId: w.a, actor: actorOf(w.root) };
    ok(
      await w.service.setAssistantLevel(root, w.reader, {
        reach: "sites",
        sites: [w.a1],
        abilities: ["read"],
      }),
    );
    const draft = (title: string) => ({
      kind: "agent",
      agentType: "person",
      title,
      templateKey: "isaar-cpf-agent",
      fields: { dates_of_existence: "XXXX" },
    });
    onA1 = ok(await w.service.createRecord({ ...root, siteId: w.a1 }, draft("Invented A1"))).record
      .id;
    onA2 = ok(await w.service.createRecord({ ...root, siteId: w.a2 }, draft("Invented A2"))).record
      .id;
  });

  it("lists the default levels and no places yet", async () => {
    const listed = value(await tool("list_containers", {})) as {
      levels: string[];
      locations: unknown[];
    };
    expect(listed.levels).toEqual(["Room", "Shelf", "Box", "Folder"]);
    expect(listed.locations).toEqual([]);
  });

  it("makes a box at the Box level and a folder in it, one level down", async () => {
    const made = value(
      await tool("create_container", {
        siteId: w.a1,
        name: "Box 1",
        containerType: "Box",
        indicator: "1",
      }),
    ) as { id: string; location: { level: number; container: boolean } };
    expect(made.location).toMatchObject({ level: 2, container: true });
    box = made.id;
    const inside = value(
      await tool(
        "create_container",
        { name: "Folder 3", containerType: "Folder", indicator: "3", parentId: box },
        w.cataloger,
      ),
    ) as { id: string; location: { level: number; parentId: string } };
    expect(inside.location).toMatchObject({ level: 3, parentId: box });
    folder = inside.id;
    const listed = value(await tool("list_containers", { containersOnly: true })) as {
      locations: { id: string; path: string; levelName: string }[];
    };
    expect(listed.locations.find((l) => l.id === folder)).toMatchObject({
      path: "Box 1 › Folder 3",
      levelName: "Folder",
    });
    const inBox = value(await tool("list_containers", { parentId: box })) as {
      locations: { id: string }[];
    };
    expect(inBox.locations.map((l) => l.id)).toEqual([folder]);
    const byName = value(await tool("list_containers", { name: "box 1" })) as {
      locations: { id: string }[];
    };
    expect(byName.locations.map((l) => l.id)).toEqual([box]);
    // Each site's storage is its own (S-3540).
    const elsewhere = value(await tool("list_containers", { siteId: w.a2 })) as {
      locations: unknown[];
    };
    expect(elsewhere.locations).toEqual([]);
    const paged = value(await tool("list_containers", { offset: 1 })) as {
      count: number;
      locations: unknown[];
      nextOffset?: number;
    };
    expect([paged.count, paged.locations.length, paged.nextOffset]).toEqual([2, 1, undefined]);
  });

  it("refuses a duplicate name beside it, an unknown parent, and an unplaceable type", async () => {
    expect(
      (await tool("create_container", { siteId: w.a1, name: "Box 1", containerType: "Box" })).ok,
    ).toBe(false);
    const parent = await tool("create_container", {
      name: "Folder 9",
      containerType: "Folder",
      parentId: "00000000-0000-4000-8000-000000000000",
    });
    expect(parent.ok ? "" : parent.code).toBe("unknown_location");
    const level = await tool("create_container", { name: "Crate 1", containerType: "Crate" });
    expect(level.ok ? "" : level.code).toBe("level_required");
  });

  it("refuses someone whose Claude level only reads", async () => {
    const refused = await tool(
      "create_container",
      { name: "Box 2", containerType: "Box" },
      w.reader,
    );
    expect(refused.ok).toBe(false);
    const moved = await tool(
      "put_in_container",
      { containerId: folder, recordIds: [onA1], movedOn: "2026-01-02" },
      w.reader,
    );
    const outcomes = moved.ok
      ? (moved.value as { outcome: string }[]).map((r) => r.outcome)
      : ["refused"];
    expect(outcomes).toEqual(["refused"]);
  });

  it("puts a record in a folder, checking first; another site's record is refused", async () => {
    const checked = value(
      await tool("put_in_container", {
        containerId: folder,
        recordIds: [onA1],
        movedOn: "2026-01-02",
        check: true,
      }),
    ) as { outcome: string }[];
    expect(checked.map((r) => r.outcome)).toEqual(["moved"]);
    const storage = ok(
      await w.service.recordStorage({ organizationId: w.a, actor: actorOf(w.root) }, onA1),
    );
    expect(storage.history).toEqual([]);
    const done = value(
      await tool(
        "put_in_container",
        { containerId: folder, recordIds: [onA1, onA2], movedOn: "2026-01-02" },
        w.cataloger,
      ),
    ) as { recordId: string; outcome: string }[];
    expect(done.map((r) => [r.recordId, r.outcome])).toEqual([
      [onA1, "moved"],
      [onA2, "refused"],
    ]);
    const again = value(
      await tool("put_in_container", {
        containerId: box,
        recordIds: [onA1],
        movedOn: "2026-01-03",
      }),
    ) as { outcome: string }[];
    expect(again.map((r) => r.outcome)).toEqual(["unchanged"]);
  });

  it("refuses a place that isn't a container", async () => {
    const out = await tool("put_in_container", {
      containerId: "00000000-0000-4000-8000-000000000000",
      recordIds: [onA1],
      movedOn: "2026-01-02",
    });
    expect(out.ok ? "" : out.code).toBe("unknown_container");
  });
});
