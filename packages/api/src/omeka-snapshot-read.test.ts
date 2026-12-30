/**
 * Reading an Omeka S API into a snapshot (T-091, D-526), against a fixture
 * server on this machine: never the Society's live Omeka site.
 */
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { readOmekaSnapshot } from "./omeka-snapshot-read.js";
import { confirmedPrivateGet, type RawGet } from "./public-download.js";

const IDENTITY = "fakeIdentityForTests";
const CREDENTIAL = "fakeCredentialForTests";

const scanBytes = Buffer.from("a fake scan of a postcard");
const letterBytes = Buffer.from("a fake scan of a letter");
const sha = (b: Buffer): string => createHash("sha256").update(b).digest("hex");

interface Fixture {
  readonly resources: Record<string, unknown[]>;
  readonly files: Record<string, Buffer>;
}

function fixture(base: string): Fixture {
  const items = Array.from({ length: 5 }, (_, i) => ({
    "o:id": 10 + i,
    "o:is_public": i !== 4,
    "dcterms:title": [{ type: "literal", property_id: 1, "@value": `Item ${String(i)}` }],
  }));
  return {
    resources: {
      vocabularies: [{ "o:id": 1, "o:prefix": "dcterms" }],
      properties: [{ "o:id": 1, "o:term": "dcterms:title", "o:label": "Title" }],
      resource_classes: [],
      resource_templates: [{ "o:id": 1, "o:label": "Base Resource" }],
      sites: [{ "o:id": 1, "o:slug": "archive" }],
      item_sets: [{ "o:id": 2, "o:is_public": true }],
      items,
      media: [
        {
          "o:id": 30,
          "o:item": { "o:id": 10 },
          "o:ingester": "upload",
          "o:original_url": `${base}/files/original/postcard.jpg`,
          "o:sha256": sha(scanBytes),
        },
        {
          "o:id": 31,
          "o:item": { "o:id": 11 },
          "o:ingester": "upload",
          "o:original_url": `${base}/files/original/letter.jpg`,
          "o:sha256": sha(Buffer.from("something else")),
        },
        {
          "o:id": 32,
          "o:item": { "o:id": 12 },
          "o:ingester": "upload",
          "o:original_url": `${base}/files/original/lost.jpg`,
          "o:sha256": sha(scanBytes),
        },
        {
          "o:id": 33,
          "o:item": { "o:id": 13 },
          "o:ingester": "youtube",
          "o:source": "https://www.youtube.com/watch?v=fake",
        },
      ],
    },
    files: { "/files/original/postcard.jpg": scanBytes, "/files/original/letter.jpg": letterBytes },
  };
}

let server: Server;
let base = "";
let data: Fixture;
let requests: URL[] = [];
/** Answers 500 once for a request whose path and query contain this. */
let failOnce: string | undefined;
let redirectApiTo: string | undefined;
/** Breaks the line half-way through the reply to a request containing this, once. */
let cutOnce: string | undefined;

function answer(req: IncomingMessage, res: ServerResponse): void {
  const url = new URL(req.url ?? "/", base);
  requests.push(url);
  if (failOnce !== undefined && `${url.pathname}${url.search}`.includes(failOnce)) {
    failOnce = undefined;
    res.writeHead(500).end();
    return;
  }
  if (cutOnce !== undefined && `${url.pathname}${url.search}`.includes(cutOnce)) {
    cutOnce = undefined;
    res.writeHead(200, { "content-length": "1000" });
    res.write('[{"o:id": 10');
    setTimeout(() => res.destroy(), 20);
    return;
  }
  const api = /^\/omeka\/api\/([a-z_]+)$/u.exec(url.pathname);
  if (api !== null) {
    if (redirectApiTo !== undefined) {
      res.writeHead(302, { location: redirectApiTo }).end();
      return;
    }
    const list = data.resources[api[1] ?? ""];
    if (list === undefined) {
      res.writeHead(404).end();
      return;
    }
    const page = Number(url.searchParams.get("page"));
    const per = Number(url.searchParams.get("per_page"));
    const slice = list.slice((page - 1) * per, page * per);
    res
      .writeHead(200, {
        "content-type": "application/ld+json",
        "omeka-s-total-results": String(list.length),
      })
      .end(JSON.stringify(slice));
    return;
  }
  const file = data.files[url.pathname];
  if (file === undefined) {
    res.writeHead(404).end();
    return;
  }
  res.writeHead(200, { "content-length": String(file.length) }).end(file);
}

beforeAll(async () => {
  server = createServer(answer);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
});
afterAll(async () => {
  await new Promise<void>((resolve) => {
    server.close(() => {
      resolve();
    });
  });
});

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "oculus-omeka-snapshot-"));
  data = fixture(base);
  requests = [];
  failOnce = undefined;
  redirectApiTo = undefined;
  cutOnce = undefined;
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const noSleep = (): Promise<void> => Promise.resolve();

function allText(folder: string): string {
  let out = "";
  for (const entry of readdirSync(folder, { withFileTypes: true, recursive: true })) {
    if (entry.isFile()) out += readFileSync(join(entry.parentPath, entry.name), "latin1");
  }
  return out;
}

describe("readOmekaSnapshot", () => {
  it("reads every resource page by page, downloads checked originals and never keeps the key", async () => {
    const pauses: number[] = [];
    const result = await readOmekaSnapshot({
      address: `${base}/omeka/api/`,
      keyIdentity: IDENTITY,
      keyCredential: CREDENTIAL,
      dir,
      perPage: 2,
      pauseMs: 250,
      allowPrivate: true,
      sleep: (ms) => {
        pauses.push(ms);
        return Promise.resolve();
      },
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const m = result.manifest;
    expect(m.source).toBe(`${base}/omeka`);
    expect(m.perPage).toBe(2);
    expect(m.finishedAt).not.toBeNull();
    expect(m.resources.items).toEqual({ pages: 3, count: 5, done: true, total: 5 });
    expect(m.resources.media).toEqual({ pages: 2, count: 4, done: true, total: 4 });
    expect(m.resources.resource_classes).toEqual({ pages: 0, count: 0, done: true, total: 0 });
    // Items 10 and 11 on page 1, as Omeka sent them.
    const page1 = JSON.parse(readFileSync(join(dir, "items/page-0001.json"), "utf8")) as unknown[];
    expect(page1).toHaveLength(2);
    // The postcard kept; the letter's checksum didn't match; the lost file reported; the video is a link.
    expect(m.files).toEqual({ "30": { bytes: scanBytes.length, sha256: sha(scanBytes) } });
    expect(readFileSync(join(dir, "files/30"))).toEqual(scanBytes);
    expect(existsSync(join(dir, "files/31"))).toBe(false);
    expect(m.problems).toEqual([
      { code: "checksum_mismatch", resource: "media", id: 31 },
      { code: "file_missing", resource: "media", id: 32 },
    ]);
    expect(m.filesDone).toBe(true);
    // Every API request carried the key; no file request did.
    const apiRequests = requests.filter((u) => u.pathname.includes("/api/"));
    expect(apiRequests.every((u) => u.searchParams.get("key_identity") === IDENTITY)).toBe(true);
    expect(apiRequests.every((u) => u.searchParams.get("sort_by") === "id")).toBe(true);
    expect(
      requests.filter((u) => u.pathname.startsWith("/files/")).every((u) => u.search === ""),
    ).toBe(true);
    // A pause between every two requests, none before the first.
    expect(pauses).toHaveLength(requests.length - 1);
    expect(pauses.every((p) => p === 250)).toBe(true);
    // Nowhere in the snapshot: not the identity, not the credential.
    const text = allText(dir);
    expect(text).not.toContain(IDENTITY);
    expect(text).not.toContain(CREDENTIAL);
    expect(text).not.toContain("key_");
    // No temporary files left.
    expect(readdirSync(join(dir, "files")).filter((n) => n.endsWith(".part"))).toEqual([]);
  });

  it("stops on a failed page and resumes there, without asking again for pages already kept", async () => {
    failOnce = "/api/items?sort_by=id&sort_order=asc&page=2";
    const first = await readOmekaSnapshot({
      address: `${base}/omeka`,
      dir,
      perPage: 2,
      allowPrivate: true,
      sleep: noSleep,
    });
    expect(first.ok).toBe(false);
    if (first.ok) return;
    expect(first.code).toBe("http_error");
    expect(first.manifest?.resources.items).toMatchObject({ pages: 1, count: 2, done: false });
    expect(first.manifest?.finishedAt).toBeNull();
    requests = [];
    // A different per-page asked later is ignored: the read keeps its own.
    const second = await readOmekaSnapshot({
      address: `${base}/omeka`,
      dir,
      perPage: 50,
      allowPrivate: true,
      sleep: noSleep,
    });
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(second.manifest.resources.items).toMatchObject({ pages: 3, count: 5, done: true });
    const asked = requests.filter((u) => u.pathname.endsWith("/api/items"));
    expect(asked.map((u) => u.searchParams.get("page"))).toEqual(["2", "3"]);
    expect(requests.some((u) => u.pathname.endsWith("/api/vocabularies"))).toBe(false);
  });

  it("resumes the originals, keeping a file already downloaded", async () => {
    const first = await readOmekaSnapshot({
      address: `${base}/omeka`,
      dir,
      allowPrivate: true,
      sleep: noSleep,
    });
    expect(first.ok).toBe(true);
    requests = [];
    // A finished read does nothing more.
    const again = await readOmekaSnapshot({
      address: `${base}/omeka`,
      dir,
      allowPrivate: true,
      sleep: noSleep,
    });
    expect(again.ok).toBe(true);
    expect(requests).toEqual([]);
  });

  it("reads the metadata only when asked", async () => {
    const result = await readOmekaSnapshot({
      address: `${base}/omeka`,
      dir,
      allowPrivate: true,
      downloadFiles: false,
      sleep: noSleep,
    });
    expect(result.ok).toBe(true);
    expect(requests.some((u) => u.pathname.startsWith("/files/"))).toBe(false);
    expect(existsSync(join(dir, "files"))).toBe(false);
  });

  it("never follows an API redirect to another origin (the key is in the query)", async () => {
    redirectApiTo = "http://127.0.0.2:9/steal";
    const result = await readOmekaSnapshot({
      address: `${base}/omeka`,
      keyIdentity: IDENTITY,
      keyCredential: CREDENTIAL,
      dir,
      allowPrivate: true,
      sleep: noSleep,
    });
    expect(result).toMatchObject({ ok: false, code: "redirected_away" });
    expect(allText(dir)).not.toContain(CREDENTIAL);
  });

  it("refuses a private or local address unless the admin confirmed it", async () => {
    for (const address of [`${base}/omeka`, "http://10.0.0.5/omeka", "http://localhost/omeka"]) {
      const result = await readOmekaSnapshot({ address, dir, sleep: noSleep });
      expect(result, address).toMatchObject({ ok: false, code: "not_public" });
    }
    expect(requests).toEqual([]);
  });

  it("refuses a bad address, half a key, bad options and another installation's snapshot", async () => {
    expect(await readOmekaSnapshot({ address: "ftp://example.org", dir })).toEqual({
      ok: false,
      code: "bad_url",
    });
    expect(
      await readOmekaSnapshot({ address: "https://omeka.example.org", keyIdentity: IDENTITY, dir }),
    ).toEqual({ ok: false, code: "key_incomplete" });
    expect(
      await readOmekaSnapshot({
        address: "https://omeka.example.org",
        keyIdentity: "has space",
        keyCredential: CREDENTIAL,
        dir,
      }),
    ).toEqual({ ok: false, code: "key_incomplete" });
    expect(
      await readOmekaSnapshot({ address: "https://omeka.example.org", perPage: 500, dir }),
    ).toEqual({ ok: false, code: "invalid_options" });
    const first = await readOmekaSnapshot({
      address: `${base}/omeka`,
      dir,
      allowPrivate: true,
      downloadFiles: false,
      sleep: noSleep,
    });
    expect(first.ok).toBe(true);
    expect(
      await readOmekaSnapshot({
        address: `${base}/other`,
        dir,
        allowPrivate: true,
        sleep: noSleep,
      }),
    ).toEqual({ ok: false, code: "other_source" });
  });

  it("says when the address isn't an Omeka S API or the key isn't allowed", async () => {
    const missing = await readOmekaSnapshot({
      address: `${base}/nothing-here`,
      dir,
      allowPrivate: true,
      sleep: noSleep,
    });
    expect(missing).toMatchObject({ ok: false, code: "not_omeka" });
  });

  it("stops when asked, keeping what was read", async () => {
    const controller = new AbortController();
    const result = await readOmekaSnapshot({
      address: `${base}/omeka`,
      dir,
      perPage: 1,
      allowPrivate: true,
      signal: controller.signal,
      sleep: noSleep,
      onProgress: (p) => {
        if (p.resource === "items" && p.pages === 2) controller.abort();
      },
    });
    expect(result).toMatchObject({ ok: false, code: "stopped" });
    if (result.ok) return;
    expect(result.manifest?.resources.items.pages).toBe(2);
    const saved = JSON.parse(readFileSync(join(dir, "snapshot.json"), "utf8")) as {
      resources: { items: { pages: number } };
    };
    expect(saved.resources.items.pages).toBe(2);
  });

  it("says the site went away when a page breaks off half-way, and carries on (S-1831)", async () => {
    cutOnce = "/api/items?";
    const options = { address: `${base}/omeka`, dir, allowPrivate: true, sleep: noSleep };
    expect(await readOmekaSnapshot(options)).toMatchObject({ ok: false, code: "unreachable" });
    expect(await readOmekaSnapshot(options)).toMatchObject({ ok: true });
  });

  it("counts an original it couldn't fetch once, and not at all once it came (S-1831)", async () => {
    const options = { address: `${base}/omeka`, dir, allowPrivate: true, sleep: noSleep };
    failOnce = "postcard.jpg";
    const first = await readOmekaSnapshot(options);
    expect(first.manifest?.problems.map((p) => [p.id, p.code])).toEqual([
      [30, "file_unreachable"],
      [31, "checksum_mismatch"],
      [32, "file_missing"],
    ]);
    // As a read cut off before it finished leaves it.
    const path = join(dir, "snapshot.json");
    const saved = JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>;
    writeFileSync(path, JSON.stringify({ ...saved, filesDone: false, finishedAt: null }));
    const again = await readOmekaSnapshot(options);
    expect(again.ok).toBe(true);
    expect(again.manifest?.problems.map((p) => [p.id, p.code])).toEqual([
      [31, "checksum_mismatch"],
      [32, "file_missing"],
    ]);
    expect(again.manifest?.problemCount).toBe(2);
    expect(Object.keys(again.manifest?.files ?? {})).toEqual(["30"]);
  });

  it("stops between originals it uses again, keeping what it took (S-1831)", async () => {
    const earlier = join(dir, "earlier");
    mkdirSync(earlier);
    data.resources.media = [40, 41, 42].map((id) => {
      const bytes = Buffer.from(`an invented scan ${String(id)}`);
      writeFileSync(join(earlier, String(id)), bytes);
      return {
        "o:id": id,
        "o:item": { "o:id": 10 },
        "o:original_url": `${base}/files/original/none.jpg`,
        "o:sha256": sha(bytes),
      };
    });
    const controller = new AbortController();
    const options = {
      address: `${base}/omeka`,
      dir: join(dir, "snapshot"),
      earlierFiles: earlier,
      allowPrivate: true,
      sleep: noSleep,
    };
    const result = await readOmekaSnapshot({
      ...options,
      signal: controller.signal,
      onProgress: (p) => {
        if (p.resource === "files") controller.abort();
      },
    });
    expect(result).toMatchObject({ ok: false, code: "stopped" });
    expect(Object.keys(result.manifest?.files ?? {})).toEqual(["40"]);
    const done = await readOmekaSnapshot(options);
    expect(Object.keys(done.manifest?.files ?? {})).toEqual(["40", "41", "42"]);
    expect(done.manifest?.problemCount).toBe(0);
  });

  it("stops, never crashes, when an original can't be written here (S-1831)", async () => {
    const get: RawGet = async (url, signal) => {
      const reply = await confirmedPrivateGet(url, signal);
      // The folder goes away as the first original arrives, as a disk may refuse it.
      if (url.pathname.startsWith("/files/")) rmSync(join(dir, "files"), { recursive: true });
      return reply;
    };
    const result = await readOmekaSnapshot({
      address: `${base}/omeka`,
      dir,
      allowPrivate: true,
      sleep: noSleep,
      get,
    });
    expect(result).toMatchObject({ ok: false, code: "unreadable_snapshot" });
    expect(result.manifest?.problems).toEqual([]);
  });
});
