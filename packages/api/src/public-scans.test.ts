// An item's scans for its public page (S-182, T-119): the staff connection
// lists only published digital assets on the same site that represent the
// item, in title order, and a scan names its item only when that item is
// published on the same site. The public routes read each candidate again
// through the public reader. Records are invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  listFirstScanCandidates,
  listRandomShownOnSite,
  listScanCandidates,
  representedCandidate,
} from "@oculus/db";
import {
  INC,
  actorOf,
  makeAs,
  makeObject,
  makeWorld,
  ok,
  publishAs,
  type World,
} from "./staff-api.fixtures.js";

let w: World;
let item = "";
const scans: Record<string, string> = {};

const scanOf = (title: string, representsId: string) => ({
  kind: "digital_asset",
  mediaType: "image/jpeg",
  title,
  templateKey: "t-asset",
  fields: { rights: { uri: INC } },
  represents: representsId,
});

beforeAll(async () => {
  w = await makeWorld();
  ok(
    await w.service.saveDublinCoreMapping(
      { organizationId: w.a, actor: actorOf(w.root) },
      "t-asset",
      { entries: [{ field: "rights", term: "rights" }] },
      { expectedVersion: 0 },
    ),
  );
  const made = await makeObject(w, w.a, w.a1, "An invented early history");
  item = made.id;
  await publishAs(w, w.a, item);
  // Made out of order: listed by title.
  scans.two = await makeAs(w, w.a, w.a1, scanOf("DS9C1N0001-2", item));
  scans.one = await makeAs(w, w.a, w.a1, scanOf("DS9C1N0001-1", item));
  scans.draft = await makeAs(w, w.a, w.a1, scanOf("DS9C1N0001-3", item));
  await publishAs(w, w.a, scans.two);
  await publishAs(w, w.a, scans.one);
}, 120_000);

afterAll(async () => {
  await w.db.close();
  await w.testDb.drop();
});

describe("an item's scans (S-182)", () => {
  it("lists the item's published scans on its site, in title order, never a draft", async () => {
    expect(await listScanCandidates(w.db, w.a, w.a1, item)).toEqual([scans.one, scans.two]);
  });

  it("names the first published scan of each of several records in one query (S-427)", async () => {
    const other = (await makeObject(w, w.a, w.a1, "An invented other history")).id;
    const first = await listFirstScanCandidates(w.db, w.a, w.a1, [item, other, "x"]);
    expect([...first]).toEqual([[item, scans.one]]);
    expect((await listFirstScanCandidates(w.db, w.a, w.a2, [item])).size).toBe(0);
    expect((await listFirstScanCandidates(w.db, w.a, w.a1, [])).size).toBe(0);
  });

  it("lists nothing on another site, or for a record no scan represents", async () => {
    expect(await listScanCandidates(w.db, w.a, w.a2, item)).toEqual([]);
    expect(await listScanCandidates(w.db, w.a, w.a1, scans.one ?? "")).toEqual([]);
  });

  it("names a scan's item only when the item is published on the same site", async () => {
    expect(await representedCandidate(w.db, w.a, w.a1, scans.one ?? "")).toBe(item);
    expect(await representedCandidate(w.db, w.a, w.a2, scans.one ?? "")).toBeUndefined();
    expect(await representedCandidate(w.db, w.a, w.a1, item)).toBeUndefined();
  });

  it("refuses IDs that aren't IDs", async () => {
    await expect(listScanCandidates(w.db, w.a, w.a1, "x")).rejects.toThrow(RangeError);
    await expect(listScanCandidates(w.db, w.a, w.a1, item, 0)).rejects.toThrow(RangeError);
  });

  it("picks random records only of the site's own, at most the number asked (S-189)", async () => {
    expect((await listRandomShownOnSite(w.db, w.a, w.a1, 3)).length).toBeLessThanOrEqual(3);
    expect(await listRandomShownOnSite(w.db, w.a, w.a2, 3)).not.toContain(item);
    await expect(listRandomShownOnSite(w.db, w.a, w.a1, 0)).rejects.toThrow(TypeError);
  });
});
