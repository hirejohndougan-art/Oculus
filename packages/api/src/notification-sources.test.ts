// What the bell gathers (T-202d, D-820): each thing that waits, is due or
// went wrong, told only to the people whose own screens show it, gone once
// it is dealt with, and never with a name it shouldn't carry. Also the
// count that is kept, and a source that fails. Everything is invented.
import { randomUUID } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { UserId } from "@oculus/core";
import type { NotificationFact, StaffNotification } from "@oculus/core/notifications";
import { recordProblem, sql } from "@oculus/db";
import { tellTextRead } from "@oculus/db/on-demand";
import {
  backupTrouble,
  type NotificationSource,
  type SourceFound,
} from "../../service/src/notification-sources.js";
import { COUNT_KEPT_MS, notificationOperations } from "../../service/src/notifications.js";
import { UPDATE_KINDS, updateFacts } from "./notification-updates.js";
import { makeObject, makeWorld, ok, type World } from "./staff-api.fixtures.js";

let w: World;
let ahead = 0;
const now = () => new Date(Date.now() + ahead);
let officer: UserId;
let finance: UserId;

beforeAll(async () => {
  w = await makeWorld({ now });
  await w.db.execute(sql`
    INSERT INTO public.custom_roles (organization_id, key, label, permissions, updated_by)
    VALUES (${w.a}::uuid, 'nagpra_officer', 'Invented NAGPRA officer',
            ARRAY['records.view', 'nagpra.view', 'nagpra.edit'], ${w.root}::uuid)`);
  officer = await w.member(w.a, "Officer");
  ok(
    await w.service.grantRole(as(w.root), {
      userId: officer,
      role: "nagpra_officer",
      siteId: w.a1,
      scope: null,
    }),
  );
  finance = w.manager;
  ok(
    await w.service.saveTemplate(
      as(w.root),
      {
        key: "t-agent",
        label: "Agent",
        appliesTo: ["agent"],
        fields: [
          {
            key: "note",
            label: "Note",
            kind: "text",
            visibility: "public",
            required: false,
            repeatable: false,
            inherited: false,
          },
        ],
      },
      { expectedVersion: 0 },
    ),
  );
}, 120_000);

afterAll(async () => {
  await w.db.close();
  await w.testDb.drop();
});

const as = (user: UserId) => ({ organizationId: w.a, actor: `user:${user}` });
const EVERYONE = () => [w.root, w.manager, w.cataloger, w.reader, w.other, w.donor, officer];

async function told(user: UserId, kind: string): Promise<readonly StaffNotification[]> {
  const list = ok(await w.service.listNotifications(as(user)));
  expect(list.missing).toEqual([]);
  return list.notifications.filter((n) => n.kind === kind);
}
/** Who of everyone is told of `kind`. */
async function whoHears(kind: string): Promise<UserId[]> {
  const out: UserId[] = [];
  for (const user of EVERYONE()) if ((await told(user, kind)).length > 0) out.push(user);
  return out;
}
const daysOn = (days: number) =>
  new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

describe("needs your review", () => {
  it("tells publishers of a proposed change, then its proposer what became of it", async () => {
    ok(await w.service.changeApprovalStep(as(w.root), true));
    const propose = async (title: string, by: UserId) => {
      const made = await makeObject(w, w.a, w.a1, title);
      ok(await w.service.submitForReview(as(w.root), made.id as never, { expectedVersion: 1 }));
      const up = ok(await w.service.publish(as(w.root), made.id as never, { expectedVersion: 2 }));
      const stored = ok(await w.service.readRecord(as(by), made.id as never)).record;
      return ok(
        await w.service.proposeRecordChange(
          as(by),
          made.id as never,
          { ...stored, fields: { ...stored.fields, note: "Copper." } },
          { expectedVersion: up.version },
        ),
      );
    };
    const first = await propose("An invented kettle", w.cataloger);
    const second = await propose("An invented ladle", w.cataloger);
    // Not the proposer, who sees it on the same list but can't approve it.
    expect(await whoHears("changes_to_review")).toEqual([w.root, w.manager]);
    expect(await told(w.manager, "changes_to_review")).toMatchObject([
      { siteId: w.a1, count: 2, link: `/sites/${w.a1}/review` },
    ]);
    ok(await w.service.approveRecordChange(as(w.manager), first.id));
    ok(await w.service.rejectRecordChange(as(w.manager), second.id, { reason: "Not copper." }));
    expect(await whoHears("changes_to_review")).toEqual([]);
    expect(await whoHears("changes_approved")).toEqual([w.cataloger]);
    expect(await told(w.cataloger, "changes_approved")).toMatchObject([
      { name: "An invented kettle", count: 1 },
    ]);
    const [down] = await told(w.cataloger, "change_turned_down");
    expect(down).toMatchObject({ name: "An invented ladle", detail: "rejected" });
    expect(JSON.stringify(down)).not.toContain("Not copper");
    ok(await w.service.changeApprovalStep(as(w.root), false));
  });

  it("tells a site's managers and the readers they chose of messages about items", async () => {
    const lamp = await makeObject(w, w.a, w.a1, "An invented lamp");
    const send = (kind: string, urgent: boolean) =>
      w.db.execute(sql`
        INSERT INTO public.item_messages
          (organization_id, id, site_id, record_id, kind, urgent, sender_name, sender_email, message)
        VALUES (${w.a}::uuid, ${randomUUID()}::uuid, ${w.a1}::uuid, ${lamp.id}::uuid, ${kind},
                ${urgent}, 'Invented Visitor', 'visitor@example.org', 'Secret words.')`);
    await send("know_more", false);
    expect(await whoHears("item_messages")).toEqual([w.root, w.manager]);
    ok(await w.service.addItemMessageReader(as(w.manager), w.a1, w.reader));
    await send("privacy", true);
    const [mine] = await told(w.reader, "item_messages");
    expect(mine).toMatchObject({ count: 2, detail: "urgent", urgent: false });
    expect(JSON.stringify(mine)).not.toMatch(/Visitor|Secret|lamp/);
    ok(await w.service.removeItemMessageReader(as(w.manager), w.a1, w.reader));
    expect(await whoHears("item_messages")).toEqual([w.root, w.manager]);
    await w.db.execute(sql`
      UPDATE public.item_messages SET state = 'read', state_changed_by = ${w.manager}::uuid,
        state_changed_at = now()`);
    expect(await whoHears("item_messages")).toEqual([]);
  });

  it("tells a site's people of community records waiting there", async () => {
    const drum = await makeObject(w, w.a, w.a1, "An invented drum");
    const words = {
      credit: "Invented Elders",
      voice: "community",
      title: "Our drum",
      description: "What it is for.",
    };
    const made = ok(await w.service.saveCommunityRecord(as(w.root), drum.id, null, words));
    const [draft] = made.communityRecords;
    if (draft === undefined) throw new Error("not made");
    expect(await whoHears("community_records_waiting")).toEqual([]);
    ok(
      await w.service.moveCommunityRecord(as(w.root), drum.id, draft.id, {
        action: "submit",
        version: draft.version,
      }),
    );
    expect(await whoHears("community_records_waiting")).toEqual([w.root, w.manager, w.cataloger]);
    const [one] = await told(w.manager, "community_records_waiting");
    expect(one).toMatchObject({ count: 1, siteId: w.a1 });
    expect(JSON.stringify(one)).not.toMatch(/Elders|drum/);
  });
});

describe("due and overdue", () => {
  it("tells of an overdue loan by its number, worse each month, gone when closed", async () => {
    const agent = ok(
      await w.service.createRecord(
        { ...as(w.root), siteId: w.a1 },
        {
          kind: "agent",
          agentType: "person",
          title: "Invented Lender",
          templateKey: "t-agent",
          fields: {},
        },
      ),
    ).record.id;
    const lent = await makeObject(w, w.a, w.a1, "An invented print");
    const loan = {
      direction: "in",
      number: "LI-2026-001",
      agentId: agent,
      beginOn: daysOn(-190),
      endOn: daysOn(-70),
      status: "agreed",
      statusOn: daysOn(-191),
      items: [{ recordId: lent.id }],
    };
    const saved = ok(await w.service.saveLoan(as(w.root), null, loan, { expectedVersion: 0 }));
    const hears = await whoHears("loan_overdue");
    expect(hears).toEqual(expect.arrayContaining([w.root, w.manager, w.cataloger, w.reader]));
    expect(hears).not.toContain(w.other);
    const [one] = await told(w.cataloger, "loan_overdue");
    expect(one).toMatchObject({ name: "LI-2026-001", on: daysOn(-70), level: 2 });
    expect(JSON.stringify(one)).not.toContain("Lender");
    ok(
      await w.service.saveLoan(
        as(w.root),
        saved.loan.id,
        {
          ...loan,
          status: "cancelled",
          statusOn: daysOn(0),
          items: [{ recordId: lent.id, notReceived: true }],
        },
        { expectedVersion: 1 },
      ),
    );
    expect(await whoHears("loan_overdue")).toEqual([]);
  });

  it("tells who may do them of care and condition checks due, one naming someone to them", async () => {
    const saddle = await makeObject(w, w.a, w.a1, "An invented saddle");
    const task = { recordId: saddle.id, instructions: "", everyMonths: 6, assigneeId: null };
    ok(await w.service.addCareTask(as(w.root), { ...task, what: "Dust it", nextDue: daysOn(5) }));
    ok(
      await w.service.addCareTask(as(w.root), {
        ...task,
        what: "Oil it",
        nextDue: daysOn(5),
        assigneeId: w.cataloger,
      }),
    );
    ok(await w.service.addCareTask(as(w.root), { ...task, what: "Later", nextDue: daysOn(90) }));
    const hears = await whoHears("care_due");
    expect(hears).toEqual(expect.arrayContaining([w.root, w.manager, w.cataloger]));
    for (const user of [w.reader, w.other, w.donor]) expect(hears).not.toContain(user);
    expect(await told(w.manager, "care_due")).toMatchObject([{ count: 1, siteId: w.a1 }]);
    expect(await told(w.cataloger, "care_due")).toMatchObject([{ count: 2 }]);
    expect(await whoHears("condition_checks_due")).toEqual([]);
  });

  it("tells only people with Finances that a policy ends", async () => {
    const vase = await makeObject(w, w.a, w.a1, "An invented vase");
    ok(
      await w.service.savePolicy(
        as(finance),
        null,
        {
          kind: "insurance",
          insurer: "Invented Mutual",
          policyNumber: "FA-0001",
          beginsOn: daysOn(-300),
          endsOn: daysOn(20),
          cover: { amount: "250000", currency: "USD" },
          recordIds: [vase.id],
        },
        { expectedVersion: 0 },
      ),
    );
    const hears = await whoHears("policy_ending");
    expect(hears).toEqual(expect.arrayContaining([w.root, finance]));
    for (const user of [w.cataloger, w.reader, w.other]) expect(hears).not.toContain(user);
    expect(JSON.stringify(await told(finance, "policy_ending"))).not.toMatch(/Mutual|250000/);
  });

  it("tells only NAGPRA holders of its days, with no title or place", async () => {
    ok(await w.service.setNagpraSettings(as(w.root), { enabled: true }));
    ok(
      await w.service.createNagpraDocument(as(officer), {
        siteId: w.a1,
        kind: "inventory",
        document: {
          title: "Invented Valley inventory",
          situation: "acquired",
          // Two years on is a few days ago.
          situationOn: daysOn(-740),
          location: "Invented Valley, site 12",
          acquisition: "Invented collector's gift, 1931",
        },
      }),
    );
    expect(await whoHears("nagpra_due")).toEqual([w.root, officer]);
    const [due] = await told(officer, "nagpra_due");
    expect(due).toMatchObject({ detail: "inventory_late", level: 2, siteId: w.a1 });
    expect(JSON.stringify(due)).not.toMatch(/Valley|collector/);
  });

  it("tells of an inventory check left open", async () => {
    ok(
      await w.service.startInventory(as(w.cataloger), {
        siteId: w.a1,
        name: "Room A",
        scope: { kind: "site" },
      }),
    );
    expect(await told(w.cataloger, "inventory_open")).toEqual([]);
    ahead = 15 * 86_400_000;
    try {
      expect(await told(w.cataloger, "inventory_open")).toMatchObject([
        { name: "Room A", siteId: w.a1 },
      ]);
      expect(await told(w.other, "inventory_open")).toEqual([]);
    } finally {
      ahead = 0;
    }
  });
});

describe("your work", () => {
  it("tells who started an import how it ended, and nobody else", async () => {
    const context = { ...as(w.cataloger), siteId: w.a1 };
    ok(await w.service.noteImport(context, { what: "ead", ok: true, made: 40 }));
    ok(await w.service.noteImport(context, { what: "newspaper", ok: false }));
    expect(await whoHears("import_finished")).toEqual([w.cataloger]);
    expect(await told(w.cataloger, "import_finished")).toMatchObject([
      { detail: "ead", count: 40, siteId: w.a1 },
    ]);
    expect(await told(w.cataloger, "import_failed")).toMatchObject([
      { detail: "newspaper", link: "/settings/newspaper-import" },
    ]);
  });

  it("tells who asked for a file's text that it is there", async () => {
    const letter = await makeObject(w, w.a, w.a1, "An invented letter");
    const want = { organizationId: w.a, recordId: letter.id as never };
    await tellTextRead(w.db, { ...want, requestedBy: "system:ocr" });
    expect(await whoHears("text_read")).toEqual([]);
    await tellTextRead(w.db, { ...want, requestedBy: `user:${w.reader}` });
    expect(await whoHears("text_read")).toEqual([w.reader]);
    expect(await told(w.reader, "text_read")).toMatchObject([{ name: "An invented letter" }]);
  });

  it("tells a system manager of their own bags only", async () => {
    await w.db.execute(sql`
      INSERT INTO public.bag_exports (organization_id, id, scope, site_id, contents, state, name,
        asked_by, finished_at, failure)
      VALUES (${w.a}::uuid, ${randomUUID()}::uuid, 'site', ${w.a1}::uuid, 'public', 'failed',
              'oculus-bag-20261223T000000Z-00000000', ${`user:${w.root}`}, now(), 'no_progress')`);
    expect(await whoHears("export_failed")).toEqual([w.root]);
  });
});

describe("system", () => {
  const settings = {
    enabled: true,
    frequency: "daily",
    weekday: 0,
    minuteOfDay: 120,
    timeZone: "America/Chicago",
    keep: 7,
    kind: "database",
    changedAt: new Date("2026-12-01T00:00:00Z"),
    version: 1,
  } as const;
  // 2:00 AM Central on December 23 is 08:00 UTC.
  const run = (startedAt: string, outcome?: "ok" | "failed") => ({
    id: randomUUID(),
    kind: "database" as const,
    startedAt: new Date(startedAt),
    ...(outcome === undefined ? {} : { outcome, finishedAt: new Date(startedAt) }),
  });

  it("knows a failed backup and one that never ran, until a good one", () => {
    const at = new Date("2026-12-23T12:00:00Z");
    const good = run("2026-12-22T08:01:00Z", "ok");
    expect(backupTrouble(settings, [good], at)).toMatchObject({ detail: "missed" });
    expect(backupTrouble(settings, [good], new Date("2026-12-23T09:00:00Z"))).toBeUndefined();
    expect(backupTrouble({ ...settings, enabled: false }, [good], at)).toBeUndefined();
    expect(backupTrouble({ ...settings, changedAt: at }, [good], at)).toBeUndefined();
    const failed = run("2026-12-23T08:01:00Z", "failed");
    expect(backupTrouble(settings, [failed, good], at)).toMatchObject({ detail: "failed" });
    // Running now: the last finished one still counts.
    const running = run("2026-12-23T11:59:00Z");
    expect(backupTrouble(settings, [running, failed], at)).toMatchObject({ detail: "failed" });
    const later = run("2026-12-23T11:00:00Z", "ok");
    expect(backupTrouble(settings, [later, failed, good], at)).toBeUndefined();
  });

  it("is for system managers only, a failed backup urgent on every page", async () => {
    await recordProblem(w.db, { source: "job", place: "alertNotices", errorName: "Error" }, 1);
    await w.db.execute(sql`
      INSERT INTO public.backup_runs (id, kind, started_at, finished_at, outcome, error_code)
      VALUES (${randomUUID()}::uuid, 'database', now(), now(), 'failed', 'dump_failed')`);
    for (const kind of ["problems_open", "backup_failed", "setup_unfinished"]) {
      expect(await whoHears(kind), kind).toEqual([w.root]);
    }
    const count = ok(await w.service.notificationCount(as(w.root)));
    expect(count.urgent).toMatchObject([{ kind: "backup_failed", link: "/settings/backups" }]);
    // Dismissed, it leaves the banner and stays away, until the next one fails too (S-3400).
    const urgent = async () => ok(await w.service.notificationCount(as(w.root))).urgent.length;
    ok(
      await w.service.changeNotifications(as(w.root), {
        action: "clear",
        items: count.urgent.map(({ key, level }) => ({ key, level })),
      }),
    );
    expect(await urgent()).toBe(0);
    await w.db.execute(sql`
      INSERT INTO public.backup_runs (id, kind, started_at, finished_at, outcome, error_code)
      VALUES (${randomUUID()}::uuid, 'database', now(), now() + interval '100 milliseconds',
              'failed', 'dump_failed')`);
    await w.db.execute(sql`DELETE FROM public.notification_people`);
    expect(await urgent()).toBe(1);
    await w.db.execute(sql`
      INSERT INTO public.backup_runs (id, kind, started_at, finished_at, outcome, file_name,
        byte_count)
      VALUES (${randomUUID()}::uuid, 'database', now() + interval '1 second',
              now() + interval '2 seconds', 'ok',
              'oculus-database-20261223T000000Z-00000000.oculus-backup', 10)`);
    expect(await whoHears("backup_failed")).toEqual([]);
  });

  it("asks where the updates stand for system managers only", async () => {
    let asked = 0;
    const options = {
      systemKinds: UPDATE_KINDS,
      system: () => {
        asked += 1;
        return Promise.resolve([
          { kind: "update_available", id: "9", level: 1, at: null, link: "/", name: "9" },
        ] as NotificationFact[]);
      },
    };
    const kinds = async (user: UserId) =>
      ok(await w.service.listNotifications(as(user), options)).notifications.map((n) => n.kind);
    expect(await kinds(w.manager)).not.toContain("update_available");
    expect(asked).toBe(0);
    expect(await kinds(w.root)).toContain("update_available");
  });

  it("reads the update job's own file: stopped is urgent, waiting is not", async () => {
    const dir = await mkdtemp(join(tmpdir(), "oculus-t202-"));
    try {
      const file = join(dir, "status.json");
      const kinds = async () =>
        (await updateFacts({ manager: undefined, gitStatusFile: file }, w.root)).map((f) => [
          f.kind,
          f.detail,
        ]);
      expect(await kinds()).toEqual([["update_job_stopped", "never_run"]]);
      const status = (state: string, agoMinutes: number) =>
        writeFile(
          file,
          JSON.stringify({
            version: 1,
            checkedAt: `${new Date(Date.now() - agoMinutes * 60_000).toISOString().slice(0, 19)}Z`,
            state,
            branch: "main",
            running: "a".repeat(40),
            latest: "b".repeat(40),
            migrations: 2,
          }),
        );
      await status("held", 5);
      expect(await kinds()).toEqual([["update_waiting", undefined]]);
      await status("held", 60 * 24);
      expect(await kinds()).toEqual([["update_job_stopped", "stale"]]);
      await status("failed", 5);
      expect(await kinds()).toEqual([["update_failed", undefined]]);
      await status("up_to_date", 5);
      expect(await kinds()).toEqual([]);
      expect(await updateFacts({ manager: undefined }, w.root)).toEqual([]);
      // While it has stopped, the day's email is asked for too, and one that
      // can't go never costs the warning (T-127).
      const emails: string[] = [];
      const emailing = async () =>
        (
          await updateFacts(
            {
              manager: undefined,
              gitStatusFile: file,
              emailJobStopped: (f) => {
                emails.push(f);
                return Promise.reject(new Error("mail server away"));
              },
            },
            w.root,
          )
        ).map((f) => f.kind);
      expect(await emailing()).toEqual([]);
      expect(emails).toEqual([]);
      await status("up_to_date", 60 * 24);
      expect(await emailing()).toEqual(["update_job_stopped"]);
      expect(emails).toEqual([file]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("the count and the sources", () => {
  const fact = (id: string, level = 1): NotificationFact => ({
    kind: "loan_overdue",
    id,
    level,
    at: null,
    link: "/",
  });
  function gathered(answer: () => SourceFound | undefined) {
    let reads = 0;
    const source: NotificationSource = {
      kinds: ["loan_overdue"],
      find: () => {
        reads += 1;
        return Promise.resolve(answer());
      },
    };
    const run = async (_name: string, context: unknown, work: never) =>
      w.db.transaction((tx) =>
        (work as (q: unknown, who: unknown) => Promise<unknown>)(tx, {
          ...(context as object),
          siteId: null,
        }),
      );
    const ops = notificationOperations(run as never, () => w.service, now, [source]);
    return { ops, reads: () => reads };
  }

  it("keeps the count for a few minutes, so a page load gathers nothing", async () => {
    await w.db.execute(sql`DELETE FROM public.notification_people`);
    const { ops, reads } = gathered(() => ({ facts: [fact("a"), fact("b")] }));
    for (let i = 0; i < 4; i += 1) {
      expect(ok(await ops.notificationCount(as(w.reader))).unread).toBe(2);
    }
    expect(reads()).toBe(1);
    ahead = COUNT_KEPT_MS + 1000;
    try {
      await ops.notificationCount(as(w.reader));
      expect(reads()).toBe(2);
    } finally {
      ahead = 0;
    }
    // A change of theirs drops it at once.
    ok(
      await ops.changeNotifications(as(w.reader), {
        action: "read",
        items: [{ key: "loan_overdue:a", level: 1 }],
      }),
    );
    expect(ok(await ops.notificationCount(as(w.reader))).unread).toBe(1);
  });

  it("says which group is missing when a source fails, and forgets no mark over it", async () => {
    let answer: SourceFound | undefined = { facts: [fact("m")] };
    const { ops } = gathered(() => answer);
    const cleared = async () =>
      ok(await ops.listNotifications(as(w.root))).notifications.map((n) => n.cleared);
    const clear = { action: "clear", items: [{ key: "loan_overdue:m", level: 1 }] };
    ok(await ops.changeNotifications(as(w.root), clear));
    expect(await cleared()).toEqual([true]);
    answer = undefined;
    expect(ok(await ops.listNotifications(as(w.root)))).toMatchObject({
      notifications: [],
      missing: ["due"],
    });
    // A list cut short says nothing of what it left out.
    answer = { facts: [], capped: true };
    await ops.listNotifications(as(w.root));
    answer = { facts: [fact("m")] };
    expect(await cleared()).toEqual([true]);
    // Over, then the same again: it starts afresh.
    answer = { facts: [] };
    await ops.listNotifications(as(w.root));
    answer = { facts: [fact("m")] };
    expect(await cleared()).toEqual([false]);
  });
});
