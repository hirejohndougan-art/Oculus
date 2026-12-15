// A site logo as a watermark (T-158d2b2b2): a request reads the logo's cells
// from beside the thumbnails, or leaves a note for the background job and
// draws the name meanwhile; a site with no logo, a name mark and another
// organization's file draw the name. No database: the logo is given as the
// site's look gives it. The logo's bytes are invented.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { newOrganizationId, type OrganizationId } from "@oculus/core";
import type { PublicSiteMedia } from "@oculus/db";
import { LOGO_CELLS_SIZE, openFileStore, type FileStore } from "@oculus/service";
import { logoMarkOf, pictureMarkOf } from "./logo-watermark.js";

let dir: string;
let store: FileStore;
const org: OrganizationId = newOrganizationId();

async function* chunksOf(bytes: Uint8Array): AsyncIterable<Uint8Array> {
  await Promise.resolve();
  yield bytes;
}

/** An invented logo's bytes stored as the organization's content, as the site's look names it. */
async function storedLogo(bytes: Uint8Array, mediaType = "image/png"): Promise<PublicSiteMedia> {
  const got = await store.receive(org, chunksOf(bytes));
  if (!got.ok) throw new Error(got.code);
  await store.place(got.file);
  await store.discard(got.file);
  return {
    sha256: got.file.sha256,
    size: got.file.size,
    mediaType,
    width: 40,
    height: 10,
    description: "Invented logo",
    version: 1,
    scan: undefined,
  };
}

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "oculus-t158d2b2b2-"));
  store = await openFileStore({ dir });
});

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("a logo watermark's cells for a request (T-158d2b2b2)", () => {
  it("leaves a note for the job until the cells are made, then reads them", async () => {
    const logo = await storedLogo(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]));
    expect(await logoMarkOf(store, org, logo, undefined)).toBeUndefined();
    const notes = await store.wantedThumbnails(org, 100);
    expect(notes.filter((w) => w.sha256 === logo.sha256)).toEqual([
      {
        sha256: logo.sha256,
        size: LOGO_CELLS_SIZE,
        mediaType: "image/png",
        bytes: logo.size,
        attempts: 0,
      },
    ]);
    const cells = ["ww.", "wws", ".ss"];
    await store.writeLogoCells?.(org, logo.sha256, cells);
    expect(await logoMarkOf(store, org, logo, undefined)).toEqual({ sha256: logo.sha256, cells });
  });

  it("draws the name for no logo, a logo the decoders can't read, or one that can't be made", async () => {
    expect(await logoMarkOf(store, org, null, undefined)).toBeUndefined();
    expect(await logoMarkOf(store, org, undefined, undefined)).toBeUndefined();
    const svg = await storedLogo(new Uint8Array([9, 9, 9]), "image/svg+xml");
    expect(await logoMarkOf(store, org, svg, undefined)).toBeUndefined();
    const refused = await storedLogo(new Uint8Array([7, 7, 7, 7]));
    await store.writeThumbnail(org, refused.sha256, LOGO_CELLS_SIZE, "none");
    expect(await logoMarkOf(store, org, refused, undefined)).toBeUndefined();
    // Neither leaves a note.
    const noted = (await store.wantedThumbnails(org, 100)).map((w) => w.sha256);
    expect(noted).not.toContain(svg.sha256);
    expect(noted).not.toContain(refused.sha256);
  });

  it("keeps the name for a name mark and another organization's file, without reading the logo", async () => {
    const logo = await storedLogo(new Uint8Array([4, 3, 2, 1]));
    await store.writeLogoCells?.(org, logo.sha256, ["w.", "ws"]);
    let read = 0;
    const input = {
      store,
      text: "Invented Bayou Society",
      organizationId: org,
      owner: org,
      logo: () => {
        read++;
        return Promise.resolve(logo);
      },
      scanLimitBytes: undefined,
    };
    const nameMark = { kind: "name", position: "center", opacity: 50 } as const;
    const logoMark = { ...nameMark, kind: "logo" } as const;
    expect(await pictureMarkOf({ ...input, mark: nameMark })).toEqual({
      text: input.text,
      mark: nameMark,
    });
    expect(await pictureMarkOf({ ...input, mark: logoMark, owner: newOrganizationId() })).toEqual({
      text: input.text,
      mark: logoMark,
    });
    expect(read).toBe(0);
    expect(await pictureMarkOf({ ...input, mark: logoMark })).toEqual({
      text: input.text,
      mark: logoMark,
      logo: { sha256: logo.sha256, cells: ["w.", "ws"] },
    });
    expect(read).toBe(1);
  });
});
