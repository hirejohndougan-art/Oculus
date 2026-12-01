// A site's logo (T-079c, D-138, migration 0137) over the staff API against
// a fresh migrated database and a throwaway files folder: set with a text
// description (required), shown inline, described again from the version
// read, replaced and taken off, each logged; only a PNG, JPEG or WebP
// within its limits; only for people who manage that site's settings
// (another site, another organization's, or none to manage: 404); its copy
// counted in the quota and kept from the purge while a logo names it.
// Every name and byte is invented.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor } from "@oculus/core";
import { endSession, organizationFileBytes, sql } from "@oculus/db";
import { createService, logoMotion, openFileStore, type FileStore } from "@oculus/service";
import type { FastifyInstance } from "fastify";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, serviceErrorLogger, staffApiRoutes } from "./staff-api.js";
import { fullSession, makeWorld, type World } from "./staff-api.fixtures.js";
import { pngFrom, pngOf, webpHeader } from "../../service/src/images.fixtures.js";
import { actorOf } from "../../service/src/people.fixtures.js";

const ORIGIN = "http://localhost";

let w: World;
let filesDir: string;
let store: FileStore;
let app: FastifyInstance;
const tokens: Record<string, string> = {};

const PNG = pngOf(320, 120, new Uint8Array([0]));
const WEBP = webpHeader(200, 80);

function call(
  method: "GET" | "POST" | "PUT" | "DELETE",
  url: string,
  as: string,
  options: { body?: Buffer | Record<string, unknown>; ifMatch?: string } = {},
) {
  const token = tokens[as] ?? "";
  const headers: Record<string, string> = {
    host: "localhost",
    origin: ORIGIN,
    cookie: `${OCULUS_COOKIES.session}=${token}`,
  };
  if (method !== "GET") headers[CSRF_HEADER] = csrfTokenFor(token) ?? "";
  if (options.ifMatch !== undefined) headers["if-match"] = options.ifMatch;
  let payload: string | Buffer | undefined;
  if (Buffer.isBuffer(options.body)) {
    headers["content-type"] = "application/octet-stream";
    payload = options.body;
  } else if (options.body !== undefined) {
    headers["content-type"] = "application/json";
    payload = JSON.stringify(options.body);
  }
  return app.inject({ method, url, headers, ...(payload === undefined ? {} : { payload }) });
}

/** A PNG's IHDR data: 8-bit greyscale. */
function ihdr(width: number, height: number): Uint8Array {
  const data = Buffer.alloc(13);
  data.writeUInt32BE(width, 0);
  data.writeUInt32BE(height, 4);
  data[8] = 8;
  return data;
}
/** An animated PNG: an `acTL` chunk before the first `IDAT`. */
const APNG = pngFrom([
  ["IHDR", ihdr(64, 64)],
  ["acTL", Buffer.from([0, 0, 0, 2, 0, 0, 0, 0])],
  ["IDAT", new Uint8Array([0])],
  ["IEND", new Uint8Array(0)],
]);
/** The same, with 5,000 bytes of text first: its `acTL` is past the bytes read for sniffing. */
const APNG_LATE = pngFrom([
  ["IHDR", ihdr(64, 64)],
  ["tEXt", Buffer.alloc(5000, 0x41)],
  ["acTL", Buffer.from([0, 0, 0, 2, 0, 0, 0, 0])],
  ["IDAT", new Uint8Array([0])],
  ["IEND", new Uint8Array(0)],
]);
/** A WebP whose `VP8X` header says animated (flag 0x02), 64 by 64. */
function webpX(flags: number): Buffer {
  const chunk = Buffer.concat([
    Buffer.from("VP8X"),
    Buffer.from([10, 0, 0, 0, flags, 0, 0, 0, 63, 0, 0, 63, 0, 0]),
  ]);
  const size = Buffer.alloc(4);
  size.writeUInt32LE(4 + chunk.length);
  return Buffer.concat([Buffer.from("RIFF"), size, Buffer.from("WEBP"), chunk]);
}

const logoUrl = (site: string) => `/api/sites/${site}/logo`;
/** Takes the site's logo off from the version it has now (T-084a2a). */
async function takeOff(site: string, as = "root") {
  const read = await call("GET", logoUrl(site), as);
  const version =
    read.statusCode === 200
      ? (read.json<{ logo: { version: number } | null }>().logo?.version ?? 1)
      : 1;
  return call("DELETE", logoUrl(site), as, { ifMatch: `"v${String(version)}"` });
}
const upload = (site: string, body: Buffer, description: string | undefined, as = "root") =>
  call(
    "POST",
    `${logoUrl(site)}${description === undefined ? "" : `?description=${encodeURIComponent(description)}`}`,
    as,
    { body },
  );

async function events(site: string) {
  return w.db.rows<{ kind: string; sha256: string }>(sql`
    SELECT kind, sha256 FROM public.site_logo_events WHERE site_id = ${site}::uuid
    ORDER BY occurred_at, id`);
}

beforeAll(async () => {
  w = await makeWorld();
  filesDir = mkdtempSync(join(tmpdir(), "oculus-site-logo-"));
  store = await openFileStore({ dir: filesDir, maxFileBytes: 8 * 1024 * 1024 });
  expect(await createService(w.db, { files: store }).bindFileStore()).toEqual({ ok: true });
  const service = createService(w.db, {
    onError: serviceErrorLogger(() => undefined),
    files: store,
  });
  app = await buildServer({
    env: { OCULUS_ORIGINS: ORIGIN },
    logger: false,
    routes: staffApiRoutes({
      db: w.db,
      service,
      files: store,
      rateLimits: { write: 10_000, read: 10_000 },
    }),
  });
  for (const [name, user, org] of [
    ["root", w.root, w.a],
    ["manager", w.manager, w.a],
    ["cataloger", w.cataloger, w.a],
    ["stranger", w.stranger, w.b],
  ] as const) {
    tokens[name] = (await fullSession(w.db, user, org)).token;
  }
}, 120_000);

afterAll(async () => {
  await app.close();
  await w.db.close();
  await w.testDb.drop();
  rmSync(filesDir, { recursive: true, force: true });
});

describe("a site's logo", () => {
  it("is set with its description, read back, and shown inline", async () => {
    expect((await call("GET", logoUrl(w.a1), "root")).json()).toEqual({ logo: null });
    const before = await organizationFileBytes(w.db, w.a);
    const set = await upload(w.a1, PNG, "  Invented Historical Society, a lighthouse  ");
    expect(set.statusCode, set.body).toBe(201);
    expect(set.json<{ logo: Record<string, unknown> }>().logo).toMatchObject({
      mediaType: "image/png",
      width: 320,
      height: 120,
      size: PNG.length,
      description: "Invented Historical Society, a lighthouse",
      version: 1,
      scan: "not_scanned",
    });
    expect((await call("GET", logoUrl(w.a1), "root")).json<{ logo: unknown }>().logo).toMatchObject(
      { description: "Invented Historical Society, a lighthouse" },
    );
    const shown = await call("GET", `${logoUrl(w.a1)}/content`, "root");
    expect(shown.statusCode).toBe(200);
    expect(shown.headers["content-type"]).toBe("image/png");
    expect(shown.headers["content-disposition"]).toMatch(/^inline/);
    expect(shown.rawPayload.equals(PNG)).toBe(true);
    // Counted in the organization's quota.
    expect(await organizationFileBytes(w.db, w.a)).toBe(before + PNG.length);
    expect((await events(w.a1)).map((e) => e.kind)).toEqual(["placing", "attached"]);
  });

  it("refuses a logo without a description, or one that isn't a plain image within its limits", async () => {
    for (const [what, body, description, status] of [
      ["no description", PNG, undefined, 422],
      ["a blank description", PNG, "   ", 422],
      ["two lines", PNG, "one\ntwo", 422],
      // As a file name: no line separator, no bidirectional or zero-width format character.
      ["a line separator", PNG, "one\u2028two", 422],
      ["a bidirectional override", PNG, "Society \u202egnp.ogol", 422],
      ["a zero-width space", PNG, "Soc\u200biety", 422],
      ["too long a description", PNG, "x".repeat(251), 422],
      ["text", Buffer.from("not an image at all"), "Text", 422],
      ["SVG", Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'), "Vector", 422],
      ["too wide", pngOf(4001, 10, new Uint8Array([0])), "Wide", 422],
      ["over 2 MB", Buffer.concat([PNG, Buffer.alloc(2 * 1024 * 1024)]), "Huge", 413],
    ] as const) {
      const r = await upload(w.a2, body, description);
      expect([what, r.statusCode]).toEqual([what, status]);
    }
    expect((await call("GET", logoUrl(w.a2), "root")).json()).toEqual({ logo: null });
  });

  it("is only for people who manage the site's settings; others' sites answer 404", async () => {
    // A1's site manager may set A1's, not A2's.
    expect((await upload(w.a1, WEBP, "A1's manager's logo", "manager")).statusCode).toBe(201);
    expect((await upload(w.a2, WEBP, "Not theirs", "manager")).statusCode).toBe(404);
    expect((await call("GET", logoUrl(w.a2), "manager")).statusCode).toBe(404);
    // A cataloger manages no site.
    expect((await upload(w.a1, WEBP, "No", "cataloger")).statusCode).toBe(404);
    expect((await call("GET", logoUrl(w.a1), "cataloger")).statusCode).toBe(404);
    expect((await takeOff(w.a1, "cataloger")).statusCode).toBe(404);
    // Another organization's site, a made-up site and a malformed ID: the same 404.
    for (const site of [w.b1, "00000000-0000-4000-8000-000000000999", "not-a-site"]) {
      expect([site, (await call("GET", logoUrl(site), "root")).statusCode]).toEqual([site, 404]);
      expect([site, (await upload(site, PNG, "x")).statusCode]).toEqual([site, 404]);
    }
    expect((await call("GET", logoUrl(w.a1), "stranger")).statusCode).toBe(404);
  });

  it("is replaced by a new one, the old copy logged as removed and no longer kept", async () => {
    const old = (
      await w.db.rows<{ sha256: string }>(sql`
      SELECT sha256 FROM public.site_logos WHERE site_id = ${w.a1}::uuid`)
    )[0]?.sha256;
    const r = await upload(w.a1, PNG, "Back to the lighthouse");
    expect(r.statusCode).toBe(201);
    const kinds = (await events(w.a1)).map((e) => e.kind);
    expect(kinds.slice(-3)).toEqual(["placing", "removed", "attached"]);
    const kept = await w.db.rows<{ old: boolean; now: boolean }>(sql`
      SELECT public.stored_content_kept(${w.a}::uuid, ${old ?? ""}) AS old,
        public.stored_content_kept(${w.a}::uuid,
          (SELECT sha256 FROM public.site_logos WHERE site_id = ${w.a1}::uuid)) AS now`);
    expect(kept).toEqual([{ old: false, now: true }]);
  });

  it("is described again from the version read", async () => {
    const current = (await call("GET", logoUrl(w.a1), "root")).json<{
      logo: { version: number };
    }>().logo;
    const ok = await call("PUT", `${logoUrl(w.a1)}/description`, "root", {
      body: { description: "The Society's lighthouse, in blue" },
      ifMatch: `"v${String(current.version)}"`,
    });
    expect(ok.statusCode, ok.body).toBe(200);
    expect(ok.json<{ logo: { version: number; description: string } }>().logo).toMatchObject({
      version: current.version + 1,
      description: "The Society's lighthouse, in blue",
    });
    const stale = await call("PUT", `${logoUrl(w.a1)}/description`, "root", {
      body: { description: "Stale" },
      ifMatch: `"v${String(current.version)}"`,
    });
    expect(stale.statusCode).toBe(412);
    const missing = await call("PUT", `${logoUrl(w.a1)}/description`, "root", {
      body: { description: "No If-Match" },
    });
    expect(missing.statusCode).toBe(428);
    const bad = await call("PUT", `${logoUrl(w.a1)}/description`, "root", {
      body: { description: "" },
      ifMatch: `"v${String(current.version + 1)}"`,
    });
    expect(bad.statusCode).toBe(422);
  });

  it("is taken off only from the version read (T-084a2a)", async () => {
    const before = (await call("GET", logoUrl(w.a1), "root")).json<{
      logo: { version: number };
    }>().logo;
    // No version: refused before anything is read.
    expect((await call("DELETE", logoUrl(w.a1), "root")).statusCode).toBe(428);
    expect(
      (await call("DELETE", logoUrl(w.a1), "root", { ifMatch: '"nonsense"' })).statusCode,
    ).toBe(400);
    // Someone else describes it (or sets another image) meanwhile: kept.
    const described = await call("PUT", `${logoUrl(w.a1)}/description`, "root", {
      body: { description: "Described by someone else meanwhile" },
      ifMatch: `"v${String(before.version)}"`,
    });
    expect(described.statusCode, described.body).toBe(200);
    const stale = await call("DELETE", logoUrl(w.a1), "root", {
      ifMatch: `"v${String(before.version)}"`,
    });
    expect([stale.statusCode, stale.json<{ error: string }>().error]).toEqual([
      412,
      "version_conflict",
    ]);
    expect((await call("GET", logoUrl(w.a1), "root")).json()).toMatchObject({
      logo: { description: "Described by someone else meanwhile" },
    });
    expect((await events(w.a1)).at(-1)?.kind).not.toBe("removed");
    // A person who may not manage the site learns nothing from a version.
    const other = await call("DELETE", logoUrl(w.a1), "cataloger", {
      ifMatch: `"v${String(before.version + 1)}"`,
    });
    expect(other.statusCode).toBe(404);
  });

  it("is taken off, logged, and then answers as none", async () => {
    const r = await takeOff(w.a1);
    expect([r.statusCode, r.json()]).toEqual([200, { removed: true }]);
    expect((await call("GET", logoUrl(w.a1), "root")).json()).toEqual({ logo: null });
    expect((await call("GET", `${logoUrl(w.a1)}/content`, "root")).statusCode).toBe(404);
    expect((await takeOff(w.a1)).statusCode).toBe(404);
    expect((await events(w.a1)).at(-1)?.kind).toBe("removed");
  });

  it("never lets a version read from one image describe another", async () => {
    // Someone reads the logo, then someone else replaces the image.
    expect((await upload(w.a1, PNG, "The first image")).statusCode).toBe(201);
    const read = (await call("GET", logoUrl(w.a1), "root")).json<{
      logo: { id: string; version: number };
    }>().logo;
    const replaced = (await upload(w.a1, WEBP, "The second image")).json<{
      logo: { id: string; version: number };
    }>().logo;
    expect(replaced.id).not.toBe(read.id);
    expect(replaced.version).toBeGreaterThan(read.version);
    const stale = await call("PUT", `${logoUrl(w.a1)}/description`, "root", {
      body: { description: "Words for the first image" },
      ifMatch: `"v${String(read.version)}"`,
    });
    expect(stale.statusCode).toBe(412);
    // Taken off and set again: still above every version the site's logos had.
    const described = await call("PUT", `${logoUrl(w.a1)}/description`, "root", {
      body: { description: "The second image, described again" },
      ifMatch: `"v${String(replaced.version)}"`,
    });
    expect(described.statusCode, described.body).toBe(200);
    expect((await takeOff(w.a1)).statusCode).toBe(200);
    const third = (await upload(w.a1, PNG, "The third image")).json<{
      logo: { version: number };
    }>().logo;
    expect(third.version).toBe(replaced.version + 2);
    for (const version of [read.version, replaced.version, replaced.version + 1]) {
      const r = await call("PUT", `${logoUrl(w.a1)}/description`, "root", {
        body: { description: "Words for an earlier image" },
        ifMatch: `"v${String(version)}"`,
      });
      expect([version, r.statusCode]).toEqual([version, 412]);
    }
    expect((await call("GET", logoUrl(w.a1), "root")).json()).toMatchObject({
      logo: { description: "The third image", version: third.version },
    });
    // The database holds it too: a new row can't start at a version already used.
    expect((await takeOff(w.a1)).statusCode).toBe(200);
    await expect(
      w.db.execute(sql`
        INSERT INTO public.site_logos (organization_id, site_id, id, sha256, byte_size,
          media_type, width, height, description, set_by, version)
        VALUES (${w.a}::uuid, ${w.a1}::uuid, gen_random_uuid(), ${"ab".repeat(32)}, 10,
          'image/png', 1, 1, 'Starts too low', ${actorOf(w.root)}, ${third.version})`),
    ).rejects.toThrow(/above every version/);
    // And a removal is never logged without the version it reached.
    await expect(
      w.db.execute(sql`
        INSERT INTO public.site_logo_events (organization_id, id, kind, logo_id, site_id, sha256,
          byte_size, actor)
        VALUES (${w.a}::uuid, gen_random_uuid(), 'removed', gen_random_uuid(), ${w.a1}::uuid,
          ${"ab".repeat(32)}, 10, ${actorOf(w.root)})`),
    ).rejects.toThrow(/site_logo_events_logo_version/);
  });

  it("is not set for a session that has ended or isn't the person's (S-060b)", async () => {
    const service = createService(w.db, { files: store });
    const receive = async () => {
      const received = await store.receive(
        w.a,
        (async function* () {
          await Promise.resolve();
          yield PNG;
        })(),
      );
      if (!received.ok) throw new Error(received.code);
      return received.file;
    };
    const ended = await fullSession(w.db, w.root, w.a);
    await endSession(w.db, ended.token);
    const someoneElse = (await fullSession(w.db, w.manager, w.a)).sessionId;
    const before = (await events(w.a1)).length;
    for (const sessionId of [ended.sessionId, someoneElse, "not-a-session"]) {
      const r = await service.setSiteLogo(
        { organizationId: w.a, actor: actorOf(w.root) },
        w.a1,
        await receive(),
        { description: "After the session ended", sessionId },
      );
      expect(r.ok ? "set" : r.issues.map((i) => i.code)).toEqual(["no_session"]);
    }
    // Nothing placed, logged or set.
    expect((await events(w.a1)).length).toBe(before);
    expect((await call("GET", logoUrl(w.a1), "root")).json()).toEqual({ logo: null });
    const live = (await fullSession(w.db, w.root, w.a)).sessionId;
    const ok = await service.setSiteLogo(
      { organizationId: w.a, actor: actorOf(w.root) },
      w.a1,
      await receive(),
      { description: "A live session's logo", sessionId: live },
    );
    expect(ok.ok).toBe(true);
  });

  it("is a still image: an animated PNG or WebP is refused, whatever its size (S-108)", async () => {
    await call("DELETE", logoUrl(w.a2), "root");
    for (const [what, body] of [
      ["an animated PNG", APNG],
      ["an animated PNG whose animation chunk is past the first 4 KiB", APNG_LATE],
      ["an animated WebP", webpX(0x02)],
      [
        "an animated WebP longer than the bytes read",
        Buffer.concat([webpX(0x02), Buffer.alloc(6000)]),
      ],
    ] as const) {
      const r = await upload(w.a2, body, "Moving");
      expect([what, r.statusCode]).toEqual([what, 422]);
      expect([what, r.body.includes("animated")]).toEqual([what, true]);
    }
    expect((await call("GET", logoUrl(w.a2), "root")).json()).toEqual({ logo: null });
    // Told from the first bytes alone.
    expect(logoMotion("image/png", PNG)).toBe("still");
    expect(logoMotion("image/png", APNG)).toBe("animated");
    expect(logoMotion("image/png", APNG_LATE.subarray(0, 4096))).toBe("unknown");
    expect(logoMotion("image/png", APNG_LATE)).toBe("animated");
    expect(logoMotion("image/webp", WEBP)).toBe("still");
    expect(logoMotion("image/webp", webpX(0x10))).toBe("still");
    expect(logoMotion("image/webp", webpX(0x12))).toBe("animated");
    expect(logoMotion("image/jpeg", new Uint8Array([0xff, 0xd8, 0xff]))).toBe("still");
    expect(logoMotion("image/gif", new Uint8Array(20))).toBe("unknown");
  });

  it("keeps every description its logos have had, with who and when (S-108)", async () => {
    await call("DELETE", logoUrl(w.a2), "root");
    const before = (await call("GET", `${logoUrl(w.a2)}/history`, "root")).json<{
      descriptions: unknown[];
    }>().descriptions.length;
    const first = (await upload(w.a2, PNG, "The first words")).json<{
      logo: { id: string; version: number };
    }>().logo;
    const again = await call("PUT", `${logoUrl(w.a2)}/description`, "root", {
      body: { description: "Better words" },
      ifMatch: `"v${String(first.version)}"`,
    });
    expect(again.statusCode, again.body).toBe(200);
    const second = (await upload(w.a2, WEBP, "A new image")).json<{
      logo: { id: string; version: number };
    }>().logo;
    // Taken off with its version (T-084a2a: a removal without one is 428).
    expect(
      (await call("DELETE", logoUrl(w.a2), "root", { ifMatch: `"v${String(second.version)}"` }))
        .statusCode,
    ).toBe(200);
    const history = (await call("GET", `${logoUrl(w.a2)}/history`, "root")).json<{
      descriptions: {
        logoId: string;
        version: number;
        description: string;
        actor: string;
        at: string;
      }[];
    }>().descriptions;
    // Newest first; the removed and the replaced logos' words are still there.
    expect(
      history.slice(0, history.length - before).map((d) => [d.logoId, d.version, d.description]),
    ).toEqual([
      [second.id, second.version, "A new image"],
      [first.id, first.version + 1, "Better words"],
      [first.id, first.version, "The first words"],
    ]);
    expect(history[0]?.actor).toBe(actorOf(w.root));
    expect(history[0]?.at).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
    // Only for people who manage the site's settings, as the logo itself.
    expect((await call("GET", `${logoUrl(w.a2)}/history`, "manager")).statusCode).toBe(404);
    expect((await call("GET", `${logoUrl(w.a2)}/history`, "cataloger")).statusCode).toBe(404);
    expect((await call("GET", `${logoUrl(w.a2)}/history`, "stranger")).statusCode).toBe(404);
    expect((await call("GET", `${logoUrl(w.b1)}/history`, "root")).statusCode).toBe(404);
    // The database writes it with the row, whoever changes the words, and nothing rewrites it.
    expect((await upload(w.a2, PNG, "Set over the API")).statusCode).toBe(201);
    await w.db.execute(sql`UPDATE public.site_logos SET description = 'Changed in the database',
      version = version + 1 WHERE site_id = ${w.a2}::uuid`);
    const logged = await w.db.rows<{ description: string }>(sql`
      SELECT description FROM public.site_logo_descriptions WHERE site_id = ${w.a2}::uuid
      ORDER BY version DESC LIMIT 2`);
    expect(logged.map((row) => row.description)).toEqual([
      "Changed in the database",
      "Set over the API",
    ]);
    await expect(
      w.db.execute(sql`UPDATE public.site_logo_descriptions SET description = 'Rewritten'
        WHERE site_id = ${w.a2}::uuid`),
    ).rejects.toThrow();
    await expect(
      w.db.execute(sql`DELETE FROM public.site_logo_descriptions WHERE site_id = ${w.a2}::uuid`),
    ).rejects.toThrow();
    await call("DELETE", logoUrl(w.a2), "root");
  });

  it("is guarded by the database: the image never changes in place, and the log is append-only", async () => {
    expect((await upload(w.a2, PNG, "A2's logo")).statusCode).toBe(201);
    await expect(
      w.db.execute(sql`UPDATE public.site_logos SET width = 1, version = version + 1
        WHERE site_id = ${w.a2}::uuid`),
    ).rejects.toThrow(/never changes in place/);
    await expect(
      w.db.execute(sql`UPDATE public.site_logos SET description = 'Skipped a version',
        version = version + 2 WHERE site_id = ${w.a2}::uuid`),
    ).rejects.toThrow(/next version/);
    await expect(
      w.db.execute(sql`UPDATE public.site_logos SET media_type = 'image/svg+xml'
        WHERE site_id = ${w.a2}::uuid`),
    ).rejects.toThrow();
    await expect(
      w.db.execute(sql`DELETE FROM public.site_logo_events WHERE site_id = ${w.a2}::uuid`),
    ).rejects.toThrow();
  });

  // S-101a (S-081, D-182): the logo's stream is counted from the check, as
  // a record's file is (`countedDownload`), so a burst can't pass the cap.
  it("keeps a burst of logo reads from one session to its cap, and frees the count", async () => {
    expect((await upload(w.a1, PNG, "An invented logo for the burst")).statusCode).toBeLessThan(
      300,
    );
    // The first read waits inside the service until the others have been
    // answered, so the three overlap whatever order the server takes them in.
    let entered: () => void = () => undefined;
    const arrived = new Promise<void>((resolve) => {
      entered = resolve;
    });
    let open: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      open = resolve;
    });
    let held = true;
    const real = createService(w.db, { files: store });
    const service: typeof real = {
      ...real,
      siteLogoContent: async (...args) => {
        if (held) {
          entered();
          await gate;
        }
        return real.siteLogoContent(...args);
      },
    };
    const capped = await buildServer({
      env: { OCULUS_ORIGINS: ORIGIN },
      logger: false,
      routes: staffApiRoutes({
        db: w.db,
        service,
        files: store,
        downloads: { perSession: 1 },
        rateLimits: { write: 10_000, read: 10_000 },
      }),
    });
    const read = (url: string) =>
      capped.inject({
        method: "GET",
        url,
        headers: {
          host: "localhost",
          origin: ORIGIN,
          cookie: `${OCULUS_COOKIES.session}=${tokens.root ?? ""}`,
        },
      });
    try {
      const url = `${logoUrl(w.a1)}/content`;
      const first = read(url);
      await arrived;
      const others = await Promise.all([read(url), read(url)]);
      expect(others.map((r) => r.statusCode)).toEqual([429, 429]);
      held = false;
      open();
      expect((await first).statusCode).toBe(200);
      // Freed after the one sent whole, and after an unknown site (a refusal).
      expect((await read(url)).statusCode).toBe(200);
      expect(
        (await read(`${logoUrl("00000000-0000-4000-8000-000000000000")}/content`)).statusCode,
      ).toBe(404);
      expect((await read(url)).statusCode).toBe(200);
    } finally {
      await capped.close();
    }
  });
});
