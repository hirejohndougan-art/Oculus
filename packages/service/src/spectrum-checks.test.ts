// The smaller Spectrum gaps through the service (S-634, D-694): treatments
// to look at again, valuations past their day, one check for objects booked
// twice across uses, exhibitions, loans and the reading room, a loan's venue
// and assessment, an acquisition's authoriser and funding, and a place's
// environment and security. Every person, place and record is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  newOrganizationId,
  newRecordId,
  type Issue,
  type OrganizationId,
  type RecordId,
  type SiteId,
  type UserId,
  type Validated,
} from "@oculus/core";
import {
  insertOrganization,
  insertTemplateVersion,
  migrate,
  openDatabase,
  type Database,
  type Row,
  type Sql,
} from "@oculus/db";
import { freshDatabase, type TestDatabase } from "../../db/src/test-database.fixtures.js";
import { createService, type RecordService, type ServiceResult } from "./service.js";
import { actorOf, grant, makeSite, people, type People } from "./people.fixtures.js";

let test: TestDatabase;
let db: Database;
let service: RecordService;
let folks: People;
let org: OrganizationId;
let site: SiteId;
let manager: UserId;
let cataloger: UserId;
let reader: UserId;
let far: UserId;
const ids: Record<string, RecordId> = {};

function ok<T>(result: Validated<T> | ServiceResult<T> | undefined): T {
  if (result === undefined) throw new Error("not found");
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return result.value;
}
const codes = (r: { ok: boolean; issues?: readonly Issue[] }): string[] =>
  r.ok ? [] : (r.issues ?? []).map((i) => i.code);
const as = (who: UserId) => ({ organizationId: org, actor: actorOf(who) });
const here = (who: UserId) => ({ ...as(who), siteId: site });
const day = (n: number): string => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

/** A new object of the first site (or `at`). */
async function object(title: string, at: SiteId = site): Promise<RecordId> {
  return ok(
    await service.createRecord(
      { ...as(folks.root), siteId: at },
      { kind: "object", title, templateKey: "t-any", fields: {} },
    ),
  ).record.id;
}

const loanBody = (items: readonly unknown[], extra: Record<string, unknown> = {}) => ({
  direction: "out",
  number: "LO-1",
  agentId: ids.borrower,
  beginOn: day(10),
  endOn: day(40),
  status: "requested",
  statusOn: day(-1),
  items,
  ...extra,
});

const bookings = async (
  who: UserId,
  recordIds: readonly unknown[],
  from: string,
  to: string,
  extra: Record<string, unknown> = {},
) => ok(await service.recordBookings(as(who), { recordIds, from, to, ...extra }));

beforeAll(async () => {
  test = await freshDatabase();
  await migrate({ connectionString: test.url });
  db = openDatabase(test.url, { max: 4 });
  service = createService(db);
  const holding = newOrganizationId();
  ok(await insertOrganization(db, { id: holding, name: "Invented Holding Society" }));
  folks = await people(db, holding);
  org = newOrganizationId();
  ok(await insertOrganization(db, { id: org, name: "Invented Museum" }));
  ok(
    await insertTemplateVersion(db, {
      key: "t-any",
      organizationId: org,
      label: "Any",
      appliesTo: ["object", "agent", "place"],
      fields: [
        {
          key: "description",
          label: "Description",
          kind: "text",
          required: false,
          repeatable: false,
          visibility: "public",
          inherited: false,
        },
      ],
    }),
  );
  site = await makeSite(service, folks.root, org, "Invented site");
  const otherSite = await makeSite(service, folks.root, org, "Invented other site");
  const person = async (name: string, role: string, at: SiteId) => {
    const userId = await folks.member(org, name);
    await grant(service, folks.root, org, { userId, role, siteId: at });
    return userId;
  };
  manager = await person("manager", "site_manager", site);
  cataloger = await person("cataloger", "cataloger", site);
  reader = await person("reader", "read_only", site);
  far = await person("far", "site_manager", otherSite);
  const make = async (draft: Record<string, unknown>) =>
    ok(
      await service.createRecord(
        { ...as(folks.root), siteId: site },
        { templateKey: "t-any", fields: {}, ...draft },
      ),
    ).record.id;
  ids.borrower = await make({
    kind: "agent",
    agentType: "organization",
    title: "Invented Coastal Museum",
  });
  ids.visitor = await make({ kind: "agent", agentType: "person", title: "Invented Visitor" });
  ids.hall = await make({ kind: "place", title: "Invented Harbor Hall" });
  ids.farThing = await object("Invented far thing", otherSite);
});

afterAll(async () => {
  await db.close();
  await test.drop();
});

/** The service over `base`, counting the statements its transactions send. */
function counting(base: Database): { service: RecordService; count: () => number } {
  let n = 0;
  const counted: Database = {
    rows: (q) => base.rows(q),
    execute: (q) => base.execute(q),
    close: () => Promise.resolve(),
    transaction: (work) =>
      base.transaction((tx) =>
        work({
          rows: <R extends Row = Row>(q: Sql): Promise<R[]> => {
            n += 1;
            return tx.rows<R>(q);
          },
          execute: (q) => {
            n += 1;
            return tx.execute(q);
          },
        }),
      ),
  };
  return { service: createService(counted), count: () => n };
}

describe("what is due a second look (S-634)", () => {
  const propose = (recordId: RecordId, extra: Record<string, unknown> = {}) =>
    service.saveTreatment(
      as(cataloger),
      null,
      {
        recordId,
        status: "proposed",
        proposedOn: day(-400),
        proposal: "Flaking paint; consolidate.",
        ...extra,
      },
      { expectedVersion: 0 },
    );

  it("lists treatments near or past their day until a newer one answers them", async () => {
    const portrait = await object("Invented portrait");
    const late = ok(await propose(portrait, { recallOn: day(-2) }));
    const soon = await object("Invented frame");
    ok(await propose(soon, { recallOn: day(20) }));
    const later = await object("Invented banner");
    ok(await propose(later, { recallOn: day(200) }));

    const due = ok(await service.careDue(as(reader), 30));
    expect(due.treatments.map((x) => [x.title, x.past])).toEqual([
      ["Invented portrait", true],
      ["Invented frame", false],
    ]);
    expect(due.treatments[0]?.treatmentId).toBe(late.treatment.id);
    expect(ok(await service.careDue(as(reader), 366)).treatments).toHaveLength(3);

    // Someone of another site sees none of them.
    expect(ok(await service.careDue(as(far), 366)).treatments).toEqual([]);

    // A newer treatment answers it; one that was cancelled doesn't.
    const next = ok(await propose(portrait, { proposedOn: day(-1) }));
    expect(ok(await service.careDue(as(reader), 30)).treatments).toHaveLength(1);
    ok(
      await service.saveTreatment(
        as(cataloger),
        next.treatment.id,
        {
          recordId: portrait,
          status: "cancelled",
          proposedOn: day(-1),
          proposal: "Flaking paint; consolidate.",
        },
        { expectedVersion: 1 },
      ),
    );
    expect(ok(await service.careDue(as(reader), 30)).treatments).toHaveLength(2);
    expect(codes(await service.careDue(as(reader), 900))).toEqual(["invalid_days"]);
  });

  it("lists current valuations past their day only to people with Finances, never an amount", async () => {
    const clock = await object("Invented clock");
    const value = (extra: Record<string, unknown>) =>
      service.addValuation(as(manager), {
        recordId: clock,
        valuedOn: day(-900),
        valuer: "Invented Appraisals",
        amount: "98765",
        currency: "USD",
        purpose: "insurance",
        ...extra,
      });
    ok(await value({ revalueOn: day(-10) }));
    const due = ok(await service.careDue(as(manager), 0));
    expect(due.valuations?.map((v) => [v.title, v.past, v.revalueOn])).toEqual([
      ["Invented clock", true, day(-10)],
    ]);
    expect(JSON.stringify(due)).not.toContain("98765");
    expect(ok(await service.careDue(as(reader), 0)).valuations).toBeNull();
    expect(ok(await service.careDue(as(far), 0)).valuations).toEqual([]);
    // Valued again: the newer valuation is the one that counts.
    ok(await value({ valuedOn: day(-1), revalueOn: day(1800) }));
    expect(ok(await service.careDue(as(manager), 366)).valuations).toEqual([]);
  });
});

describe("one check for objects booked twice (S-634)", () => {
  it("finds uses, exhibitions, loans out and the reading room on the days asked, and nothing else", async () => {
    const lamp = await object("Invented lamp");
    const use = ok(
      await service.addCollectionUse(here(cataloger), {
        kind: "group-visit",
        status: "booked",
        date: day(12),
        summary: "Invented school class",
        peopleIds: [ids.visitor],
        objectIds: [lamp],
      }),
    );
    const show = ok(
      await service.saveExhibition(
        here(cataloger),
        null,
        {
          number: "EX-9",
          title: "Invented light",
          type: "temporary",
          status: "planned",
          opensOn: day(30),
          closesOn: day(60),
          curatorIds: [],
          objects: [{ recordId: lamp }],
        },
        { expectedVersion: 0 },
      ),
    );
    const loan = ok(
      await service.saveLoan(as(cataloger), null, loanBody([{ recordId: lamp }]), {
        expectedVersion: 0,
      }),
    );
    const researcher = ok(
      await service.addResearcher(as(folks.root), {
        siteId: site,
        name: "Invented Researcher",
        rulesAgreedOn: day(-3),
        rulesAgreedBy: "signed",
        idChecked: false,
      }),
    );
    ok(
      await service.requestItem(as(folks.root), researcher.researcher.id, {
        recordId: lamp,
      }),
    );

    const all = await bookings(cataloger, [lamp], day(0), day(90));
    expect(all.map((b) => b.kind)).toEqual(["reading_room", "loan", "use", "exhibition"]);
    // Who asked in the reading room is never said.
    expect(all[0]?.detail).toBeNull();
    expect(JSON.stringify(all)).not.toContain("Invented Researcher");
    expect(all[1]?.detail).toEqual({ id: loan.loan.id, number: "LO-1" });
    expect(all[2]).toMatchObject({ useKind: "group-visit", detail: { id: use.use.id } });
    expect(all[3]?.detail).toEqual({
      id: show.exhibition.id,
      number: "EX-9",
      title: "Invented light",
    });

    // Only what meets the days: both ends count, a day outside doesn't.
    const kinds = async (from: number, to: number, extra: Record<string, unknown> = {}) =>
      (await bookings(cataloger, [lamp], day(from), day(to), extra)).map((b) => b.kind);
    expect(await kinds(60, 70)).toEqual(["exhibition"]);
    expect(await kinds(61, 70)).toEqual([]);
    expect(await kinds(40, 40)).toEqual(["loan", "exhibition"]);
    // The booking being changed is left out.
    expect(await kinds(40, 40, { except: { kind: "loan", id: loan.loan.id } })).toEqual([
      "exhibition",
    ]);

    // Cancelled ones free the object.
    ok(
      await service.saveLoan(
        as(cataloger),
        loan.loan.id,
        loanBody([{ recordId: lamp }], { status: "cancelled" }),
        { expectedVersion: loan.version },
      ),
    );
    expect(await kinds(40, 40)).toEqual(["exhibition"]);

    // Another site's person learns nothing about an object they can't see.
    expect(await bookings(far, [lamp], day(0), day(90))).toEqual([]);
  });

  it("says an object is booked without saying for what when the person may not read it", async () => {
    const vase = await object("Invented vase");
    ok(
      await service.saveLoan(
        as(folks.root),
        null,
        loanBody([{ recordId: vase }, { recordId: ids.farThing }], { number: "LO-SECRET" }),
        { expectedVersion: 0 },
      ),
    );
    const seen = await bookings(reader, [vase], day(0), day(90));
    expect(seen).toEqual([
      { recordId: vase, kind: "loan", from: day(10), until: day(40), detail: null },
    ]);
    expect(JSON.stringify(seen)).not.toContain("SECRET");
    expect((await bookings(folks.root, [vase], day(0), day(90)))[0]?.detail).not.toBeNull();
  });

  it("gives no first day it doesn't know, and asks as much for one object as for many (S-1974, S-1976)", async () => {
    const things = [await object("Invented mask"), await object("Invented fan")];
    const show = (number: string, objects: readonly RecordId[]) =>
      service.saveExhibition(
        here(cataloger),
        null,
        {
          number,
          title: "Invented closing show",
          type: "permanent",
          status: "planned",
          closesOn: day(500),
          curatorIds: [],
          objects: objects.map((recordId) => ({ recordId })),
        },
        { expectedVersion: 0 },
      );
    ok(await show("EX-20", things.slice(0, 1)));
    const counted = counting(db);
    const cost = async (recordIds: readonly RecordId[]) => {
      const before = counted.count();
      const query = { recordIds, from: day(450), to: day(460) };
      const found = ok(await counted.service.recordBookings(as(reader), query));
      return { asked: counted.count() - before, found };
    };
    const one = await cost(things.slice(0, 1));
    expect(one.found).toMatchObject([{ kind: "exhibition", from: null, until: day(500) }]);
    ok(await show("EX-21", things));
    const all = await cost(things);
    expect(all.found).toHaveLength(3);
    expect(all.asked).toBe(one.asked);
    const due = async () => {
      const before = counted.count();
      ok(await counted.service.careDue(as(reader), 366));
      return counted.count() - before;
    };
    const treat = (recordId: RecordId | undefined) =>
      service.saveTreatment(
        as(cataloger),
        null,
        { recordId, status: "proposed", proposedOn: day(-9), proposal: "Dust.", recallOn: day(3) },
        { expectedVersion: 0 },
      );
    ok(await treat(things[0]));
    const fewer = await due();
    ok(await treat(things[1]));
    expect(await due()).toBe(fewer);
  });

  it("refuses lists, days and exceptions it can't read", async () => {
    const vase = newRecordId();
    const ask = async (query: unknown) => codes(await service.recordBookings(as(reader), query));
    const good = { recordIds: [vase], from: day(0), to: day(1) };
    expect(await ask({ ...good, recordIds: [] })).toEqual(["invalid_ids"]);
    expect(await ask({ ...good, recordIds: ["x"] })).toEqual(["invalid_ids"]);
    expect(await ask({ ...good, to: day(-1) })).toEqual(["invalid_dates"]);
    expect(await ask({ ...good, from: "2026-02-31" })).toEqual(["invalid_dates"]);
    expect(await ask({ ...good, except: { kind: "party", id: vase } })).toEqual(["invalid_except"]);
    expect(await ask({ ...good, site })).toEqual(["invalid_query"]);
    // A record that isn't there has no bookings.
    expect(ok(await service.recordBookings(as(reader), good))).toEqual([]);
  });
});

describe("a loan's venue and assessment (S-634)", () => {
  const assessment = {
    assessedBy: "Ada Invented",
    assessedOn: day(-2),
    facilities: "Locked cases and an alarm.",
  };

  it("keeps a place as the venue, hides both from people who only view, and keeps the place", async () => {
    const cup = await object("Invented cup");
    const made = ok(
      await service.saveLoan(
        as(cataloger),
        null,
        loanBody([{ recordId: cup }], { number: "LO-7", venueId: ids.hall, assessment }),
        { expectedVersion: 0 },
      ),
    );
    expect(made.loan).toMatchObject({ venueId: ids.hall, assessment });
    const viewed = ok(await service.readLoan(as(reader), made.loan.id));
    expect(viewed.restricted).toBe(true);
    expect(JSON.stringify(viewed)).not.toContain("Locked cases");
    expect(JSON.stringify(viewed)).not.toContain(String(ids.hall));
    const { hall } = ids;
    if (hall === undefined) throw new Error("no hall");
    const gone = await service.deleteRecord(as(folks.root), hall, {
      expectedVersion: 1,
    });
    expect(codes(gone)).toContain("loan_venue");
  });

  it("refuses a venue that isn't a place the person may view", async () => {
    const cup = await object("Invented saucer");
    for (const venueId of [ids.borrower, newRecordId()]) {
      expect(
        codes(
          await service.saveLoan(
            as(cataloger),
            null,
            loanBody([{ recordId: cup }], { number: "LO-8", venueId }),
            { expectedVersion: 0 },
          ),
        ),
      ).toEqual(["unknown_place"]);
    }
  });
});

describe("the other fields Spectrum asks for (S-634)", () => {
  it("keeps who authorised a move, and a place's environment and security", async () => {
    const jug = await object("Invented jug");
    const room = ok(
      await service.saveStorageLocation(
        as(cataloger),
        null,
        {
          kind: "storage",
          name: "Invented strongroom",
          level: 0,
          environment: "18 degrees, 50% humidity, logged",
          security: "Two keys; alarmed",
        },
        { expectedVersion: 0 },
      ),
    );
    expect(room.location).toMatchObject({
      environment: "18 degrees, 50% humidity, logged",
      security: "Two keys; alarmed",
    });
    const moved = ok(
      await service.recordMove(as(cataloger), {
        recordId: jug,
        locationId: room.location.id,
        movedOn: day(-1),
        reason: "placement",
        authorisedBy: "Ada Invented",
      }),
    );
    expect(JSON.stringify(moved)).toContain("Ada Invented");
  });
});
