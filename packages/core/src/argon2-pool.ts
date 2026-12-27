/**
 * Argon2id off the event loop (U-004, D-202).
 *
 * Node's own `crypto.argon2` does the work where there is one (S-2250): it
 * came in Node 24.7, with OpenSSL 3.2, and runs on libuv's threads, which
 * carry no V8. Oculus still supports Node 22 (`engines` ">=22", D-006), so
 * without it, or if it fails, Argon2id comes from `hash-wasm` (MIT, no dependencies; its
 * Argon2 is C based on Go's x/crypto/argon2, BSD-3-Clause, compiled to
 * WebAssembly and shipped inside the package), checked against the
 * reference implementation's test vector in passwords.test.ts.
 *
 * WebAssembly runs on the thread that calls it, so each computation runs in
 * a worker thread of its own: one 19 MiB hash takes ~40 ms of CPU, and a
 * burst of sign-ins must not stall every other request the way that would
 * on the main thread. The pool holds at most `MAX_ARGON2_WORKERS` threads
 * (passwords.ts never runs more at once), started when needed and ended
 * after `IDLE_MS` without work, so an idle server doesn't keep their
 * memory. A thread that fails or exits fails only the job it held.
 *
 * Which one runs changes nothing stored: both produce the same bytes for the
 * same inputs (the test vector), so a server may move either way.
 */
import * as nodeCrypto from "node:crypto";
import { createRequire } from "node:module";
import { Worker } from "node:worker_threads";

/** The Argon2id inputs: memory in KiB (m), passes (t), lanes (p). */
export interface Argon2Job {
  readonly password: Uint8Array;
  readonly salt: Uint8Array;
  readonly m: number;
  readonly t: number;
  readonly p: number;
  readonly length: number;
}

/** Most threads the pool keeps; passwords.ts runs at most this many at once. */
export const MAX_ARGON2_WORKERS = 4;
const IDLE_MS = 60_000;

// The worker is CommonJS run from text, so it works the same from the
// TypeScript sources (tests) and the built files: it loads hash-wasm's
// Argon2 build from the path the main thread resolved.
const WORKER_SOURCE = `
const { parentPort, workerData } = require("node:worker_threads");
const { argon2id } = require(workerData.lib);
parentPort.on("message", (job) => {
  argon2id({
    password: job.password,
    salt: job.salt,
    iterations: job.t,
    parallelism: job.p,
    memorySize: job.m,
    hashLength: job.length,
    outputType: "binary",
  }).then(
    (hash) => parentPort.postMessage({ ok: true, hash }),
    (error) => parentPort.postMessage({ ok: false, message: String(error && error.message) }),
  );
});
`;

let lib: string | undefined;
function libraryPath(): string {
  lib ??= createRequire(import.meta.url).resolve("hash-wasm/dist/argon2.umd.min.js");
  return lib;
}

interface PoolWorker {
  readonly worker: Worker;
  idleTimer: NodeJS.Timeout | undefined;
  job: { resolve: (hash: Buffer) => void; reject: (error: Error) => void } | undefined;
  gone: boolean;
}

const idle: PoolWorker[] = [];
let live = 0;

/**
 * Takes a thread out of the pool at once (it no longer counts against
 * MAX_ARGON2_WORKERS, even while it is still shutting down), fails the job
 * it held, if any, and ends it.
 */
function end(w: PoolWorker, error?: Error): void {
  if (w.gone) return;
  w.gone = true;
  const at = idle.indexOf(w);
  if (at >= 0) idle.splice(at, 1);
  if (w.idleTimer !== undefined) clearTimeout(w.idleTimer);
  live -= 1;
  const job = w.job;
  w.job = undefined;
  job?.reject(error ?? new Error("The password worker was ended."));
  void w.worker.terminate();
}

function start(): PoolWorker {
  const worker = new Worker(WORKER_SOURCE, { eval: true, workerData: { lib: libraryPath() } });
  const w: PoolWorker = { worker, idleTimer: undefined, job: undefined, gone: false };
  live += 1;
  worker.on("message", (answer: { ok: boolean; hash?: Uint8Array; message?: string }) => {
    const job = w.job;
    w.job = undefined;
    if (job === undefined || w.gone) return;
    park(w);
    if (answer.ok && answer.hash instanceof Uint8Array) {
      job.resolve(Buffer.from(answer.hash.buffer, answer.hash.byteOffset, answer.hash.byteLength));
    } else {
      job.reject(new Error(`Argon2id failed: ${answer.message ?? "no answer"}`));
    }
  });
  worker.on("error", (error: unknown) => {
    end(w, error instanceof Error ? error : new Error(String(error)));
  });
  worker.on("exit", (code) => {
    end(w, new Error(`The password worker stopped (${String(code)}).`));
  });
  return w;
}

/** Back to the idle list; unreferenced, and ended after IDLE_MS. */
function park(w: PoolWorker): void {
  w.worker.unref();
  idle.push(w);
  w.idleTimer = setTimeout(() => {
    end(w);
  }, IDLE_MS);
  w.idleTimer.unref();
}

/** Ends every idle thread now, as the idle timer would (tests only). */
export function endIdleArgon2Workers(): void {
  for (const w of [...idle]) end(w);
}

/** Node's own Argon2 (24.7 and newer), as this file calls it. */
export type NodeArgon2 = (
  algorithm: "argon2id",
  parameters: {
    readonly message: Uint8Array;
    readonly nonce: Uint8Array;
    readonly memory: number;
    readonly passes: number;
    readonly parallelism: number;
    readonly tagLength: number;
  },
  done: (error: Error | null, key: Buffer) => void,
) => void;

// Read from the module, not imported by name: on an older Node a missing
// name would stop every page.
const NODE_ARGON2 = (nodeCrypto as { readonly argon2?: NodeArgon2 }).argon2;

/** Those that failed where `hash-wasm` didn't: not tried again in this process. */
const unusable = new WeakSet<NodeArgon2>();

function runNode(job: Argon2Job, argon2: NodeArgon2): Promise<Buffer> {
  return new Promise<Buffer>((resolve, reject) => {
    // One that throws at once (an OpenSSL without Argon2) rejects too.
    argon2(
      "argon2id",
      {
        message: job.password,
        nonce: job.salt,
        memory: job.m,
        passes: job.t,
        parallelism: job.p,
        tagLength: job.length,
      },
      (error, key) => {
        if (error) reject(error);
        else resolve(key);
      },
    );
  });
}

/**
 * One Argon2id computation, off the event loop: Node's own, else
 * `hash-wasm`'s (S-2250). `argon2` is Node's but in tests.
 */
export async function runArgon2id(
  job: Argon2Job,
  argon2: NodeArgon2 | undefined = NODE_ARGON2,
): Promise<Buffer> {
  if (argon2 === undefined || unusable.has(argon2)) return runPackage(job);
  try {
    return await runNode(job, argon2);
  } catch {
    const hash = await runPackage(job);
    // The inputs were right, so it is Node's that can't.
    unusable.add(argon2);
    return hash;
  }
}

/**
 * One computation by `hash-wasm`, in a worker thread. The caller
 * (passwords.ts) keeps the number at once within MAX_ARGON2_WORKERS; past
 * that this throws rather than queue, as a guard.
 */
export function runPackage(job: Argon2Job): Promise<Buffer> {
  if (onMainThread) return runHere(job);
  let w = idle.pop();
  if (w === undefined) {
    if (live >= MAX_ARGON2_WORKERS) {
      return Promise.reject(new Error("No password worker is free."));
    }
    w = start();
  }
  if (w.idleTimer !== undefined) clearTimeout(w.idleTimer);
  w.idleTimer = undefined;
  // Referenced while it works, so a command-line tool waits for its hash.
  w.worker.ref();
  const held = w;
  return new Promise<Buffer>((resolve, reject) => {
    held.job = { resolve, reject };
    held.worker.postMessage({
      password: job.password,
      salt: job.salt,
      m: job.m,
      t: job.t,
      p: job.p,
      length: job.length,
    });
  });
}

let onMainThread = false;

/**
 * Computes on the calling thread instead (T-111, D-241): for one-request
 * mode (SH-1), where each process answers one request, so nothing else
 * waits on its event loop, and where shared hosting may refuse the extra
 * virtual memory a worker thread's V8 reserves ("Failed to reserve virtual
 * memory for CodeRange", which ends the whole process).
 */
export function argon2OnMainThread(on: boolean): void {
  onMainThread = on;
}

/** Whether it is on: there are then no workers to start. */
export function argon2IsOnMainThread(): boolean {
  return onMainThread;
}

interface Argon2Lib {
  argon2id(options: {
    password: Uint8Array;
    salt: Uint8Array;
    iterations: number;
    parallelism: number;
    memorySize: number;
    hashLength: number;
    outputType: "binary";
  }): Promise<Uint8Array>;
}

async function runHere(job: Argon2Job): Promise<Buffer> {
  const library = createRequire(import.meta.url)(libraryPath()) as Argon2Lib;
  const hash = await library.argon2id({
    password: job.password,
    salt: job.salt,
    iterations: job.t,
    parallelism: job.p,
    memorySize: job.m,
    hashLength: job.length,
    outputType: "binary",
  });
  return Buffer.from(hash.buffer, hash.byteOffset, hash.byteLength);
}

/** Threads alive now (tests only). */
export function argon2WorkersAlive(): number {
  return live;
}
