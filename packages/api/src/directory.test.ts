// The add-on directory (T-123c, D-283, D-519) against a fake GitHub behind
// the transport: no request leaves the process. The index is trusted only
// through its signature by an update key (checked before it is parsed);
// an entry's file only with the size and SHA-256 the index lists; every
// redirect stays on GitHub's hosts; a slow or oversized reply is refused.
// Every pack and key here is invented.
import { createHash, createPrivateKey } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  AddOnDirectory,
  MAX_INDEX_BYTES,
  checkSignedIndex,
  directoryFromEnv,
} from "./directory.js";
import { GitHubReleases, type HttpGet, type HttpReply } from "./update-github.js";
import { UpdateRefusal } from "./update-manager.js";
import { signManifest } from "./update-package.js";
import { testKey } from "./update.fixtures.js";

const OWNER = "invented-org";
const REPO = "oculus";
const BASE = `https://api.github.com/repos/${OWNER}/${REPO}/contents/directory/`;

interface Canned {
  status: number;
  body?: Buffer;
  headers?: Record<string, string>;
  /** Never finishes (a slow reply). */
  hang?: boolean;
}

function reply(c: Canned, signal: AbortSignal): HttpReply {
  const body = c.body ?? Buffer.alloc(0);
  return {
    status: c.status,
    header: (name) => c.headers?.[name.toLowerCase()],
    body: (async function* () {
      if (c.hang === true) {
        await new Promise((_, reject) => {
          signal.addEventListener("abort", () => {
            reject(new Error("aborted"));
          });
        });
      }
      yield body;
    })(),
    close: () => undefined,
  };
}

function fake(files: Record<string, Canned>) {
  const seen: string[] = [];
  const get: HttpGet = (url, _headers, signal) => {
    seen.push(url.toString());
    const key = url.origin + url.pathname;
    const canned = files[key] ?? { status: 404 };
    return Promise.resolve(reply(canned, signal));
  };
  return { get, seen };
}

const key = testKey();
const other = testKey();

const packText = JSON.stringify({ format: "oculus-pack", key: "visitor-basics" });
const packBytes = Buffer.from(packText);
const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");

function index(entries: unknown[] = [entry()]) {
  return Buffer.from(JSON.stringify({ format: "oculus-directory", formatVersion: 1, entries }));
}
function entry(extra: Record<string, unknown> = {}) {
  return {
    kind: "pack",
    key: "visitor-basics",
    name: "Visitor basics",
    version: "1.0.0",
    file: "packs/visitor-basics.json",
    sha256: sha(packBytes),
    bytes: packBytes.length,
    ...extra,
  };
}
const sign = (bytes: Buffer, pem = key.pem) => signManifest(bytes, createPrivateKey(pem));

function directory(files: Record<string, Canned>, timeoutMs = 2000) {
  const f = fake(files);
  return {
    dir: new AddOnDirectory({
      source: new GitHubReleases({ owner: OWNER, repo: REPO, get: f.get }),
      keys: key.trusted,
      timeoutMs,
    }),
    seen: f.seen,
  };
}

function served(idx = index(), sig = sign(idx), file: Canned = { status: 200, body: packBytes }) {
  return {
    [`${BASE}index.json`]: { status: 200, body: idx },
    [`${BASE}index.sig`]: { status: 200, body: sig },
    [`${BASE}packs/visitor-basics.json`]: file,
  };
}

async function code(work: Promise<unknown>): Promise<string> {
  try {
    await work;
  } catch (error) {
    if (error instanceof UpdateRefusal) return error.code;
    throw error;
  }
  return "accepted";
}

describe("the signed index", () => {
  it("lists a signed index's entries, read from the fixed address only", async () => {
    const { dir, seen } = directory(served());
    const listed = await dir.list();
    expect(listed.keyId).toBe(key.keyId);
    expect(listed.entries).toEqual([entry()]);
    expect(seen.every((u) => u.startsWith(BASE) && u.endsWith("?ref=main"))).toBe(true);
  });

  it("refuses a bad signature, another key's, and a signature over other bytes", async () => {
    const idx = index();
    expect(await code(directory(served(idx, sign(idx, other.pem))).dir.list())).toBe("unknown_key");
    expect(await code(directory(served(idx, sign(index([])))).dir.list())).toBe("bad_signature");
    expect(await code(directory(served(idx, Buffer.from("{}"))).dir.list())).toBe("bad_signature");
  });

  it("refuses an index that isn't exactly right, even signed", () => {
    for (const bad of [
      index([entry({ file: "../secrets.json" })]),
      index([entry({ file: "themes/visitor-basics.json" })]),
      index([entry({ sha256: "x" })]),
      index([entry({ extra: 1 })]),
      index([entry({ name: "<b>Basics</b>" })]),
      index([entry(), entry()]),
      Buffer.from(JSON.stringify({ format: "oculus-directory", formatVersion: 2, entries: [] })),
    ]) {
      expect(() => checkSignedIndex(bad, sign(bad), key.trusted)).toThrow(UpdateRefusal);
    }
  });
});

describe("a file from the directory", () => {
  it("is handed on with the size and SHA-256 the index lists", async () => {
    const { dir } = directory(served());
    const got = await dir.fetch("pack", "visitor-basics");
    expect(got.text).toBe(packText);
    expect(await code(dir.fetch("pack", "not-listed"))).toBe("not_listed");
    expect(await code(dir.fetch("theme", "visitor-basics"))).toBe("not_listed");
  });

  it("refuses a SHA-256 mismatch and a different size", async () => {
    const changed = Buffer.from(packText.replace("visitor", "visitos"));
    expect(
      await code(
        directory(served(undefined, undefined, { status: 200, body: changed })).dir.fetch(
          "pack",
          "visitor-basics",
        ),
      ),
    ).toBe("sha256_mismatch");
    const shorter = Buffer.from(packText.slice(1));
    expect(
      await code(
        directory(served(undefined, undefined, { status: 200, body: shorter })).dir.fetch(
          "pack",
          "visitor-basics",
        ),
      ),
    ).toBe("size_mismatch");
  });

  it("refuses a redirect to another host, and follows one within GitHub", async () => {
    const away = served(undefined, undefined, {
      status: 302,
      headers: { location: "https://example.org/pack.json" },
    });
    expect(await code(directory(away).dir.fetch("pack", "visitor-basics"))).toBe("not_github");
    const inside = {
      ...served(undefined, undefined, {
        status: 302,
        headers: { location: "https://objects.githubusercontent.com/pack.json" },
      }),
      "https://objects.githubusercontent.com/pack.json": { status: 200, body: packBytes },
    };
    expect((await directory(inside).dir.fetch("pack", "visitor-basics")).text).toBe(packText);
  });

  it("refuses a slow reply and an oversized one", async () => {
    const slow = served(undefined, undefined, { status: 200, hang: true });
    expect(await code(directory(slow, 50).dir.fetch("pack", "visitor-basics"))).toBe("timed_out");
    const big = Buffer.alloc(MAX_INDEX_BYTES + 1, 32);
    expect(await code(directory(served(big, sign(big))).dir.list())).toBe("too_large");
    const longer = Buffer.concat([packBytes, Buffer.from(" ")]);
    expect(
      await code(
        directory(served(undefined, undefined, { status: 200, body: longer })).dir.fetch(
          "pack",
          "visitor-basics",
        ),
      ),
    ).toBe("too_large");
  });
});

describe("from the environment", () => {
  it("needs keys and an update source", () => {
    expect(directoryFromEnv({}, undefined)).toBeUndefined();
    expect(directoryFromEnv({ OCULUS_UPDATE_SOURCE: "off" }, key.trusted)).toBeUndefined();
    expect(directoryFromEnv({}, key.trusted)?.name).toBe("hirejohndougan-art/Oculus");
  });
});
