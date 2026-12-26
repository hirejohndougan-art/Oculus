// Items on the site's pages and in its exhibits, when they go (T-207i):
// before one is unpublished or deleted, whoever may do that is told which
// pages and exhibits use it, on every site; a draft page is named only to
// those who edit its site; and once it is gone, the exhibit's editors have a
// notice in the bell until it is dealt with. Everything is invented.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { SiteId, UserId } from "@oculus/core";
import type { StaffNotification } from "@oculus/core/notifications";
import type { RecordPageUses } from "@oculus/service";
import { makeCareWorld, type CareWorld, type PersonName } from "./care.fixtures.js";
import { makeObject, ok, publishAs } from "./staff-api.fixtures.js";
import { previewBatchState } from "./record-batch.js";

let c: CareWorld;
const as = (user: UserId, siteId?: SiteId) => ({
  organizationId: c.w.a,
  actor: `user:${user}`,
  ...(siteId === undefined ? {} : { siteId }),
});

beforeAll(async () => {
  c = await makeCareWorld();
}, 120_000);
afterAll(() => c.close());

const page = (address: string, title: string, recordId?: string) => ({
  id: randomUUID() as string,
  title,
  address,
  blocks: [
    { type: "text", paragraphs: [`Words of ${title}.`] },
    ...(recordId === undefined
      ? []
      : [{ type: "featured", recordId, description: "An invented picture" }]),
  ],
});
const save = async (site: SiteId, changes: Record<string, unknown>, versions: object = {}) => {
  const parts = [changes.pages, changes.exhibits].flatMap((p) => (p ?? []) as { id: string }[]);
  return ok(
    await c.w.service.saveSitePageChanges(as(c.w.root), site, {
      ...changes,
      versions: { ...Object.fromEntries(parts.map((p) => [p.id, 0])), ...versions },
    }),
  );
};
const publishExhibit = async (site: SiteId, id: string) => {
  const { tag } = ok(await c.w.service.readSiteExhibit(as(c.w.root), site, id));
  ok(
    await c.w.service.publishSiteExhibit(as(c.w.root), site, id, {
      expectedDraft: tag,
    }),
  );
};
const published = async (title: string): Promise<string> => {
  const made = await makeObject(c.w, c.w.a, c.w.a1, title);
  await publishAs(c.w, c.w.a, made.id);
  return made.id;
};
const versionOf = async (id: string) =>
  ok(await c.w.service.readRecord(as(c.w.root), id as never)).version;
const uses = async (id: string, who: PersonName): Promise<RecordPageUses> => {
  const r = await c.call("GET", `/api/records/${id}/page-uses`, who);
  expect(r.status, r.body).toBe(200);
  return r.json as unknown as RecordPageUses;
};
const told = async (user: UserId): Promise<readonly StaffNotification[]> =>
  ok(await c.w.service.listNotifications(as(user))).notifications.filter(
    (n) => n.kind === "exhibit_items_gone",
  );

/** A published exhibit of two pages, its second page showing the record. */
async function exhibitWith(record: string, name: string) {
  const main = page(`/exhibits/${name.toLowerCase()}`, name);
  const inside = page(`/${name.toLowerCase()}-room`, `${name} room`, record);
  const id = randomUUID() as string;
  await save(c.w.a1, {
    pages: [main, inside],
    exhibits: [{ id, title: name, coverPageId: main.id, pageIds: [inside.id] }],
  });
  await publishExhibit(c.w.a1, id);
  return { id, main, inside };
}

describe("a record used on pages and in exhibits (T-207i)", () => {
  it("says which, before it goes: drafts by name only to those who edit the site", async () => {
    const lamp = await published("An invented signal lamp");
    expect(await uses(lamp, "manager")).toEqual({ uses: [], unnamed: [] });
    const rail = await exhibitWith(lamp, "Railroads");
    // Drafts, on this site and another.
    const plan = page("/plan", "A plan nobody has seen", lamp);
    await save(c.w.a1, { pages: [plan] });
    const elsewhere = page("/other-plan", "Another site's plan", lamp);
    await save(c.w.a2, { pages: [elsewhere] });

    const root = await uses(lamp, "root");
    expect(root.unnamed).toEqual([]);
    expect(root.uses.map((u) => [u.siteId, u.name, u.live, u.exhibit?.name])).toEqual(
      expect.arrayContaining([
        [c.w.a1, "Railroads room", true, "Railroads"],
        [c.w.a1, plan.title, false, undefined],
        [c.w.a2, elsewhere.title, false, undefined],
      ]),
    );
    // A1's manager doesn't edit A2: only how many are there.
    const manager = await uses(lamp, "manager");
    expect(manager.uses.map((u) => u.name).sort()).toEqual([plan.title, "Railroads room"]);
    expect(manager.unnamed).toEqual([{ recordId: lamp, count: 1 }]);
    expect(JSON.stringify(manager)).not.toContain("Another site");
    // Someone who may neither unpublish nor delete it is told nothing.
    expect(await uses(lamp, "reader")).toEqual({ uses: [], unnamed: [] });
    expect((await c.call("GET", `/api/records/${lamp}/page-uses`, "stranger")).json).toEqual({
      uses: [],
      unnamed: [],
    });
    expect((await c.call("GET", "/api/records/not-an-id/page-uses", "root")).status).toBe(422);

    // A set's withdrawal says the same beside each row; publishing doesn't.
    const setId = randomUUID();
    ok(
      await c.w.service.saveRecordSet(as(c.w.root, c.w.a1), setId, {
        name: "Invented set",
        shared: false,
        contents: { recordIds: [lamp] },
        expectedVersion: 0,
      }),
    );
    const look = async (action: string) =>
      ok(
        await previewBatchState(c.w.service, as(c.w.root, c.w.a1), setId, {
          action,
        }),
      ).rows[0];
    expect((await look("withdraw"))?.usedOn?.uses.map((u) => u.name)).toContain("Railroads room");
    expect(await look("publish")).not.toHaveProperty("usedOn");
    expect(rail.id).not.toBe("");
  });

  it("tells the exhibit's editors once it is gone, until it is back or taken out", async () => {
    const bell = await published("An invented depot bell");
    const clock = await published("An invented depot clock");
    const depot = await exhibitWith(bell, "Depot");
    expect(await told(c.w.manager)).toEqual([]);

    ok(
      await c.w.service.withdraw(as(c.w.root), bell as never, {
        expectedVersion: await versionOf(bell),
      }),
    );
    const [notice, ...more] = await told(c.w.manager);
    expect(more).toEqual([]);
    expect(notice).toMatchObject({
      siteId: c.w.a1,
      name: "Depot",
      count: 1,
      group: "work",
      link: `/sites/${c.w.a1}/design/exhibits/${depot.id}/overview`,
    });
    expect(await told(c.w.root)).toHaveLength(1);
    // Not those who don't edit this site's exhibits.
    for (const user of [c.w.cataloger, c.w.reader, c.w.other]) expect(await told(user)).toEqual([]);

    const at = `/api/sites/${c.w.a1}/exhibits/${depot.id}/gone-items`;
    const gone = await c.call("GET", at, "manager");
    expect(gone.json).toMatchObject({
      items: [
        {
          recordId: bell,
          title: "An invented depot bell",
          deleted: false,
          place: { kind: "page", id: depot.inside.id, name: "Depot room" },
        },
      ],
    });
    for (const who of ["cataloger", "other", "stranger"] as const)
      expect((await c.call("GET", at, who)).status).toBe(404);

    // Published again, it is back by itself, and so is the exhibit.
    await publishAs(c.w, c.w.a, bell, await versionOf(bell));
    expect(await told(c.w.manager)).toEqual([]);

    // Deleted for good: still told, with no title.
    const now = async () => ({ expectedVersion: await versionOf(bell) });
    ok(await c.w.service.withdraw(as(c.w.root), bell as never, await now()));
    ok(await c.w.service.deleteRecord(as(c.w.root), bell as never, await now()));
    expect(await told(c.w.manager)).toHaveLength(1);
    expect((await c.call("GET", at, "manager")).json).toMatchObject({
      items: [{ recordId: bell, title: null, deleted: true }],
    });
    // Another put in its place, in the draft: dealt with.
    const part = ok(await c.w.service.readSitePage(as(c.w.root), c.w.a1, depot.inside.id));
    await save(
      c.w.a1,
      {
        pages: [{ ...page("/x", "Depot room", clock), id: depot.inside.id, address: part.address }],
      },
      { [depot.inside.id]: part.version },
    );
    expect(await told(c.w.manager)).toEqual([]);
  });

  it("says nothing of a record never published, or an exhibit nobody has published", async () => {
    const quiet = (await makeObject(c.w, c.w.a, c.w.a1, "An invented quiet box")).id;
    await exhibitWith(quiet, "Quiet");
    const shown = await published("An invented shown box");
    const main = page("/exhibits/later", "Later", shown);
    const room = page("/later-room", "Later room");
    const id = randomUUID() as string;
    await save(c.w.a1, {
      pages: [main, room],
      exhibits: [{ id, title: "Later", coverPageId: main.id, pageIds: [room.id] }],
    });
    ok(
      await c.w.service.withdraw(as(c.w.root), shown as never, {
        expectedVersion: await versionOf(shown),
      }),
    );
    expect(await told(c.w.root)).toEqual([]);
  });
});
