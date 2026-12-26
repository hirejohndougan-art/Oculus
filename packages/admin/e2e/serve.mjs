// The end-to-end server: a throwaway PostgreSQL (scripts/test-database.mjs),
// migrated, with one invented organization, one site, an object template
// with its Dublin Core mapping (D-096, T-050e), one invented record, a volunteer (cataloger) and an editor (reviewer: may
// publish and read history), neither of whom has set up two-step sign-in;
// then the admin's server (the built packages) on
// http://localhost:OCULUS_E2E_PORT serving the built admin. Writes the
// invented addresses, password and record title to OCULUS_E2E_SEED for the
// tests. Everything is stopped and deleted on SIGTERM or SIGINT.
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { newOrganizationId, newRecordId } from "@oculus/core";
import {
  acceptInvitation,
  createFirstSystemAdmin,
  createInvitation,
  grantPublicReaderRole,
  insertIdentifierType,
  insertOrganization,
  insertTemplateVersion,
  migrate,
  openDatabase,
  sql,
  writeDublinCoreMapping,
} from "@oculus/db";
import { buildAdminServer } from "@oculus/api";
import { createService } from "@oculus/service";
import { findPostgresBin, startTestDatabase } from "../../../scripts/test-database.mjs";

const PASSWORD = "Invented river bend lantern 2026";
const port = Number(process.env.OCULUS_E2E_PORT ?? "4173");
const seedFile = process.env.OCULUS_E2E_SEED;
if (seedFile === undefined) throw new Error("OCULUS_E2E_SEED is not set");

const database = startTestDatabase({ bin: findPostgresBin() });
// Uploaded files go to a fresh folder of this run's own, deleted on stop:
// never OCULUS_FILES_DIR from the environment, which may be a real install's
// (D-086, review B1).
const filesDir = mkdtempSync(join(tmpdir(), "oculus-e2e-files-"));
let app;
let db;
let reader;
const stop = async () => {
  try {
    await app?.close();
    await reader?.close();
    await db?.close();
  } finally {
    database.stop();
    rmSync(seedFile, { force: true });
    rmSync(filesDir, { recursive: true, force: true });
    rmSync(`${seedFile}.root-recovery.json`, { force: true });
    rmSync(`${seedFile}.root-recovery.json.key`, { force: true });
    rmSync(`${seedFile}.root-recovery.json.key.used`, { force: true });
    process.exit(0);
  }
};
process.on("SIGTERM", () => void stop());
process.on("SIGINT", () => void stop());

try {
  await migrate({ connectionString: database.url });
  db = openDatabase(database.url, { max: 4 });
  const must = (result) => {
    if (!result.ok) throw new Error(JSON.stringify(result.issues ?? result));
    return result.value;
  };
  const root = must(
    await createFirstSystemAdmin(db, {
      email: "root@example.org",
      displayName: "Invented Root",
      password: PASSWORD,
    }),
  ).userId;
  const organizationId = newOrganizationId();
  must(await insertOrganization(db, { id: organizationId, name: "Invented Historical Society" }));
  const service = createService(db);
  const actor = { organizationId, actor: `user:${root}` };
  const site = must(await service.createSite(actor, { organizationId, name: "Invented Archive" }));
  const email = "volunteer@example.org";
  const box = [];
  must(
    await createInvitation(db, { organizationId, email, invitedBy: root }, (message) => {
      box.push(message);
      return Promise.resolve();
    }),
  );
  const volunteer = must(
    await acceptInvitation(db, {
      token: box[0].token,
      organizationId,
      email,
      displayName: "Ada Invented",
      password: PASSWORD,
    }),
  ).userId;
  must(
    await service.grantRole(actor, {
      userId: volunteer,
      role: "cataloger",
      siteId: site.id,
      scope: null,
    }),
  );
  // The editor: a reviewer on the site (edits, publishes, reads history).
  const editorEmail = "editor@example.org";
  must(
    await createInvitation(db, { organizationId, email: editorEmail, invitedBy: root }, (m) => {
      box.push(m);
      return Promise.resolve();
    }),
  );
  const editor = must(
    await acceptInvitation(db, {
      token: box[1].token,
      organizationId,
      email: editorEmail,
      displayName: "Grace Invented",
      password: PASSWORD,
    }),
  ).userId;
  must(
    await service.grantRole(actor, {
      userId: editor,
      role: "reviewer",
      siteId: site.id,
      scope: null,
    }),
  );
  // A third invented member for T-048's people test (people.spec.ts), so
  // resetting their two-step sign-in leaves the others' tests alone.
  const helperEmail = "helper@example.org";
  must(
    await createInvitation(db, { organizationId, email: helperEmail, invitedBy: root }, (m) => {
      box.push(m);
      return Promise.resolve();
    }),
  );
  const helper = must(
    await acceptInvitation(db, {
      token: box[2].token,
      organizationId,
      email: helperEmail,
      displayName: "Ben Invented",
      password: PASSWORD,
    }),
  ).userId;
  must(
    await service.grantRole(actor, {
      userId: helper,
      role: "cataloger",
      siteId: site.id,
      scope: null,
    }),
  );
  // A scanner on the site (attaches files to digital assets, M-002).
  const scannerEmail = "scanner@example.org";
  must(
    await createInvitation(db, { organizationId, email: scannerEmail, invitedBy: root }, (m) => {
      box.push(m);
      return Promise.resolve();
    }),
  );
  const scanner = must(
    await acceptInvitation(db, {
      token: box[3].token,
      organizationId,
      email: scannerEmail,
      displayName: "Lin Invented",
      password: PASSWORD,
    }),
  ).userId;
  must(
    await service.grantRole(actor, {
      userId: scanner,
      role: "scanner",
      siteId: site.id,
      scope: null,
    }),
  );
  // A fifth invented member for T-062's idle sign-out test (idle.spec.ts),
  // so its session's sign-out leaves the others' tests alone.
  const idleEmail = "idle@example.org";
  must(
    await createInvitation(db, { organizationId, email: idleEmail, invitedBy: root }, (m) => {
      box.push(m);
      return Promise.resolve();
    }),
  );
  const idler = must(
    await acceptInvitation(db, {
      token: box[4].token,
      organizationId,
      email: idleEmail,
      displayName: "Cy Invented",
      password: PASSWORD,
    }),
  ).userId;
  must(
    await service.grantRole(actor, {
      userId: idler,
      role: "cataloger",
      siteId: site.id,
      scope: null,
    }),
  );
  // An object template and one invented record on the site.
  const field = (key, label, kind, extra = {}) => ({
    key,
    label,
    kind,
    required: false,
    repeatable: false,
    visibility: "public",
    inherited: false,
    ...extra,
  });
  must(
    await insertTemplateVersion(db, {
      key: "object",
      organizationId,
      label: "Object",
      appliesTo: ["object"],
      fields: [
        field("rights", "Rights statement", "rights", {
          help: "A rightsstatements.org or Creative Commons address.",
        }),
        field("description", "Description", "long_text"),
        field("date", "Date", "date"),
        field("shelf", "Shelf location", "text", { visibility: "staff" }),
      ],
    }),
  );
  // Its mapping, as setup stores the starter template's: without one no
  // public site would show the record once published.
  must(
    await writeDublinCoreMapping(
      db,
      {
        template: "object",
        organizationId,
        entries: [
          { field: "rights", term: "rights" },
          { field: "description", term: "description" },
          { field: "date", term: "date" },
        ],
      },
      0,
      root,
    ),
  );
  // S-570: one invented page and a saved header, so the phone check can open
  // the page builder and the header and footer builders (drafts only).
  const pageId = newRecordId();
  must(
    await service.saveSitePagesDraft(
      actor,
      site.id,
      {
        pages: [
          {
            id: pageId,
            title: "About the invented archive",
            address: "/about",
            blocks: [],
            // A builder page: two columns side by side on a desktop.
            layout: {
              sections: [
                {
                  id: "sec001",
                  kind: "section",
                  children: [
                    {
                      id: "col001",
                      kind: "column",
                      span: { desktop: 6 },
                      children: [
                        {
                          id: "wid001",
                          kind: "widget",
                          widget: "heading",
                          settings: { level: 2, text: "Opening hours, invented" },
                        },
                      ],
                    },
                    {
                      id: "col002",
                      kind: "column",
                      span: { desktop: 6 },
                      children: [{ id: "wid002", kind: "widget", widget: "search", settings: {} }],
                    },
                  ],
                },
              ],
            },
          },
        ],
      },
      { expectedVersion: 0 },
    ),
  );
  must(
    await service.saveSiteHeaderFooterDraft(
      actor,
      site.id,
      {
        header: { blocks: [{ type: "text", paragraphs: ["Since 1909, invented"] }] },
        footer: { blocks: [{ type: "heading", level: 3, text: "Visit us" }] },
      },
      { expectedVersion: 0 },
    ),
  );
  const recordTitle = "Invented depot lantern";
  must(
    await service.createRecord(
      { ...actor, siteId: site.id },
      {
        kind: "object",
        title: recordTitle,
        templateKey: "object",
        fields: {
          rights: { uri: "http://rightsstatements.org/vocab/InC/1.0/" },
          description: "A tin lantern from an invented depot.",
          date: "1909~",
        },
      },
    ),
  );
  // A digital asset template and one invented asset (no files yet).
  must(
    await insertTemplateVersion(db, {
      key: "photo",
      organizationId,
      label: "Photograph",
      appliesTo: ["digital_asset"],
      fields: [field("rights", "Rights statement", "rights"), field("caption", "Caption", "text")],
    }),
  );
  const assetTitle = "Invented depot photograph";
  must(
    await service.createRecord(
      { ...actor, siteId: site.id },
      {
        kind: "digital_asset",
        mediaType: "image/png",
        title: assetTitle,
        templateKey: "photo",
        fields: { rights: { uri: "http://rightsstatements.org/vocab/InC/1.0/" } },
      },
    ),
  );
  // T-073's intake test: an agent template, one invented donor (an agent
  // record) and the accession number type.
  must(
    await insertTemplateVersion(db, {
      key: "agent",
      organizationId,
      label: "Person or organization",
      appliesTo: ["agent"],
      fields: [field("biography", "Biography", "long_text")],
    }),
  );
  const donorName = "Invented Marsh family";
  must(
    await service.createRecord(
      { ...actor, siteId: site.id },
      { kind: "agent", agentType: "family", title: donorName, templateKey: "agent", fields: {} },
    ),
  );
  must(
    await db.transaction((q) =>
      insertIdentifierType(q, {
        organizationId,
        key: "accession_number",
        label: "Accession number",
        uniqueness: "all_time",
        public: false,
      }),
    ),
  );
  // A sixth invented member, a cataloger, for S-310's Collections test
  // (collections.spec.ts), so its sign-in leaves the others' alone.
  const archivistEmail = "archivist@example.org";
  must(
    await createInvitation(db, { organizationId, email: archivistEmail, invitedBy: root }, (m) => {
      box.push(m);
      return Promise.resolve();
    }),
  );
  const archivist = must(
    await acceptInvitation(db, {
      token: box[5].token,
      organizationId,
      email: archivistEmail,
      displayName: "Dee Invented",
      password: PASSWORD,
    }),
  ).userId;
  must(
    await service.grantRole(actor, {
      userId: archivist,
      role: "cataloger",
      siteId: site.id,
      scope: null,
    }),
  );
  // S-310's Collections screen: an archival template and one invented fonds
  // with a series holding an item.
  must(
    await insertTemplateVersion(db, {
      key: "unit",
      organizationId,
      label: "Archival description",
      appliesTo: ["archival_unit"],
      fields: [
        field("scope", "Scope and content", "long_text"),
        // Names for the guided spreadsheet import to match (T-186).
        field("creator", "Creator", "record_link", { recordKinds: ["agent"] }),
        field("subjects", "Subjects", "controlled_term", { repeatable: true }),
      ],
    }),
  );
  const collectionTitle = "Invented Depot Company records";
  const unit = async (title, level, parentId) =>
    must(
      await service.createRecord(
        { ...actor, siteId: site.id },
        {
          kind: "archival_unit",
          title,
          level,
          templateKey: "unit",
          fields: {},
          ...(parentId === undefined ? {} : { parentId }),
        },
      ),
    ).record.id;
  const fondsId = await unit(collectionTitle, "fonds");
  const seriesId = await unit("Invented timetables", "series", fondsId);
  await unit("Invented timetable, 1909", "item", seriesId);
  const origin = `http://localhost:${String(port)}`;
  // The site's public pages, on this machine's other name (T-199e): read
  // through a connection of their own, which may read nothing else.
  const publicOrigin = `http://127.0.0.1:${String(port)}`;
  await db.execute(sql`CREATE ROLE oculus_e2e_reader LOGIN`);
  await db.transaction((q) => grantPublicReaderRole(q, "oculus_e2e_reader"));
  const readerUrl = new globalThis.URL(database.url);
  readerUrl.username = "oculus_e2e_reader";
  reader = openDatabase(readerUrl.toString(), { max: 2 });
  app = await buildAdminServer({
    db,
    publicDb: reader,
    // The Subjects page's counts (T-205e), worked out in the background.
    countsDb: db,
    env: {
      NODE_ENV: "test",
      OCULUS_ORIGINS: `${origin},${publicOrigin}`,
      OCULUS_PUBLIC_SITES: `${publicOrigin}=${site.id}`,
      OCULUS_ADMIN_ORIGIN: origin,
      // A fresh random key for this throwaway run only; never stored.
      OCULUS_SECRET_KEY: randomBytes(32).toString("base64url"),
      OCULUS_FILES_DIR: filesDir,
    },
    adminDir: join(import.meta.dirname, "..", "dist"),
    // Every test signs in from 127.0.0.1 within the same minute or so: the
    // per-address limit on sign-in posts (60 a minute, D-081) is raised for
    // this run only, so the tenth test isn't refused for the first nine.
    signIn: { rateLimits: { credentials: 600 } },
    log: () => undefined,
  });
  await app.listen({ host: "127.0.0.1", port });
  writeFileSync(
    seedFile,
    JSON.stringify({
      email,
      editorEmail,
      scannerEmail,
      password: PASSWORD,
      siteName: "Invented Archive",
      pageId,
      recordTitle,
      assetTitle,
      collectionTitle,
      archivistEmail,
      // T-048's people screens: the system manager signs in too.
      rootEmail: "root@example.org",
      organizationName: "Invented Historical Society",
      helperName: "Ben Invented",
      donorName,
      idleEmail,
      // T-062's idle test moves its session's times back (as the owner),
      // the server-side half of its fake clock. A throwaway local database.
      databaseUrl: database.url,
    }),
  );
} catch (error) {
  console.error(error);
  await stop();
}
