// IIIF Image API renderings of stored images (T-058c2, D-136), against a
// throwaway files folder and the real decoder process: the size from the
// header, the spec's refusals before any decoding, listed tiles and sizes
// cached (and moved to the trash with the content), anything else rendered
// and never kept.
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { newOrganizationId, type OrganizationId } from "@oculus/core";
import { openFileStore, type FileStore } from "./file-store.js";
import {
  forgetIiifMemory,
  iiifCacheKey,
  iiifImage,
  iiifInformation,
  RETRY_FAILED_MS,
  type IiifSource,
} from "./iiif-images.js";
import { blockJpeg, decodeJpeg, makeJpeg } from "./images.fixtures.js";
import { RENDERING_VERSION } from "./thumbnail-worker.js";
import {
  createThumbnailRenderer,
  type RenderResult,
  type ThumbnailRenderer,
} from "./thumbnails.js";

let dir: string;
let store: FileStore;
let renderer: ThumbnailRenderer;
const org: OrganizationId = newOrganizationId();

async function* chunksOf(...parts: Uint8Array[]): AsyncIterable<Uint8Array> {
  for (const part of parts) {
    await Promise.resolve();
    yield part;
  }
}

async function stored(bytes: Uint8Array, mediaType: string): Promise<IiifSource> {
  const got = await store.receive(org, chunksOf(bytes));
  if (!got.ok) throw new Error(got.code);
  await store.place(got.file);
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  return { organizationId: org, sha256, size: bytes.length, mediaType };
}

const request = (region: string, size: string, format = "jpg") => ({
  region,
  size,
  rotation: "0",
  quality: "default",
  format,
});

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "oculus-iiif-"));
  store = await openFileStore({ dir });
  renderer = createThumbnailRenderer();
});
afterAll(async () => {
  await renderer.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("iiifInformation and iiifImage (T-058c2)", () => {
  it(
    "describes the image from its header, and renders a listed tile once, then from the cache",
    { timeout: 60_000 },
    async () => {
      const source = await stored(makeJpeg(1300, 700), "image/jpeg");
      const info = await iiifInformation(store, source, "https://archive.example.org/iiif/3/f1");
      expect(info.ok).toBe(true);
      if (!info.ok) return;
      expect([info.value.width, info.value.height]).toEqual([1300, 700]);
      expect(info.value.tiles[0]?.scaleFactors).toEqual([1, 2, 4]);

      const first = await iiifImage(store, renderer, source, request("512,0,512,512", "512,"));
      expect(first.ok).toBe(true);
      if (!first.ok) return;
      expect(first.value.cached).toBe(false);
      expect(first.value.canonical).toBe("512,0,512,512/max/0/default.jpg");
      expect(decodeJpeg(first.value.jpeg)).toMatchObject({ width: 512, height: 512 });
      const again = await iiifImage(store, renderer, source, request("512,0,512,512", "512,512"));
      expect(again.ok && again.value.cached).toBe(true);

      // Not a listed tile or size: rendered, never kept.
      const odd = await iiifImage(store, renderer, source, request("10,10,300,200", "150,"));
      expect(odd.ok).toBe(true);
      if (odd.ok) expect(decodeJpeg(odd.value.jpeg)).toMatchObject({ width: 150, height: 100 });
      const oddAgain = await iiifImage(store, renderer, source, request("10,10,300,200", "150,"));
      expect(oddAgain.ok && oddAgain.value.cached).toBe(false);
      const cacheFolder = join(dir, org, "iiif", source.sha256.slice(0, 2), source.sha256);
      expect(readdirSync(cacheFolder)).toEqual([`${iiifCacheKey(first.value.canonical)}.jpg`]);

      // With the content into the trash: its renderings go with it.
      const stamp = await store.copyStamp(org, source.sha256);
      if (stamp === undefined) throw new Error("no stamp");
      expect(await store.trashContent(org, source.sha256, stamp.mtimeNs)).toBe("trashed");
      // The emptied folder goes too (Stage 2 review: the hash isn't left as a name).
      expect(existsSync(cacheFolder)).toBe(false);
      expect(readdirSync(join(dir, org, "trash", source.sha256))).toContain(
        `iiif-${iiifCacheKey(first.value.canonical)}.jpg`,
      );
    },
  );

  it("names cached renderings by the encoder's version too (S-079b)", () => {
    const canonical = "0,0,512,512/max/0/default.jpg";
    const expected = createHash("sha256")
      .update(`${RENDERING_VERSION}\n${canonical}`, "utf8")
      .digest("hex")
      .slice(0, 32);
    expect(iiifCacheKey(canonical)).toBe(expected);
    const unversioned = createHash("sha256").update(canonical, "utf8").digest("hex").slice(0, 32);
    expect(iiifCacheKey(canonical)).not.toBe(unversioned);
    expect(RENDERING_VERSION).toMatch(/^r\d+q\d+$/);
  });

  it(
    "renders but keeps nothing when the disk is low on space (S-079b)",
    { timeout: 60_000 },
    async () => {
      const source = await stored(makeJpeg(600, 400), "image/jpeg");
      let writes = 0;
      const full: FileStore = {
        ...store,
        lowOnSpace: () => Promise.resolve(true),
        writeIiifImage: (...args) => {
          writes += 1;
          return store.writeIiifImage(...args);
        },
      };
      const first = await iiifImage(full, renderer, source, request("0,0,512,400", "512,"));
      expect(first.ok).toBe(true);
      const again = await iiifImage(full, renderer, source, request("0,0,512,400", "512,"));
      expect(again.ok && again.value.cached).toBe(false);
      expect(writes).toBe(0);
      // A failing space check counts as low, too.
      const unsure: FileStore = { ...full, lowOnSpace: () => Promise.reject(new Error("statfs")) };
      const third = await iiifImage(unsure, renderer, source, request("0,0,512,400", "512,"));
      expect(third.ok && third.value.cached).toBe(false);
      expect(writes).toBe(0);
      expect(existsSync(join(dir, org, "iiif", source.sha256.slice(0, 2), source.sha256))).toBe(
        false,
      );
    },
  );

  it("never leaves a rendering behind that finished after its copy was trashed", async () => {
    // Stage 2 review: a render running while the purge trashed the copy
    // wrote its file afterwards, and nothing ever removed it.
    const source = await stored(makeJpeg(40, 30), "image/jpeg");
    const stamp = await store.copyStamp(org, source.sha256);
    if (stamp === undefined) throw new Error("no stamp");
    expect(await store.trashContent(org, source.sha256, stamp.mtimeNs)).toBe("trashed");
    const late = makeJpeg(8, 8);
    await store.writeIiifImage(org, source.sha256, "0123456789abcdef0123456789abcdef", late);
    const cacheFolder = join(dir, org, "iiif", source.sha256.slice(0, 2), source.sha256);
    expect(existsSync(cacheFolder)).toBe(false);
    // While the copy is there, a rendering stays.
    const kept = await stored(makeJpeg(41, 30), "image/jpeg");
    await store.writeIiifImage(org, kept.sha256, "0123456789abcdef0123456789abcdef", late);
    expect(readdirSync(join(dir, org, "iiif", kept.sha256.slice(0, 2), kept.sha256))).toEqual([
      "0123456789abcdef0123456789abcdef.jpg",
    ]);
  });

  it("answers the spec's refusals before decoding anything", async () => {
    const source = await stored(makeJpeg(300, 200), "image/jpeg");
    const started = renderer.processesStarted();
    for (const [req, status] of [
      [request("full", "301,"), 400],
      [request("full", "^301,"), 501],
      [request("full", "max", "png"), 400],
      [request("0,0,0,0", "max"), 400],
      [{ ...request("full", "max"), rotation: "90" }, 400],
    ] as const) {
      const answer = await iiifImage(store, renderer, source, req);
      expect(answer).toMatchObject({ ok: false, problem: "bad_request", status });
    }
    expect(renderer.processesStarted()).toBe(started);
  });

  it("has no image service for a file that isn't an image, or one past the decoders' limits", async () => {
    const pdf = await stored(
      new TextEncoder().encode("%PDF-1.7\n% invented\n%%EOF\n"),
      "application/pdf",
    );
    expect(await iiifInformation(store, pdf, "https://a.example/iiif/3/x")).toMatchObject({
      ok: false,
      problem: "not_an_image",
    });
    // A JPEG header that claims 30,000 × 30,000 (900 megapixels).
    const huge = makeJpeg(16, 16);
    const sof = huge.indexOf(Buffer.from([0xff, 0xc0]));
    huge.writeUInt16BE(30_000, sof + 5);
    huge.writeUInt16BE(30_000, sof + 7);
    const big = await stored(huge, "image/jpeg");
    expect(await iiifInformation(store, big, "https://a.example/iiif/3/x")).toMatchObject({
      ok: false,
      problem: "too_large",
    });
    expect(
      await iiifImage(store, renderer, { ...big, sha256: "0".repeat(64) }, request("full", "max")),
    ).toMatchObject({ ok: false, problem: "missing_copy" });
    expect(existsSync(join(dir, org, "iiif", "00"))).toBe(false);
  });
});

describe("what the image service remembers, and requests that end (S-089b2)", () => {
  afterEach(() => {
    forgetIiifMemory();
    vi.useRealTimers();
  });

  /** A renderer whose region renders answer `answer` (counted), never decoding. */
  const fake = (answer: () => RenderResult) => {
    let calls = 0;
    const r: ThumbnailRenderer = {
      render: () => Promise.resolve({ ok: false, code: "busy" }),
      renderRegion: () => {
        calls += 1;
        return Promise.resolve(answer());
      },
      processesStarted: () => 0,
      close: () => Promise.resolve(),
    };
    return { r, calls: () => calls };
  };

  it("reads an image's header once for its information and every tile", async () => {
    const source = await stored(makeJpeg(200, 100), "image/jpeg");
    let reads = 0;
    const counting: FileStore = {
      ...store,
      readContent: (...args) => {
        reads += 1;
        return store.readContent(...args);
      },
    };
    const id = "https://archive.example.org/iiif/3/memo";
    expect((await iiifInformation(counting, source, id)).ok).toBe(true);
    expect((await iiifInformation(counting, source, id)).ok).toBe(true);
    const { r } = fake(() => ({ ok: false, code: "busy" }));
    await iiifImage(counting, r, source, request("full", "50,"));
    expect(reads).toBe(1);
    // Another organization holding the same content reads its own header.
    const other = { ...source, organizationId: newOrganizationId() };
    await iiifInformation(counting, other, id);
    expect(reads).toBe(2);
  });

  it("remembers an image the decoder refuses: no image service, no more decodes", async () => {
    const source = await stored(makeJpeg(120, 80), "image/jpeg");
    const { r, calls } = fake(() => ({ ok: false, code: "refused" }));
    const id = "https://archive.example.org/iiif/3/refused";
    expect((await iiifInformation(store, source, id)).ok).toBe(true);
    expect(await iiifImage(store, r, source, request("full", "60,"))).toMatchObject({
      ok: false,
      problem: "unrenderable",
    });
    expect(await iiifImage(store, r, source, request("full", "30,"))).toMatchObject({
      ok: false,
      problem: "unrenderable",
    });
    expect(calls()).toBe(1);
    expect(await iiifInformation(store, source, id)).toMatchObject({
      ok: false,
      problem: "unrenderable",
    });
    // Killed at the memory cap twice: the same.
    const killedSource = await stored(makeJpeg(121, 80), "image/jpeg");
    const killed = fake(() => ({ ok: false, code: "killed" }));
    await iiifImage(store, killed.r, killedSource, request("full", "60,"));
    await iiifImage(store, killed.r, killedSource, request("full", "60,"));
    expect(killed.calls()).toBe(1);
  });

  it(
    "keeps the zoom of a scan too large to decode whole when someone zooms all the way in (S-1570)",
    { timeout: 120_000 },
    async () => {
      // 13 million pixels, as an ordinary scanner makes them: past the decoder's budget whole.
      const source = await stored(
        blockJpeg(3600, 3600, () => 128),
        "image/jpeg",
      );
      const own = createThumbnailRenderer();
      let decodes = 0;
      const counting: ThumbnailRenderer = {
        ...own,
        renderRegion: (...args) => {
          decodes += 1;
          if (own.renderRegion === undefined) throw new Error("no region renderer");
          return own.renderRegion(...args);
        },
      };
      try {
        const id = "https://archive.example.org/iiif/3/big-scan";
        const closest = request("0,0,512,512", "512,");
        expect(await iiifImage(store, counting, source, closest)).toMatchObject({
          ok: false,
          problem: "unrenderable",
          renderCode: "too_large",
        });
        // Only that closest view is missing, and it isn't tried again.
        expect(
          await iiifImage(store, counting, source, request("512,0,512,512", "512,")),
        ).toMatchObject({ ok: false, problem: "unrenderable", renderCode: "too_large" });
        expect(decodes).toBe(1);
        // A viewer is offered the views there are, and each of them is made.
        const info = await iiifInformation(store, source, id);
        expect(info.ok && info.value.tiles[0]?.scaleFactors).toEqual([2, 4, 8]);
        expect(
          (await iiifImage(store, counting, source, request("0,0,1024,1024", "512,"))).ok,
        ).toBe(true);
      } finally {
        await own.close();
      }
    },
  );

  it("goes on without the views a scan's decode at half its size is too large for (S-1570)", async () => {
    const source = await stored(makeJpeg(4096, 1024), "image/jpeg");
    const { r, calls } = fake(() => ({ ok: false, code: "refused", why: "too_large" }));
    const id = "https://archive.example.org/iiif/3/half";
    const offered = async () => {
      const info = await iiifInformation(store, source, id);
      return info.ok ? info.value.tiles[0]?.scaleFactors : info.problem;
    };
    // A larger picture than a tile says nothing of the tiles.
    await iiifImage(store, r, source, request("0,0,2048,1024", "1024,"));
    expect(await offered()).toEqual([1, 2, 4, 8]);
    await iiifImage(store, r, source, request("0,0,1024,1024", "512,"));
    expect(await offered()).toEqual([4, 8]);
    expect(calls()).toBe(2);
    await iiifImage(store, r, source, request("0,0,512,512", "512,"));
    await iiifImage(store, r, source, request("1024,0,1024,1024", "512,"));
    expect(calls()).toBe(2);
    // Too large even at every scale: no image service, as before.
    await iiifImage(store, r, source, request("0,0,4096,1024", "512,"));
    expect(await offered()).toBe("unrenderable");
  });

  it("answers busy for a while after a timeout, then tries again; a crash or a full queue never counts", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const source = await stored(makeJpeg(122, 80), "image/jpeg");
    let code: "timeout" | "lost" | "failed" | "busy" = "timeout";
    const { r, calls } = fake(() => ({ ok: false, code }));
    const id = "https://archive.example.org/iiif/3/slow";
    expect(await iiifImage(store, r, source, request("full", "60,"))).toMatchObject({
      problem: "busy",
    });
    expect(await iiifImage(store, r, source, request("full", "60,"))).toMatchObject({
      problem: "busy",
    });
    expect(calls()).toBe(1);
    // Its information is still served: it may decode another time.
    expect((await iiifInformation(store, source, id)).ok).toBe(true);
    vi.setSystemTime(Date.now() + RETRY_FAILED_MS + 1);
    code = "lost";
    await iiifImage(store, r, source, request("full", "60,"));
    expect(calls()).toBe(2);
    await iiifImage(store, r, source, request("full", "60,"));
    expect(calls()).toBe(2);
    vi.setSystemTime(Date.now() + RETRY_FAILED_MS + 1);
    for (const next of ["failed", "busy"] as const) {
      code = next;
      await iiifImage(store, r, source, request("full", "60,"));
      await iiifImage(store, r, source, request("full", "60,"));
    }
    expect(calls()).toBe(6);
  });

  it(
    "takes a waiting job out of the decoder's queue when its request ends",
    { timeout: 60_000 },
    async () => {
      const own = createThumbnailRenderer({ maxQueued: 4 });
      try {
        const first = await stored(makeJpeg(900, 600), "image/jpeg");
        const second = await stored(makeJpeg(901, 600), "image/jpeg");
        const ended = new AbortController();
        // Ends the request the moment its job is in the queue (the first one
        // is decoding by then, so this one waits).
        const endingOnQueue: ThumbnailRenderer = {
          ...own,
          renderRegion: (format, source, region, signal) => {
            if (own.renderRegion === undefined) throw new Error("no region renderer");
            const answer = own.renderRegion(format, source, region, signal);
            if (signal === ended.signal) ended.abort();
            return answer;
          },
        };
        const running = iiifImage(store, own, first, request("full", "300,"));
        await expect.poll(() => own.processesStarted(), { timeout: 20_000 }).toBe(1);
        const waiting = iiifImage(
          store,
          endingOnQueue,
          second,
          request("full", "300,"),
          ended.signal,
        );
        expect(await waiting).toMatchObject({ ok: false, problem: "busy" });
        expect((await running).ok).toBe(true);
        // Only the first was ever decoded.
        expect(own.processesStarted()).toBe(1);
        // A request already ended never queues; a later one renders as usual.
        expect(
          await iiifImage(store, own, second, request("full", "300,"), ended.signal),
        ).toMatchObject({ ok: false, problem: "busy" });
        expect(own.processesStarted()).toBe(1);
        expect((await iiifImage(store, own, second, request("full", "300,"))).ok).toBe(true);
        expect(own.processesStarted()).toBe(2);
      } finally {
        await own.close();
      }
    },
  );
});
