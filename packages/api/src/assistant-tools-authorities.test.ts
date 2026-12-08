// S-371 (D-370): the agent and place templates installed through Claude's
// tools, and agent and place records made with them. Every name and place
// here is invented.
import { randomBytes } from "node:crypto";
import { loadSecretKeyring } from "@oculus/db";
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
