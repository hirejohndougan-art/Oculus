// S-423 (D-410): the connector's batch tools change many named records in
// one call, each through the ordinary save, publish or withdraw, so no check
// is weaker in a batch than alone: a record the person can't see is unknown
// (even when the edit would change nothing, so a batch is no way to test a
// hidden value), one they may only read is refused, a published one under
// the approval step is proposed, not saved, and publishing is asked first.
// Every name and record here is invented.
import { randomBytes } from "node:crypto";
import { loadSecretKeyring } from "@oculus/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { RecordId, UserId } from "@oculus/core";
import { ASSISTANT_TOOLS, callKind, claudeContext, type ToolOutcome } from "./assistant-tools.js";
import {
  INC,
  actorOf,
  makeAs,
  makeObject,
  makeWorld,
  objectDraft,
  ok,
  publishAs,
  type World,
} from "./staff-api.fixtures.js";

let w: World;

beforeAll(async () => {
  w = await makeWorld();
  const root = { organizationId: w.a, actor: actorOf(w.root) };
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
  for (const user of [w.cataloger, w.reader, w.manager]) {
    ok(
      await w.service.setAssistantLevel(root, user, {
        reach: "sites",
        sites: [w.a1],
        abilities: ["read", "catalog", "publish"],
      }),
    );
  }
}, 120_000);

afterAll(async () => {
  await w.db.close();
  await w.testDb.drop();
});

const toolNamed = (name: string) => {
  const t = ASSISTANT_TOOLS.find((x) => x.name === name);
  if (t === undefined) throw new Error(`no tool ${name}`);
  return t;
};

/** Runs a tool as Claude for `who`, through the connector. */
async function tool(
  name: string,
  input: Record<string, unknown>,
  who: UserId,
): Promise<ToolOutcome> {
  const context = {
    ...claudeContext({ organizationId: w.a, actor: actorOf(who) }),
    assistantVia: "connector" as const,
  };
  return toolNamed(name).run(w.service, context, input);
}

interface Outcome {
  recordId: string;
  outcome: string;
  fields?: string[];
  issues?: { code: string }[];
  changeId?: string;
}

function outcomes(out: ToolOutcome): Outcome[] {
  if (!out.ok) throw new Error(JSON.stringify(out));
  return out.value as Outcome[];
}

const root = () => ({ organizationId: w.a, actor: actorOf(w.root) });
const read = async (id: string) => ok(await w.service.readRecord(root(), id as RecordId));
const SET_NOTE = [{ field: "note", op: "set", value: "Gift of the Invented Society." }];

describe("update_records (S-423)", () => {
  it("checks, then saves each record at its current version, one change log entry each", async () => {
    const one = await makeObject(w, w.a, w.a1, "Invented jar one");
    const two = await makeObject(w, w.a, w.a1, "Invented jar two");
    const checked = outcomes(
      await tool(
        "update_records",
        { recordIds: [one.id, two.id], edits: SET_NOTE, check: true },
        w.cataloger,
      ),
    );
    expect(checked.map((r) => [r.outcome, r.fields])).toEqual([
      ["would_save", ["note"]],
      ["would_save", ["note"]],
    ]);
    expect((await read(one.id)).version).toBe(one.version);

    const saved = outcomes(
      await tool(
        "update_records",
        { recordIds: [one.id, two.id], edits: SET_NOTE, reason: "Invented donor letter" },
        w.cataloger,
      ),
    );
    expect(saved.map((r) => r.outcome)).toEqual(["saved", "saved"]);
    const after = await read(one.id);
    expect(after.version).toBe(one.version + 1);
    expect(after.record.fields.note).toBe("Gift of the Invented Society.");
    const history = ok(await w.service.listVersions(root(), one.id as RecordId));
    expect(JSON.stringify(history)).toContain("Invented donor letter");

    // Again: nothing to change.
    const again = outcomes(
      await tool("update_records", { recordIds: [one.id], edits: SET_NOTE }, w.cataloger),
    );
    expect(again.map((r) => r.outcome)).toEqual(["unchanged"]);
  });

  it("never describes a record the person can't see, even when the edit changes nothing", async () => {
    // Another site's record (the cataloger works on A1 only) and another
    // organization's, both holding the note the edit would set.
    const away = await makeObject(w, w.a, w.a2, "Invented jar elsewhere");
    const foreign = await makeObject(w, w.b, w.b1, "Invented jar abroad");
    const same = [{ field: "note", op: "set", value: "Tin." }];
    for (const check of [true, false]) {
      const done = outcomes(
        await tool(
          "update_records",
          { recordIds: [away.id, foreign.id], edits: same, check },
          w.cataloger,
        ),
      );
      expect(done.map((r) => [r.outcome, r.issues?.map((i) => i.code)])).toEqual([
        ["refused", ["unknown_record"]],
        ["refused", ["unknown_record"]],
      ]);
    }
    // A different value is refused alike, and nothing is written.
    const tried = outcomes(
      await tool("update_records", { recordIds: [away.id], edits: SET_NOTE }, w.cataloger),
    );
    expect(tried[0]?.issues?.map((i) => i.code)).toEqual(["unknown_record"]);
    expect((await read(away.id)).version).toBe(away.version);
  });

  it("can't learn a hidden record's text from a draft's own limits (independent review)", async () => {
    // A replace that grows a hidden note past a draft's 100,000 characters
    // only when it holds many "a"s: the answer must not depend on it.
    const away = {
      id: await makeAs(
        w,
        w.a,
        w.a2,
        objectDraft("Invented jar with a hidden note", {
          rights: { uri: INC },
          note: "a".repeat(150),
        }),
      ),
      version: 1,
    };
    const grow = [{ field: "note", op: "replace", find: "a", value: "§".repeat(1000) }];
    const probe = [{ field: "note", op: "replace", find: "b", value: "§".repeat(1000) }];
    for (const edits of [grow, probe]) {
      const done = outcomes(
        await tool("update_records", { recordIds: [away.id], edits }, w.cataloger),
      );
      expect(done[0]?.issues?.map((i) => i.code)).toEqual(["unknown_record"]);
    }
    expect((await read(away.id)).version).toBe(away.version);
    // The same probe on a record the person may edit does tell: so it would
    // have told of the hidden one, had the permission check come later.
    const near = await makeAs(
      w,
      w.a,
      w.a1,
      objectDraft("Invented jar with a long note", { rights: { uri: INC }, note: "a".repeat(150) }),
    );
    const told = outcomes(
      await tool("update_records", { recordIds: [near], edits: grow }, w.cataloger),
    );
    expect(told[0]?.outcome).toBe("refused");
    expect(told[0]?.issues?.map((i) => i.code)).not.toEqual(["unknown_record"]);
  });

  it("never skips an edit that doesn't apply in silence", async () => {
    const jar = await makeObject(w, w.a, w.a1, "Invented jar with one note");
    const done = outcomes(
      await tool(
        "update_records",
        {
          recordIds: [jar.id],
          edits: [
            { field: "note", op: "add", value: "Second" },
            { field: "secret", op: "set", value: "Invented shelf." },
          ],
        },
        w.cataloger,
      ),
    );
    expect(done[0]?.outcome).toBe("refused");
    expect(done[0]?.issues?.map((i) => i.code)).toEqual(["not_a_list"]);
    expect((await read(jar.id)).version).toBe(jar.version);
  });

  it("refuses a record the person may only read, as a save of it alone is", async () => {
    const jar = await makeObject(w, w.a, w.a1, "Invented jar to read");
    const alone = await w.service.updateRecord(
      { ...claudeContext({ organizationId: w.a, actor: actorOf(w.reader) }) },
      jar.id as RecordId,
      { ...(await read(jar.id)).record, fields: { note: "Changed alone." } },
      { expectedVersion: jar.version },
    );
    expect(alone.ok).toBe(false);
    for (const edits of [SET_NOTE, [{ field: "note", op: "set", value: "Tin." }]]) {
      for (const check of [true, false]) {
        const done = outcomes(
          await tool("update_records", { recordIds: [jar.id], edits, check }, w.reader),
        );
        expect(done[0]?.outcome).toBe("refused");
        expect(done[0]?.issues?.map((i) => i.code)).toEqual(["not_permitted"]);
      }
    }
    expect((await read(jar.id)).version).toBe(jar.version);
  });

  it("proposes the change of a published record under the approval step, never saves it", async () => {
    const jar = await makeObject(w, w.a, w.a1, "Invented published jar");
    await publishAs(w, w.a, jar.id, jar.version);
    ok(await w.service.changeApprovalStep(root(), true));
    try {
      const before = await read(jar.id);
      const done = outcomes(
        await tool("update_records", { recordIds: [jar.id], edits: SET_NOTE }, w.cataloger),
      );
      expect(done[0]?.outcome).toBe("proposed");
      const after = await read(jar.id);
      expect(after.version).toBe(before.version);
      expect(after.record.fields.note).toBe("Tin.");
      const change = ok(await w.service.readPendingChange(root(), done[0]?.changeId ?? ""));
      expect(change.state).toBe("pending");
    } finally {
      ok(await w.service.changeApprovalStep(root(), false));
    }
  });

  it("refuses more than 25 records, a record twice, and edits that aren't edits", async () => {
    const jar = await makeObject(w, w.a, w.a1, "Invented jar in a crowd");
    const many = Array.from(
      { length: 26 },
      (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
    );
    for (const recordIds of [many, [jar.id, jar.id], []]) {
      const out = await tool("update_records", { recordIds, edits: SET_NOTE }, w.cataloger);
      expect(out.ok ? "" : out.code).toBe("invalid_records");
    }
    const bad = await tool(
      "update_records",
      { recordIds: [jar.id], edits: [{ field: "note", op: "drop" }] },
      w.cataloger,
    );
    expect(bad.ok).toBe(false);
    expect((await read(jar.id)).version).toBe(jar.version);
  });
});

describe("change_subject (S-423)", () => {
  it("removes a value through the ordinary save, and says when a field holds one value", async () => {
    const jar = await makeObject(w, w.a, w.a1, "Invented jar with a subject");
    const added = outcomes(
      await tool(
        "change_subject",
        { recordIds: [jar.id], field: "note", value: "Lighthouses", check: true },
        w.cataloger,
      ),
    );
    expect(added[0]?.outcome).toBe("refused");
    expect(added[0]?.issues?.map((i) => i.code)).toEqual(["not_a_list"]);
    const removed = outcomes(
      await tool(
        "change_subject",
        { recordIds: [jar.id], field: "note", value: "Tin.", action: "remove" },
        w.cataloger,
      ),
    );
    expect(removed[0]?.outcome).toBe("saved");
    expect((await read(jar.id)).record.fields.note).toBeUndefined();
    const wrong = await tool(
      "change_subject",
      { recordIds: [jar.id], field: "note", value: "Tin.", action: "replace" },
      w.cataloger,
    );
    expect(wrong.ok ? "" : wrong.code).toBe("invalid_action");
  });
});

describe("publish_records (S-423)", () => {
  it("is asked first unless it only checks", () => {
    const t = toolNamed("publish_records");
    expect(callKind(t, { recordIds: [], action: "publish" })).toBe("risky");
    expect(callKind(t, { recordIds: [], action: "withdraw", check: false })).toBe("risky");
    expect(callKind(t, { recordIds: [], action: "publish", check: true })).toBe("change");
    // Every batch tool that changes records is at least a change.
    for (const name of ["update_records", "change_subject", "file_in_collection"]) {
      expect(callKind(toolNamed(name), { check: true })).toBe("change");
    }
  });

  it("checks, publishes and withdraws each through the ordinary publish, as the person may", async () => {
    const one = await makeObject(w, w.a, w.a1, "Invented jar to publish");
    const two = await makeObject(w, w.a, w.a1, "Invented second jar to publish");
    const away = await makeObject(w, w.a, w.a2, "Invented jar to publish elsewhere");
    const checked = outcomes(
      await tool(
        "publish_records",
        { recordIds: [one.id, two.id, away.id], action: "publish", check: true },
        w.manager,
      ),
    );
    expect(checked.map((r) => r.outcome)).toEqual(["would_publish", "would_publish", "refused"]);
    expect(checked[2]?.issues?.map((i) => i.code)).toEqual(["unknown_record"]);
    expect((await read(one.id)).state).not.toBe("published");

    // A cataloger may edit but not publish: refused, as publish_record is.
    const cataloger = outcomes(
      await tool("publish_records", { recordIds: [one.id], action: "publish" }, w.cataloger),
    );
    expect(cataloger[0]?.outcome).toBe("refused");
    expect((await read(one.id)).state).not.toBe("published");
    const catalogerCheck = outcomes(
      await tool(
        "publish_records",
        { recordIds: [one.id], action: "publish", check: true },
        w.cataloger,
      ),
    );
    expect(catalogerCheck[0]?.issues?.map((i) => i.code)).toEqual(["not_permitted"]);

    const published = outcomes(
      await tool(
        "publish_records",
        { recordIds: [one.id, two.id, away.id], action: "publish" },
        w.manager,
      ),
    );
    expect(published.map((r) => r.outcome)).toEqual(["published", "published", "refused"]);
    expect((await read(one.id)).state).toBe("published");
    expect((await read(away.id)).state).not.toBe("published");

    const again = outcomes(
      await tool("publish_records", { recordIds: [one.id], action: "publish" }, w.manager),
    );
    expect(again[0]?.outcome).toBe("unchanged");
    const withdrawn = outcomes(
      await tool("publish_records", { recordIds: [one.id], action: "withdraw" }, w.manager),
    );
    expect(withdrawn[0]?.outcome).toBe("withdrawn");
    expect((await read(one.id)).state).not.toBe("published");
  });

  it("leaves the approval step's rules to publish", async () => {
    const jar = await makeObject(w, w.a, w.a1, "Invented jar under review");
    ok(await w.service.changeApprovalStep(root(), true));
    try {
      const done = outcomes(
        await tool("publish_records", { recordIds: [jar.id], action: "publish" }, w.manager),
      );
      expect(done[0]?.issues?.map((i) => i.code)).toEqual(["review_required"]);
      expect((await read(jar.id)).state).not.toBe("published");
    } finally {
      ok(await w.service.changeApprovalStep(root(), false));
    }
  });
});
