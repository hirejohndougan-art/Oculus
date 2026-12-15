// The resumable SHA-256 (T-144b2, D-544): the same digest as Node's on
// every length around the block and padding edges, on FIPS 180's examples,
// and when saved and taken up again at any block, in any chunking.
import { createHash, randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { ResumableSha256 } from "./fixity-sha256.js";

const node = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");

describe("ResumableSha256 (T-144b2)", () => {
  it("matches FIPS 180-4's examples", () => {
    const one = new ResumableSha256();
    one.update(Buffer.from("abc"));
    expect(one.hex()).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    const two = new ResumableSha256();
    two.update(Buffer.from("abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq"));
    expect(two.hex()).toBe("248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1");
    expect(new ResumableSha256().hex()).toBe(
      "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    );
  });

  it("matches Node's hash on every length up to five blocks", () => {
    for (let n = 0; n <= 320; n++) {
      const bytes = randomBytes(n);
      const h = new ResumableSha256();
      h.update(bytes);
      expect(h.hex(), String(n)).toBe(node(bytes));
    }
  });

  it("matches in odd chunks, and when saved and taken up at each block", () => {
    const bytes = randomBytes(64 * 37 + 21);
    const whole = node(bytes);
    for (const cut of [0, 64, 640, 64 * 36, 64 * 37]) {
      const first = new ResumableSha256();
      // Chunks that don't line up with blocks: the saved state leaves the rest behind.
      for (let at = 0; at < cut + 30 && at < bytes.length; at += 7) {
        first.update(bytes.subarray(at, Math.min(at + 7, cut + 30, bytes.length)));
      }
      const saved = first.snapshot();
      expect(saved.doneBytes % 64).toBe(0);
      expect(saved.doneBytes).toBeLessThanOrEqual(cut + 30);
      const next = new ResumableSha256(saved);
      expect(next.length).toBe(saved.doneBytes);
      for (let at = saved.doneBytes; at < bytes.length; at += 1000) {
        next.update(bytes.subarray(at, Math.min(at + 1000, bytes.length)));
      }
      expect(next.hex(), String(cut)).toBe(whole);
    }
  });

  it("matches on a few megabytes in 64 KiB reads", () => {
    const bytes = randomBytes(3 * 1024 * 1024 + 5);
    const h = new ResumableSha256();
    for (let at = 0; at < bytes.length; at += 65536) h.update(bytes.subarray(at, at + 65536));
    expect(h.hex()).toBe(node(bytes));
  });

  it("refuses a state that isn't one it saved, and input after the digest", () => {
    expect(() => new ResumableSha256({ doneBytes: 10, state: "0".repeat(64) })).toThrow(RangeError);
    expect(() => new ResumableSha256({ doneBytes: 64, state: "x".repeat(64) })).toThrow(RangeError);
    expect(() => new ResumableSha256({ doneBytes: -64, state: "0".repeat(64) })).toThrow(
      RangeError,
    );
    const h = new ResumableSha256();
    h.hex();
    expect(() => {
      h.update(Buffer.from("a"));
    }).toThrow();
  });
});
