// The sign-in screens' pictures from the collection (T-124k, D-409): a
// system manager chooses published digital assets with a credit line; the
// signed-out list and picture routes answer only what the public may see of
// each (published, not hidden, its output readable, its file an image found
// clean), and only while it is chosen. Every record and file is invented.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor } from "@oculus/core";
import { insertTemplateVersion, sql } from "@oculus/db";
import { createService, openFileStore, type FileStore } from "@oculus/service";
import type { FastifyInstance } from "fastify";
import { testKeyring } from "../../db/src/second-factor.fixtures.js";
import { makeJpeg } from "../../service/src/images.fixtures.js";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { signInRoutes } from "./sign-in-api.js";
import { forgetSignInPictures, shownSignInPictures } from "./sign-in-pictures.js";
import { CSRF_HEADER, FILE_NAME_HEADER, staffApiRoutes } from "./staff-api.js";
import {
  INC,
  actorOf,
  fullSession,
  makeAs,
  makeWorld,
  ok,
  publishAs,
  type World,
} from "./staff-api.fixtures.js";

const ADMIN = "http://localhost";

let w: World;
let filesDir: string;
let store: FileStore;
let staff: FastifyInstance;
let app: FastifyInstance;
let rootToken = "";
let catalogerToken = "";

const asset = (title: string, templateKey = "t-asset") => ({
  kind: "digital_asset",
  mediaType: "image/jpeg",
  title,
  templateKey,
  fields: { rights: { uri: INC } },
});

async function staffCall(
  method: "GET" | "PUT" | "DELETE" | "POST",
  url: string,
  token: string,
  body?: unknown,
  headers: Record<string, string> = {},
) {
  return staff.inject({
    method,
    url,
    headers: {
      host: "localhost",
      origin: ADMIN,
      cookie: `${OCULUS_COOKIES.session}=${token}`,
      ...(method === "GET" ? {} : { [CSRF_HEADER]: csrfTokenFor(token) ?? "" }),
      ...(body === undefined || Buffer.isBuffer(body)
        ? {}
        : { "content-type": "application/json" }),
      ...headers,
    },
    ...(body === undefined ? {} : { payload: Buffer.isBuffer(body) ? body : JSON.stringify(body) }),
  });
}

async function upload(record: string, body: Buffer): Promise<string> {
  const r = await staffCall("POST", `/api/records/${record}/files`, rootToken, body, {
    "content-type": "application/octet-stream",
    "if-match": '"v1"',
    [FILE_NAME_HEADER]: encodeURIComponent("Donor's private name.jpg"),
  });
  expect([200, 201], r.body).toContain(r.statusCode);
  return r.json<{ file: { id: string } }>().file.id;
}

/** A published asset with one JPEG. */
async function publishedPicture(title: string, templateKey?: string) {
  const id = await makeAs(w, w.a, w.a1, asset(title, templateKey));
  const file = await upload(id, makeJpeg(64, 48));
  await publishAs(w, w.a, id);
  return { id, file };
}

const listed = async () => {
  forgetSignInPictures();
  return (
    await app.inject({
      method: "GET",
      url: "/api/sign-in-pictures",
      headers: { host: "localhost" },
    })
  ).json<{ pictures: { url: string; credit: string }[] }>().pictures;
};

const fetchPicture = (url: string) =>
  app.inject({ method: "GET", url, headers: { host: "localhost" } });

beforeAll(async () => {
  w = await makeWorld();
  filesDir = mkdtempSync(join(tmpdir(), "oculus-t124k-"));
  store = await openFileStore({ dir: filesDir, maxFileBytes: 8 * 1024 * 1024 });
  const service = createService(w.db, { files: store });
  expect(await service.bindFileStore()).toEqual({ ok: true });
  staff = await buildServer({
    env: { OCULUS_ORIGINS: ADMIN },
    logger: false,
    routes: staffApiRoutes({ db: w.db, service, files: store }),
  });
  app = await buildServer({
    env: { OCULUS_ORIGINS: ADMIN },
    logger: false,
    routes: signInRoutes({
      db: w.db,
      keys: testKeyring(),
      service,
      deliverReset: () => Promise.resolve(),
      log: () => undefined,
      signInPictures: { files: store },
    }),
  });
  rootToken = (await fullSession(w.db, w.root, w.a)).token;
  catalogerToken = (await fullSession(w.db, w.cataloger, w.a)).token;
  ok(
    await w.service.saveDublinCoreMapping(
      { organizationId: w.a, actor: actorOf(w.root) },
      "t-asset",
      { entries: [{ field: "rights", term: "rights" }] },
      { expectedVersion: 0 },
    ),
  );
}, 120_000);

afterAll(async () => {
  await staff.close();
  await app.close();
  await w.db.close();
  await w.testDb.drop();
  rmSync(filesDir, { recursive: true, force: true });
});

describe("sign-in pictures (T-124k)", () => {
  it("shows none until a system manager chooses one, then that picture and its credit only", async () => {
    expect(await listed()).toEqual([]);
    const { id, file } = await publishedPicture("An invented harbour at dusk");
    const chosen = await staffCall("PUT", `/api/records/${id}/sign-in-picture`, rootToken, {
      credit: "  Invented Studio, 1912  ",
    });
    expect(chosen.statusCode, chosen.body).toBe(200);
    expect(chosen.json()).toMatchObject({
      max: 12,
      pictures: [{ recordId: id, credit: "Invented Studio, 1912" }],
    });
    const pictures = await listed();
    expect(pictures).toEqual([
      { url: `/api/sign-in-pictures/${id}/${file}`, credit: "Invented Studio, 1912" },
    ]);
    // Nothing else of the asset: no title, no file name.
    const raw = JSON.stringify(pictures);
    expect(raw).not.toContain("harbour");
    expect(raw).not.toContain("Donor");
    const picture = await fetchPicture(pictures[0]?.url ?? "");
    expect(picture.statusCode).toBe(200);
    expect(picture.headers["content-type"]).toBe("image/jpeg");
    expect(picture.headers["x-content-type-options"]).toBe("nosniff");
    expect(String(picture.headers["content-disposition"])).not.toContain("Donor");
    // Taken away: gone from the list and its address.
    const removed = await staffCall("DELETE", `/api/records/${id}/sign-in-picture`, rootToken);
    expect(removed.statusCode).toBe(200);
    expect(await listed()).toEqual([]);
    expect((await fetchPicture(pictures[0]?.url ?? "")).statusCode).toBe(404);
    const log = await w.db.rows<{ action: string }>(sql`
      SELECT action FROM public.sign_in_picture_events WHERE record_id = ${id}::uuid
      ORDER BY occurred_at, id`);
    expect(log.map((r) => r.action)).toEqual(["chosen", "removed"]);
  });

  it("is for system managers only, a digital asset only, with a credit line of one plain line", async () => {
    const { id } = await publishedPicture("An invented lighthouse");
    const cataloger = await staffCall("PUT", `/api/records/${id}/sign-in-picture`, catalogerToken, {
      credit: "Invented",
    });
    expect(cataloger.statusCode).toBe(403);
    expect(
      (await staffCall("GET", "/api/organization/sign-in-pictures", catalogerToken)).statusCode,
    ).toBe(403);
    for (const credit of ["", "   ", "x".repeat(201), "two\nlines", "a‮bidi", 7]) {
      const r = await staffCall("PUT", `/api/records/${id}/sign-in-picture`, rootToken, { credit });
      expect([JSON.stringify(credit), r.statusCode]).toEqual([JSON.stringify(credit), 422]);
    }
    const object = await makeAs(w, w.a, w.a1, {
      kind: "object",
      title: "An invented chair",
      templateKey: "t-object",
      fields: { rights: { uri: INC } },
    });
    const notAsset = await staffCall("PUT", `/api/records/${object}/sign-in-picture`, rootToken, {
      credit: "Invented",
    });
    expect([notAsset.statusCode, notAsset.json()]).toMatchObject([
      422,
      { issues: [{ code: "not_an_asset" }] },
    ]);
    // Another organization's asset is unknown here.
    const elsewhere = await makeAs(w, w.b, w.b1, asset("An invented library view"));
    const other = await staffCall("PUT", `/api/records/${elsewhere}/sign-in-picture`, rootToken, {
      credit: "Invented",
    });
    expect(other.statusCode).toBe(404);
    // At most 12 for one organization.
    await w.db.execute(sql`DELETE FROM public.sign_in_pictures`);
    for (let i = 0; i < 12; i++) {
      const more = await makeAs(w, w.a, w.a1, asset(`An invented view ${String(i)}`));
      ok(
        await w.service.setSignInPicture({ organizationId: w.a, actor: actorOf(w.root) }, more, {
          credit: "Invented",
        }),
      );
    }
    const thirteenth = await staffCall("PUT", `/api/records/${id}/sign-in-picture`, rootToken, {
      credit: "Invented",
    });
    expect([thirteenth.statusCode, thirteenth.json()]).toMatchObject([
      422,
      { issues: [{ code: "too_many_pictures" }] },
    ]);
    await w.db.execute(sql`DELETE FROM public.sign_in_pictures`);
  });

  it("never shows a chosen asset the public may not see: a draft, withdrawn, hidden or held one", async () => {
    const root = { organizationId: w.a, actor: actorOf(w.root) };
    // A draft (never published).
    const draft = await makeAs(w, w.a, w.a1, asset("An invented draft view"));
    const draftFile = await upload(draft, makeJpeg(30, 30));
    ok(await w.service.setSignInPicture(root, draft, { credit: "Invented" }));
    // Published, then hidden from the public.
    const hidden = await publishedPicture("An invented hidden view");
    ok(await w.service.setSignInPicture(root, hidden.id, { credit: "Invented" }));
    ok(await w.service.setAssetHidden(root, hidden.id, { hidden: true }));
    // Published, but its output held (a template with no mapping).
    ok(
      await insertTemplateVersion(w.db, {
        key: "t-asset-unmapped",
        organizationId: w.a,
        label: "Unmapped picture",
        appliesTo: ["digital_asset"],
        fields: [
          {
            key: "rights",
            label: "rights",
            kind: "rights",
            required: false,
            repeatable: false,
            visibility: "public",
            inherited: false,
          },
        ],
      }),
    );
    const held = await publishedPicture("An invented held view", "t-asset-unmapped");
    ok(await w.service.setSignInPicture(root, held.id, { credit: "Invented" }));
    // One that may show, to be sure the list works at all.
    const shown = await publishedPicture("An invented shown view");
    ok(await w.service.setSignInPicture(root, shown.id, { credit: "Invented" }));
    const urls = (await listed()).map((p) => p.url);
    expect(urls).toEqual([`/api/sign-in-pictures/${shown.id}/${shown.file}`]);
    for (const [record, file] of [
      [draft, draftFile],
      [hidden.id, hidden.file],
      [held.id, held.file],
    ] as const) {
      expect((await fetchPicture(`/api/sign-in-pictures/${record}/${file}`)).statusCode).toBe(404);
    }
    // Its site behind a password, or closed: nothing, as its public host shows a visitor.
    let version = 0;
    for (const access of ["restricted", "password", "open"] as const) {
      const set = ok(
        await w.service.setSitePublicAccess(root, w.a1, access, { expectedVersion: version }),
      );
      version = set.version;
      if (access === "open") break;
      expect(await listed()).toEqual([]);
      expect(
        (await fetchPicture(`/api/sign-in-pictures/${shown.id}/${shown.file}`)).statusCode,
      ).toBe(404);
    }
    expect((await listed()).length).toBe(1);
    // Withdrawn: gone at once.
    ok(await w.service.withdraw(root, shown.id as never, { expectedVersion: 2 }));
    expect(await listed()).toEqual([]);
    // Malformed addresses: the same 404.
    for (const url of [
      `/api/sign-in-pictures/${shown.id}/not-a-file`,
      `/api/sign-in-pictures/x/${shown.file}`,
    ]) {
      expect((await fetchPicture(url)).statusCode).toBe(404);
    }
  });
});

describe("sign-in pictures on a shared host (S-421)", () => {
  it("reads a site's files once for its whole list, and no record without a picture to show (S-421b)", async () => {
    const ids: string[] = [];
    for (const title of ["One", "Two", "Three", "Four"]) {
      const { id } = await publishedPicture(`An invented view ${title}`);
      ids.push(id);
      const chosen = await staffCall("PUT", `/api/records/${id}/sign-in-picture`, rootToken, {
        credit: `Invented ${title}`,
      });
      expect(chosen.statusCode, chosen.body).toBe(200);
    }
    ok(
      await w.service.withdraw({ organizationId: w.a, actor: actorOf(w.root) }, ids[1] as never, {
        expectedVersion: 2,
      }),
    );
    let reads = 0;
    const counting = new Proxy(w.db, {
      get(db, name) {
        const value: unknown = Reflect.get(db, name, db);
        if (typeof value !== "function") return value;
        return (...args: unknown[]): unknown => {
          if (name === "transaction") reads += 1;
          return Reflect.apply(value, db, args);
        };
      },
    });
    forgetSignInPictures();
    const before = (await listed()).map((p) => p.credit);
    expect(before.filter((c) => /^Invented (One|Two|Three|Four)$/.test(c))).toEqual([
      "Invented One",
      "Invented Three",
      "Invented Four",
    ]);
    forgetSignInPictures();
    const list = await shownSignInPictures(counting, { files: store });
    expect(list.map((p) => p.credit)).toEqual(before);
    // One read for all the files, then one for each choice with a picture to show, never the
    // withdrawn one's: at most as many as are chosen, where it was two for every choice.
    const kept = (await staffCall("GET", "/api/organization/sign-in-pictures", rootToken)).json<{
      pictures: { siteId: string | null }[];
    }>().pictures;
    const chosen = kept.length;
    expect(chosen).toBeGreaterThanOrEqual(4);
    // Each names its own site, for its link (S-1532).
    expect(kept.every((p) => typeof p.siteId === "string")).toBe(true);
    expect(reads).toBeGreaterThan(list.length);
    expect(reads).toBeLessThanOrEqual(chosen);
    for (const id of ids) {
      await staffCall("DELETE", `/api/records/${id}/sign-in-picture`, rootToken);
    }
  });

  it("has its own per-address limit, apart from the sign-in posts'", async () => {
    const limited = await buildServer({
      env: { OCULUS_ORIGINS: ADMIN },
      logger: false,
      routes: signInRoutes({
        db: w.db,
        keys: testKeyring(),
        service: createService(w.db, { files: store }),
        deliverReset: () => Promise.resolve(),
        log: () => undefined,
        signInPictures: { files: store },
        rateLimits: { signInPictures: 2 },
      }),
    });
    try {
      const get = (url: string) =>
        limited.inject({ method: "GET", url, remoteAddress: "203.0.113.42" });
      expect((await get("/api/sign-in-pictures")).statusCode).toBe(200);
      expect((await get("/api/sign-in-pictures")).statusCode).toBe(200);
      expect((await get("/api/sign-in-pictures")).statusCode).toBe(429);
      expect(
        (await get(`/api/sign-in-pictures/${crypto.randomUUID()}/${crypto.randomUUID()}`))
          .statusCode,
      ).toBe(429);
      // Another address is untouched, and signing in from this one still can be tried.
      expect(
        (
          await limited.inject({
            method: "GET",
            url: "/api/sign-in-pictures",
            remoteAddress: "203.0.113.43",
          })
        ).statusCode,
      ).toBe(200);
      const signIn = await limited.inject({
        method: "POST",
        url: "/api/sign-in",
        remoteAddress: "203.0.113.42",
        headers: { "content-type": "application/json", origin: ADMIN },
        payload: JSON.stringify({ email: "nobody@example.org", password: "an invented one" }),
      });
      expect(signIn.statusCode).not.toBe(429);
    } finally {
      await limited.close();
    }
  });
});
