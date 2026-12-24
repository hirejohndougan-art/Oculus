/**
 * Argon2id from Node's own `crypto.argon2` (S-140, D-871).
 *
 * It came in Node 24.7 (with OpenSSL 3.2 or newer), which is why `engines`
 * asks for at least that. It replaced `hash-wasm` in worker threads (U-004,
 * D-202) and changed nothing stored: both produce the same bytes for the
 * same inputs, as the reference vectors in passwords.test.ts check.
 *
 * Each computation runs on a thread of libuv's pool, never on the event
 * loop: one 19 MiB hash takes about 20 ms of CPU, and a burst of sign-ins
 * must not stall every other request. Those threads carry no V8, so shared
 * hosting that refuses a worker thread its memory (D-241) runs this as any
 * other server does, and nothing is kept between hashes. passwords.ts keeps
 * the number at once within `MAX_CONCURRENT_HASHES`.
 */
import * as nodeCrypto from "node:crypto";

/** The Argon2id inputs: memory in KiB (m), passes (t), lanes (p). */
export interface Argon2Job {
  readonly password: Uint8Array;
  readonly salt: Uint8Array;
  readonly m: number;
  readonly t: number;
  readonly p: number;
  readonly length: number;
}

type Argon2 = typeof nodeCrypto.argon2;

/** One Argon2id computation. `argon2` is Node's own but in tests. */
export function runArgon2id(
  job: Argon2Job,
  // Missing before Node 24.7: a named import would stop every page there,
  // the public ones too, with a message that doesn't say why.
  argon2: Argon2 | null = (nodeCrypto as { readonly argon2?: Argon2 }).argon2 ?? null,
): Promise<Buffer> {
  return new Promise<Buffer>((resolve, reject) => {
    const failed = (error: unknown): void => {
      reject(
        new Error(`Argon2id failed: ${error instanceof Error ? error.message : "no reason given"}`),
      );
    };
    if (argon2 === null) {
      failed(new Error(`Oculus needs Node.js 24.7 or newer, and this is ${process.version}.`));
      return;
    }
    try {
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
          if (error) failed(error);
          else resolve(key);
        },
      );
    } catch (error) {
      // Inputs it refuses (a salt under 8 bytes, say) are thrown at once.
      failed(error);
    }
  });
}
