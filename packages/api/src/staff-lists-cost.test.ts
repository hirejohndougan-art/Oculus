// What a staff list asks of the database (review run 7, S-1465, S-1464): a
// list of loans, exhibitions, deaccessions, object entries or exits asks the
// same questions however many records it names, and a shared report the same
// however many photographs it has. Counted as someone who isn't a system
// manager, whose rights are checked record by record. Everything is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Database, Queryable } from "@oculus/db";
import { createService, type RecordService } from "@oculus/service";
import { makeCareWorld, type CareWorld } from "./care.fixtures.js";

let c: CareWorld;
let counted: RecordService;
let questions = 0;
let agent = "";

function counting<T extends Queryable>(db: T): T {
  return new Proxy(db, {
    get(target, key, self) {
      const own = Reflect.get(target, key, self) as unknown;
      if (typeof own !== "function") return own;
      const call = own as (...args: unknown[]) => unknown;
      if (key === "rows" || key === "execute") {
        return (...args: unknown[]) => {
          questions += 1;
          return call.apply(target, args);
        };
      }
      if (key === "transaction") {
        return (work: (tx: Queryable) => unknown, ...rest: unknown[]) =>
          call.apply(target, [(tx: Queryable) => work(counting(tx)), ...rest]);
      }
      return call.bind(target);
    },
  });
}

const root = () => ({ organizationId: c.w.a, actor: `user:${c.w.root}`, siteId: c.w.a1 });
const manager = () => ({ ...root(), actor: `user:${c.w.manager}` });
const done = <T>(r: { ok: true; value: T } | { ok: false; issues: readonly unknown[] }): T => {
  if (!r.ok) throw new Error(JSON.stringify(r.issues));
  return r.value;
};
const asked = async <T>(work: () => Promise<T>) => {
  questions = 0;
  const value = await work();
  return { questions, value };
};

beforeAll(async () => {
  c = await makeCareWorld();
  counted = createService(counting<Database>(c.w.db));
  agent = await c.record(c.w.a1, "Invented Lender", { kind: "agent", agentType: "person" });
}, 120_000);
afterAll(() => c.close());

const NEW = { expectedVersion: 0 };
const a1 = () => c.w.a1;
const LISTS: readonly [
  string,
  (n: number, record: string) => Promise<unknown>,
  () => Promise<{ ok: true; value: unknown } | { ok: false; issues: readonly unknown[] }>,
][] = [
  [
    "loans",
    async (n, record) =>
      done(
        await c.w.service.saveLoan(
          root(),
          null,
          {
            direction: "out",
            number: `LO-${String(n)}`,
            agentId: agent,
            beginOn: "2026-06-01",
            endOn: "2026-10-31",
            status: "agreed",
            statusOn: "2026-05-20",
            items: [{ recordId: record }],
          },
          NEW,
        ),
      ),
    () => counted.listLoans(manager()),
  ],
  [
    "exhibitions",
    async (n, record) =>
      done(
        await c.w.service.saveExhibition(
          root(),
          null,
          {
            number: `EX-${String(n)}`,
            title: "Invented railroad days",
            type: "temporary",
            status: "planned",
            opensOn: "2026-03-01",
            closesOn: "2026-06-30",
            curatorIds: [],
            objects: [{ recordId: record }],
          },
          NEW,
        ),
      ),
    () => counted.listExhibitions(manager()),
  ],
  [
    "deaccessions",
    async (n, record) =>
      done(
        await c.w.service.saveDeaccession(
          root(),
          null,
          {
            number: `D-${String(n)}`,
            status: "proposed",
            recordIds: [record],
            reason: "duplicate",
            reasonNote: "Invented: a second one of the same make.",
            proposedOn: "2026-12-01",
            donorNotice: "not_needed",
          },
          NEW,
        ),
      ),
    () => counted.listDeaccessions(manager()),
  ],
  [
    "object entries",
    async (n, record) =>
      done(
        await c.w.service.saveIntake(
          root(),
          null,
          {
            siteId: a1(),
            number: `E-${String(n)}`,
            status: "open",
            enteredOn: "2026-11-01",
            reason: "offered_as_gift",
            method: "in_person",
            owner: { recordId: agent },
            objects: [{ description: "Invented ledger", recordId: record }],
          },
          NEW,
        ),
      ),
    () => counted.listIntakes(manager()),
  ],
  [
    "exits",
    async (n, record) =>
      done(
        await c.w.service.saveExit(
          root(),
          null,
          {
            siteId: a1(),
            number: `X-${String(n)}`,
            status: "done",
            exitedOn: "2026-11-02",
            reason: "conservation",
            authorisedBy: { name: "Invented Curator" },
            method: "courier",
            recipient: { recordId: agent },
            objects: [{ description: "Invented ledger", recordId: record }],
          },
          NEW,
        ),
      ),
    () => counted.listExits(manager()),
  ],
];

describe("a staff list's questions to the database", () => {
  it.each(LISTS)("are as few for many %s as for one", async (name, make, list) => {
    const add = async (n: number) =>
      make(n, await c.record(c.w.a1, `Invented ${name} ${String(n)}`));
    await add(1);
    const one = await asked(async () => done(await list()));
    expect(one.value).toHaveLength(1);
    for (let n = 2; n <= 9; n += 1) await add(n);
    const many = await asked(async () => done(await list()));
    expect(many.value).toHaveLength(9);
    expect(many.questions).toBeLessThanOrEqual(one.questions + 1);
  });
});

describe("an exhibition's objects (S-1574)", () => {
  it("are checked together when it is saved, and for its history", async () => {
    const curator = await c.record(c.w.a1, "Invented Curator of Many", {
      kind: "agent",
      agentType: "person",
    });
    const costs = async (n: number) => {
      const objects: { recordId: string }[] = [];
      for (let i = 0; i < n; i += 1) {
        objects.push({
          recordId: await c.record(c.w.a1, `Invented shown ${String(n)}-${String(i)}`),
        });
      }
      const shown = {
        number: `EXH-${String(n)}`,
        title: "Invented railroad days",
        type: "temporary",
        status: "planned",
        curatorIds: [curator],
        objects,
      };
      const saved = await asked(async () =>
        done(await counted.saveExhibition(manager(), null, shown, NEW)),
      );
      const id = saved.value.exhibition.id;
      const history = await asked(async () => done(await counted.exhibitionHistory(manager(), id)));
      expect(history.value).toHaveLength(1);
      return [saved.questions, history.questions];
    };
    const few = await costs(1);
    const many = await costs(12);
    expect(many[0]).toBeLessThanOrEqual((few[0] ?? 0) + 1);
    expect(many[1]).toBeLessThanOrEqual((few[1] ?? 0) + 1);
  });
});

describe("the memberships due for renewal (S-1467)", () => {
  it("are read together, with whether each has an email", async () => {
    done(
      await c.w.service.saveMembershipLevel(root(), "friend", { label: "Friend", months: 12 }, NEW),
    );
    const today = await c.today();
    const add = async (n: number, email: boolean) => {
      const agentId = await c.record(c.w.a1, `Invented Member ${String(n)}`, {
        kind: "agent",
        agentType: "person",
      });
      done(
        await c.w.service.saveMembership(
          root(),
          null,
          {
            agentId,
            levelKey: "friend",
            joinedOn: "2020-01-01",
            expiresOn: today,
            status: "active",
          },
          NEW,
        ),
      );
      if (!email) return;
      done(
        await c.w.service.saveDonorContact(
          root(),
          agentId as never,
          { email: `member${String(n)}@example.org` },
          NEW,
        ),
      );
    };
    await add(1, true);
    const one = await asked(async () => done(await counted.membershipsDue(root(), 30)).due);
    expect(one.value).toHaveLength(1);
    for (let n = 2; n <= 9; n += 1) await add(n, n % 2 === 1);
    const many = await asked(async () => done(await counted.membershipsDue(root(), 30)).due);
    expect(many.value.map((m) => [m.agentTitle, m.hasEmail]).sort()).toEqual(
      Array.from({ length: 9 }, (_, i) => [`Invented Member ${String(i + 1)}`, i % 2 === 0]),
    );
    expect(many.questions).toBeLessThanOrEqual(one.questions + 1);
  });
});

describe("the reading room's lists (S-1953)", () => {
  it("ask as little for the requests and copies of many researchers as for one's", async () => {
    const box = await c.record(c.w.a1, "Invented box of letters");
    const add = async (n: number) => {
      const made = done(
        await c.w.service.addResearcher(root(), {
          siteId: c.w.a1,
          name: `Invented Reader ${String(n)}`,
        }),
      );
      const id = made.researcher.id;
      done(await c.w.service.requestItem(root(), id, { recordId: box }));
      done(
        await c.w.service.recordCopy(root(), id, {
          recordId: box,
          method: "scan",
          madeBy: "staff",
          count: 1,
        }),
      );
    };
    const requests = () => asked(async () => done(await counted.checkouts(root(), {})).checkouts);
    const copies = () => asked(async () => done(await counted.copies(root(), {})).copies);
    await add(1);
    const [one, oneCopy] = [await requests(), await copies()];
    for (let n = 2; n <= 8; n += 1) await add(n);
    const [many, manyCopies] = [await requests(), await copies()];
    const names = Array.from({ length: 8 }, (_, i) => `Invented Reader ${String(i + 1)}`);
    expect(many.value.map((v) => v.researcherName).sort()).toEqual(names);
    expect(manyCopies.value.map((v) => v.researcherName).sort()).toEqual(names);
    expect(many.questions).toBe(one.questions);
    expect(manyCopies.questions).toBe(oneCopy.questions);
  });
});

describe("a shared report's questions to the database", () => {
  it("are as few for one photograph of many as for the only one", async () => {
    const quilt = await c.record(c.w.a1, "Invented quilt");
    const reportOf = async (photos: number) => {
      const beforePhotos = [];
      for (let n = 0; n < photos; n += 1) {
        beforePhotos.push(
          await c.record(c.w.a1, `Invented corner ${String(n)}`, {
            kind: "digital_asset",
            represents: quilt,
            mediaType: "image/jpeg",
          }),
        );
      }
      const made = done(
        await c.w.service.saveTreatment(
          root(),
          null,
          {
            recordId: quilt,
            status: "proposed",
            proposedOn: "2026-11-01",
            proposal: "Stitch it",
            beforePhotos,
          },
          NEW,
        ),
      );
      const link = done(
        await c.w.service.shareReport(manager(), {
          kind: "treatment",
          reportId: made.treatment.id,
        }),
      );
      const opened = await asked(() => counted.openSharedReport(link.token));
      expect(opened.value?.report.photos).toHaveLength(photos);
      return opened.questions;
    };
    const one = await reportOf(1);
    expect(await reportOf(12)).toBeLessThanOrEqual(one + 1);
  });
});

// Review run F30 (S-1790): asked one record, or one loan, at a time before.
describe("loans due back, and what came in on a loan (S-1790)", () => {
  let made = 0;
  const loanOf = async (direction: "in" | "out", items: readonly string[]): Promise<string> => {
    made += 1;
    const saved = done(
      await c.w.service.saveLoan(
        root(),
        null,
        {
          direction,
          number: `F30-${String(made)}`,
          agentId: agent,
          beginOn: "2026-06-01",
          endOn: "2026-10-31",
          status: "agreed",
          statusOn: "2026-05-20",
          items: items.map((recordId) => ({ recordId })),
        },
        NEW,
      ),
    );
    return saved.loan.id;
  };
  const records = async (n: number): Promise<string[]> => {
    const out: string[] = [];
    for (let i = 0; i < n; i += 1) out.push(await c.record(c.w.a1, `Invented owed ${String(i)}`));
    return out;
  };

  it("lists the loans due, and saves a loan, with as few questions for many items as for one", async () => {
    await loanOf("out", await records(1));
    const one = await asked(async () => done(await counted.loansDue(manager(), 30)));
    for (let n = 0; n < 5; n += 1) await loanOf("out", await records(4));
    const many = await asked(async () => done(await counted.loansDue(manager(), 30)));
    expect(many.value.length).toBeGreaterThanOrEqual(one.value.length + 5);
    expect(many.questions).toBeLessThanOrEqual(one.questions + 1);

    const saving = async (n: number) => {
      const items = (await records(n)).map((recordId) => ({ recordId }));
      made += 1;
      const loan = {
        direction: "out",
        number: `F30-${String(made)}`,
        agentId: agent,
        beginOn: "2026-06-01",
        endOn: "2026-10-31",
        status: "requested",
        statusOn: "2026-05-20",
        items,
      };
      return (await asked(async () => done(await counted.saveLoan(manager(), null, loan, NEW))))
        .questions;
    };
    const few = await saving(1);
    expect(await saving(8)).toBeLessThanOrEqual(few + 1);
  });

  it("lists object entries that came on loans, and saves one, with as few questions for many as for one", async () => {
    const entry = async (n: number, as: typeof manager = root) => {
      const ids = await records(n);
      const loanId = await loanOf("in", ids);
      const intake = {
        siteId: a1(),
        number: `E-F30-${String(made)}`,
        status: "open",
        enteredOn: "2026-11-01",
        reason: "loan_in",
        method: "in_person",
        owner: { recordId: agent },
        loanId,
        objects: ids.map((recordId) => ({ description: "Invented ledger", recordId })),
      };
      return asked(async () => done(await counted.saveIntake(as(), null, intake, NEW)));
    };
    const few = await entry(1, manager);
    const one = await asked(async () => done(await counted.listIntakes(manager())));
    expect((await entry(9, manager)).questions).toBeLessThanOrEqual(few.questions + 1);
    for (let n = 0; n < 6; n += 1) await entry(1);
    const many = await asked(async () => done(await counted.listIntakes(manager())));
    expect(many.value).toHaveLength(one.value.length + 7);
    expect(many.questions).toBeLessThanOrEqual(one.questions + 1);
  });
});
