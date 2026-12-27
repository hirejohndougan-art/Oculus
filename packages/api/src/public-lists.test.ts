// The public pages' lists read together (review run 3, S-1421): the records
// of a page of Browse, the home page and search are asked for in a few
// statements, not a dozen each, and answer exactly what each record's own
// read answers. A page drawn while its pictures couldn't be read isn't saved
// for the next visitors. Every record is invented.
import { readFileSync, readdirSync, renameSync } from "node:fs";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  readPublicRecord,
  readPublicRecords,
  sql,
  MAX_PUBLIC_RECORDS,
  type Database,
  type Queryable,
} from "@oculus/db";
import { newRecordId, type RecordId } from "@oculus/core";
import { makeJpeg } from "../../service/src/images.fixtures.js";
import {
  hasPhpCurl,
  listOnBrowse,
  makeSavedFront,
  type SavedFront,
} from "./saved-front.fixtures.js";
import {
  INC,
  makeAs,
  makeObject,
  makeWorld,
  ok,
  publishAs,
  type World,
} from "./staff-api.fixtures.js";
import { clearCardCopies } from "./static-cache.js";

/** `db` with its statements counted. */
function counted(db: Database): { readonly db: Database; count(): number } {
  let n = 0;
  const count = <T extends Queryable>(q: T): T =>
    new Proxy(q, {
      get(target, name) {
        const value: unknown = Reflect.get(target, name);
        if (typeof value !== "function") return value;
        if (name === "transaction") {
          return (work: (tx: Queryable) => Promise<unknown>, ...rest: unknown[]) =>
            (value as (...a: unknown[]) => unknown).call(
              target,
              (tx: Queryable) => work(count(tx)),
              ...rest,
            );
        }
        return (...args: unknown[]) => {
          if (name === "rows" || name === "execute") n += 1;
          return (value as (...a: unknown[]) => unknown).apply(target, args);
        };
      },
    });
  return { db: count(db), count: () => n };
}

describe("records read together", () => {
  let w: World;
  const ids: RecordId[] = [];
  beforeAll(async () => {
    w = await makeWorld();
    const as = { organizationId: w.a, actor: `user:${w.root}` as never };
    for (const template of ["t-object", "t-unit"]) {
      ok(
        await w.service.saveDublinCoreMapping(
          as,
          template,
          {
            entries: [
              { field: "rights", term: "rights" },
              ...(template === "t-object" ? [{ field: "note", term: "description" }] : []),
            ],
          },
          { expectedVersion: 0 },
        ),
      );
    }
    for (let i = 0; i < 24; i += 1) {
      const { id } = await makeObject(w, w.a, w.a1, `Invented thing ${String(i)}`);
      await publishAs(w, w.a, id);
      ids.push(id as RecordId);
    }
    // One of each that may not be shown, or only in part.
    const box = await makeAs(w, w.a, w.a1, {
      kind: "archival_unit",
      level: "series",
      title: "An invented series",
      templateKey: "t-unit",
      fields: { rights: { uri: INC } },
    });
    await publishAs(w, w.a, box);
    const draft = await makeObject(w, w.a, w.a1, "An invented draft");
    const elsewhere = await makeObject(w, w.a, w.a2, "On the other site");
    await publishAs(w, w.a, elsewhere.id);
    const theirs = await makeObject(w, w.b, w.b1, "Another organization's");
    await publishAs(w, w.b, theirs.id);
    const gone = await makeObject(w, w.a, w.a1, "Withdrawn since");
    await publishAs(w, w.a, gone.id);
    ok(await w.service.withdraw(as, gone.id as never, { expectedVersion: 2 }));
    ids.push(
      box as RecordId,
      ...([draft.id, elsewhere.id, theirs.id, gone.id] as RecordId[]),
      newRecordId(),
    );
  }, 120_000);
  afterAll(async () => {
    await w.db.close();
    await w.testDb.drop();
  });
  const options = { baseUrl: "https://archives.example.org/records/" };

  it("answers what each one's own read answers, and leaves out those it refuses", async () => {
    const together = await readPublicRecords(w.db, w.a, w.a1, [...ids, ...ids], options);
    const alone = new Map<string, unknown>();
    for (const id of ids) {
      const one = await readPublicRecord(w.db, w.a, w.a1, id, options);
      if (one.ok) alone.set(id, one.value);
    }
    expect(alone.size).toBe(25);
    expect([...together.keys()].sort()).toEqual([...alone.keys()].sort());
    for (const [id, output] of together) expect(output).toEqual(alone.get(id));
  });

  it("hides what the site hides from every one of them", async () => {
    const as = { organizationId: w.a, actor: `user:${w.root}` as never };
    ok(
      await w.service.saveSiteFieldDisplayDraft(
        as,
        w.a1,
        { hidden: { "t-object": ["note"] } },
        { expectedVersion: 0 },
      ),
    );
    ok(await w.service.publishSiteDesign(as, w.a1));
    const together = await readPublicRecords(w.db, w.a, w.a1, ids, options);
    expect(together.size).toBe(25);
    for (const [id, output] of together) {
      const one = await readPublicRecord(w.db, w.a, w.a1, id, options);
      expect(one).toEqual({ ok: true, value: output });
    }
  });

  it("asks the database a few things for a page, not a dozen for each record", async () => {
    const watched = counted(w.db);
    await readPublicRecords(watched.db, w.a, w.a1, ids.slice(0, 24), options);
    // The transaction's own, two pages of records, the day, one template's two.
    expect(watched.count()).toBeLessThanOrEqual(9);
  });

  it("refuses more than a page could ask for, and reads nothing for none", async () => {
    const watched = counted(w.db);
    expect((await readPublicRecords(watched.db, w.a, w.a1, [], options)).size).toBe(0);
    expect(watched.count()).toBe(0);
    const many = Array.from({ length: MAX_PUBLIC_RECORDS + 1 }, () => newRecordId());
    await expect(readPublicRecords(w.db, w.a, w.a1, many, options)).rejects.toBeInstanceOf(
      RangeError,
    );
    await expect(readPublicRecords(w.db, w.a, w.a1, ids, {} as never)).rejects.toBeInstanceOf(
      RangeError,
    );
  });
});

/** A front whose Browse lists one invented photograph, with its picture. */
async function frontWithPhoto(): Promise<{ readonly f: SavedFront; readonly photo: string }> {
  const f = await makeSavedFront({ env: { OCULUS_IMAGE_WORK: "in-process" } });
  const photo = await makeAs(f.w, f.w.a, f.w.a1, {
    kind: "digital_asset",
    mediaType: "image/jpeg",
    title: "An invented photograph",
    templateKey: "t-asset",
    fields: { rights: { uri: INC } },
  });
  const sent = await f.staff(f.w.root, "POST", `/api/records/${photo}/files`, makeJpeg(60, 40), {
    "x-oculus-file-name": "invented.jpg",
    "if-match": '"v1"',
  });
  expect(sent.status, sent.body).toBe(201);
  await publishAs(f.w, f.w.a, photo);
  await listOnBrowse(f, [photo]);
  clearCardCopies(f.web);
  return { f, photo };
}

describe.skipIf(!hasPhpCurl())("a page whose pictures couldn't be read", () => {
  let f: SavedFront;
  beforeAll(async () => {
    ({ f } = await frontWithPhoto());
  }, 180_000);
  afterAll(async () => {
    await f.close();
  });

  it("past the end of a list, a person reads the site's page-not-found page (S-1426)", async () => {
    const unknown = await f.ask("/archives/nothing-here");
    for (const uri of [
      "/archives/browse?page=99",
      "/archives/browse?page=x",
      "/archives/search?q=a&page=x",
      "/archives/newspapers/none",
    ]) {
      const asked = await f.ask(uri);
      expect([uri, asked.status, asked.headers.get("content-type")]).toEqual([
        uri,
        404,
        "text/html; charset=utf-8",
      ]);
      expect(asked.body).toBe(unknown.body);
      const data = await f.ask(uri, { accept: "application/json" });
      expect([uri, data.status, data.body]).toEqual([uri, 404, '{"error":"not_found"}']);
    }
    // Neither the admin's own addresses, nor one of them saved.
    const admin = await f.ask("/api/nothing", { accept: "text/html" });
    expect([admin.status, admin.body]).toEqual([404, '{"error":"not_found"}']);
    expect(f.pages()).toEqual([]);
  });

  it("isn't saved for the next visitors", async () => {
    const picture = /<img[^>]*\/site\/images\//;
    await f.w.db.execute(
      sql`ALTER FUNCTION public.public_record_files(uuid, uuid, uuid) RENAME TO invented_away`,
    );
    try {
      const first = await f.ask("/archives/browse");
      expect([first.status, first.body.includes("An invented photograph")]).toEqual([200, true]);
      expect(first.body).not.toMatch(picture);
      expect(f.pages()).toEqual([]);
    } finally {
      await f.w.db.execute(
        sql`ALTER FUNCTION public.invented_away(uuid, uuid, uuid) RENAME TO public_record_files`,
      );
    }
    const next = await f.ask("/archives/browse");
    expect([next.status, next.saved]).toEqual([200, false]);
    expect(next.body).toMatch(picture);
  });
});

// A missed picture keeps every page from being saved for a minute, so each
// case has a server of its own.
describe.skipIf(!hasPhpCurl())("a record's own page, its picture missing just then", () => {
  const picture = /<img[^>]*\/files\//;
  let f: SavedFront;
  let uri = "";
  let photo = "";
  beforeEach(async () => {
    ({ f, photo } = await frontWithPhoto());
    uri = `/archives/records/${photo}`;
  }, 180_000);
  afterEach(async () => {
    await f.close();
  });

  it("isn't saved when the file can't be read", async () => {
    // The one copy of the picture, put away before anything has read it.
    const stored = readdirSync(f.env.OCULUS_FILES_DIR ?? "", {
      recursive: true,
      withFileTypes: true,
    })
      .filter((e) => e.isFile())
      .map((e) => join(e.parentPath, e.name))
      .find((path) => readFileSync(path).equals(Buffer.from(makeJpeg(60, 40))));
    if (stored === undefined) throw new Error("no stored picture");
    renameSync(stored, `${stored}.away`);
    const missed = await f.ask(uri);
    expect([missed.status, picture.test(missed.body)]).toEqual([200, false]);
    expect(f.pages()).toEqual([]);
    renameSync(`${stored}.away`, stored);
    expect((await f.ask(uri)).body).toMatch(picture);
  });

  it("isn't saved while its size-limited public copy is still to be made", async () => {
    // Saved when all is well.
    const well = await f.ask(uri);
    expect([well.status, picture.test(well.body)]).toEqual([200, true]);
    expect(f.pages()).toHaveLength(1);
    clearCardCopies(f.web);
    expect(f.pages()).toEqual([]);
    ok(await f.w.service.setImageRights(f.as, { recordId: photo }, { largestSide: 800 }));
    clearCardCopies(f.web);
    const waiting = await f.ask(uri);
    expect([waiting.status, picture.test(waiting.body)]).toEqual([200, false]);
    expect(f.pages()).toEqual([]);
  });
});
