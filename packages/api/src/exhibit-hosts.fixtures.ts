/**
 * What the tests of items in exhibits share (T-207j, T-207k, T-207n): the
 * admin and the public hosts of an organization's two sites, and of another
 * organization's, over one test world, read by the public reader's own role.
 */
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect } from "vitest";
import { csrfTokenFor, newSiteId, type SiteId, type UserId } from "@oculus/core";
import {
  grantPublicReaderRole,
  openDatabase,
  readPublicAccess,
  sql,
  writePublicAccess,
  type Database,
  type Queryable,
} from "@oculus/db";
import type { FastifyInstance } from "fastify";
import { FAKE_TEST_SECRET_KEY } from "../../db/src/second-factor.fixtures.js";
import { testServerUrl } from "../../db/src/test-database.fixtures.js";
import { pngOf } from "../../service/src/images.fixtures.js";
import { loadAdminFiles } from "./admin-files.js";
import { buildAdminServer } from "./admin-server.js";
import { OCULUS_COOKIES } from "./cookies.js";
import { CSRF_HEADER, FILE_NAME_HEADER } from "./staff-api.js";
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
export const HOSTS = Object.freeze({
  a1: "http://127.0.0.1",
  a2: "http://127.0.0.1:8002",
  b1: "http://127.0.0.1:8003",
});
/** What a server answered. */
type Answer = Awaited<ReturnType<FastifyInstance["inject"]>>;
type Host = keyof typeof HOSTS;
export const BROWSER = "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8";

export interface ExhibitHosts {
  readonly w: World;
  readonly reader: Database;
  /** A request to a public host, as a browser. */
  get(host: Host, url: string, accept?: string): Promise<Answer>;
  /** A request to the staff API, signed in. */
  staff(
    user: UserId,
    method: "GET" | "POST" | "PUT" | "DELETE",
    url: string,
    body?: unknown,
    headers?: Readonly<Record<string, string>>,
  ): Promise<Answer>;
  /** Another server over the same database, for what is written as one closes. */
  another(): Promise<FastifyInstance>;
  /** A published picture (a digital asset with one PNG) on a site of the first organization. */
  picture(site: SiteId, title: string, publish?: boolean): Promise<{ id: string; file: string }>;
  /** A page to save: its address, its blocks. */
  page(address: string, title: string, blocks?: readonly object[]): SavedPage;
  /** Saves pages and an exhibit leading through them, and publishes it unless told not to. */
  exhibit(
    site: SiteId,
    title: string,
    pages: readonly SavedPage[],
    options?: { readonly publish?: boolean; readonly more?: object },
  ): Promise<string>;
  /** Saves pages of the site's own and publishes them. */
  pages(site: SiteId, pages: readonly SavedPage[]): Promise<void>;
  /** "password" with none set: closed to everyone, as restricted. */
  access(site: SiteId, access: "open" | "password" | "restricted"): Promise<void>;
  close(): Promise<void>;
}

export interface SavedPage {
  readonly id: string;
  readonly title: string;
  readonly address: string;
  readonly blocks: readonly object[];
}

async function withRole(q: Queryable, statement: string, role: string): Promise<void> {
  await q.rows(sql`SELECT set_config('oculus_test.role', ${role}, true),
                          set_config('oculus_test.statement', ${statement}, true)`);
  await q.execute(sql`DO $$ BEGIN
    EXECUTE format(current_setting('oculus_test.statement'), current_setting('oculus_test.role'));
  END $$`);
}

async function onServer(statement: string, role: string): Promise<void> {
  const server = openDatabase(testServerUrl(), { max: 1 });
  try {
    await server.transaction((q) => withRole(q, statement, role));
  } finally {
    await server.close();
  }
}

/**
 * `web`: the web server's folder, for what it may keep a copy of (S-1004).
 * `subjects`: the sites have their Subjects pages, whose counts are made in the background.
 */
export async function makeExhibitHosts(web?: string, subjects = false): Promise<ExhibitHosts> {
  const w = await makeWorld();
  const role = `oculus_t207_reader_${newSiteId().slice(0, 8)}`;
  await onServer("CREATE ROLE %I LOGIN", role);
  await w.db.transaction((q) => grantPublicReaderRole(q, role));
  const url = new URL(w.testDb.url);
  url.username = role;
  const reader = openDatabase(url.toString(), { max: 2 });
  const dir = mkdtempSync(join(tmpdir(), "oculus-t207-"));
  writeFileSync(join(dir, "index.html"), "<!doctype html><title>Oculus</title>");
  mkdirSync(join(dir, "assets"));
  const filesDir = mkdtempSync(join(tmpdir(), "oculus-t207-files-"));
  const options = {
    db: w.db,
    publicDb: reader,
    ...(subjects ? { countsDb: w.db } : {}),
    env: {
      NODE_ENV: "development",
      OCULUS_ORIGINS: [ADMIN, ...Object.values(HOSTS)].join(","),
      OCULUS_ADMIN_ORIGIN: ADMIN,
      OCULUS_SECRET_KEY: FAKE_TEST_SECRET_KEY,
      OCULUS_PUBLIC_SITES: `${HOSTS.a1}=${w.a1},${HOSTS.a2}=${w.a2},${HOSTS.b1}=${w.b1}`,
      OCULUS_PUBLIC_LOOK_CACHE_MS: "0",
      OCULUS_FILES_DIR: filesDir,
      ...(web === undefined ? {} : { OCULUS_WEB_DIR: web }),
    },
    adminFiles: loadAdminFiles(dir),
    log: () => undefined,
  };
  const app = await buildAdminServer(options);
  const root = { organizationId: w.a, actor: actorOf(w.root) };
  for (const template of ["t-asset", "t-object"])
    ok(
      await w.service.saveDublinCoreMapping(
        root,
        template,
        { entries: [{ field: "rights", term: "rights" }] },
        { expectedVersion: 0 },
      ),
    );
  const tokens = new Map<UserId, string>();
  const staff: ExhibitHosts["staff"] = async (user, method, path, body, headers = {}) => {
    const token = tokens.get(user) ?? (await fullSession(w.db, user, w.a)).token;
    tokens.set(user, token);
    return app.inject({
      method,
      url: path,
      headers: {
        host: "localhost",
        origin: ADMIN,
        cookie: `${OCULUS_COOKIES.session}=${token}`,
        [CSRF_HEADER]: csrfTokenFor(token) ?? "",
        ...(body === undefined ? {} : { "content-type": "application/json" }),
        ...headers,
      },
      ...(body === undefined
        ? {}
        : { payload: Buffer.isBuffer(body) ? body : JSON.stringify(body) }),
    });
  };
  let pixels = 0;
  return {
    w,
    reader,
    get: async (host, path, accept = BROWSER) =>
      app.inject({
        method: "GET",
        url: path,
        headers: { host: HOSTS[host].slice("http://".length), accept },
      }),
    staff,
    another: () => buildAdminServer(options),
    picture: async (site, title, publish = true) => {
      const id = await makeAs(w, w.a, site, {
        kind: "digital_asset",
        mediaType: "image/png",
        title,
        templateKey: "t-asset",
        fields: { rights: { uri: INC } },
      });
      pixels += 1;
      const sent = await staff(
        w.root,
        "POST",
        `/api/records/${id}/files`,
        pngOf(20 + pixels, 20, new Uint8Array([pixels])),
        {
          "content-type": "application/octet-stream",
          "if-match": '"v1"',
          [FILE_NAME_HEADER]: "private-name.png",
        },
      );
      expect([200, 201], sent.body).toContain(sent.statusCode);
      if (publish) await publishAs(w, w.a, id);
      return { id, file: sent.json<{ file: { id: string } }>().file.id };
    },
    page: (address, title, blocks = []) => ({ id: randomUUID(), title, address, blocks }),
    exhibit: async (site, title, pages, { publish = true, more = {} } = {}) => {
      const [cover, ...rest] = pages;
      const id = randomUUID();
      const exhibit = {
        id,
        title,
        coverPageId: cover?.id,
        pageIds: rest.map((p) => p.id),
        ...more,
      };
      ok(
        await w.service.saveSitePageChanges(root, site, {
          pages,
          exhibits: [exhibit],
          versions: Object.fromEntries([...pages, exhibit].map((p) => [p.id, 0])),
        }),
      );
      if (publish) ok(await w.service.publishSiteExhibit(root, site, id));
      return id;
    },
    pages: async (site, pages) => {
      ok(
        await w.service.saveSitePageChanges(root, site, {
          pages,
          versions: Object.fromEntries(pages.map((p) => [p.id, 0])),
        }),
      );
      ok(await w.service.publishSiteDesign(root, site));
    },
    access: async (site, access) => {
      const now = await readPublicAccess(w.db, w.a, site);
      await w.db.transaction((tx) =>
        writePublicAccess(tx, w.a, site, access, now?.version ?? 0, w.root),
      );
    },
    close: async () => {
      await app.close();
      rmSync(dir, { recursive: true, force: true });
      rmSync(filesDir, { recursive: true, force: true });
      await reader.close();
      await w.db.close();
      await w.testDb.drop();
      await onServer("DROP ROLE IF EXISTS %I", role);
    },
  };
}
