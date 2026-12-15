/**
 * SHA-256 (FIPS 180-4) whose state can be saved and taken up again (T-144b2,
 * D-544): the fixity pass stops at its time limit, so a copy larger than
 * one pass can read is checked across several, from where the last one got.
 * Node's own hash can't be saved, so this one is written out; it is checked
 * against Node's on every length up to a few blocks and on large random
 * inputs, and against FIPS 180's examples (fixity-sha256.test.ts).
 *
 * `snapshot` gives the state after the whole 64-byte blocks hashed so far;
 * the bytes past the last whole block are read again by the next pass.
 */

const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

const INITIAL = [
  0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
];

/** The largest input it takes: 1 TiB, as stored_files allows. */
const MAX_BYTES = 1024 ** 4;

/** A saved state: the bytes hashed (a multiple of 64) and the eight words as hex. */
export interface Sha256Snapshot {
  readonly doneBytes: number;
  readonly state: string;
}

export class ResumableSha256 {
  private readonly h = new Uint32Array(8);
  private readonly w = new Uint32Array(64);
  private readonly block = new Uint8Array(64);
  private buffered = 0;
  /** Bytes in whole blocks compressed so far. */
  private compressed = 0;
  private finished = false;

  /** A new hash, or one taken up from `from` (`snapshot`'s answer). */
  constructor(from?: Sha256Snapshot) {
    if (from === undefined) {
      this.h.set(INITIAL);
      return;
    }
    if (
      !Number.isSafeInteger(from.doneBytes) ||
      from.doneBytes < 0 ||
      from.doneBytes % 64 !== 0 ||
      from.doneBytes > MAX_BYTES ||
      !/^[0-9a-f]{64}$/.test(from.state)
    ) {
      throw new RangeError("Not a saved SHA-256 state.");
    }
    for (let i = 0; i < 8; i++) {
      this.h[i] = Number.parseInt(from.state.slice(i * 8, i * 8 + 8), 16);
    }
    this.compressed = from.doneBytes;
  }

  /** Bytes taken so far, whole blocks and the part of one waiting. */
  get length(): number {
    return this.compressed + this.buffered;
  }

  update(data: Uint8Array): void {
    if (this.finished) throw new Error("The hash is finished.");
    if (this.length + data.length > MAX_BYTES) throw new RangeError("Too much input.");
    let at = 0;
    if (this.buffered > 0) {
      const take = Math.min(64 - this.buffered, data.length);
      this.block.set(data.subarray(0, take), this.buffered);
      this.buffered += take;
      at = take;
      if (this.buffered < 64) return;
      this.compress(this.block, 0);
      this.buffered = 0;
    }
    while (data.length - at >= 64) {
      this.compress(data, at);
      at += 64;
    }
    if (at < data.length) {
      this.block.set(data.subarray(at), 0);
      this.buffered = data.length - at;
    }
  }

  /** The state after the whole blocks so far; the waiting bytes are not in it. */
  snapshot(): Sha256Snapshot {
    let state = "";
    for (let i = 0; i < 8; i++) state += (this.h[i] ?? 0).toString(16).padStart(8, "0");
    return { doneBytes: this.compressed, state };
  }

  /** The digest, as 64 lower-case hex digits. The hash takes nothing more after it. */
  hex(): string {
    if (this.finished) throw new Error("The hash is finished.");
    const total = this.length;
    const pad = new Uint8Array(this.buffered < 56 ? 64 - this.buffered : 128 - this.buffered);
    pad[0] = 0x80;
    // The length in bits, big-endian, in the last eight bytes.
    const bits = total * 8;
    const high = Math.floor(bits / 0x100000000);
    const low = bits >>> 0;
    const end = pad.length;
    pad[end - 8] = high >>> 24;
    pad[end - 7] = (high >>> 16) & 0xff;
    pad[end - 6] = (high >>> 8) & 0xff;
    pad[end - 5] = high & 0xff;
    pad[end - 4] = low >>> 24;
    pad[end - 3] = (low >>> 16) & 0xff;
    pad[end - 2] = (low >>> 8) & 0xff;
    pad[end - 1] = low & 0xff;
    // The first padding block completes the waiting bytes; a second follows
    // when the length didn't fit (`update` would count the padding as input).
    const first = 64 - this.buffered;
    this.block.set(pad.subarray(0, first), this.buffered);
    this.compress(this.block, 0);
    if (first < pad.length) this.compress(pad, first);
    this.finished = true;
    return this.snapshot().state;
  }

  private compress(data: Uint8Array, offset: number): void {
    const w = this.w;
    for (let i = 0; i < 16; i++) {
      const j = offset + i * 4;
      w[i] =
        ((data[j] ?? 0) << 24) |
        ((data[j + 1] ?? 0) << 16) |
        ((data[j + 2] ?? 0) << 8) |
        (data[j + 3] ?? 0);
    }
    for (let i = 16; i < 64; i++) {
      const a = w[i - 15] ?? 0;
      const b = w[i - 2] ?? 0;
      const s0 = ((a >>> 7) | (a << 25)) ^ ((a >>> 18) | (a << 14)) ^ (a >>> 3);
      const s1 = ((b >>> 17) | (b << 15)) ^ ((b >>> 19) | (b << 13)) ^ (b >>> 10);
      w[i] = ((w[i - 16] ?? 0) + s0 + (w[i - 7] ?? 0) + s1) | 0;
    }
    const h = this.h;
    let a = h[0] ?? 0;
    let b = h[1] ?? 0;
    let c = h[2] ?? 0;
    let d = h[3] ?? 0;
    let e = h[4] ?? 0;
    let f = h[5] ?? 0;
    let g = h[6] ?? 0;
    let hh = h[7] ?? 0;
    for (let i = 0; i < 64; i++) {
      const s1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const t1 = (hh + s1 + ch + (K[i] ?? 0) + (w[i] ?? 0)) | 0;
      const s0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (s0 + maj) | 0;
      hh = g;
      g = f;
      f = e;
      e = (d + t1) | 0;
      d = c;
      c = b;
      b = a;
      a = (t1 + t2) | 0;
    }
    h[0] = (h[0] ?? 0) + a;
    h[1] = (h[1] ?? 0) + b;
    h[2] = (h[2] ?? 0) + c;
    h[3] = (h[3] ?? 0) + d;
    h[4] = (h[4] ?? 0) + e;
    h[5] = (h[5] ?? 0) + f;
    h[6] = (h[6] ?? 0) + g;
    h[7] = (h[7] ?? 0) + hh;
    this.compressed += 64;
  }
}
