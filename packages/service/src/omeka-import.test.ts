/**
 * Carrying out an Omeka S import plan (T-093b) against an in-memory port:
 * the order, re-runs that find records by their Omeka ID, links, publishing
 * and the old links' redirects. The real port's service checks are tested
 * with it (T-093c).
 */
import {
  defaultOmekaMapping,
  omekaPropertyUses,
  parseOmekaItem,
  parseOmekaItemSet,
  parseOmekaMedia,
  parseOmekaProperty,
  parseOmekaSite,
  planOmekaImport,
  type OmekaAssetPlan,
  type OmekaImportPlan,
  type OmekaItem,
  type OmekaItemSet,
  type OmekaMedia,
  type OmekaSite,
} from "@oculus/core/omeka";
import { describe, expect, it } from "vitest";
import {
  OMEKA_TEST_ITEMS,
  OMEKA_TEST_ITEM_SETS,
  OMEKA_TEST_MEDIA,
  OMEKA_TEST_PROPERTIES,
  OMEKA_TEST_SITES,
  OMEKA_TEST_TEMPLATE,
} from "../../core/src/omeka.fixtures.js";
import {
  runOmekaImport,
  type OmekaFoundRecord,
  type OmekaImportPort,
  type OmekaRecordDraft,
  type PortResult,
} from "./omeka-import.js";

const defined = <T>(x: T | undefined): x is T => x !== undefined;
const items = OMEKA_TEST_ITEMS.map(parseOmekaItem).filter<OmekaItem>(defined);
const itemSets = OMEKA_TEST_ITEM_SETS.map(parseOmekaItemSet).filter<OmekaItemSet>(defined);
const media = OMEKA_TEST_MEDIA.map(parseOmekaMedia).filter<OmekaMedia>(defined);
const sites = OMEKA_TEST_SITES.map(parseOmekaSite).filter<OmekaSite>(defined);
const labels = new Map(
  OMEKA_TEST_PROPERTIES.map(parseOmekaProperty)
    .filter(defined)
    .map((p) => [p.term, p.label] as const),
);
const base = defaultOmekaMapping(
  omekaPropertyUses([...items, ...itemSets, ...media], labels),
  OMEKA_TEST_TEMPLATE,
);
const mapping = {
  ...base,
  rights: {
    ...base.rights,
    statements: { "Free Use": "http://rightsstatements.org/vocab/NoC-OKLR/1.0/" },
  },
};
const plan: OmekaImportPlan = planOmekaImport({
  items,
  itemSets,
  media,
  sites,
  labels,
  files: { "31": { bytes: 10, sha256: "b".repeat(64) } },
  mapping,
  template: OMEKA_TEST_TEMPLATE,
});

interface Stored extends OmekaFoundRecord {
  readonly omekaId: number;
  readonly kind: OmekaRecordDraft["kind"];
}

/** An in-memory catalogue behind the port, with a log of what was asked. */
class FakePort implements OmekaImportPort {
  readonly records = new Map<string, Stored>();
  readonly log: string[] = [];
  redirects: { from: string; to: string }[] = [];
  refuse = new Map<string, string>();
  private next = 1;

  private answer<T>(step: string, value: () => T): PortResult<T> {
    const code = this.refuse.get(step);
    if (code !== undefined) return { ok: false, code };
    return { ok: true, value: value() };
  }

  prepare(): Promise<PortResult<void>> {
    this.log.push("prepare");
    return Promise.resolve(this.answer("prepare", () => undefined));
  }
  findByOmekaId(omekaId: number): Promise<PortResult<OmekaFoundRecord | undefined>> {
    return Promise.resolve({
      ok: true,
      value: [...this.records.values()].find((r) => r.omekaId === omekaId),
    });
  }
  read(recordId: string): Promise<PortResult<OmekaFoundRecord>> {
    const r = this.records.get(recordId);
    return Promise.resolve(
      r === undefined ? { ok: false, code: "unknown_record" } : { ok: true, value: r },
    );
  }
  create(draft: OmekaRecordDraft, omekaId: number) {
    this.log.push(`create ${draft.kind} ${String(omekaId)}`);
    return Promise.resolve(
      this.answer(`create ${String(omekaId)}`, () => {
        const recordId = `rec-${String(this.next++)}`;
        this.records.set(recordId, {
          omekaId,
          kind: draft.kind,
          recordId,
          version: 1,
          title: draft.title,
          fields: draft.fields,
          published: false,
          ...(draft.parentId === undefined ? {} : { parentId: draft.parentId }),
          ...(draft.represents === undefined ? {} : { represents: draft.represents }),
        });
        return { recordId, version: 1 };
      }),
    );
  }
  update(recordId: string, version: number, draft: OmekaRecordDraft) {
    const r = this.records.get(recordId);
    this.log.push(`update ${String(r?.omekaId)}`);
    if (r?.version !== version)
      return Promise.resolve({ ok: false as const, code: "version_conflict" });
    const next: Stored = { ...r, version: version + 1, title: draft.title, fields: draft.fields };
    this.records.set(recordId, next);
    return Promise.resolve({ ok: true as const, value: { version: next.version } });
  }
  attach(recordId: string, version: number, file: OmekaAssetPlan["file"]) {
    const r = this.records.get(recordId);
    this.log.push(`attach ${String(r?.omekaId)} ${file.path}`);
    if (r?.version !== version)
      return Promise.resolve({ ok: false as const, code: "version_conflict" });
    const fileId = `file-${file.path.slice(6)}`;
    this.records.set(recordId, { ...r, version: version + 1, fileId });
    return Promise.resolve({ ok: true as const, value: { fileId, version: version + 1 } });
  }
  publish(recordId: string, version: number) {
    const r = this.records.get(recordId);
    this.log.push(`publish ${String(r?.omekaId)}`);
    if (r?.version !== version)
      return Promise.resolve({ ok: false as const, code: "version_conflict" });
    this.records.set(recordId, { ...r, version: version + 1, published: true });
    return Promise.resolve({ ok: true as const, value: { version: version + 1 } });
  }
  readonly orders = new Map<string, readonly string[]>();
  orderScans(itemId: string, scanIds: readonly string[]) {
    this.log.push(`order ${String(this.records.get(itemId)?.omekaId)}`);
    return Promise.resolve(
      this.answer("order", () => {
        if (this.orders.has(itemId)) return false;
        this.orders.set(itemId, scanIds);
        return true;
      }),
    );
  }
  redirectsBefore() {
    return Promise.resolve({ ok: true as const, value: this.redirects.length });
  }
  saveRedirects(redirects: readonly { from: string; to: string }[]) {
    const have = new Set(this.redirects.map((r) => r.from));
    const added = redirects.filter((r) => !have.has(r.from));
    this.redirects = [...this.redirects, ...added];
    return Promise.resolve({ ok: true as const, value: added.length });
  }
  byOmeka(id: number): Stored | undefined {
    return [...this.records.values()].find((r) => r.omekaId === id);
  }
}

const options = { templateKey: "item", basePath: "/omeka", siteSlugs: ["archive"] };

describe("runOmekaImport", () => {
  it("makes collections, items filed in them, assets with their files, links, publishes, and redirects", async () => {
    const port = new FakePort();
    const result = await runOmekaImport(plan, port, options);
    expect(result).toMatchObject({
      stopped: false,
      created: 6,
      updated: 0,
      unchanged: 0,
      filesAttached: 1,
      linked: 1,
      failureCount: 0,
    });
    expect(port.log.slice(0, 7)).toEqual([
      "prepare",
      "create archival_unit 2",
      "create archival_unit 3",
      "create object 10",
      "create object 11",
      "create object 12",
      "create digital_asset 31",
    ]);
    const set = port.byOmeka(2);
    const main = port.byOmeka(10);
    const letter = port.byOmeka(11);
    expect(main?.parentId).toBe(set?.recordId);
    expect(port.byOmeka(31)).toMatchObject({ represents: main?.recordId, fileId: "file-31" });
    expect(main?.fields.related_items).toEqual([
      { recordId: letter?.recordId, label: letter?.title },
    ]);
    // Item 10 and its asset have rights (the statement) and Omeka showed them: published.
    expect(main?.published).toBe(true);
    expect(port.byOmeka(31)?.published).toBe(true);
    // The letter is private; the set and item 12 have no rights.
    expect(letter?.published).toBe(false);
    expect(set?.published).toBe(false);
    expect(result.published).toBe(2);
    expect(port.redirects).toEqual([
      { from: "/omeka/s/archive/item/10", to: `/records/${String(main?.recordId)}` },
      { from: "/omeka/item/10", to: `/records/${String(main?.recordId)}` },
      {
        from: "/omeka/files/original/def456.jpg",
        to: `/records/${String(port.byOmeka(31)?.recordId)}/files/file-31`,
      },
      {
        from: "/omeka/files/large/def456.jpg",
        to: `/records/${String(port.byOmeka(31)?.recordId)}/files/file-31`,
      },
    ]);
    expect(result.redirects).toBe(4);
  });

  it("leaves a record copied by hand as it is, and adds only what it lacks (S-1005)", async () => {
    const port = new FakePort();
    const copy = (recordId: string, title: string, published: boolean): Stored => ({
      omekaId: -1,
      kind: "object",
      recordId,
      version: 7,
      title,
      fields: { note: "Staff's own words." },
      published,
    });
    port.records.set("hand-10", copy("hand-10", "Main Street, retitled", true));
    port.records.set("hand-12", copy("hand-12", "Kept draft", false));
    const known = new Map([
      [10, { recordId: "hand-10" }],
      [12, { recordId: "hand-12" }],
    ]);
    const result = await runOmekaImport(plan, port, { ...options, known });
    expect(result).toMatchObject({ created: 4, updated: 0, alreadyHere: 2, failureCount: 0 });
    // Neither changed in any way: not retitled, filed, linked or published.
    expect(port.records.get("hand-10")).toEqual(copy("hand-10", "Main Street, retitled", true));
    expect(port.records.get("hand-12")).toEqual(copy("hand-12", "Kept draft", false));
    expect(port.byOmeka(10)).toBeUndefined();
    // Its file wasn't here, so it is added to it; its old addresses lead to it.
    expect(port.byOmeka(31)).toMatchObject({ represents: "hand-10", fileId: "file-31" });
    expect(port.redirects).toContainEqual({ from: "/omeka/item/10", to: "/records/hand-10" });

    // With the file here too, nothing is made for the item at all.
    const again = new FakePort();
    again.records.set("hand-10", copy("hand-10", "Main Street, retitled", true));
    again.records.set("scan-31", { ...copy("scan-31", "Scan", true), kind: "digital_asset" });
    const done = await runOmekaImport(plan, again, {
      ...options,
      known: new Map([
        [10, { recordId: "hand-10" }],
        [31, { recordId: "scan-31", fileId: "file-hand" }],
      ]),
    });
    expect(done).toMatchObject({ alreadyHere: 2, filesAttached: 0, failureCount: 0 });
    expect(again.byOmeka(31)).toBeUndefined();
    expect(again.redirects).toContainEqual({
      from: "/omeka/files/original/def456.jpg",
      to: "/records/scan-31/files/file-hand",
    });

    // A confirmed record that can't be read is reported, never made a second time.
    const gone = new FakePort();
    const failed = await runOmekaImport(plan, gone, { ...options, known });
    expect(gone.byOmeka(10)).toBeUndefined();
    expect(failed.failures).toContainEqual({ omekaId: 10, step: "find", code: "unknown_record" });
  });

  it("runs again without making anything twice, and keeps fields staff added", async () => {
    const port = new FakePort();
    await runOmekaImport(plan, port, options);
    const main = port.byOmeka(10);
    if (main === undefined) throw new Error("not made");
    port.records.set(main.recordId, {
      ...main,
      version: main.version + 1,
      fields: { ...main.fields, location: "Box 4" },
    });
    port.log.length = 0;
    const again = await runOmekaImport(plan, port, options);
    expect(again).toMatchObject({
      created: 0,
      updated: 0,
      unchanged: 6,
      filesAttached: 0,
      linked: 0,
      published: 0,
      redirects: 0,
    });
    expect(port.records.size).toBe(6);
    expect(port.byOmeka(10)?.fields.location).toBe("Box 4");
    expect(port.log.filter((l) => !l.startsWith("prepare"))).toEqual([]);
  });

  it("updates a record whose Omeka values changed, keeping its own fields", async () => {
    const port = new FakePort();
    await runOmekaImport(plan, port, options);
    const changedPlan: OmekaImportPlan = {
      ...plan,
      items: plan.items.map((i) => (i.omekaId === 12 ? { ...i, title: "A new title" } : i)),
    };
    const again = await runOmekaImport(changedPlan, port, options);
    expect(again).toMatchObject({ created: 0, updated: 1, unchanged: 5 });
    expect(port.byOmeka(12)?.title).toBe("A new title");
  });

  it("leaves a record where staff filed it, and one they withdrew off the public site (S-1823)", async () => {
    const port = new FakePort();
    await runOmekaImport(plan, port, options);
    const change = (omekaId: number, to: Partial<Stored>): void => {
      const r = port.byOmeka(omekaId);
      if (r === undefined) throw new Error("not made");
      port.records.set(r.recordId, { ...r, version: r.version + 1, ...to });
    };
    // Item 11 is in no item set and item 10 in set 2: staff put both in a series.
    expect(port.byOmeka(11)?.parentId).toBeUndefined();
    change(11, { parentId: "staff-series" });
    change(10, { parentId: "staff-series", published: false, withdrawn: true });
    const again = await runOmekaImport(plan, port, options);
    expect(again).toMatchObject({ updated: 0, unchanged: 6, published: 0 });
    expect(again.failures).toEqual([{ omekaId: 10, step: "publish", code: "withdrawn_here" }]);
    expect(port.byOmeka(10)?.published).toBe(false);
    // One whose title changed in Omeka stays filed where staff put it.
    const updates: OmekaRecordDraft[] = [];
    const update = port.update.bind(port);
    port.update = (id, version, draft) => {
      updates.push(draft);
      return update(id, version, draft);
    };
    await runOmekaImport(
      {
        ...plan,
        items: plan.items.map((i) => (i.omekaId === 11 ? { ...i, title: "A new title" } : i)),
      },
      port,
      options,
    );
    expect(updates.map((u) => [u.title, u.parentId])).toEqual([["A new title", "staff-series"]]);
  });

  it("stops when asked, and a second run finishes the rest", async () => {
    const port = new FakePort();
    const controller = new AbortController();
    const first = await runOmekaImport(plan, port, {
      ...options,
      signal: controller.signal,
      onProgress: (done) => {
        if (done === 3) controller.abort();
      },
    });
    expect(first).toMatchObject({ stopped: true, created: 3 });
    const second = await runOmekaImport(plan, port, options);
    expect(second).toMatchObject({ stopped: false, created: 3, unchanged: 3 });
    expect(port.records.size).toBe(6);
  });

  it("reports a record that fails and goes on; the setup failing stops everything", async () => {
    const port = new FakePort();
    port.refuse.set("create 10", "not_permitted");
    const result = await runOmekaImport(plan, port, options);
    expect(result.failures).toEqual([
      { omekaId: 10, step: "create", code: "not_permitted" },
      { omekaId: 31, step: "create", code: "item_not_imported" },
    ]);
    expect(port.byOmeka(12)).toBeDefined();
    const blocked = new FakePort();
    blocked.refuse.set("prepare", "not_permitted");
    expect(await runOmekaImport(plan, blocked, options)).toMatchObject({
      prepareFailed: "not_permitted",
      created: 0,
    });
    expect(blocked.records.size).toBe(0);
  });

  it("puts an item's files in Omeka's order, whatever their titles, once (S-878)", async () => {
    const [front] = plan.assets;
    if (front === undefined) throw new Error("no asset");
    const two: OmekaImportPlan = {
      ...plan,
      assets: [
        { ...front, title: "Zz the first in Omeka", order: 0 },
        {
          ...front,
          omekaId: 32,
          title: "Aa the second",
          order: 1,
          file: { ...front.file, path: "files/32", sha256: "c".repeat(64) },
        },
      ],
    };
    const port = new FakePort();
    const result = await runOmekaImport(two, port, options);
    expect(result.failures).toEqual([]);
    const item = port.byOmeka(10)?.recordId ?? "";
    expect(port.orders.get(item)).toEqual([port.byOmeka(31)?.recordId, port.byOmeka(32)?.recordId]);
    // An order is set before anything is published.
    expect(port.log.indexOf("order 10")).toBeLessThan(port.log.indexOf("publish 10"));
    // Run again: asked again, and an order already there (staff's) is kept.
    port.orders.set(item, ["staff's own"]);
    await runOmekaImport(two, port, options);
    expect(port.orders.get(item)).toEqual(["staff's own"]);
    // A refusal is reported and the import goes on.
    const refused = new FakePort();
    refused.refuse.set("order", "not_permitted");
    const r = await runOmekaImport(two, refused, options);
    expect(r.failures).toEqual([{ omekaId: 10, step: "order", code: "not_permitted" }]);
    expect(r.published).toBeGreaterThan(0);
  });
});
