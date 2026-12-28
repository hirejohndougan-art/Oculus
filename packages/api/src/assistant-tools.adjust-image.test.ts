// S-437c (D-430, D-434): the Claude connection's adjust_image lists a
// digital asset's pictures as a read, and every change is a risky call
// (asked first): a published item's pictures change on the public site at
// once. Every record here is invented.
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { insertStoredFile, loadSecretKeyring } from "@oculus/db";
import { ASSISTANT_TOOLS, callKind, claudeContext, type ToolOutcome } from "./assistant-tools.js";
import { INC, actorOf, makeAs, makeWorld, ok, type World } from "./staff-api.fixtures.js";

let w: World;
let asset = "";
let file = "";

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
  asset = await makeAs(w, w.a, w.a1, {
    kind: "digital_asset",
    mediaType: "image/jpeg",
    title: "Invented scans, upside down",
    templateKey: "t-asset",
    fields: { rights: { uri: INC } },
  });
  file = randomUUID();
  await w.db.transaction((tx) =>
    insertStoredFile(tx, {
      organizationId: w.a,
      id: file,
      recordId: asset as never,
      sha256: createHash("sha256").update(file).digest("hex"),
      size: 1000,
      mediaType: "image/jpeg",
      claimedType: null,
      name: "scan-01.jpg",
      createdBy: actorOf(w.root),
      createdAt: new Date(Math.floor(Date.now() / 1000) * 1000),
    }),
  );
}, 120_000);

afterAll(async () => {
  await w.db.close();
  await w.testDb.drop();
});

const tool = ASSISTANT_TOOLS.find((t) => t.name === "adjust_image");

async function run(input: Record<string, unknown>): Promise<ToolOutcome> {
  if (tool === undefined) throw new Error("no adjust_image");
  const context = {
    ...claudeContext({ organizationId: w.a, actor: actorOf(w.root) }),
    assistantVia: "connector" as const,
  };
  return tool.run(w.service, context, input);
}

describe("adjust_image (S-437c)", () => {
  it("is a read to list, and risky for any change", () => {
    if (tool === undefined) throw new Error("no adjust_image");
    expect(tool.kind).toBe("read");
    expect(callKind(tool, { recordId: asset })).toBe("read");
    for (const change of [
      { fileId: file, steps: ["rotate_180"] },
      { all: true, reset: true },
      { fileId: file, adjust: { turns: 2 } },
    ]) {
      expect(callKind(tool, { recordId: asset, ...change })).toBe("risky");
    }
  });

  it("lists the pictures, turns them all half way, and resets one", async () => {
    const listed = await run({ recordId: asset });
    expect(listed).toMatchObject({ ok: true, value: { files: [{ fileId: file, adjust: null }] } });
    const turned = await run({ recordId: asset, all: true, steps: ["rotate_180"] });
    expect(turned).toMatchObject({ ok: true, value: { files: [{ adjust: { turns: 2 } }] } });
    const reset = await run({ recordId: asset, fileId: file, reset: true });
    expect(reset).toMatchObject({ ok: true, value: { files: [{ adjust: null }] } });
  });

  it("passes the service's refusals on", async () => {
    const bad = await run({ recordId: asset, fileId: file, steps: ["spin"] });
    expect(bad).toMatchObject({ ok: false });
    const both = await run({ recordId: asset, all: true, fileId: file, reset: true });
    expect(both).toMatchObject({ ok: false });
  });
});

describe("set_image_rights (T-158b2)", () => {
  const rights = ASSISTANT_TOOLS.find((t) => t.name === "set_image_rights");

  it("is a read to look, and risky to change", () => {
    if (rights === undefined) throw new Error("no set_image_rights");
    expect(callKind(rights, { siteId: w.a1 })).toBe("read");
    expect(callKind(rights, { siteId: w.a1, largestSide: 1000 })).toBe("risky");
    expect(callKind(rights, { recordId: asset, watermark: null })).toBe("risky");
  });

  it("reads and sets a record's, and refuses two targets", async () => {
    if (rights === undefined) throw new Error("no set_image_rights");
    const context = {
      ...claudeContext({ organizationId: w.a, actor: actorOf(w.root) }),
      assistantVia: "connector" as const,
    };
    const set = await rights.run(w.service, context, { recordId: asset, largestSide: 1000 });
    expect(set).toMatchObject({ ok: true, value: { largestSide: 1000, watermark: null } });
    const read = await rights.run(w.service, context, { recordId: asset });
    expect(read).toMatchObject({ ok: true, value: { applies: { largestSide: 1000 } } });
    const both = await rights.run(w.service, context, { recordId: asset, siteId: w.a1 });
    expect(both).toMatchObject({ ok: false });
    // One left out stays as set: a new size doesn't take the watermark off (S-1500).
    const watermark = { kind: "name", position: "center", opacity: 40 };
    await rights.run(w.service, context, { recordId: asset, watermark });
    const smaller = await rights.run(w.service, context, { recordId: asset, largestSide: 800 });
    expect(smaller).toMatchObject({ ok: true, value: { largestSide: 800, watermark } });
    const none = await rights.run(w.service, context, { recordId: asset, watermark: null });
    expect(none).toMatchObject({ ok: true, value: { largestSide: 800, watermark: null } });
  });
});
