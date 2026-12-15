// S-437b (D-430; migration 0546): a digital asset's image files keep their
// adjustments as a recipe per file, never written into the file. Who may
// change them, every way a change is asked for, the change log, and the
// public file read carrying the recipe. Every record here is invented.
import { createHash, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { UserId } from "@oculus/core";
import { insertStoredFile, readPublicRecordFiles, sql } from "@oculus/db";
import {
  INC,
  actorOf,
  makeAs,
  makeWorld,
  ok,
  publishAs,
  type World,
} from "./staff-api.fixtures.js";

let w: World;
let asset = "";
let other = "";
const files: string[] = [];
let textFile = "";
let attached = 0;

const as = (who: UserId) => ({ organizationId: w.a, actor: actorOf(who) });

async function attach(recordId: string, mediaType: string, name: string): Promise<string> {
  const id = randomUUID();
  await w.db.transaction((tx) =>
    insertStoredFile(tx, {
      organizationId: w.a,
      id,
      recordId: recordId as never,
      sha256: createHash("sha256").update(id).digest("hex"),
      size: 1000,
      mediaType,
      claimedType: null,
      name,
      createdBy: actorOf(w.root),
      // Oldest first, in the order attached.
      createdAt: new Date(Math.floor(Date.now() / 1000) * 1000 + 1000 * attached++),
    }),
  );
  return id;
}

beforeAll(async () => {
  w = await makeWorld();
  asset = await makeAs(w, w.a, w.a1, {
    kind: "digital_asset",
    mediaType: "image/jpeg",
    title: "Invented cemetery scans, scanned upside down",
    templateKey: "t-asset",
    fields: { rights: { uri: INC } },
  });
  other = await makeAs(w, w.a, w.a1, {
    kind: "archival_unit",
    level: "file",
    title: "An invented box",
    templateKey: "t-unit",
    fields: { rights: { uri: INC } },
  });
  files.push(await attach(asset, "image/jpeg", "scan-01.jpg"));
  files.push(await attach(asset, "image/png", "scan-02.png"));
  textFile = await attach(asset, "text/plain", "notes.txt");
}, 120_000);

afterAll(async () => {
  await w.db.close();
  await w.testDb.drop();
});

describe("image adjustments (S-437b)", () => {
  it("lists the asset's image files with no adjustments at first", async () => {
    const view = ok(await w.service.imageAdjustments(as(w.cataloger), asset));
    expect(view.canAdjust).toBe(true);
    expect(view.files.map((f) => f.fileId)).toEqual(files);
    expect(view.files.every((f) => f.adjust === null && f.adjustedAt === null)).toBe(true);
    // A reader sees them but may not change them.
    expect(ok(await w.service.imageAdjustments(as(w.reader), asset)).canAdjust).toBe(false);
  });

  it("turns every picture of the item half way with one step, and back", async () => {
    const turned = ok(
      await w.service.setImageAdjustments(as(w.cataloger), asset, {
        all: true,
        steps: ["rotate_180"],
      }),
    );
    expect(turned.files.map((f) => f.adjust?.turns)).toEqual([2, 2]);
    expect(turned.files.every((f) => f.adjustedAt !== null)).toBe(true);
    // Two more half turns on one file: back to no change, stored as none.
    const back = ok(
      await w.service.setImageAdjustments(as(w.cataloger), asset, {
        fileId: files[0],
        steps: ["rotate_180"],
      }),
    );
    expect(back.files[0]?.adjust).toBeNull();
    expect(back.files[1]?.adjust?.turns).toBe(2);
  });

  it("sets a whole recipe, then resets it, logging each change with its recipe", async () => {
    const set = ok(
      await w.service.setImageAdjustments(as(w.cataloger), asset, {
        fileId: files[1],
        adjust: { turns: 1, crop: { x: 0, y: 0, width: 10, height: 20 }, invert: true },
      }),
    );
    expect(set.files[1]?.adjust).toMatchObject({ turns: 1, invert: true, crop: { width: 10 } });
    // Steps on a cropped picture: the screen must send the whole recipe.
    expect(
      await w.service.setImageAdjustments(as(w.cataloger), asset, {
        fileId: files[1],
        steps: ["rotate_left"],
      }),
    ).toMatchObject({ ok: false, issues: [{ code: "crop_set" }] });
    const reset = ok(
      await w.service.setImageAdjustments(as(w.cataloger), asset, { all: true, reset: true }),
    );
    expect(reset.files.every((f) => f.adjust === null)).toBe(true);
    // Resetting again changes nothing and logs nothing.
    ok(await w.service.setImageAdjustments(as(w.cataloger), asset, { all: true, reset: true }));
    const log = await w.db.rows<{ file_id: string; recipe: unknown }>(sql`
      SELECT file_id::text AS file_id, recipe FROM public.image_adjustment_events
      WHERE organization_id = ${w.a}::uuid AND record_id = ${asset}::uuid
      ORDER BY occurred_at, id`);
    expect(log.map((e) => [e.file_id === files[0] ? 0 : 1, e.recipe])).toEqual([
      [0, { turns: 2 }],
      [1, { turns: 2 }],
      [0, null],
      [1, { turns: 1, crop: { x: 0, y: 0, width: 10, height: 20 }, invert: true }],
      [1, null],
    ]);
  });

  it("lists each change in the audit trail, newest first, and pages past it (S-437b5)", async () => {
    const root = as(w.root);
    const trail = ok(await w.service.auditTrail(root, { record: asset, limit: 2 }));
    expect(trail.entries).toMatchObject([
      { type: "image_adjustment", reset: true, recordId: asset, fileId: files[1], adjust: null },
      {
        type: "image_adjustment",
        reset: false,
        recordId: asset,
        fileId: files[1],
        adjust: { turns: 1, flip: false, invert: true, crop: { width: 10, height: 20 } },
      },
    ]);
    expect(trail.next).toMatch(/_i[0-9a-f-]{36}$/);
    const next = ok(
      await w.service.auditTrail(root, { record: asset, limit: 10, after: trail.next ?? "" }),
    );
    const adjustments = next.entries.filter((e) => e.type === "image_adjustment");
    expect(adjustments).toHaveLength(3);
    expect(adjustments.map((e) => ("reset" in e ? e.reset : undefined))).toEqual([
      true,
      false,
      false,
    ]);
  });

  it("refuses bad requests, other files and other records, and people who may not", async () => {
    const bad = [
      {},
      { all: true },
      { fileId: files[0], all: true, reset: true },
      { all: false, reset: true },
      { all: true, reset: false },
      { all: true, reset: true, steps: ["rotate_left"] },
      { all: true, extra: 1, reset: true },
    ];
    for (const request of bad) {
      expect(
        await w.service.setImageAdjustments(as(w.cataloger), asset, request),
        JSON.stringify(request),
      ).toMatchObject({ ok: false, issues: [{ code: "invalid_request" }] });
    }
    expect(
      await w.service.setImageAdjustments(as(w.cataloger), asset, {
        all: true,
        steps: ["spin"],
      }),
    ).toMatchObject({ ok: false, issues: [{ code: "invalid_steps" }] });
    expect(
      await w.service.setImageAdjustments(as(w.cataloger), asset, {
        all: true,
        adjust: { turns: 5 },
      }),
    ).toMatchObject({ ok: false, issues: [{ code: "bad_turns", path: ["adjust", "turns"] }] });
    // A file that isn't one of its pictures.
    for (const fileId of [textFile, randomUUID()]) {
      expect(
        await w.service.setImageAdjustments(as(w.cataloger), asset, { fileId, reset: true }),
      ).toMatchObject({ ok: false, issues: [{ code: "unknown_file" }] });
    }
    expect(
      await w.service.setImageAdjustments(as(w.cataloger), other, { all: true, reset: true }),
    ).toMatchObject({ ok: false, issues: [{ code: "not_an_asset" }] });
    expect(
      await w.service.setImageAdjustments(as(w.reader), asset, { all: true, reset: true }),
    ).toMatchObject({ ok: false, issues: [{ code: "not_permitted" }] });
    // Out of sight: no such record.
    const stranger = await w.service.imageAdjustments(
      { organizationId: w.b, actor: actorOf(w.stranger) },
      asset,
    );
    expect(stranger.ok).toBe(false);
  });

  it("on a published asset, takes the right to change what the public sees, and shows it publicly", async () => {
    await publishAs(w, w.a, asset);
    // The cataloger may edit but not publish on A1.
    expect(
      await w.service.setImageAdjustments(as(w.cataloger), asset, {
        fileId: files[0],
        steps: ["rotate_right"],
      }),
    ).toMatchObject({ ok: false });
    ok(
      await w.service.setImageAdjustments(as(w.manager), asset, {
        fileId: files[0],
        steps: ["rotate_right"],
      }),
    );
    const shown = await readPublicRecordFiles(w.db, w.a, w.a1, asset as never);
    const first = shown.find((f) => f.id === files[0]);
    expect(first?.adjust).toMatchObject({ turns: 1, flip: false });
    expect(shown.find((f) => f.id === files[1])?.adjust).toBeUndefined();
  });

  it("keeps the database's own rules: only an image of a digital asset, the log append-only", async () => {
    await expect(
      w.db.execute(sql`
        INSERT INTO public.image_adjustments (organization_id, file_id, record_id, recipe, adjusted_by)
        VALUES (${w.a}::uuid, ${textFile}::uuid, ${asset}::uuid, '{"turns":1}'::jsonb, ${w.root}::uuid)`),
    ).rejects.toMatchObject({ constraint: "image_adjustments_image_file" });
    await expect(
      w.db.execute(sql`
        INSERT INTO public.image_adjustments (organization_id, file_id, record_id, recipe, adjusted_by)
        VALUES (${w.a}::uuid, ${files[1] ?? ""}::uuid, ${asset}::uuid, '[1]'::jsonb, ${w.root}::uuid)`),
    ).rejects.toMatchObject({ constraint: "image_adjustments_recipe_object" });
    await expect(
      w.db.execute(
        sql`DELETE FROM public.image_adjustment_events WHERE organization_id = ${w.a}::uuid`,
      ),
    ).rejects.toMatchObject({ constraint: "image_adjustment_events_append_only" });
  });
});
