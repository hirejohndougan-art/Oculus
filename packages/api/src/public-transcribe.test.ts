// Volunteer transcription on the public host (T-140c, D-606) through the real
// admin server: the link on an open item's page; its pages with where each
// stands and the progress; one page beside its form, drawn without script
// with its labelled fields, the seal and the honeypot; a page taken once and
// waiting for review; refused (honeypot, too soon, a broken seal, problems by
// field) with nothing stored and what was typed kept; a closed or missing
// record answers 404; the volunteers page names only those credited. Every
// name, address and text is invented.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { newRecordId, newSiteId } from "@oculus/core";
import {
  grantPublicReaderRole,
  openDatabase,
  sql,
  type Database,
  type Queryable,
} from "@oculus/db";
import type { FastifyInstance } from "fastify";
import { testServerUrl } from "../../db/src/test-database.fixtures.js";
import { FAKE_TEST_SECRET_KEY } from "../../db/src/second-factor.fixtures.js";
import { loadAdminFiles } from "./admin-files.js";
import { buildAdminServer } from "./admin-server.js";
import { FORM_LIMITS } from "./site-form-page.js";
import { actorOf, makeAs, makeWorld, ok, publishAs, type World } from "./staff-api.fixtures.js";

const ADMIN = "http://localhost";
const PUBLIC = "http://127.0.0.1";
const BROWSER = "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8";

let w: World;
let reader: Database;
let readerRole: string;
let app: FastifyInstance;
let dir: string;
let filesDir: string;
let now = 1_800_000_000_000;

async function withRole(q: Queryable, statement: string, role: string): Promise<void> {
  await q.rows(sql`SELECT set_config('oculus_test.role', ${role}, true),
                          set_config('oculus_test.statement', ${statement}, true)`);
  await q.execute(sql`DO $$ BEGIN
    EXECUTE format(current_setting('oculus_test.statement'), current_setting('oculus_test.role'));
  END $$`);
}

const get = (url: string) =>
  app.inject({ method: "GET", url, headers: { host: "127.0.0.1", accept: BROWSER } });

/** Posts the form fields to a page's form, as a browser does, from `ip`. */
const post = (
  recordId: string,
  fields: Record<string, string>,
  ip = "198.51.100.7",
  origin = PUBLIC,
) =>
  app.inject({
    method: "POST",
    url: `/site/transcribe/${recordId}`,
    remoteAddress: ip,
    headers: {
      host: "127.0.0.1",
      origin,
      accept: BROWSER,
      "content-type": "application/x-www-form-urlencoded",
    },
    payload: new URLSearchParams(fields).toString(),
  });

/** The seal drawn on the page at `path`. */
async function sealOf(path: string): Promise<string> {
  const page = await get(path);
  const match = /name="t" value="([^"]+)"/.exec(page.body);
  if (match?.[1] === undefined) throw new Error(`no form on ${path}`);
  return match[1];
}

const GOOD = {
  name: "Invented Volunteer",
  email: "volunteer@example.org",
  credit: "yes",
  text: "Dear <Mother>,\nThe storm has passed.",
};
let unit = "";
let draft = "";
let scan = "";
const fileId = newRecordId();
const pagePath = () => `/site/transcribe/${unit}?file=${fileId}&page=1`;

async function stored(): Promise<number> {
  const rows = await w.db.rows<{ n: string }>(
    sql`SELECT count(*) AS n FROM public.transcriptions WHERE organization_id = ${w.a}::uuid`,
  );
  return Number(rows[0]?.n ?? 0);
}

beforeAll(async () => {
  w = await makeWorld();
  readerRole = `oculus_t140c_reader_${newSiteId().slice(0, 8)}`;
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
  dir = mkdtempSync(join(tmpdir(), "oculus-t196a-"));
  writeFileSync(join(dir, "index.html"), "<!doctype html><title>Oculus admin</title>");
  mkdirSync(join(dir, "assets"));
  filesDir = mkdtempSync(join(tmpdir(), "oculus-t196a-files-"));
  app = await buildAdminServer({
    db: w.db,
    publicDb: reader,
    env: {
      NODE_ENV: "development",
      OCULUS_ORIGINS: `${ADMIN},${PUBLIC}`,
      OCULUS_ADMIN_ORIGIN: ADMIN,
      OCULUS_SECRET_KEY: FAKE_TEST_SECRET_KEY,
      OCULUS_PUBLIC_SITES: `${PUBLIC}=${w.a1}`,
      OCULUS_FILES_DIR: filesDir,
    },
    adminFiles: loadAdminFiles(dir),
    log: () => undefined,
    formClock: () => now,
  });
  const make = (title: string) =>
    makeAs(w, w.a, w.a1, {
      kind: "archival_unit",
      level: "item",
      title,
      templateKey: "t-unit",
      fields: { rights: { uri: "http://rightsstatements.org/vocab/InC/1.0/" } },
    });
  const as = { organizationId: w.a, actor: actorOf(w.root) };
  ok(
    await w.service.saveDublinCoreMapping(
      as,
      "t-unit",
      { entries: [{ field: "rights", term: "rights" }] },
      { expectedVersion: 0 },
    ),
  );
  unit = await make("Invented picnic <photograph>");
  draft = await make("Invented unpublished ledger");
  await publishAs(w, w.a, unit);
  // A published scan of the letter with one page image, and the letter opened.
  scan = await makeAs(w, w.a, w.a1, {
    kind: "digital_asset",
    title: "Invented scan of the letter",
    mediaType: "image/jpeg",
    represents: unit,
    templateKey: "t-asset",
    fields: { rights: { uri: "http://rightsstatements.org/vocab/InC/1.0/" } },
  });
  await w.db.execute(sql`
    INSERT INTO public.stored_files (organization_id, id, record_id, sha256, byte_size,
      media_type, original_name, created_by, created_at)
    VALUES (${w.a}::uuid, ${fileId}::uuid, ${scan}::uuid, ${"cd".repeat(32)}, 5, 'image/jpeg',
      'letter.jpg', ${actorOf(w.root)}, date_trunc('milliseconds', now()))`);
  await publishAs(w, w.a, scan);
  ok(await w.service.setTranscriptionOpening(as, unit as never, { open: true }));
}, 120_000);

afterAll(async () => {
  await app.close();
  rmSync(dir, { recursive: true, force: true });
  rmSync(filesDir, { recursive: true, force: true });
  await reader.close();
  await w.db.close();
  await w.testDb.drop();
  const server = openDatabase(testServerUrl(), { max: 1 });
  try {
    await server.transaction((q) => withRole(q, "DROP ROLE IF EXISTS %I", readerRole));
  } finally {
    await server.close();
  }
});

describe("volunteer transcription on the public host (T-140c)", () => {
  it("links an open item to its pages, with where each stands and the progress", async () => {
    const item = await get(`/records/${unit}`);
    expect(item.body).toContain(`href="/site/transcribe/${unit}"`);
    expect(item.body).toContain("Help transcribe this item");
    const pages = await get(`/site/transcribe/${unit}`);
    expect(pages.statusCode).toBe(200);
    expect(pages.body).toContain("Invented picnic &lt;photograph&gt;");
    expect(pages.body).toContain('<progress id="t-progress" max="100" value="0">');
    expect(pages.body).toContain(`href="/site/transcribe/${unit}?file=${fileId}&amp;page=1"`);
    expect(pages.body).toContain("needs text");
    // A draft and a missing record: as any missing page; a closed one too.
    expect((await get(`/site/transcribe/${draft}`)).statusCode).toBe(404);
    expect((await get(`/site/transcribe/${newRecordId()}`)).statusCode).toBe(404);
    expect((await get(`/site/transcribe/${unit}?file=${newRecordId()}&page=1`)).statusCode).toBe(
      404,
    );
  });

  it("draws one page beside its form, without script, and takes it once", async () => {
    const page = await get(pagePath());
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain(`src="/site/images/${scan}/${fileId}"`);
    expect(page.body).toMatch(/<textarea id="t-text" name="text"/);
    expect(page.body).toContain('name="website"');
    expect(page.body).not.toMatch(/<script/);
    const t = await sealOf(pagePath());
    now += FORM_LIMITS.minFillSeconds * 1000;
    const before = await stored();
    const sent = await post(unit, { ...GOOD, t, file: fileId, page: "1", website: "" });
    expect(sent.statusCode).toBe(200);
    expect(sent.body).toContain("Thank you");
    expect(await stored()).toBe(before + 1);
    // The same seal again: already sent, nothing more stored.
    const again = await post(unit, { ...GOOD, t, file: fileId, page: "1", website: "" });
    expect(again.body).toContain("already sent");
    expect(await stored()).toBe(before + 1);
    // The page now waits for review: no form for it.
    expect((await get(pagePath())).statusCode).toBe(404);
    const pages = await get(`/site/transcribe/${unit}`);
    expect(pages.body).toContain("waiting to be checked");
    // Nothing on the volunteers page until a reviewer approves it.
    const volunteers = await get("/site/volunteers");
    expect(volunteers.statusCode).toBe(200);
    expect(volunteers.body).toContain("No volunteer is listed yet.");
    expect(volunteers.body).not.toContain("volunteer@example.org");
  });
});

describe("refused sends (T-140c)", () => {
  it("refuses the honeypot, a quick post, a broken seal and an empty text, storing nothing", async () => {
    // A second page image to send to.
    const second = newRecordId();
    await w.db.execute(sql`
      INSERT INTO public.stored_files (organization_id, id, record_id, sha256, byte_size,
        media_type, original_name, created_by, created_at)
      VALUES (${w.a}::uuid, ${second}::uuid, ${scan}::uuid, ${"ef".repeat(32)}, 5, 'image/jpeg',
        'letter-2.jpg', ${actorOf(w.root)}, date_trunc('milliseconds', now()))`);
    const path = `/site/transcribe/${unit}?file=${second}&page=1`;
    const before = await stored();
    let t = await sealOf(path);
    const quick = await post(
      unit,
      { ...GOOD, t, file: second, page: "1", website: "" },
      "198.51.100.8",
    );
    expect(quick.statusCode).toBe(422);
    now += FORM_LIMITS.minFillSeconds * 1000;
    const trap = await post(
      unit,
      { ...GOOD, t, file: second, page: "1", website: "http://spam.example" },
      "198.51.100.8",
    );
    expect(trap.statusCode).toBe(422);
    const broken = await post(
      unit,
      { ...GOOD, t: `${t}x`, file: second, page: "1", website: "" },
      "198.51.100.8",
    );
    expect(broken.statusCode).toBe(422);
    t = await sealOf(path);
    now += FORM_LIMITS.minFillSeconds * 1000;
    const empty = await post(
      unit,
      { ...GOOD, text: "   ", t, file: second, page: "1", website: "" },
      "198.51.100.8",
    );
    expect(empty.statusCode).toBe(422);
    expect(empty.body).toContain('id="t-text-problem"');
    // What was typed is kept, escaped.
    expect(empty.body).toContain("Invented Volunteer");
    expect(await stored()).toBe(before);
  });
});

describe("a record opened with columns (T-140b)", () => {
  const as = () => ({ organizationId: w.a, actor: actorOf(w.root) });
  const open = async (columns?: readonly string[]) =>
    ok(
      await w.service.setTranscriptionOpening(as(), unit as never, {
        open: true,
        ...(columns === undefined ? {} : { columns }),
      }),
    );
  /** What the page's form would send as it stands. */
  const fieldsOf = (body: string): Record<string, string> => {
    const out: Record<string, string> = {};
    for (const [, tag = ""] of body.matchAll(/<input([^>]*)>/g)) {
      const name = / name="([^"]*)"/.exec(tag.replace(/\s+/g, " "))?.[1];
      const value = / value="([^"]*)"/.exec(tag.replace(/\s+/g, " "))?.[1] ?? "";
      if (name !== undefined && !/type="checkbox"/.test(tag)) {
        out[name] = value.replaceAll("&quot;", '"').replaceAll("&amp;", "&");
      }
    }
    return out;
  };
  const latest = async () =>
    (
      await w.db.rows<{ table_data: unknown }>(sql`
        SELECT table_data FROM public.transcriptions WHERE organization_id = ${w.a}::uuid
        ORDER BY received_at DESC LIMIT 1`)
    )[0]?.table_data;
  async function another(name: string): Promise<string> {
    const id = newRecordId();
    await w.db.execute(sql`
      INSERT INTO public.stored_files (organization_id, id, record_id, sha256, byte_size,
        media_type, original_name, created_by, created_at)
      VALUES (${w.a}::uuid, ${id}::uuid, ${scan}::uuid, ${id.replaceAll("-", "").repeat(2)}, 5, 'image/jpeg',
        ${name}, ${actorOf(w.root)}, date_trunc('milliseconds', now()))`);
    return id;
  }
  const who = { name: "Invented Volunteer", email: "columns@example.org" };

  it("never files what was typed under a column put there since (S-1751)", async () => {
    const file = await another("ledger-1.jpg");
    const path = `/site/transcribe/${unit}?file=${file}&page=1`;
    await open(["Name", "Sum"]);
    const drawn = fieldsOf((await get(path)).body);
    now += FORM_LIMITS.minFillSeconds * 1000;
    await open(["Date", "Name"]);
    const before = await stored();
    const back = await post(
      unit,
      { ...drawn, ...who, cell_0_0: "Invented Miller", cell_0_1: "3 dollars" },
      "198.51.100.9",
    );
    expect(back.statusCode).toBe(422);
    expect(await stored()).toBe(before);
    expect(back.body).toContain("has changed since you opened it");
    const moved = fieldsOf(back.body);
    expect(moved).toMatchObject({ cell_0_0: "", cell_0_1: "Invented Miller", ...who });
    // The sum has no column now: kept beside the form to copy from.
    expect(back.body).toMatch(
      /<textarea id="t-kept"[^>]*readonly>\s*Name\tSum\nInvented Miller\t3 dollars</,
    );
    now += FORM_LIMITS.minFillSeconds * 1000;
    expect((await post(unit, { ...moved, cell_0_0: "1890" }, "198.51.100.9")).statusCode).toBe(200);
    expect(await latest()).toEqual({
      columns: ["Date", "Name"],
      rows: [["1890", "Invented Miller"]],
    });
  });

  it("keeps free text typed before the columns were asked for (S-1751)", async () => {
    const file = await another("ledger-2.jpg");
    const path = `/site/transcribe/${unit}?file=${file}&page=1`;
    await w.service.setTranscriptionOpening(as(), unit as never, { open: false });
    await open();
    const drawn = fieldsOf((await get(path)).body);
    now += FORM_LIMITS.minFillSeconds * 1000;
    await open(["Name"]);
    const back = await post(unit, { ...drawn, ...who, text: "Typed <first>" }, "198.51.100.9");
    expect(back.statusCode).toBe(422);
    expect(back.body).toMatch(/<textarea id="t-kept"[^>]*>\s*Typed &lt;first&gt;</);
  });

  it("takes a page of more than fifteen lines (S-1752)", async () => {
    const file = await another("ledger-3.jpg");
    await open(["Name", "Sum"]);
    const page = await get(`/site/transcribe/${unit}?file=${file}&page=1`);
    // Send comes first, so the Enter key sends the page.
    expect(page.body.indexOf("Send this page")).toBeLessThan(page.body.indexOf('name="more"'));
    let fields: Record<string, string> = { ...fieldsOf(page.body), ...who };
    expect(fields.cell_14_0).toBe("");
    expect(fields.cell_15_0).toBeUndefined();
    fields.cell_0_0 = "First line";
    const before = await stored();
    const longer = await post(unit, { ...fields, more: "yes" }, "198.51.100.9");
    expect(longer.statusCode).toBe(200);
    expect(await stored()).toBe(before);
    const seal = fields.t;
    fields = fieldsOf(longer.body);
    expect(fields).toMatchObject({ cell_0_0: "First line", cell_29_1: "", t: seal, ...who });
    fields.cell_29_1 = "Last line";
    now += FORM_LIMITS.minFillSeconds * 1000;
    expect((await post(unit, fields, "198.51.100.9")).statusCode).toBe(200);
    expect(await latest()).toEqual({
      columns: ["Name", "Sum"],
      rows: [
        ["First line", ""],
        ["", "Last line"],
      ],
    });
    // Never more than the page draws at most.
    const most = await post(
      unit,
      {
        ...fields,
        file: await another("ledger-4.jpg"),
        rows: "999",
        more: "yes",
      },
      "198.51.100.9",
    );
    expect(most.body).toContain('name="cell_149_0"');
    expect(most.body).not.toContain('name="cell_150_0"');
    expect(most.body).not.toContain('name="more"');
  });
});

describe("a closed record (T-140c)", () => {
  it("offers nothing: no link on its page, and its pages answer 404", async () => {
    ok(
      await w.service.setTranscriptionOpening(
        { organizationId: w.a, actor: actorOf(w.root) },
        unit as never,
        { open: false },
      ),
    );
    expect((await get(`/records/${unit}`)).body).not.toContain("/site/transcribe/");
    expect((await get(`/site/transcribe/${unit}`)).statusCode).toBe(404);
  });
});
