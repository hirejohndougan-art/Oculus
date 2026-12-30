// @vitest-environment jsdom
/** A large file sent in pieces (S-3110) against an invented server that drops calls when told to. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const MIB = 1024 * 1024;
const PIECE = 4 * MIB;

const server = vi.hoisted(() => ({
  uploads: new Map<string, number>(),
  sizes: new Map<string, number>(),
  calls: [] as string[],
  attached: [] as { name: string; size: number }[],
  /** Answers one call in place of the server: throws, or returns nothing to go on. */
  before: undefined as ((call: string) => void) | undefined,
  after: undefined as ((call: string) => void) | undefined,
}));

vi.mock("./api", async (importOriginal) => {
  const real = await importOriginal<typeof import("./api")>();
  const answer = <T>(call: string, work: () => T): Promise<T> => {
    server.calls.push(call);
    try {
      server.before?.(call);
      const value = work();
      server.after?.(call);
      return Promise.resolve(value);
    } catch (error) {
      return Promise.reject(error instanceof Error ? error : new Error("failed"));
    }
  };
  const missing = () => new real.ApiError(404, "not_found", {});
  return {
    ...real,
    api: (path: string, options: { method?: string; body?: { size: number } } = {}) =>
      answer(`${options.method ?? "GET"} ${path}`, () => {
        const id = path.split("/").at(-1) ?? "";
        if (path.endsWith("/pieces")) {
          const made = `u${String(server.sizes.size + 1)}`;
          server.uploads.set(made, 0);
          server.sizes.set(made, options.body?.size ?? 0);
          return { uploadId: made, pieceBytes: PIECE };
        }
        if (path.endsWith("/files")) return { files: server.attached };
        if (options.method === "DELETE") return { gone: server.uploads.delete(id) };
        const received = server.uploads.get(id);
        if (received === undefined) throw missing();
        return { received, size: server.sizes.get(id), pieceBytes: PIECE };
      }),
    uploadFile: (path: string, file: File) =>
      answer(`POST ${path} ${String(file.size)}`, () => {
        const piece = /^\/api\/file-pieces\/(\w+)\?at=(\d+)$/.exec(path);
        if (piece !== null) {
          const id = piece[1] ?? "";
          const received = server.uploads.get(id);
          if (received === undefined) throw missing();
          const at = Number(piece[2]);
          if (at > received) throw new real.ApiError(409, "piece_out_of_order", { received });
          server.uploads.set(id, Math.max(received, at + file.size));
          return { received: server.uploads.get(id) };
        }
        const joined = /\/pieces\/(\w+)$/.exec(path)?.[1];
        const size = joined === undefined ? file.size : (server.sizes.get(joined) ?? 0);
        if (joined !== undefined) {
          if (server.uploads.get(joined) !== size) {
            throw new real.ApiError(409, "pieces_missing", {});
          }
          server.uploads.delete(joined);
        }
        server.attached.push({ name: file.name, size });
        return { file: { name: file.name, size }, created: true, held: false };
      }),
  };
});

const { ApiError } = await import("./api");
const { uploadToRecord } = await import("./uploadInPieces");

const film = (size: number) =>
  new File([new Uint8Array(size)], "parade.mp4", { type: "video/mp4", lastModified: 5 });
const pauses: number[] = [];
const options = {
  ifMatch: 1,
  pause: (ms: number) => {
    pauses.push(ms);
    return Promise.resolve();
  },
};
const lost = () => new ApiError(0, "network_error", {});
const pieceCalls = () => server.calls.filter((c) => c.includes("?at="));

beforeEach(() => {
  server.uploads.clear();
  server.sizes.clear();
  server.calls.length = 0;
  server.attached.length = 0;
  server.before = undefined;
  server.after = undefined;
  pauses.length = 0;
  localStorage.clear();
});
afterEach(() => vi.restoreAllMocks());

describe("a record's file in pieces (S-3110)", () => {
  it("sends a small file in one request, as before", async () => {
    await uploadToRecord("r1", film(8 * MIB), options);
    expect(server.calls).toEqual([`POST /api/records/r1/files ${String(8 * MIB)}`]);
  });

  it("sends a large one in the server's pieces, says how far it is, and has them joined", async () => {
    const told: number[] = [];
    await uploadToRecord("r1", film(10 * MIB), { ...options, onProgress: (n) => told.push(n) });
    expect(pieceCalls()).toHaveLength(3);
    expect(server.attached).toEqual([{ name: "parade.mp4", size: 10 * MIB }]);
    expect(told.at(-1)).toBe(10 * MIB);
    expect(localStorage.length).toBe(0);
  });

  it("goes to pieces when the host refuses even a small file", async () => {
    server.before = (call) => {
      if (call.startsWith("POST /api/records/r1/files ")) {
        throw new ApiError(413, "payload_too_large", {});
      }
    };
    await uploadToRecord("r1", film(5 * MIB), options);
    expect(pieceCalls()).toHaveLength(2);
    expect(server.attached).toHaveLength(1);
  });

  it("waits out a dropped connection and doesn't send again what arrived", async () => {
    let drop = 1;
    // The second piece arrives, and only its answer is lost.
    server.after = (call) => {
      if (call.includes(`?at=${String(PIECE)}`) && drop-- > 0) throw lost();
    };
    await uploadToRecord("r1", film(10 * MIB), options);
    expect(pieceCalls().filter((c) => c.includes(`?at=${String(PIECE)}`))).toHaveLength(1);
    expect(pauses).toEqual([1000]);
    expect(server.attached).toHaveLength(1);
  });

  it("carries on with the same file chosen again after giving up", async () => {
    server.before = (call) => {
      if (call.includes(`?at=${String(PIECE)}`)) throw lost();
    };
    await expect(uploadToRecord("r1", film(10 * MIB), options)).rejects.toThrow("network_error");
    server.before = undefined;
    server.calls.length = 0;
    await uploadToRecord("r2", film(10 * MIB), options);
    expect(pieceCalls()[0]).toContain(`?at=${String(PIECE)}`);
    expect(server.calls.some((c) => c.endsWith("/files/pieces"))).toBe(false);
    expect(server.attached).toHaveLength(1);
  });

  it("finds the file when the answer to the last step is lost", async () => {
    server.after = (call) => {
      if (call.includes("/pieces/u1")) throw new ApiError(504, "unexpected_reply", {});
    };
    const reply = await uploadToRecord<{ created: boolean }>("r1", film(10 * MIB), options);
    expect(reply.created).toBe(true);
    expect(server.attached).toHaveLength(1);
  });

  it("stops at once when refused, and gives the pieces up when cancelled", async () => {
    server.before = (call) => {
      if (call.endsWith("/files/pieces")) throw new ApiError(413, "quota_exceeded", {});
    };
    await expect(uploadToRecord("r1", film(10 * MIB), options)).rejects.toThrow("quota_exceeded");
    expect(pauses).toEqual([]);
    const stop = new AbortController();
    server.before = (call) => {
      if (call.includes(`?at=${String(PIECE)}`)) {
        stop.abort();
        throw new ApiError(0, "cancelled", {});
      }
    };
    await expect(
      uploadToRecord("r1", film(10 * MIB), { ...options, signal: stop.signal }),
    ).rejects.toThrow("cancelled");
    expect(server.calls.at(-1)).toBe("DELETE /api/file-pieces/u1");
    expect(localStorage.length).toBe(0);
  });
});
