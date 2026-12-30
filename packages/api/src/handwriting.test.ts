// Handwriting read on another computer and checked by a person (T-217,
// D-1475), against a fresh migrated database: a set goes out with its
// pictures, what comes back is a draft no page and no search holds, and only
// a person's approval makes it the page's text, with its errors counted.
// Every record, picture and word is invented; no reader is run here.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createService,
  openFileStore,
  type HandwritingPageView,
  type RecordService,
} from "@oculus/service";
import { sql } from "@oculus/db";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { decodeJpeg, makeJpeg } from "../../service/src/images.fixtures.js";
import { handwritingApiRoutes } from "./handwriting-api.js";
import { actorOf, makeAs, makeObject, makeWorld, ok, type World } from "./staff-api.fixtures.js";
import { ZipReader } from "./update-zip.js";

let w: World;
let service: RecordService;
let dir: string;
let letter: string;
let scan: string;
let fileId: string;

const as = (who = w.root) => ({ organizationId: w.a, actor: actorOf(who) });
const codes = (result: { ok: boolean; issues?: readonly { code: string }[] }) =>
  result.issues?.map((i) => i.code) ?? [];
const READING = {
  engine: "kraken 7.3 (old hand)",
  width: 1200,
  height: 900,
  lines: [
    { text: "Deer Ada", box: [100, 100, 400, 60], sure: 60 },
    { text: "the zzbayou rose", box: [100, 200, 600, 60], sure: 91 },
  ],
};
const add = async () =>
  ok(await service.addHandwritingPages(as(), w.a1, { recordId: letter, languages: "eng" }));
const pageIn = async (state: string) => {
  const [page] = ok(await service.siteHandwriting(as(), w.a1, state)).pages;
  if (page === undefined) throw new Error(`no page is ${state}`);
  return page;
};
/** A page with a draft, and the version a person opens. */
async function drafted(): Promise<HandwritingPageView["page"]> {
  await add();
  const { id } = await pageIn("waiting");
  ok(await service.takeHandwritingReading(as(), w.a1, id, READING));
  return ok(await service.handwritingPage(as(), w.a1, id)).page;
}
/** Whether staff search finds the scan by these words. */
const foundBy = async (words: string) =>
  JSON.stringify(ok(await service.searchRecords(as(), words))).includes(scan);
const texts = () =>
  w.db.rows<{ text: string; source: string; public: boolean; words: string | null }>(sql`
    SELECT t.text, t.source, t.public, d.words FROM public.file_texts t
    LEFT JOIN public.file_text_words d USING (organization_id, file_id, page)`);

beforeAll(async () => {
  w = await makeWorld();
  dir = mkdtempSync(join(tmpdir(), "oculus-t217-"));
  const store = await openFileStore({ dir });
  service = createService(w.db, { files: store });
  const bound = await service.bindFileStore();
  if (!bound.ok) throw new Error("not bound");
  letter = (await makeObject(w, w.a, w.a1, "An invented letter")).id;
  scan = await makeAs(w, w.a, w.a1, {
    kind: "digital_asset",
    title: "Scan of an invented letter",
    templateKey: "t-asset",
    mediaType: "image/jpeg",
    represents: letter,
    fields: {},
  });
  const received = await store.receive(
    w.a,
    (async function* () {
      await Promise.resolve();
      yield makeJpeg(1200, 900);
    })(),
  );
  if (!received.ok) throw new Error(received.code);
  ok(
    await service.attachFile(as(), scan as never, received.file, {
      name: "letter.jpg",
      expectedVersion: 1,
    }),
  );
  fileId = ok(await service.listFiles(as(), scan as never))[0]?.id ?? "";
}, 120_000);

afterAll(async () => {
  await w.db.close();
  await w.testDb.drop();
  rmSync(dir, { recursive: true, force: true });
});

beforeEach(async () => {
  await w.db.execute(sql`DELETE FROM public.handwriting_pages`);
  await w.db.execute(sql`DELETE FROM public.file_texts`);
});

describe("choosing pages", () => {
  it("adds an item's scans once, and none a person has already checked", async () => {
    expect(await add()).toEqual({ added: 1, pictures: 1 });
    expect(await add()).toEqual({ added: 0, pictures: 1 });
  });

  it("goes on to the pictures past the first 200 the next time (S-2041)", async () => {
    // A long diary: 205 more pictures of the same scan, made in the database alone.
    await w.db.execute(sql`
      INSERT INTO public.stored_files (organization_id, id, record_id, sha256, byte_size,
        media_type, original_name, created_by, created_at)
      SELECT f.organization_id, gen_random_uuid(), f.record_id,
             encode(sha256(('page ' || n)::bytea), 'hex'), 100, 'image/jpeg', 'page.jpg',
             f.created_by, f.created_at
      FROM public.stored_files f, generate_series(1, 205) AS n WHERE f.id = ${fileId}::uuid`);
    try {
      expect(await add()).toEqual({ added: 200, pictures: 200 });
      expect((await add()).added).toBe(6);
      expect((await add()).added).toBe(0);
    } finally {
      await w.db.execute(sql`DELETE FROM public.handwriting_pages`);
      await w.db.execute(sql`DELETE FROM public.stored_files WHERE byte_size = 100`);
    }
  });

  it("adds none a person has already checked", async () => {
    await add();
    const page = await pageIn("waiting");
    expect([page.recordId, page.shownRecordId, page.shownTitle, page.fileName]).toEqual([
      scan,
      letter,
      "An invented letter",
      "letter.jpg",
    ]);
    ok(await service.removeHandwritingPage(as(), w.a1, page.id));
    ok(
      await service.saveFileText(
        as(),
        scan,
        fileId,
        1,
        { text: "By hand", languages: "eng" },
        {
          expectedVersion: 0,
        },
      ),
    );
    expect(await add()).toEqual({ added: 0, pictures: 1 });
  });

  it("is refused for another site's record, one without pictures, and unknown languages", async () => {
    const to = (siteId: string, request: object) =>
      service.addHandwritingPages(as(), siteId, request);
    expect(codes(await to(w.a2, { recordId: letter }))).toEqual(["unknown_record"]);
    const bare = (await makeObject(w, w.a, w.a1, "An invented lantern")).id;
    expect(codes(await to(w.a1, { recordId: bare }))).toEqual(["no_pictures"]);
    expect(codes(await to(w.a1, { recordId: letter, languages: "english" }))).toEqual([
      "invalid_languages",
    ]);
  });

  it("is only for people who may edit the site's whole catalog", async () => {
    await add();
    const { id } = await pageIn("waiting");
    for (const who of [w.reader, w.donor]) {
      expect(codes(await service.siteHandwriting(as(who), w.a1))).toEqual(["unknown_site"]);
      expect(codes(await service.handwritingPicture(as(who), w.a1, id))).toEqual(["unknown_site"]);
      expect(codes(await service.takeHandwritingReading(as(who), w.a1, id, READING))).toEqual([
        "unknown_site",
      ]);
    }
    expect(codes(await service.handwritingPage(as(), w.a2, id))).toEqual(["unknown_page"]);
  });
});

describe("a set for the other computer", () => {
  it("holds the waiting pages' pictures and a list of them, and changes nothing", async () => {
    await add();
    const { id } = await pageIn("waiting");
    const route = handwritingApiRoutes({
      service,
      log: () => undefined,
      signedIn: (_bucket, _unsafe, handler) => (request, reply) =>
        Promise.resolve(handler(request, reply, { context: as() } as never)),
    }).find((r) => r.path.endsWith("/sets/:set"));
    const ask = (set: string) => {
      const status = { code: 200 };
      const reply = { status: (code: number) => (status.code = code) };
      return Promise.resolve(
        route?.handler({ params: { siteId: w.a1, set }, query: {} } as never, reply as never),
      ).then((answer) => ({ answer, status: status.code }));
    };
    const { answer } = await ask("1");
    const { body } = answer as { body: Uint8Array };
    const file = join(dir, "set.zip");
    const { writeFileSync } = await import("node:fs");
    writeFileSync(file, body);
    const zip = await ZipReader.open(file);
    try {
      expect(zip.entries.map((e) => e.name).sort()).toEqual(["pages.json", `pictures/${id}.jpg`]);
    } finally {
      await zip.close();
    }
    expect((await pageIn("waiting")).version).toBe(1);
    expect((await ask("2")).status).toBe(409);
    const picture = ok(await service.handwritingPicture(as(), w.a1, id));
    const { width, height } = decodeJpeg(picture.jpeg);
    expect([width, height]).toEqual([1200, 900]);
  });
});

describe("what comes back", () => {
  it("is a draft: no page's text, and found by no search", async () => {
    const page = await drafted();
    expect([page.state, page.engine]).toEqual(["draft", READING.engine]);
    expect(await texts()).toEqual([]);
    expect(await foundBy("zzbayou")).toBe(false);
    // Read again, the new reading takes its place, until a person has begun.
    const again = { ...READING, engine: "kraken 7.3 (other hand)" };
    ok(await service.takeHandwritingReading(as(), w.a1, page.id, again));
    const now = ok(await service.handwritingPage(as(), w.a1, page.id)).page;
    expect(now.engine).toBe(again.engine);
    ok(
      await service.saveHandwritingLines(as(), w.a1, page.id, {
        lines: [{ from: 0, text: "Dear Ada" }],
        expectedVersion: now.version,
      }),
    );
    expect(codes(await service.takeHandwritingReading(as(), w.a1, page.id, READING))).toEqual([
      "being_checked",
    ]);
    expect(await texts()).toEqual([]);
  });

  it("is refused when it isn't a reading, or is for no page here", async () => {
    await add();
    const { id } = await pageIn("waiting");
    expect(codes(await service.takeHandwritingReading(as(), w.a1, id, { lines: [] }))).toEqual([
      "invalid_engine",
    ]);
    expect(codes(await service.takeHandwritingReading(as(), w.a1, scan, READING))).toEqual([
      "unknown_page",
    ]);
    expect((await pageIn("waiting")).id).toBe(id);
  });
});

describe("a person's check", () => {
  const CORRECTED = [
    { from: 0, text: "Dear Ada" },
    { from: 1, text: "the zzbayou rose" },
    { from: null, text: "last night" },
  ];

  it("makes it the page's text, a person's, staff only unless they say otherwise", async () => {
    const page = await drafted();
    const approve = (request: object, who = w.root) =>
      service.approveHandwriting(as(who), w.a1, page.id, request);
    expect(codes(await approve({ lines: CORRECTED, public: false, expectedVersion: 1 }))).toEqual([
      "version_conflict",
    ]);
    const good = { lines: CORRECTED, public: false, expectedVersion: page.version };
    expect(codes(await approve({ ...good, lines: [] }))).toEqual(["nothing_left"]);
    expect(codes(await approve({ ...good, public: undefined }))).toEqual(["invalid_request"]);
    const done = ok(await approve(good));
    expect(done.page.state).toBe("approved");
    // "Deer" for "Dear", and "last night" missed: one change and eleven more letters.
    expect(done.page.errors).toEqual({
      characters: 36,
      wrongCharacters: 12,
      words: 7,
      wrongWords: 3,
    });
    const [text] = await texts();
    expect([text?.text, text?.source, text?.public]).toEqual([
      "Dear Ada\nthe zzbayou rose\nlast night",
      "person",
      false,
    ]);
    expect(text?.words?.split("\n")).toHaveLength(5);
    // Now, and only now, a search finds it.
    expect(await foundBy("zzbayou")).toBe(true);
    const { engines, counts } = ok(await service.siteHandwriting(as(), w.a1, "approved"));
    expect(engines).toEqual([{ ...done.page.errors, engine: READING.engine, pages: 1 }]);
    expect(counts.approved).toBe(1);
    // Judged once.
    expect(codes(await approve({ ...good, expectedVersion: done.page.version }))).toEqual([
      "not_a_draft",
    ]);
  });

  it("shows it to the public only when someone who may publish says so", async () => {
    const page = await drafted();
    const request = { lines: CORRECTED, public: true, expectedVersion: page.version };
    expect(
      codes(await service.approveHandwriting(as(w.cataloger), w.a1, page.id, request)),
    ).toEqual(["not_permitted"]);
    expect(await texts()).toEqual([]);
    ok(await service.approveHandwriting(as(), w.a1, page.id, request));
    expect((await texts())[0]?.public).toBe(true);
  });

  it("can throw a reading out, and the page can be read again", async () => {
    const page = await drafted();
    const done = ok(
      await service.rejectHandwriting(as(), w.a1, page.id, {
        note: "Too faint",
        expectedVersion: page.version,
      }),
    );
    expect([done.page.state, done.page.note]).toEqual(["rejected", "Too faint"]);
    expect(await texts()).toEqual([]);
    expect(await add()).toEqual({ added: 1, pictures: 1 });
  });

  it("can never be left out: the database keeps a machine's draft from being judged by nobody", async () => {
    const page = await drafted();
    await expect(
      w.db.execute(sql`UPDATE public.handwriting_pages SET state = 'approved'
        WHERE id = ${page.id}::uuid`),
    ).rejects.toThrow();
  });
});
