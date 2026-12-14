// Thumbnails of an adjusted picture (S-437b3, D-430): named with the
// recipe's key, so a changed recipe never meets an old thumbnail; made
// turned, cropped and toned by the decoder; the markers stay the content's;
// the public cards' wanted notes carry the recipe. Every image is invented
// (images.fixtures.ts).
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { newOrganizationId, type OrganizationId } from "@oculus/core";
import { parseImageAdjustment, type ImageAdjustment } from "@oculus/core/image-adjustments";
import { renderAdjustedThumbnail, thumbnailAdjustKey } from "./adjusted-thumbnails.js";
import { openFileStore, type FileStore } from "./file-store.js";
import { decodeJpeg, makeJpeg } from "./images.fixtures.js";
import { openSync, closeSync } from "node:fs";
import { createThumbnailRenderer, type ThumbnailRenderer } from "./thumbnails.js";
import { CARD_THUMBNAIL_SIZE, makeWantedThumbnails } from "./wanted-thumbnails.js";

const recipe = (value: unknown): ImageAdjustment => {
  const parsed = parseImageAdjustment(value);
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues));
  return parsed.value;
};

/** The red and green of a JPEG's pixel, as low or high (the gradient's corners). */
function corner(bytes: Uint8Array, x: number, y: number): string {
  const image = decodeJpeg(bytes);
  const i = (y * image.width + x) * 4;
  const r = image.data[i] ?? 0;
  const g = image.data[i + 1] ?? 0;
  return `${r > 128 ? "R" : "r"}${g > 128 ? "G" : "g"}`;
}

let dir: string;
let store: FileStore;
let renderer: ThumbnailRenderer;
const org: OrganizationId = newOrganizationId();

async function* chunksOf(bytes: Uint8Array): AsyncIterable<Uint8Array> {
  await Promise.resolve();
  yield bytes;
}

async function stored(bytes: Uint8Array): Promise<{ sha256: string; size: number }> {
  const got = await store.receive(org, chunksOf(bytes));
  if (!got.ok) throw new Error(got.code);
  await store.place(got.file);
  await store.discard(got.file);
  return { sha256: got.file.sha256, size: got.file.size };
}

const contentPath = (sha256: string): string =>
  join(dir, org, "sha256", sha256.slice(0, 2), sha256);

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "oculus-s437b3-"));
  store = await openFileStore({ dir });
  renderer = createThumbnailRenderer();
});
afterAll(async () => {
  await renderer.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("thumbnailAdjustKey", () => {
  it("is empty for no recipe or one that changes nothing, short and fixed otherwise", () => {
    expect(thumbnailAdjustKey(undefined)).toBe("");
    expect(thumbnailAdjustKey(recipe({}))).toBe("");
    const turned = thumbnailAdjustKey(recipe({ turns: 1 }));
    expect(turned).toMatch(/^k[0-9a-f]{24}$/);
    expect(thumbnailAdjustKey(recipe({ turns: 1 }))).toBe(turned);
    expect(thumbnailAdjustKey(recipe({ turns: 3 }))).not.toBe(turned);
    expect(thumbnailAdjustKey(recipe({ turns: 1, invert: true }))).not.toBe(turned);
  });
});

describe("renderAdjustedThumbnail", () => {
  async function render(bytes: Uint8Array, box: number, adjust?: ImageAdjustment) {
    const content = await stored(bytes);
    const fd = openSync(contentPath(content.sha256), "r");
    try {
      return await renderAdjustedThumbnail({
        renderer,
        store,
        organizationId: org,
        sha256: content.sha256,
        bytes: content.size,
        mediaType: "image/jpeg",
        fd,
        box,
        adjust,
      });
    } finally {
      closeSync(fd);
    }
  }

  it("turns the thumbnail", { timeout: 60_000 }, async () => {
    const result = await render(makeJpeg(600, 300), 160, recipe({ turns: 1 }));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(decodeJpeg(result.jpeg)).toMatchObject({ width: 80, height: 160 });
    // A quarter turn clockwise: the original's bottom left is now the top left.
    expect(corner(result.jpeg, 0, 0)).toBe("rG");
    expect(corner(result.jpeg, 79, 159)).toBe("Rg");
  });

  it("crops as a region of the original, fitted to the box", { timeout: 60_000 }, async () => {
    // Turned half way, the crop's top left is the original's bottom right.
    const cropped = recipe({ turns: 2, crop: { x: 0, y: 0, width: 300, height: 100 } });
    const result = await render(makeJpeg(400, 200), 160, cropped);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const image = decodeJpeg(result.jpeg);
    expect([image.width, image.height]).toEqual([160, 53]);
    expect(corner(result.jpeg, 0, 0)).toBe("RG");
    // Tone with a crop: inverted, the same corner is low.
    const inverted = await render(makeJpeg(400, 200), 160, { ...cropped, invert: true });
    expect(inverted.ok && corner(inverted.jpeg, 0, 0)).toBe("rg");
  });

  it("makes nothing of a crop that doesn't fit the file", async () => {
    const misfit = recipe({ crop: { x: 300, y: 0, width: 200, height: 10 } });
    expect(await render(makeJpeg(400, 200), 160, misfit)).toEqual({
      ok: false,
      code: "bad_adjustment",
    });
  });
});

describe("the thumbnail cache with recipes", () => {
  it("keeps a recipe's thumbnail apart, and the markers the content's", async () => {
    const content = await stored(makeJpeg(20, 10));
    const key = thumbnailAdjustKey(recipe({ turns: 1 }));
    const plainJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9, 1]);
    const turnedJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9, 2]);
    await store.writeThumbnail(org, content.sha256, "small", plainJpeg);
    expect(await store.readThumbnail(org, content.sha256, "small", key)).toBeUndefined();
    await store.writeThumbnail(org, content.sha256, "small", turnedJpeg, key);
    expect(await store.readThumbnail(org, content.sha256, "small", key)).toEqual(
      Buffer.from(turnedJpeg),
    );
    expect(await store.readThumbnail(org, content.sha256, "small")).toEqual(Buffer.from(plainJpeg));
    const folder = join(dir, org, "thumbnails", "small", content.sha256.slice(0, 2));
    expect(
      readdirSync(folder)
        .filter((n) => n.startsWith(content.sha256))
        .sort(),
    ).toEqual([`${content.sha256}.${key}.r1q80.jpg`, `${content.sha256}.r1q80.jpg`].sort());

    // A refusal is what the decoder says of the file: every recipe's answer.
    const other = await stored(makeJpeg(21, 10));
    await store.writeThumbnail(org, other.sha256, "small", "none", key);
    expect(await store.readThumbnail(org, other.sha256, "small")).toBe("none");
    expect(await store.readThumbnail(org, other.sha256, "small", key)).toBe("none");
  });

  it("refuses a key that isn't one", async () => {
    const content = await stored(makeJpeg(22, 10));
    await expect(store.readThumbnail(org, content.sha256, "small", "../x")).rejects.toThrow();
    await expect(
      store.writeThumbnail(org, content.sha256, "small", new Uint8Array([0xff, 0xd8]), "K1"),
    ).rejects.toThrow();
  });

  it("trashes a recipe's thumbnails with the copy", async () => {
    const content = await stored(makeJpeg(23, 10));
    const key = thumbnailAdjustKey(recipe({ flip: true }));
    await store.writeThumbnail(org, content.sha256, "small", new Uint8Array([0xff, 0xd8, 9]), key);
    const stamp = await store.copyStamp(org, content.sha256);
    if (stamp === undefined) throw new Error("no stamp");
    expect(await store.trashContent(org, content.sha256, stamp.mtimeNs)).toBe("trashed");
    const folder = join(dir, org, "thumbnails", "small", content.sha256.slice(0, 2));
    expect(readdirSync(folder).filter((n) => n.startsWith(content.sha256))).toEqual([]);
  });
});

describe("wanted cards with a recipe (S-194, S-437b3)", () => {
  it("carries the recipe in the note and makes the card turned", { timeout: 60_000 }, async () => {
    const content = await stored(makeJpeg(600, 300));
    const turned = recipe({ turns: 1 });
    const key = thumbnailAdjustKey(turned);
    const copy = { mediaType: "image/jpeg", bytes: content.size };
    await store.wantThumbnail(org, content.sha256, CARD_THUMBNAIL_SIZE, {
      ...copy,
      adjust: turned,
    });
    await store.wantThumbnail(org, content.sha256, CARD_THUMBNAIL_SIZE, copy);
    const notes = (await store.wantedThumbnails(org, 100)).filter(
      (w) => w.sha256 === content.sha256,
    );
    expect(notes.map((w) => thumbnailAdjustKey(w.adjust)).sort()).toEqual(["", key].sort());

    const pass = await makeWantedThumbnails({ store, renderer, organizations: [org] });
    expect(pass.made).toBeGreaterThanOrEqual(2);
    const card = await store.readThumbnail(org, content.sha256, CARD_THUMBNAIL_SIZE, key);
    expect(card).toBeInstanceOf(Uint8Array);
    if (card instanceof Uint8Array) {
      expect(decodeJpeg(card)).toMatchObject({ width: 240, height: 480 });
    }
    const plain = await store.readThumbnail(org, content.sha256, CARD_THUMBNAIL_SIZE);
    expect(plain instanceof Uint8Array && decodeJpeg(plain).width).toBe(480);
    expect(
      (await store.wantedThumbnails(org, 100)).filter((w) => w.sha256 === content.sha256),
    ).toEqual([]);
  });

  it("drops a note whose recipe doesn't match its name", async () => {
    const content = await stored(makeJpeg(30, 10));
    const key = thumbnailAdjustKey(recipe({ turns: 2 }));
    await store.wantThumbnail(org, content.sha256, CARD_THUMBNAIL_SIZE, {
      mediaType: "image/jpeg",
      bytes: content.size,
      adjust: recipe({ turns: 2 }),
    });
    const folder = join(dir, org, "thumbnails", "wanted", content.sha256.slice(0, 2));
    const name = `${content.sha256}.${CARD_THUMBNAIL_SIZE}.${key}.want`;
    expect(readdirSync(folder)).toContain(name);
    // Someone else's recipe under this name: never read, taken out.
    writeFileSync(join(folder, name), `image/jpeg\n${String(content.size)}\n0\n{"turns":1}\n`, {
      mode: 0o600,
    });
    expect(
      (await store.wantedThumbnails(org, 100)).filter((w) => w.sha256 === content.sha256),
    ).toEqual([]);
    expect(readdirSync(folder)).not.toContain(name);
  });
});
