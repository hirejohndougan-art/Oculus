// Failed fixity checks told to people (S-596, D-783): each failure emailed
// once to each system manager, all of a look's in one email, with the file,
// its record and when it last checked good; the weekly check of the same
// failure tells nothing new, a copy put right and wrong again does; an
// urgent banner until a system manager says they looked; and it says so when
// email isn't set up. Emails go to a list here only. Everything is invented.
import { createHash, randomBytes } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { csrfTokenFor, type RecordId } from "@oculus/core";
import { sql } from "@oculus/db";
import { saveFixityCheck } from "@oculus/db/on-demand";
import { createService, openFileStore, type FileStore, type RecordService } from "@oculus/service";
import type { FastifyInstance } from "fastify";
import { FAKE_TEST_SECRET_KEY } from "../../db/src/second-factor.fixtures.js";
import { actorOf } from "../../service/src/people.fixtures.js";
import { loadAdminFiles } from "./admin-files.js";
import { buildAdminServer } from "./admin-server.js";
import { OCULUS_COOKIES } from "./cookies.js";
import { sendFixityAlerts, startFixityAlerts } from "./fixity-alerts.js";
import { renderFixityFailed, type FixityFailedMailInput } from "./mail-messages.js";
import { laneOf } from "./mail-outbox.js";
import type { Mailer } from "./mail.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, SITE_HEADER, staffApiRoutes } from "./staff-api.js";
import { fullSession, INC, makeAs, makeWorld, type World } from "./staff-api.fixtures.js";
import { SAME_ORIGIN, TEST_ENV } from "./test-server.fixtures.js";

const MANAGERS = ["one@example.org", "two@example.org"];
let w: World;
let dir: string;
let store: FileStore;
let service: RecordService;
let app: FastifyInstance;
let asset: RecordId;
let mails: FixityFailedMailInput[] = [];
const tokens: Record<string, string> = {};

async function attach(name: string): Promise<string> {
  const body = randomBytes(400);
  const received = await store.receive(
    w.a,
    (async function* () {
      await Promise.resolve();
      yield body;
    })(),
  );
  if (!received.ok) throw new Error(received.code);
  const rows = await w.db.rows<{ version: number }>(
    sql`SELECT version FROM public.records WHERE organization_id = ${w.a}::uuid AND id = ${asset}::uuid`,
  );
  const done = await service.attachFile(
    { organizationId: w.a, actor: actorOf(w.root) },
    asset,
    received.file,
    { name, expectedVersion: rows[0]?.version ?? 1 },
  );
  if (!done.ok) throw new Error(JSON.stringify(done.issues));
  return createHash("sha256").update(body).digest("hex");
}

const look = (extra: Partial<Parameters<typeof sendFixityAlerts>[0]> = {}) =>
  sendFixityAlerts({
    db: w.db,
    recipients: () => Promise.resolve(MANAGERS),
    deliver: (m) => {
      mails.push(m);
      return Promise.resolve();
    },
    log: () => undefined,
    ...extra,
  });

async function call(method: "GET" | "POST", url: string, as: string, body?: unknown) {
  const token = tokens[as] ?? "";
  const res = await app.inject({
    method,
    url,
    headers: {
      origin: SAME_ORIGIN.origin,
      [SITE_HEADER]: w.a1,
      cookie: `${OCULUS_COOKIES.session}=${token}`,
      [CSRF_HEADER]: csrfTokenFor(token) ?? "",
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(body === undefined ? {} : { payload: JSON.stringify(body) }),
  });
  return { status: res.statusCode, json: res.json<Record<string, unknown>>() };
}

/** The bell's count is kept five minutes: as if those had passed. */
const later5 = () =>
  w.db.execute(sql`
    UPDATE public.notification_people
    SET unread = NULL, urgent = NULL, counted_for = NULL, counted_until = NULL`);
const urgent = async (as: string) =>
  ((await call("GET", "/api/notifications/count", as)).json.urgent ?? []) as {
    kind: string;
    count?: number;
    detail?: string;
    link: string;
  }[];
const report = async () =>
  (await call("GET", "/api/system/preservation/fixity", "root")).json as unknown as {
    failing: number;
    unseen: { count: number; newest: string | null; keys: string[] };
    mailAvailable?: boolean;
  };

beforeAll(async () => {
  w = await makeWorld();
  dir = mkdtempSync(join(tmpdir(), "oculus-fixity-alerts-"));
  store = await openFileStore({ dir });
  service = createService(w.db, { files: store });
  expect(await service.bindFileStore()).toEqual({ ok: true });
  asset = (await makeAs(w, w.a, w.a1, {
    kind: "digital_asset",
    mediaType: "image/tiff",
    templateKey: "t-asset",
    fields: { rights: { uri: INC } },
    title: "An invented letter",
  })) as RecordId;
  app = await buildServer({
    env: TEST_ENV,
    routes: staffApiRoutes({
      db: w.db,
      service,
      log: () => undefined,
      mailAvailable: false,
      // Sign-in links aren't asked for here.
    }),
  });
  tokens.root = (await fullSession(w.db, w.root, w.a)).token;
  tokens.cataloger = (await fullSession(w.db, w.cataloger, w.a)).token;
}, 120_000);

beforeEach(() => {
  mails = [];
});

afterAll(async () => {
  await app.close();
  await w.db.close();
  await w.testDb.drop();
  rmSync(dir, { recursive: true, force: true });
});

describe("failed fixity checks, told (S-596)", () => {
  let first = "";
  let second = "";

  it("says nothing while every file checks right", async () => {
    first = await attach("invented-first.tif");
    second = await attach("invented-second.tif");
    await saveFixityCheck(w.db, w.a, first, "ok");
    expect(await look()).toBe(0);
    expect(await urgent("root")).toEqual([]);
    expect((await report()).unseen).toEqual({ count: 0, newest: null, keys: [] });
  });

  it("emails each system manager once, with the file, its record and when it was last good", async () => {
    await saveFixityCheck(w.db, w.a, first, "mismatch", { sha256: null, bytes: 1 });
    await saveFixityCheck(w.db, w.a, second, "missing");
    expect(await look()).toBe(2);
    expect(mails.map((m) => m.email)).toEqual(MANAGERS);
    expect(mails[0]).toMatchObject({
      count: 2,
      files: [
        {
          fileName: "invented-first.tif",
          recordTitle: "An invented letter",
          outcome: "mismatch",
          location: "primary",
        },
        { fileName: "invented-second.tif", outcome: "missing" },
      ],
    });
    expect(mails[0]?.files.every((f) => f.goodAt !== null)).toBe(true);
    // Told once: not at the next look, nor when the weekly check finds it still wrong.
    expect(await look()).toBe(0);
    await saveFixityCheck(w.db, w.a, first, "mismatch", { sha256: null, bytes: 1 });
    await saveFixityCheck(w.db, w.a, second, "unreadable");
    expect(await look()).toBe(0);
  });

  it("tells one that was put right and went wrong again", async () => {
    await saveFixityCheck(w.db, w.a, first, "ok");
    await saveFixityCheck(w.db, w.a, first, "missing");
    expect(await look()).toBe(2);
    expect(mails[0]).toMatchObject({ count: 1, files: [{ fileName: "invented-first.tif" }] });
  });

  it("stands over every screen until a system manager has looked, and says when nobody was emailed", async () => {
    await later5();
    expect(await urgent("root")).toMatchObject([
      { kind: "files_newly_failed", count: 2, detail: "no_email", link: "/settings/fixity" },
    ]);
    expect(await urgent("cataloger")).toEqual([]);
    const now = await report();
    expect(now).toMatchObject({ failing: 2, mailAvailable: false, unseen: { count: 2 } });
    expect(now.unseen.keys.sort()).toEqual([`${first}:primary`, `${second}:primary`].sort());

    const seen = "/api/system/preservation/fixity/seen";
    expect((await call("POST", seen, "cataloger", { until: now.unseen.newest })).status).toBe(403);
    expect((await call("POST", seen, "root", { until: "today" })).status).toBe(422);
    const noDay = { until: "2026-02-31T00:00:00.000Z" };
    expect((await call("POST", seen, "root", noDay)).status).toBe(422);
    // One found after the list was read is still told.
    const third = await attach("invented-third.tif");
    await new Promise((resolve) => setTimeout(resolve, 5));
    await saveFixityCheck(w.db, w.a, third, "unreadable");
    expect((await call("POST", seen, "root", { until: now.unseen.newest })).json).toEqual({
      seen: 2,
    });
    expect(await urgent("root")).toMatchObject([{ kind: "files_newly_failed", count: 1 }]);
    const later = await report();
    expect(later.unseen).toMatchObject({ count: 1, keys: [`${third}:primary`] });
    expect((await call("POST", seen, "root", { until: later.unseen.newest })).json).toEqual({
      seen: 1,
    });
    // The banner goes at once; the bell still says it, since it is still true.
    expect(await urgent("root")).toEqual([]);
    const { notifications } = (await call("GET", "/api/notifications", "root")).json as {
      notifications: { kind: string; count: number }[];
    };
    expect(notifications.find((n) => n.kind === "files_failed_check")).toMatchObject({ count: 3 });
    // Somebody looked before an email went: none is needed.
    expect(await look()).toBe(0);
  });

  it("names neither a title kept from emails nor its file", async () => {
    await w.db.execute(sql`
      INSERT INTO public.cultural_protocols
        (organization_id, site_id, id, name, description, access, changed_by)
      VALUES (${w.a}::uuid, ${w.a1}::uuid, gen_random_uuid(), 'Invented protocol',
              'Invented words', 'strict', ${w.root}::uuid)`);
    await w.db.execute(sql`
      INSERT INTO public.record_protocols (organization_id, record_id, protocol_id, set_by)
      SELECT organization_id, ${asset}::uuid, id, changed_by FROM public.cultural_protocols`);
    const kept = await attach("invented-kept.tif");
    await saveFixityCheck(w.db, w.a, kept, "missing");
    expect(await look()).toBe(2);
    expect(mails[0]?.files).toMatchObject([{ fileName: null, recordTitle: null }]);
  });

  it("waits, marking nothing, with nobody to tell or no room, and sends once from two servers", async () => {
    const more = await attach("invented-more.tif");
    await saveFixityCheck(w.db, w.a, more, "missing");
    expect(await look({ recipients: () => Promise.resolve([]) })).toBe(0);
    expect(await look({ room: () => 1 })).toBe(0);
    const [a, b] = await Promise.all([look(), look()]);
    expect(a + b).toBe(2);
    expect(mails).toHaveLength(2);
  });

  it("isn't stopped by an email that can't be handed over", async () => {
    const lost = await attach("invented-lost.tif");
    await saveFixityCheck(w.db, w.a, lost, "missing");
    const logged: string[] = [];
    const runner = startFixityAlerts({
      db: w.db,
      recipients: () => Promise.resolve(MANAGERS),
      deliver: (m) => {
        if (m.email === MANAGERS[0]) return Promise.reject(new Error("invented refusal"));
        mails.push(m);
        return Promise.resolve();
      },
      log: (r) => logged.push(`${r.event} ${"operation" in r ? r.operation : ""}`.trim()),
      intervalMs: 60_000,
    });
    await runner.runNow();
    await runner.stop();
    expect(mails.map((m) => m.email)).toEqual([MANAGERS[1]]);
    expect(logged).toEqual(["service_error fixityAlerts", "fixity_alerts"]);
  });

  it("runs in the server's background job once email is set up", async () => {
    const found = await attach("invented-found.tif");
    await saveFixityCheck(w.db, w.a, found, "missing");
    const build = mkdtempSync(join(tmpdir(), "oculus-fixity-admin-"));
    writeFileSync(join(build, "index.html"), "<!doctype html><title>Oculus</title>");
    const managers = await w.db.rows<{ email: string }>(
      sql`SELECT email FROM public.users WHERE system_admin AND disabled_at IS NULL`,
    );
    const nothing = (): Promise<void> => Promise.resolve();
    const server = async (realSender: boolean): Promise<void> => {
      const running = await buildAdminServer({
        db: w.db,
        env: {
          NODE_ENV: "development",
          OCULUS_ORIGINS: "http://localhost",
          OCULUS_ADMIN_ORIGIN: "http://localhost",
          OCULUS_SECRET_KEY: FAKE_TEST_SECRET_KEY,
          OCULUS_FILES_DIR: dir,
        },
        adminFiles: loadAdminFiles(build),
        log: () => undefined,
        mailer: {
          deliverReset: nothing,
          writeIn: () => undefined,
          deliverInvitation: nothing,
          deliverEnrolment: nothing,
          deliverPasswordChanged: nothing,
          deliverAlert: nothing,
          outbox: { room: () => 100 },
          deliverFixityFailed: (m: FixityFailedMailInput) => {
            mails.push(m);
            return Promise.resolve();
          },
          realSender,
          close: nothing,
        } as unknown as Mailer,
        housekeeping: { cleanupFirstAfterMs: 60_000, noticesEveryMs: 10 },
      });
      const deadline = Date.now() + (realSender ? 15_000 : 300);
      while (mails.length < managers.length && Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      await running.close();
    };
    await server(false);
    expect(mails).toEqual([]);
    await server(true);
    expect(managers.length).toBeGreaterThan(0);
    expect(mails.map((m) => m.email).sort()).toEqual(managers.map((m) => m.email).sort());
    rmSync(build, { recursive: true, force: true });
  }, 40_000);
});

describe("renderFixityFailed", () => {
  const input: FixityFailedMailInput = {
    email: "one@example.org",
    organizationName: "Invented Archive",
    count: 3,
    files: [
      {
        location: "primary",
        outcome: "mismatch",
        fileName: "letter\u202e one.tif",
        recordTitle: "An invented\nletter",
        goodAt: "2026-09-22T10:05:00.000Z",
      },
      { location: "second", outcome: "missing", fileName: null, recordTitle: null, goodAt: null },
    ],
  };

  it("says which file, of which record, what is wrong and when it was last good", () => {
    const mail = renderFixityFailed(input, "https://admin.example");
    expect([mail.kind, laneOf(mail.kind)]).toEqual(["fixity_failed", "notice"]);
    expect(mail.subject).toBe("3 stored files failed their check");
    expect(mail.text).toContain(
      '"letter one.tif" in "An invented letter" has changed. Last checked good at 10:05 UTC on 22 September 2026.',
    );
    expect(mail.text).toContain("A file (see it in Oculus), its second copy, is missing.");
    expect(mail.text).toContain("And 1 more.");
    expect(mail.text).toContain("https://admin.example/settings/fixity");
    expect(mail.html).not.toContain("\u202e");
    expect(renderFixityFailed({ ...input, count: 2 }, "https://admin.example").text).not.toContain(
      "more.",
    );
  });

  it("refuses what it can't build", () => {
    const build = (over: Partial<FixityFailedMailInput>) => () =>
      renderFixityFailed({ ...input, ...over }, "https://admin.example");
    expect(build({ files: [] })).toThrow(/bad_value/);
    expect(build({ count: 1 })).toThrow(/bad_value/);
    expect(build({ email: "Not An Address" })).toThrow(/bad_address/);
  });
});
