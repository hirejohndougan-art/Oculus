// NAGPRA repatriation requests through the service (T-171e, D-655), over a
// fresh database as the writer role: requests by consulting parties for the
// document's entries, their steps on the rule's days, competing requests
// across documents, a step taken back, and the transfer as an object exit
// only NAGPRA holders see. Every name here is invented.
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
  grantPublicReaderRole,
  grantWriterRole,
  insertOrganization,
  insertTemplateVersion,
  migrate,
  openDatabase,
  sql,
  type Database,
  type Queryable,
} from "@oculus/db";
import {
  freshDatabase,
  testServerUrl,
  type TestDatabase,
} from "../../db/src/test-database.fixtures.js";
import { createService, type RecordService, type ServiceResult } from "./service.js";
import { actorOf, grant, makeSite, people, type People } from "./people.fixtures.js";

interface Setup {
  testDb: TestDatabase;
  owner: Database;
  writer: Database;
  reader: Database;
  roles: string[];
}

let setup: Promise<Setup> | undefined;
let s: Setup;
let service: RecordService;
let folks: People;
let peopleReady: Promise<People> | undefined;

async function withRole(q: Queryable, statement: string, role: string): Promise<void> {
  await q.rows(sql`SELECT set_config('oculus_test.role', ${role}, true),
                          set_config('oculus_test.statement', ${statement}, true)`);
  await q.execute(sql`DO $$ BEGIN
    EXECUTE format(current_setting('oculus_test.statement'), current_setting('oculus_test.role'));
  END $$`);
}

async function ready(): Promise<void> {
  setup ??= (async () => {
    const testDb = await freshDatabase();
    await migrate({ connectionString: testDb.url });
    const suffix = newRecordId().slice(0, 8);
    const roles = [`oculus_t171e_writer_${suffix}`, `oculus_t171e_reader_${suffix}`];
    const server = openDatabase(testServerUrl(), { max: 1 });
    try {
      for (const role of roles) {
        await server.transaction((q) => withRole(q, "CREATE ROLE %I LOGIN", role));
      }
    } finally {
      await server.close();
    }
    const owner = openDatabase(testDb.url, { max: 4 });
    await owner.transaction(async (q) => {
      await grantWriterRole(q, roles[0] ?? "");
      await grantPublicReaderRole(q, roles[1] ?? "");
    });
    const as = (role: string): Database => {
      const u = new URL(testDb.url);
      u.username = role;
      return openDatabase(u.toString(), { max: 4 });
    };
    return { testDb, owner, writer: as(roles[0] ?? ""), reader: as(roles[1] ?? ""), roles };
  })();
  s = await setup;
  service = createService(s.writer);
  peopleReady ??= (async () => {
    const holding = newOrganizationId();
    ok(await insertOrganization(s.owner, { id: holding, name: "Invented Holding Society" }));
    return people(s.owner, holding);
  })();
  folks = await peopleReady;
}

beforeAll(() => ready().catch(() => undefined));

afterAll(async () => {
  const done = await setup?.catch(() => undefined);
  if (!done) return;
  for (const pool of [done.writer, done.reader, done.owner]) await pool.close();
  await done.testDb.drop();
  const server = openDatabase(testServerUrl(), { max: 1 });
  try {
    for (const role of done.roles) {
      await server.transaction((q) => withRole(q, "DROP ROLE IF EXISTS %I", role));
    }
  } finally {
    await server.close();
  }
});

function ok<T>(result: Validated<T> | ServiceResult<T> | undefined): T {
  if (result === undefined) throw new Error("not found");
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return result.value;
}

function codes(result: { ok: boolean; issues?: readonly Issue[] }): string[] {
  return result.ok ? [] : (result.issues ?? []).map((i) => i.code);
}

interface World {
  org: OrganizationId;
  site: SiteId;
  otherSite: SiteId;
  root: UserId;
  officer: UserId;
  reader: UserId;
  clerk: UserId;
  registrar: UserId;
  partial: UserId;
  remains: RecordId;
  basket: RecordId;
  unmarked: RecordId;
  elsewhere: RecordId;
}

let count = 0;
async function world(): Promise<World> {
  count += 1;
  const tag = String(count);
  const org = newOrganizationId();
  ok(await insertOrganization(s.owner, { id: org, name: `Invented Society ${tag}` }));
  ok(
    await insertTemplateVersion(s.owner, {
      key: "t-object",
      organizationId: org,
      label: "t-object",
      appliesTo: ["object"],
      fields: [
        {
          key: "description",
          label: "description",
          kind: "text",
          required: false,
          repeatable: false,
          visibility: "public" as const,
          inherited: false,
        },
      ],
    }),
  );
  const root = folks.root;
  const site = await makeSite(service, root, org, `Invented archive ${tag}`);
  const otherSite = await makeSite(service, root, org, `Invented library ${tag}`);
  await s.owner.execute(sql`
    INSERT INTO public.custom_roles (organization_id, key, label, permissions, updated_by)
    VALUES (${org}::uuid, 'nagpra_officer', 'Invented NAGPRA officer',
            ARRAY['records.view', 'nagpra.view', 'nagpra.edit', 'donors.view', 'donors.edit'],
            ${root}::uuid),
           (${org}::uuid, 'nagpra_clerk', 'Invented NAGPRA clerk',
            ARRAY['records.view', 'nagpra.view', 'nagpra.edit'], ${root}::uuid),
           (${org}::uuid, 'registrar_only', 'Invented registrar',
            ARRAY['records.view', 'donors.view', 'donors.edit'], ${root}::uuid),
           (${org}::uuid, 'nagpra_reader', 'Invented NAGPRA reader',
            ARRAY['records.view', 'nagpra.view'], ${root}::uuid)`);
  const officer = await folks.member(org, `officer-${tag}`);
  await grant(service, root, org, { userId: officer, role: "nagpra_officer", siteId: site });
  const reader = await folks.member(org, `reader-${tag}`);
  await grant(service, root, org, { userId: reader, role: "nagpra_reader", siteId: site });
  const clerk = await folks.member(org, `clerk-${tag}`);
  await grant(service, root, org, { userId: clerk, role: "nagpra_clerk", siteId: site });
  const registrar = await folks.member(org, `registrar-${tag}`);
  await grant(service, root, org, { userId: registrar, role: "registrar_only", siteId: site });
  // nagpra.edit on the other site only.
  const partial = await folks.member(org, `partial-${tag}`);
  await grant(service, root, org, { userId: partial, role: "nagpra_officer", siteId: otherSite });
  const make = async (title: string, at: SiteId) =>
    ok(
      await service.createRecord(
        { organizationId: org, actor: actorOf(root), siteId: at },
        { kind: "object", title, templateKey: "t-object", fields: { description: "Invented." } },
      ),
    ).record.id;
  const remains = await make("Invented burial lot 4", site);
  const basket = await make("Invented woven basket", site);
  const unmarked = await make("Invented lantern", site);
  const elsewhere = await make("Invented bowl", otherSite);
  ok(await service.setNagpraSettings(who(org, root), { enabled: true }));
  for (const [id, category] of [
    [remains, "human_remains"],
    [basket, "sacred_object"],
    [elsewhere, "associated_funerary_object"],
  ] as const) {
    ok(await service.setNagpraMark(who(org, root), id, { mark: { category } }));
  }
  return {
    org,
    site,
    otherSite,
    root,
    officer,
    reader,
    clerk,
    registrar,
    partial,
    remains,
    basket,
    unmarked,
    elsewhere,
  };
}

function who(org: OrganizationId, user: UserId) {
  return { organizationId: org, actor: actorOf(user) };
}

const REQUESTED = { individuals: 1, objects: 2 };

async function agent(w: World, title: string) {
  return ok(
    await service.createRecord(
      { organizationId: w.org, actor: actorOf(w.root), siteId: w.site },
      { kind: "agent", agentType: "organization", title, templateKey: "t-agent", fields: {} },
    ),
  ).record.id;
}

/** An inventory with the remains, two parties and its notice published on 2 February 2026. */
async function inventory(w: World, publish = true) {
  ok(
    await insertTemplateVersion(s.owner, {
      key: "t-agent",
      organizationId: w.org,
      label: "t-agent",
      appliesTo: ["agent"],
      fields: [
        {
          key: "description",
          label: "description",
          kind: "text",
          required: false,
          repeatable: false,
          visibility: "public" as const,
          inherited: false,
        },
      ],
    }),
  );
  const officer = who(w.org, w.officer);
  const doc = ok(
    await service.createNagpraDocument(officer, {
      siteId: w.site,
      kind: "inventory",
      document: {
        title: "Invented Valley inventory",
        situation: "acquired",
        situationOn: "2025-03-03",
      },
    }),
  );
  ok(await service.saveNagpraDocumentItem(officer, doc.id, w.remains, { item: REQUESTED }));
  const tribe = await agent(w, "Invented Tribe of the Valley");
  const band = await agent(w, "Invented Band of the Hills");
  for (const id of [tribe, band]) {
    ok(await service.saveNagpraParty(officer, doc.id, id, { kind: "indian_tribe" }));
  }
  let now = ok(await service.readNagpraDocument(officer, doc.id));
  const { title, situation, situationOn } = now;
  now = ok(
    await service.updateNagpraDocument(officer, doc.id, {
      expectedVersion: now.version,
      document: { title, situation, situationOn },
      completedOn: "2026-01-05",
    }),
  );
  if (publish) {
    now = ok(
      await service.setNagpraNotice(officer, doc.id, {
        expectedVersion: now.version,
        notice: { submittedOn: "2026-01-12", publishedOn: "2026-02-02" },
      }),
    );
  }
  return { doc: now, tribe, band, officer };
}

const ask = (
  parties: readonly RecordId[],
  records: readonly RecordId[],
  receivedOn = "2026-03-02",
) => ({
  request: { receivedOn, parties, records, support: "Invented oral history." },
});

/** Records steps on the document's `index`th request, each at the version it then has. */
async function steps(
  w: World,
  id: string,
  index: number,
  list: readonly Record<string, unknown>[],
) {
  let view = ok(await service.readNagpraDocument(who(w.org, w.officer), id));
  for (const step of list) {
    const r = view.requests[index];
    view = ok(
      await service.recordNagpraStep(who(w.org, w.officer), id, r?.id, {
        expectedVersion: r?.version,
        step,
      }),
    );
  }
  return view;
}

describe("NAGPRA repatriation requests (T-171e)", () => {
  it("runs from the request to the transfer, which makes an exit only NAGPRA holders see", async () => {
    await ready();
    const w = await world();
    const { doc, tribe, officer } = await inventory(w);
    expect(doc).toMatchObject({
      noticeDue: null,
      noticeReminder: null,
      noticePublishedOn: "2026-02-02",
    });
    const asked = ok(await service.recordNagpraRequest(officer, doc.id, ask([tribe], [w.remains])));
    expect(asked).toMatchObject({ requestsOpen: 1, requestDueOn: "2026-06-01" });
    expect(asked.requests[0]).toMatchObject({
      status: "answer_due",
      countedOn: "2026-03-02",
      due: { earliest: "2026-03-04", latest: "2026-06-01", rule: "10.10(g)" },
      reminder: "overdue",
      competing: [],
    });
    // Its entry, its party and its notice stay while it is on record.
    expect(codes(await service.removeNagpraDocumentItem(officer, doc.id, w.remains))).toEqual([
      "item_requested",
    ]);
    expect(codes(await service.removeNagpraParty(officer, doc.id, tribe))).toEqual([
      "party_requested",
    ]);
    const requestId = asked.requests[0]?.id ?? "";
    const early = await service.recordNagpraStep(officer, doc.id, requestId, {
      expectedVersion: 1,
      step: { kind: "answer", outcome: "meets", doneOn: "2026-03-03" },
    });
    expect(codes(early)).toEqual(["too_early"]);
    expect(early.ok ? [] : early.issues[0]?.path).toEqual(["step", "doneOn"]);
    const sent = await steps(w, doc.id, 0, [
      { kind: "answer", outcome: "meets", doneOn: "2026-04-01" },
      { kind: "statement", doneOn: "2026-05-01" },
    ]);
    const request = sent.requests[0];
    expect(request).toMatchObject({ status: "transfer_due", version: 3, allowed: ["transfer"] });
    expect(
      codes(
        await service.setNagpraNotice(officer, doc.id, {
          expectedVersion: sent.version,
          notice: { submittedOn: "2026-01-12", publishedOn: "2026-02-03" },
        }),
      ),
    ).toEqual(["notice_in_use"]);

    const transfer = {
      expectedVersion: 3,
      transfer: {
        doneOn: "2026-05-20",
        number: "EX-1",
        authorisedBy: "Invented Director",
        method: "in_person",
      },
    };
    // An exit holds donor data: nagpra.edit alone doesn't make one.
    expect(
      codes(await service.recordNagpraTransfer(who(w.org, w.clerk), doc.id, requestId, transfer)),
    ).toEqual(["not_permitted"]);
    expect(
      codes(
        await service.recordNagpraTransfer(officer, doc.id, requestId, {
          expectedVersion: 3,
          transfer: { ...transfer.transfer, doneOn: "2026-04-30" },
        }),
      ),
    ).toEqual(["out_of_order"]);
    const out = ok(await service.recordNagpraTransfer(officer, doc.id, requestId, transfer));
    expect(out.requests[0]).toMatchObject({ status: "repatriated", open: false, due: null });
    expect(out.requestsOpen).toBe(0);
    const exitId = out.requests[0]?.steps.at(-1)?.exitId ?? "";
    const made = ok(await service.readExit(officer, exitId));
    expect(made.exit).toMatchObject({
      number: "EX-1",
      status: "done",
      reason: "repatriation",
      exitedOn: "2026-05-20",
      recipient: { recordId: tribe },
      objects: [{ description: "Invented burial lot 4", count: 3, recordId: w.remains }],
    });

    // Someone who works with exits but holds no NAGPRA permission never sees it.
    const registrar = who(w.org, w.registrar);
    expect(ok(await service.listExits(registrar))).toEqual([]);
    expect(ok(await service.recordExits(registrar, w.remains))).toEqual([]);
    expect(codes(await service.readExit(registrar, exitId))).toEqual(["unknown_exit"]);
    expect(codes(await service.exitHistory(registrar, exitId))).toEqual(["unknown_exit"]);
    expect(
      codes(await service.saveExit(registrar, exitId, made.exit, { expectedVersion: 1 })),
    ).toEqual(["unknown_exit"]);
    expect(ok(await service.listExits(officer))).toHaveLength(1);
    // Its own fields are corrected there; the request's never.
    const saved = ok(
      await service.saveExit(
        officer,
        exitId,
        { ...made.exit, notes: "Invented receipt signed." },
        { expectedVersion: 1 },
      ),
    );
    expect(saved.exit.notes).toBe("Invented receipt signed.");
    for (const change of [
      { status: "cancelled" },
      { reason: "transfer" },
      { exitedOn: "2026-05-21" },
    ]) {
      const { exitedOn, ...rest } = saved.exit;
      const next = { ...rest, ...("status" in change ? {} : { exitedOn }), ...change };
      expect(codes(await service.saveExit(officer, exitId, next, { expectedVersion: 2 }))).toEqual([
        "from_request",
      ]);
    }
    const fresh = Object.fromEntries(
      Object.entries(made.exit).filter(([k]) => k !== "id" && k !== "organizationId"),
    );
    expect(
      codes(
        await service.saveExit(officer, null, { ...fresh, number: "EX-2" }, { expectedVersion: 0 }),
      ),
    ).toEqual(["from_request"]);

    // A statement was sent: a later request for the same record comes too late.
    expect(
      codes(
        await service.recordNagpraRequest(officer, doc.id, ask([tribe], [w.remains], "2026-05-02")),
      ),
    ).toEqual(["already_repatriated"]);
  });

  it("takes the last step back with a reason, its exit cancelled, and keeps both on record", async () => {
    await ready();
    const w = await world();
    const { doc, tribe, officer } = await inventory(w);
    ok(await service.recordNagpraRequest(officer, doc.id, ask([tribe], [w.remains])));
    const sent = await steps(w, doc.id, 0, [
      { kind: "answer", outcome: "meets", doneOn: "2026-04-01" },
      { kind: "statement", doneOn: "2026-05-01" },
    ]);
    const requestId = sent.requests[0]?.id ?? "";
    const out = ok(
      await service.recordNagpraTransfer(officer, doc.id, requestId, {
        expectedVersion: 3,
        transfer: { doneOn: "2026-05-20", number: "EX-1", authorisedBy: "Invented Director" },
      }),
    );
    const [answer, , moved] = out.requests[0]?.steps ?? [];
    const back = (stepId: string | undefined, reason: string, by = w.officer) =>
      service.takeBackNagpraStep(who(w.org, by), doc.id, requestId, stepId, {
        expectedVersion: 4,
        reason,
      });
    expect(codes(await back(answer?.id, "Invented mistake"))).toEqual(["not_the_last"]);
    expect(codes(await back(moved?.id, " "))).toEqual(["empty"]);
    expect(codes(await back(moved?.id, "Invented mistake", w.clerk))).toEqual(["not_permitted"]);
    const after = ok(await back(moved?.id, "Invented mistake"));
    expect(after.requests[0]).toMatchObject({ status: "transfer_due", open: true });
    expect(after.requests[0]?.steps.at(-1)).toMatchObject({
      kind: "transfer",
      takenBackReason: "Invented mistake",
    });
    expect(ok(await service.readExit(officer, moved?.exitId ?? "")).exit.status).toBe("cancelled");
    // Recorded again, with another number.
    const again = ok(
      await service.recordNagpraTransfer(officer, doc.id, requestId, {
        expectedVersion: 5,
        transfer: { doneOn: "2026-05-21", number: "EX-2", authorisedBy: "Invented Director" },
      }),
    );
    expect(again.requests[0]?.status).toBe("repatriated");
    // The database keeps every step, and changes none but to take it back once.
    await expect(s.owner.execute(sql`DELETE FROM public.nagpra_request_steps`)).rejects.toThrow();
    await expect(
      s.owner.execute(sql`UPDATE public.nagpra_request_steps SET done_on = '2026-01-01'
        WHERE organization_id = ${w.org}::uuid`),
    ).rejects.toThrow();
    await expect(s.owner.execute(sql`DELETE FROM public.nagpra_requests`)).rejects.toThrow();
    // The log says what happened, never the words.
    const history = ok(await service.nagpraDocumentHistory(officer, doc.id));
    expect(history.map((h) => h.action)).toEqual(
      expect.arrayContaining([
        "notice_changed",
        "request_recorded",
        "request_step_recorded",
        "request_step_taken_back",
      ]),
    );
    expect(JSON.stringify(history)).not.toContain("Invented mistake");
    expect(JSON.stringify(history)).not.toContain("oral history");
  });

  it("keeps what staff wrote on the exit when its transfer is taken back, and a name too long for one line (S-1772)", async () => {
    await ready();
    const w = await world();
    const { doc, tribe, officer } = await inventory(w);
    // The 199th character of the two names together is the first half of the emoji.
    const long = await agent(w, `${"x".repeat(168)}\u{1F3FA} and more`);
    ok(await service.saveNagpraParty(officer, doc.id, long, { kind: "indian_tribe" }));
    ok(await service.recordNagpraRequest(officer, doc.id, ask([tribe, long], [w.remains])));
    const sent = await steps(w, doc.id, 0, [
      { kind: "answer", outcome: "meets", doneOn: "2026-04-01" },
      { kind: "statement", doneOn: "2026-05-01" },
    ]);
    const requestId = sent.requests[0]?.id ?? "";
    const out = ok(
      await service.recordNagpraTransfer(officer, doc.id, requestId, {
        expectedVersion: 3,
        transfer: { doneOn: "2026-05-20", number: "EX-9", authorisedBy: "Invented Director" },
      }),
    );
    const moved = out.requests[0]?.steps.at(-1);
    const read = ok(await service.readExit(officer, moved?.exitId ?? ""));
    const name = (read.exit.recipient as { name?: string }).name ?? "";
    expect(name).toMatch(/x…$/u);
    ok(
      await service.saveExit(
        officer,
        read.exit.id,
        { ...read.exit, notes: "Invented courier's receipt 77." },
        { expectedVersion: read.version },
      ),
    );
    ok(
      await service.takeBackNagpraStep(officer, doc.id, requestId, moved?.id, {
        expectedVersion: 4,
        reason: "Invented mistake",
      }),
    );
    const notes = ok(await service.readExit(officer, read.exit.id)).exit.notes ?? "";
    expect(notes).toContain("Invented courier's receipt 77.");
    expect(notes).toContain("Cancelled: the transfer was taken back");
  });

  it("weighs competing requests against each other, on another document of the site too", async () => {
    await ready();
    const w = await world();
    const { doc, tribe, band, officer } = await inventory(w);
    ok(await service.recordNagpraRequest(officer, doc.id, ask([tribe], [w.remains])));
    const other = ok(
      await service.createNagpraDocument(officer, {
        siteId: w.site,
        kind: "inventory",
        document: {
          title: "Invented second inventory",
          situation: "located",
          situationOn: "2025-03-03",
        },
        dueOn: "2027-01-05",
      }),
    );
    ok(await service.saveNagpraDocumentItem(officer, other.id, w.remains, { item: REQUESTED }));
    ok(await service.saveNagpraParty(officer, other.id, band, { kind: "indian_tribe" }));
    // Not competing until its own notice is out: undated, but it stops a statement.
    ok(
      await service.recordNagpraRequest(officer, other.id, ask([band], [w.remains], "2026-04-02")),
    );
    const answered = await steps(w, doc.id, 0, [
      { kind: "answer", outcome: "meets", doneOn: "2026-04-10" },
    ]);
    expect(answered.requests[0]).toMatchObject({
      status: "competing",
      competing: [{ documentId: other.id, documentTitle: "Invented second inventory" }],
    });
    const mine = answered.requests[0];
    expect(
      codes(
        await service.recordNagpraStep(officer, doc.id, mine?.id, {
          expectedVersion: mine?.version,
          step: { kind: "statement", doneOn: "2026-05-01" },
        }),
      ),
    ).toEqual(["competing_requests"]);
    // The other withdraws: this one goes on.
    await steps(w, other.id, 0, [{ kind: "withdrawn", doneOn: "2026-04-20" }]);
    const on = ok(await service.readNagpraDocument(officer, doc.id));
    expect(on.requests[0]).toMatchObject({ status: "statement_due", competing: [] });

    // On the same inventory: the letter, the decision, and the statement 30 days after it.
    ok(await service.recordNagpraRequest(officer, doc.id, ask([band], [w.remains], "2026-04-13")));
    const decided = await steps(w, doc.id, 0, [
      { kind: "competing_letter", doneOn: "2026-04-20" },
      { kind: "determination", outcome: "chosen", doneOn: "2026-06-01", text: "Invented reasons." },
    ]);
    expect(decided.requests[0]?.due).toMatchObject({
      step: "statement",
      earliest: "2026-07-01",
      latest: "2026-08-31",
      rule: "10.10(i)(3)(i)",
    });
    const second = decided.requests[1];
    expect(second?.competing).toHaveLength(1);
  });

  it("is seen and changed as its document is, and checks what it is given", async () => {
    await ready();
    const w = await world();
    const { doc, tribe, officer } = await inventory(w, false);
    expect(doc.noticeDue).toBe("2026-07-06");
    expect(
      codes(
        await service.recordNagpraRequest(who(w.org, w.reader), doc.id, ask([tribe], [w.remains])),
      ),
    ).toEqual(["not_permitted"]);
    for (const user of [w.registrar, w.partial]) {
      expect(
        codes(
          await service.recordNagpraRequest(who(w.org, user), doc.id, ask([tribe], [w.remains])),
        ),
      ).toEqual(["unknown_document"]);
    }
    expect(
      codes(await service.recordNagpraRequest(officer, doc.id, ask([w.remains], [w.remains]))),
    ).toEqual(["not_a_party"]);
    expect(
      codes(await service.recordNagpraRequest(officer, doc.id, ask([tribe], [w.basket]))),
    ).toEqual(["not_listed"]);
    expect(
      codes(
        await service.recordNagpraRequest(officer, doc.id, ask([tribe], [w.remains], "2999-01-01")),
      ),
    ).toEqual(["received_later"]);
    const asked = ok(await service.recordNagpraRequest(officer, doc.id, ask([tribe], [w.remains])));
    const request = asked.requests[0];
    // The notice isn't published: undated, and not answered yet.
    expect(request).toMatchObject({ status: "waiting_notice", countedOn: null, due: null });
    const changed = ok(
      await service.updateNagpraRequest(officer, doc.id, request?.id, {
        expectedVersion: 1,
        ...ask([tribe], [w.remains], "2026-03-09"),
      }),
    );
    expect(changed.requests[0]).toMatchObject({ receivedOn: "2026-03-09", version: 2 });
    expect(
      codes(
        await service.updateNagpraRequest(officer, doc.id, request?.id, {
          expectedVersion: 1,
          ...ask([tribe], [w.remains]),
        }),
      ),
    ).toEqual(["version_conflict"]);
    expect(
      codes(
        await service.updateNagpraRequest(officer, doc.id, newRecordId(), {
          expectedVersion: 1,
          ...ask([tribe], [w.remains]),
        }),
      ),
    ).toEqual(["unknown_request"]);
    // A completed inventory whose notice went out stays completed by then.
    const submitted = ok(
      await service.setNagpraNotice(officer, doc.id, {
        expectedVersion: changed.version,
        notice: { submittedOn: "2026-01-12" },
      }),
    );
    expect(submitted.noticeDue).toBeNull();
    const { title, situation, situationOn } = submitted;
    expect(
      codes(
        await service.updateNagpraDocument(officer, doc.id, {
          expectedVersion: submitted.version,
          document: { title, situation, situationOn },
          completedOn: null,
        }),
      ),
    ).toEqual(["notice_submitted"]);
    const list = ok(await service.listNagpraDocuments(officer));
    expect(list.documents[0]).toMatchObject({ requestsOpen: 1, requestDueOn: null });

    // The tools off: seen still, changed no more.
    ok(await service.setNagpraSettings(who(w.org, w.root), { enabled: false }));
    expect(
      codes(await service.recordNagpraRequest(officer, doc.id, ask([tribe], [w.remains]))),
    ).toEqual(["nagpra_off"]);
    expect(ok(await service.readNagpraDocument(officer, doc.id)).requests).toHaveLength(1);
    // The public reader has no privilege on any of it.
    for (const table of ["nagpra_requests", "nagpra_request_steps"]) {
      await expect(
        s.reader.rows(
          table === "nagpra_requests"
            ? sql`SELECT 1 FROM public.nagpra_requests`
            : sql`SELECT 1 FROM public.nagpra_request_steps`,
        ),
      ).rejects.toThrow(/permission denied/u);
    }
  });

  it("keeps a summary's notice of intended repatriation with each request", async () => {
    await ready();
    const w = await world();
    const { tribe, officer } = await inventory(w);
    const summary = ok(
      await service.createNagpraDocument(officer, {
        siteId: w.site,
        kind: "summary",
        document: { title: "Invented summary", situation: "acquired", situationOn: "2025-03-03" },
      }),
    );
    expect(
      codes(
        await service.setNagpraNotice(officer, summary.id, {
          expectedVersion: summary.version,
          notice: { submittedOn: "2026-01-12" },
        }),
      ),
    ).toEqual(["not_an_inventory"]);
    ok(
      await service.saveNagpraDocumentItem(officer, summary.id, w.basket, { item: { objects: 1 } }),
    );
    ok(await service.saveNagpraParty(officer, summary.id, tribe, { kind: "indian_tribe" }));
    // Before the summary's deadline (3 September 2025): dated that day (10.9(d)(1)).
    const asked = ok(
      await service.recordNagpraRequest(
        officer,
        summary.id,
        ask([tribe], [w.basket], "2025-08-01"),
      ),
    );
    expect(asked.requests[0]).toMatchObject({ countedOn: "2025-09-03", status: "answer_due" });
    const out = await steps(w, summary.id, 0, [
      { kind: "answer", outcome: "meets", doneOn: "2025-10-01" },
      { kind: "notice_submitted", doneOn: "2025-11-20", lateReason: "Invented delay." },
      { kind: "notice_published", doneOn: "2026-01-05" },
    ]);
    expect(out.requests[0]?.steps.map((x) => x.late)).toEqual([false, true, false]);
    expect(out.requests[0]?.due).toMatchObject({
      earliest: "2026-02-04",
      latest: "2026-04-06",
      rule: "10.9(g)",
    });
    // The summary's own words can still be put right, not the day its request counts from (S-1763).
    const change = (version: number, situationOn: string, title = "Invented summary") =>
      service.updateNagpraDocument(officer, summary.id, {
        expectedVersion: version,
        document: { title, situation: "acquired", situationOn },
      });
    const renamed = ok(await change(out.version, "2025-03-03", "Invented baskets"));
    expect(codes(await change(renamed.version, "2025-02-03"))).toEqual(["clock_in_use"]);
    // A deadline that was already past when it came changes nothing of it.
    const other = ok(
      await service.createNagpraDocument(officer, {
        siteId: w.site,
        kind: "summary",
        document: { title: "Second summary", situation: "acquired", situationOn: "2024-03-04" },
      }),
    );
    ok(await service.saveNagpraDocumentItem(officer, other.id, w.basket, { item: { objects: 1 } }));
    ok(await service.saveNagpraParty(officer, other.id, tribe, { kind: "indian_tribe" }));
    ok(
      await service.recordNagpraRequest(officer, other.id, ask([tribe], [w.basket], "2025-08-01")),
    );
    const answered = await steps(w, other.id, 0, [
      { kind: "answer", outcome: "not_met", doneOn: "2025-10-01", text: "Invented words." },
    ]);
    ok(
      await service.updateNagpraDocument(officer, other.id, {
        expectedVersion: answered.version,
        document: { title: "Second summary", situation: "acquired", situationOn: "2024-02-05" },
      }),
    );
  });
});
