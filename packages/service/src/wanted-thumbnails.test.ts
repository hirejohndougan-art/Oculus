// The public cards' pictures made in the background (S-194, D-270): a note
// left beside the copies, read back and checked, made by the background
// pass with the staff renderer and cached as the staff medium thumbnail,
// with the staff route's markers; busy and failing renderers leave the
// notes; a copy that has gone takes its note with it. Every image is
// invented (images.fixtures.ts).
import { mkdtempSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { newOrganizationId, type OrganizationId } from "@oculus/core";
import {
  LOGO_CELLS_SIZE,
  openFileStore,
  thumbnailAdjustKeyOf,
  type FileStore,
  type ThumbnailMark,
} from "./file-store.js";
import { cappedCopySide, cappedCopySize, THUMBNAIL_RETRY_MS } from "./files.js";
import { decodeJpeg, makeJpeg, makeLogoPng } from "./images.fixtures.js";
import type { RenderResult, ThumbnailRenderer } from "./thumbnails.js";
import { CARD_THUMBNAIL_SIZE, makeWantedThumbnails } from "./wanted-thumbnails.js";
import { createInProcessRenderer } from "./thumbnails-in-process.js";

let dir: string;
let store: FileStore;
const org: OrganizationId = newOrganizationId();

async function* chunksOf(...parts: Uint8Array[]): AsyncIterable<Uint8Array> {
  for (const part of parts) {
    await Promise.resolve();
    yield part;
  }
}

/** Stores bytes as an organization's content; its SHA-256 and size. */
async function stored(bytes: Uint8Array): Promise<{ sha256: string; size: number }> {
  const got = await store.receive(org, chunksOf(bytes));
  if (!got.ok) throw new Error(got.code);
  await store.place(got.file);
  await store.discard(got.file);
  return { sha256: got.file.sha256, size: got.file.size };
}

/** A renderer that answers each job from a list, counting calls. */
function scripted(...answers: RenderResult[]): ThumbnailRenderer & { calls: () => number } {
  let calls = 0;
  return {
    render: () => {
      calls++;
      return Promise.resolve(answers.shift() ?? { ok: false, code: "busy" });
    },
    processesStarted: () => 0,
    close: () => Promise.resolve(),
    calls: () => calls,
  };
}

const want = (c: { sha256: string; size: number }, mediaType = "image/jpeg") =>
  store.wantThumbnail(org, c.sha256, CARD_THUMBNAIL_SIZE, { mediaType, bytes: c.size });

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "oculus-s194-"));
  store = await openFileStore({ dir });
});

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("wanted notes in the file store (S-194)", () => {
  it("are written once for a copy that is here, read back, and dropped", async () => {
    const c = await stored(makeJpeg(64, 48));
    await want(c);
    await want(c);
    const listed = await store.wantedThumbnails(org, 10);
    expect(listed.filter((w) => w.sha256 === c.sha256)).toEqual([
      {
        sha256: c.sha256,
        size: CARD_THUMBNAIL_SIZE,
        mediaType: "image/jpeg",
        bytes: c.size,
        attempts: 0,
      },
    ]);
    await store.dropWantedThumbnail(org, c.sha256, CARD_THUMBNAIL_SIZE);
    await store.dropWantedThumbnail(org, c.sha256, CARD_THUMBNAIL_SIZE);
    expect((await store.wantedThumbnails(org, 10)).some((w) => w.sha256 === c.sha256)).toBe(false);
  });

  it("are never written for a copy that isn't here, nor with a wrong size", async () => {
    const absent = { sha256: "ab".repeat(32), size: 10 };
    await want(absent);
    const c = await stored(makeJpeg(30, 20));
    await store.wantThumbnail(org, c.sha256, CARD_THUMBNAIL_SIZE, {
      mediaType: "image/jpeg",
      bytes: c.size + 1,
    });
    const listed = await store.wantedThumbnails(org, 100);
    expect(listed.some((w) => w.sha256 === absent.sha256 || w.sha256 === c.sha256)).toBe(false);
  });

  it("refuse names and values that aren't ours before touching a path", async () => {
    const c = await stored(makeJpeg(20, 20));
    await expect(
      store.wantThumbnail(org, "../../etc/passwd", "medium", { mediaType: "image/jpeg", bytes: 1 }),
    ).rejects.toThrow(TypeError);
    await expect(
      store.wantThumbnail(org, c.sha256, "../x", { mediaType: "image/jpeg", bytes: c.size }),
    ).rejects.toThrow(TypeError);
    await expect(
      store.wantThumbnail(org, c.sha256, "medium", { mediaType: "text/html\n1", bytes: c.size }),
    ).rejects.toThrow(TypeError);
    await expect(
      store.wantThumbnail("../x" as OrganizationId, c.sha256, "medium", {
        mediaType: "image/jpeg",
        bytes: c.size,
      }),
    ).rejects.toThrow(TypeError);
  });

  it("drop a note that isn't one of ours when read, and never list it", async () => {
    const c = await stored(makeJpeg(22, 22));
    await want(c);
    const path = join(
      dir,
      org,
      "thumbnails",
      "wanted",
      c.sha256.slice(0, 2),
      `${c.sha256}.medium.want`,
    );
    writeFileSync(path, "text/html\n12\n");
    expect((await store.wantedThumbnails(org, 100)).some((w) => w.sha256 === c.sha256)).toBe(false);
    expect(() => statSync(path)).toThrow();
  });

  it("never take the notes' folder for a thumbnail size", async () => {
    const c = await stored(makeJpeg(27, 27));
    await expect(store.readThumbnail(org, c.sha256, "wanted")).rejects.toThrow(TypeError);
    await expect(store.writeThumbnail(org, c.sha256, "wanted", "none")).rejects.toThrow(TypeError);
  });

  it("go to the trash with their copy", async () => {
    const c = await stored(makeJpeg(26, 26));
    await want(c);
    const mtimeNs = statSync(store.pathFor(org, c.sha256), { bigint: true }).mtimeNs;
    expect(await store.trashContent(org, c.sha256, mtimeNs)).toBe("trashed");
    expect((await store.wantedThumbnails(org, 100)).some((w) => w.sha256 === c.sha256)).toBe(false);
    expect(await store.deleteTrashed(org, c.sha256, mtimeNs)).toBe("deleted");
  });
});

describe("placeholder markers (S-172, review)", () => {
  it("answer whichever of not-here and timeout was written last", async () => {
    const c = await stored(makeJpeg(33, 21));
    const folder = join(dir, org, "thumbnails", "small", c.sha256.slice(0, 2));
    const old = new Date(Date.now() - 2 * THUMBNAIL_RETRY_MS);
    await store.writeThumbnail(org, c.sha256, "small", "not_here");
    utimesSync(join(folder, `${c.sha256}.v1.nothere`), old, old);
    await store.writeThumbnail(org, c.sha256, "small", "timeout");
    const newer = await store.readThumbnail(org, c.sha256, "small");
    expect(newer).not.toHaveProperty("notHere");
    expect(Date.now() - (newer as { timedOutAt: number }).timedOutAt).toBeLessThan(60_000);
    // And the other way round.
    utimesSync(join(folder, `${c.sha256}.v1.timeout`), old, old);
    await store.writeThumbnail(org, c.sha256, "small", "not_here");
    expect(await store.readThumbnail(org, c.sha256, "small")).toMatchObject({ notHere: true });
  });
});

describe("the background pass (S-194, D-270)", () => {
  it("makes a wanted picture with the staff renderer, as the staff medium thumbnail, and drops the note", async () => {
    const c = await stored(makeJpeg(900, 600));
    await want(c);
    const renderer = createInProcessRenderer();
    try {
      const pass = await makeWantedThumbnails({ store, renderer, organizations: [org] });
      expect(pass.made).toBeGreaterThanOrEqual(1);
    } finally {
      await renderer.close();
    }
    const cached = await store.readThumbnail(org, c.sha256, CARD_THUMBNAIL_SIZE);
    expect(cached).toBeInstanceOf(Uint8Array);
    expect((await store.wantedThumbnails(org, 100)).some((w) => w.sha256 === c.sha256)).toBe(false);
  });

  it("makes a capped public copy fitted to its cap, kept apart from the thumbnails (T-158c)", async () => {
    const c = await stored(makeJpeg(1300, 700));
    const size = cappedCopySize(650);
    expect(cappedCopySide(size)).toBe(650);
    for (const other of ["cap1", "cap99999", "capx", "medium"]) {
      expect(cappedCopySide(other)).toBeUndefined();
    }
    expect(await store.hasThumbnail?.(org, c.sha256, size)).toBe(false);
    await store.wantThumbnail(org, c.sha256, size, { mediaType: "image/jpeg", bytes: c.size });
    expect(await store.wantedThumbnails(org, 100)).toContainEqual(
      expect.objectContaining({ sha256: c.sha256, size }),
    );
    const renderer = createInProcessRenderer();
    try {
      const pass = await makeWantedThumbnails({ store, renderer, organizations: [org] });
      expect(pass.made).toBeGreaterThanOrEqual(1);
    } finally {
      await renderer.close();
    }
    const copy = await store.readThumbnail(org, c.sha256, size);
    if (!(copy instanceof Uint8Array)) throw new Error("no copy");
    const picture = decodeJpeg(copy);
    expect([picture.width, picture.height]).toEqual([650, 350]);
    expect(await store.hasThumbnail?.(org, c.sha256, size)).toBe(true);
    // Not the card's thumbnail: nothing cached at that size for this content.
    expect(await store.readThumbnail(org, c.sha256, CARD_THUMBNAIL_SIZE)).toBeUndefined();
    // A size that is neither a word nor a cap is refused before any path is touched.
    await expect(store.readThumbnail(org, c.sha256, "cap12")).rejects.toThrow(TypeError);
    await expect(store.readThumbnail(org, c.sha256, "cap650x")).rejects.toThrow(TypeError);
  });

  it("makes a watermarked card, named apart from the plain one, from a note that carries the mark (T-158d2)", async () => {
    const c = await stored(makeJpeg(900, 600));
    const mark = {
      text: "Invented Harbour Society",
      mark: { kind: "name", position: "center", opacity: 100 },
    } as const;
    await store.wantThumbnail(org, c.sha256, CARD_THUMBNAIL_SIZE, {
      mediaType: "image/jpeg",
      bytes: c.size,
      mark,
    });
    await want(c);
    const notes = (await store.wantedThumbnails(org, 100)).filter((w) => w.sha256 === c.sha256);
    expect(notes).toHaveLength(2);
    expect(notes.find((w) => w.mark !== undefined)?.mark).toEqual(mark);
    const renderer = createInProcessRenderer();
    try {
      await makeWantedThumbnails({ store, renderer, organizations: [org] });
    } finally {
      await renderer.close();
    }
    const markedKey = await thumbnailAdjustKeyOf(undefined, mark);
    expect(markedKey).toMatch(/^k[0-9a-f]{24}$/);
    const plain = await store.readThumbnail(org, c.sha256, CARD_THUMBNAIL_SIZE);
    const marked = await store.readThumbnail(org, c.sha256, CARD_THUMBNAIL_SIZE, markedKey);
    if (!(plain instanceof Uint8Array) || !(marked instanceof Uint8Array)) {
      throw new Error("not made");
    }
    expect(Buffer.from(marked).equals(Buffer.from(plain))).toBe(false);
    const a = decodeJpeg(plain);
    const b = decodeJpeg(marked);
    expect([b.width, b.height]).toEqual([a.width, a.height]);
    // Another text or strength is another name.
    expect(await thumbnailAdjustKeyOf(undefined, { ...mark, text: "Other Society" })).not.toBe(
      markedKey,
    );
    expect((await store.wantedThumbnails(org, 100)).some((w) => w.sha256 === c.sha256)).toBe(false);
  });

  it("makes a logo's watermark cells, and a logo-marked card named apart from the name's (T-158d2b2b2)", async () => {
    const logo = await stored(makeLogoPng(400, 100));
    await store.wantThumbnail(org, logo.sha256, LOGO_CELLS_SIZE, {
      mediaType: "image/png",
      bytes: logo.size,
    });
    const renderer = createInProcessRenderer();
    try {
      await makeWantedThumbnails({ store, renderer, organizations: [org] });
      const cells = await store.readLogoCells?.(org, logo.sha256);
      if (cells === undefined) throw new Error("no cells");
      // The opaque middle half, as square cells (4 to 1), and its shadow.
      expect(cells.length).toBeGreaterThan(2);
      expect(cells[0]?.length).toBeGreaterThan(cells.length);
      expect(cells.join("")).toMatch(/w/);
      expect(cells.join("")).toMatch(/s/);
      expect((await store.wantedThumbnails(org, 100)).some((w) => w.sha256 === logo.sha256)).toBe(
        false,
      );

      const c = await stored(makeJpeg(640, 480));
      const named: ThumbnailMark = {
        text: "Invented Bayou Society",
        mark: { kind: "logo", position: "center", opacity: 100 },
      };
      const withLogo: ThumbnailMark = { ...named, logo: { sha256: logo.sha256, cells } };
      const nameKey = await thumbnailAdjustKeyOf(undefined, named);
      const logoKey = await thumbnailAdjustKeyOf(undefined, withLogo);
      expect(logoKey).not.toBe(nameKey);
      for (const mark of [named, withLogo]) {
        await store.wantThumbnail(org, c.sha256, CARD_THUMBNAIL_SIZE, {
          mediaType: "image/jpeg",
          bytes: c.size,
          mark,
        });
      }
      const notes = (await store.wantedThumbnails(org, 100)).filter((w) => w.sha256 === c.sha256);
      expect(notes).toHaveLength(2);
      // The note names the logo; its cells are read again from beside the thumbnails.
      expect(notes.find((w) => w.mark?.logo !== undefined)?.mark).toEqual(withLogo);
      await makeWantedThumbnails({ store, renderer, organizations: [org] });
      const byName = await store.readThumbnail(org, c.sha256, CARD_THUMBNAIL_SIZE, nameKey);
      const byLogo = await store.readThumbnail(org, c.sha256, CARD_THUMBNAIL_SIZE, logoKey);
      if (!(byName instanceof Uint8Array) || !(byLogo instanceof Uint8Array)) {
        throw new Error("not made");
      }
      expect(Buffer.from(byLogo).equals(Buffer.from(byName))).toBe(false);
    } finally {
      await renderer.close();
    }
  });

  it("draws the name for a logo mark with no cells: a site with no logo, or one not made yet (T-158d2b2b2)", async () => {
    const text = "Invented Prairie Society";
    const position = "bottom_right" as const;
    expect(
      await thumbnailAdjustKeyOf(undefined, {
        text,
        mark: { kind: "logo", position, opacity: 50 },
      }),
    ).toBe(
      await thumbnailAdjustKeyOf(undefined, {
        text,
        mark: { kind: "name", position, opacity: 50 },
      }),
    );
  });

  it("remembers a logo that draws nothing, and drops a note whose logo's cells are gone (T-158d2b2b2)", async () => {
    const blank = await stored(makeLogoPng(120, 60, true));
    await store.wantThumbnail(org, blank.sha256, LOGO_CELLS_SIZE, {
      mediaType: "image/png",
      bytes: blank.size,
    });
    const logo = await stored(makeLogoPng(200, 200));
    await store.wantThumbnail(org, logo.sha256, LOGO_CELLS_SIZE, {
      mediaType: "image/png",
      bytes: logo.size,
    });
    const renderer = createInProcessRenderer();
    try {
      await makeWantedThumbnails({ store, renderer, organizations: [org] });
    } finally {
      await renderer.close();
    }
    expect(await store.readLogoCells?.(org, blank.sha256)).toBeUndefined();
    expect(await store.readThumbnail(org, blank.sha256, LOGO_CELLS_SIZE)).toBe("none");
    const cells = await store.readLogoCells?.(org, logo.sha256);
    if (cells === undefined) throw new Error("no cells");
    const c = await stored(makeJpeg(33, 31));
    await store.wantThumbnail(org, c.sha256, CARD_THUMBNAIL_SIZE, {
      mediaType: "image/jpeg",
      bytes: c.size,
      mark: {
        text: "Invented Society",
        mark: { kind: "logo", position: "top_left", opacity: 30 },
        logo: { sha256: logo.sha256, cells },
      },
    });
    rmSync(join(dir, org, "thumbnails", LOGO_CELLS_SIZE, logo.sha256.slice(0, 2)), {
      recursive: true,
    });
    expect((await store.wantedThumbnails(org, 100)).some((w) => w.sha256 === c.sha256)).toBe(false);
    // Cells that aren't one of ours aren't read back.
    await expect(store.writeLogoCells?.(org, logo.sha256, ["wx"])).rejects.toThrow();
  });

  it("drops a note whose watermark line isn't one of ours (T-158d2)", async () => {
    const c = await stored(makeJpeg(31, 29));
    const mark = {
      text: "Invented Society",
      mark: { kind: "name", position: "top_left", opacity: 40 },
    } as const;
    await store.wantThumbnail(org, c.sha256, CARD_THUMBNAIL_SIZE, {
      mediaType: "image/jpeg",
      bytes: c.size,
      mark,
    });
    const key = await thumbnailAdjustKeyOf(undefined, mark);
    const path = join(
      dir,
      org,
      "thumbnails",
      "wanted",
      c.sha256.slice(0, 2),
      `${c.sha256}.${CARD_THUMBNAIL_SIZE}.${key}.want`,
    );
    writeFileSync(
      path,
      `image/jpeg\n${String(c.size)}\n0\n\n${JSON.stringify({ ...mark, text: "Someone else" })}\n`,
    );
    expect((await store.wantedThumbnails(org, 100)).some((w) => w.sha256 === c.sha256)).toBe(false);
    expect(() => statSync(path)).toThrow();
  });

  it("caches the staff route's markers: none for a refusal, not here, and a timeout", async () => {
    const refused = await stored(makeJpeg(40, 40));
    const notHere = await stored(makeJpeg(41, 40));
    const slow = await stored(makeJpeg(42, 40));
    // Only these three are wanted now (earlier tests left none).
    for (const c of [refused, notHere, slow]) await want(c);
    const answers = new Map<number, RenderResult>([
      [refused.size, { ok: false, code: "refused" }],
      [notHere.size, { ok: false, code: "not_here" }],
      [slow.size, { ok: false, code: "timeout" }],
    ]);
    const renderer: ThumbnailRenderer = {
      render: (_format, source) => {
        const fd = (source as { fd: number }).fd;
        const size = statSync(`/proc/self/fd/${String(fd)}`).size;
        return Promise.resolve(answers.get(size) ?? { ok: false, code: "failed" });
      },
      processesStarted: () => 0,
      close: () => Promise.resolve(),
    };
    const pass = await makeWantedThumbnails({ store, renderer, organizations: [org] });
    expect(pass).toEqual({ made: 0, marked: 3, left: 0 });
    expect(await store.readThumbnail(org, refused.sha256, CARD_THUMBNAIL_SIZE)).toBe("none");
    expect(await store.readThumbnail(org, notHere.sha256, CARD_THUMBNAIL_SIZE)).toMatchObject({
      notHere: true,
    });
    const timedOut = await store.readThumbnail(org, slow.sha256, CARD_THUMBNAIL_SIZE);
    expect(timedOut).toHaveProperty("timedOutAt");
    expect(timedOut).not.toHaveProperty("notHere");
    expect(await store.wantedThumbnails(org, 100)).toEqual([]);
  });

  it("counts a failed attempt once a pass, and after three passes waits as a timeout (review)", async () => {
    const failing = await stored(makeJpeg(80, 40));
    await want(failing);
    const renderer = (): ThumbnailRenderer & { calls: () => number } =>
      scripted({ ok: false, code: "failed" }, { ok: false, code: "failed" });
    const first = renderer();
    expect(await makeWantedThumbnails({ store, renderer: first, organizations: [org] })).toEqual({
      made: 0,
      marked: 0,
      left: 1,
    });
    expect(await store.wantedThumbnails(org, 100)).toMatchObject([
      { sha256: failing.sha256, attempts: 1 },
    ]);
    await makeWantedThumbnails({ store, renderer: renderer(), organizations: [org] });
    expect(
      await makeWantedThumbnails({ store, renderer: renderer(), organizations: [org] }),
    ).toEqual({ made: 0, marked: 1, left: 0 });
    expect(await store.wantedThumbnails(org, 100)).toEqual([]);
    expect(await store.readThumbnail(org, failing.sha256, CARD_THUMBNAIL_SIZE)).toHaveProperty(
      "timedOutAt",
    );
  });

  it("stops the pass after a failure, so a passing trouble costs one attempt on one note", async () => {
    const a = await stored(makeJpeg(82, 40));
    const b = await stored(makeJpeg(83, 40));
    await want(a);
    await want(b);
    const failing = scripted({ ok: false, code: "failed" }, { ok: false, code: "failed" });
    await makeWantedThumbnails({ store, renderer: failing, organizations: [org] });
    expect(failing.calls()).toBe(1);
    const notes = await store.wantedThumbnails(org, 100);
    expect(notes.map((n) => n.attempts).sort()).toEqual([0, 1]);
    // A decoder process that never started counts nothing.
    const refused = scripted({ ok: false, code: "failed", notStarted: true });
    await makeWantedThumbnails({ store, renderer: refused, organizations: [org] });
    expect((await store.wantedThumbnails(org, 100)).map((n) => n.attempts).sort()).toEqual([0, 1]);
    const fine = scripted(
      { ok: true, jpeg: makeJpeg(16, 12) },
      { ok: true, jpeg: makeJpeg(16, 12) },
    );
    await makeWantedThumbnails({ store, renderer: fine, organizations: [org] });
    expect(await store.wantedThumbnails(org, 100)).toEqual([]);
  });

  it("leaves the notes when the renderer is busy, and starts nothing more that pass", async () => {
    const a = await stored(makeJpeg(50, 40));
    const b = await stored(makeJpeg(51, 40));
    await want(a);
    await want(b);
    const busy = scripted({ ok: false, code: "busy" }, { ok: false, code: "busy" });
    expect(await makeWantedThumbnails({ store, renderer: busy, organizations: [org] })).toEqual({
      made: 0,
      marked: 0,
      left: 2,
    });
    expect(busy.calls()).toBe(1);
    expect((await store.wantedThumbnails(org, 100)).length).toBe(2);
    // Then it is made by a later pass.
    const fine = scripted(
      { ok: true, jpeg: makeJpeg(16, 12) },
      { ok: true, jpeg: makeJpeg(16, 12) },
    );
    expect((await makeWantedThumbnails({ store, renderer: fine, organizations: [org] })).made).toBe(
      2,
    );
    expect(await store.wantedThumbnails(org, 100)).toEqual([]);
  });

  it("drops a note whose picture is cached, or whose placeholder still holds, without rendering", async () => {
    const c = await stored(makeJpeg(60, 40));
    await store.writeThumbnail(org, c.sha256, CARD_THUMBNAIL_SIZE, "timeout");
    await want(c);
    const renderer = scripted();
    await makeWantedThumbnails({ store, renderer, organizations: [org] });
    expect(renderer.calls()).toBe(0);
    expect(await store.wantedThumbnails(org, 100)).toEqual([]);
    // Once the wait is over, it is made again.
    await want(c);
    const later = scripted({ ok: true, jpeg: makeJpeg(16, 12) });
    await makeWantedThumbnails({
      store,
      renderer: later,
      organizations: [org],
      now: () => Date.now() + THUMBNAIL_RETRY_MS + 1000,
    });
    expect(later.calls()).toBe(1);
  });

  it("makes at most the pass's number for an organization, and stops when aborted", async () => {
    const many = [];
    for (let k = 0; k < 4; k++) many.push(await stored(makeJpeg(70 + k, 30)));
    for (const c of many) await want(c);
    const renderer = scripted(
      ...many.map((): RenderResult => ({ ok: true, jpeg: makeJpeg(16, 12) })),
    );
    expect(
      (await makeWantedThumbnails({ store, renderer, organizations: [org], perOrganization: 3 }))
        .made,
    ).toBe(3);
    const stop = new AbortController();
    stop.abort();
    const none = scripted();
    expect(
      await makeWantedThumbnails({
        store,
        renderer: none,
        organizations: [org],
        signal: stop.signal,
      }),
    ).toEqual({ made: 0, marked: 0, left: 0 });
    expect(none.calls()).toBe(0);
    await makeWantedThumbnails({ store, renderer, organizations: [org] });
    expect(await store.wantedThumbnails(org, 100)).toEqual([]);
  });
});
