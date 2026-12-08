// T-132b (D-403): the Claude connection's update_record hides a digital
// asset's files from the public, or shows them again, and such a call is a
// risky one (asked first) whatever the organization's confirm setting.
// Every record here is invented.
import { randomBytes } from "node:crypto";
import { loadSecretKeyring } from "@oculus/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { UserId } from "@oculus/core";
import {
  ASSISTANT_TOOLS,
  callKind,
  claudeContext,
  needsConfirm,
  type ToolOutcome,
} from "./assistant-tools.js";
import { INC, actorOf, makeAs, makeWorld, ok, type World } from "./staff-api.fixtures.js";

let w: World;
let asset = "";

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
          confirm: "risky_only",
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
  asset = await makeAs(w, w.a, w.a1, {
    kind: "digital_asset",
    mediaType: "text/plain",
    title: "An invented hidden letter",
    templateKey: "t-asset",
    fields: { rights: { uri: INC } },
  });
}, 120_000);

afterAll(async () => {
  await w.db.close();
  await w.testDb.drop();
});

const update = ASSISTANT_TOOLS.find((t) => t.name === "update_record");

async function run(input: Record<string, unknown>, who: UserId = w.root): Promise<ToolOutcome> {
  if (update === undefined) throw new Error("no update_record");
  const context = {
    ...claudeContext({ organizationId: w.a, actor: actorOf(who) }),
    assistantVia: "connector" as const,
  };
  return update.run(w.service, context, input);
}

describe("update_record's hidden (T-132b)", () => {
  it("is a risky call only when hidden is given, never less than its own kind", () => {
    if (update === undefined) throw new Error("no update_record");
    expect(update.kind).toBe("change");
    expect(callKind(update, { recordId: asset, draft: {} })).toBe("change");
    expect(callKind(update, { recordId: asset, hidden: true })).toBe("risky");
    expect(callKind(update, { recordId: asset, hidden: "no" })).toBe("risky");
    expect(callKind(update, null)).toBe("change");
    // Asked first even where only risky changes are asked.
    expect(needsConfirm(callKind(update, { hidden: false }), "risky_only")).toBe(true);
    const publish = ASSISTANT_TOOLS.find((t) => t.name === "publish_record");
    if (publish === undefined) throw new Error("no publish_record");
    expect(callKind(publish, {})).toBe("risky");
  });

  it("hides and shows an asset, alone or with a draft, as the person may", async () => {
    expect(await run({ recordId: asset, hidden: true })).toMatchObject({
      ok: true,
      value: { recordId: asset, hidden: true },
    });
    expect(
      ok(await w.service.assetHidden({ organizationId: w.a, actor: actorOf(w.root) }, asset)),
    ).toMatchObject({ hidden: true });
    // The cataloger's Claude may hide but never show again (records.publish).
    expect(await run({ recordId: asset, hidden: false }, w.cataloger)).toMatchObject({
      ok: false,
      code: "not_permitted",
    });
    expect(await run({ recordId: asset, hidden: false })).toMatchObject({
      ok: true,
      value: { hidden: false, hiddenAt: null },
    });
    // With a draft: saved first, then hidden.
    const read = ok(
      await w.service.readRecord({ organizationId: w.a, actor: actorOf(w.root) }, asset as never),
    );
    const out = await run({
      recordId: asset,
      expectedVersion: read.version,
      draft: { ...read.record, title: "An invented hidden letter, renamed" },
      hidden: true,
    });
    expect(out).toMatchObject({ ok: true, value: { recordId: asset, hidden: true } });
  });

  it("refuses a hidden that isn't true or false, and a call with nothing to do", async () => {
    expect(await run({ recordId: asset, hidden: "yes" })).toMatchObject({
      ok: false,
      code: "invalid_request",
    });
    expect(await run({ recordId: asset })).toMatchObject({ ok: false, code: "invalid_request" });
    // A draft without the version it was read at is refused before anything is saved.
    expect(await run({ recordId: asset, draft: {}, hidden: true })).toMatchObject({
      ok: false,
      code: "invalid_request",
      issues: [{ path: ["expectedVersion"] }],
    });
  });

  it("says when the draft was saved but hiding was refused", async () => {
    const mine = await makeAs(w, w.a, w.a1, {
      kind: "digital_asset",
      mediaType: "text/plain",
      title: "An invented letter to show",
      templateKey: "t-asset",
      fields: { rights: { uri: INC } },
    });
    ok(
      await w.service.setAssetHidden({ organizationId: w.a, actor: actorOf(w.root) }, mine, {
        hidden: true,
      }),
    );
    const read = ok(
      await w.service.readRecord({ organizationId: w.a, actor: actorOf(w.root) }, mine as never),
    );
    const out = await run(
      {
        recordId: mine,
        expectedVersion: read.version,
        draft: { ...read.record, title: "An invented letter, renamed" },
        hidden: false,
      },
      w.cataloger,
    );
    expect(out).toMatchObject({
      ok: false,
      code: "partly_refused",
      issues: [{ code: "partly_refused" }, { code: "not_permitted" }],
    });
  });

  it("refuses a record that isn't an asset", async () => {
    const object = await makeAs(w, w.a, w.a1, {
      kind: "object",
      title: "An invented chair",
      templateKey: "t-object",
      fields: { rights: { uri: INC } },
    });
    expect(await run({ recordId: object, hidden: true })).toMatchObject({
      ok: false,
      code: "not_an_asset",
    });
  });
});
