// Scanned deeds of gift kept with their accession (T-066a, D-130), over real
// HTTP against a fresh migrated database and a throwaway files folder: only
// people who work with donors (Donor relations, site and system managers)
// attach, list, read or remove them; a cataloger is refused; another
// organization's accession answers exactly like a missing one; the item's
// "Deed of gift" panel shows the producing accession's status and files to
// someone who may read the item and work with donors; the bytes count once
// in the organization's total and are kept from the purge while named; the
// public reader can't read the tables. Every person, record and file here
// is invented.
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { request as httpRequest } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, type OrganizationId, type UserId } from "@oculus/core";
import { grantPublicReaderRole, organizationFileBytes, sql, type Queryable } from "@oculus/db";
import { createService, openFileStore, type FileStore } from "@oculus/service";
import type { FastifyInstance } from "fastify";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, FILE_NAME_HEADER, serviceErrorLogger, staffApiRoutes } from "./staff-api.js";
import {
  INC,
  fullSession,
  makeAs,
  makeObject,
  makeWorld,
  type World,
} from "./staff-api.fixtures.js";

const ORIGIN = "http://localhost";
const DEED_NAME = "Invented Quarrington deed of gift, signed.pdf";

let w: World;
let filesDir: string;
let store: FileStore;
let app: FastifyInstance;
let base: { host: string; port: number };
const tokens: Record<string, string> = {};
const logged: unknown[] = [];
/** The accession in A, the one in B, the record A's produced and one it didn't. */
const ids: Record<string, string> = {};

/** An accession inserted as the owner (the service's own checks are T-018c's tests). */
async function accession(
  db: Queryable,
  org: OrganizationId,
  by: UserId,
  number: string,
  records: readonly string[],
): Promise<string> {
  const id = randomUUID();
  const definition = {
    id,
    organizationId: org,
    number: { type: "accession_number", value: number },
    receivedOn: "2026-03-14",
    method: "gift",
    deedStatus: "signed",
    deedSignedOn: "2026-03-20",
    records: records.map((recordId) => ({ recordId, label: "Invented" })),
  };
  await db.execute(sql`
    INSERT INTO public.accessions (organization_id, id, definition, number_key, created_by,
      updated_by)
    VALUES (${org}::uuid, ${id}::uuid, ${JSON.stringify(definition)}::jsonb, ${number},
      ${by}::uuid, ${by}::uuid)`);
  return id;
}

beforeAll(async () => {
  w = await makeWorld();
  filesDir = mkdtempSync(join(tmpdir(), "oculus-deed-files-"));
  store = await openFileStore({ dir: filesDir, maxFileBytes: 256 * 1024 });
  expect(await createService(w.db, { files: store }).bindFileStore()).toEqual({ ok: true });
  const service = createService(w.db, {
    onError: serviceErrorLogger((r) => logged.push(r)),
    files: store,
  });
  app = await buildServer({
    env: { OCULUS_ORIGINS: ORIGIN },
    logger: false,
    routes: staffApiRoutes({
      db: w.db,
      service,
      files: store,
      log: (r) => logged.push(r),
      rateLimits: { write: 10_000, read: 10_000 },
    }),
  });
  await app.listen({ host: "127.0.0.1", port: 0 });
  const address = app.server.address() as AddressInfo;
  base = { host: address.address, port: address.port };
  for (const [name, user, org] of [
    ["root", w.root, w.a],
    ["manager", w.manager, w.a],
    ["cataloger", w.cataloger, w.a],
    ["reader", w.reader, w.a],
    ["donor", w.donor, w.a],
    ["stranger", w.stranger, w.b],
  ] as const) {
    tokens[name] = (await fullSession(w.db, user, org)).token;
  }
  ids.item = (await makeObject(w, w.a, w.a1, "An invented quilt")).id;
  ids.other = (await makeObject(w, w.a, w.a1, "An invented lamp")).id;
  ids.bItem = await makeAs(w, w.b, w.b1, {
    kind: "digital_asset",
    mediaType: "image/tiff",
    title: "An invented library scan",
    templateKey: "t-asset",
    fields: { rights: { uri: INC } },
  });
  ids.a = await accession(w.db, w.a, w.root, "2026.001", [ids.item]);
  ids.b = await accession(w.db, w.b, w.root, "2026.900", [ids.bItem]);
}, 120_000);

afterAll(async () => {
  await app.close();
  await w.db.close();
  await w.testDb.drop();
  rmSync(filesDir, { recursive: true, force: true });
});

interface Reply {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: Buffer;
  json: Record<string, unknown>;
}

function send(
  path: string,
  s: { as?: string; method?: string; body?: Buffer; csrf?: boolean; name?: string } = {},
): Promise<Reply> {
  const method = s.method ?? "GET";
  const token = s.as === undefined ? undefined : tokens[s.as];
  const headers: Record<string, string> = { origin: ORIGIN, host: "localhost" };
  if (token !== undefined) headers.cookie = `${OCULUS_COOKIES.session}=${token}`;
  if ((s.csrf ?? method !== "GET") && token !== undefined) {
    headers[CSRF_HEADER] = csrfTokenFor(token) ?? "";
  }
  if (s.body !== undefined) {
    headers["content-type"] = "application/pdf";
    headers["content-length"] = String(s.body.length);
    headers[FILE_NAME_HEADER] = encodeURIComponent(s.name ?? DEED_NAME);
  }
  return new Promise((resolve, reject) => {
    const req = httpRequest(
      { host: base.host, port: base.port, method, path, headers, agent: false },
      (res) => {
        const parts: Buffer[] = [];
        res.on("data", (c: Buffer) => parts.push(c));
        res.on("end", () => {
          const body = Buffer.concat(parts);
          let json: Record<string, unknown> = {};
          try {
            json = JSON.parse(body.toString("utf8")) as Record<string, unknown>;
          } catch {
            // Not JSON (a file's bytes).
          }
          resolve({ status: res.statusCode ?? 0, headers: res.headers, body, json });
        });
      },
    );
    req.on("error", reject);
    if (s.body !== undefined) req.write(s.body);
    req.end();
  });
}

const pdf = (extra = randomBytes(64)): Buffer =>
  Buffer.concat([Buffer.from("%PDF-1.7\n% invented deed\n"), extra, Buffer.from("\n%%EOF\n")]);
const sha = (b: Buffer): string => createHash("sha256").update(b).digest("hex");
const filesOf = (r: Reply) => r.json.files as { id: string; name: string; sha256: string }[];

describe("deed scans kept with the accession (T-066a)", () => {
  it("are attached, listed, downloaded and removed by Donor relations", async () => {
    const bytes = pdf();
    const made = await send(`/api/accessions/${ids.a ?? ""}/files`, {
      as: "donor",
      method: "POST",
      body: bytes,
    });
    expect(made.status).toBe(201);
    const file = (made.json.file ?? {}) as { id: string; name: string; mediaType: string };
    expect(file.name).toBe(DEED_NAME);
    expect(file.mediaType).toBe("application/pdf");

    // The same content again is the same file.
    const again = await send(`/api/accessions/${ids.a ?? ""}/files`, {
      as: "donor",
      method: "POST",
      body: bytes,
    });
    expect(again.status).toBe(200);
    expect((again.json.file as { id: string }).id).toBe(file.id);

    const listed = await send(`/api/accessions/${ids.a ?? ""}/files`, { as: "donor" });
    expect(listed.status).toBe(200);
    expect(filesOf(listed).map((f) => f.id)).toEqual([file.id]);

    const content = await send(`/api/accessions/${ids.a ?? ""}/files/${file.id}/content`, {
      as: "donor",
    });
    expect(content.status).toBe(200);
    expect(content.body.equals(bytes)).toBe(true);
    expect(String(content.headers["content-disposition"])).toMatch(/^attachment/);
    expect(content.headers["content-type"]).toBe("application/octet-stream");

    // Counted once in the organization's total, and kept from the purge.
    const [kept] = await w.db.rows<{ kept: boolean }>(
      sql`SELECT public.stored_content_kept(${w.a}::uuid, ${sha(bytes)}) AS kept`,
    );
    expect(kept?.kept).toBe(true);
    expect(await organizationFileBytes(w.db, w.a)).toBeGreaterThanOrEqual(bytes.length);

    const removed = await send(`/api/accessions/${ids.a ?? ""}/files/${file.id}`, {
      as: "donor",
      method: "DELETE",
    });
    expect(removed.status).toBe(200);
    expect(filesOf(await send(`/api/accessions/${ids.a ?? ""}/files`, { as: "donor" }))).toEqual(
      [],
    );
    expect(
      (await send(`/api/accessions/${ids.a ?? ""}/files/${file.id}/content`, { as: "donor" }))
        .status,
    ).toBe(404);
    // The log has the placing, the attach and the removal (with the copy's time).
    const events = await w.db.rows<{ kind: string; timed: boolean }>(sql`
      SELECT kind, copy_mtime_ns IS NOT NULL AS timed FROM public.accession_file_events
      WHERE organization_id = ${w.a}::uuid AND sha256 = ${sha(bytes)}
      ORDER BY occurred_at, kind`);
    expect(events.map((e) => e.kind)).toContain("attached");
    expect(events.find((e) => e.kind === "removed")?.timed).toBe(true);
    // Removed and named by nothing: no longer kept.
    const [after] = await w.db.rows<{ kept: boolean }>(
      sql`SELECT public.stored_content_kept(${w.a}::uuid, ${sha(bytes)}) AS kept`,
    );
    expect(after?.kept).toBe(false);
  });

  // S-101a (S-081, D-182): counted from the check, as a record's file is.
  it("keep a burst of downloads from one session to its cap, and free the count", async () => {
    const made = await send(`/api/accessions/${ids.a ?? ""}/files`, {
      as: "donor",
      method: "POST",
      body: pdf(),
      name: "An invented deed for the burst.pdf",
    });
    expect([200, 201]).toContain(made.status);
    const fileId = (made.json.file as { id: string }).id;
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
      accessionFileContent: async (...args) => {
        if (held) {
          entered();
          await gate;
        }
        return real.accessionFileContent(...args);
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
          cookie: `${OCULUS_COOKIES.session}=${tokens.donor ?? ""}`,
        },
      });
    try {
      const url = `/api/accessions/${ids.a ?? ""}/files/${fileId}/content`;
      const first = read(url);
      await arrived;
      const others = await Promise.all([read(url), read(url)]);
      expect(others.map((r) => r.statusCode)).toEqual([429, 429]);
      held = false;
      open();
      expect((await first).statusCode).toBe(200);
      // Freed after the one sent whole, and after a refusal (another organization's accession).
      expect((await read(url)).statusCode).toBe(200);
      expect(
        (await read(`/api/accessions/${ids.b ?? ""}/files/${fileId}/content`)).statusCode,
      ).toBe(404);
      expect((await read(url)).statusCode).toBe(200);
    } finally {
      await capped.close();
    }
  });

  it("are read by site and system managers, never by a cataloger or a read-only person", async () => {
    const made = await send(`/api/accessions/${ids.a ?? ""}/files`, {
      as: "manager",
      method: "POST",
      body: pdf(),
    });
    expect(made.status).toBe(201);
    const fileId = (made.json.file as { id: string }).id;
    for (const who of ["root", "manager", "donor"]) {
      expect((await send(`/api/accessions/${ids.a ?? ""}/files`, { as: who })).status).toBe(200);
    }
    for (const who of ["cataloger", "reader"]) {
      expect((await send(`/api/accessions/${ids.a ?? ""}/files`, { as: who })).status).toBe(403);
      expect(
        (await send(`/api/accessions/${ids.a ?? ""}/files/${fileId}/content`, { as: who })).status,
      ).toBe(403);
      expect(
        (
          await send(`/api/accessions/${ids.a ?? ""}/files`, {
            as: who,
            method: "POST",
            body: pdf(),
          })
        ).status,
      ).toBe(403);
      expect(
        (
          await send(`/api/accessions/${ids.a ?? ""}/files/${fileId}`, {
            as: who,
            method: "DELETE",
          })
        ).status,
      ).toBe(403);
    }
    expect((await send(`/api/accessions/${ids.a ?? ""}/files`)).status).toBe(401);
  });

  it("answer another organization's accession exactly like a missing one", async () => {
    const missing = await send(`/api/accessions/${randomUUID()}/files`, { as: "donor" });
    const theirs = await send(`/api/accessions/${ids.b ?? ""}/files`, { as: "donor" });
    const malformed = await send(`/api/accessions/not-an-id/files`, { as: "donor" });
    expect(missing.status).toBe(404);
    expect(theirs.status).toBe(404);
    expect(malformed.status).toBe(404);
    expect(theirs.body.equals(missing.body)).toBe(true);
    // From organization B, A's accession is missing too, uploads included.
    const upload = await send(`/api/accessions/${ids.a ?? ""}/files`, {
      as: "stranger",
      method: "POST",
      body: pdf(),
    });
    expect([403, 404]).toContain(upload.status);
    expect(
      (
        await w.db.rows(
          sql`SELECT 1 FROM public.accession_files WHERE organization_id = ${w.b}::uuid`,
        )
      ).length,
    ).toBe(0);
  });

  it("refuse an upload without the CSRF token", async () => {
    const r = await send(`/api/accessions/${ids.a ?? ""}/files`, {
      as: "donor",
      method: "POST",
      body: pdf(),
      csrf: false,
    });
    expect(r.status).toBe(403);
  });

  it("show on the item's deed panel to people who may read it and work with donors", async () => {
    const made = await send(`/api/accessions/${ids.a ?? ""}/files`, {
      as: "root",
      method: "POST",
      body: pdf(),
      name: "Invented letter from the donor.pdf",
    });
    expect(made.status).toBe(201);
    const panel = await send(`/api/records/${ids.item ?? ""}/deed-of-gift`, { as: "manager" });
    expect(panel.status).toBe(200);
    const accessionShown = panel.json.accession as {
      id: string;
      deedStatus: string;
      files: { name: string }[];
    };
    expect(accessionShown.id).toBe(ids.a);
    expect(accessionShown.deedStatus).toBe("signed");
    expect(accessionShown.files.map((f) => f.name)).toContain("Invented letter from the donor.pdf");
    // A record no accession produced: no panel content.
    const none = await send(`/api/records/${ids.other ?? ""}/deed-of-gift`, { as: "manager" });
    expect(none.status).toBe(200);
    expect(none.json.accession).toBeNull();
    // A cataloger reads the item but not the deed.
    expect(
      (await send(`/api/records/${ids.item ?? ""}/deed-of-gift`, { as: "cataloger" })).status,
    ).toBe(403);
    // Another organization's record is not found.
    expect(
      (await send(`/api/records/${ids.bItem ?? ""}/deed-of-gift`, { as: "manager" })).status,
    ).toBe(404);
  });

  it("are never readable by the public reader role", async () => {
    const role = `oculus_t066a_reader_${randomUUID().slice(0, 8)}`;
    await w.db.execute(sql`SELECT set_config('oculus_test.role', ${role}, false)`);
    await w.db.transaction(async (q) => {
      await q.execute(sql`DO $$ BEGIN
        EXECUTE format('CREATE ROLE %I NOLOGIN', current_setting('oculus_test.role'));
      END $$`);
    });
    try {
      await w.db.transaction((q) => grantPublicReaderRole(q, role));
      const rows = await w.db.rows<{ t: string; ok: boolean }>(sql`
        SELECT t, has_table_privilege(${role}, 'public.' || t, 'SELECT') AS ok
        FROM unnest(ARRAY['accession_files', 'accession_file_events', 'stored_contents',
                          'stored_content_events', 'accession_deed_events']) AS t`);
      expect(rows.filter((r) => r.ok)).toEqual([]);
    } finally {
      await w.db.transaction(async (q) => {
        await q.execute(sql`SELECT set_config('oculus_test.role', ${role}, true)`);
        await q.execute(sql`DO $$ BEGIN
          EXECUTE format('DROP OWNED BY %I', current_setting('oculus_test.role'));
          EXECUTE format('DROP ROLE %I', current_setting('oculus_test.role'));
        END $$`);
      });
    }
  });
});

/** Saves a new version of an accession as `by`, as the service would (owner SQL). */
async function resave(
  id: string,
  by: UserId,
  change: (definition: Record<string, unknown>) => Record<string, unknown>,
): Promise<void> {
  const [row] = await w.db.rows<{ definition: Record<string, unknown>; version: number }>(
    sql`SELECT definition, version FROM public.accessions WHERE id = ${id}::uuid`,
  );
  if (row === undefined) throw new Error("no accession");
  await w.db.execute(sql`
    UPDATE public.accessions
    SET definition = ${JSON.stringify(change(row.definition))}::jsonb,
        version = ${row.version + 1}::integer, updated_by = ${by}::uuid
    WHERE id = ${id}::uuid`);
}

describe("a deed marked signed in the change log (T-066c)", () => {
  it("records each status or signing-day change, who recorded it and when, and shows the signing on the panel", async () => {
    const lamp = await makeObject(w, w.a, w.a1, "An invented second lamp");
    const id = await accession(w.db, w.a, w.root, "2026.002", [lamp.id]);
    await resave(id, w.root, (d) => {
      const rest = { ...d };
      delete rest.deedSignedOn;
      return { ...rest, deedStatus: "sent" };
    });
    await resave(id, w.manager, (d) => ({
      ...d,
      deedStatus: "signed",
      deedSignedOn: "2026-04-02",
    }));
    await resave(id, w.donor, (d) => ({ ...d, deedSignedOn: "2026-04-01" }));
    // A save that changes nothing about the deed adds nothing.
    await resave(id, w.donor, (d) => ({ ...d, materials: "Invented: one more box" }));

    const history = await send(`/api/accessions/${id}/deed-history`, { as: "donor" });
    expect(history.status).toBe(200);
    const events = history.json.events as {
      accessionVersion: number;
      fromStatus: string | null;
      toStatus: string;
      signedOn: string | null;
      recordedBy: string;
    }[];
    expect(events.map((e) => [e.accessionVersion, e.fromStatus, e.toStatus, e.signedOn])).toEqual([
      [1, null, "signed", "2026-03-20"],
      [2, "signed", "sent", null],
      [3, "sent", "signed", "2026-04-02"],
      [4, "signed", "signed", "2026-04-01"],
    ]);
    expect(events.map((e) => e.recordedBy)).toEqual([w.root, w.root, w.manager, w.donor]);

    const panel = await send(`/api/records/${lamp.id}/deed-of-gift`, { as: "manager" });
    expect(panel.status).toBe(200);
    const signing = (panel.json.accession as { signing: Record<string, unknown> }).signing;
    // Marked signed by the manager; the day as corrected since.
    expect(signing.recordedBy).toBe(w.manager);
    expect(signing.signedOn).toBe("2026-04-01");
    expect(typeof signing.recordedByName).toBe("string");

    // The signing day taken off again, still signed: no day shown, not the old one
    // (Stage 2 review).
    await resave(id, w.donor, (d) => {
      const rest = { ...d };
      delete rest.deedSignedOn;
      return rest;
    });
    const undated = await send(`/api/records/${lamp.id}/deed-of-gift`, { as: "manager" });
    const still = (undated.json.accession as { signing: Record<string, unknown> }).signing;
    expect(still.signedOn).toBeNull();
    expect(still.recordedBy).toBe(w.manager);
    await resave(id, w.donor, (d) => ({ ...d, deedSignedOn: "2026-04-01" }));

    // Past 200 changes, the panel and the history go by the newest ones (Stage 2 review).
    for (let n = 0; n < 101; n += 1) {
      await resave(id, w.donor, (d) => {
        const rest = { ...d };
        delete rest.deedSignedOn;
        return { ...rest, deedStatus: "sent" };
      });
      await resave(id, w.root, (d) => ({
        ...d,
        deedStatus: "signed",
        deedSignedOn: "2026-05-05",
      }));
    }
    const busy = await send(`/api/records/${lamp.id}/deed-of-gift`, { as: "manager" });
    const newest = (busy.json.accession as { signing: Record<string, unknown> }).signing;
    expect(newest.signedOn).toBe("2026-05-05");
    expect(newest.recordedBy).toBe(w.root);
    const long = await send(`/api/accessions/${id}/deed-history`, { as: "donor" });
    const kept = long.json.events as { accessionVersion: number; signedOn: string | null }[];
    expect(kept).toHaveLength(200);
    expect(kept.at(-1)?.signedOn).toBe("2026-05-05");
    expect(kept.at(-1)?.accessionVersion).toBeGreaterThan(kept[0]?.accessionVersion ?? 0);

    // Not signed any more: no signing on the panel.
    await resave(id, w.donor, (d) => {
      const rest = { ...d };
      delete rest.deedSignedOn;
      return { ...rest, deedStatus: "missing" };
    });
    const unsigned = await send(`/api/records/${lamp.id}/deed-of-gift`, { as: "manager" });
    expect((unsigned.json.accession as { signing: unknown }).signing).toBeNull();
  });

  it("keeps who marked it signed after more than 200 later signing-day changes (R1 review)", async () => {
    const chair = await makeObject(w, w.a, w.a1, "An invented rocking chair");
    const id = await accession(w.db, w.a, w.root, "2026.004", [chair.id]);
    await resave(id, w.root, (d) => {
      const rest = { ...d };
      delete rest.deedSignedOn;
      return { ...rest, deedStatus: "sent" };
    });
    await resave(id, w.manager, (d) => ({
      ...d,
      deedStatus: "signed",
      deedSignedOn: "2026-06-01",
    }));
    // 201 corrections of only the day: the change to signed falls out of the
    // newest 200, but it is still the one that made the deed signed.
    for (let n = 0; n < 201; n += 1) {
      const day = `2026-06-${String((n % 28) + 1).padStart(2, "0")}`;
      await resave(id, w.donor, (d) => ({ ...d, deedSignedOn: day }));
    }
    const panel = await send(`/api/records/${chair.id}/deed-of-gift`, { as: "manager" });
    expect(panel.status).toBe(200);
    const signing = (panel.json.accession as { signing: Record<string, unknown> | null }).signing;
    expect(signing).not.toBeNull();
    expect(signing?.recordedBy).toBe(w.manager);
    // The day as the accession gives it now (the last correction).
    expect(signing?.signedOn).toBe(`2026-06-${String((200 % 28) + 1).padStart(2, "0")}`);
  });

  it("names who recorded a change only as the audit trail would (Stage 2 review)", async () => {
    const stool = await makeObject(w, w.a, w.a1, "An invented stool");
    const id = await accession(w.db, w.a, w.root, "2026.003", [stool.id]);
    // Saved by someone who isn't a member of this organization (only owner SQL can; a person
    // who has since left reads the same way), then by a member.
    await resave(id, w.stranger, (d) => ({ ...d, deedStatus: "sent" }));
    await resave(id, w.donor, (d) => ({ ...d, deedStatus: "signed", deedSignedOn: "2026-04-03" }));
    const history = await send(`/api/accessions/${id}/deed-history`, { as: "donor" });
    const events = history.json.events as { recordedBy: string; recordedByName: string | null }[];
    expect(events.map((e) => e.recordedBy)).toEqual([w.root, w.stranger, w.donor]);
    expect(typeof events[0]?.recordedByName).toBe("string");
    expect(events[1]?.recordedByName).toBeNull();
    expect(typeof events[2]?.recordedByName).toBe("string");
  });

  it("can't be changed or removed, and is read only by people who work with donors", async () => {
    await expect(
      w.db.execute(sql`UPDATE public.accession_deed_events SET to_status = 'signed'`),
    ).rejects.toThrow();
    await expect(w.db.execute(sql`DELETE FROM public.accession_deed_events`)).rejects.toThrow();
    expect(
      (await send(`/api/accessions/${ids.a ?? ""}/deed-history`, { as: "cataloger" })).status,
    ).toBe(403);
    expect(
      (await send(`/api/accessions/${ids.b ?? ""}/deed-history`, { as: "donor" })).status,
    ).toBe(404);
  });
});

describe("deed scans scoped by site (S-059b, D-148; Q-13: A)", () => {
  it("are reached only through an accession connected to the person's sites", async () => {
    const { grant } = await import("../../service/src/people.fixtures.js");
    const managerB = await w.member(w.a, "ManagerB");
    await grant(w.service, w.root, w.a, { userId: managerB, role: "site_manager", siteId: w.a2 });
    tokens.managerB = (await fullSession(w.db, managerB, w.a)).token;
    const onA2 = await makeObject(w, w.a, w.a2, "An invented chair on A2");
    const accessionB = await accession(w.db, w.a, w.root, "2026.777", [onA2.id]);

    // A1's manager: A2's accession is missing; A2's manager: A1's is.
    for (const [who, theirs] of [
      ["manager", accessionB],
      ["managerB", ids.a ?? ""],
    ] as const) {
      expect((await send(`/api/accessions/${theirs}/files`, { as: who })).status).toBe(404);
      expect(
        (await send(`/api/accessions/${theirs}/files`, { as: who, method: "POST", body: pdf() }))
          .status,
      ).toBe(404);
      expect((await send(`/api/accessions/${theirs}/deed-history`, { as: who })).status).toBe(404);
    }
    // Nor a scan's bytes, its view or its removal, even knowing its ID (Stage 2 review).
    const made = await send(`/api/accessions/${accessionB}/files`, {
      as: "root",
      method: "POST",
      body: pdf(),
    });
    expect(made.status).toBe(201);
    const scan = (made.json.file as { id: string }).id;
    for (const tail of ["/content", "/view"]) {
      expect(
        (await send(`/api/accessions/${accessionB}/files/${scan}${tail}`, { as: "manager" }))
          .status,
      ).toBe(404);
    }
    expect(
      (
        await send(`/api/accessions/${accessionB}/files/${scan}`, {
          as: "manager",
          method: "DELETE",
        })
      ).status,
    ).toBe(404);
    expect(
      (await send(`/api/accessions/${accessionB}/files/${scan}/content`, { as: "managerB" }))
        .status,
    ).toBe(200);
    // A1's manager, though able to see A2's item, doesn't get its deed panel:
    // answered as for a record no accession produced, so it doesn't tell them
    // one exists (S-095a; a 403 here did).
    const { grant: give } = await import("../../service/src/people.fixtures.js");
    await give(w.service, w.root, w.a, { userId: w.manager, role: "read_only", siteId: w.a2 });
    expect((await send(`/api/records/${onA2.id}`, { as: "manager" })).status).toBe(200);
    const hidden = await send(`/api/records/${onA2.id}/deed-of-gift`, { as: "manager" });
    expect([hidden.status, hidden.json]).toEqual([200, { accession: null }]);
    // A newer accession of the same item that reaches A1 is the one shown to
    // A1's manager; A2's manager still sees the oldest, which reaches A2 (S-095a).
    const onA1 = await makeObject(w, w.a, w.a1, "An invented lamp on A1");
    const accessionC = await accession(w.db, w.a, w.root, "2026.778", [onA2.id, onA1.id]);
    const newer = await send(`/api/records/${onA2.id}/deed-of-gift`, { as: "manager" });
    expect((newer.json.accession as { id: string } | null)?.id).toBe(accessionC);
    const oldest = await send(`/api/records/${onA2.id}/deed-of-gift`, { as: "managerB" });
    expect((oldest.json.accession as { id: string } | null)?.id).toBe(accessionB);
    // Each reaches its own.
    expect((await send(`/api/accessions/${accessionB}/files`, { as: "managerB" })).status).toBe(
      200,
    );
    expect((await send(`/api/accessions/${ids.a ?? ""}/files`, { as: "manager" })).status).toBe(
      200,
    );
    // The system manager reaches both.
    expect((await send(`/api/accessions/${accessionB}/files`, { as: "root" })).status).toBe(200);
    // A2's manager can read A2's item and its deed panel.
    const panel = await send(`/api/records/${onA2.id}/deed-of-gift`, { as: "managerB" });
    expect(panel.status).toBe(200);
    expect((panel.json.accession as { id: string }).id).toBe(accessionB);
  });

  it("lets a manager of either site remove a two-site accession's scan, logged with who and when, the copy kept (S-095c; John, 2026-11-30)", async () => {
    const { grant } = await import("../../service/src/people.fixtures.js");
    // Two people, each working with donors on one of the accession's two sites.
    const second = await w.member(w.a, "SecondSiteManager");
    await grant(w.service, w.root, w.a, { userId: second, role: "site_manager", siteId: w.a2 });
    tokens.second = (await fullSession(w.db, second, w.a)).token;
    const donorsB = await w.member(w.a, "SecondSiteDonors");
    await grant(w.service, w.root, w.a, { userId: donorsB, role: "donor_relations", siteId: w.a2 });
    tokens.donorsB = (await fullSession(w.db, donorsB, w.a)).token;
    const onA1 = await makeObject(w, w.a, w.a1, "An invented trunk on A1");
    const onA2 = await makeObject(w, w.a, w.a2, "An invented trunk key on A2");
    const both = await accession(w.db, w.a, w.root, "2026.780", [onA1.id, onA2.id]);
    const attach = async (): Promise<{ id: string; bytes: Buffer }> => {
      const bytes = pdf();
      const made = await send(`/api/accessions/${both}/files`, {
        as: "root",
        method: "POST",
        body: bytes,
      });
      expect(made.status).toBe(201);
      return { id: (made.json.file as { id: string }).id, bytes };
    };
    // Each of them, holding nothing on the other site, removes a scan:
    // the second site's manager, its Donor relations person, and the first
    // site's Donor relations person.
    for (const [who, userId] of [
      ["second", second],
      ["donorsB", donorsB],
      ["donor", w.donor],
    ] as const) {
      const scan = await attach();
      const removed = await send(`/api/accessions/${both}/files/${scan.id}`, {
        as: who,
        method: "DELETE",
      });
      expect(removed.status, who).toBe(200);
      expect(
        filesOf(await send(`/api/accessions/${both}/files`, { as: "root" })).map((f) => f.id),
      ).not.toContain(scan.id);
      // The change log says who removed it and when.
      const events = await w.db.rows<{ kind: string; actor: string; recent: boolean }>(sql`
        SELECT kind, actor, occurred_at > clock_timestamp() - interval '5 minutes' AS recent
        FROM public.accession_file_events
        WHERE organization_id = ${w.a}::uuid AND file_id = ${scan.id}::uuid
        ORDER BY occurred_at`);
      expect(events.map((e) => e.kind)).toEqual(["placing", "attached", "removed"]);
      expect(events[2]?.actor).toBe(`user:${userId}`);
      expect(events[2]?.recent).toBe(true);
      // The copy is still in the store, for recovery, until the cleanup's own wait has passed.
      expect(await store.copyStamp(w.a, sha(scan.bytes))).toBeDefined();
    }
    // Someone with no donor work on either site still can't: a cataloger is refused.
    const kept = await attach();
    expect(
      (
        await send(`/api/accessions/${both}/files/${kept.id}`, {
          as: "cataloger",
          method: "DELETE",
        })
      ).status,
    ).toBe(403);
    expect(
      filesOf(await send(`/api/accessions/${both}/files`, { as: "root" })).map((f) => f.id),
    ).toContain(kept.id);
  });
});

describe("a deed scan's upload while its accession changes (S-095a)", () => {
  it("waits for a save in progress and is refused once the accession left the person's sites", async () => {
    const onA1 = await makeObject(w, w.a, w.a1, "An invented lantern on A1");
    const onA2 = await makeObject(w, w.a, w.a2, "An invented table on A2");
    const id = await accession(w.db, w.a, w.root, "2026.779", [onA1.id]);
    let finish: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      finish = resolve;
    });
    // A save moving the accession to A2's item only, still open.
    const saving = w.db.transaction(async (tx) => {
      await tx.execute(sql`
        UPDATE public.accessions
        SET definition = jsonb_set(definition, '{records}',
              ${JSON.stringify([{ recordId: onA2.id, label: "Invented" }])}::jsonb),
            version = version + 1
        WHERE organization_id = ${w.a}::uuid AND id = ${id}::uuid`);
      await held;
    });
    // A1's manager uploads meanwhile: it must not go through on the old row.
    const upload = send(`/api/accessions/${id}/files`, {
      as: "manager",
      method: "POST",
      body: pdf(),
    });
    await new Promise((r) => setTimeout(r, 400));
    finish();
    await saving;
    const r = await upload;
    expect(r.status).toBe(404);
    expect(
      await w.db.rows(sql`SELECT 1 FROM public.accession_files
        WHERE organization_id = ${w.a}::uuid AND accession_id = ${id}::uuid`),
    ).toEqual([]);
  });
});
