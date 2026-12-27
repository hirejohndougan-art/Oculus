/**
 * The invented site scripts/shared-host-pages.mjs measures (review run 3):
 * one organization with a site at /archives/, its records (some with a
 * picture), subjects and one signed-in manager. Built through the service as
 * staff would, so the pages read what a real site's pages read.
 */
import { newSiteId } from "@oculus/core";
import {
  grantPublicReaderRole,
  grantWriterRole,
  insertTemplateVersion,
  openDatabase,
  sql,
} from "@oculus/db";
import { openFileStore } from "@oculus/service";
import { FAKE_TEST_SECRET_KEY } from "../../db/src/second-factor.fixtures.js";
import { testServerUrl } from "../../db/src/test-database.fixtures.js";
import {
  actorOf,
  atLocalHour,
  field,
  fullSession,
  makeWorld,
  ok,
  type World,
} from "./staff-api.fixtures.js";

export { FAKE_TEST_SECRET_KEY };

export interface InventedHost {
  readonly w: World;
  readonly writerUrl: string;
  readonly readerUrl: string;
  /** A manager's session, for staff requests. */
  readonly token: string;
  readonly records: readonly string[];
  readonly pictured: readonly string[];
  /** A collection of 60, half of them with a scan. */
  readonly collection: string;
  close(): Promise<void>;
}

const STREETS = ["Quay", "Mill", "Station", "Orchard", "Lantern", "Bayou", "Ferry", "School"];

async function* oneChunk(bytes: Uint8Array): AsyncIterable<Uint8Array> {
  await Promise.resolve();
  yield bytes;
}

/** `records` records, every `pictureEvery`th a picture made of `jpeg(n)`. */
export async function inventedHost(input: {
  readonly filesDir: string;
  readonly records: number;
  readonly pictureEvery: number;
  readonly jpeg: (n: number) => Uint8Array;
}): Promise<InventedHost> {
  const store = await openFileStore({ dir: input.filesDir, maxFileBytes: 32 * 1024 * 1024 });
  const w = await makeWorld({ files: store });
  const bound = await w.service.bindFileStore();
  if (!bound.ok) throw new Error(JSON.stringify(bound.problem));
  await atLocalHour(w.db, w.a, 9);
  const mark = newSiteId().slice(0, 8);
  const roles = { writer: `oculus_host_writer_${mark}`, reader: `oculus_host_reader_${mark}` };
  const server = openDatabase(testServerUrl(), { max: 1 });
  try {
    for (const role of Object.values(roles)) {
      await server.transaction(async (q) => {
        await q.rows(sql`SELECT set_config('oculus_test.role', ${role}, true)`);
        await q.execute(sql`DO $$ BEGIN
          EXECUTE format('CREATE ROLE %I LOGIN', current_setting('oculus_test.role'));
        END $$`);
      });
    }
  } finally {
    await server.close();
  }
  await w.db.transaction(async (q) => {
    await grantWriterRole(q, roles.writer);
    await grantPublicReaderRole(q, roles.reader);
  });
  const as = { organizationId: w.a, actor: actorOf(w.root) };
  ok(
    await insertTemplateVersion(w.db, {
      key: "t-paper",
      organizationId: w.a,
      label: "Paper",
      appliesTo: ["archival_unit", "object", "digital_asset"],
      fields: [
        field("rights", "rights"),
        field("description", "text"),
        field("kind", "text"),
        field("day", "text"),
        field("about", "text", { repeatable: true }),
      ],
    }),
  );
  const entries = [
    { field: "rights", term: "rights" },
    { field: "description", term: "description" },
    { field: "kind", term: "type" },
    { field: "day", term: "date" },
    { field: "about", term: "subject" },
  ];
  ok(
    await w.service.saveDublinCoreMapping(
      as,
      "t-paper",
      { entries },
      {
        expectedVersion: 0,
      },
    ),
  );
  const rights = { uri: "http://rightsstatements.org/vocab/InC/1.0/" };
  const { record: unit } = ok(
    await w.service.createRecord(
      { ...as, siteId: w.a1 },
      {
        kind: "archival_unit",
        level: "collection",
        title: "The invented street collection",
        templateKey: "t-paper",
        fields: { rights },
      },
    ),
  );
  ok(await w.service.publish(as, unit.id, { expectedVersion: 1 }));
  const records: string[] = [];
  const pictured: string[] = [];
  for (let n = 1; n <= input.records; n += 1) {
    const picture = n % input.pictureEvery === 0;
    const street = STREETS[n % STREETS.length] ?? "Quay";
    const { record } = ok(
      await w.service.createRecord(
        { ...as, siteId: w.a1 },
        {
          kind: picture ? "digital_asset" : "object",
          // The first are in a collection, some with a scan of their own.
          ...(n > 90
            ? {}
            : picture
              ? { representsId: records[records.length - 1] }
              : { parentId: unit.id }),
          ...(picture ? { mediaType: "image/jpeg" } : {}),
          title: `Invented ${street} Street ${picture ? "photograph" : "ledger"} ${String(n)}`,
          templateKey: "t-paper",
          fields: {
            rights,
            description: `An invented note about ${street} Street. `.repeat(12).trim(),
            kind: picture ? "Image" : "Text",
            day: String(1880 + (n % 90)),
            about: [`${street} Street`, `Invented families ${String(n % 40)}`],
          },
        },
      ),
    );
    const id = record.id;
    if (picture) {
      const received = await store.receive(w.a, oneChunk(input.jpeg(n)), {
        signal: new AbortController().signal,
        usedBytes: 0,
        maxBytes: 32 * 1024 * 1024,
      });
      if (!received.ok) throw new Error(received.code);
      ok(
        await w.service.attachFile(as, id, received.file, {
          expectedVersion: 1,
          name: `invented-${String(n)}.jpg`,
        }),
      );
      pictured.push(id);
    }
    ok(await w.service.publish(as, id, { expectedVersion: 1 }));
    records.push(id);
  }
  // As a server that has run a while: the planner knows its tables.
  await w.db.execute(sql`ANALYZE`);
  const url = (role: string) => {
    const at = new URL(w.testDb.url);
    at.username = role;
    return at.toString();
  };
  return {
    w,
    writerUrl: url(roles.writer),
    readerUrl: url(roles.reader),
    token: (await fullSession(w.db, w.root, w.a)).token,
    records,
    pictured,
    collection: unit.id,
    async close() {
      await w.db.close();
    },
  };
}
