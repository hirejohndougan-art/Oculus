// T-158b (D-432; migration 0451): image rights (a largest public side and
// a watermark) set for a site or a record, the nearest applying to a
// digital asset's pictures (the asset, the item it represents, the item's
// collection, the site), carried to the public reader with each file; who
// may set them; the change log; the database's own rules. Every record
// here is invented.
import { createHash, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { UserId } from "@oculus/core";
import { effectiveImageRights, insertStoredFile, readPublicRecordFiles, sql } from "@oculus/db";
import {
  INC,
  actorOf,
  makeAs,
  makeWorld,
  objectDraft,
  ok,
  publishAs,
  type World,
} from "./staff-api.fixtures.js";

let w: World;
let unit = "";
let item = "";
let asset = "";

const as = (who: UserId) => ({ organizationId: w.a, actor: actorOf(who) });
const WATERMARK = { kind: "name", position: "bottom_right", opacity: 40 };

beforeAll(async () => {
  w = await makeWorld();
  unit = await makeAs(w, w.a, w.a1, {
    kind: "archival_unit",
    level: "collection",
    title: "An invented collection",
    templateKey: "t-unit",
    fields: { rights: { uri: INC } },
  });
  item = await makeAs(w, w.a, w.a1, { ...objectDraft("An invented map"), parentId: unit });
  asset = await makeAs(w, w.a, w.a1, {
    kind: "digital_asset",
    mediaType: "image/jpeg",
    title: "An invented scan of the map",
    templateKey: "t-asset",
    fields: { rights: { uri: INC } },
    represents: item,
  });
  const id = randomUUID();
  await w.db.transaction((tx) =>
    insertStoredFile(tx, {
      organizationId: w.a,
      id,
      recordId: asset as never,
      sha256: createHash("sha256").update(id).digest("hex"),
      size: 1000,
      mediaType: "image/jpeg",
      claimedType: null,
      name: "map.jpg",
      createdBy: actorOf(w.root),
      createdAt: new Date(Math.floor(Date.now() / 1000) * 1000),
    }),
  );
  for (const r of [unit, item, asset]) await publishAs(w, w.a, r);
}, 120_000);

afterAll(async () => {
  await w.db.close();
  await w.testDb.drop();
});

const applying = () => effectiveImageRights(w.db, w.a, w.a1, asset as never);
const shown = async () => (await readPublicRecordFiles(w.db, w.a, w.a1, asset as never))[0];

describe("image rights (T-158b)", () => {
  it("applies none at first: full size, no watermark", async () => {
    expect(await applying()).toEqual({});
    const file = await shown();
    expect(file?.largestSide).toBeUndefined();
    expect(file?.watermark).toBeUndefined();
    expect(ok(await w.service.imageRights(as(w.reader), { recordId: asset }))).toMatchObject({
      largestSide: null,
      watermark: null,
      setAt: null,
      canChange: false,
    });
  });

  it("takes the nearest: the site's, then the collection's, the item's, the asset's own", async () => {
    ok(
      await w.service.setImageRights(
        as(w.manager),
        { siteId: w.a1 },
        {
          largestSide: 2000,
          watermark: WATERMARK,
        },
      ),
    );
    expect(await applying()).toEqual({ largestSide: 2000, watermark: WATERMARK });
    ok(await w.service.setImageRights(as(w.manager), { recordId: unit }, { largestSide: 1200 }));
    expect(await applying()).toEqual({ largestSide: 1200 });
    ok(await w.service.setImageRights(as(w.manager), { recordId: item }, { largestSide: 800 }));
    expect(await applying()).toEqual({ largestSide: 800 });
    ok(
      await w.service.setImageRights(
        as(w.manager),
        { recordId: asset },
        {
          watermark: { ...WATERMARK, kind: "logo" },
        },
      ),
    );
    expect(await applying()).toEqual({ watermark: { ...WATERMARK, kind: "logo" } });
    const file = await shown();
    expect(file?.largestSide).toBeUndefined();
    expect(file?.watermark).toEqual({ ...WATERMARK, kind: "logo" });
    // Cleared on the asset: the item's again, carried to the public reader.
    ok(
      await w.service.setImageRights(
        as(w.manager),
        { recordId: asset },
        {
          largestSide: null,
          watermark: null,
        },
      ),
    );
    expect((await shown())?.largestSide).toBe(800);
  });

  it("logs every change, and nothing when nothing changed", async () => {
    const before = await w.db.rows<{ n: number }>(
      sql`SELECT count(*)::int AS n FROM public.image_rights_events WHERE organization_id = ${w.a}::uuid`,
    );
    ok(await w.service.setImageRights(as(w.manager), { recordId: item }, { largestSide: 800 }));
    const after = await w.db.rows<{ n: number }>(
      sql`SELECT count(*)::int AS n FROM public.image_rights_events WHERE organization_id = ${w.a}::uuid`,
    );
    expect(after[0]?.n).toBe(before[0]?.n);
    expect(before[0]?.n).toBe(5);
    await expect(w.db.execute(sql`DELETE FROM public.image_rights_events`)).rejects.toMatchObject({
      constraint: "image_rights_events_append_only",
    });
  });

  it("refuses bad settings, the wrong people and the wrong things", async () => {
    expect(
      await w.service.setImageRights(as(w.manager), { recordId: item }, { largestSide: 100 }),
    ).toMatchObject({ ok: false, issues: [{ code: "bad_largest_side" }] });
    expect(
      await w.service.setImageRights(
        as(w.manager),
        { recordId: item },
        {
          watermark: { kind: "name", position: "middle", opacity: 5 },
        },
      ),
    ).toMatchObject({ ok: false, issues: [{ code: "bad_watermark" }, { code: "bad_watermark" }] });
    expect(
      await w.service.setImageRights(as(w.manager), { recordId: item }, { size: 1 }),
    ).toMatchObject({ ok: false, issues: [{ code: "invalid_request" }] });
    // A cataloger edits but doesn't publish: may read, not change.
    expect(ok(await w.service.imageRights(as(w.cataloger), { recordId: item })).canChange).toBe(
      false,
    );
    expect(
      await w.service.setImageRights(as(w.cataloger), { recordId: item }, { largestSide: 900 }),
    ).toMatchObject({ ok: false, issues: [{ code: "not_permitted" }] });
    expect(
      await w.service.setImageRights(as(w.cataloger), { siteId: w.a1 }, { largestSide: 900 }),
    ).toMatchObject({ ok: false, issues: [{ code: "unknown_site" }] });
    // Another organization's site, or one out of reach: no such site.
    expect(
      await w.service.imageRights(
        { organizationId: w.b, actor: actorOf(w.stranger) },
        {
          siteId: w.a1,
        },
      ),
    ).toMatchObject({ ok: false, issues: [{ code: "unknown_site" }] });
    expect(await w.service.imageRights(as(w.manager), { both: true })).toMatchObject({
      ok: false,
      issues: [{ code: "invalid_request" }],
    });
  });

  it("keeps the database's own rules", async () => {
    await expect(
      w.db.execute(sql`
        INSERT INTO public.image_rights (organization_id, target_kind, target_id, largest_side, set_by)
        VALUES (${w.a}::uuid, 'site', ${randomUUID()}::uuid, 500, ${w.root}::uuid)`),
    ).rejects.toMatchObject({ constraint: "image_rights_target" });
    await expect(
      w.db.execute(sql`
        INSERT INTO public.image_rights (organization_id, target_kind, target_id, largest_side, set_by)
        VALUES (${w.a}::uuid, 'record', ${unit}::uuid, 50, ${w.root}::uuid)`),
    ).rejects.toMatchObject({ constraint: "image_rights_largest_side" });
  });
});
