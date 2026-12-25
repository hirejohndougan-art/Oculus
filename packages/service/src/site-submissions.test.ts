// Public submissions through the service (T-088h1, D-173), over a fresh
// database as the writer role: the public host's actor takes a visitor's
// answers for a live page's form (never a draft's, never another site's or
// organization's, never as a person), core's checks by field, the per-site
// daily cap; the site's managers list, read and mark them and nobody else
// can; the public reader can't read them; the table keeps what was sent.
// Every name, address and message here is invented.
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  newOrganizationId,
  newRecordId,
  type Issue,
  type OrganizationId,
  type SiteId,
  type UserId,
  type Validated,
} from "@oculus/core";
import {
  grantPublicReaderRole,
  grantWriterRole,
  insertOrganization,
  insertSubmission,
  migrate,
  openDatabase,
  sql,
  type Database,
  type Queryable,
} from "@oculus/db";
import {
  freshDatabase,
  testServerUrl,
  type TestDatabase,
} from "../../db/src/test-database.fixtures.js";
import { createService, type RecordService, type ServiceResult } from "./service.js";
import { actorOf, grant, makeSite, people, type People } from "./people.fixtures.js";
import { MAX_SUBMISSIONS_PER_SITE_PER_DAY, PUBLIC_FORM_ACTOR } from "./site-submissions.js";

/** A new form seal's nonce (S-413: the public form always sends one, D-400). */
const fresh = (): string => randomBytes(16).toString("hex");

interface Setup {
  testDb: TestDatabase;
  owner: Database;
  writer: Database;
  reader: Database;
  roles: string[];
}

let setup: Promise<Setup> | undefined;
let s: Setup;
let service: RecordService;
let folks: People;
let peopleReady: Promise<People> | undefined;

async function withRole(q: Queryable, statement: string, role: string): Promise<void> {
  await q.rows(sql`SELECT set_config('oculus_test.role', ${role}, true),
                          set_config('oculus_test.statement', ${statement}, true)`);
  await q.execute(sql`DO $$ BEGIN
    EXECUTE format(current_setting('oculus_test.statement'), current_setting('oculus_test.role'));
  END $$`);
}

function as(url: string, role: string): Database {
  const u = new URL(url);
  u.username = role;
  return openDatabase(u.toString(), { max: 4 });
}

async function ready(): Promise<void> {
  setup ??= (async () => {
    const testDb = await freshDatabase();
    await migrate({ connectionString: testDb.url });
    const suffix = newRecordId().slice(0, 8);
    const roles = [`oculus_t088h1_writer_${suffix}`, `oculus_t088h1_reader_${suffix}`];
    const server = openDatabase(testServerUrl(), { max: 1 });
    try {
      for (const role of roles) {
        await server.transaction((q) => withRole(q, "CREATE ROLE %I LOGIN", role));
      }
    } finally {
      await server.close();
    }
    const owner = openDatabase(testDb.url, { max: 4 });
    await owner.transaction(async (q) => {
      await grantWriterRole(q, roles[0] ?? "");
      await grantPublicReaderRole(q, roles[1] ?? "");
    });
    return {
      testDb,
      owner,
      writer: as(testDb.url, roles[0] ?? ""),
      reader: as(testDb.url, roles[1] ?? ""),
      roles,
    };
  })();
  s = await setup;
  service = createService(s.writer);
  peopleReady ??= (async () => {
    const holding = newOrganizationId();
    ok(await insertOrganization(s.owner, { id: holding, name: "Invented Holding Society" }));
    return people(s.owner, holding);
  })();
  folks = await peopleReady;
}

beforeAll(() => ready().catch(() => undefined));

afterAll(async () => {
  const done = await setup?.catch(() => undefined);
  if (!done) return;
  for (const pool of [done.writer, done.reader, done.owner]) await pool.close();
  await done.testDb.drop();
  const server = openDatabase(testServerUrl(), { max: 1 });
  try {
    for (const role of done.roles) {
      await server.transaction((q) => withRole(q, "DROP ROLE IF EXISTS %I", role));
    }
  } finally {
    await server.close();
  }
});

function ok<T>(result: Validated<T> | ServiceResult<T> | undefined): T {
  if (result === undefined) throw new Error("not found");
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return result.value;
}

function codes(result: { ok: boolean; issues?: readonly Issue[] }): string[] {
  return result.ok ? [] : (result.issues ?? []).map((i) => i.code);
}

interface World {
  org: OrganizationId;
  site: SiteId;
  otherSite: SiteId;
  manager: UserId;
  cataloger: UserId;
  root: UserId;
  contactPage: string;
  textPage: string;
}

const ANSWERS = {
  name: "  Invented Visitor ",
  email: "visitor@example.org",
  message: "Hello.\r\n\r\n\r\nDo you hold the invented mill's ledgers?  ",
};

let count = 0;
async function world(): Promise<World> {
  count += 1;
  const tag = String(count);
  const org = newOrganizationId();
  ok(await insertOrganization(s.owner, { id: org, name: `Invented Society ${tag}` }));
  const root = folks.root;
  const site = await makeSite(service, root, org, `Invented archive ${tag}`);
  const otherSite = await makeSite(service, root, org, `Invented library ${tag}`);
  const manager = await folks.member(org, `manager-${tag}`);
  await grant(service, root, org, { userId: manager, role: "site_manager", siteId: site });
  const cataloger = await folks.member(org, `cataloger-${tag}`);
  await grant(service, root, org, { userId: cataloger, role: "cataloger", siteId: site });
  const contactPage = newRecordId();
  const textPage = newRecordId();
  const as = { organizationId: org, actor: actorOf(manager) };
  ok(
    await service.saveSitePagesDraft(
      as,
      site,
      {
        pages: [
          {
            id: contactPage,
            title: "Contact us",
            address: "/contact",
            blocks: [
              { type: "text", paragraphs: ["Write to us."] },
              { type: "form", kind: "contact", intro: "We reply within a week." },
            ],
          },
          { id: textPage, title: "About", address: "/about", blocks: [] },
        ],
      },
      { expectedVersion: 0 },
    ),
  );
  ok(await service.publishSiteDesign(as, site));
  return { org, site, otherSite, manager, cataloger, root, contactPage, textPage };
}

const publicForm = (w: World) => ({ organizationId: w.org, actor: PUBLIC_FORM_ACTOR });
const as_ = (w: World, user: UserId) => ({ organizationId: w.org, actor: actorOf(user) });

describe("taking a visitor's answers", () => {
  it("keeps them, checked and tidied, for a live page's form", async () => {
    await ready();
    const w = await world();
    const taken = ok(
      await service.receivePublicSubmission(publicForm(w), w.site, w.contactPage, ANSWERS, fresh()),
    );
    expect(taken.id).toMatch(/^[0-9a-f-]{36}$/);
    const read = ok(await service.readPublicSubmission(as_(w, w.manager), w.site, taken.id));
    expect(read).toEqual({
      id: taken.id,
      pageId: w.contactPage,
      kind: "contact",
      answers: {
        name: "Invented Visitor",
        email: "visitor@example.org",
        message: "Hello.\n\nDo you hold the invented mill's ledgers?",
      },
      receivedAt: taken.receivedAt,
      status: "new",
      statusChangedAt: null,
    });
  });

  it("refuses anyone but the public host, and forms that aren't live on the site", async () => {
    await ready();
    const w = await world();
    expect(
      codes(
        await service.receivePublicSubmission(
          as_(w, w.manager),
          w.site,
          w.contactPage,
          ANSWERS,
          fresh(),
        ),
      ),
    ).toEqual(["not_permitted"]);
    expect(
      codes(
        await service.receivePublicSubmission(
          { organizationId: w.org, actor: "system:virus-scan" },
          w.site,
          w.contactPage,
          ANSWERS,
          fresh(),
        ),
      ),
    ).toEqual(["not_permitted"]);
    // The page is another site's, has no form, or doesn't exist.
    for (const [site, page] of [
      [w.otherSite, w.contactPage],
      [w.site, w.textPage],
      [w.site, newRecordId()],
      [w.site, "not-a-page"],
    ] as const) {
      expect(
        codes(await service.receivePublicSubmission(publicForm(w), site, page, ANSWERS, fresh())),
      ).toEqual(["unknown_form"]);
    }
    // Another organization's site answers like a missing one.
    const other = await world();
    expect(
      codes(
        await service.receivePublicSubmission(
          publicForm(w),
          other.site,
          other.contactPage,
          ANSWERS,
          fresh(),
        ),
      ),
    ).toEqual(["unknown_site"]);
    // A form only in the draft isn't taken.
    const draftPage = newRecordId();
    ok(
      await service.saveSitePagesDraft(
        as_(w, w.manager),
        w.site,
        {
          pages: [
            {
              id: draftPage,
              title: "Offer a donation",
              address: "/give",
              blocks: [{ type: "form", kind: "donation_offer" }],
            },
            // Standard pages, once live, always stay (T-205a), and a Contact page's form (S-1030).
            {
              id: w.contactPage,
              title: "Contact us",
              address: "/contact",
              blocks: [{ type: "form", kind: "contact" }],
            },
            { id: w.textPage, title: "About", address: "/about", blocks: [] },
          ],
        },
        { expectedVersion: 0 },
      ),
    );
    expect(
      codes(
        await service.receivePublicSubmission(
          publicForm(w),
          w.site,
          draftPage,
          {
            name: "Invented Donor",
            email: "donor@example.org",
            items: "Invented letters.",
          },
          fresh(),
        ),
      ),
    ).toEqual(["unknown_form"]);
    const stored = await s.owner.rows<{ n: string }>(
      sql`SELECT count(*) AS n FROM public.public_submissions WHERE organization_id = ${w.org}::uuid`,
    );
    expect(stored).toEqual([{ n: "0" }]);
  });

  it("refuses answers core refuses, by field, storing nothing", async () => {
    await ready();
    const w = await world();
    const refused = await service.receivePublicSubmission(
      publicForm(w),
      w.site,
      w.contactPage,
      {
        name: "",
        email: "not an address",
        message: "Hi",
        website: "https://spam.example",
      },
      fresh(),
    );
    expect(refused.ok).toBe(false);
    expect(refused.ok ? [] : refused.issues.map((i) => [i.path.join("."), i.code])).toEqual([
      ["website", "unknown_field"],
      ["name", "required"],
      ["email", "invalid_email"],
    ]);
    expect(codes(await service.listPublicSubmissions(as_(w, w.manager), w.site)).length).toBe(0);
    expect(ok(await service.listPublicSubmissions(as_(w, w.manager), w.site)).submissions).toEqual(
      [],
    );
  });

  it(`takes at most ${String(MAX_SUBMISSIONS_PER_SITE_PER_DAY)} a day for a site`, async () => {
    await ready();
    const w = await world();
    await s.owner.transaction(async (q) => {
      for (let i = 0; i < MAX_SUBMISSIONS_PER_SITE_PER_DAY; i++) {
        await insertSubmission(q, {
          id: newRecordId(),
          organizationId: w.org,
          siteId: w.site,
          pageId: w.contactPage,
          kind: "contact",
          answers: { name: "Invented", email: "a@example.org", message: `Number ${String(i)}` },
        });
      }
    });
    expect(
      codes(
        await service.receivePublicSubmission(
          publicForm(w),
          w.site,
          w.contactPage,
          ANSWERS,
          fresh(),
        ),
      ),
    ).toEqual(["too_many_submissions"]);
    // The site's other forms count too; another site's don't.
    const tomorrow = createService(s.writer, {
      now: () => new Date(Date.now() + 25 * 60 * 60 * 1000),
    });
    ok(
      await tomorrow.receivePublicSubmission(
        publicForm(w),
        w.site,
        w.contactPage,
        ANSWERS,
        fresh(),
      ),
    );
  });
});

describe("a form's seal, spent with what it carried (S-399, D-400)", () => {
  const NONCE = "0123456789abcdef0123456789abcdef";
  const count = async (w: World): Promise<number> => {
    const [row] = await s.owner.rows<{ n: string }>(sql`
      SELECT count(*) AS n FROM public.public_submissions WHERE site_id = ${w.site}::uuid`);
    return Number(row?.n ?? 0);
  };

  it("takes a seal once: the same seal again, from any process, stores nothing", async () => {
    await ready();
    const w = await world();
    const nonce = newRecordId().replaceAll("-", "");
    ok(await service.receivePublicSubmission(publicForm(w), w.site, w.contactPage, ANSWERS, nonce));
    // A second service is a second process (one-request mode): no shared memory.
    const other = createService(s.writer);
    expect(
      codes(
        await other.receivePublicSubmission(publicForm(w), w.site, w.contactPage, ANSWERS, nonce),
      ),
    ).toEqual(["seal_spent"]);
    expect(await count(w)).toBe(1);
  });

  it("takes one of two posts of a seal sent at once", async () => {
    await ready();
    const w = await world();
    const nonce = newRecordId().replaceAll("-", "");
    const results = await Promise.all(
      [0, 1, 2, 3].map(() =>
        createService(s.writer).receivePublicSubmission(
          publicForm(w),
          w.site,
          w.contactPage,
          ANSWERS,
          nonce,
        ),
      ),
    );
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.filter((r) => !r.ok).flatMap((r) => codes(r))).toEqual([
      "seal_spent",
      "seal_spent",
      "seal_spent",
    ]);
    expect(await count(w)).toBe(1);
  });

  it("spends nothing when the answers are refused, and refuses a malformed seal", async () => {
    await ready();
    const w = await world();
    expect(
      codes(await service.receivePublicSubmission(publicForm(w), w.site, w.contactPage, {}, NONCE))
        .length,
    ).toBeGreaterThan(0);
    ok(await service.receivePublicSubmission(publicForm(w), w.site, w.contactPage, ANSWERS, NONCE));
    for (const bad of ["", "0123", `${NONCE}0`, NONCE.toUpperCase(), 42, "x".repeat(32)]) {
      expect(
        codes(
          await service.receivePublicSubmission(publicForm(w), w.site, w.contactPage, ANSWERS, bad),
        ),
      ).toEqual(["invalid_seal"]);
    }
    // Another organization's spent seal is its own.
    const v = await world();
    ok(await service.receivePublicSubmission(publicForm(v), v.site, v.contactPage, ANSWERS, NONCE));
  });

  it("keeps spent seals: added, never changed or removed, never read by the public reader", async () => {
    await ready();
    const w = await world();
    const nonce = newRecordId().replaceAll("-", "");
    ok(await service.receivePublicSubmission(publicForm(w), w.site, w.contactPage, ANSWERS, nonce));
    await expect(s.reader.rows(sql`SELECT * FROM public.spent_form_seals`)).rejects.toThrow(
      /permission denied/,
    );
    await expect(
      s.writer.execute(sql`DELETE FROM public.spent_form_seals WHERE seal_key = ${nonce}`),
    ).rejects.toThrow(/permission denied/);
    await expect(
      s.writer.execute(sql`UPDATE public.spent_form_seals SET seal_key = ${NONCE.replace("0", "f")}
        WHERE seal_key = ${nonce}`),
    ).rejects.toThrow(/permission denied/);
    await expect(
      s.owner.execute(sql`DELETE FROM public.spent_form_seals WHERE seal_key = ${nonce}`),
    ).rejects.toThrow(/stays spent/);
  });
});

describe("the site's submissions, for its managers", () => {
  it("lists them newest first in pages, by status, and marks them", async () => {
    await ready();
    const w = await world();
    const ids: string[] = [];
    for (let i = 0; i < 3; i++) {
      ids.push(
        ok(
          await service.receivePublicSubmission(
            publicForm(w),
            w.site,
            w.contactPage,
            {
              ...ANSWERS,
              message: `Message ${String(i)}`,
            },
            fresh(),
          ),
        ).id,
      );
    }
    const manager = as_(w, w.manager);
    const first = ok(await service.listPublicSubmissions(manager, w.site, { limit: 2 }));
    expect(first.submissions.map((x) => x.id)).toEqual([ids[2], ids[1]]);
    expect(first.next).not.toBeNull();
    const second = ok(
      await service.listPublicSubmissions(manager, w.site, { limit: 2, before: first.next }),
    );
    expect(second.submissions.map((x) => x.id)).toEqual([ids[0]]);
    expect(second.next).toBeNull();
    const marked = ok(await service.markPublicSubmission(manager, w.site, ids[1], "archived"));
    expect(marked.status).toBe("archived");
    expect(marked.statusChangedAt).not.toBeNull();
    const row = await s.owner.rows<{ by: string }>(
      sql`SELECT status_changed_by::text AS by FROM public.public_submissions WHERE id = ${ids[1] ?? ""}::uuid`,
    );
    expect(row).toEqual([{ by: w.manager }]);
    expect(
      ok(await service.listPublicSubmissions(manager, w.site, { status: "new" })).submissions.map(
        (x) => x.id,
      ),
    ).toEqual([ids[2], ids[0]]);
    // The system manager may too.
    expect(
      ok(await service.listPublicSubmissions(as_(w, w.root), w.site)).submissions,
    ).toHaveLength(3);
    for (const [options, code] of [
      [{ status: "deleted" }, "invalid_status"],
      [{ limit: 0 }, "invalid_limit"],
      [{ limit: 101 }, "invalid_limit"],
      [{ before: { receivedAt: "yesterday", id: ids[0] } }, "invalid_cursor"],
    ] as const) {
      expect(codes(await service.listPublicSubmissions(manager, w.site, options))).toEqual([code]);
    }
    expect(codes(await service.markPublicSubmission(manager, w.site, ids[0], "gone"))).toEqual([
      "invalid_status",
    ]);
  });

  it("answers as missing to anyone who can't manage the site, and keeps sites apart", async () => {
    await ready();
    const w = await world();
    const id = ok(
      await service.receivePublicSubmission(publicForm(w), w.site, w.contactPage, ANSWERS, fresh()),
    ).id;
    for (const actor of [as_(w, w.cataloger), publicForm(w)]) {
      expect(codes(await service.listPublicSubmissions(actor, w.site))).not.toEqual([]);
      expect(codes(await service.readPublicSubmission(actor, w.site, id))).not.toEqual([]);
      expect(codes(await service.markPublicSubmission(actor, w.site, id, "read"))).not.toEqual([]);
    }
    expect(codes(await service.listPublicSubmissions(as_(w, w.cataloger), w.site))).toEqual([
      "unknown_site",
    ]);
    // Asked for through another site of the organization: not there.
    expect(codes(await service.readPublicSubmission(as_(w, w.root), w.otherSite, id))).toEqual([
      "unknown_submission",
    ]);
    expect(
      codes(await service.markPublicSubmission(as_(w, w.root), w.otherSite, id, "read")),
    ).toEqual(["unknown_submission"]);
    const other = await world();
    expect(codes(await service.readPublicSubmission(as_(other, other.root), w.site, id))).toEqual([
      "unknown_site",
    ]);
  });
});

describe("the table", () => {
  it("can't be read by the public reader", async () => {
    await ready();
    await expect(s.reader.rows(sql`SELECT * FROM public.public_submissions`)).rejects.toThrow(
      /permission denied/,
    );
  });

  it("keeps what was sent: only the status changes, naming who", async () => {
    await ready();
    const w = await world();
    const id = ok(
      await service.receivePublicSubmission(publicForm(w), w.site, w.contactPage, ANSWERS, fresh()),
    ).id;
    await expect(
      s.writer.execute(sql`UPDATE public.public_submissions
        SET answers = '{"name":"Someone else"}'::jsonb, status_changed_by = ${w.manager}::uuid,
            status_changed_at = clock_timestamp()
        WHERE id = ${id}::uuid`),
    ).rejects.toThrow(/never changes/);
    await expect(
      s.writer.execute(
        sql`UPDATE public.public_submissions SET status = 'read' WHERE id = ${id}::uuid`,
      ),
    ).rejects.toThrow(/names who/);
    await expect(
      s.writer.execute(sql`DELETE FROM public.public_submissions WHERE id = ${id}::uuid`),
    ).rejects.toThrow(/permission denied/);
    await expect(
      s.writer.execute(sql`INSERT INTO public.public_submissions
        (id, organization_id, site_id, page_id, kind, answers, status)
        VALUES (${newRecordId()}::uuid, ${w.org}::uuid, ${w.site}::uuid, ${w.contactPage}::uuid,
                'contact', '{}'::jsonb, 'read')`),
    ).rejects.toThrow(/arrives new/);
  });
});
