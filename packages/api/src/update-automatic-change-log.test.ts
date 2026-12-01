// Automatic updates in the change log (T-106b, D-208, migration 0263),
// against a fresh migrated database: an automatic install, a release
// downloaded that waits for the command, a failed step, and a system
// manager turning automatic updates on and off are written with the right
// actor and source, refused in any other shape (by the database too), and
// shown to system managers only, as "automatic". Every person and version
// is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type UserId } from "@oculus/core";
import { insertSystemEvent, sql } from "@oculus/db";
import type { FastifyInstance } from "fastify";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { serviceErrorLogger, staffApiRoutes, type ApiLogRecord } from "./staff-api.js";
import { fullSession, makeWorld, type World } from "./staff-api.fixtures.js";
import { automaticChangeLog, updateChangeLog } from "./update-change-log.js";
import { AUTOMATIC } from "./update-manager.js";
import { testKeyring } from "../../db/src/second-factor.fixtures.js";
import { SAME_ORIGIN, TEST_ENV } from "./test-server.fixtures.js";

let w: World;
let app: FastifyInstance;
const logged: ApiLogRecord[] = [];
const tokens: Record<string, string> = {};

beforeAll(async () => {
  w = await makeWorld({ onError: serviceErrorLogger((r) => logged.push(r)) });
  app = await buildServer({
    env: TEST_ENV,
    routes: staffApiRoutes({
      db: w.db,
      service: w.service,
      log: (r) => logged.push(r),
      people: {
        keys: testKeyring(),
        deliverInvitation: () => Promise.resolve(),
        deliverEnrolment: () => Promise.resolve(),
        deliverReset: () => Promise.resolve(),
      },
    }),
  });
  const make = async (name: string, user: UserId) => {
    tokens[name] = (await fullSession(w.db, user, w.a)).token;
  };
  await make("root", w.root);
  await make("manager", w.manager);
  const log = automaticChangeLog(w.db);
  await log.setting(w.root, true);
  await updateChangeLog(
    w.db,
    "admin",
  )({ kind: "install", version: "1.1.0", from: "1.0.0", at: "", by: AUTOMATIC });
  await log.step("update_downloaded", "1.2.0", "1.1.0");
  await log.step("update_failed", "1.3.0", "1.1.0");
  await log.setting(w.root, false);
}, 120_000);

afterAll(async () => {
  await app.close();
  await w.db.close();
  await w.testDb.drop();
});

async function trail(as: string) {
  const res = await app.inject({
    method: "GET",
    url: "/api/audit?limit=100",
    headers: {
      origin: SAME_ORIGIN.origin,
      cookie: `${OCULUS_COOKIES.session}=${tokens[as] ?? ""}`,
    },
  });
  const json = JSON.parse(res.body) as { entries?: { type: string; kind?: string }[] };
  return (json.entries ?? []).filter((e) => e.type === "system");
}

describe("automatic updates in the change log", () => {
  it("writes each step with the right actor and source", async () => {
    expect(
      await w.db.rows(sql`
        SELECT kind, actor_id::text AS actor, source, version, from_version
        FROM public.system_events ORDER BY occurred_at, id`),
    ).toEqual([
      {
        kind: "automatic_updates_on",
        actor: w.root,
        source: null,
        version: null,
        from_version: null,
      },
      {
        kind: "update_installed",
        actor: null,
        source: "automatic",
        version: "1.1.0",
        from_version: "1.0.0",
      },
      {
        kind: "update_downloaded",
        actor: null,
        source: "automatic",
        version: "1.2.0",
        from_version: "1.1.0",
      },
      {
        kind: "update_failed",
        actor: null,
        source: "automatic",
        version: "1.3.0",
        from_version: "1.1.0",
      },
      {
        kind: "automatic_updates_off",
        actor: w.root,
        source: null,
        version: null,
        from_version: null,
      },
    ]);
  });

  it("shows them to system managers as automatic, and to nobody else", async () => {
    const entries = await trail("root");
    expect(entries).toEqual([
      expect.objectContaining({ kind: "automatic_updates_off", actor: `user:${w.root}` }),
      expect.objectContaining({ kind: "update_failed", actor: "automatic", version: "1.3.0" }),
      expect.objectContaining({ kind: "update_downloaded", actor: "automatic", version: "1.2.0" }),
      expect.objectContaining({ kind: "update_installed", actor: "automatic", version: "1.1.0" }),
      expect.objectContaining({ kind: "automatic_updates_on", actor: `user:${w.root}` }),
    ]);
    expect(await trail("manager")).toEqual([]);
  });

  it("refuses other shapes, in the code", async () => {
    await expect(
      updateChangeLog(
        w.db,
        "admin",
      )({ kind: "rollback", version: "1.0.0", from: "1.1.0", at: "", by: AUTOMATIC }),
    ).rejects.toThrow(TypeError);
    await expect(automaticChangeLog(w.db).setting("automatic", true)).rejects.toThrow(TypeError);
    await expect(
      w.db.transaction((tx) =>
        insertSystemEvent(tx, {
          actorId: w.root,
          kind: "update_downloaded",
          version: "1.2.0",
          fromVersion: null,
          source: "automatic",
        } as never),
      ),
    ).rejects.toThrow(TypeError);
    await expect(
      w.db.transaction((tx) =>
        insertSystemEvent(tx, {
          actorId: null,
          kind: "update_rolled_back",
          version: "1.2.0",
          fromVersion: null,
          source: "automatic",
        } as never),
      ),
    ).rejects.toThrow(TypeError);
  });

  it("refuses other shapes, in the database", async () => {
    const refused = async (statement: ReturnType<typeof sql>, constraint: string) => {
      await expect(w.db.execute(statement)).rejects.toMatchObject({ constraint });
    };
    // A person can't be "automatic", and the new kinds are automatic only.
    await refused(
      sql`INSERT INTO public.system_events (id, actor_id, kind, version, source)
          VALUES (gen_random_uuid(), ${w.root}::uuid, 'update_downloaded', '1.2.0', 'automatic')`,
      "system_events_source_known",
    );
    await refused(
      sql`INSERT INTO public.system_events (id, kind, version)
          VALUES (gen_random_uuid(), 'update_failed', '1.2.0')`,
      "system_events_shape",
    );
    // Automatic never rolls back.
    await refused(
      sql`INSERT INTO public.system_events (id, kind, version, source)
          VALUES (gen_random_uuid(), 'update_rolled_back', '1.2.0', 'automatic')`,
      "system_events_source_known",
    );
    // Turning on or off names a person and no version.
    await refused(
      sql`INSERT INTO public.system_events (id, kind)
          VALUES (gen_random_uuid(), 'automatic_updates_on')`,
      "system_events_shape",
    );
    await refused(
      sql`INSERT INTO public.system_events (id, actor_id, kind, version)
          VALUES (gen_random_uuid(), ${w.root}::uuid, 'automatic_updates_off', '1.0.0')`,
      "system_events_shape",
    );
    // A purge's sources stay the purge's.
    await refused(
      sql`INSERT INTO public.system_events (id, kind, version, source)
          VALUES (gen_random_uuid(), 'update_installed', '1.2.0', 'timer')`,
      "system_events_source_known",
    );
  });
});
