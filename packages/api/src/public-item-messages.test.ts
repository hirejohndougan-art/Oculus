// "Do you know more about this item? · Report a problem" on the public host
// (T-196a) through the real admin server: the link on a public item's page;
// the form drawn without script with its kinds, labelled fields, the line
// about contact details, the seal and the honeypot; a post taken once and
// stored for the site's managers; refused (honeypot, too soon, a broken
// seal, problems by field) with nothing stored and what was typed kept; a
// draft's or a missing record's form answers 404. Every name, address and
// message is invented.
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
import { createMailer, type Mailer } from "./mail.js";
import type { RenderedMail } from "./mail-messages.js";
import { CODES_PER_ADDRESS_PER_HOUR, MULTIPART_PER_ADDRESS_PER_HOUR } from "./item-message-page.js";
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
let mailer: Mailer;
const mails: RenderedMail[] = [];
let mailFails = false;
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
    url: `/site/messages/${recordId}`,
    remoteAddress: ip,
    headers: {
      host: "127.0.0.1",
      origin,
      accept: BROWSER,
      "content-type": "application/x-www-form-urlencoded",
    },
    payload: new URLSearchParams(fields).toString(),
  });

/** Posts the form as a browser does with a file chosen (T-196c2b): multipart. */
const postWithFile = (
  recordId: string,
  fields: Record<string, string>,
  file: { name: string; type: string; bytes: Buffer } | undefined,
  ip = "198.51.100.40",
) => {
  const boundary = "----InventedFormBoundaryX7";
  const parts: Buffer[] = [];
  for (const [name, value] of Object.entries(fields)) {
    parts.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`,
      ),
    );
  }
  const f = file ?? { name: "", type: "application/octet-stream", bytes: Buffer.alloc(0) };
  parts.push(
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${f.name}"\r\nContent-Type: ${f.type}\r\n\r\n`,
    ),
    f.bytes,
    Buffer.from(`\r\n--${boundary}--\r\n`),
  );
  return app.inject({
    method: "POST",
    url: `/site/messages/${recordId}`,
    remoteAddress: ip,
    headers: {
      host: "127.0.0.1",
      origin: PUBLIC,
      accept: BROWSER,
      "content-type": `multipart/form-data; boundary=${boundary}`,
    },
    payload: Buffer.concat(parts),
  });
};

/** The seal drawn on the page at `path`. */
async function sealOf(path: string): Promise<string> {
  const page = await get(path);
  const match = /name="t" value="([^"]+)"/.exec(page.body);
  if (match?.[1] === undefined) throw new Error(`no form on ${path}`);
  return match[1];
}

const GOOD = {
  kind: "know_more",
  name: "Invented Visitor",
  email: "visitor@example.org",
  phone: "",
  message: "That is my great-aunt <Edna> on the left.",
  how_known: "",
};
let unit = "";
let draft = "";

async function stored(): Promise<number> {
  const rows = await w.db.rows<{ n: string }>(
    sql`SELECT count(*) AS n FROM public.item_messages WHERE organization_id = ${w.a}::uuid`,
  );
  return Number(rows[0]?.n ?? 0);
}

beforeAll(async () => {
  w = await makeWorld();
  readerRole = `oculus_t196a_reader_${newSiteId().slice(0, 8)}`;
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
  mailer = createMailer({
    transport: {
      sender: "smtp",
      send: (mail) => {
        mails.push(mail);
        return Promise.resolve();
      },
    },
    adminOrigin: ADMIN,
    production: false,
    log: () => undefined,
  });
  app = await buildAdminServer({
    db: w.db,
    publicDb: reader,
    mailer: {
      ...mailer,
      deliverVisitorMessageCode: (message) =>
        mailFails
          ? Promise.reject(new Error("refused"))
          : mailer.deliverVisitorMessageCode(message),
    },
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

describe("a message with a web link (S-3360)", () => {
  const send = async (ip: string, over: Record<string, string> = {}) => {
    const t = await sealOf(`/site/messages/${unit}`);
    now += FORM_LIMITS.minFillSeconds * 1000;
    return post(unit, { ...GOOD, message: "See www.example.net", t, website: "", ...over }, ip);
  };
  const waitingOf = (body: string) => /name="waiting" value="([^"]+)"/.exec(body)?.[1] ?? "";
  const junkOf = async (id: string) =>
    (
      await w.db.rows<{ junk: string | null }>(
        sql`SELECT junk FROM public.item_messages WHERE id = ${id}::uuid`,
      )
    )[0]?.junk;
  const codeSent = async () => {
    await mailer.outbox.idle();
    const mail = mails.at(-1);
    return { mail, code: (mail?.secrets[0] ?? "") as string };
  };

  it("asks for the six digits emailed to the sender, and then goes to the staff", async () => {
    const asked = await send("198.51.100.60");
    expect(asked.statusCode).toBe(200);
    expect(asked.body).toContain("Check your email");
    expect(asked.body).toContain('autocomplete="one-time-code"');
    const id = waitingOf(asked.body);
    expect(await junkOf(id)).toBe("link");
    const { mail, code } = await codeSent();
    expect(mail).toMatchObject({ to: "visitor@example.org", kind: "visitor_message_code" });
    // Nothing they wrote, and no link, is in it.
    expect(mail?.text).not.toContain("example.net");
    expect(mail?.html).not.toContain("<a ");
    const wrong = await post(
      unit,
      { waiting: id, code: code === "123456" ? "654321" : "123456" },
      "198.51.100.60",
    );
    expect(wrong.statusCode).toBe(422);
    expect(wrong.body).toContain('id="m-code-problem" role="alert"');
    expect(await junkOf(id)).toBe("link");
    const right = await post(unit, { waiting: id, code }, "198.51.100.60");
    expect(right.statusCode).toBe(200);
    expect(right.body).toContain("Thank you");
    expect(await junkOf(id)).toBeNull();
  });

  it("sends another code, says when one can't be sent, and stops trying after a while", async () => {
    mailFails = true;
    const asked = await send("198.51.100.61");
    mailFails = false;
    expect(asked.statusCode).toBe(422);
    expect(asked.body).toContain("couldn&#39;t be sent just now");
    const id = waitingOf(asked.body);
    const again = await post(unit, { waiting: id, again: "1" }, "198.51.100.61");
    expect(again.statusCode).toBe(200);
    expect(again.body).toContain("A new code is on its way");
    const { code } = await codeSent();
    // Someone else's message, or none, is told nothing.
    const missing = await post(unit, { waiting: newRecordId(), again: "1" }, "198.51.100.61");
    expect(missing.statusCode).toBe(422);
    expect((await post(unit, { waiting: "x", code }, "198.51.100.61")).statusCode).toBe(404);
    let last = 0;
    for (let i = 0; i < CODES_PER_ADDRESS_PER_HOUR; i += 1) {
      last = (await post(unit, { waiting: newRecordId(), code: "1" }, "198.51.100.61")).statusCode;
    }
    expect(last).toBe(429);
    expect((await post(unit, { waiting: id, code }, "198.51.100.61")).statusCode).toBe(429);
    expect((await post(unit, { waiting: id, code }, "198.51.100.62")).statusCode).toBe(200);
  });
});

describe("a photo or document with the message (T-196c2b)", () => {
  it("offers a file on the form, and takes one with the message, kept for staff", async () => {
    const page = await get(`/site/messages/${unit}`);
    expect(page.body).toContain('enctype="multipart/form-data"');
    expect(page.body).toMatch(/<input id="m-file" name="file" type="file" accept="image\/jpeg,/);
    const t = await sealOf(`/site/messages/${unit}`);
    now += FORM_LIMITS.minFillSeconds * 1000;
    const pdf = Buffer.from("%PDF-1.7\ninvented letter\n%%EOF\n");
    const sent = await postWithFile(
      unit,
      { ...GOOD, t, website: "" },
      {
        name: "Letter from Aunt Edna.pdf",
        type: "application/pdf",
        bytes: pdf,
      },
    );
    expect(sent.statusCode).toBe(200);
    expect(sent.body).toContain("Thank you");
    const [row] = await w.db.rows<{ original_name: string; byte_size: string; media_type: string }>(
      sql`SELECT f.original_name, f.byte_size, f.media_type FROM public.item_message_files f
        WHERE f.organization_id = ${w.a}::uuid ORDER BY f.created_at DESC LIMIT 1`,
    );
    expect(row).toEqual({
      original_name: "Letter from Aunt Edna.pdf",
      byte_size: String(pdf.length),
      media_type: "application/pdf",
    });
  });

  it("takes a message with the file input left empty, and refuses a file of a refused kind", async () => {
    let t = await sealOf(`/site/messages/${unit}`);
    now += FORM_LIMITS.minFillSeconds * 1000;
    const before = await stored();
    const plain = await postWithFile(unit, { ...GOOD, t, website: "" }, undefined, "198.51.100.41");
    expect(plain.statusCode).toBe(200);
    expect(await stored()).toBe(before + 1);
    t = await sealOf(`/site/messages/${unit}`);
    now += FORM_LIMITS.minFillSeconds * 1000;
    const svg = await postWithFile(
      unit,
      { ...GOOD, t, website: "" },
      {
        name: "x.svg",
        type: "image/svg+xml",
        bytes: Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>"),
      },
      "198.51.100.42",
    );
    expect(svg.statusCode).toBe(422);
    expect(svg.body).toContain('id="m-file-problem"');
    expect(svg.body).toContain("This kind of file can&#39;t be sent");
    // What was typed is kept; nothing more was stored.
    expect(svg.body).toContain("Invented Visitor");
    expect(await stored()).toBe(before + 1);
  });

  it("asks for the file again when the form comes back for another reason (S-1750)", async () => {
    const t = await sealOf(`/site/messages/${unit}`);
    now += FORM_LIMITS.minFillSeconds * 1000;
    const photo = { name: "aunt.txt", type: "text/plain", bytes: Buffer.from("Invented.") };
    const wrong = { ...GOOD, email: "not an address", t, website: "" };
    const back = await postWithFile(unit, wrong, photo, "198.51.100.45");
    expect(back.statusCode).toBe(422);
    expect(back.body).toContain('id="m-email-problem"');
    expect(back.body).toContain("Choose your photo or document again");
    expect(back.body).toContain('aria-describedby="m-file-hint m-file-problem"');
    const without = await postWithFile(unit, wrong, undefined, "198.51.100.45");
    expect(without.statusCode).toBe(422);
    expect(without.body).not.toContain("Choose your photo or document again");
  });

  // Found by R1 (2026-12-16): a post refused for its seal counted nothing,
  // so one address could have the server read 10 MiB bodies without end.
  it("counts every multipart post per address before reading it, refused ones too", async () => {
    const ip = "198.51.100.44";
    const pdf = { name: "x.pdf", type: "application/pdf", bytes: Buffer.from("%PDF-1.7\n%%EOF\n") };
    for (let i = 0; i < MULTIPART_PER_ADDRESS_PER_HOUR; i += 1) {
      const bad = await postWithFile(unit, { ...GOOD, t: "not-a-seal", website: "" }, pdf, ip);
      expect(bad.statusCode).toBe(422);
    }
    const t = await sealOf(`/site/messages/${unit}`);
    now += FORM_LIMITS.minFillSeconds * 1000;
    const before = await stored();
    const over = await postWithFile(unit, { ...GOOD, t, website: "" }, pdf, ip);
    expect(over.statusCode).toBe(429);
    expect(await stored()).toBe(before);
    // Another address is untouched.
    const other = await postWithFile(unit, { ...GOOD, t, website: "" }, pdf, "198.51.100.45");
    expect(other.statusCode).toBe(200);
    expect(await stored()).toBe(before + 1);
  });

  it("answers a body it can't read as a broken post, storing nothing", async () => {
    const t = await sealOf(`/site/messages/${unit}`);
    now += FORM_LIMITS.minFillSeconds * 1000;
    const before = await stored();
    const broken = await app.inject({
      method: "POST",
      url: `/site/messages/${unit}`,
      remoteAddress: "198.51.100.43",
      headers: {
        host: "127.0.0.1",
        origin: PUBLIC,
        accept: BROWSER,
        "content-type": "multipart/form-data; boundary=abc",
      },
      payload: `--abc\r\nContent-Disposition: form-data; name="t"\r\n\r\n${t}\r\n--abc\r\nContent-Disposition: form-data; name="t"\r\n\r\nagain\r\n--abc--`,
    });
    expect(broken.statusCode).toBe(422);
    expect(await stored()).toBe(before);
    // A type no form sends is refused before the handler.
    const odd = await app.inject({
      method: "POST",
      url: `/site/messages/${unit}`,
      headers: { host: "127.0.0.1", origin: PUBLIC, "content-type": "application/pdf" },
      payload: "%PDF",
    });
    expect(odd.statusCode).toBe(415);
  });
});

describe("messages from the public about an item (T-196a)", () => {
  it("links to the form from a public item's page", async () => {
    const page = await get(`/records/${unit}`);
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain(`<a href="/site/messages/${unit}"`);
    expect(page.body).toMatch(/Do you know more about this item\? ·\s+Report a problem/);
  });

  it("draws the form without script, and only for a record public on the site", async () => {
    const page = await get(`/site/messages/${unit}`);
    expect(page.statusCode).toBe(200);
    const body = page.body;
    expect(body).not.toMatch(/<script/i);
    expect(body).toMatch(new RegExp(`method="post"\\s+action="/site/messages/${unit}"`));
    expect(body).toContain("Invented picnic &lt;photograph&gt;");
    expect(body).not.toContain("<photograph>");
    for (const kind of ["know_more", "wrong", "broken", "harmful", "privacy"]) {
      expect(body).toMatch(new RegExp(`name="kind"\\s+value="${kind}"`));
    }
    for (const name of ["name", "email", "phone", "message", "how_known"]) {
      expect(body).toMatch(new RegExp(`<label for="m-${name}"`));
      expect(body).toContain(`name="${name}"`);
    }
    expect(body).toContain("never published");
    expect(body).toContain('<div class="trap" aria-hidden="true">');
    expect(body).toMatch(/name="t" value="[0-9]{13}\.[0-9a-f]{32}\.[A-Za-z0-9_-]{43}"/);
    expect((await get(`/site/messages/${draft}`)).statusCode).toBe(404);
    expect((await get(`/site/messages/${newRecordId()}`)).statusCode).toBe(404);
    expect((await get("/site/messages/not-an-id")).statusCode).toBe(404);
  });

  it("is taken once, stored for the site's managers, then thanks", async () => {
    const t = await sealOf(`/site/messages/${unit}`);
    now += FORM_LIMITS.minFillSeconds * 1000;
    const before = await stored();
    const sent = await post(unit, { ...GOOD, t, website: "" });
    expect(sent.statusCode).toBe(200);
    expect(sent.body).toContain("Thank you");
    expect(await stored()).toBe(before + 1);
    const [row] = await w.db.rows<{ sender_email: string; message: string; urgent: boolean }>(
      sql`SELECT sender_email, message, urgent FROM public.item_messages
        WHERE organization_id = ${w.a}::uuid ORDER BY received_at DESC LIMIT 1`,
    );
    expect(row).toEqual({
      sender_email: "visitor@example.org",
      message: "That is my great-aunt <Edna> on the left.",
      urgent: false,
    });
    // The same seal again stores nothing.
    const again = await post(unit, { ...GOOD, t, website: "" }, "198.51.100.8");
    expect(again.statusCode).toBe(200);
    expect(again.body).toContain("already sent");
    expect(await stored()).toBe(before + 1);
  });

  it("refuses a bot, a quick post, a broken seal and bad fields, storing nothing", async () => {
    const before = await stored();
    let t = await sealOf(`/site/messages/${unit}`);
    now += FORM_LIMITS.minFillSeconds * 1000;
    const trapped = await post(unit, { ...GOOD, t, website: "spam" }, "198.51.100.20");
    expect(trapped.statusCode).toBe(422);
    t = await sealOf(`/site/messages/${unit}`);
    const quick = await post(unit, { ...GOOD, t, website: "" }, "198.51.100.21");
    expect(quick.statusCode).toBe(422);
    expect(quick.body).toContain("check what you");
    const broken = await post(unit, { ...GOOD, t: "x", website: "" }, "198.51.100.22");
    expect(broken.statusCode).toBe(422);
    now += FORM_LIMITS.minFillSeconds * 1000;
    const bad = await post(
      unit,
      { ...GOOD, kind: "", email: "not an address", t, website: "" },
      "198.51.100.23",
    );
    expect(bad.statusCode).toBe(422);
    expect(bad.body).toContain('id="m-email-problem"');
    expect(bad.body).toContain('id="m-kind-problem"');
    // What was typed comes back, as text.
    expect(bad.body).toContain("That is my great-aunt &lt;Edna&gt; on the left.");
    expect(await stored()).toBe(before);
    // A draft's form is never taken.
    t = await sealOf(`/site/messages/${unit}`);
    now += FORM_LIMITS.minFillSeconds * 1000;
    expect((await post(draft, { ...GOOD, t, website: "" }, "198.51.100.24")).statusCode).toBe(404);
    expect(await stored()).toBe(before);
  });
});
