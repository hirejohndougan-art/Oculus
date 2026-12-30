/**
 * The staff API over a test world with a caller for each invented person
 * (chat L2's tests: S-633, S-557, T-176b2, T-176c): sessions, CSRF and
 * origin headers in place, so a test says only who asks for what. With
 * `files`, pictures can be attached, kept in a throwaway folder.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { csrfTokenFor, type OrganizationId, type UserId } from "@oculus/core";
import type { FastifyInstance } from "fastify";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, SITE_HEADER, staffApiRoutes, type StaffApiOptions } from "./staff-api.js";
import { createService, openFileStore, type FileStore, type RecordService } from "@oculus/service";
import { makeJpeg } from "../../service/src/images.fixtures.js";
import { actorOf, fullSession, makeAs, makeWorld, ok, type World } from "./staff-api.fixtures.js";
import { SAME_ORIGIN, TEST_ENV } from "./test-server.fixtures.js";

export type PersonName =
  "root" | "manager" | "cataloger" | "reader" | "other" | "stranger" | "donor";

/** A reply, its JSON as the parts (`J`) a test file reads, checked by its expectations. */
export interface StaffReply<J = unknown> {
  readonly status: number;
  readonly body: string;
  /** The body's own bytes, for a PDF or a picture. */
  readonly raw: Uint8Array;
  readonly headers: Readonly<Record<string, unknown>>;
  readonly json: J;
}

export interface StaffCaller<J = unknown> {
  readonly w: World;
  readonly app: FastifyInstance;
  /** The service the routes use (with the files, when asked for). */
  readonly service: RecordService;
  /** A new picture of a record on the first site; its asset's ID. Needs `files`. */
  picture(recordId: string, title: string, bytes?: Uint8Array): Promise<string>;
  call(
    method: "GET" | "POST" | "PUT" | "DELETE",
    url: string,
    as: PersonName,
    body?: unknown,
    /** Such as `If-Match`. */
    headers?: Readonly<Record<string, string>>,
  ): Promise<StaffReply<J>>;
  close(): Promise<void>;
}

export async function makeStaffCaller<J = unknown>(
  options: Partial<StaffApiOptions> | ((service: RecordService) => Partial<StaffApiOptions>) = {},
  wants: { readonly files?: boolean } = {},
): Promise<StaffCaller<J>> {
  const w = await makeWorld();
  let dir: string | undefined;
  let store: FileStore | undefined;
  let service = w.service;
  if (wants.files === true) {
    dir = mkdtempSync(join(tmpdir(), "oculus-caller-"));
    store = await openFileStore({ dir });
    service = createService(w.db, {
      files: store,
      thumbnailLimits: { perMinute: 1_000 },
      // Every thumbnail is the same invented picture: decoding has its own tests.
      thumbnails: {
        render: () => Promise.resolve({ ok: true, jpeg: makeJpeg(40, 30) }),
        processesStarted: () => 0,
        close: () => Promise.resolve(),
      },
    });
    const bound = await service.bindFileStore();
    if (!bound.ok) throw new Error(JSON.stringify(bound));
  }
  const app = await buildServer({
    env: TEST_ENV,
    routes: staffApiRoutes({
      db: w.db,
      service,
      log: () => undefined,
      ...(typeof options === "function" ? options(service) : options),
    }),
  });
  const people: readonly [PersonName, UserId, OrganizationId, string][] = [
    ["root", w.root, w.a, w.a1],
    ["manager", w.manager, w.a, w.a1],
    ["cataloger", w.cataloger, w.a, w.a1],
    ["reader", w.reader, w.a, w.a1],
    ["other", w.other, w.a, w.a2],
    ["donor", w.donor, w.a, w.a1],
    ["stranger", w.stranger, w.b, w.b1],
  ];
  const sessions = new Map<PersonName, { token: string; site: string }>();
  for (const [name, user, org, site] of people) {
    sessions.set(name, { token: (await fullSession(w.db, user, org)).token, site });
  }
  return {
    w,
    app,
    service,
    async picture(recordId, title, bytes = makeJpeg(80, 60)) {
      if (store === undefined) throw new Error("ask for files");
      const asset = await makeAs(w, w.a, w.a1, {
        kind: "digital_asset",
        title,
        templateKey: "t-asset",
        mediaType: "image/jpeg",
        represents: recordId,
        fields: {},
      });
      const received = await store.receive(
        w.a,
        (async function* () {
          await Promise.resolve();
          yield bytes;
        })(),
      );
      if (!received.ok) throw new Error(received.code);
      ok(
        await service.attachFile(
          { organizationId: w.a, actor: actorOf(w.root) },
          asset as never,
          received.file,
          { name: "picture.jpg", expectedVersion: 1 },
        ),
      );
      return asset;
    },
    async call(method, url, as, body, headers = {}) {
      const { token, site } = sessions.get(as) ?? { token: "", site: "" };
      const res = await app.inject({
        method,
        url,
        headers: {
          origin: SAME_ORIGIN.origin,
          [SITE_HEADER]: site,
          cookie: `${OCULUS_COOKIES.session}=${token}`,
          [CSRF_HEADER]: csrfTokenFor(token) ?? "",
          ...(body === undefined ? {} : { "content-type": "application/json" }),
          ...headers,
        },
        ...(body === undefined
          ? {}
          : {
              // A file's bytes go as they are.
              payload:
                headers["content-type"] === "application/octet-stream"
                  ? (body as string)
                  : JSON.stringify(body),
            }),
      });
      let json: unknown;
      try {
        json = res.json();
      } catch {
        // A page, a PDF or a picture.
      }
      return {
        status: res.statusCode,
        body: res.body,
        raw: res.rawPayload,
        headers: res.headers,
        json: json as J,
      };
    },
    async close() {
      await app.close();
      await w.db.close();
      await w.testDb.drop();
      if (dir !== undefined) rmSync(dir, { recursive: true, force: true });
    },
  };
}

export const codesOf = (r: StaffReply): string[] =>
  ((r.json as { issues?: { code: string }[] }).issues ?? []).map((i) => i.code);
