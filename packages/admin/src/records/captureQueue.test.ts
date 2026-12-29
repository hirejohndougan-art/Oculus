// @vitest-environment jsdom
// Quick capture's queue (T-145c, D-337): photos and drafts wait in the
// browser until the server has them; a loss of signal loses nothing, a page
// closed half-way never makes a record twice, a refusal is kept for the
// person to see, and only the signed-in person's entries are kept or sent.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SITE_1, fakeServer } from "../testing.fixtures";
import {
  MAX_AGE_MS,
  MAX_FAILURES,
  stopCaptureSends,
  clearCaptureQueue,
  MAX_ENTRIES,
  QueueFullError,
  discard,
  enqueue,
  entriesOf,
  keepOnly,
  retry,
  sendQueue,
  type NewEntry,
} from "./captureQueue";
import { memoryStore } from "./captureQueue.fixtures";

const ME = "00000000-0000-4000-8000-0000000000ff";
const OTHER = "00000000-0000-4000-8000-0000000000ee";
const ITEM = "11111111-1111-4111-8111-111111111111";
const NEW_ITEM = "22222222-2222-4222-8222-222222222222";
const SCAN_A = "33333333-3333-4333-8333-333333333333";
const SCAN_B = "44444444-4444-4444-8444-444444444444";

interface Upload {
  url: string;
  headers: Record<string, string>;
}

/** XMLHttpRequest answering each upload with `answer(url)`: a status, or 0 for no signal. */
function fakeXhr(answer: (url: string) => number = () => 201) {
  const sent: Upload[] = [];
  class FakeXhr {
    upload = { onprogress: null };
    status = 0;
    responseText = "";
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    onabort: (() => void) | null = null;
    private url = "";
    private headers: Record<string, string> = {};
    open(_m: string, url: string) {
      this.url = url;
    }
    setRequestHeader(name: string, value: string) {
      this.headers[name] = value;
    }
    send() {
      sent.push({ url: this.url, headers: this.headers });
      const status = answer(this.url);
      setTimeout(() => {
        if (status === 0) {
          this.onerror?.();
          return;
        }
        this.status = status;
        this.responseText = JSON.stringify(
          status < 300 ? { file: { id: "f" }, created: true } : { error: "version_conflict" },
        );
        this.onload?.();
      }, 0);
    }
    abort() {
      // Never aborted here.
    }
  }
  vi.stubGlobal("XMLHttpRequest", FakeXhr);
  return sent;
}

/** Fetch that fails as a lost signal does. */
function noSignal() {
  vi.stubGlobal(
    "fetch",
    vi.fn(() => Promise.reject(new TypeError("Failed to fetch"))),
  );
}

/** Entries still to send or to look at (a sent draft is kept, unseen, for later photos). */
const pending = (store: ReturnType<typeof memoryStore>) =>
  [...store.rows.values()].filter((e) => e.state !== "sent").length;

const base = { owner: ME, siteId: SITE_1, createdAt: Date.now(), state: "waiting" as const };

const draft = (title = "Invented tin lantern"): NewEntry => ({
  ...base,
  kind: "draft",
  title,
  record: { kind: "object", title, templateKey: "t-object", fields: {} },
});

const photo = (
  target: { recordId: string } | { draftKey: number },
  name = "front.jpg",
): NewEntry => ({
  ...base,
  kind: "photo",
  target,
  targetTitle: "Invented tin lantern",
  templateKey: "t-any",
  name,
  mediaType: "image/jpeg",
  file: new Blob(["jpeg bytes"], { type: "image/jpeg" }),
});

beforeEach(() => {
  vi.useRealTimers();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the capture queue (T-145c)", () => {
  it("keeps everything while there is no signal, then sends a draft before its photos", async () => {
    const store = memoryStore();
    const d = await enqueue(store, draft());
    await enqueue(store, photo({ draftKey: d }, "front.jpg"));
    await enqueue(store, photo({ recordId: ITEM }, "back.jpg"));

    noSignal();
    const offline = await sendQueue(store, ME);
    expect(offline).toMatchObject({ sent: 0, stopped: true });
    expect(store.rows.size).toBe(3);

    let scans = 0;
    const sent = fakeServer({
      "POST /api/records": (req) => {
        const record = (req.body as { record: { kind: string } }).record;
        if (record.kind === "object") return [201, { record: { id: NEW_ITEM }, version: 1 }];
        scans++;
        return [201, { record: { id: scans === 1 ? SCAN_A : SCAN_B }, version: 1 }];
      },
    });
    const uploads = fakeXhr();
    const online = await sendQueue(store, ME);
    expect(online).toMatchObject({ sent: 3, stopped: false });
    expect(new Set(online.records)).toEqual(new Set([NEW_ITEM, ITEM]));
    expect(pending(store)).toBe(0);
    expect(store.rows.get(d)).toMatchObject({ state: "sent", recordId: NEW_ITEM });

    const posts = sent.map((s) => s.body as { record: { kind: string; represents?: string } });
    expect(posts.map((p) => p.record.kind)).toEqual(["object", "digital_asset", "digital_asset"]);
    expect(posts[1]?.record.represents).toBe(NEW_ITEM);
    expect(posts[2]?.record.represents).toBe(ITEM);
    expect(sent.every((s) => s.headers["x-oculus-site"] === SITE_1)).toBe(true);
    expect(uploads.map((u) => u.url)).toEqual([
      `/api/records/${SCAN_A}/files`,
      `/api/records/${SCAN_B}/files`,
    ]);
    expect(uploads[0]?.headers["if-match"]).toBe('"v1"');
    // A photo taken for the draft after it was sent still goes on its record.
    await enqueue(store, photo({ draftKey: d }, "late.jpg"));
    expect(await sendQueue(store, ME)).toMatchObject({ sent: 1, records: [NEW_ITEM] });
    expect((sent.at(-1)?.body as { record: { represents: string } }).record.represents).toBe(
      NEW_ITEM,
    );
    expect(pending(store)).toBe(0);
  });

  it("never makes a record twice: a draft or scan already made is used again", async () => {
    const store = memoryStore();
    const d = await enqueue(store, draft());
    const p = await enqueue(store, photo({ draftKey: d }));
    // The page closed after the server made both, before the rest.
    const kept = store.rows.get(d);
    if (kept?.kind !== "draft") throw new Error("draft");
    await store.put({ ...kept, recordId: NEW_ITEM });
    const shot = store.rows.get(p);
    if (shot?.kind !== "photo") throw new Error("photo");
    await store.put({ ...shot, scan: { id: SCAN_A, version: 1 } });

    const sent = fakeServer({});
    const uploads = fakeXhr();
    expect(await sendQueue(store, ME)).toMatchObject({ sent: 2, stopped: false });
    expect(sent.filter((s) => s.method === "POST")).toEqual([]);
    expect(uploads.map((u) => u.url)).toEqual([`/api/records/${SCAN_A}/files`]);
    expect(pending(store)).toBe(0);
  });

  it("keeps a photo's scan record when the upload loses signal, and uploads to it later", async () => {
    const store = memoryStore();
    await enqueue(store, photo({ recordId: ITEM }));
    const sent = fakeServer({
      "POST /api/records": [201, { record: { id: SCAN_A }, version: 1 }],
    });
    fakeXhr(() => 0);
    expect(await sendQueue(store, ME)).toMatchObject({ sent: 0, stopped: true });
    const [left] = await entriesOf(store, ME);
    expect(left).toMatchObject({ kind: "photo", state: "waiting", scan: { id: SCAN_A } });

    const uploads = fakeXhr();
    expect(await sendQueue(store, ME)).toMatchObject({ sent: 1 });
    expect(sent.filter((s) => s.method === "POST")).toHaveLength(1);
    expect(uploads.map((u) => u.url)).toEqual([`/api/records/${SCAN_A}/files`]);
  });

  it("counts an upload that arrived before the signal dropped as done (412, and the file is there)", async () => {
    const store = memoryStore();
    const p = await enqueue(store, photo({ recordId: ITEM }));
    const shot = store.rows.get(p);
    if (shot?.kind !== "photo") throw new Error("photo");
    await store.put({ ...shot, scan: { id: SCAN_A, version: 1 } });
    fakeServer({ [`GET /api/records/${SCAN_A}/files`]: [200, { files: [{ id: "f" }] }] });
    fakeXhr(() => 412);
    expect(await sendQueue(store, ME)).toMatchObject({ sent: 1 });
    expect(store.rows.size).toBe(0);

    // With no file there, it is a refusal, kept for the person.
    const again = await enqueue(store, photo({ recordId: ITEM }));
    const shot2 = store.rows.get(again);
    if (shot2?.kind !== "photo") throw new Error("photo");
    await store.put({ ...shot2, scan: { id: SCAN_B, version: 1 } });
    fakeServer({ [`GET /api/records/${SCAN_B}/files`]: [200, { files: [] }] });
    fakeXhr(() => 412);
    await sendQueue(store, ME);
    expect(store.rows.get(again)).toMatchObject({ state: "refused" });
  });

  it("keeps a refused draft for the person, holds its photos, and sends the rest", async () => {
    const store = memoryStore();
    const d = await enqueue(store, draft());
    const p = await enqueue(store, photo({ draftKey: d }));
    await enqueue(store, photo({ recordId: ITEM }, "other.jpg"));
    fakeServer({
      "POST /api/records": (req) =>
        (req.body as { record: { kind: string } }).record.kind === "object"
          ? [422, { error: "invalid", issues: [] }]
          : [201, { record: { id: SCAN_A }, version: 1 }],
    });
    fakeXhr();
    expect(await sendQueue(store, ME)).toMatchObject({ sent: 1, stopped: false });
    expect(store.rows.get(d)).toMatchObject({ state: "refused" });
    expect((store.rows.get(d) as { message?: string }).message).toMatch(/didn't take this draft/);
    expect(store.rows.get(p)).toMatchObject({ state: "waiting", target: { draftKey: d } });

    // "Try again" puts it back; deleting the draft deletes its photos with it.
    await retry(store, ME, d);
    expect(store.rows.get(d)).toMatchObject({ state: "waiting" });
    expect(store.rows.get(d)).not.toHaveProperty("message");
    await discard(store, ME, d);
    expect(store.rows.has(d)).toBe(false);
    expect(store.rows.has(p)).toBe(false);
  });

  it("stops and keeps everything when the session has ended or the server is down", async () => {
    for (const status of [401, 503, 429]) {
      const store = memoryStore();
      await enqueue(store, draft());
      fakeServer({ "POST /api/records": [status, { error: "unauthenticated" }] });
      expect(await sendQueue(store, ME)).toMatchObject({ sent: 0, stopped: true });
      expect([...store.rows.values()][0]).toMatchObject({ state: "waiting" });
    }
  });

  it("sends, shows, changes and deletes only the signed-in person's entries", async () => {
    const store = memoryStore();
    const mine = await enqueue(store, draft("Mine"));
    const theirs = await enqueue(store, { ...draft("Theirs"), owner: OTHER });
    expect((await entriesOf(store, ME)).map((e) => e.key)).toEqual([mine]);
    await discard(store, ME, theirs);
    await retry(store, ME, theirs);
    expect(store.rows.has(theirs)).toBe(true);

    const sent = fakeServer({
      "POST /api/records": [201, { record: { id: NEW_ITEM }, version: 1 }],
    });
    await sendQueue(store, ME);
    expect(sent).toHaveLength(1);
    expect((sent[0]?.body as { record: { title: string } }).record.title).toBe("Mine");
    expect(store.rows.has(theirs)).toBe(true);
  });

  it("forgets other people's entries and old ones when a person's session is known", async () => {
    const store = memoryStore();
    const now = Date.now();
    const fresh = await enqueue(store, { ...draft(), createdAt: now - 1000 });
    await enqueue(store, { ...draft(), createdAt: now - MAX_AGE_MS - 1 });
    await enqueue(store, { ...draft(), createdAt: now + 2 * 24 * 60 * 60 * 1000 });
    const slightlyAhead = await enqueue(store, { ...draft(), createdAt: now + 60_000 });
    await enqueue(store, { ...draft(), owner: OTHER, createdAt: now });
    await keepOnly(store, ME, now);
    expect([...store.rows.keys()]).toEqual([fresh, slightlyAhead]);
  });

  it(`holds at most ${String(MAX_ENTRIES)} entries, and says so when the browser has no room`, async () => {
    const store = memoryStore();
    for (let i = 0; i < MAX_ENTRIES; i++) await store.add(draft());
    await expect(enqueue(store, draft())).rejects.toBeInstanceOf(QueueFullError);

    const full = memoryStore();
    full.add = () => Promise.reject(new DOMException("full", "QuotaExceededError"));
    await expect(enqueue(full, draft())).rejects.toThrow(/no room left/);
  });

  it("runs one send at a time", async () => {
    const store = memoryStore();
    await enqueue(store, draft());
    const sent = fakeServer({
      "POST /api/records": [201, { record: { id: NEW_ITEM }, version: 1 }],
    });
    const [a, b] = await Promise.all([sendQueue(store, ME), sendQueue(store, ME)]);
    expect(a).toBe(b);
    expect(sent).toHaveLength(1);
  });

  it("keeps a photo's scan record when its upload is refused, so trying again uses it", async () => {
    const store = memoryStore();
    const p = await enqueue(store, photo({ recordId: ITEM }));
    const sent = fakeServer({
      "POST /api/records": [201, { record: { id: SCAN_A }, version: 1 }],
    });
    fakeXhr(() => 415);
    await sendQueue(store, ME);
    expect(store.rows.get(p)).toMatchObject({ state: "refused", scan: { id: SCAN_A } });
    expect((store.rows.get(p) as { message?: string }).message).toMatch(/Its record was made/);
    await retry(store, ME, p);
    const uploads = fakeXhr();
    await sendQueue(store, ME);
    expect(sent.filter((s) => s.method === "POST")).toHaveLength(1);
    expect(uploads.map((u) => u.url)).toEqual([`/api/records/${SCAN_A}/files`]);
    expect(store.rows.size).toBe(0);
  });

  it("refuses a photo whose new draft was deleted, rather than keeping it forever", async () => {
    const store = memoryStore();
    const p = await enqueue(store, photo({ draftKey: 999 }));
    fakeServer({});
    await sendQueue(store, ME);
    expect(store.rows.get(p)).toMatchObject({ state: "refused" });
    expect((store.rows.get(p) as { message?: string }).message).toMatch(/draft was deleted/);
  });

  it("never writes back an entry deleted, or a queue cleared by a sign-out, while it was being sent", async () => {
    // Deleted by the person while its scan record was being made.
    const store = memoryStore();
    const p = await enqueue(store, photo({ recordId: ITEM }));
    fakeServer({
      "POST /api/records": () => {
        store.rows.delete(p);
        return [201, { record: { id: SCAN_A }, version: 1 }];
      },
    });
    const uploads = fakeXhr();
    await sendQueue(store, ME);
    expect(store.rows.size).toBe(0);
    expect(uploads).toEqual([]);

    // A sign-out while a draft was on its way: nothing is written back, the run stops.
    const second = memoryStore();
    await enqueue(second, draft());
    await enqueue(second, photo({ recordId: ITEM }));
    fakeServer({
      "POST /api/records": () => {
        void clearCaptureQueue(undefined);
        second.rows.clear();
        return [201, { record: { id: NEW_ITEM }, version: 1 }];
      },
    });
    const more = fakeXhr();
    expect(await sendQueue(second, ME)).toMatchObject({ sent: 0, stopped: true });
    expect(second.rows.size).toBe(0);
    expect(more).toEqual([]);
  });

  it("leaves the queue to another tab that is already sending it", async () => {
    const store = memoryStore();
    await enqueue(store, draft());
    vi.stubGlobal("navigator", {
      locks: { request: (_n: string, _o: object, cb: (l: null) => unknown) => cb(null) },
    });
    const sent = fakeServer({});
    expect(await sendQueue(store, ME)).toEqual({ sent: 0, stopped: false, records: [] });
    expect(sent).toEqual([]);
  });

  it("passes over one entry the server keeps failing on, and refuses it after a few runs", async () => {
    const store = memoryStore();
    const big = await enqueue(store, photo({ recordId: ITEM }, "huge.jpg"));
    await enqueue(store, photo({ recordId: ITEM }, "small.jpg"));
    let scans = 0;
    fakeServer({
      "POST /api/records": () => {
        scans++;
        return [201, { record: { id: scans === 1 ? SCAN_A : SCAN_B }, version: 1 }];
      },
    });
    fakeXhr((url) => (url.includes(SCAN_A) ? 502 : 201));
    expect(await sendQueue(store, ME)).toMatchObject({ sent: 1 });
    expect(store.rows.get(big)).toMatchObject({ state: "waiting", failures: 1 });
    // Alone in the queue, its failure looks like no signal: nothing is counted.
    await sendQueue(store, ME);
    expect(store.rows.get(big)).toMatchObject({ state: "waiting", failures: 1 });
    for (let i = 1; i < MAX_FAILURES; i++) {
      await enqueue(store, photo({ recordId: ITEM }, `more-${String(i)}.jpg`));
      await sendQueue(store, ME);
    }
    expect(store.rows.get(big)).toMatchObject({ state: "refused", failures: MAX_FAILURES });
    expect((store.rows.get(big) as { message?: string }).message).toMatch(/kept failing/);
  });

  it("stops sending when the session ends, before the next call", async () => {
    const store = memoryStore();
    await enqueue(store, draft("First"));
    await enqueue(store, draft("Second"));
    const sent = fakeServer({
      "POST /api/records": () => {
        stopCaptureSends();
        return [201, { record: { id: NEW_ITEM }, version: 1 }];
      },
    });
    expect(await sendQueue(store, ME)).toMatchObject({ stopped: true });
    expect(sent).toHaveLength(1);
    // The first's answer arrived after the end: it is kept as made, for its person, never made again.
    expect([...store.rows.values()].map((e) => e.state)).toEqual(["sent", "waiting"]);
  });

  it("never keeps what it said it couldn't: a photo kept late would be added twice (S-1730)", async () => {
    vi.useFakeTimers();
    try {
      const slow = memoryStore();
      const store = { ...slow };
      const add = (entry: NewEntry) => slow.add(entry);
      // A slow phone: kept, but after the screen was told it wasn't.
      store.add = (entry) =>
        new Promise((resolve) => {
          setTimeout(() => {
            void add(entry).then(resolve);
          }, 8000);
        });
      const kept = enqueue(store, photo({ recordId: ITEM }));
      const refused = expect(kept).rejects.toThrow("This browser couldn't keep it.");
      await vi.advanceTimersByTimeAsync(6000);
      await refused;
      await vi.advanceTimersByTimeAsync(6000);
      expect(store.rows.size).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps the server's own words for a refusal (S-1730, D-337)", async () => {
    const store = memoryStore();
    await enqueue(store, draft());
    fakeServer({
      "POST /api/records": [
        422,
        { issues: [{ path: ["fields"], code: "required", message: "Condition is needed." }] },
      ],
    });
    await sendQueue(store, ME);
    const [left] = await entriesOf(store, ME);
    expect(left).toMatchObject({ state: "refused" });
    expect(left?.message).toContain("Condition is needed.");
  });
});
