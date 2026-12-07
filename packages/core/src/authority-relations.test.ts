// Relationships between authorities from both sides (T-138c1, D-297). Every
// name is invented.
import { describe, expect, it } from "vitest";
import {
  AUTHORITY_RELATIONS,
  ISAAR_CPF_AGENT_PRESET,
  MAX_LISTED_RELATIONS,
  authorityRelations,
  newOrganizationId,
  newRecordId,
  validateRecord,
  type CatalogRecord,
  type RecordId,
} from "./index.js";

const ORG = newOrganizationId();
const OTHER_ORG = newOrganizationId();
const T = "2026-12-07T15:00:00.000Z";

function agent(
  title: string,
  fields: Record<string, unknown> = {},
  org = ORG,
  id: RecordId = newRecordId(),
): CatalogRecord {
  const r = validateRecord({
    kind: "agent",
    agentType: "person",
    id,
    title,
    organizationId: org,
    templateKey: ISAAR_CPF_AGENT_PRESET.key,
    createdAt: T,
    updatedAt: T,
    fields,
  });
  if (!r.ok) throw new Error(JSON.stringify(r.issues));
  return r.value;
}
const link = (r: CatalogRecord, label = r.title) => ({ recordId: r.id, label });

describe("AUTHORITY_RELATIONS", () => {
  it("every kind is a field of the agent preset, a link to agents, and its inverse's inverse is itself", () => {
    const fields = new Map(ISAAR_CPF_AGENT_PRESET.fields.map((f) => [f.key, f]));
    for (const kind of AUTHORITY_RELATIONS) {
      const f = fields.get(kind.field);
      expect(f?.kind, kind.field).toBe("record_link");
      expect(f?.recordKinds, kind.field).toEqual(["agent"]);
      expect(f?.repeatable, kind.field).toBe(true);
      const inverse = AUTHORITY_RELATIONS.find((k) => k.field === kind.inverse);
      expect(inverse?.inverse, kind.field).toBe(kind.field);
      // Both sides have the same visibility, so neither side shows what the other keeps.
      expect(fields.get(kind.inverse)?.visibility, kind.field).toBe(f?.visibility);
    }
  });

  it("family, membership and other relationships start staff-only; succession is public", () => {
    const vis = (key: string) =>
      ISAAR_CPF_AGENT_PRESET.fields.find((f) => f.key === key)?.visibility;
    for (const key of [
      "parents",
      "children",
      "spouses",
      "siblings",
      "member_of",
      "members",
      "related_agents",
    ]) {
      expect(vis(key), key).toBe("staff");
    }
    expect([vis("predecessors"), vis("successors")]).toEqual(["public", "public"]);
  });
});

describe("authorityRelations", () => {
  it("lists a record's own links and the links others hold to it, named from its side", () => {
    const child = agent("Example, Ann, 1910-1990");
    const spouse = agent("Example, Bob, 1905-1980");
    const parent = agent("Example, Jane, 1880-1950", {
      children: [link(child)],
      spouses: [link(spouse)],
    });
    const all = [parent, child, spouse];
    expect(authorityRelations(child, all).relations).toEqual([
      {
        field: "parents",
        label: "Parent",
        otherId: parent.id,
        otherTitle: parent.title,
        recordedOn: "other",
      },
    ]);
    expect(
      authorityRelations(parent, all).relations.map((r) => [r.label, r.otherTitle, r.recordedOn]),
    ).toEqual([
      ["Child", child.title, "own"],
      ["Spouse", spouse.title, "own"],
    ]);
    expect(authorityRelations(spouse, all).relations.map((r) => r.label)).toEqual(["Spouse"]);
  });

  it("a relationship recorded on both records is listed once, as the record's own", () => {
    const b = agent("Successor Co.");
    const a = agent("Founding Co.", { successors: [link(b)] });
    const b2 = { ...b, fields: { predecessors: [link(a)] } } as CatalogRecord;
    const r = authorityRelations(b2, [a, b2]).relations;
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ field: "predecessors", label: "Predecessor", recordedOn: "own" });
  });

  it("titles come from the records, never the stored link label", () => {
    const other = agent("Current Title");
    const me = agent("Me", { related_agents: [link(other, "Old label")] });
    expect(authorityRelations(me, [me, other]).relations[0]?.otherTitle).toBe("Current Title");
  });

  it("leaves out self links, other organizations' records, unknown records and values that aren't links", () => {
    const id = newRecordId();
    const foreign = agent("Another organization's person", {}, OTHER_ORG);
    const foreignLinking = agent(
      "Foreign parent",
      { children: [{ recordId: id, label: "x" }] },
      OTHER_ORG,
    );
    const me = agent(
      "Me",
      {
        related_agents: [
          { recordId: id, label: "me" },
          link(foreign),
          { recordId: newRecordId(), label: "not in the set" },
          "plain text",
          { recordId: "not-an-id", label: "x" },
        ],
      },
      ORG,
      id,
    );
    expect(authorityRelations(me, [me, foreign, foreignLinking]).relations).toEqual([]);
  });

  it("gives nothing for a record that isn't an agent, and stops at the limit", () => {
    const me = agent("Me");
    const many = Array.from({ length: MAX_LISTED_RELATIONS + 5 }, (_, i) =>
      agent(`Member ${String(i)}`, { member_of: [link(me)] }),
    );
    const listed = authorityRelations(me, [me, ...many]);
    expect(listed.relations).toHaveLength(MAX_LISTED_RELATIONS);
    expect(listed.truncated).toBe(true);
    expect(listed.relations[0]?.label).toBe("Member");
    const place = { ...me, kind: "place" } as unknown as CatalogRecord;
    expect(authorityRelations(place, many).relations).toEqual([]);
  });

  it("runs no getters in field values", () => {
    let ran = false;
    const other = agent("Other");
    const value = {
      get recordId() {
        ran = true;
        return other.id;
      },
      label: "x",
    };
    const me = { ...agent("Me"), fields: { related_agents: [value] } } as unknown as CatalogRecord;
    expect(authorityRelations(me, [me, other]).relations).toEqual([]);
    expect(ran).toBe(false);
  });
});
