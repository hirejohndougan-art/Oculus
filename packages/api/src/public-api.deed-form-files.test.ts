// Photos and files sent with the online deed form (T-067c2c2, D-158) on a
// site's public host, against a fresh database and a throwaway files
// folder: a file goes up only with a good seal for that form, to one of its
// file blocks, and only as a photo, PDF or plain text; it can be taken off
// before the form is sent; a form shown again keeps its seal and its files;
// a form sent with them joins them to the signed form; the page's script
// may send requests to its own origin only. Every person and file is invented.
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { newSiteId } from "@oculus/core";
import {
  grantPublicReaderRole,
  openDatabase,
  sql,
  type Database,
  type Queryable,
} from "@oculus/db";
import { openFileStore, type FileStore } from "@oculus/service";
import type { FastifyInstance } from "fastify";
import { testServerUrl } from "../../db/src/test-database.fixtures.js";
import { FormSeal } from "./deed-form-page.js";
import { checkPublicSites } from "./public-sites.js";
import { formKeyOf, publicPages } from "./public-pages.js";
import { buildServer } from "./server.js";
import { actorOf, hideStandardPages, makeWorld, ok, type World } from "./staff-api.fixtures.js";

const PUBLIC = "http://127.0.0.1";
const BROWSER = "text/html,application/xhtml+xml,*/*;q=0.8";

let w: World;
let reader: Database;
let readerRole: string;
let app: FastifyInstance;
let filesDir: string;
let store: FileStore;
let now = Date.UTC(2026, 10, 30, 12, 0, 0);
let templateId = "";

async function withRole(q: Queryable, statement: string, role: string): Promise<void> {
  await q.rows(sql`SELECT set_config('oculus_test.role', ${role}, true),
                          set_config('oculus_test.statement', ${statement}, true)`);
  await q.execute(sql`DO $$ BEGIN
    EXECUTE format(current_setting('oculus_test.statement'), current_setting('oculus_test.role'));
  END $$`);
}

const page = (url: string) =>
  app.inject({ method: "GET", url, headers: { host: "127.0.0.1", accept: BROWSER } });

function sealOf(body: string): string {
  const match = /name="seal" value="([^"]+)"/.exec(body);
  if (match?.[1] === undefined) throw new Error("no seal");
  return match[1];
}

const jpeg = (size = 4096) =>
  Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), randomBytes(size)]);

function upload(
  seal: string | undefined,
  bytes: Buffer,
  over: { block?: string; name?: string; ip?: string; origin?: string | null } = {},
) {
  const headers: Record<string, string> = {
    host: "127.0.0.1",
    accept: "*/*",
    "content-type": "application/octet-stream",
    "x-oculus-file-block": over.block ?? "photos",
    "x-oculus-file-name": encodeURIComponent(over.name ?? "Invented quilt, front.jpg"),
  };
  if (over.origin !== null) headers.origin = over.origin ?? PUBLIC;
  if (seal !== undefined) headers["x-oculus-form-seal"] = seal;
  return app.inject({
    method: "POST",
    url: `/deed-of-gift/${templateId}/files`,
    remoteAddress: over.ip ?? "198.51.100.40",
    headers,
    payload: bytes,
  });
}

function postForm(fields: Record<string, string>, ip: string) {
  return app.inject({
    method: "POST",
    url: `/deed-of-gift/${templateId}`,
    remoteAddress: ip,
    headers: {
      host: "127.0.0.1",
      origin: PUBLIC,
      accept: BROWSER,
      "content-type": "application/x-www-form-urlencoded",
    },
    payload: new URLSearchParams(fields).toString(),
  });
}

function good(seal: string, over: Record<string, string> = {}): Record<string, string> {
  return {
    seal,
    website: "",
    "a.donor-name": "Invented Ada Example",
    "a.donor-address": "1 Invented Lane",
    "a.items.0.description": "Invented family letters",
    "a.restriction": "none",
    "a.disposal": "return",
    "a.ownership": "yes",
    "a.electronic-signature-consent": "yes",
    "a.donor-signature": "Invented Ada Example",
    ...over,
  };
}

beforeAll(async () => {
  filesDir = mkdtempSync(join(tmpdir(), "oculus-deed-form-files-api-"));
  store = await openFileStore({ dir: filesDir, maxFileBytes: 30 * 1024 * 1024 });
  w = await makeWorld({ files: store });
  expect(await w.service.bindFileStore()).toEqual({ ok: true });
  readerRole = `oculus_t067c2c_reader_${newSiteId().slice(0, 8)}`;
  const server = openDatabase(testServerUrl(), { max: 1 });
  try {
    await server.transaction((q) => withRole(q, "CREATE ROLE %I LOGIN", readerRole));
  } finally {
    await server.close();
  }
  await w.db.transaction((q) => grantPublicReaderRole(q, readerRole));
  const url = new URL(w.testDb.url);
  url.username = readerRole;
  reader = openDatabase(url.toString(), { max: 2 });
  const donors = { organizationId: w.a, actor: actorOf(w.donor) };
  const made = ok(
    await w.service.createDeedTemplate(donors, { copyOf: { starter: "standard-deed" } }),
  );
  ok(
    await w.service.approveDeedTemplate(donors, made.id, {
      expectedVersion: 1,
      recentlySignedIn: true,
    }),
  );
  ok(
    await w.service.setSiteDeedTemplates({ organizationId: w.a, actor: actorOf(w.root) }, w.a1, {
      templateIds: [made.id],
    }),
  );
  templateId = made.id;
  const sites = await checkPublicSites(w.db, reader, [{ origin: PUBLIC, siteId: w.a1 }]);
  const pages = publicPages({
    db: reader,
    sites,
    deedForms: w.service,
    files: { store },
    clock: () => now,
    formSeal: new FormSeal(Buffer.alloc(32, 7)),
  });
  app = await buildServer({
    env: { OCULUS_ORIGINS: PUBLIC },
    logger: false,
    routes: pages.routes,
    notFoundPage: pages.notFoundPage,
  });
}, 120_000);

afterAll(async () => {
  await app.close();
  await reader.close();
  await w.db.close();
  await w.testDb.drop();
  rmSync(filesDir, { recursive: true, force: true });
  const server = openDatabase(testServerUrl(), { max: 1 });
  try {
    await server.transaction((q) => withRole(q, "DROP ROLE IF EXISTS %I", readerRole));
  } finally {
    await server.close();
  }
});

describe("files sent with the deed form", () => {
  it("offers a file chooser through the script, whose requests stay on this origin", async () => {
    const r = await page(`/deed-of-gift/${templateId}`);
    expect(r.body).toContain('<div class="files" data-block="photos">');
    expect(r.body).toContain('name="f.photos"');
    expect(r.body).toContain("send them to");
    expect(String(r.headers["content-security-policy"])).toContain("connect-src 'self'");
    const js = await page("/deed-of-gift/sign.js");
    expect(js.body).toContain('"x-oculus-form-seal"');
  });

  it("takes a photo only with a good seal for the form, to a file block, from this origin", async () => {
    const seal = sealOf((await page(`/deed-of-gift/${templateId}`)).body);
    // Sent at once: the 15-second wait is for sending the form, not its files.
    const sent = await upload(seal, jpeg());
    expect(sent.statusCode, sent.body).toBe(201);
    const file = sent.json<{ file: { id: string; name: string; size: number } }>().file;
    expect(file.name).toBe("Invented quilt, front.jpg");
    expect(Object.keys(sent.json<object>())).toEqual(["file"]);
    const broken = await upload(`${seal.slice(0, -2)}xx`, jpeg());
    expect([broken.statusCode, broken.json<{ error: string }>().error]).toEqual([
      403,
      "form_expired",
    ]);
    expect((await upload(undefined, jpeg())).statusCode).toBe(403);
    expect((await upload(seal, jpeg(), { block: "donor-name" })).statusCode).toBe(400);
    const program = await upload(seal, Buffer.from("MZ\x90\x00 an invented program"));
    expect([program.statusCode, program.json<{ error: string }>().error]).toEqual([
      415,
      "file_type_not_accepted",
    ]);
    expect((await upload(seal, jpeg(), { origin: "http://elsewhere.example" })).statusCode).toBe(
      403,
    );
    const held = await w.db.rows<{ n: number }>(sql`
      SELECT count(*)::integer AS n FROM public.deed_form_files
      WHERE form_key = ${formKeyOf(seal)}`);
    expect(held[0]?.n).toBe(1);
  });

  it("takes a file off before the form is sent, only with its form's seal", async () => {
    const seal = sealOf((await page(`/deed-of-gift/${templateId}`)).body);
    const file = (await upload(seal, jpeg(), { ip: "198.51.100.41" })).json<{
      file: { id: string };
    }>().file;
    now += 1;
    const other = sealOf((await page(`/deed-of-gift/${templateId}`)).body);
    const remove = (s: string) =>
      app.inject({
        method: "DELETE",
        url: `/deed-of-gift/${templateId}/files/${file.id}`,
        remoteAddress: "198.51.100.41",
        headers: { host: "127.0.0.1", origin: PUBLIC, "x-oculus-form-seal": s },
      });
    expect((await remove(other)).statusCode).toBe(404);
    expect((await remove(seal)).statusCode).toBe(200);
    expect((await remove(seal)).statusCode).toBe(404);
  });

  it("keeps the seal and the files on a form shown again, and joins them when it is sent", async () => {
    const seal = sealOf((await page(`/deed-of-gift/${templateId}`)).body);
    const file = (
      await upload(seal, jpeg(), { ip: "198.51.100.42", name: "Invented letters.jpg" })
    ).json<{
      file: { id: string };
    }>().file;
    now += 20_000;
    const missing = await postForm(
      good(seal, { "f.photos": file.id, "a.ownership": "" }),
      "198.51.100.42",
    );
    expect(missing.statusCode).toBe(422);
    expect(sealOf(missing.body)).toBe(seal);
    expect(missing.body).toContain("Invented letters.jpg");
    expect(missing.body).toMatch(new RegExp(`name="f\\.photos"\\s+value="${file.id}"`));
    // A file ID not held for this form is refused, and nothing is stored.
    const stray = await postForm(
      good(seal, { "f.photos": "00000000-0000-4000-8000-000000000001" }),
      "198.51.100.42",
    );
    expect(stray.statusCode).toBe(422);
    expect(stray.body).toContain("has expired or was taken off");
    const taken = await postForm(good(seal, { "f.photos": file.id }), "198.51.100.42");
    expect(taken.statusCode, taken.body).toBe(200);
    const joined = await w.db.rows<{ joined: boolean }>(sql`
      SELECT submission_id IS NOT NULL AS joined FROM public.deed_form_files
      WHERE id = ${file.id}::uuid`);
    expect(joined).toEqual([{ joined: true }]);
  });
});

describe("the form opened from a donor's link (T-067d1, D-160)", () => {
  it("shows the link's form, takes files and the form once, then opens nothing", async () => {
    const donors = { organizationId: w.a, actor: actorOf(w.donor) };
    // A template not offered on the site: only the link opens it.
    const own = ok(
      await w.service.createDeedTemplate(donors, { copyOf: { starter: "standard-deed" } }),
    );
    ok(
      await w.service.approveDeedTemplate(donors, own.id, {
        expectedVersion: 1,
        recentlySignedIn: true,
      }),
    );
    const made = ok(
      await w.service.createDeedFormLink(donors, { siteId: w.a1, templateId: own.id }),
    );
    const at = `/deed-of-gift/link?t=${made.token}`;
    expect((await page(`/deed-of-gift/${own.id}`)).statusCode).toBe(404);
    // The site hiding its own deed form (T-205a) leaves a donor's link working.
    await hideStandardPages(w, ["deed"]);
    const shown = await page(at);
    expect(shown.statusCode).toBe(200);
    await hideStandardPages(w, []);
    expect(shown.body).toContain(`action="${at}"`);
    const seal = sealOf(shown.body);
    const sent = await app.inject({
      method: "POST",
      url: `/deed-of-gift/link/files?t=${made.token}`,
      remoteAddress: "198.51.100.50",
      headers: {
        host: "127.0.0.1",
        origin: PUBLIC,
        "content-type": "application/octet-stream",
        "x-oculus-form-seal": seal,
        "x-oculus-file-block": "photos",
      },
      payload: jpeg(),
    });
    expect(sent.statusCode, sent.body).toBe(201);
    const fileId = sent.json<{ file: { id: string } }>().file.id;
    now += 20_000;
    const send = () =>
      app.inject({
        method: "POST",
        url: at,
        remoteAddress: "198.51.100.50",
        headers: {
          host: "127.0.0.1",
          origin: PUBLIC,
          accept: BROWSER,
          "content-type": "application/x-www-form-urlencoded",
        },
        payload: new URLSearchParams(good(seal, { "f.photos": fileId })).toString(),
      });
    const taken = await send();
    expect(taken.statusCode, taken.body).toBe(200);
    expect(taken.body).toContain("Thank you");
    const used = await w.db.rows<{ used: boolean }>(sql`
      SELECT used_at IS NOT NULL AND submission_id IS NOT NULL AS used FROM public.deed_form_links
      WHERE id = ${made.link.id}::uuid`);
    expect(used).toEqual([{ used: true }]);
    // Used: the link opens the page-not-found page, and sending again stores nothing.
    expect((await page(at)).statusCode).toBe(404);
    expect((await send()).statusCode).toBe(404);
    expect((await page("/deed-of-gift/link?t=not-a-secret")).statusCode).toBe(404);
  });
});

describe("tablet mode (T-067d2)", () => {
  it("keeps tablet mode through the form, then asks for the tablet back and shows nothing sent", async () => {
    const donors = { organizationId: w.a, actor: actorOf(w.donor) };
    const made = ok(await w.service.createDeedFormLink(donors, { siteId: w.a1, templateId }));
    const at = `/deed-of-gift/link?t=${made.token}&tablet=1`;
    const shown = await page(at);
    expect(shown.statusCode).toBe(200);
    // The form is sent back in tablet mode too.
    expect(shown.body).toContain(`action="/deed-of-gift/link?t=${made.token}&amp;tablet=1"`);
    const seal = sealOf(shown.body);
    now += 20_000;
    const taken = await app.inject({
      method: "POST",
      url: at,
      remoteAddress: "198.51.100.61",
      headers: {
        host: "127.0.0.1",
        origin: PUBLIC,
        accept: BROWSER,
        "content-type": "application/x-www-form-urlencoded",
      },
      payload: new URLSearchParams(good(seal)).toString(),
    });
    expect(taken.statusCode, taken.body).toBe(200);
    expect(taken.body).toContain("Please hand this tablet back to a member of staff.");
    // Nothing of what was sent: no name, no reference.
    expect(taken.body).not.toContain("Invented Ada Example");
    expect(taken.body).not.toContain("Keep this reference");
    // Going back opens nothing: the link is used up.
    expect((await page(at)).statusCode).toBe(404);
  });
});

describe("file problems and tablet mode in the template's language (T-089)", () => {
  it("answers a file's problem in Spanish only where the Spanish wording may be used, and asks for the tablet back in Spanish", async () => {
    const donors = { organizationId: w.a, actor: actorOf(w.donor) };
    const spanish = ok(
      await w.service.createDeedTranslation(donors, templateId, { language: "es" }),
    );
    ok(
      await w.service.approveDeedTemplate(donors, spanish.id, {
        expectedVersion: 1,
        recentlySignedIn: true,
      }),
    );
    const sites = await checkPublicSites(w.db, reader, [{ origin: PUBLIC, siteId: w.a1 }]);
    const draftPages = publicPages({
      db: reader,
      sites,
      deedForms: w.service,
      files: { store },
      clock: () => now,
      formSeal: new FormSeal(Buffer.alloc(32, 7)),
      deedFormDraftWording: true,
    });
    const drafts = await buildServer({
      env: { OCULUS_ORIGINS: PUBLIC },
      logger: false,
      routes: draftPages.routes,
      notFoundPage: draftPages.notFoundPage,
    });
    try {
      const send = (on: FastifyInstance, seal: string, bytes: Buffer) =>
        on.inject({
          method: "POST",
          url: `/deed-of-gift/${spanish.id}/files`,
          remoteAddress: "198.51.100.77",
          headers: {
            host: "127.0.0.1",
            origin: PUBLIC,
            accept: "*/*",
            "content-type": "application/octet-stream",
            "x-oculus-file-block": "photos",
            "x-oculus-file-name": "inventado.bin",
            "x-oculus-form-seal": seal,
          },
          payload: bytes,
        });
      const shown = await drafts.inject({
        method: "GET",
        url: `/deed-of-gift/${spanish.id}`,
        headers: { host: "127.0.0.1", accept: BROWSER },
      });
      expect(shown.body).toContain("No se pueden agregar fotos ni archivos sin JavaScript");
      const seal = sealOf(shown.body);
      const program = Buffer.from("MZ\x90\x00 an invented program");
      const refused = await send(drafts, seal, program);
      expect([refused.statusCode, refused.json<{ error: string }>().error]).toEqual([
        415,
        "file_type_not_accepted",
      ]);
      expect(refused.json<{ message: string }>().message).toBe(
        "Solo se aceptan fotos, archivos PDF y texto sin formato.",
      );
      const broken = await send(drafts, `${seal.slice(0, -2)}xx`, jpeg());
      expect(broken.statusCode).toBe(403);
      expect(broken.json<{ message: string }>().message).toContain("Vuelva a cargar la página");
      // The same form where the draft isn't shown: the code is the same, the words English.
      const english = await send(app, seal, program);
      expect(english.json<{ error: string }>().error).toBe("file_type_not_accepted");
      expect(english.json<{ message: string }>().message).not.toContain("Solo se aceptan");
      // A good file is still taken, with nothing but its ID, name and size.
      const taken = await send(drafts, seal, jpeg());
      expect(taken.statusCode, taken.body).toBe(201);
      expect(Object.keys(taken.json<object>())).toEqual(["file"]);

      // Tablet mode on a Spanish form's link.
      const link = ok(
        await w.service.createDeedFormLink(donors, { siteId: w.a1, templateId: spanish.id }),
      );
      const at = `/deed-of-gift/link?t=${link.token}&tablet=1`;
      const form = await drafts.inject({
        method: "GET",
        url: at,
        headers: { host: "127.0.0.1", accept: BROWSER },
      });
      expect(form.statusCode).toBe(200);
      expect(form.body).toContain("Firmar y enviar");
      now += 20_000;
      const sent = await drafts.inject({
        method: "POST",
        url: at,
        remoteAddress: "198.51.100.78",
        headers: {
          host: "127.0.0.1",
          origin: PUBLIC,
          accept: BROWSER,
          "content-type": "application/x-www-form-urlencoded",
        },
        payload: new URLSearchParams(good(sealOf(form.body))).toString(),
      });
      expect(sent.statusCode, sent.body).toBe(200);
      expect(sent.body).toMatch(/<html\s+lang="es"\s+dir="ltr"\s*>/);
      expect(sent.body).toContain("Por favor, devuelva esta tableta a un miembro del personal.");
      expect(sent.body).not.toContain("Invented Ada Example");
      expect(sent.body).not.toContain("Guarde esta referencia");
    } finally {
      await drafts.close();
    }
  });
});
