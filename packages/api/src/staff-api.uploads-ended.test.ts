// What F19's review found in the staff routes that take and send files: a
// deed scan, a site's picture (new, or in another's place) isn't kept once
// the uploader's session has ended, as an asset's file (S-1680); a
// screenful of a site's own pictures is shown at once, and doesn't use up
// the session's downloads (S-1681); and an EAD original counts against its
// session until it is sent (S-1683). Every name and byte is invented.
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { request as httpRequest, type ClientRequest } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor } from "@oculus/core";
import { endSession, sql } from "@oculus/db";
import { createService, openFileStore, type FileStore, type RecordService } from "@oculus/service";
import type { FastifyInstance } from "fastify";
import { OCULUS_COOKIES } from "./cookies.js";
import type { FileReply } from "./file-replies.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, FILE_NAME_HEADER, staffApiRoutes } from "./staff-api.js";
import { fullSession, makeObject, makeWorld, type World } from "./staff-api.fixtures.js";
import { SAME_ORIGIN, TEST_ENV } from "./test-server.fixtures.js";
import { pngOf } from "../../service/src/images.fixtures.js";

let w: World;
let dir: string;
let store: FileStore;
let service: RecordService;
let app: FastifyInstance;
let root = "";
let accession = "";
/** Run once, at the next upload's step: after its bytes, or between its two transactions. */
let hook: { readonly at: "receive" | "inspect"; readonly run: () => Promise<unknown> } | undefined;
/** Whether files leave the server slowly, as on a slow connection. */
let slow = false;

async function step(at: "receive" | "inspect"): Promise<void> {
  if (hook?.at !== at) return;
  const { run } = hook;
  hook = undefined;
  await run();
}

function send(
  method: "GET" | "POST",
  url: string,
  token: string,
  options: { body?: Buffer; ifMatch?: string } = {},
) {
  return app.inject({
    method,
    url,
    headers: {
      origin: SAME_ORIGIN.origin,
      cookie: `${OCULUS_COOKIES.session}=${token}`,
      ...(method === "GET" ? {} : { [CSRF_HEADER]: csrfTokenFor(token) ?? "" }),
      ...(options.ifMatch === undefined ? {} : { "if-match": options.ifMatch }),
      ...(options.body === undefined
        ? {}
        : {
            "content-type": "application/octet-stream",
            [FILE_NAME_HEADER]: encodeURIComponent("Invented deed.pdf"),
          }),
    },
    ...(options.body === undefined ? {} : { payload: options.body }),
  });
}

const count = async (table: "accession_files" | "site_media"): Promise<number> => {
  const [row] = await w.db.rows<{ n: number }>(
    table === "site_media"
      ? sql`SELECT count(*)::int AS n FROM public.site_media`
      : sql`SELECT count(*)::int AS n FROM public.accession_files`,
  );
  return row?.n ?? -1;
};
const picture = (n: number) => pngOf(40, 30, new Uint8Array([n]));
const pictures = () => `/api/sites/${w.a1}/media`;

beforeAll(async () => {
  w = await makeWorld();
  dir = mkdtempSync(join(tmpdir(), "oculus-uploads-ended-"));
  const real = await openFileStore({ dir, maxFileBytes: 1024 * 1024 });
  store = {
    ...real,
    receive: async (...args: Parameters<FileStore["receive"]>) => {
      const received = await real.receive(...args);
      await step("receive");
      return received;
    },
    inspect: async (...args: Parameters<FileStore["inspect"]>) => {
      await step("inspect");
      return real.inspect(...args);
    },
    openContent: async (...args: Parameters<FileStore["openContent"]>) => {
      const found = await real.openContent(...args);
      if (!slow || found === undefined) return found;
      // Its first bytes, then nothing until the reader has gone: a slow connection.
      return () => {
        const stream = new Readable({ read: () => undefined });
        stream.push(Buffer.alloc(1));
        return stream;
      };
    },
  };
  expect(await createService(w.db, { files: real }).bindFileStore()).toEqual({ ok: true });
  service = createService(w.db, { files: store });
  app = await buildServer({
    env: TEST_ENV,
    logger: false,
    routes: staffApiRoutes({ db: w.db, service, files: store, log: () => undefined }),
  });
  root = (await fullSession(w.db, w.root, w.a)).token;
  const quilt = await makeObject(w, w.a, w.a1, "An invented quilt");
  accession = randomUUID();
  const definition = {
    id: accession,
    organizationId: w.a,
    number: { type: "accession_number", value: "2026.001" },
    receivedOn: "2026-03-14",
    method: "gift",
    deedStatus: "signed",
    deedSignedOn: "2026-03-20",
    records: [{ recordId: quilt.id, label: "Invented" }],
  };
  await w.db.execute(sql`
    INSERT INTO public.accessions (organization_id, id, definition, number_key, created_by,
      updated_by)
    VALUES (${w.a}::uuid, ${accession}::uuid, ${JSON.stringify(definition)}::jsonb, '2026.001',
      ${w.root}::uuid, ${w.root}::uuid)`);
}, 120_000);

afterAll(async () => {
  await app.close();
  await w.db.close();
  await w.testDb.drop();
  rmSync(dir, { recursive: true, force: true });
});

describe("an upload whose session ends while it arrives (S-1680)", () => {
  it("isn't kept, whatever it is for, before or after its first transaction", async () => {
    const made = await send("POST", `${pictures()}?description=A%20pier`, root, {
      body: picture(1),
    });
    expect(made.statusCode, made.body).toBe(201);
    const { id } = made.json<{ media: { id: string } }>().media;
    const deeds = await count("accession_files");
    const kept = await count("site_media");
    for (const at of ["receive", "inspect"] as const) {
      for (const [what, url, ifMatch] of [
        ["deed", `/api/accessions/${accession}/files`, undefined],
        ["picture", `${pictures()}?description=Late`, undefined],
        ["replaced", `${pictures()}/${id}/replace`, '"v1"'],
      ] as const) {
        const ending = (await fullSession(w.db, w.root, w.a)).token;
        hook = { at, run: () => endSession(w.db, ending) };
        const r = await send("POST", url, ending, {
          body: picture(at === "receive" ? 2 : 3),
          ...(ifMatch === undefined ? {} : { ifMatch }),
        });
        expect([at, what, r.statusCode, r.json()]).toEqual([
          at,
          what,
          401,
          { error: "unauthenticated" },
        ]);
      }
    }
    expect(await count("accession_files")).toBe(deeds);
    expect(await count("site_media")).toBe(kept);
    const shown = await send("GET", `${pictures()}/${id}/content`, root);
    expect(shown.rawPayload.equals(picture(1))).toBe(true);
  });

  it("is kept for a live one", async () => {
    const deed = await send("POST", `/api/accessions/${accession}/files`, root, {
      body: Buffer.from("%PDF-1.7\ninvented\n%%EOF\n"),
    });
    expect(deed.statusCode, deed.body).toBe(201);
  });
});

describe("a site's own pictures (S-1681)", () => {
  it("are shown a screenful at once, on a connection that takes its time", async () => {
    const ids: string[] = [];
    for (let n = 10; n < 18; n += 1) {
      const r = await send("POST", `${pictures()}?description=Picture%20${String(n)}`, root, {
        body: picture(n),
      });
      expect(r.statusCode, r.body).toBe(201);
      ids.push(r.json<{ media: { id: string } }>().media.id);
    }
    await app.listen({ host: "127.0.0.1", port: 0 });
    const { port } = app.server.address() as AddressInfo;
    // As a browser shows a page of the picture screens: every one is on its
    // way before the first is whole.
    const asked: ClientRequest[] = [];
    slow = true;
    try {
      const statuses: number[] = [];
      for (const id of ids) {
        statuses.push(
          await new Promise<number>((resolve, reject) => {
            const req = httpRequest(
              {
                host: "127.0.0.1",
                port,
                path: `${pictures()}/${id}/content`,
                headers: { host: "localhost", cookie: `${OCULUS_COOKIES.session}=${root}` },
                agent: false,
              },
              (res) => {
                res.pause();
                res.on("error", () => undefined);
                resolve(res.statusCode ?? 0);
              },
            );
            req.on("error", reject);
            asked.push(req);
            req.end();
          }),
        );
      }
      expect(statuses).toEqual(ids.map(() => 200));
    } finally {
      slow = false;
      for (const req of asked) req.destroy();
    }
  }, 30_000);
});

describe("an EAD import's original on its way out (S-1683)", () => {
  it("counts against its session until it is sent", async () => {
    const original = Buffer.from("<ead/>");
    const [route] = staffApiRoutes({
      db: w.db,
      service: {
        ...service,
        eadImportOriginal: () =>
          Promise.resolve({ ok: true, value: { content: original, name: "invented.xml" } }),
      } as unknown as RecordService,
      log: () => undefined,
    }).filter((r) => r.path === "/api/ead-imports/:id/original" && r.method === "GET");
    const ask = () =>
      route?.handler(
        {
          method: "GET",
          path: "/api/ead-imports/x/original",
          params: { id: randomUUID() },
          query: {},
          headers: {},
          cookies: { [OCULUS_COOKIES.session]: root },
          signal: new AbortController().signal,
        } as never,
        {} as never,
      ) as Promise<FileReply>;
    const first = await ask();
    await expect(ask()).rejects.toMatchObject({ code: "too_many_imports" });
    first.ended?.();
    const second = await ask();
    expect(second.body).toEqual(original);
    second.ended?.();
  });
});
