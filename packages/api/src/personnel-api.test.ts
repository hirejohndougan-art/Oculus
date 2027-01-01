// The people a site names in public (T-201, D-730) from the staff API to the
// public host: marking someone lists them at once with their name and group
// alone; each other field shows only once it is turned on, and nothing else
// of an account ever does; hiding or unmarking takes them off at once; a
// person keeps their own profile and no one else's; marking gives no access;
// groups, order and the change log. Everyone here is invented.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { newRecordId, newSiteId } from "@oculus/core";
import { PROFILE_FIELDS, type PersonnelProfile } from "@oculus/core/personnel";
import {
  grantPublicReaderRole,
  insertSiteMedia,
  openDatabase,
  sql,
  type Database,
  type Queryable,
} from "@oculus/db";
import type { SitePersonnelView, PersonnelProfileView } from "@oculus/service";
import type { FastifyInstance } from "fastify";
import { testServerUrl } from "../../db/src/test-database.fixtures.js";
import { FAKE_TEST_SECRET_KEY } from "../../db/src/second-factor.fixtures.js";
import { loadAdminFiles } from "./admin-files.js";
import { buildAdminServer } from "./admin-server.js";
import { actorOf, ok } from "./staff-api.fixtures.js";
import { codesOf, makeStaffCaller, type StaffCaller } from "./staff-caller.fixtures.js";

const ADMIN = "http://localhost";
const PUBLIC = "http://127.0.0.1";
type J = SitePersonnelView & PersonnelProfileView & { profiles: PersonnelProfileView[] };

let c: StaffCaller<J>;
let reader: Database;
let readerRole: string;
let site: FastifyInstance;
let dir: string;

async function withRole(q: Queryable, statement: string, role: string): Promise<void> {
  await q.rows(sql`SELECT set_config('oculus_test.role', ${role}, true),
                          set_config('oculus_test.statement', ${statement}, true)`);
  await q.execute(sql`DO $$ BEGIN
    EXECUTE format(current_setting('oculus_test.statement'), current_setting('oculus_test.role'));
  END $$`);
}

beforeAll(async () => {
  c = await makeStaffCaller<J>();
  readerRole = `oculus_t201_reader_${newSiteId().slice(0, 8)}`;
  const server = openDatabase(testServerUrl(), { max: 1 });
  try {
    await server.transaction((q) => withRole(q, "CREATE ROLE %I LOGIN", readerRole));
  } finally {
    await server.close();
  }
  await c.w.db.transaction((q) => grantPublicReaderRole(q, readerRole));
  const url = new URL(c.w.testDb.url);
  url.username = readerRole;
  reader = openDatabase(url.toString(), { max: 2 });
  dir = mkdtempSync(join(tmpdir(), "oculus-t201-"));
  writeFileSync(join(dir, "index.html"), "<!doctype html><title>Oculus admin</title>");
  mkdirSync(join(dir, "assets"));
  mkdirSync(join(dir, "files"));
  site = await buildAdminServer({
    db: c.w.db,
    publicDb: reader,
    env: {
      NODE_ENV: "development",
      OCULUS_ORIGINS: `${ADMIN},${PUBLIC}`,
      OCULUS_ADMIN_ORIGIN: ADMIN,
      OCULUS_SECRET_KEY: FAKE_TEST_SECRET_KEY,
      OCULUS_PUBLIC_SITES: `${PUBLIC}=${c.w.a1}`,
      OCULUS_PUBLIC_LOOK_CACHE_MS: "0",
      OCULUS_FILES_DIR: join(dir, "files"),
    },
    adminFiles: loadAdminFiles(dir),
    log: () => undefined,
  });
}, 120_000);

afterAll(async () => {
  await site.close();
  await reader.close();
  rmSync(dir, { recursive: true, force: true });
  await c.close();
  const server = openDatabase(testServerUrl(), { max: 1 });
  try {
    await server.transaction((q) => withRole(q, "DROP ROLE IF EXISTS %I", readerRole));
  } finally {
    await server.close();
  }
});

const get = (url: string) =>
  site.inject({ method: "GET", url, headers: { host: "127.0.0.1", accept: "text/html" } });
const base = () => `/api/sites/${c.w.a1}/personnel`;
const list = async () => (await c.call("GET", base(), "manager")).json;

/** A call with `If-Match`, which the shared caller doesn't send. */
async function change(
  method: "PUT" | "DELETE",
  path: string,
  as: "manager" | "reader" | "cataloger" | "other",
  version: number,
  body?: unknown,
) {
  return c.call(method, path, as, body, { "if-match": `"v${String(version)}"` });
}

const SECRETS = {
  title: "Keeper-of-invented-maps",
  biography: ["Invented-biography-words."],
  expertise: ["Invented-expertise"],
  since: 1987,
  until: 1999,
  email: "public-contact@example.org",
  phone: "555-0123",
  website: "https://example.org/invented-website",
};

describe("someone marked", () => {
  it("is listed by name and group alone, and nothing of their account", async () => {
    // Nobody yet: no page.
    expect((await get("/profiles")).statusCode).toBe(404);
    const made = await c.call("POST", base(), "manager", {
      type: "volunteer",
      userId: c.w.reader,
      profile: { name: "Rita <Invented>", ...SECRETS },
    });
    expect(made.status).toBe(201);
    expect(made.json).toMatchObject({ slug: "rita-invented", listed: true, version: 1 });
    expect(made.json.profile.show).toEqual([]);

    const all = await get("/profiles");
    expect(all.statusCode).toBe(200);
    expect(all.body).toContain('<a href="/profiles/rita-invented">Rita &lt;Invented&gt;</a>');
    expect(all.body).toContain("<h2>Volunteers</h2>");
    const page = await get("/profiles/rita-invented");
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain("<h1>Rita &lt;Invented&gt;</h1>");

    const [account] = await c.w.db.rows<{ email: string; display_name: string }>(
      sql`SELECT email, display_name FROM public.users WHERE id = ${c.w.reader}::uuid`,
    );
    const never = [
      account?.email ?? "none",
      c.w.reader,
      made.json.id,
      ...Object.values(SECRETS).flat().map(String),
    ];
    // Less the drawings: which one is shown changes with the day, and a
    // number in one (50.1999…) isn't the year.
    for (const whole of [all.body, page.body]) {
      const body = whole.replace(/<svg\b[\s\S]*?<\/svg>/g, "");
      for (const text of never) expect([text, body.includes(text)]).toEqual([text, false]);
    }
    // Nor from the database: the reader's one function gives only these.
    const [row] = await reader.rows<{ found: { people: unknown[] } }>(
      sql`SELECT public.public_site_personnel(${c.w.a}::uuid, ${c.w.a1}::uuid) AS found`,
    );
    expect(row?.found.people).toEqual([
      { slug: "rita-invented", type: "volunteer", name: "Rita <Invented>" },
    ]);
    await expect(
      reader.rows(sql`SELECT details FROM public.personnel_profiles`),
    ).rejects.toMatchObject({ code: "42501" });
  });

  it("shows each field only once it is turned on, one at a time", async () => {
    const photo = newRecordId();
    await insertSiteMedia(c.w.db, {
      organizationId: c.w.a,
      siteId: c.w.a1,
      id: photo,
      sha256: "a".repeat(64),
      size: 100,
      mediaType: "image/jpeg",
      width: 40,
      height: 30,
      description: "Rita at an invented desk",
      setBy: actorOf(c.w.root),
    });
    const words: Record<(typeof PROFILE_FIELDS)[number], string[]> = {
      title: [SECRETS.title],
      photo: [`/site/media/${photo}`, "Rita at an invented desk"],
      biography: SECRETS.biography,
      expertise: SECRETS.expertise,
      years: ["1987–1999"],
      email: [`mailto:${SECRETS.email}`],
      phone: [SECRETS.phone],
      website: [SECRETS.website],
    };
    for (const field of PROFILE_FIELDS) {
      const now = (await list()).people[0];
      if (now === undefined) throw new Error("nobody");
      const saved = await change("PUT", `${base()}/${now.id}`, "manager", now.version, {
        type: "volunteer",
        profile: { ...now.profile, photoMediaId: photo, show: [field] },
      });
      expect(saved.status).toBe(200);
      // The account stays linked when a change says nothing of it.
      expect(saved.json.userId).toBe(c.w.reader);
      const { body } = await get("/profiles/rita-invented");
      for (const [other, texts] of Object.entries(words)) {
        for (const text of texts) {
          expect([field, text, body.includes(text)]).toEqual([field, text, other === field]);
        }
      }
    }
    // An image that isn't this site's is refused.
    const now = (await list()).people[0];
    const wrong = await change("PUT", `${base()}/${now?.id ?? ""}`, "manager", now?.version ?? 0, {
      type: "volunteer",
      profile: { ...now?.profile, photoMediaId: newRecordId(), show: [] },
    });
    expect(codesOf(wrong)).toEqual(["unknown_photo"]);
  });

  it("gives no access, and takes none to be listed", async () => {
    // Rita reads only, marked or not.
    expect((await c.call("GET", base(), "reader")).status).toBe(404);
    const grants = await c.w.db.rows(
      sql`SELECT role FROM public.role_assignments WHERE user_id = ${c.w.reader}::uuid`,
    );
    expect(grants).toEqual([{ role: "read_only" }]);
    // Someone with no account.
    const past = await c.call("POST", base(), "manager", {
      type: "archivist",
      profile: { name: "Past Invented" },
    });
    expect(past.json).toMatchObject({ userId: null, userName: null, slug: "past-invented" });
  });
});

describe("who may change it", () => {
  it("is a site's managers, on their own site", async () => {
    const body = { type: "staff", profile: { name: "Nobody" } };
    for (const who of ["cataloger", "reader", "donor", "other", "stranger"] as const) {
      expect([who, (await c.call("POST", base(), who, body)).status]).toEqual([who, 404]);
    }
    expect((await c.call("GET", `/api/sites/${c.w.a2}/personnel`, "manager")).status).toBe(404);
    // An account the manager can't see, or that has a profile here, can't be linked.
    const link = async (userId: string) =>
      codesOf(await c.call("POST", base(), "manager", { ...body, userId }));
    expect(await link(c.w.stranger)).toEqual(["unknown_person"]);
    expect(await link(c.w.other)).toEqual(["unknown_person"]);
    expect(await link(c.w.reader)).toEqual(["already_marked"]);
    expect(codesOf(await c.call("POST", base(), "manager", { ...body, type: "wizard" }))).toEqual([
      "unknown_type",
    ]);
  });

  it("is also the person themselves, for their own words and what shows", async () => {
    const mine = async () => (await c.call("GET", "/api/me/profiles", "reader")).json.profiles;
    const own = (await mine())[0];
    if (own === undefined) throw new Error("no profile");
    expect(own).toMatchObject({ siteId: c.w.a1, typeName: "Volunteer", listed: true });
    expect((await c.call("GET", "/api/me/profiles", "cataloger")).json.profiles).toEqual([]);
    const at = `/api/me/profiles/${c.w.a1}`;
    const profile: PersonnelProfile = {
      ...own.profile,
      name: "Rita Renamed",
      show: ["title"],
    };
    // Someone with no profile here: like a missing one.
    expect((await change("PUT", at, "cataloger", 1, { listed: true, profile })).status).toBe(404);
    // Never their group or whose account it is.
    expect(
      (await change("PUT", at, "reader", own.version, { type: "archivist", profile })).status,
    ).toBe(422);
    expect(
      codesOf(
        await change("PUT", at, "reader", own.version, {
          profile: { ...profile, photoMediaId: newRecordId(), show: [] },
        }),
      ),
    ).toEqual(["unknown_photo"]);
    const saved = await change("PUT", at, "reader", own.version, { listed: true, profile });
    expect(saved.json).toMatchObject({ slug: "rita-renamed", type: "volunteer" });
    // The old name is gone with its address.
    expect((await get("/profiles/rita-invented")).statusCode).toBe(404);
    expect((await get("/profiles/rita-renamed")).body).toContain(SECRETS.title);
    // From an old version: refused.
    expect((await change("PUT", at, "reader", own.version, { profile })).status).toBe(412);

    // Hiding it takes it off at once; showing it again is a manager's.
    const now = saved.json.version;
    const hidden = await change("PUT", at, "reader", now, { listed: false, profile });
    expect(hidden.status).toBe(200);
    expect((await get("/profiles/rita-renamed")).statusCode).toBe(404);
    expect((await get("/profiles")).body).not.toContain("Rita");
    expect(codesOf(await change("PUT", at, "reader", now + 1, { listed: true, profile }))).toEqual([
      "manager_only",
    ]);
    const again = await change("PUT", `${base()}/${own.id}`, "manager", now + 1, {
      type: "volunteer",
      listed: true,
      profile,
    });
    expect(again.status).toBe(200);
    expect((await get("/profiles/rita-renamed")).statusCode).toBe(200);
  });
});

describe("groups, order and pages", () => {
  it("shows people under the site's own groups, in the site's order", async () => {
    await c.call("POST", base(), "manager", { type: "volunteer", profile: { name: "Vic" } });
    const view = await list();
    const types = [
      { name: "Oral historian", plural: "Oral historians" },
      { key: "volunteer", name: "Helper", plural: "Our helpers" },
      { key: "archivist", name: "Archivist", plural: "Archivists" },
    ];
    const put = (list: unknown, expectedVersion: number) =>
      c.call("PUT", `${base()}-types`, "manager", { types: list, expectedVersion });
    expect(codesOf(await put(types.slice(0, 2), view.typesVersion))).toEqual(["type_in_use"]);
    const saved = await put(types, view.typesVersion);
    expect(saved.json).toMatchObject({ typesVersion: 1 });
    expect(saved.json.types[0]?.key).toBe("oral-historian");
    expect((await put(types, 0)).status).toBe(412);

    const ids = saved.json.people.map((p) => p.id);
    const names = async () =>
      [...(await get("/profiles")).body.matchAll(/<a href="\/profiles\/([^"]+)">/g)].map(
        (m) => m[1],
      );
    expect(await names()).toEqual(["rita-renamed", "vic", "past-invented"]);
    expect(
      codesOf(await c.call("PUT", `${base()}-order`, "manager", { profileIds: ids.slice(1) })),
    ).toEqual(["invalid_order"]);
    const ordered = await c.call("PUT", `${base()}-order`, "manager", {
      profileIds: [...ids].reverse(),
    });
    expect(ordered.status).toBe(200);
    expect(await names()).toEqual(["vic", "rita-renamed", "past-invented"]);
  });

  it("draws the block on a page, every group or one, and nothing for a group with nobody", async () => {
    const as = { organizationId: c.w.a, actor: actorOf(c.w.root) };
    const page = (address: string, blocks: unknown[]) => ({
      id: newRecordId(),
      title: `Invented page at ${address}`,
      address,
      blocks,
    });
    ok(
      await c.service.saveSitePagesDraft(
        as,
        c.w.a1,
        {
          pages: [
            page("/archivists", [{ type: "personnel" }]),
            page("/helpers", [{ type: "personnel", heading: "Thank you", group: "Our helpers" }]),
            page("/nobody", [{ type: "personnel", group: "oral-historian" }]),
          ],
        },
        { expectedVersion: 0 },
      ),
    );
    ok(await c.service.publishSiteDesign(as, c.w.a1));
    const everyone = (await get("/archivists")).body;
    expect(everyone).toContain("<h2>Our helpers</h2>");
    expect(everyone).toContain('<a href="/profiles/past-invented">Past Invented</a>');
    const helpers = (await get("/helpers")).body;
    expect(helpers).toContain("<h2>Thank you</h2>");
    expect(helpers).toContain("/profiles/vic");
    expect(helpers).not.toContain("past-invented");
    const nobody = await get("/nobody");
    expect(nobody.statusCode).toBe(200);
    expect(nobody.body).not.toContain('class="page-people"');
  });

  it("takes someone unmarked off at once, and logs every change by name", async () => {
    const vic = (await list()).people.find((p) => p.slug === "vic");
    if (vic === undefined) throw new Error("no Vic");
    expect((await change("DELETE", `${base()}/${vic.id}`, "manager", 9)).status).toBe(412);
    expect((await change("DELETE", `${base()}/${newRecordId()}`, "manager", 1)).status).toBe(404);
    expect((await change("DELETE", `${base()}/${vic.id}`, "manager", vic.version)).status).toBe(
      200,
    );
    expect((await get("/profiles/vic")).statusCode).toBe(404);
    expect((await get("/helpers")).body).not.toContain("Vic");

    const as = { organizationId: c.w.a, actor: actorOf(c.w.root) };
    const seen: string[] = [];
    // One line a page: every kind of line is a place the log can go on from.
    let after: string | undefined;
    for (;;) {
      const page = ok(
        await c.service.auditTrail(as, { limit: 1, ...(after === undefined ? {} : { after }) }),
      );
      for (const e of page.entries) {
        if (e.type === "personnel") seen.push(`${e.action} ${e.name}`.trim());
      }
      if (page.next === null) break;
      after = page.next;
    }
    expect(seen.reverse()).toEqual([
      "marked Rita <Invented>",
      ...PROFILE_FIELDS.map(() => "changed Rita <Invented>"),
      "marked Past Invented",
      "changed Rita Renamed",
      "unlisted Rita Renamed",
      "listed Rita Renamed",
      "marked Vic",
      "groups",
      "order",
      "unmarked Vic",
    ]);
  });
});
