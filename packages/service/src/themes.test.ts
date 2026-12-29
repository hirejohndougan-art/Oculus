// Themes and each site's theme settings through the service (T-079a,
// D-135, on D-132), over a fresh database as the writer role: who may
// install, list, choose and adjust; core's checks on every save; the
// contrast check on what a site will draw with (refused below the line,
// warned close to it); and an update of a theme that would break a site's
// contrast refused. Every name here is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  newOrganizationId,
  newRecordId,
  newSiteId,
  type Issue,
  type OrganizationId,
  type SiteId,
  type UserId,
  type Validated,
} from "@oculus/core";
import { PAGE_PARTS } from "@oculus/core/page-part-list";
import { validateSitePages } from "@oculus/core/site-checks";
import {
  grantPublicReaderRole,
  grantWriterRole,
  insertOrganization,
  insertSiteLogo,
  insertTemplateVersion,
  migrate,
  openDatabase,
  readAuditTrail,
  sql,
  type Database,
  type Queryable,
} from "@oculus/db";
import { insertPageRevisions } from "@oculus/db/on-demand";
import {
  freshDatabase,
  testServerUrl,
  type TestDatabase,
} from "../../db/src/test-database.fixtures.js";
import { createService, type RecordService, type ServiceResult } from "./service.js";
import { designDraftTag, type SiteThemeUnreadable, type SiteThemeView } from "./themes.js";
import { actorOf, grant, makeSite, people, type People } from "./people.fixtures.js";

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
    const roles = [`oculus_t079a_writer_${suffix}`, `oculus_t079a_reader_${suffix}`];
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

// Warm the setup before the first test, under the suite's longer hook limit
// (U-008). A failure stays in `setup`, so with no database each test still
// fails on its own when it calls ready().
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

const COLORS = {
  page: "#e5e9ef",
  surface: "#ffffff",
  text: "#3a3a3a",
  heading: "#111111",
  muted: "#4a5056",
  accent: "#f0792d",
  onAccent: "#1a1a1a",
  highlight: "#8a4310",
  link: "#1d4f73",
  border: "#d7dce2",
  inputBorder: "#767f88",
  inputBackground: "#ffffff",
  headerBackground: "#3c3c3c",
  headerText: "#ffffff",
  headerTitle: "#ffffff",
  footerBackground: "#3c3c3c",
  footerText: "#c9cdd1",
  placeholderBackground: "#c9d0d8",
  placeholderText: "#3c434b",
};

/** A whole, valid theme file's JSON (D-132). */
function themeFile(key: string, colors: Partial<typeof COLORS> = {}, version = "1.0.0") {
  return {
    format: "oculus-theme",
    formatVersion: 1,
    key,
    name: "Invented Reading Room",
    version,
    license: "MIT",
    colors: { ...COLORS, ...colors },
    fonts: { heading: "roboto", body: "open-sans", mono: "system-mono" },
    text: { baseSize: 16, headingWeight: 700, headingCase: "none", navigationCase: "none" },
    shape: { corner: 6, borderWidth: 1, shadow: "none", spacing: "regular" },
    header: { style: "bar", rule: "none" },
    footer: { rule: "none" },
    layouts: {
      item: "side",
      collection: "list",
      findingAid: "tree",
      search: "list",
      entity: "side",
      notFound: "standard",
      restricted: "standard",
      password: "standard",
    },
  };
}

interface World {
  org: OrganizationId;
  site: SiteId;
  otherSite: SiteId;
  manager: UserId;
  cataloger: UserId;
  root: UserId;
}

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
  return { org, site, otherSite, manager, cataloger, root };
}

const as_ = (w: World, user: UserId) => ({ organizationId: w.org, actor: actorOf(user) });
let keys = 0;
const freshKey = () => {
  keys += 1;
  return `invented-theme-${String(keys)}`;
};

describe("installing themes (system managers only)", () => {
  it("installs a checked theme, then a new version of it, and refuses everyone else", async () => {
    await ready();
    const w = await world();
    const key = freshKey();
    for (const user of [w.manager, w.cataloger]) {
      expect(
        codes(await service.installTheme(as_(w, user), themeFile(key), { expectedRevision: 0 })),
      ).toEqual(["not_permitted"]);
    }
    const first = ok(
      await service.installTheme(as_(w, w.root), themeFile(key), { expectedRevision: 0 }),
    );
    expect(first.revision).toBe(1);
    expect(first.theme.key).toBe(key);
    // The same key again as a new theme: a conflict, not a silent replace.
    expect(
      codes(await service.installTheme(as_(w, w.root), themeFile(key), { expectedRevision: 0 })),
    ).toEqual(["version_conflict"]);
    const second = ok(
      await service.installTheme(as_(w, w.root), themeFile(key, {}, "1.1.0"), {
        expectedRevision: 1,
      }),
    );
    expect(second.revision).toBe(2);
    expect(
      codes(await service.installTheme(as_(w, w.root), themeFile(key), { expectedRevision: 1 })),
    ).toEqual(["version_conflict"]);
    expect(
      codes(
        await service.installTheme(as_(w, w.root), themeFile(freshKey()), {
          expectedRevision: 3,
        }),
      ),
    ).toEqual(["unknown_theme"]);
    expect(
      codes(await service.installTheme(as_(w, w.root), themeFile(key), { expectedRevision: -1 })),
    ).toEqual(["invalid_version"]);
  });

  it("refuses a theme core refuses, and stores nothing", async () => {
    await ready();
    const w = await world();
    const key = freshKey();
    const bad = { ...themeFile(key), css: "body { background: url(https://x.example/) }" };
    expect(codes(await service.installTheme(as_(w, w.root), bad, { expectedRevision: 0 }))).toEqual(
      ["unknown_key"],
    );
    expect(
      codes(
        await service.installTheme(as_(w, w.root), themeFile(key, { link: "#7fa6c4" }), {
          expectedRevision: 0,
        }),
      ),
    ).toEqual(["low_contrast", "low_contrast"]);
    const [row] = await s.owner.rows<{ n: number }>(
      sql`SELECT count(*)::int AS n FROM public.themes WHERE key = ${key}`,
    );
    expect(row?.n).toBe(0);
  });

  it("lists the installed themes for system managers and site managers only", async () => {
    await ready();
    const w = await world();
    const key = freshKey();
    ok(await service.installTheme(as_(w, w.root), themeFile(key), { expectedRevision: 0 }));
    const listed = ok(await service.listThemes(as_(w, w.manager)));
    expect(listed.map((t) => t.theme.key)).toContain(key);
    expect(ok(await service.listThemes(as_(w, w.root))).length).toBe(listed.length);
    expect(codes(await service.listThemes(as_(w, w.cataloger)))).toEqual(["not_permitted"]);
  });
});

describe("a site's theme settings", () => {
  it("are chosen and adjusted by the site's manager, kept apart from the theme", async () => {
    await ready();
    const w = await world();
    const key = freshKey();
    ok(await service.installTheme(as_(w, w.root), themeFile(key), { expectedRevision: 0 }));
    expect(ok(await service.readSiteTheme(as_(w, w.manager), w.site))).toBeNull();
    const saved = ok(
      await service.saveSiteTheme(
        as_(w, w.manager),
        w.site,
        { themeKey: key, adjustments: { colors: { link: "#0b3d5c" }, fonts: { body: "roboto" } } },
        { expectedVersion: 0 },
      ),
    );
    expect(saved.version).toBe(1);
    expect(saved.effective.colors.link).toBe("#0b3d5c");
    expect(saved.effective.colors.text).toBe(COLORS.text);
    expect(saved.effective.fonts).toEqual({
      heading: "roboto",
      body: "roboto",
      mono: "system-mono",
    });
    expect(ok(await service.readSiteTheme(as_(w, w.manager), w.site))).toEqual(saved);
    // A new version of the theme keeps the site's own changes (D-025).
    ok(
      await service.installTheme(as_(w, w.root), themeFile(key, { text: "#222222" }, "1.1.0"), {
        expectedRevision: 1,
      }),
    );
    const after = ok(
      await service.readSiteTheme(as_(w, w.manager), w.site),
    ) as SiteThemeView | null;
    expect(after?.effective.colors.link).toBe("#0b3d5c");
    expect(after?.effective.colors.text).toBe("#222222");
    // The next change starts from the version read.
    expect(
      codes(
        await service.saveSiteTheme(
          as_(w, w.manager),
          w.site,
          { themeKey: key, adjustments: {} },
          { expectedVersion: 0 },
        ),
      ),
    ).toEqual(["version_conflict"]);
    expect(
      ok(
        await service.saveSiteTheme(
          as_(w, w.manager),
          w.site,
          { themeKey: key, adjustments: {} },
          { expectedVersion: 1 },
        ),
      ).version,
    ).toBe(2);
  });

  it("refuse colours too low in contrast and warn about ones close to the line", async () => {
    await ready();
    const w = await world();
    const key = freshKey();
    ok(await service.installTheme(as_(w, w.root), themeFile(key), { expectedRevision: 0 }));
    const low = await service.saveSiteTheme(
      as_(w, w.manager),
      w.site,
      { themeKey: key, adjustments: { colors: { text: "#9a9a9a" } } },
      { expectedVersion: 0 },
    );
    expect(codes(low)).toEqual(["low_contrast", "low_contrast", "low_contrast"]);
    if (low.ok) throw new Error("saved");
    expect(low.issues[0]?.path).toEqual(["adjustments", "colors", "text"]);
    expect(low.issues[0]?.message).toMatch(
      /"text" on "page" has a contrast of \d\.\d\d:1; it needs at least 4\.5:1/,
    );
    expect(ok(await service.readSiteTheme(as_(w, w.manager), w.site))).toBeNull();
    // #6b6b6b on white is 5.33:1 (passes, no warning); on #e5e9ef, 4.5 to 5: a warning.
    const close = ok(
      await service.saveSiteTheme(
        as_(w, w.manager),
        w.site,
        { themeKey: key, adjustments: { colors: { muted: "#686868" } } },
        { expectedVersion: 0 },
      ),
    );
    expect(close.warnings.map((f) => [f.foreground, f.background])).toContainEqual([
      "muted",
      "page",
    ]);
  });

  it("answer as missing for another site, another organization's site, or someone who can't manage it", async () => {
    await ready();
    const w = await world();
    const other = await world();
    const key = freshKey();
    ok(await service.installTheme(as_(w, w.root), themeFile(key), { expectedRevision: 0 }));
    const settings = { themeKey: key, adjustments: {} };
    for (const [user, site] of [
      [w.manager, w.otherSite],
      [w.manager, other.site],
      [w.manager, newSiteId()],
      [w.manager, "not-a-site"],
      [w.cataloger, w.site],
    ] as const) {
      expect(codes(await service.readSiteTheme(as_(w, user), site))).toEqual(["unknown_site"]);
      expect(
        codes(await service.saveSiteTheme(as_(w, user), site, settings, { expectedVersion: 0 })),
      ).toEqual(["unknown_site"]);
    }
    // A system manager manages every site.
    expect(
      ok(await service.saveSiteTheme(as_(w, w.root), w.otherSite, settings, { expectedVersion: 0 }))
        .version,
    ).toBe(1);
  });

  it("refuse a theme that isn't installed and adjustments core refuses", async () => {
    await ready();
    const w = await world();
    const key = freshKey();
    ok(await service.installTheme(as_(w, w.root), themeFile(key), { expectedRevision: 0 }));
    const save = (settings: unknown) =>
      service.saveSiteTheme(as_(w, w.manager), w.site, settings, { expectedVersion: 0 });
    expect(codes(await save({ themeKey: "not-installed", adjustments: {} }))).toEqual([
      "unknown_theme",
    ]);
    expect(codes(await save({ themeKey: key, adjustments: { colors: { link: "blue" } } }))).toEqual(
      ["invalid_color"],
    );
    expect(codes(await save({ themeKey: key, adjustments: { logo: "x.png" } }))).toEqual([
      "unknown_key",
    ]);
    expect(codes(await save({ themeKey: key, adjustments: {}, css: "x" }))).toEqual([
      "invalid_request",
    ]);
  });
});

describe("a new version of a theme", () => {
  it("is refused while it would leave a site using it too low in contrast, and nothing changes", async () => {
    await ready();
    const w = await world();
    const key = freshKey();
    ok(await service.installTheme(as_(w, w.root), themeFile(key), { expectedRevision: 0 }));
    // The site made its pages dark, keeping the theme's input border (#767f88).
    ok(
      await service.saveSiteTheme(
        as_(w, w.manager),
        w.site,
        {
          themeKey: key,
          adjustments: {
            colors: {
              page: "#1a1a1a",
              surface: "#1a1a1a",
              inputBackground: "#1a1a1a",
              text: "#f0f0f0",
              heading: "#ffffff",
              muted: "#cccccc",
              link: "#9fd0ff",
              highlight: "#ffc078",
            },
          },
        },
        { expectedVersion: 0 },
      ),
    );
    // A darker input border passes on the theme's own white, but not on the site's dark pages.
    const breaking = await service.installTheme(
      as_(w, w.root),
      themeFile(key, { inputBorder: "#3a3a3a" }, "2.0.0"),
      { expectedRevision: 1 },
    );
    expect(codes(breaking)).toEqual(["sites_would_fail"]);
    if (breaking.ok) throw new Error("installed");
    expect(breaking.issues[0]?.message).toContain(w.site);
    const [row] = await s.owner.rows<{ revision: number; version: string }>(
      sql`SELECT revision, theme ->> 'version' AS version FROM public.themes WHERE key = ${key}`,
    );
    expect(row).toEqual({ revision: 1, version: "1.0.0" });
    // A version that keeps every site readable goes in.
    expect(
      ok(
        await service.installTheme(
          as_(w, w.root),
          themeFile(key, { inputBorder: "#6b737c" }, "2.0.0"),
          { expectedRevision: 1 },
        ),
      ).revision,
    ).toBe(2);
  });
});

describe("the tables", () => {
  it("count every change as the next revision or version, even by direct SQL", async () => {
    await ready();
    const w = await world();
    const key = freshKey();
    ok(await service.installTheme(as_(w, w.root), themeFile(key), { expectedRevision: 0 }));
    ok(
      await service.saveSiteTheme(
        as_(w, w.manager),
        w.site,
        { themeKey: key, adjustments: {} },
        { expectedVersion: 0 },
      ),
    );
    await expect(
      s.writer.execute(sql`UPDATE public.themes SET revision = 7 WHERE key = ${key}`),
    ).rejects.toMatchObject({ code: "23000" });
    await expect(
      s.writer.execute(sql`UPDATE public.site_themes SET version = 1 WHERE theme_key = ${key}`),
    ).rejects.toMatchObject({ code: "23000" });
    await expect(
      s.writer.execute(sql`UPDATE public.themes SET key = 'renamed' WHERE key = ${key}`),
    ).rejects.toMatchObject({ code: "23000" });
    // The writer can't delete a theme or a site's settings, and the public reader reads neither.
    await expect(
      s.writer.execute(sql`DELETE FROM public.site_themes WHERE theme_key = ${key}`),
    ).rejects.toMatchObject({ code: "42501" });
    await expect(s.reader.rows(sql`SELECT * FROM public.themes`)).rejects.toMatchObject({
      code: "42501",
    });
    await expect(s.reader.rows(sql`SELECT * FROM public.site_themes`)).rejects.toMatchObject({
      code: "42501",
    });
  });
});

describe("review fixes (T-079a, Stage 2, W9)", () => {
  it("show stored adjustments core no longer accepts as none, with the version to save from", async () => {
    await ready();
    const w = await world();
    const key = freshKey();
    ok(await service.installTheme(as_(w, w.root), themeFile(key), { expectedRevision: 0 }));
    ok(
      await service.saveSiteTheme(
        as_(w, w.manager),
        w.site,
        { themeKey: key, adjustments: { colors: { link: "#0b3d5c" } } },
        { expectedVersion: 0 },
      ),
    );
    // Adjustments a later, stricter check refuses (written past the service).
    await s.owner.execute(sql`
      UPDATE public.site_themes SET adjustments = '{"css":"x"}'::jsonb, version = version + 1
      WHERE site_id = ${w.site}::uuid`);
    const read = ok(await service.readSiteTheme(as_(w, w.manager), w.site)) as SiteThemeView | null;
    expect(read?.unreadableAdjustments).toBe(true);
    expect(read?.adjustments).toEqual({});
    expect(read?.version).toBe(2);
    // A new version of the theme isn't blocked by them.
    ok(
      await service.installTheme(as_(w, w.root), themeFile(key, {}, "1.1.0"), {
        expectedRevision: 1,
      }),
    );
    // And the next save replaces them.
    const saved = ok(
      await service.saveSiteTheme(
        as_(w, w.manager),
        w.site,
        { themeKey: key, adjustments: {} },
        { expectedVersion: 2 },
      ),
    );
    expect(saved.version).toBe(3);
    expect(
      (ok(await service.readSiteTheme(as_(w, w.manager), w.site)) as SiteThemeView | null)
        ?.unreadableAdjustments,
    ).toBe(undefined);
  });

  it("answers a site whose stored theme can't be read with its version, so another theme can be chosen (T-084a2b2)", async () => {
    await ready();
    const w = await world();
    const key = freshKey();
    const other = freshKey();
    ok(await service.installTheme(as_(w, w.root), themeFile(key), { expectedRevision: 0 }));
    ok(await service.installTheme(as_(w, w.root), themeFile(other), { expectedRevision: 0 }));
    ok(
      await service.saveSiteTheme(
        as_(w, w.manager),
        w.site,
        { themeKey: key, adjustments: {} },
        { expectedVersion: 0 },
      ),
    );
    // A theme row a later, stricter check refuses (written past the service).
    await s.owner.execute(sql`
      UPDATE public.themes SET theme = theme - 'colors', revision = revision + 1 WHERE key = ${key}`);
    const read = ok(await service.readSiteTheme(as_(w, w.manager), w.site));
    const gone: SiteThemeUnreadable = { unreadableTheme: true, themeKey: key, version: 1 };
    expect(read).toEqual(gone);
    // Choosing another theme from that version works and reads back normally.
    const saved = ok(
      await service.saveSiteTheme(
        as_(w, w.manager),
        w.site,
        { themeKey: other, adjustments: {} },
        { expectedVersion: 1 },
      ),
    );
    expect(saved.version).toBe(2);
    expect(
      (ok(await service.readSiteTheme(as_(w, w.manager), w.site)) as SiteThemeView).themeKey,
    ).toBe(other);
    // Installed again as a new one, since no list has it to say its revision (F44).
    const again = ok(
      await service.installTheme(as_(w, w.root), themeFile(key), { expectedRevision: 0 }),
    );
    expect(again.revision).toBe(3);
    expect(ok(await service.listThemes(as_(w, w.root))).map((t) => t.theme.key)).toContain(key);
    // One that can be read still asks which revision it replaces.
    expect(
      codes(await service.installTheme(as_(w, w.root), themeFile(key), { expectedRevision: 0 })),
    ).toEqual(["version_conflict"]);
  });

  it("name a version conflict on install at one path, whichever check finds it", async () => {
    await ready();
    const w = await world();
    const key = freshKey();
    ok(await service.installTheme(as_(w, w.root), themeFile(key), { expectedRevision: 0 }));
    const again = await service.installTheme(as_(w, w.root), themeFile(key), {
      expectedRevision: 0,
    });
    expect(again.ok ? [] : again.issues.map((i) => [i.code, i.path])).toEqual([
      ["version_conflict", ["options", "expectedRevision"]],
    ]);
  });

  it("start every theme at revision 1 and every site's settings at version 1, in the database too", async () => {
    await ready();
    const w = await world();
    await expect(
      s.owner.execute(sql`
        INSERT INTO public.themes (key, revision, theme, installed_by)
        VALUES ('invented-fifty', 50,
                '{"format":"oculus-theme","key":"invented-fifty"}'::jsonb, ${w.root}::uuid)`),
    ).rejects.toThrow(/first install is revision 1/);
    const key = freshKey();
    ok(await service.installTheme(as_(w, w.root), themeFile(key), { expectedRevision: 0 }));
    await expect(
      s.owner.execute(sql`
        INSERT INTO public.site_themes (organization_id, site_id, theme_key, version, changed_by)
        VALUES (${w.org}::uuid, ${w.site}::uuid, ${key}, 5, ${w.root}::uuid)`),
    ).rejects.toThrow(/first theme settings are version 1/);
  });
});

describe("theme changes in the change log (S-073, D-144)", () => {
  async function trail(w: World, scope: { records: "all" | SiteId[]; system: boolean }) {
    const page = await readAuditTrail(
      s.owner,
      w.org,
      { records: scope.records, people: [], system: scope.system },
      { limit: 200 },
    );
    return page.entries.flatMap((e) =>
      e.type === "definition" && (e.subject === "theme" || e.subject === "site_theme")
        ? [{ subject: e.subject, action: e.action, key: e.key, name: e.name, actor: e.actor }]
        : [],
    );
  }

  it("logs each install, and each change of a site's theme settings, with who did it", async () => {
    await ready();
    const w = await world();
    const key = freshKey();
    ok(await service.installTheme(as_(w, w.root), themeFile(key), { expectedRevision: 0 }));
    ok(
      await service.installTheme(as_(w, w.root), themeFile(key, {}, "1.1.0"), {
        expectedRevision: 1,
      }),
    );
    ok(
      await service.saveSiteTheme(
        as_(w, w.manager),
        w.site,
        { themeKey: key, adjustments: {} },
        { expectedVersion: 0 },
      ),
    );
    ok(
      await service.saveSiteTheme(
        as_(w, w.manager),
        w.site,
        { themeKey: key, adjustments: { colors: { link: "#0b3d5c" } } },
        { expectedVersion: 1 },
      ),
    );
    const installs = (await trail(w, { records: [], system: true })).filter(
      (e) => e.subject === "theme" && e.key === key,
    );
    expect(installs.map((e) => e.action).sort()).toEqual(["changed", "created"]);
    expect(new Set(installs.map((e) => e.actor))).toEqual(new Set([`user:${w.root}`]));
    expect(installs[0]?.name).toBe("Invented Reading Room");
    const settings = (await trail(w, { records: "all", system: false })).filter(
      (e) => e.subject === "site_theme",
    );
    expect(settings.map((e) => e.action).sort()).toEqual(["changed", "created"]);
    expect(new Set(settings.map((e) => e.key))).toEqual(new Set([w.site]));
    expect(new Set(settings.map((e) => e.actor))).toEqual(new Set([`user:${w.manager}`]));
  });

  it("shows a site's settings to those who see its records, and installs to system managers only", async () => {
    await ready();
    const w = await world();
    const key = freshKey();
    ok(await service.installTheme(as_(w, w.root), themeFile(key), { expectedRevision: 0 }));
    ok(
      await service.saveSiteTheme(
        as_(w, w.manager),
        w.site,
        { themeKey: key, adjustments: {} },
        { expectedVersion: 0 },
      ),
    );
    const mine = await trail(w, { records: [w.site], system: false });
    expect(mine.map((e) => e.subject)).toEqual(["site_theme"]);
    expect(await trail(w, { records: [w.otherSite], system: false })).toEqual([]);
    // Another organization's trail never shows this site's settings.
    const other = await world();
    const theirs = await trail(other, { records: "all", system: false });
    expect(theirs.filter((e) => e.key === w.site)).toEqual([]);
  });

  // From the Stage 2 review (W19).
  it("keeps the log's shape: an install belongs to no organization, a site's settings to one", async () => {
    await ready();
    const w = await world();
    await expect(
      s.owner.execute(sql`
        INSERT INTO public.definition_events (organization_id, actor, subject, subject_key, action, after)
        VALUES (${w.org}::uuid, NULL, 'theme', 'invented-key', 'created', '{}'::jsonb)`),
    ).rejects.toMatchObject({ constraint: "definition_events_shape" });
    await expect(
      s.owner.execute(sql`
        INSERT INTO public.definition_events (organization_id, actor, subject, subject_key, action, after)
        VALUES (NULL, NULL, 'site_theme', ${w.site}, 'created', '{}'::jsonb)`),
    ).rejects.toMatchObject({ constraint: "definition_events_shape" });
    await expect(
      s.owner.execute(sql`
        INSERT INTO public.definition_events (organization_id, actor, subject, subject_key, action, after)
        VALUES (${w.org}::uuid, NULL, 'site_theme', NULL, 'created', '{}'::jsonb)`),
    ).rejects.toMatchObject({ constraint: "definition_events_shape" });
  });

  it("writes no row for a save that changes nothing, and names the saver when no actor is set", async () => {
    await ready();
    const w = await world();
    const key = freshKey();
    ok(await service.installTheme(as_(w, w.root), themeFile(key), { expectedRevision: 0 }));
    ok(
      await service.saveSiteTheme(
        as_(w, w.manager),
        w.site,
        { themeKey: key, adjustments: {} },
        { expectedVersion: 0 },
      ),
    );
    const rows = async () =>
      s.owner.rows<{ actor: string | null; action: string }>(sql`
        SELECT actor, action FROM public.definition_events
        WHERE subject = 'site_theme' AND subject_key = ${w.site} ORDER BY occurred_at, id`);
    expect((await rows()).map((r) => r.action)).toEqual(["created"]);
    // The same settings again (only the version and who/when move): no row.
    await s.owner.execute(sql`
      UPDATE public.site_themes SET version = version + 1, changed_by = ${w.root}::uuid
      WHERE site_id = ${w.site}::uuid`);
    expect((await rows()).map((r) => r.action)).toEqual(["created"]);
    // A change with no actor set falls back to the row's own "by".
    await s.owner.execute(sql`
      UPDATE public.site_themes
      SET version = version + 1, changed_by = ${w.root}::uuid,
          adjustments = '{"colors":{"link":"#0b3d5c"}}'::jsonb
      WHERE site_id = ${w.site}::uuid`);
    expect(await rows()).toEqual([
      { actor: `user:${w.manager}`, action: "created" },
      { actor: `user:${w.root}`, action: "changed" },
    ]);
  });

  it("keeps the log append-only: the writer can't change or remove a theme's row", async () => {
    await ready();
    const w = await world();
    const key = freshKey();
    ok(await service.installTheme(as_(w, w.root), themeFile(key), { expectedRevision: 0 }));
    await expect(
      s.writer.execute(sql`UPDATE public.definition_events SET actor = NULL
                           WHERE subject = 'theme' AND subject_key = ${key}`),
    ).rejects.toMatchObject({ code: "42501" });
    await expect(
      s.owner.execute(sql`DELETE FROM public.definition_events
                          WHERE subject = 'theme' AND subject_key = ${key}`),
    ).rejects.toMatchObject({ constraint: "definition_events_append_only" });
  });
});

describe("a site's design as a draft (T-084b, D-149)", () => {
  it("keeps theme changes as a draft until published, then copies them live and logs it", async () => {
    await ready();
    const w = await world();
    const key = freshKey();
    ok(await service.installTheme(as_(w, w.root), themeFile(key), { expectedRevision: 0 }));
    expect(ok(await service.readSiteDesignDraft(as_(w, w.manager), w.site))).toEqual({
      theme: null,
      menus: null,
      pages: null,
      headerFooter: null,
      fieldDisplay: null,
      tag: "d",
    });
    const first = ok(
      await service.saveSiteThemeDraft(
        as_(w, w.manager),
        w.site,
        { themeKey: key, adjustments: { colors: { link: "#0b3d5c" } } },
        { expectedVersion: 0 },
      ),
    );
    expect(first.basedOn).toBe(0);
    expect(first.settings.version).toBe(1);
    // Nothing live yet.
    expect(ok(await service.readSiteTheme(as_(w, w.manager), w.site))).toBeNull();
    const again = ok(
      await service.saveSiteThemeDraft(
        as_(w, w.manager),
        w.site,
        { themeKey: key, adjustments: { colors: { link: "#0a3550" } } },
        { expectedVersion: 1 },
      ),
    );
    expect(again.settings.version).toBe(2);
    // A stale draft version is a conflict.
    expect(
      codes(
        await service.saveSiteThemeDraft(
          as_(w, w.manager),
          w.site,
          { themeKey: key, adjustments: {} },
          { expectedVersion: 1 },
        ),
      ),
    ).toEqual(["version_conflict"]);
    const read = ok(await service.readSiteDesignDraft(as_(w, w.manager), w.site));
    expect(read.theme?.settings.adjustments).toEqual({ colors: { link: "#0a3550" } });
    expect(read.tag).toBe("d-theme.2");
    // A tag from before the last save (S-413, D-423): nothing published or thrown away.
    for (const stale of ["d-theme.1", "d", "d-menus.1-theme.2"]) {
      expect(
        codes(await service.publishSiteDesign(as_(w, w.manager), w.site, { expectedDraft: stale })),
      ).toEqual(["version_conflict"]);
      expect(
        codes(
          await service.discardSiteDesignDraft(as_(w, w.manager), w.site, { expectedDraft: stale }),
        ),
      ).toEqual(["version_conflict"]);
    }
    // Publishing some parts takes those parts' tag.
    expect(
      codes(
        await service.publishSiteDesign(as_(w, w.manager), w.site, {
          only: ["menus"],
          expectedDraft: "d-theme.2",
        }),
      ),
    ).toEqual(["version_conflict"]);
    expect(
      designDraftTag([
        { part: "theme", version: 2 },
        { part: "menus", version: 9 },
      ]),
    ).toBe("d-menus.9-theme.2");
    expect(ok(await service.publishSiteDesign(as_(w, w.manager), w.site))).toEqual({
      published: ["theme"],
    });
    const live = ok(await service.readSiteTheme(as_(w, w.manager), w.site)) as SiteThemeView | null;
    expect(live?.adjustments).toEqual({ colors: { link: "#0a3550" } });
    expect(live?.version).toBe(1);
    expect(ok(await service.readSiteDesignDraft(as_(w, w.manager), w.site))).toEqual({
      theme: null,
      menus: null,
      pages: null,
      headerFooter: null,
      fieldDisplay: null,
      tag: "d",
    });
    expect(codes(await service.publishSiteDesign(as_(w, w.manager), w.site))).toEqual([
      "nothing_to_publish",
    ]);
    const log = await s.owner.rows<{ action: string; parts: string[]; actor: string }>(sql`
      SELECT action, parts, actor_id::text AS actor FROM public.site_design_publications
      WHERE site_id = ${w.site}::uuid ORDER BY occurred_at`);
    expect(log).toEqual([{ action: "published", parts: ["theme"], actor: w.manager }]);
  });

  it("publishes only the parts asked for, leaving the other drafts (Apply, John 2026-12-07)", async () => {
    await ready();
    const w = await world();
    const key = freshKey();
    ok(await service.installTheme(as_(w, w.root), themeFile(key), { expectedRevision: 0 }));
    ok(
      await service.saveSiteThemeDraft(
        as_(w, w.manager),
        w.site,
        { themeKey: key, adjustments: {} },
        { expectedVersion: 0 },
      ),
    );
    ok(
      await service.saveSiteMenusDraft(
        as_(w, w.manager),
        w.site,
        { main: [{ label: "Home", link: { type: "home" } }], footer: [] },
        { expectedVersion: 0 },
      ),
    );
    for (const only of [[], ["colours"], "theme", ["theme", 1]]) {
      expect(codes(await service.publishSiteDesign(as_(w, w.manager), w.site, { only }))).toEqual([
        "invalid_option",
      ]);
    }
    expect(
      ok(await service.publishSiteDesign(as_(w, w.manager), w.site, { only: ["theme"] })),
    ).toEqual({ published: ["theme"] });
    const after = ok(await service.readSiteDesignDraft(as_(w, w.manager), w.site));
    expect(after.theme).toBeNull();
    expect(after.menus).not.toBeNull();
    expect(
      (ok(await service.readSiteTheme(as_(w, w.manager), w.site)) as SiteThemeView | null)
        ?.themeKey,
    ).toBe(key);
    // Nothing of the asked-for parts left: nothing to publish, the menus still a draft.
    expect(
      codes(await service.publishSiteDesign(as_(w, w.manager), w.site, { only: ["theme"] })),
    ).toEqual(["nothing_to_publish"]);
    expect(ok(await service.publishSiteDesign(as_(w, w.manager), w.site))).toEqual({
      published: ["menus"],
    });
  });

  it("checks a draft as the live settings are, and refuses one whose live settings changed meanwhile", async () => {
    await ready();
    const w = await world();
    const key = freshKey();
    ok(await service.installTheme(as_(w, w.root), themeFile(key), { expectedRevision: 0 }));
    expect(
      codes(
        await service.saveSiteThemeDraft(
          as_(w, w.manager),
          w.site,
          { themeKey: key, adjustments: { colors: { text: "#eeeeee" } } },
          { expectedVersion: 0 },
        ),
      ),
    ).toContain("low_contrast");
    ok(
      await service.saveSiteThemeDraft(
        as_(w, w.manager),
        w.site,
        { themeKey: key, adjustments: {} },
        { expectedVersion: 0 },
      ),
    );
    // Someone changes the live settings directly meanwhile.
    ok(
      await service.saveSiteTheme(
        as_(w, w.root),
        w.site,
        { themeKey: key, adjustments: { colors: { link: "#0b3d5c" } } },
        { expectedVersion: 0 },
      ),
    );
    expect(codes(await service.publishSiteDesign(as_(w, w.manager), w.site))).toEqual([
      "published_changed",
    ]);
    // The draft stays; discarding it is logged, and nothing live changes.
    expect(ok(await service.discardSiteDesignDraft(as_(w, w.manager), w.site))).toEqual({
      discarded: ["theme"],
    });
    expect(ok(await service.discardSiteDesignDraft(as_(w, w.manager), w.site))).toEqual({
      discarded: [],
    });
    expect(
      (ok(await service.readSiteTheme(as_(w, w.manager), w.site)) as SiteThemeView | null)
        ?.adjustments,
    ).toEqual({
      colors: { link: "#0b3d5c" },
    });
    const log = await s.owner.rows<{ action: string }>(sql`
      SELECT action FROM public.site_design_publications WHERE site_id = ${w.site}::uuid`);
    expect(log).toEqual([{ action: "discarded" }]);
  });

  it("is for the site's managers only; another site, another organization's and none answer alike", async () => {
    await ready();
    const w = await world();
    const other = await world();
    const key = freshKey();
    ok(await service.installTheme(as_(w, w.root), themeFile(key), { expectedRevision: 0 }));
    const settings = { themeKey: key, adjustments: {} };
    for (const [user, site] of [
      [w.cataloger, w.site],
      [w.manager, w.otherSite],
      [w.manager, other.site],
      [w.manager, newSiteId()],
    ] as const) {
      expect(codes(await service.readSiteDesignDraft(as_(w, user), site))).toEqual([
        "unknown_site",
      ]);
      expect(
        codes(
          await service.saveSiteThemeDraft(as_(w, user), site, settings, { expectedVersion: 0 }),
        ),
      ).toEqual(["unknown_site"]);
      expect(codes(await service.publishSiteDesign(as_(w, user), site))).toEqual(["unknown_site"]);
      expect(codes(await service.discardSiteDesignDraft(as_(w, user), site))).toEqual([
        "unknown_site",
      ]);
    }
  });

  it("keeps the database's own rules: draft versions step by one, the log is append-only", async () => {
    await ready();
    const w = await world();
    const key = freshKey();
    ok(await service.installTheme(as_(w, w.root), themeFile(key), { expectedRevision: 0 }));
    ok(
      await service.saveSiteThemeDraft(
        as_(w, w.manager),
        w.site,
        { themeKey: key, adjustments: {} },
        { expectedVersion: 0 },
      ),
    );
    await expect(
      s.owner.execute(sql`
        UPDATE public.site_design_drafts SET version = version + 2, changed_at = clock_timestamp()
        WHERE site_id = ${w.site}::uuid`),
    ).rejects.toMatchObject({ constraint: "site_design_drafts_version" });
    await expect(
      s.owner.execute(sql`
        UPDATE public.site_design_drafts SET based_on = 7, version = version + 1,
          changed_at = clock_timestamp()
        WHERE site_id = ${w.site}::uuid`),
    ).rejects.toMatchObject({ constraint: "site_design_drafts_identity" });
    ok(await service.discardSiteDesignDraft(as_(w, w.manager), w.site));
    await expect(
      s.owner.execute(
        sql`DELETE FROM public.site_design_publications WHERE site_id = ${w.site}::uuid`,
      ),
    ).rejects.toMatchObject({ constraint: "site_design_publications_append_only" });
    const triggers = await s.owner.rows<{ enabled: string }>(sql`
      SELECT t.tgenabled::text AS enabled FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
      WHERE NOT t.tgisinternal
        AND c.relname IN ('site_design_drafts', 'site_design_publications')`);
    expect(triggers).toHaveLength(5);
    expect(triggers.every((t) => t.enabled === "A")).toBe(true);
  });
});

describe("a site's page layouts (T-084e)", () => {
  it("are saved with the theme settings, checked against each template's choices", async () => {
    await ready();
    const w = await world();
    const key = freshKey();
    ok(await service.installTheme(as_(w, w.root), themeFile(key), { expectedRevision: 0 }));
    const draft = ok(
      await service.saveSiteThemeDraft(
        as_(w, w.manager),
        w.site,
        { themeKey: key, adjustments: { layouts: { item: "stack", search: "grid" } } },
        { expectedVersion: 0 },
      ),
    );
    expect(draft.settings.effective.layouts.item).toBe("stack");
    expect(draft.settings.effective.layouts.collection).toBe("list");
    expect(
      codes(
        await service.saveSiteThemeDraft(
          as_(w, w.manager),
          w.site,
          { themeKey: key, adjustments: { layouts: { item: "carousel" } } },
          { expectedVersion: 1 },
        ),
      ),
    ).toEqual(["not_a_choice"]);
    ok(await service.publishSiteDesign(as_(w, w.manager), w.site));
    const live = ok(await service.readSiteTheme(as_(w, w.manager), w.site)) as SiteThemeView | null;
    expect(live?.adjustments).toEqual({ layouts: { item: "stack", search: "grid" } });
  });
});

describe("a site's menus (T-084c, D-159)", () => {
  async function recordIn(w: World): Promise<string> {
    ok(
      await insertTemplateVersion(s.owner, {
        key: "t-object",
        organizationId: w.org,
        label: "t-object",
        appliesTo: ["object"],
        fields: [
          {
            key: "description",
            label: "Description",
            kind: "text",
            required: false,
            repeatable: false,
            visibility: "public",
            inherited: false,
          },
        ],
      }),
    );
    const at = { organizationId: w.org, actor: actorOf(w.root), siteId: w.site };
    return ok(
      await service.createRecord(at, {
        kind: "object",
        title: "Invented brass lantern",
        templateKey: "t-object",
        fields: {},
      }),
    ).record.id;
  }

  it("are a draft until published, then live and versioned, published with the rest", async () => {
    await ready();
    const w = await world();
    const lantern = await recordIn(w);
    expect(ok(await service.readSiteMenus(as_(w, w.manager), w.site))).toEqual({
      menus: { main: [], footer: [] },
      version: 0,
    });
    const menus = {
      main: [
        { label: " Home ", link: { type: "home" } },
        { label: "The lantern", link: { type: "record", recordId: lantern } },
        { label: "Maps", link: { type: "search", query: "maps" } },
      ],
      footer: [
        {
          label: "Visit us",
          link: { type: "url", url: "https://museum.invented-county.org/visit" },
        },
      ],
    };
    const draft = ok(
      await service.saveSiteMenusDraft(as_(w, w.manager), w.site, menus, { expectedVersion: 0 }),
    );
    expect(draft.version).toBe(1);
    expect(draft.basedOn).toBe(0);
    expect(draft.menus.main[0]?.label).toBe("Home");
    // Nothing live yet; the draft reads back.
    expect(ok(await service.readSiteMenus(as_(w, w.manager), w.site)).version).toBe(0);
    const read = ok(await service.readSiteDesignDraft(as_(w, w.manager), w.site));
    expect(read.theme).toBeNull();
    expect(read.menus?.menus).toEqual(draft.menus);
    expect(
      codes(
        await service.saveSiteMenusDraft(as_(w, w.manager), w.site, menus, { expectedVersion: 0 }),
      ),
    ).toEqual(["version_conflict"]);
    expect(ok(await service.publishSiteDesign(as_(w, w.manager), w.site))).toEqual({
      published: ["menus"],
    });
    const live = ok(await service.readSiteMenus(as_(w, w.manager), w.site));
    expect(live.version).toBe(1);
    expect(live.menus).toEqual(draft.menus);
    expect(ok(await service.readSiteDesignDraft(as_(w, w.manager), w.site)).menus).toBeNull();
    // A second round starts from version 1 and makes version 2.
    const next = ok(
      await service.saveSiteMenusDraft(
        as_(w, w.manager),
        w.site,
        { main: [], footer: [] },
        { expectedVersion: 0 },
      ),
    );
    expect(next.basedOn).toBe(1);
    ok(await service.publishSiteDesign(as_(w, w.manager), w.site));
    expect(ok(await service.readSiteMenus(as_(w, w.manager), w.site))).toEqual({
      menus: { main: [], footer: [] },
      version: 2,
    });
  });

  it("never give a draft a version an earlier one had (S-1459a)", async () => {
    await ready();
    const w = await world();
    const as = as_(w, w.manager);
    const named = (label: string) => ({ main: [{ label, link: { type: "home" } }], footer: [] });
    const save = (label: string, expectedVersion: number) =>
      service.saveSiteMenusDraft(as, w.site, named(label), { expectedVersion });
    ok(await save("Seen", 0));
    ok(await service.publishSiteDesign(as, w.site));
    const newer = ok(await save("Newer", 0));
    expect(newer.version).toBe(2);
    // Whoever still has the first draft open doesn't save over the newer one.
    expect(codes(await save("Old", 1))).toEqual(["version_conflict"]);
    ok(await save("Newer still", 2));
    ok(await service.discardSiteDesignDraft(as, w.site));
    expect(ok(await save("Afresh", 0)).version).toBe(4);
    expect(codes(await save("Old", 3))).toEqual(["version_conflict"]);
    // Each part counts its own, and a new one is never given a version of the caller's.
    expect(
      ok(
        await service.saveSiteFieldDisplayDraft(as, w.site, { hidden: {} }, { expectedVersion: 0 }),
      ).version,
    ).toBe(1);
    ok(await service.discardSiteDesignDraft(as, w.site));
    await expect(
      s.owner.execute(sql`
        INSERT INTO public.site_design_drafts
          (organization_id, site_id, part, document, based_on, version, changed_by)
        VALUES (${w.org}::uuid, ${w.site}::uuid, 'menus', '{}'::jsonb, 0, 3, ${w.manager}::uuid)`),
    ).rejects.toMatchObject({ constraint: "site_design_drafts_version" });
  });

  it("refuse a first draft made from what isn't live any more (S-1459a)", async () => {
    await ready();
    const w = await world();
    const as = as_(w, w.manager);
    const menus = { main: [{ label: "Home", link: { type: "home" } }], footer: [] };
    const from = (startedFrom: unknown) => ({ expectedVersion: 0, startedFrom });
    // Two people opened them when nothing was live; one saves and publishes.
    ok(await service.saveSiteMenusDraft(as, w.site, menus, from(0)));
    ok(await service.publishSiteDesign(as, w.site));
    expect(codes(await service.saveSiteMenusDraft(as, w.site, menus, from(0)))).toEqual([
      "version_conflict",
    ]);
    const others = [
      await service.saveSiteHeaderFooterDraft(
        as,
        w.site,
        { header: { blocks: [] }, footer: { blocks: [] } },
        from(3),
      ),
      await service.saveSiteFieldDisplayDraft(as, w.site, { hidden: {} }, from(3)),
    ];
    expect(others.map(codes)).toEqual([["version_conflict"], ["version_conflict"]]);
    const drafts = ok(await service.readSiteDesignDraft(as, w.site));
    expect([drafts.menus, drafts.headerFooter, drafts.fieldDisplay]).toEqual([null, null, null]);
    expect(codes(await service.saveSiteMenusDraft(as, w.site, menus, from("1")))).toEqual([
      "invalid_version",
    ]);
    expect(ok(await service.saveSiteMenusDraft(as, w.site, menus, from(1))).basedOn).toBe(1);
  });

  it("refuse what core refuses, and records that aren't the organization's, alike", async () => {
    await ready();
    const w = await world();
    const other = await world();
    const theirs = await recordIn(other);
    const save = (menus: unknown) =>
      service.saveSiteMenusDraft(as_(w, w.manager), w.site, menus, { expectedVersion: 0 });
    expect(
      codes(
        await save({ main: [{ label: "Bad", link: { type: "url", url: "javascript:alert(1)" } }] }),
      ),
    ).toEqual(["invalid_url"]);
    expect(codes(await save({ main: [], sidebar: [] }))).toEqual(["unknown_key"]);
    const missing = await save({
      main: [
        { label: "Theirs", link: { type: "record", recordId: theirs } },
        { label: "Nobody's", link: { type: "record", recordId: newRecordId() } },
      ],
    });
    expect(codes(missing)).toEqual(["unknown_record", "unknown_record"]);
    expect(missing.ok ? [] : missing.issues.map((i) => i.path)).toEqual([
      ["menus", "main", 0, "link", "recordId"],
      ["menus", "main", 1, "link", "recordId"],
    ]);
    expect(ok(await service.readSiteDesignDraft(as_(w, w.manager), w.site)).menus).toBeNull();
  });

  it("refuse to publish over live menus changed since the draft started", async () => {
    await ready();
    const w = await world();
    ok(
      await service.saveSiteMenusDraft(
        as_(w, w.manager),
        w.site,
        { main: [{ label: "Home", link: { type: "home" } }] },
        { expectedVersion: 0 },
      ),
    );
    // Live menus appear meanwhile (by direct SQL, as nothing else writes them yet).
    await s.owner.execute(sql`
      INSERT INTO public.site_menus (organization_id, site_id, menus, version, changed_by)
      VALUES (${w.org}::uuid, ${w.site}::uuid, '{"main":[],"footer":[]}'::jsonb, 1, ${w.root}::uuid)`);
    expect(codes(await service.publishSiteDesign(as_(w, w.manager), w.site))).toEqual([
      "published_changed",
    ]);
    await expect(
      s.owner.execute(sql`
        UPDATE public.site_menus SET version = version + 2, changed_at = clock_timestamp()
        WHERE site_id = ${w.site}::uuid`),
    ).rejects.toMatchObject({ constraint: "site_menus_version" });
    // Stored menus core refuses are never shown as they are.
    await s.owner.execute(sql`
      UPDATE public.site_menus SET menus = '{"main":"no"}'::jsonb, version = version + 1,
        changed_at = clock_timestamp()
      WHERE site_id = ${w.site}::uuid`);
    expect(codes(await service.readSiteMenus(as_(w, w.manager), w.site))).toEqual([
      "unreadable_menus",
    ]);
  });

  it("are for the site's managers only; another site, another organization's and none answer alike", async () => {
    await ready();
    const w = await world();
    const other = await world();
    for (const [user, site] of [
      [w.cataloger, w.site],
      [w.manager, w.otherSite],
      [w.manager, other.site],
      [w.manager, newSiteId()],
    ] as const) {
      expect(codes(await service.readSiteMenus(as_(w, user), site))).toEqual(["unknown_site"]);
      expect(
        codes(
          await service.saveSiteMenusDraft(
            as_(w, user),
            site,
            { main: [] },
            { expectedVersion: 0 },
          ),
        ),
      ).toEqual(["unknown_site"]);
    }
  });
});

describe("a site's own pages (T-084d1, D-161)", () => {
  async function recordIn(w: World): Promise<string> {
    ok(
      await insertTemplateVersion(s.owner, {
        key: "t-object",
        organizationId: w.org,
        label: "t-object",
        appliesTo: ["object"],
        fields: [
          {
            key: "description",
            label: "Description",
            kind: "text",
            required: false,
            repeatable: false,
            visibility: "public",
            inherited: false,
          },
        ],
      }),
    );
    const at = { organizationId: w.org, actor: actorOf(w.root), siteId: w.site };
    return ok(
      await service.createRecord(at, {
        kind: "object",
        title: "Invented reading lamp",
        templateKey: "t-object",
        fields: {},
      }),
    ).record.id;
  }

  const about = (blocks: unknown[] = [], address = "/about") => ({
    id: "0b6e4a8e-6f1d-4c3a-9b2e-1d5f7a9c3e21",
    title: "About the invented archive",
    address,
    blocks,
  });

  it("are a draft until published, then live and versioned", async () => {
    await ready();
    const w = await world();
    const lamp = await recordIn(w);
    expect(ok(await service.readSitePages(as_(w, w.manager), w.site))).toEqual({
      pages: { pages: [] },
      version: 0,
    });
    const pages = {
      pages: [
        about([
          { type: "heading", level: 2, text: "Who we are" },
          { type: "text", paragraphs: ["An invented archive of lamps."] },
          { type: "image", recordId: lamp, description: "A reading lamp with a green shade" },
        ]),
      ],
    };
    const draft = ok(
      await service.saveSitePagesDraft(as_(w, w.manager), w.site, pages, { expectedVersion: 0 }),
    );
    expect([draft.version, draft.basedOn]).toEqual([1, 0]);
    expect(ok(await service.readSitePages(as_(w, w.manager), w.site)).version).toBe(0);
    expect(ok(await service.readSiteDesignDraft(as_(w, w.manager), w.site)).pages?.pages).toEqual(
      draft.pages,
    );
    expect(ok(await service.publishSiteDesign(as_(w, w.manager), w.site))).toEqual({
      published: ["pages"],
    });
    const live = ok(await service.readSitePages(as_(w, w.manager), w.site));
    expect(live.version).toBe(1);
    expect(live.pages).toEqual(draft.pages);
    // Stored pages core refuses are never shown as they are.
    await s.owner.execute(sql`
      UPDATE public.site_page_parts SET live = jsonb_build_object('id', id, 'script', 'x'),
        version = version + 1, live_version = live_version + 1
      WHERE site_id = ${w.site}::uuid AND kind = 'page'`);
    expect(codes(await service.readSitePages(as_(w, w.manager), w.site))).toEqual([
      "unreadable_pages",
    ]);
  });

  it("refuse what core refuses, and records that aren't the organization's", async () => {
    await ready();
    const w = await world();
    const other = await world();
    const theirs = await recordIn(other);
    const save = (pages: unknown) =>
      service.saveSitePagesDraft(as_(w, w.manager), w.site, pages, { expectedVersion: 0 });
    expect(codes(await save({ pages: [about([], "/records")] }))).toEqual(["reserved_address"]);
    expect(codes(await save({ pages: [about([{ type: "html", html: "<b>" }])] }))).toEqual([
      "unknown_block",
    ]);
    const missing = await save({
      pages: [
        about([
          { type: "image", recordId: theirs, description: "Not ours" },
          {
            type: "links",
            items: [{ label: "Nobody's", link: { type: "record", recordId: newRecordId() } }],
          },
          // The collection blocks' records are checked the same way (T-085a).
          { type: "featured", recordId: theirs, description: "Not ours" },
          { type: "items", recordId: newRecordId(), count: 6 },
          { type: "tree", recordId: theirs },
          { type: "search" },
          { type: "recent", count: 3 },
          // And the theme blocks' (T-086a).
          { type: "filmstrip", frames: [{ recordId: theirs }] },
          { type: "postcard", recordId: newRecordId(), description: "Nobody's" },
          { type: "decades" },
          // And a map's places (T-086b1).
          { type: "map", places: [{ recordId: theirs }] },
        ]),
      ],
    });
    expect(missing.ok ? [] : missing.issues.map((i) => [i.code, i.path])).toEqual([
      ["unknown_record", ["pages", "pages", 0, "blocks", 0, "recordId"]],
      ["unknown_record", ["pages", "pages", 0, "blocks", 1, "items", 0, "link", "recordId"]],
      ["unknown_record", ["pages", "pages", 0, "blocks", 2, "recordId"]],
      ["unknown_record", ["pages", "pages", 0, "blocks", 3, "recordId"]],
      ["unknown_record", ["pages", "pages", 0, "blocks", 4, "recordId"]],
      ["unknown_record", ["pages", "pages", 0, "blocks", 7, "frames", 0, "recordId"]],
      ["unknown_record", ["pages", "pages", 0, "blocks", 8, "recordId"]],
      ["unknown_record", ["pages", "pages", 0, "blocks", 10, "places", 0, "recordId"]],
    ]);
    expect(ok(await service.readSiteDesignDraft(as_(w, w.manager), w.site)).pages).toBeNull();
  });

  it("check the records global blocks use as a page's, naming the global block (T-088f1)", async () => {
    await ready();
    const w = await world();
    const other = await world();
    const theirs = await recordIn(other);
    const global = "7b3f4c1e-3b5d-4e7f-8a9b-0c1d2e3f4a5b";
    const save = (pages: unknown) =>
      service.saveSitePagesDraft(as_(w, w.manager), w.site, pages, { expectedVersion: 0 });
    const missing = await save({
      pages: [about([{ type: "global", globalId: global }])],
      globals: [
        {
          id: global,
          name: "Invented notice",
          blocks: [{ type: "image", recordId: theirs, description: "Not ours" }],
        },
      ],
    });
    expect(missing.ok ? [] : missing.issues.map((i) => [i.code, i.path])).toEqual([
      ["unknown_record", ["pages", "globals", 0, "blocks", 0, "recordId"]],
    ]);
    expect(codes(await save({ pages: [about([{ type: "global", globalId: global }])] }))).toEqual([
      "unknown_global",
    ]);
    const saved = ok(
      await save({
        pages: [about([{ type: "global", globalId: global }])],
        globals: [
          {
            id: global,
            name: "Invented notice",
            blocks: [{ type: "text", paragraphs: ["An invented notice."] }],
          },
        ],
      }),
    );
    expect(saved.pages.globals?.[0]?.name).toBe("Invented notice");
  });

  it("check a global block's pictures, and the links in formatted words, as any other (S-1926)", async () => {
    await ready();
    const w = await world();
    const other = await world();
    const theirs = await recordIn(other);
    const mine = await recordIn(w);
    const global = "9d3f4c1e-3b5d-4e7f-8a9b-0c1d2e3f4a5b";
    const save = (blocks: readonly object[], notice: object) =>
      service.saveSitePagesDraft(
        as_(w, w.manager),
        w.site,
        {
          pages: [about([...blocks, { type: "global", globalId: global }])],
          globals: [{ id: global, name: "Invented notice", blocks: [notice] }],
        },
        { expectedVersion: 0 },
      );
    const picture = {
      type: "media",
      mediaId: "9d3f4c1e-3b5d-4e7f-8a9b-0c1d2e3f4a5c",
      description: "An invented picture nobody added",
    };
    const words = (recordId: string) => ({
      type: "richtext",
      content: [
        { type: "paragraph", runs: [{ text: "See " }] },
        { type: "paragraph", runs: [{ text: "this", link: { type: "record", recordId } }] },
      ],
    });
    const said = async (blocks: readonly object[], notice: object) => {
      const r = await save(blocks, notice);
      return r.ok ? [] : r.issues.map((i) => [i.code, i.path.join(".")]);
    };
    const plain = { type: "text", paragraphs: ["An invented notice."] };
    expect(await said([], picture)).toEqual([
      ["unknown_media", "pages.globals.0.blocks.0.mediaId"],
    ]);
    expect(await said([], words(theirs))).toEqual([
      ["unknown_record", "pages.globals.0.blocks.0.content"],
    ]);
    // On a page too, and it hides no other problem.
    expect(await said([words(theirs), picture], plain)).toEqual([
      ["unknown_record", "pages.pages.0.blocks.0.content"],
    ]);
    expect(await said([words(mine)], words(mine))).toEqual([]);
  });

  it("refuse a form inside a global block when saved, and still read a stored one (S-399)", async () => {
    await ready();
    const w = await world();
    const global = "8c3f4c1e-3b5d-4e7f-8a9b-0c1d2e3f4a5b";
    const pages = {
      pages: [about([{ type: "global", globalId: global }])],
      globals: [
        {
          id: global,
          name: "Invented contact",
          blocks: [{ type: "form", kind: "contact" }],
        },
      ],
    };
    const refused = await service.saveSitePagesDraft(as_(w, w.manager), w.site, pages, {
      expectedVersion: 0,
    });
    expect(refused.ok ? [] : refused.issues.map((i) => [i.code, i.path])).toEqual([
      ["nested_form", ["pages", "globals", 0, "blocks", 0, "type"]],
    ]);
    // A document stored before the check still reads as a site's pages.
    expect(validateSitePages(pages).ok).toBe(true);
  });

  it("let the menus link to a page that exists (in the draft or live), and keep it so at publish", async () => {
    await ready();
    const w = await world();
    // Not a standard page: those can't be taken off (T-205a).
    const page = about([], "/visit");
    const menus = { main: [{ label: "About", link: { type: "page", pageId: page.id } }] };
    // No such page yet.
    expect(
      codes(
        await service.saveSiteMenusDraft(as_(w, w.manager), w.site, menus, { expectedVersion: 0 }),
      ),
    ).toEqual(["unknown_page"]);
    ok(
      await service.saveSitePagesDraft(
        as_(w, w.manager),
        w.site,
        { pages: [page] },
        { expectedVersion: 0 },
      ),
    );
    ok(await service.saveSiteMenusDraft(as_(w, w.manager), w.site, menus, { expectedVersion: 0 }));
    expect(ok(await service.publishSiteDesign(as_(w, w.manager), w.site)).published).toEqual([
      "menus",
      "pages",
    ]);
    // Taking the page off while a live menu still links to it is refused at publish.
    ok(
      await service.saveSitePagesDraft(
        as_(w, w.manager),
        w.site,
        { pages: [] },
        { expectedVersion: 0 },
      ),
    );
    const refused = await service.publishSiteDesign(as_(w, w.manager), w.site);
    expect(codes(refused)).toEqual(["unknown_page"]);
    // Nothing changed: the page is still live, the draft still waits.
    expect(ok(await service.readSitePages(as_(w, w.manager), w.site)).pages.pages).toHaveLength(1);
    expect(ok(await service.readSiteDesignDraft(as_(w, w.manager), w.site)).pages).not.toBeNull();
  });

  it("are for the site's managers only; another site, another organization's and none answer alike", async () => {
    await ready();
    const w = await world();
    const other = await world();
    for (const [user, site] of [
      [w.cataloger, w.site],
      [w.manager, w.otherSite],
      [w.manager, other.site],
      [w.manager, newSiteId()],
    ] as const) {
      expect(codes(await service.readSitePages(as_(w, user), site))).toEqual(["unknown_site"]);
      expect(
        codes(
          await service.saveSitePagesDraft(
            as_(w, user),
            site,
            { pages: [] },
            { expectedVersion: 0 },
          ),
        ),
      ).toEqual(["unknown_site"]);
    }
  });

  // T-083, D-027, D-162: the accessibility check at publish.
  it("refuse to publish an image whose description says nothing, keeping the draft", async () => {
    await ready();
    const w = await world();
    const lamp = await recordIn(w);
    const bad = {
      pages: [about([{ type: "image", recordId: lamp, description: "IMG_2041.jpg" }])],
    };
    ok(await service.saveSitePagesDraft(as_(w, w.manager), w.site, bad, { expectedVersion: 0 }));
    const refused = await service.publishSiteDesign(as_(w, w.manager), w.site);
    expect(refused.ok).toBe(false);
    expect(refused.ok ? [] : refused.issues).toEqual([
      expect.objectContaining({
        code: "image_description_unhelpful",
        path: ["pages", 0, "blocks", 0, "description"],
      }),
    ]);
    // Confirming can't publish past a serious finding.
    const confirm = [{ code: "image_description_unhelpful", key: `pages/${about().id}/blocks/0` }];
    expect(codes(await service.publishSiteDesign(as_(w, w.manager), w.site, { confirm }))).toEqual([
      "image_description_unhelpful",
    ]);
    // Nothing went live, and the draft is still there to fix.
    expect(ok(await service.readSitePages(as_(w, w.manager), w.site)).version).toBe(0);
    const draft = ok(await service.readSiteDesignDraft(as_(w, w.manager), w.site)).pages;
    expect(draft?.version).toBe(1);
    const good = {
      pages: [about([{ type: "image", recordId: lamp, description: "A brass reading lamp" }])],
    };
    ok(await service.saveSitePagesDraft(as_(w, w.manager), w.site, good, { expectedVersion: 1 }));
    expect(ok(await service.publishSiteDesign(as_(w, w.manager), w.site))).toEqual({
      published: ["pages"],
    });
  });

  it("refuse to publish a link with nothing to read, in the menus too", async () => {
    await ready();
    const w = await world();
    const menus = { main: [{ label: "→", link: { type: "home" } }], footer: [] };
    ok(await service.saveSiteMenusDraft(as_(w, w.manager), w.site, menus, { expectedVersion: 0 }));
    expect(codes(await service.publishSiteDesign(as_(w, w.manager), w.site))).toEqual([
      "link_no_name",
    ]);
    expect(ok(await service.readSiteMenus(as_(w, w.manager), w.site)).version).toBe(0);
  });

  // T-102, D-213: a legal page still holding the starter wording's placeholders.
  it("refuse to publish a legal page with the starter's [placeholders] left, keeping the draft", async () => {
    await ready();
    const w = await world();
    const privacy = (text: string) => ({
      pages: [
        {
          id: "3f6b8d0a-2c4e-4a7b-9d1f-5a7c9e1b3d5f",
          title: "Privacy notice",
          address: "/privacy",
          blocks: [{ type: "text", paragraphs: [text] }],
        },
      ],
    });
    const left = privacy("Write to us at [contact email].");
    ok(await service.saveSitePagesDraft(as_(w, w.manager), w.site, left, { expectedVersion: 0 }));
    expect(codes(await service.publishSiteDesign(as_(w, w.manager), w.site))).toEqual([
      "legal_placeholder_left",
    ]);
    const confirm = [
      {
        code: "legal_placeholder_left",
        key: "pages/3f6b8d0a-2c4e-4a7b-9d1f-5a7c9e1b3d5f/blocks/0",
      },
    ];
    expect(codes(await service.publishSiteDesign(as_(w, w.manager), w.site, { confirm }))).toEqual([
      "legal_placeholder_left",
    ]);
    expect(ok(await service.readSitePages(as_(w, w.manager), w.site)).version).toBe(0);
    const filled = privacy("Write to us at info@invented.org.");
    ok(await service.saveSitePagesDraft(as_(w, w.manager), w.site, filled, { expectedVersion: 1 }));
    expect(ok(await service.publishSiteDesign(as_(w, w.manager), w.site))).toEqual({
      published: ["pages"],
    });
  });

  it("hold back on warnings until exactly the warnings shown are confirmed", async () => {
    await ready();
    const w = await world();
    const menus = {
      main: [{ label: "Click here", link: { type: "home" } }],
      footer: [{ label: "Our old site", link: { type: "url", url: "http://192.168.1.4/" } }],
    };
    ok(await service.saveSiteMenusDraft(as_(w, w.manager), w.site, menus, { expectedVersion: 0 }));
    const first = await service.publishSiteDesign(as_(w, w.manager), w.site);
    const issues = first.ok ? [] : first.issues;
    expect(issues.map((i) => [i.code, ...i.path])).toEqual([
      ["needs_confirmation", "confirm", "link_text_vague", "menus/main/0"],
      ["needs_confirmation", "confirm", "link_may_be_broken", "menus/footer/0"],
    ]);
    expect(issues[0]?.message).toContain("Main menu, link 1");
    const both = [
      { code: "link_text_vague", key: "menus/main/0" },
      { code: "link_may_be_broken", key: "menus/footer/0" },
    ];
    // Only some of them, one that isn't there, or a malformed list: not yet.
    for (const confirm of [both.slice(0, 1), [...both, { code: "x", key: "y" }]]) {
      expect(
        codes(await service.publishSiteDesign(as_(w, w.manager), w.site, { confirm })),
      ).toEqual(["needs_confirmation", "needs_confirmation"]);
    }
    for (const confirm of [
      "yes",
      [{ code: "link_text_vague" }],
      [{ ...both[0], extra: 1 }],
      [{ code: 1, key: "menus/main/0" }],
    ]) {
      expect(
        codes(await service.publishSiteDesign(as_(w, w.manager), w.site, { confirm })),
      ).toEqual(["invalid_option"]);
    }
    expect(ok(await service.readSiteMenus(as_(w, w.manager), w.site)).version).toBe(0);
    expect(
      ok(
        await service.publishSiteDesign(as_(w, w.manager), w.site, {
          confirm: [...both].reverse(),
        }),
      ),
    ).toEqual({ published: ["menus"] });
    expect(ok(await service.readSiteMenus(as_(w, w.manager), w.site)).version).toBe(1);
  });

  it("check the whole design as it will be live, not only the parts in the draft", async () => {
    await ready();
    const w = await world();
    const menus = { main: [{ label: "Read more", link: { type: "home" } }], footer: [] };
    ok(await service.saveSiteMenusDraft(as_(w, w.manager), w.site, menus, { expectedVersion: 0 }));
    const confirm = [{ code: "link_text_vague", key: "menus/main/0" }];
    ok(await service.publishSiteDesign(as_(w, w.manager), w.site, { confirm }));
    // A later draft of the pages alone still meets the live menu's warning.
    ok(
      await service.saveSitePagesDraft(
        as_(w, w.manager),
        w.site,
        { pages: [about([{ type: "text", paragraphs: ["An invented archive."] }])] },
        { expectedVersion: 0 },
      ),
    );
    expect(codes(await service.publishSiteDesign(as_(w, w.manager), w.site))).toEqual([
      "needs_confirmation",
    ]);
    expect(ok(await service.publishSiteDesign(as_(w, w.manager), w.site, { confirm }))).toEqual({
      published: ["pages"],
    });
  });

  // T-131e, D-247: a builder page's own choices, checked on the live theme.
  it("refuse to publish a builder page whose words can't be read on their background", async () => {
    await ready();
    const w = await world();
    const builderPage = (color: string, background = "text") => ({
      ...about(),
      layout: {
        sections: [
          {
            id: "sec001",
            kind: "section",
            style: { desktop: { background } },
            children: [
              {
                id: "col001",
                kind: "column",
                span: { desktop: 12 },
                children: [
                  {
                    id: "wid001",
                    kind: "widget",
                    widget: "text",
                    settings: { paragraphs: ["Open on Saturdays."] },
                    style: { desktop: { color } },
                  },
                ],
              },
            ],
          },
        ],
      },
    });
    ok(
      await service.saveSitePagesDraft(
        as_(w, w.manager),
        w.site,
        { pages: [builderPage("text")] },
        { expectedVersion: 0 },
      ),
    );
    const refused = await service.publishSiteDesign(as_(w, w.manager), w.site);
    expect(refused.ok ? [] : refused.issues).toEqual([
      expect.objectContaining({
        code: "builder_text_contrast",
        path: ["pages", 0, "layout", "sections", 0, "children", 0, "children", 0, "style"],
      }),
    ]);
    ok(
      await service.saveSitePagesDraft(
        as_(w, w.manager),
        w.site,
        { pages: [builderPage("page")] },
        { expectedVersion: 1 },
      ),
    );
    expect(ok(await service.publishSiteDesign(as_(w, w.manager), w.site))).toEqual({
      published: ["pages"],
    });

    // A value outside the theme waits for Advanced design (T-131f, D-247):
    // saved as a draft, refused at publish while the site has it off.
    ok(
      await service.saveSitePagesDraft(
        as_(w, w.manager),
        w.site,
        { pages: [builderPage("#777777", "#ffffff")] },
        { expectedVersion: 0 },
      ),
    );
    const locked = await service.publishSiteDesign(as_(w, w.manager), w.site);
    expect(locked.ok ? [] : locked.issues.map((i) => [i.code, i.path.slice(-3).join("/")])).toEqual(
      [
        ["advanced_design_off", "style/desktop/background"],
        ["advanced_design_off", "style/desktop/color"],
      ],
    );
    // A site manager can't turn it on; a system manager can, after the warning.
    expect(
      codes(
        await service.saveAdvancedDesign(as_(w, w.manager), w.site, true, {
          expectedVersion: 0,
          confirm: true,
        }),
      ),
    ).toEqual(["not_permitted"]);
    expect(
      codes(await service.saveAdvancedDesign(as_(w, w.root), w.site, true, { expectedVersion: 0 })),
    ).toEqual(["needs_confirmation"]);
    ok(
      await service.saveAdvancedDesign(as_(w, w.root), w.site, true, {
        expectedVersion: 0,
        confirm: true,
      }),
    );
    // Now the custom values may go live, and their contrast is a warning to confirm.
    const warned = await service.publishSiteDesign(as_(w, w.manager), w.site);
    expect(codes(warned)).toEqual(["needs_confirmation"]);
    const confirm = (warned.ok ? [] : warned.issues).map((i) => ({
      code: String(i.path[1]),
      key: String(i.path[2]),
    }));
    expect(confirm.map((c) => c.code)).toEqual(["builder_text_contrast"]);
    expect(ok(await service.publishSiteDesign(as_(w, w.manager), w.site, { confirm }))).toEqual({
      published: ["pages"],
    });
    expect(ok(await service.readAdvancedDesign(as_(w, w.manager), w.site))).toEqual({
      enabled: true,
      version: 1,
      mayChange: false,
    });
  });

  // T-131t review: a built header or footer is held to the same checks as a builder page.
  it("refuse a built header whose words can't be read, or that uses a value outside the theme", async () => {
    await ready();
    const w = await world();
    const header = (style: Record<string, string>) => ({
      header: {
        blocks: [],
        layout: {
          sections: [
            {
              id: "sec001",
              kind: "section",
              children: [
                {
                  id: "col001",
                  kind: "column",
                  span: { desktop: 12 },
                  children: [
                    {
                      id: "wid001",
                      kind: "widget",
                      widget: "text",
                      settings: { paragraphs: ["Open on Saturdays."] },
                      style: { desktop: style },
                    },
                  ],
                },
              ],
            },
          ],
        },
      },
      footer: { blocks: [] },
    });
    ok(
      await service.saveSiteHeaderFooterDraft(
        as_(w, w.manager),
        w.site,
        header({ color: "#777777", background: "#ffffff" }),
        { expectedVersion: 0 },
      ),
    );
    const locked = await service.publishSiteDesign(as_(w, w.manager), w.site);
    expect(
      locked.ok ? [] : locked.issues.map((i) => [i.code, i.path.slice(0, 3).join("/")]),
    ).toEqual([
      ["advanced_design_off", "headerFooter/header/layout"],
      ["advanced_design_off", "headerFooter/header/layout"],
    ]);
    ok(
      await service.saveSiteHeaderFooterDraft(
        as_(w, w.manager),
        w.site,
        header({ color: "page", background: "page" }),
        { expectedVersion: 1 },
      ),
    );
    const unreadable = await service.publishSiteDesign(as_(w, w.manager), w.site);
    expect(unreadable.ok ? [] : unreadable.issues.map((i) => i.code)).toContain(
      "builder_text_contrast",
    );
  });

  // T-131c2, D-247: revisions of builder pages, kept at publish and restored into the draft.
  it("keep a revision of each changed builder page, compared and restored into the draft", async () => {
    await ready();
    const w = await world();
    const layoutWith = (text: string, extra: unknown[] = []) => ({
      sections: [
        {
          id: "sec001",
          kind: "section",
          children: [
            {
              id: "col001",
              kind: "column",
              span: { desktop: 12 },
              children: [
                { id: "wid001", kind: "widget", widget: "heading", settings: { level: 2, text } },
                ...extra,
              ],
            },
          ],
        },
      ],
    });
    const publish = async (layout: unknown, expectedVersion: number) => {
      ok(
        await service.saveSitePagesDraft(
          as_(w, w.manager),
          w.site,
          { pages: [{ ...about(), layout }] },
          { expectedVersion },
        ),
      );
      ok(await service.publishSiteDesign(as_(w, w.manager), w.site));
    };
    const pageId = about().id;
    await publish(layoutWith("Our hours"), 0);
    // Publishing the same layout again keeps no new revision.
    await publish(layoutWith("Our hours"), 0);
    await publish(
      layoutWith("Opening hours", [
        { id: "wid002", kind: "widget", widget: "search", settings: {} },
      ]),
      0,
    );
    const list = ok(await service.listPageRevisions(as_(w, w.manager), w.site, pageId));
    expect(list.map((r) => [r.revision, r.title])).toEqual([
      [2, "About the invented archive"],
      [1, "About the invented archive"],
    ]);
    const first = ok(await service.readPageRevision(as_(w, w.manager), w.site, pageId, "1"));
    expect(first.changes).toEqual([
      { change: "changed", id: "wid001", kind: "widget", widget: "heading" },
      { change: "added", id: "wid002", kind: "widget", widget: "search" },
    ]);
    // Restored into the draft, never live.
    expect(
      codes(
        await service.restorePageRevision(as_(w, w.manager), w.site, pageId, 1, {
          expectedVersion: 3,
        }),
      ),
    ).toEqual(["version_conflict"]);
    expect(
      ok(
        await service.restorePageRevision(as_(w, w.manager), w.site, pageId, 1, {
          // The page's own version (T-208c): saved twice.
          expectedVersion: 2,
        }),
      ),
    ).toEqual({ version: 3 });
    const draft = ok(await service.readSiteDesignDraft(as_(w, w.manager), w.site)).pages;
    expect(JSON.stringify(draft)).toContain("Our hours");
    expect(JSON.stringify(ok(await service.readSitePages(as_(w, w.manager), w.site)))).toContain(
      "Opening hours",
    );
    ok(await service.publishSiteDesign(as_(w, w.manager), w.site));
    expect(
      ok(await service.listPageRevisions(as_(w, w.manager), w.site, pageId)).map((r) => r.revision),
    ).toEqual([3, 2, 1]);
    // Nobody else's, and nothing that isn't there.
    expect(codes(await service.listPageRevisions(as_(w, w.cataloger), w.site, pageId))).toEqual([
      "unknown_site",
    ]);
    expect(codes(await service.readPageRevision(as_(w, w.manager), w.site, pageId, 9))).toEqual([
      "unknown_revision",
    ]);
    expect(codes(await service.readPageRevision(as_(w, w.root), w.otherSite, pageId, 1))).toEqual([
      "unknown_revision",
    ]);
    // Only the last 50 a page are kept.
    const layout = JSON.parse(
      JSON.stringify(
        ok(await service.readPageRevision(as_(w, w.manager), w.site, pageId, 3)).layout,
      ),
    ) as never;
    for (let i = 0; i < 50; i += 1) {
      await s.owner.transaction((tx) =>
        insertPageRevisions(tx, w.org, w.site, [{ id: pageId, title: "About", layout }], w.root),
      );
    }
    const kept = ok(await service.listPageRevisions(as_(w, w.manager), w.site, pageId));
    expect([kept.length, kept[0]?.revision, kept.at(-1)?.revision]).toEqual([50, 53, 4]);
    // The restore log can't be changed or emptied.
    await expect(
      s.owner.execute(sql`DELETE FROM public.site_page_revision_events`),
    ).rejects.toThrow(/never changed or emptied/);
  });

  // T-199d, D-634: a whole site moved to Blueprint's page format, and back a page at a time.
  it("move to Blueprint's format, live and in draft, keeping what was live as a revision", async () => {
    await ready();
    const w = await world();
    const who = as_(w, w.manager);
    const pageId = about().id;
    const heading = (text: string) => [{ type: "heading", level: 2, text }];
    const layout = {
      sections: [
        {
          id: "sec001",
          kind: "section",
          children: [
            {
              id: "col001",
              kind: "column",
              span: { desktop: 12 },
              children: [{ id: "wid001", kind: "widget", widget: "logo", settings: {} }],
            },
          ],
        },
      ],
    };
    ok(
      await service.saveSitePagesDraft(
        who,
        w.site,
        { pages: [about(heading("Our hours"))] },
        { expectedVersion: 0 },
      ),
    );
    ok(
      await service.saveSiteHeaderFooterDraft(
        who,
        w.site,
        { header: { blocks: [], layout }, footer: { blocks: heading("Visit") } },
        { expectedVersion: 0 },
      ),
    );
    ok(await service.publishSiteDesign(who, w.site));
    // A draft on top of what is live, and a saved template.
    const live = ok(await service.readSitePages(who, w.site));
    ok(
      await service.saveSitePagesDraft(
        who,
        w.site,
        { pages: [about(heading("New hours"))] },
        { expectedVersion: 0 },
      ),
    );
    const section = JSON.parse(JSON.stringify(layout).replace('"logo"', '"divider"')) as unknown;
    ok(
      await service.saveBuilderTemplate(who, w.site, {
        name: "A line",
        kind: "section",
        layout: section,
      }),
    );

    // Only by someone who manages the site.
    expect(codes(await service.moveSiteToBlueprint(as_(w, w.cataloger), w.site))).toEqual([
      "unknown_site",
    ]);
    expect(codes(await service.moveSiteToBlueprint(as_(w, w.root), "nowhere"))).toEqual([
      "unknown_site",
    ]);

    expect(ok(await service.moveSiteToBlueprint(who, w.site))).toEqual({
      pages: 1,
      draftPages: 1,
      templates: 1,
      parts: ["header"],
      kept: [],
    });
    const now = ok(await service.readSitePages(who, w.site));
    expect(now.version).toBe(live.version + 1);
    expect(now.pages.pages[0]).toMatchObject({ blocks: [], blueprint: { v: 1 } });
    expect(JSON.stringify(now)).toContain("Our hours");
    const hf = ok(await service.readSiteHeaderFooter(who, w.site)).headerFooter;
    expect(JSON.stringify(hf.header)).toContain("site-logo");
    expect(hf.footer).toEqual({ blocks: heading("Visit") });
    // Live at once, so the header's next kept version, by whoever last changed it (T-209b).
    const versions = ok(await service.listSiteHeaderVersions(who, w.site)).versions;
    expect(versions.map((v) => [v.version, v.live])).toEqual([
      [2, true],
      [1, false],
    ]);
    const templates = ok(await service.listBuilderTemplates(who, w.site));
    expect(templates).toMatchObject([{ name: "A line", kind: "section", blueprint: { v: 1 } }]);
    expect(templates[0]).not.toHaveProperty("layout");

    // Nothing left to move; and the draft, started before, still publishes.
    expect(ok(await service.moveSiteToBlueprint(who, w.site))).toEqual({
      pages: 0,
      draftPages: 0,
      templates: 0,
      parts: [],
      kept: [],
    });
    ok(await service.publishSiteDesign(who, w.site));
    expect(JSON.stringify(ok(await service.readSitePages(who, w.site)))).toContain("New hours");

    // The page as it was before the move can be read, and put back.
    const list = ok(await service.listPageRevisions(who, w.site, pageId));
    expect(list.map((r) => r.revision)).toEqual([2, 1]);
    expect(ok(await service.readPageRevision(who, w.site, pageId, 1))).toMatchObject({
      layout: { sections: [{}] },
    });
    expect(ok(await service.readPageRevision(who, w.site, pageId, 2))).toMatchObject({
      blueprint: { v: 1 },
      changes: [],
    });
    ok(
      await service.restorePageRevision(who, w.site, pageId, 1, {
        expectedVersion: ok(await service.readSitePage(who, w.site, pageId)).version,
      }),
    );
    const draft = JSON.stringify(ok(await service.readSiteDesignDraft(who, w.site)).pages);
    expect(draft).toContain("Our hours");
    expect(draft).not.toContain("blueprint");

    // A template says one thing or the other, and a section template is one section.
    const template = (body: object) =>
      service.saveBuilderTemplate(who, w.site, { name: "X", kind: "section", ...body });
    const element = { id: "a", elType: "container", settings: {}, elements: [] };
    expect(
      codes(await template({ layout: section, blueprint: { v: 1, elements: [element] } })),
    ).toEqual(["two_layouts"]);
    expect(codes(await template({ blueprint: { v: 1, elements: [] } }))).toEqual([
      "invalid_template",
    ]);
    ok(await template({ blueprint: { v: 1, elements: [element] } }));
  });

  it("move by themselves in the background job, as whoever published them (S-999)", async () => {
    await ready();
    const { moveSitesToBlueprint } = await import("./site-blueprint-move.js");
    const w = await world();
    const who = as_(w, w.manager);
    const id = "0b5c1a52-6a0e-4a7e-8f0e-3f1f5a6b7c81";
    ok(
      await service.saveSitePagesDraft(
        who,
        w.site,
        {
          pages: [
            {
              id,
              title: "Visit us",
              address: "/visit",
              blocks: [{ type: "heading", level: 2, text: "Our hours" }],
            },
          ],
        },
        { expectedVersion: 0 },
      ),
    );
    ok(await service.publishSiteDesign(who, w.site));
    const history = async () =>
      (
        await s.writer.rows<{ n: number }>(sql`
          SELECT count(*)::int AS n FROM public.site_design_publications
          WHERE site_id = ${w.site}::uuid`)
      )[0]?.n;
    const before = await history();

    const problems: unknown[] = [];
    expect(await moveSitesToBlueprint(s.writer, (e) => problems.push(e))).toBeGreaterThanOrEqual(1);
    expect(problems).toEqual([]);
    const now = ok(await service.readSitePages(who, w.site));
    expect(now.pages.pages[0]).toMatchObject({ id, address: "/visit", blocks: [] });
    expect(now.pages.pages[0]).toHaveProperty("blueprint");
    expect(JSON.stringify(now)).toContain("Our hours");
    // The page as it was can be put back; nobody is said to have published anything.
    expect(ok(await service.listPageRevisions(who, w.site, id)).length).toBeGreaterThanOrEqual(1);
    expect(await history()).toBe(before);
    const [row] = await s.writer.rows<{ by: string }>(sql`
      SELECT changed_by::text AS by FROM public.site_pages WHERE site_id = ${w.site}::uuid`);
    expect(row?.by).toBe(w.manager);

    // Once is enough.
    await moveSitesToBlueprint(s.writer, (e) => problems.push(e));
    expect(ok(await service.readSitePages(who, w.site)).version).toBe(now.version);
    expect(problems).toEqual([]);
  });

  it("hold a page of Blueprint's editor to the theme while Advanced design is off", async () => {
    await ready();
    const w = await world();
    const who = as_(w, w.manager);
    const save = async (title_color: string, expectedVersion: number) => {
      const elements = [
        {
          id: "s1",
          elType: "container",
          settings: {},
          elements: [
            {
              id: "w1",
              elType: "widget",
              widgetType: "heading",
              settings: { title: "A", title_color },
            },
          ],
        },
      ];
      ok(
        await service.saveSitePagesDraft(
          who,
          w.site,
          { pages: [{ ...about(), blueprint: { v: 1, elements } }] },
          { expectedVersion },
        ),
      );
      return service.publishSiteDesign(who, w.site);
    };
    const refused = await save("#ff0000", 0);
    expect(refused.ok ? [] : refused.issues.map((i) => [i.code, i.path.join(".")])).toEqual([
      ["advanced_design_off", "pages.0.blueprint.elements.0.elements.0.settings.title_color"],
    ]);
    ok(await save("globals/link", 1));
  });

  it("refuse to publish while the live logo's description says nothing", async () => {
    await ready();
    const w = await world();
    await insertSiteLogo(s.owner, {
      organizationId: w.org,
      siteId: w.site,
      id: newRecordId(),
      sha256: "a".repeat(64),
      size: 100,
      mediaType: "image/png",
      width: 10,
      height: 10,
      description: "logo.png",
      setBy: actorOf(w.root),
      version: 1,
    });
    const menus = { main: [{ label: "Home", link: { type: "home" } }], footer: [] };
    ok(await service.saveSiteMenusDraft(as_(w, w.manager), w.site, menus, { expectedVersion: 0 }));
    const refused = await service.publishSiteDesign(as_(w, w.manager), w.site);
    expect(refused.ok ? [] : refused.issues.map((i) => [i.code, ...i.path])).toEqual([
      ["image_description_unhelpful", "logo", "description"],
    ]);
    await s.owner.execute(sql`
      UPDATE public.site_logos SET description = 'Invented County Historical Society',
        version = version + 1
      WHERE site_id = ${w.site}::uuid`);
    expect(ok(await service.publishSiteDesign(as_(w, w.manager), w.site))).toEqual({
      published: ["menus"],
    });
  });
});

describe("a site's header and footer (T-084f1, D-161)", () => {
  const PAGE = "0b6e4a8e-6f1d-4c3a-9b2e-1d5f7a9c3e21";

  it("are a draft until published, then live; their page links must find a page", async () => {
    await ready();
    const w = await world();
    expect(ok(await service.readSiteHeaderFooter(as_(w, w.manager), w.site))).toEqual({
      headerFooter: { header: { blocks: [] }, footer: { blocks: [] } },
      version: 0,
    });
    const document = {
      header: { blocks: [{ type: "text", paragraphs: ["Since 1909"] }] },
      footer: {
        blocks: [
          {
            type: "links",
            items: [{ label: "About", link: { type: "page", pageId: PAGE } }],
          },
        ],
      },
    };
    expect(
      codes(
        await service.saveSiteHeaderFooterDraft(as_(w, w.manager), w.site, document, {
          expectedVersion: 0,
        }),
      ),
    ).toEqual(["unknown_page"]);
    ok(
      await service.saveSitePagesDraft(
        as_(w, w.manager),
        w.site,
        { pages: [{ id: PAGE, title: "Visit", address: "/visit", blocks: [] }] },
        { expectedVersion: 0 },
      ),
    );
    const draft = ok(
      await service.saveSiteHeaderFooterDraft(as_(w, w.manager), w.site, document, {
        expectedVersion: 0,
      }),
    );
    expect([draft.version, draft.basedOn]).toEqual([1, 0]);
    expect(
      ok(await service.readSiteDesignDraft(as_(w, w.manager), w.site)).headerFooter?.headerFooter,
    ).toEqual(draft.headerFooter);
    expect(ok(await service.publishSiteDesign(as_(w, w.manager), w.site)).published).toEqual([
      "header_footer",
      "pages",
    ]);
    const live = ok(await service.readSiteHeaderFooter(as_(w, w.manager), w.site));
    expect([live.version, live.headerFooter]).toEqual([1, draft.headerFooter]);
    // Taking the page off while the footer links to it is refused at publish.
    ok(
      await service.saveSitePagesDraft(
        as_(w, w.manager),
        w.site,
        { pages: [] },
        { expectedVersion: 0 },
      ),
    );
    expect(codes(await service.publishSiteDesign(as_(w, w.manager), w.site))).toEqual([
      "unknown_page",
    ]);
  });

  it("never lose the header's main menu, by whatever way they are saved (T-206a)", async () => {
    await ready();
    const w = await world();
    const built = (...elements: object[]) => ({
      header: {
        blocks: [],
        blueprint: {
          v: 1,
          elements: [{ id: "row1", elType: "container", settings: {}, elements }],
        },
      },
      footer: { blocks: [] },
    });
    const logo = { id: "logo1", elType: "widget", widgetType: "site-logo", settings: {} };
    const draft = ok(
      await service.saveSiteHeaderFooterDraft(as_(w, w.manager), w.site, built(logo), {
        expectedVersion: 0,
      }),
    );
    const row = draft.headerFooter.header.blueprint?.elements[0];
    expect(row?.elements.map((el) => ("widgetType" in el ? el.widgetType : el.elType))).toEqual([
      "site-logo",
      "nav-menu",
    ]);
    // A draft from before the rule gets it back when it is published.
    const older = JSON.stringify(built(logo));
    await s.owner.execute(sql`
      UPDATE public.site_design_drafts SET document = ${older}::jsonb, version = version + 1,
             changed_at = clock_timestamp()
      WHERE site_id = ${w.site}::uuid AND part = 'header_footer'`);
    ok(await service.publishSiteDesign(as_(w, w.manager), w.site));
    const live = ok(await service.readSiteHeaderFooter(as_(w, w.manager), w.site));
    expect(JSON.stringify(live.headerFooter)).toContain('"nav-menu"');
  });

  it("keep how the record pages are arranged, unless the save says otherwise (T-205f)", async () => {
    await ready();
    const w = await world();
    let version = 0;
    const save = async (document: unknown) => {
      const saved = await service.saveSiteHeaderFooterDraft(as_(w, w.manager), w.site, document, {
        expectedVersion: version,
      });
      if (saved.ok) version = saved.value.version;
      return saved;
    };
    const every = PAGE_PARTS.entity.map((p) => ({ part: p.key }));
    // A locked part left out or switched off is refused, and so is one just forgotten.
    const left = (part: string) => every.filter((p) => p.part !== part);
    expect(codes(await save({ pageParts: { entity: left("related") } }))).toEqual([
      "locked_element",
    ]);
    expect(
      codes(
        await save({ pageParts: { entity: [...left("related"), { part: "related", off: true }] } }),
      ),
    ).toEqual(["locked_element"]);
    expect(codes(await save({ pageParts: { entity: left("subjects") } }))).toEqual([
      "part_left_out",
    ]);
    // A link added to a page is checked as the footer's are.
    const to = (link: object) => ({ block: { type: "links", items: [{ label: "x", link }] } });
    expect(
      codes(
        await save({
          pageParts: { entity: [...every, to({ type: "record", recordId: newRecordId() })] },
        }),
      ),
    ).toEqual(["unknown_record"]);
    expect(
      codes(await save({ pageParts: { entity: [...every, to({ type: "page", pageId: PAGE })] } })),
    ).toEqual(["unknown_page"]);

    const entity = [...left("subjects"), { part: "subjects", off: true }];
    ok(await save({ pageParts: { entity } }));
    // The header saved by a screen that knows nothing of it: the draft's, then the live one's.
    const header = { blocks: [{ type: "text", paragraphs: ["Since 1909"] }] };
    expect(ok(await save({ header })).headerFooter.pageParts).toEqual({ entity });
    ok(await service.publishSiteDesign(as_(w, w.manager), w.site));
    version = 0;
    expect(ok(await save({ header })).headerFooter.pageParts).toEqual({ entity });
    expect(ok(await save({ header, pageParts: null })).headerFooter.pageParts).toBeUndefined();
  });

  it("refuse images, other organizations' records, and anyone but the site's managers", async () => {
    await ready();
    const w = await world();
    const save = (user: UserId, site: SiteId, document: unknown) =>
      service.saveSiteHeaderFooterDraft(as_(w, user), site, document, { expectedVersion: 0 });
    expect(
      codes(
        await save(w.manager, w.site, {
          header: { blocks: [{ type: "image", recordId: newRecordId(), description: "x" }] },
        }),
      ),
    ).toEqual(["not_here"]);
    expect(
      codes(
        await save(w.manager, w.site, {
          footer: {
            blocks: [
              {
                type: "links",
                items: [{ label: "x", link: { type: "record", recordId: newRecordId() } }],
              },
            ],
          },
        }),
      ),
    ).toEqual(["unknown_record"]);
    for (const [user, site] of [
      [w.cataloger, w.site],
      [w.manager, w.otherSite],
      [w.manager, newSiteId()],
    ] as const) {
      expect(codes(await service.readSiteHeaderFooter(as_(w, user), site))).toEqual([
        "unknown_site",
      ]);
      expect(codes(await save(user, site, {}))).toEqual(["unknown_site"]);
    }
  });
});

describe("the fields a site hides (T-082a, D-164, D-026)", () => {
  const field = (key: string, visibility: "public" | "staff" = "public") => ({
    key,
    label: `The ${key}`,
    kind: key === "rights" ? "rights" : "text",
    required: false,
    repeatable: false,
    visibility,
    inherited: false,
  });
  async function templateIn(w: World, makerVisibility: "public" | "staff" = "public") {
    ok(
      await insertTemplateVersion(s.owner, {
        key: "t-item",
        organizationId: w.org,
        label: "Invented item",
        appliesTo: ["object"],
        fields: [
          field("description"),
          field("maker", makerVisibility),
          field("rights"),
          field("valuation", "staff"),
        ],
      }),
    );
  }

  it("list the organization's templates with their public fields, and nothing hidden at first", async () => {
    await ready();
    const w = await world();
    await templateIn(w);
    const read = ok(await service.readSiteFieldDisplay(as_(w, w.manager), w.site));
    expect(read.display).toEqual({ hidden: {} });
    expect(read.version).toBe(0);
    expect(read.templates).toEqual([
      {
        key: "t-item",
        label: "Invented item",
        fields: [
          { key: "description", label: "The description", hideable: true },
          { key: "maker", label: "The maker", hideable: true },
          { key: "rights", label: "The rights", hideable: false },
        ],
      },
    ]);
  });

  it("are a draft until published, then live and versioned, published with the rest", async () => {
    await ready();
    const w = await world();
    await templateIn(w);
    const draft = ok(
      await service.saveSiteFieldDisplayDraft(
        as_(w, w.manager),
        w.site,
        { hidden: { "t-item": ["maker", "description"] } },
        { expectedVersion: 0 },
      ),
    );
    expect(draft).toMatchObject({
      display: { hidden: { "t-item": ["description", "maker"] } },
      version: 1,
      basedOn: 0,
    });
    expect(ok(await service.readSiteFieldDisplay(as_(w, w.manager), w.site)).version).toBe(0);
    const read = ok(await service.readSiteDesignDraft(as_(w, w.manager), w.site));
    expect(read.fieldDisplay?.display).toEqual(draft.display);
    expect(
      codes(
        await service.saveSiteFieldDisplayDraft(
          as_(w, w.manager),
          w.site,
          { hidden: {} },
          { expectedVersion: 0 },
        ),
      ),
    ).toEqual(["version_conflict"]);
    expect(ok(await service.publishSiteDesign(as_(w, w.manager), w.site))).toEqual({
      published: ["page_templates"],
    });
    const live = ok(await service.readSiteFieldDisplay(as_(w, w.manager), w.site));
    expect(live.version).toBe(1);
    expect(live.display).toEqual(draft.display);
    expect(
      ok(await service.readSiteDesignDraft(as_(w, w.manager), w.site)).fieldDisplay,
    ).toBeNull();
    // The other site of the organization hides nothing.
    expect(ok(await service.readSiteFieldDisplay(as_(w, w.root), w.otherSite)).display).toEqual({
      hidden: {},
    });
    // Showing everything again is the next version.
    ok(
      await service.saveSiteFieldDisplayDraft(
        as_(w, w.manager),
        w.site,
        { hidden: {} },
        { expectedVersion: 0 },
      ),
    );
    ok(await service.publishSiteDesign(as_(w, w.manager), w.site));
    expect(ok(await service.readSiteFieldDisplay(as_(w, w.manager), w.site))).toMatchObject({
      display: { hidden: {} },
      version: 2,
    });
  });

  it("refuse staff fields, the rights statement, and other organizations' templates, and store nothing", async () => {
    await ready();
    const w = await world();
    const other = await world();
    await templateIn(w);
    const save = (hidden: unknown) =>
      service.saveSiteFieldDisplayDraft(as_(w, w.manager), w.site, hidden, { expectedVersion: 0 });
    expect(codes(await save({ hidden: { "t-item": ["valuation"] } }))).toEqual(["staff_field"]);
    expect(codes(await save({ hidden: { "t-item": ["rights"] } }))).toEqual([
      "rights_always_shown",
    ]);
    expect(codes(await save({ hidden: { "t-item": ["nothing"] } }))).toEqual(["unknown_field"]);
    // Another organization's template answers exactly as a missing one.
    await templateIn(other);
    const theirs = await service.saveSiteFieldDisplayDraft(
      as_(other, other.manager),
      other.site,
      { hidden: { "t-item": ["maker"] } },
      { expectedVersion: 0 },
    );
    expect(theirs.ok).toBe(true);
    const w2 = await world();
    expect(
      codes(
        await service.saveSiteFieldDisplayDraft(
          as_(w2, w2.manager),
          w2.site,
          { hidden: { "t-item": ["maker"] } },
          { expectedVersion: 0 },
        ),
      ),
    ).toEqual(["unknown_template"]);
    expect(codes(await save({ shown: { "t-item": ["valuation"] } }))).toEqual(["unknown_key"]);
    const paths = await save({ hidden: { "t-item": ["maker", "valuation"] } });
    expect(paths.ok ? [] : paths.issues.map((i) => i.path)).toEqual([
      ["display", "hidden", "t-item", 1],
    ]);
    expect(
      ok(await service.readSiteDesignDraft(as_(w, w.manager), w.site)).fieldDisplay,
    ).toBeNull();
  });

  it("drop at publish what no longer applies, and refuse to publish over a live change", async () => {
    await ready();
    const w = await world();
    await templateIn(w);
    ok(
      await service.saveSiteFieldDisplayDraft(
        as_(w, w.manager),
        w.site,
        { hidden: { "t-item": ["description", "maker"] } },
        { expectedVersion: 0 },
      ),
    );
    // The maker field is made staff meanwhile: hiding it would change nothing.
    await templateIn(w, "staff");
    ok(await service.publishSiteDesign(as_(w, w.manager), w.site));
    expect(ok(await service.readSiteFieldDisplay(as_(w, w.manager), w.site)).display).toEqual({
      hidden: { "t-item": ["description"] },
    });
    ok(
      await service.saveSiteFieldDisplayDraft(
        as_(w, w.manager),
        w.site,
        { hidden: {} },
        { expectedVersion: 0 },
      ),
    );
    await s.owner.execute(sql`
      UPDATE public.site_field_displays SET document = '{"hidden":{}}'::jsonb,
        version = version + 1, changed_at = clock_timestamp()
      WHERE site_id = ${w.site}::uuid`);
    expect(codes(await service.publishSiteDesign(as_(w, w.manager), w.site))).toEqual([
      "published_changed",
    ]);
    await expect(
      s.owner.execute(sql`
        UPDATE public.site_field_displays SET version = version + 2, changed_at = clock_timestamp()
        WHERE site_id = ${w.site}::uuid`),
    ).rejects.toMatchObject({ constraint: "site_field_displays_version" });
    // A stored document core refuses is never used as it is.
    await s.owner.execute(sql`
      UPDATE public.site_field_displays SET document = '{"hidden":{"t-item":"maker"}}'::jsonb,
        version = version + 1, changed_at = clock_timestamp()
      WHERE site_id = ${w.site}::uuid`);
    expect(codes(await service.readSiteFieldDisplay(as_(w, w.manager), w.site))).toEqual([
      "unreadable_field_display",
    ]);
  });

  it("are for the site's managers only; another site, another organization's and none answer alike", async () => {
    await ready();
    const w = await world();
    const other = await world();
    for (const [user, site] of [
      [w.cataloger, w.site],
      [w.manager, w.otherSite],
      [w.manager, other.site],
      [w.manager, newSiteId()],
    ] as const) {
      expect(codes(await service.readSiteFieldDisplay(as_(w, user), site))).toEqual([
        "unknown_site",
      ]);
      expect(
        codes(
          await service.saveSiteFieldDisplayDraft(
            as_(w, user),
            site,
            { hidden: {} },
            { expectedVersion: 0 },
          ),
        ),
      ).toEqual(["unknown_site"]);
    }
  });
});

describe("a site's search and sharing settings (T-088c1, D-169)", () => {
  it("reach the public reader with only the keys 0517 names (S-274, T-124i, S-161)", async () => {
    await ready();
    const w = await world();
    ok(
      await service.saveSiteSearch(
        as_(w, w.manager),
        w.site,
        { indexing: "allow", description: "Invented." },
        { expectedVersion: 0 },
      ),
    );
    const icon = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    // Written directly, as a later setting would be: only the named keys pass.
    await s.owner.execute(
      sql`UPDATE public.site_search_settings
          SET document = document || ${JSON.stringify({
            favicon: icon,
            exhibitionHistory: true,
            categoryIcons: { photograph: "camera" },
            secret: "not for the public",
          })}::jsonb,
              version = version + 1, changed_at = clock_timestamp()
          WHERE organization_id = ${w.org}::uuid AND site_id = ${w.site}::uuid`,
    );
    const [row] = await s.reader.rows<{ settings: unknown }>(
      sql`SELECT public.public_site_search(${w.org}::uuid, ${w.site}::uuid) AS settings`,
    );
    expect(row?.settings).toEqual({
      indexing: "allow",
      description: "Invented.",
      favicon: icon,
      exhibitionHistory: true,
      categoryIcons: { photograph: "camera" },
    });
  });

  it("start as the defaults, are saved from the version read and live at once", async () => {
    await ready();
    const w = await world();
    expect(ok(await service.readSiteSearch(as_(w, w.manager), w.site))).toEqual({
      settings: { indexing: "allow", description: "" },
      version: 0,
    });
    const saved = ok(
      await service.saveSiteSearch(
        as_(w, w.manager),
        w.site,
        { indexing: "ask_not", description: "  Photographs of an invented harbour.  " },
        { expectedVersion: 0 },
      ),
    );
    expect(saved).toEqual({
      settings: { indexing: "ask_not", description: "Photographs of an invented harbour." },
      version: 1,
    });
    expect(ok(await service.readSiteSearch(as_(w, w.manager), w.site))).toEqual(saved);
    // The public reader sees the two settings only, through its function.
    const [row] = await s.reader.rows<{ settings: unknown }>(
      sql`SELECT public.public_site_search(${w.org}::uuid, ${w.site}::uuid) AS settings`,
    );
    expect(row?.settings).toEqual(saved.settings);
    const [none] = await s.reader.rows<{ settings: unknown }>(
      sql`SELECT public.public_site_search(${w.org}::uuid, ${w.otherSite}::uuid) AS settings`,
    );
    expect(none?.settings).toBeNull();
    await expect(
      s.reader.rows(sql`SELECT * FROM public.site_search_settings`),
    ).rejects.toMatchObject({ code: "42501" });
    // A stale version, a bad one, and core's refusals.
    expect(
      codes(
        await service.saveSiteSearch(
          as_(w, w.manager),
          w.site,
          { indexing: "allow", description: "" },
          { expectedVersion: 0 },
        ),
      ),
    ).toEqual(["version_conflict"]);
    expect(
      codes(
        await service.saveSiteSearch(
          as_(w, w.manager),
          w.site,
          { indexing: "allow", description: "" },
          { expectedVersion: "1" },
        ),
      ),
    ).toEqual(["invalid_version"]);
    const refused = await service.saveSiteSearch(
      as_(w, w.manager),
      w.site,
      { indexing: "hide", description: "Two\nlines", extra: true },
      { expectedVersion: 1 },
    );
    expect(refused.ok ? [] : refused.issues.map((i) => [i.path.join("."), i.code])).toEqual([
      ["settings.extra", "unknown_key"],
      ["settings.indexing", "invalid_indexing"],
      ["settings.description", "not_one_line"],
    ]);
  });

  it("never use a stored document core refuses, and keep their version steps", async () => {
    await ready();
    const w = await world();
    ok(
      await service.saveSiteSearch(
        as_(w, w.manager),
        w.site,
        { indexing: "allow", description: "An invented archive." },
        { expectedVersion: 0 },
      ),
    );
    await expect(
      s.owner.execute(sql`
        UPDATE public.site_search_settings SET version = version + 2, changed_at = clock_timestamp()
        WHERE site_id = ${w.site}::uuid`),
    ).rejects.toMatchObject({ constraint: "site_search_settings_version" });
    await s.owner.execute(sql`
      UPDATE public.site_search_settings SET document = '{"indexing":"maybe","description":""}'::jsonb,
        version = version + 1, changed_at = clock_timestamp()
      WHERE site_id = ${w.site}::uuid`);
    expect(codes(await service.readSiteSearch(as_(w, w.manager), w.site))).toEqual([
      "unreadable_search_settings",
    ]);
  });

  it("are for the site's managers only; another site, another organization's and none answer alike", async () => {
    await ready();
    const w = await world();
    const other = await world();
    for (const [user, site] of [
      [w.cataloger, w.site],
      [w.manager, w.otherSite],
      [w.manager, other.site],
      [w.manager, newSiteId()],
      [w.manager, "not-a-site"],
    ] as const) {
      expect(codes(await service.readSiteSearch(as_(w, user), site))).toEqual(["unknown_site"]);
      expect(
        codes(
          await service.saveSiteSearch(
            as_(w, user),
            site,
            { indexing: "allow", description: "" },
            { expectedVersion: 0 },
          ),
        ),
      ).toEqual(["unknown_site"]);
    }
    // A system manager may manage any of the organization's sites.
    expect(ok(await service.readSiteSearch(as_(w, w.root), w.otherSite)).version).toBe(0);
  });
});
