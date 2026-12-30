// Staff notifications (T-202a, D-820) over HTTP and the service: each person
// sees only what their role and sites let them see at that moment; read,
// snoozed and cleared are theirs alone; a snoozed one comes back on time; a
// fixed one leaves by itself. Everything is invented.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { csrfTokenFor, type SiteId, type UserId } from "@oculus/core";
import type { StaffNotification } from "@oculus/core/notifications";
import { runCleanup, sql } from "@oculus/db";
import { insertNotificationEvent } from "@oculus/db/on-demand";
import { from } from "../../service/src/notification-sources.js";
import type { NotificationList } from "../../service/src/notifications.js";
import type { FastifyInstance } from "fastify";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, staffApiRoutes } from "./staff-api.js";
import { fullSession, makeObject, makeWorld, ok, type World } from "./staff-api.fixtures.js";
import { SAME_ORIGIN, TEST_ENV } from "./test-server.fixtures.js";

let w: World;
let app: FastifyInstance;
const tokens = new Map<UserId, string>();
/** How far the service's clock is ahead of the database's. */
let ahead = 0;
const now = () => new Date(Date.now() + ahead);

beforeAll(async () => {
  w = await makeWorld({ now });
  app = await buildServer({
    env: TEST_ENV,
    routes: staffApiRoutes({ db: w.db, service: w.service, log: () => undefined }),
  });
  for (const user of [w.root, w.manager, w.cataloger, w.reader, w.other, w.donor]) {
    tokens.set(user, (await fullSession(w.db, user, w.a)).token);
  }
  tokens.set(w.stranger, (await fullSession(w.db, w.stranger, w.b)).token);
}, 120_000);

afterAll(async () => {
  await app.close();
  await w.db.close();
  await w.testDb.drop();
});

beforeEach(async () => {
  ahead = 0;
  await w.db.execute(sql`DELETE FROM public.notification_marks`);
  await w.db.execute(sql`DELETE FROM public.notification_people`);
});

async function call(method: "GET" | "POST" | "PUT", path: string, user?: UserId, body?: object) {
  const token = user === undefined ? undefined : tokens.get(user);
  const res = await app.inject({
    method,
    url: `/api/notifications${path}`,
    headers: {
      origin: SAME_ORIGIN.origin,
      ...(token === undefined
        ? {}
        : {
            cookie: `${OCULUS_COOKIES.session}=${token}`,
            [CSRF_HEADER]: csrfTokenFor(token) ?? "",
          }),
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(body === undefined ? {} : { payload: JSON.stringify(body) }),
  });
  return { status: res.statusCode, body: res.json<Record<string, unknown>>() };
}

async function listOf(user: UserId): Promise<NotificationList> {
  const got = await call("GET", "", user);
  expect(got.status).toBe(200);
  return got.body as unknown as NotificationList;
}
async function unreadOf(user: UserId): Promise<number> {
  return (await call("GET", "/count", user)).body.unread as number;
}
const active = (list: NotificationList) =>
  list.notifications.filter((n) => !n.cleared && n.snoozedUntil === null);
async function seen(user: UserId, kind: string): Promise<StaffNotification[]> {
  return active(await listOf(user)).filter((n) => n.kind === kind);
}
async function act(user: UserId, action: string, items: readonly StaffNotification[], more = {}) {
  return call("POST", "/changes", user, {
    action,
    items: items.map(({ key, level }) => ({ key, level })),
    ...more,
  });
}

async function submit(site: SiteId): Promise<string> {
  const id = randomUUID();
  await w.db.execute(sql`
    INSERT INTO public.public_submissions (id, organization_id, site_id, page_id, kind, answers)
    VALUES (${id}::uuid, ${w.a}::uuid, ${site}::uuid, ${randomUUID()}::uuid, 'contact',
            ${JSON.stringify({ name: "Invented Visitor", message: "Hello" })}::jsonb)`);
  return id;
}
const as = (user: UserId) => ({ organizationId: w.a, actor: `user:${user}` });

/** A record the cataloger sent for review, on their site. */
async function sent(title: string): Promise<{ id: string; version: number }> {
  const made = await makeObject(w, w.a, w.a1, title);
  const done = ok(
    await w.service.submitForReview(as(w.cataloger), made.id as never, {
      expectedVersion: made.version,
    }),
  );
  return { id: made.id, version: done.version };
}

describe("who sees what", () => {
  it("needs a session, and the token for a change", async () => {
    expect((await call("GET", "")).status).toBe(401);
    expect((await call("GET", "/count")).status).toBe(401);
    expect((await call("PUT", "/choices", undefined, { muted: [] })).status).toBe(401);
  });

  it("shows a site's waiting work only to those who deal with it there", async () => {
    await submit(w.a1);
    await submit(w.a2);
    await sent("An invented lamp");
    const sites = async (user: UserId, kind: string) =>
      (await seen(user, kind)).map((n) => n.siteId).sort();
    expect(await sites(w.root, "public_submissions")).toEqual([w.a1, w.a2].sort());
    expect(await sites(w.manager, "public_submissions")).toEqual([w.a1]);
    expect(await sites(w.manager, "records_to_review")).toEqual([w.a1]);
    for (const user of [w.cataloger, w.reader, w.other, w.donor, w.stranger]) {
      expect(await listOf(user).then((l) => l.notifications)).toEqual([]);
      expect(await unreadOf(user)).toBe(0);
    }
    // A count and a link, never what the visitor wrote or who they are.
    const [one] = await seen(w.manager, "public_submissions");
    expect(one).toMatchObject({ count: 1, link: `/sites/${w.a1}/submissions`, urgent: false });
    expect(JSON.stringify(one)).not.toContain("Invented Visitor");
  });

  it("takes a site's notifications away with the role, count included, and gives them back", async () => {
    const helper = await w.member(w.a, "Helper");
    tokens.set(helper, (await fullSession(w.db, helper, w.a)).token);
    const grant = ok(
      await w.service.grantRole(as(w.root), {
        userId: helper,
        role: "site_manager",
        siteId: w.a1,
        scope: null,
      }),
    );
    const before = await unreadOf(helper);
    expect(before).toBeGreaterThan(0);
    ok(await w.service.revokeRole(as(w.root), grant.id));
    // Within the minutes a count is kept: the changed role counts again.
    expect(await unreadOf(helper)).toBe(0);
    expect((await listOf(helper)).notifications).toEqual([]);
    ok(
      await w.service.grantRole(as(w.root), {
        userId: helper,
        role: "site_manager",
        siteId: w.a2,
        scope: null,
      }),
    );
    const now2 = (await listOf(helper)).notifications;
    expect(now2.length).toBeGreaterThan(0);
    expect(now2.every((n) => n.siteId === w.a2)).toBe(true);
  });

  it("drops a record's notification once its person may no longer see the record", async () => {
    const record = await makeObject(w, w.a, w.a1, "An invented clock");
    await insertNotificationEvent(w.db, w.a, {
      kind: "record_sent_back",
      userId: w.other,
      siteId: w.a1,
      recordId: record.id,
    });
    // `other` works on the second site only.
    expect(await seen(w.other, "record_sent_back")).toEqual([]);
    const grant = ok(
      await w.service.grantRole(as(w.root), {
        userId: w.other,
        role: "read_only",
        siteId: w.a1,
        scope: null,
      }),
    );
    expect(await seen(w.other, "record_sent_back")).toMatchObject([{ name: "An invented clock" }]);
    ok(await w.service.revokeRole(as(w.root), grant.id));
    expect(await seen(w.other, "record_sent_back")).toEqual([]);
  });

  it("never names a record under the NAGPRA mark", async () => {
    const record = await sent("An invented basket");
    ok(
      await w.service.returnToDraft(as(w.manager), record.id as never, {
        expectedVersion: record.version,
      }),
    );
    expect((await seen(w.cataloger, "record_sent_back"))[0]?.name).toBe("An invented basket");
    ok(await w.service.setNagpraSettings(as(w.root), { enabled: true }));
    ok(
      await w.service.setNagpraMark(as(w.root), record.id, {
        mark: { category: "sacred_object", handling: "Keep covered." },
      }),
    );
    const [told] = await seen(w.cataloger, "record_sent_back");
    expect(told).toBeDefined();
    expect(JSON.stringify(told)).not.toContain("basket");
  });
});

describe("a person's own work", () => {
  it("says a record came back to who sent it, and leaves once it is sent again", async () => {
    const record = await sent("An invented quilt");
    const back = ok(
      await w.service.returnToDraft(as(w.manager), record.id as never, {
        expectedVersion: record.version,
      }),
    );
    const mine = (list: StaffNotification[]) => list.filter((n) => n.key.endsWith(record.id));
    expect(mine(await seen(w.cataloger, "record_sent_back"))).toMatchObject([
      { name: "An invented quilt", link: `/sites/${w.a1}/records/${record.id}`, group: "work" },
    ]);
    // Told to nobody else, not even the one who sent it back.
    for (const user of [w.manager, w.root, w.reader]) {
      expect(await seen(user, "record_sent_back")).toEqual([]);
    }
    ok(
      await w.service.submitForReview(as(w.cataloger), record.id as never, {
        expectedVersion: back.version,
      }),
    );
    expect(mine(await seen(w.cataloger, "record_sent_back"))).toEqual([]);
  });

  it("counts a day's published records as one, and says nothing of one's own", async () => {
    for (const title of ["An invented bell", "An invented drum"]) {
      const record = await sent(title);
      ok(
        await w.service.publish(as(w.manager), record.id as never, {
          expectedVersion: record.version,
        }),
      );
    }
    expect(await seen(w.cataloger, "records_published")).toMatchObject([{ count: 2 }]);
    const own = await makeObject(w, w.a, w.a1, "An invented flute");
    const up = ok(
      await w.service.submitForReview(as(w.manager), own.id as never, { expectedVersion: 1 }),
    );
    ok(await w.service.publish(as(w.manager), own.id as never, { expectedVersion: up.version }));
    expect(await seen(w.manager, "records_published")).toEqual([]);
  });

  it("tells of the rest beside a batch of hundreds, and that there may be more (S-1995)", async () => {
    const helper = await w.member(w.a, "Batch");
    tokens.set(helper, (await fullSession(w.db, helper, w.a)).token);
    ok(
      await w.service.grantRole(as(w.root), {
        userId: helper,
        role: "site_manager",
        siteId: w.a1,
        scope: null,
      }),
    );
    await insertNotificationEvent(w.db, w.a, {
      kind: "import_finished",
      userId: helper,
      siteId: w.a1,
      detail: "ead",
      amount: 3,
    });
    const record = await makeObject(w, w.a, w.a1, "An invented fiddle");
    await w.db.execute(sql`
      INSERT INTO public.notification_events (organization_id, user_id, kind, site_id, record_id)
      SELECT ${w.a}::uuid, ${helper}::uuid, 'records_published', ${w.a1}::uuid, ${record.id}::uuid
      FROM generate_series(1, 230)`);
    expect(await seen(helper, "import_finished")).toMatchObject([{ count: 3, detail: "ead" }]);
    expect(await seen(helper, "records_published")).toMatchObject([{ count: 200, more: true }]);
    const facts = (kind: "record_sent_back" | "import_finished", n: number) =>
      Array.from({ length: n }, (_, i) => ({
        kind,
        id: String(i),
        level: 1,
        at: null,
        link: "/",
      }));
    const found = from({ ok: true, value: null }, () => [
      ...facts("record_sent_back", 60),
      ...facts("import_finished", 1),
    ]);
    expect(found?.capped).toBe(true);
    expect(found?.facts.map((f) => f.kind)).toEqual([
      ...Array<string>(50).fill("record_sent_back"),
      "import_finished",
    ]);
  });
});

describe("more records waiting than one page of the review list", () => {
  it("counts every site's, and tells again when another comes (S-1994)", async () => {
    const before = new Map(
      (await seen(w.root, "records_to_review")).map((n) => [n.siteId, n.count ?? 0]),
    );
    const make = async (site: SiteId, title: string) => {
      const made = await makeObject(w, w.a, site, title);
      ok(
        await w.service.submitForReview(as(w.root), made.id as never, {
          expectedVersion: made.version,
        }),
      );
    };
    for (let i = 0; i < 101; i += 1) await make(w.a1, `An invented button ${String(i)}`);
    await make(w.a2, "An invented badge");
    const a1 = (before.get(w.a1) ?? 0) + 101;
    const waiting = await seen(w.root, "records_to_review");
    expect(new Map(waiting.map((n) => [n.siteId, n.count]))).toEqual(
      new Map([
        [w.a1, a1],
        [w.a2, (before.get(w.a2) ?? 0) + 1],
      ]),
    );
    expect(waiting.some((n) => n.more === true)).toBe(false);
    // The site's own reviewer hears of that site alone, just as whole.
    const [theirs, ...others] = await seen(w.manager, "records_to_review");
    expect(theirs).toMatchObject({ siteId: w.a1, count: a1 });
    expect(others).toEqual([]);
    if (theirs === undefined) throw new Error("nothing to clear");
    await act(w.manager, "clear", [theirs]);
    expect(await seen(w.manager, "records_to_review")).toEqual([]);
    for (let i = 0; i < 3; i += 1) {
      await make(w.a1, `A later button ${String(i)}`);
      const [again] = await seen(w.manager, "records_to_review");
      expect(again).toMatchObject({ count: a1 + 1 + i });
      if (again !== undefined) await act(w.manager, "clear", [again]);
    }
  }, 120_000);
});

describe("read, snooze, clear", () => {
  const box = "public_submissions";

  it("is one person's alone", async () => {
    const helper = await w.member(w.a, "Second");
    tokens.set(helper, (await fullSession(w.db, helper, w.a)).token);
    ok(
      await w.service.grantRole(as(w.root), {
        userId: helper,
        role: "site_manager",
        siteId: w.a1,
        scope: null,
      }),
    );
    const theirs = await listOf(helper);
    const count = await unreadOf(helper);
    const mine = active(await listOf(w.manager));
    expect((await act(w.manager, "clear", mine)).status).toBe(200);
    expect(await unreadOf(w.manager)).toBe(0);
    expect(active(await listOf(w.manager))).toEqual([]);
    expect(await listOf(helper)).toEqual(theirs);
    expect(await unreadOf(helper)).toBe(count);
    expect((await act(helper, "snooze", theirs.notifications, { until: "tomorrow" })).status).toBe(
      200,
    );
    expect((await act(w.manager, "restore", mine)).status).toBe(200);
    expect(active(await listOf(w.manager)).length).toBe(mine.length);
    expect(active(await listOf(helper))).toEqual([]);
    // And the thing itself is as it was.
    const list = ok(await w.service.listPublicSubmissions(as(w.manager), w.a1, { status: "new" }));
    expect(list.submissions.length).toBeGreaterThan(0);
  });

  it("brings a snoozed one back on time, unread, in the person's time zone", async () => {
    for (const timeZone of ["America/Chicago", "Asia/Tokyo", "Pacific/Auckland", undefined]) {
      ahead = 0;
      const [one] = await seen(w.manager, box);
      if (one === undefined) throw new Error("nothing to snooze");
      await act(w.manager, "read", [one]);
      const before = await unreadOf(w.manager);
      const zone = timeZone === undefined ? {} : { timeZone };
      expect((await act(w.manager, "snooze", [one], { until: "tomorrow", ...zone })).status).toBe(
        200,
      );
      const snoozed = (await listOf(w.manager)).notifications.find((n) => n.key === one.key);
      const until = Date.parse(snoozed?.snoozedUntil ?? "");
      const hour = new Intl.DateTimeFormat("en-US", {
        timeZone: timeZone ?? "America/Chicago",
        hour: "numeric",
        hourCycle: "h23",
      }).format(until);
      if (timeZone !== undefined) expect(hour).toBe("08");
      expect(await unreadOf(w.manager)).toBe(before);
      ahead = until - Date.now() - 60_000;
      expect(await seen(w.manager, box)).toEqual([]);
      expect(await unreadOf(w.manager)).toBe(before);
      // The count was kept a minute before the snooze ends, and still turns with it.
      ahead = until - Date.now() + 1_000;
      expect(await unreadOf(w.manager)).toBe(before + 1);
      expect(await seen(w.manager, box)).toMatchObject([{ key: one.key, read: false }]);
      await act(w.manager, "restore", [one]);
    }
  });

  it("shows a cleared one again only when something new comes, and not once it is dealt with", async () => {
    const [one] = await seen(w.manager, box);
    if (one === undefined) throw new Error("nothing to clear");
    await act(w.manager, "clear", [one]);
    expect(await seen(w.manager, box)).toEqual([]);
    await submit(w.a1);
    expect(await seen(w.manager, box)).toMatchObject([
      { read: false, count: (one.count ?? 0) + 1 },
    ]);
    await w.db.execute(sql`
      UPDATE public.public_submissions
      SET status = 'read', status_changed_by = ${w.manager}::uuid, status_changed_at = now()
      WHERE status = 'new'`);
    expect(await seen(w.manager, box)).toEqual([]);
    expect((await listOf(w.manager)).notifications.filter((n) => n.kind === box)).toEqual([]);
    await submit(w.a1);
    expect(await seen(w.manager, box)).toMatchObject([{ count: 1 }]);
  });

  it("puts back exactly what was there", async () => {
    const [one] = await seen(w.manager, box);
    if (one === undefined) throw new Error("nothing to clear");
    await act(w.manager, "snooze", [one], { until: "next_week" });
    const before = await listOf(w.manager);
    const cleared = await act(w.manager, "clear", [one]);
    const undone = await call("POST", "/changes", w.manager, {
      action: "undo",
      undo: cleared.body.undo as object[],
    });
    expect(undone.status).toBe(200);
    expect(await listOf(w.manager)).toEqual(before);
  });

  it("refuses what isn't a change, and clearing an urgent one", async () => {
    const good = { key: `${box}:${w.a1}`, level: 1 };
    for (const [body, code] of [
      [{ action: "burn", items: [good] }, "invalid_action"],
      [{ action: "read", items: [] }, "invalid_items"],
      [{ action: "read", items: Array(501).fill(good) }, "invalid_items"],
      [{ action: "read", items: [{ key: "nope:1", level: 1 }] }, "invalid_item"],
      [{ action: "read", items: [{ ...good, level: -1 }] }, "invalid_item"],
      [{ action: "snooze", items: [good] }, "invalid_until"],
      [{ action: "snooze", items: [good], until: "2020-01-01" }, "invalid_until"],
      [
        { action: "snooze", items: [good], until: "tomorrow", timeZone: "Mars/X" },
        "invalid_time_zone",
      ],
      [{ action: "clear", items: [{ key: "backup_failed:own", level: 1 }] }, "urgent_stays"],
      [
        {
          action: "undo",
          undo: [{ key: "backup_failed:own", readLevel: 1, clearedLevel: 1, snoozedUntil: null }],
        },
        "invalid_item",
      ],
      // No later than a snooze may go, nor a day no calendar here holds (S-1999).
      ...["2099-01-01T08:00:00.000Z", "+275760-09-13T00:00:00.000Z", "-000044-03-15T00:00:00Z"].map(
        (snoozedUntil) =>
          [
            {
              action: "undo",
              undo: [
                { key: "backup_failed:last", readLevel: null, clearedLevel: null, snoozedUntil },
              ],
            },
            "invalid_item",
          ] as const,
      ),
    ] as const) {
      const got = await call("POST", "/changes", w.manager, body);
      expect(got.status, code).toBe(422);
      expect((got.body.issues as { code: string }[])[0]?.code).toBe(code);
    }
  });
});

describe("urgent ones and choices", () => {
  it("keeps a sign-in alert for its person until it is over, whatever they turn off", async () => {
    await w.db.execute(sql`
      INSERT INTO public.second_step_alerts (id, user_id, failures, last_code_at)
      VALUES (${randomUUID()}::uuid, ${w.reader}::uuid, 5, clock_timestamp())`);
    const count = (await call("GET", "/count", w.reader)).body as unknown as NotificationList;
    expect(count.urgent).toMatchObject([{ kind: "sign_in_alert", urgent: true, count: 1 }]);
    expect(await seen(w.root, "sign_in_alert")).toEqual([]);
    expect((await call("PUT", "/choices", w.reader, { muted: ["security"] })).status).toBe(200);
    expect(await seen(w.reader, "sign_in_alert")).toHaveLength(1);
    await act(w.reader, "snooze", count.urgent, { until: "tomorrow" });
    expect((await call("GET", "/count", w.reader)).body).toEqual({
      messages: 0,
      unread: 0,
      urgent: [],
    });
  });

  it("takes a sign-in alert away for good once its person answers for it, until a newer one (S-2200)", async () => {
    const again = () =>
      w.db.execute(sql`
        INSERT INTO public.second_step_alerts (id, user_id, failures, last_code_at)
        VALUES (${randomUUID()}::uuid, ${w.manager}::uuid, 1, clock_timestamp())`);
    const urgent = async () =>
      ((await call("GET", "/count", w.manager)).body as unknown as NotificationList).urgent;
    await again();
    const first = await urgent();
    expect(first).toMatchObject([{ kind: "sign_in_alert", count: 1 }]);
    expect(first[0]?.at).not.toBeNull();
    await act(w.manager, "clear", first);
    expect(await urgent()).toEqual([]);
    expect(await seen(w.manager, "sign_in_alert")).toEqual([]);
    await again();
    expect((await seen(w.manager, "sign_in_alert"))[0]).toMatchObject({ count: 2 });
  });

  it("turns a group off for one person only", async () => {
    const before = active(await listOf(w.root)).length;
    expect((await call("PUT", "/choices", w.manager, { muted: ["review"] })).body).toEqual({
      muted: ["review"],
    });
    const mine = await listOf(w.manager);
    expect(mine.muted).toEqual(["review"]);
    expect(mine.notifications.filter((n) => n.group === "review")).toEqual([]);
    expect(await unreadOf(w.manager)).toBe(mine.unread);
    expect(active(await listOf(w.root)).length).toBe(before);
    expect((await call("PUT", "/choices", w.manager, { muted: ["nope"] })).status).toBe(422);
    await call("PUT", "/choices", w.manager, { muted: [] });
    expect((await seen(w.manager, "public_submissions")).length).toBe(1);
  });
});

describe("the hourly cleanup", () => {
  it("drops events past their days and nothing newer", async () => {
    await w.db.execute(sql`DELETE FROM public.notification_events`);
    for (const days of [1, 45]) {
      await w.db.execute(sql`
        INSERT INTO public.notification_events (organization_id, user_id, kind, created_at)
        VALUES (${w.a}::uuid, ${w.reader}::uuid, 'records_published',
                now() - make_interval(days => ${days}))`);
    }
    await runCleanup(w.db);
    const [left] = await w.db.rows<{ n: number }>(
      sql`SELECT count(*)::int AS n FROM public.notification_events`,
    );
    expect(left?.n).toBe(1);
  });
});
