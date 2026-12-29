// "Download all" for a backup in many parts (S-227): one part after
// another, a part cut off asked for again once, a link gone for good not
// asked again, stopping, and carrying on from a part.
import { describe, expect, it } from "vitest";
import { downloadParts, PartsStopped, saveIntoFolder, type Part } from "./downloadParts";

const parts: Part[] = [1, 2, 3].map((n) => ({
  part: n,
  url: `/api/system/backups/download/token/${String(n)}`,
  fileName: `b.part-00${String(n)}-of-003`,
  bytes: 4,
}));

const u = (i: number): string => parts[i]?.url ?? "";

function answers(script: Record<string, (() => Response)[]>) {
  const asked: string[] = [];
  const fetcher = ((url: string) => {
    asked.push(url);
    const next = script[url]?.shift();
    return next === undefined ? Promise.reject(new Error("offline")) : Promise.resolve(next());
  }) as unknown as typeof fetch;
  return { asked, fetcher };
}
const ok = () => new Response("abcd");
const err = (status: number, code: string) => () =>
  new Response(JSON.stringify({ error: code }), { status });

describe("downloadParts (S-227)", () => {
  it("fetches and saves every part in order, one at a time", async () => {
    const { asked, fetcher } = answers({
      [u(0)]: [ok],
      [u(1)]: [ok],
      [u(2)]: [ok],
    });
    const saved: string[] = [];
    let running = 0;
    const done: number[] = [];
    await downloadParts(
      parts,
      async (p, r) => {
        running++;
        expect(running).toBe(1);
        saved.push(`${p.fileName}:${await r.text()}`);
        running--;
      },
      { fetch: fetcher, progress: (n) => done.push(n) },
    );
    expect(asked).toEqual(parts.map((p) => p.url));
    expect(saved).toEqual(parts.map((p) => `${p.fileName}:abcd`));
    expect(done).toEqual([1, 2, 3]);
  });

  it("asks again once for a part cut off, then stops saying where", async () => {
    const { asked, fetcher } = answers({
      [u(0)]: [ok],
      [u(1)]: [ok, ok],
    });
    let cuts = 0;
    const err1 = await downloadParts(
      parts,
      (p) => {
        if (p.part === 2) {
          cuts++;
          return Promise.reject(new Error("cut off"));
        }
        return Promise.resolve();
      },
      { fetch: fetcher },
    ).catch((e: unknown) => e);
    expect(err1).toBeInstanceOf(PartsStopped);
    expect(err1).toMatchObject({ code: "failed", part: 2 });
    expect(cuts).toBe(2);
    expect(asked.filter((url) => url === u(2))).toEqual([]);
  });

  it("never asks again for a link gone for good, and says why", async () => {
    const { asked, fetcher } = answers({ [u(0)]: [err(410, "expired")] });
    await expect(
      downloadParts(parts, () => Promise.resolve(), { fetch: fetcher }),
    ).rejects.toMatchObject({
      code: "expired",
      part: 1,
    });
    expect(asked).toHaveLength(1);
  });

  it("retries a passing server error once", async () => {
    const { fetcher } = answers({
      [u(0)]: [err(503, "unavailable"), ok],
      [u(1)]: [ok],
      [u(2)]: [ok],
    });
    await downloadParts(parts, () => Promise.resolve(), { fetch: fetcher });
  });

  it("carries on from a part, and stops when asked", async () => {
    const { asked, fetcher } = answers({ [u(1)]: [ok], [u(2)]: [ok] });
    const stop = new AbortController();
    await expect(
      downloadParts(
        parts,
        () => {
          stop.abort();
          return Promise.resolve();
        },
        { fetch: fetcher, from: 2, signal: stop.signal },
      ),
    ).rejects.toMatchObject({ code: "stopped", part: 3 });
    expect(asked).toEqual([u(1)]);
  });
});

describe("saving into a folder (S-2023)", () => {
  function folder() {
    const files: string[] = [];
    let aborted = 0;
    return {
      files,
      aborted: () => aborted,
      handle: {
        getFileHandle: () =>
          Promise.resolve({
            createWritable: () => {
              let text = "";
              const stream = new WritableStream<Uint8Array>({
                write(chunk) {
                  text += new TextDecoder().decode(chunk);
                },
                close() {
                  files.push(text);
                },
                abort() {
                  aborted += 1;
                },
              });
              return Promise.resolve(stream as never);
            },
          }),
      },
    };
  }

  it("never keeps a part that ended early as a whole one: it is asked for again", async () => {
    const { asked, fetcher } = answers({
      [u(0)]: [() => new Response("ab"), ok],
      [u(1)]: [ok],
      [u(2)]: [ok],
    });
    const f = folder();
    await downloadParts(parts, saveIntoFolder(f.handle), { fetch: fetcher });
    expect(asked).toEqual([u(0), u(0), u(1), u(2)]);
    expect(f.files).toEqual(["abcd", "abcd", "abcd"]);
    expect(f.aborted()).toBe(1);
  });
});
