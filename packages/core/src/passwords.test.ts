// Password hashing and new-password rules (passwords.ts, D-052, D-068,
// D-202). All passwords here are invented.
//
// U-004 changed what a new hash is (Argon2id, not scrypt), so the tests
// that pinned a new hash's scrypt form now pin its Argon2id form, and
// scrypt hashes are made here the way every hash before U-004 was made.
import { scrypt } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  argon2OnMainThread,
  argon2WorkersAlive,
  endIdleArgon2Workers,
  runArgon2id,
  runPackage,
  type NodeArgon2,
} from "./argon2-pool.js";
import {
  ALLOWED_ARGON2ID_SETTINGS,
  ALLOWED_SCRYPT_SETTINGS,
  ARGON2ID_SETTINGS,
  MAX_CONCURRENT_HASHES,
  MAX_PASSWORD_BYTES,
  MAX_QUEUED_HASHES,
  MIN_PASSWORD_LENGTH,
  PasswordWorkBusyError,
  SCRYPT_SETTINGS,
  checkNewPassword,
  dummyPasswordHash,
  hashPassword,
  isCommonPassword,
  isPasswordHash,
  passwordContextWords,
  passwordHashNeedsRehash,
  passwordText,
  passwordWorkCount,
  scryptWorkCount,
  verifyPassword,
  verifyPasswordAllowing,
} from "./passwords.js";
import { COMMON_PASSWORDS_TEXT } from "./common-passwords.js";

const PHC = /^\$argon2id\$v=19\$m=19456,t=2,p=1\$[A-Za-z0-9+/]{22}\$[A-Za-z0-9+/]{43}$/;

function codes(result: ReturnType<typeof checkNewPassword>): string[] {
  return result.ok ? [] : result.issues.map((i) => i.code);
}

const b64 = (b: Buffer) => b.toString("base64").replace(/=+$/, "");

/** A scrypt PHC string made directly with node's scrypt (as before U-004). */
function scryptHash(password: string, ln = 14, r = 8, p = 5, fill = 7): Promise<string> {
  const salt = Buffer.alloc(16, fill);
  return new Promise((resolve, reject) => {
    scrypt(password, salt, 32, { N: 2 ** ln, r, p, maxmem: 256 * 2 ** ln * r }, (error, key) => {
      if (error) reject(error);
      else
        resolve(`$scrypt$ln=${String(ln)},r=${String(r)},p=${String(p)}$${b64(salt)}$${b64(key)}`);
    });
  });
}

/** Work started by one call: Argon2id runs at today's settings, and scrypt runs. */
async function workOf(call: () => Promise<unknown>): Promise<{ argon2: number; scrypt: number }> {
  const a = passwordWorkCount();
  const s = scryptWorkCount();
  await call();
  return { argon2: passwordWorkCount() - a, scrypt: scryptWorkCount() - s };
}

describe("Argon2id itself", () => {
  it("gives the reference implementation's answer (argon2 test.c, Argon2id v19)", async () => {
    // From the Argon2 reference implementation's tests (P-H-C/phc-winner-argon2,
    // src/test.c): "password", "somesalt", t=2, m=2^16, p=1, 32 bytes.
    const key = await runArgon2id({
      password: Buffer.from("password"),
      salt: Buffer.from("somesalt"),
      m: 65536,
      t: 2,
      p: 1,
      length: 32,
    });
    expect(key.toString("hex")).toBe(
      "09316115d5cf24ed5a15a31a3ba326e5cf32edc24702987c02b6566f61913cf7",
    );
  });

  it("gives the same answer on the main thread, with no worker (one-request hosting, D-241)", async () => {
    endIdleArgon2Workers();
    argon2OnMainThread(true);
    try {
      const key = await runArgon2id({
        password: Buffer.from("password"),
        salt: Buffer.from("somesalt"),
        m: 65536,
        t: 2,
        p: 1,
        length: 32,
      });
      expect(key.toString("hex")).toBe(
        "09316115d5cf24ed5a15a31a3ba326e5cf32edc24702987c02b6566f61913cf7",
      );
      expect(argon2WorkersAlive()).toBe(0);
    } finally {
      argon2OnMainThread(false);
    }
  });

  // S-2250: Node's own Argon2 where there is one, else the package's.
  const VECTOR = {
    password: Buffer.from("password"),
    salt: Buffer.from("somesalt"),
    m: 65536,
    t: 2,
    p: 1,
    length: 32,
  };
  const ANSWER = "09316115d5cf24ed5a15a31a3ba326e5cf32edc24702987c02b6566f61913cf7";

  it("gives the package's answer whatever Node this is, so a hash checks on either (S-2250)", async () => {
    expect((await runPackage(VECTOR)).toString("hex")).toBe(ANSWER);
    expect((await runArgon2id(VECTOR)).toString("hex")).toBe(ANSWER);
  });

  it("uses Node's own Argon2 where there is one, with the same inputs and no worker", async () => {
    endIdleArgon2Workers();
    const asked: unknown[] = [];
    const node: NodeArgon2 = (algorithm, parameters, done) => {
      asked.push([algorithm, parameters]);
      done(null, Buffer.from("Node's own"));
    };
    expect((await runArgon2id(VECTOR, node)).toString()).toBe("Node's own");
    expect(asked).toEqual([
      [
        "argon2id",
        {
          message: VECTOR.password,
          nonce: VECTOR.salt,
          memory: 65536,
          passes: 2,
          parallelism: 1,
          tagLength: 32,
        },
      ],
    ]);
    expect(argon2WorkersAlive()).toBe(0);
  });

  it("falls back to the package when Node's own fails, and doesn't try it again", async () => {
    for (const fail of ["throws", "answers"] as const) {
      let calls = 0;
      const node: NodeArgon2 = (_algorithm, _parameters, done) => {
        calls += 1;
        if (fail === "throws") throw new Error("Argon2 isn't in this OpenSSL");
        done(new Error("no memory"), Buffer.alloc(0));
      };
      expect((await runArgon2id(VECTOR, node)).toString("hex")).toBe(ANSWER);
      expect((await runArgon2id(VECTOR, node)).toString("hex")).toBe(ANSWER);
      expect(calls, fail).toBe(1);
    }
  });

  it("keeps Node's own after a job that was wrong itself", async () => {
    let calls = 0;
    const node: NodeArgon2 = (_algorithm, parameters, done) => {
      calls += 1;
      if (parameters.nonce.length < 8) throw new RangeError("nonce");
      done(null, Buffer.from("Node's own"));
    };
    await expect(runArgon2id({ ...VECTOR, salt: Buffer.from("short") }, node)).rejects.toThrow(
      /Argon2id failed/,
    );
    expect((await runArgon2id(VECTOR, node)).toString()).toBe("Node's own");
    expect(calls).toBe(2);
  });

  it("fails only the job that failed, and keeps working after it", async () => {
    // The library refuses a salt under 8 bytes: that job fails, nothing else.
    await expect(
      runArgon2id({
        password: Buffer.from("x"),
        salt: Buffer.from("short"),
        m: 19456,
        t: 2,
        p: 1,
        length: 32,
      }),
    ).rejects.toThrow(/Argon2id failed/);
    await expect(hashPassword("still working afterwards")).resolves.toMatch(PHC);
    expect(argon2WorkersAlive()).toBeLessThanOrEqual(MAX_CONCURRENT_HASHES);
  });

  it("starts new threads at once after idle ones end, even while they are still shutting down", async () => {
    await Promise.all(Array.from({ length: MAX_CONCURRENT_HASHES }, () => hashPassword("warm up")));
    endIdleArgon2Workers();
    expect(argon2WorkersAlive()).toBe(0);
    // The ended threads' exits haven't been seen yet: a full set of new
    // jobs must still find room.
    const hashes = await Promise.all(
      Array.from({ length: MAX_CONCURRENT_HASHES }, () => hashPassword("right after")),
    );
    for (const h of hashes) expect(h).toMatch(PHC);
  });

  it("runs off the event loop: timers keep firing while hashes run", async () => {
    await dummyPasswordHash();
    let ticks = 0;
    const timer = setInterval(() => {
      ticks += 1;
    }, 2);
    try {
      await Promise.all(Array.from({ length: 4 }, () => hashPassword("off the main thread")));
    } finally {
      clearInterval(timer);
    }
    expect(ticks).toBeGreaterThan(3);
    expect(argon2WorkersAlive()).toBeLessThanOrEqual(MAX_CONCURRENT_HASHES);
  });
});

describe("hashPassword and verifyPassword", () => {
  it("stores an Argon2id PHC string with OWASP's settings and a fresh salt", async () => {
    const a = await hashPassword("a long invented passphrase");
    const b = await hashPassword("a long invented passphrase");
    expect(a).toMatch(PHC);
    expect(b).toMatch(PHC);
    expect(a).not.toBe(b);
    expect(isPasswordHash(a)).toBe(true);
    expect(passwordHashNeedsRehash(a)).toBe(false);
    expect(ARGON2ID_SETTINGS).toEqual({ m: 19456, t: 2, p: 1 });
    expect(ALLOWED_ARGON2ID_SETTINGS).toEqual([{ m: 19456, t: 2, p: 1 }]);
  });

  it("accepts the right password and refuses others, compared exactly as typed", async () => {
    const stored = await hashPassword("Bayou Lantern 1897");
    expect(await verifyPassword("Bayou Lantern 1897", stored)).toEqual({
      ok: true,
      needsRehash: false,
    });
    for (const wrong of [
      "bayou lantern 1897",
      "Bayou Lantern 1897 ",
      " Bayou Lantern 1897",
      "Bayou Lantern 189",
      "",
    ]) {
      expect((await verifyPassword(wrong, stored)).ok).toBe(false);
    }
  });

  it("still accepts a scrypt hash made before U-004, and asks for it to be re-hashed", async () => {
    const old = await scryptHash("Bayou Lantern 1897");
    expect(isPasswordHash(old)).toBe(true);
    expect(passwordHashNeedsRehash(old)).toBe(true);
    expect(await verifyPassword("Bayou Lantern 1897", old)).toEqual({
      ok: true,
      needsRehash: true,
    });
    expect((await verifyPassword("bayou lantern 1897", old)).ok).toBe(false);
  });

  it("refuses a downgrade: a scrypt hash is never accepted once scrypt is dropped", async () => {
    const old = await scryptHash("Bayou Lantern 1897");
    const work = await workOf(async () => {
      expect(await verifyPasswordAllowing("Bayou Lantern 1897", old, [])).toEqual({
        ok: false,
        needsRehash: false,
      });
    });
    // Checked like an unknown user's: one Argon2id run, and no scrypt at all.
    expect(work).toEqual({ argon2: 1, scrypt: 0 });
  });

  it("refuses wrong, truncated, padded and altered hashes, and other Argon2 forms", async () => {
    await dummyPasswordHash();
    const good = await hashPassword("the real passphrase here");
    const [, , , , saltPart = "", keyPart = ""] = good.split("$");
    const flip = (s: string, at: number) =>
      s.slice(0, at) + (s[at] === "A" ? "B" : "A") + s.slice(at + 1);
    const bad = [
      good.slice(0, -1),
      good + "A",
      good + "==",
      good.replace(keyPart, keyPart.slice(0, 22)),
      good.replace(keyPart, flip(keyPart, 5)),
      good.replace(saltPart, flip(saltPart, 3)),
      good.replace("$argon2id$", "$argon2i$"),
      good.replace("$argon2id$", "$argon2d$"),
      good.replace("v=19", "v=16"),
      good.replace("$v=19", ""),
      good.replace("m=19456", "m=8"),
      good.replace("m=19456", "m=4194304"),
      good.replace("t=2", "t=1"),
      good.replace("t=2", "t=99"),
      good.replace("p=1", "p=8"),
      good.replace("m=19456,t=2,p=1", "t=2,m=19456,p=1"),
      good.replace("m=19456,t=2,p=1", "m=19456,t=2,p=1,keyid=AAAA"),
      good.toUpperCase(),
      `${good}\n`,
    ];
    for (const stored of bad) {
      const work = await workOf(async () => {
        expect(await verifyPassword("the real passphrase here", stored)).toEqual({
          ok: false,
          needsRehash: false,
        });
      });
      // Never run with odd settings: at the cost of an unknown user.
      expect(work, stored).toEqual({ argon2: 1, scrypt: 1 });
    }
    // Only a changed key or salt still parses; both fail.
    expect(bad.filter((h) => isPasswordHash(h))).toHaveLength(2);
  });

  it("treats composed and decomposed forms as the same password (NFC)", async () => {
    const composed = "café au lait at noon";
    const decomposed = "café au lait at noon";
    for (const [made, typed] of [
      [composed, decomposed],
      [decomposed, composed],
    ] as const) {
      const stored = await hashPassword(made);
      expect((await verifyPassword(typed, stored)).ok).toBe(true);
    }
    expect(passwordText(decomposed)).toBe(composed);
    // NFC, not NFKC: a full-width letter stays a different password.
    const stored = await hashPassword("plain ascii passphrase");
    expect((await verifyPassword("plain ascii passphrasｅ", stored)).ok).toBe(false);
  });

  it("refuses text with a lone surrogate", async () => {
    await dummyPasswordHash();
    const stored = await hashPassword("a password before the test");
    for (const broken of ["half \ud800 pair", "\udc00 low first", "ends high \udbff"]) {
      expect(passwordText(broken)).toBeUndefined();
      await expect(hashPassword(broken)).rejects.toThrow(TypeError);
      const work = await workOf(async () => {
        expect((await verifyPassword(broken, stored)).ok).toBe(false);
      });
      expect(work).toEqual({ argon2: 1, scrypt: 1 });
    }
    expect(passwordText("an emoji \u{1F600} pair")).toBe("an emoji \u{1F600} pair");
  });

  it("costs one Argon2id run at today's settings for every check, and one scrypt run for every failure", async () => {
    await dummyPasswordHash();
    const stored = await hashPassword("one two three four five");
    const old = await scryptHash("one two three four five");
    const cases: [unknown, string | undefined, { argon2: number; scrypt: number }][] = [
      ["one two three four five", stored, { argon2: 1, scrypt: 0 }],
      ["wrong password here", stored, { argon2: 1, scrypt: 1 }],
      ["wrong password here", old, { argon2: 1, scrypt: 1 }],
      ["anything at all", undefined, { argon2: 1, scrypt: 1 }],
      ["anything at all", "$scrypt$ln=14,r=8,p=5$short$short", { argon2: 1, scrypt: 1 }],
      ["anything at all", "$argon2id$v=19$m=19456,t=2,p=1$short$short", { argon2: 1, scrypt: 1 }],
      ["anything at all", "plain text", { argon2: 1, scrypt: 1 }],
      ["", stored, { argon2: 1, scrypt: 1 }],
      ["", old, { argon2: 1, scrypt: 1 }],
      ["x".repeat(MAX_PASSWORD_BYTES + 1), stored, { argon2: 1, scrypt: 1 }],
      ["x".repeat(MAX_PASSWORD_BYTES + 1), old, { argon2: 1, scrypt: 1 }],
      [12345678, stored, { argon2: 1, scrypt: 1 }],
      [undefined, stored, { argon2: 1, scrypt: 1 }],
      // A right password for a scrypt hash: scrypt only (sign-in then
      // pays for the new Argon2id hash).
      ["one two three four five", old, { argon2: 0, scrypt: 1 }],
    ];
    for (const [password, hash, expected] of cases) {
      expect(await workOf(() => verifyPassword(password, hash)), String(hash)).toEqual(expected);
    }
  });

  it("refuses an unknown user, a damaged hash and an over-long password", async () => {
    const stored = await hashPassword("x".repeat(MAX_PASSWORD_BYTES));
    expect((await verifyPassword("x".repeat(MAX_PASSWORD_BYTES), stored)).ok).toBe(true);
    expect((await verifyPassword("x".repeat(MAX_PASSWORD_BYTES + 1), stored)).ok).toBe(false);
    expect((await verifyPassword("whatever it is", undefined)).ok).toBe(false);
    expect((await verifyPassword("whatever it is", stored.slice(0, -1))).ok).toBe(false);
    // The dummy hash itself never matches what it was made from: nobody knows it.
    expect((await verifyPassword("", await dummyPasswordHash())).ok).toBe(false);
  });

  // A scrypt settings change, simulated: older settings (ln=12, r=8, p=1)
  // accepted beside the pre-U-004 ones (D-068's rule).
  const WITH_PREVIOUS = [SCRYPT_SETTINGS, { ln: 12, r: 8, p: 1 }] as const;

  it("pads a failed check against an older, cheaper scrypt setting to the full cost", async () => {
    await dummyPasswordHash();
    const old = await scryptHash("an older stored password", 12, 8, 1);
    expect(
      await workOf(async () => {
        expect(
          (await verifyPasswordAllowing("not the older password", old, WITH_PREVIOUS)).ok,
        ).toBe(false);
      }),
    ).toEqual({ argon2: 1, scrypt: 2 });
    expect(
      await workOf(async () => {
        expect(
          await verifyPasswordAllowing("an older stored password", old, WITH_PREVIOUS),
        ).toEqual({ ok: true, needsRehash: true });
      }),
    ).toEqual({ argon2: 0, scrypt: 1 });
    expect(passwordHashNeedsRehash(old, WITH_PREVIOUS)).toBe(true);
  });

  it("refuses every stored scrypt setting outside the accepted set, at the cost of an unknown user", async () => {
    await dummyPasswordHash();
    expect(ALLOWED_SCRYPT_SETTINGS).toEqual([{ ln: 14, r: 8, p: 5 }]);
    const old = await scryptHash("an older stored password", 12, 8, 1);
    expect(isPasswordHash(old)).toBe(false);
    expect(passwordHashNeedsRehash(old)).toBe(true);
    // Not run at all, even with the right password: like an unknown user.
    expect(
      await workOf(async () => {
        expect(await verifyPassword("an older stored password", old)).toEqual({
          ok: false,
          needsRehash: false,
        });
      }),
    ).toEqual({ argon2: 1, scrypt: 1 });
    const salt = "A".repeat(22);
    const key = "A".repeat(43);
    for (const settings of [
      "ln=21,r=8,p=1",
      "ln=9,r=8,p=1",
      "ln=18,r=2,p=4",
      "ln=16,r=1,p=1",
      "ln=14,r=8,p=4",
      "ln=14,r=8,p=6",
      "ln=13,r=8,p=5",
      "ln=14,r=9,p=5",
    ]) {
      const stored = `$scrypt$${settings}$${salt}$${key}`;
      expect(isPasswordHash(stored)).toBe(false);
      expect(await workOf(() => verifyPassword("anything", stored))).toEqual({
        argon2: 1,
        scrypt: 1,
      });
    }
    expect(isPasswordHash(`$scrypt$ln=14,r=8,p=5$${salt}$${key}`)).toBe(true);
    expect(isPasswordHash(`$argon2id$v=19$m=19456,t=2,p=1$${salt}$${key}`)).toBe(true);
    expect(isPasswordHash(`$argon2i$v=19$m=19456,t=2,p=1$${salt}$${key}`)).toBe(false);
  });

  it("takes about the same time to fail for every kind of stored hash, and for no user at all", async () => {
    await dummyPasswordHash();
    const current = await hashPassword("a stored password here");
    const legacy = await scryptHash("a stored password here");
    const odd = await scryptHash("a stored password here", 11, 8, 1);
    const previous = await scryptHash("a stored password here", 12, 8, 1);
    // Each sample times the baseline and the other check back to back, so a burst of load
    // from other work on the machine hits both; the median of the per-pair ratios is compared.
    // (Timing them in separate blocks failed on a busy two-core machine: 0.57 and 1.99.)
    const ratioTo = async (check: () => Promise<unknown>): Promise<number> => {
      const ratios: number[] = [];
      for (let i = 0; i < 9; i++) {
        const t0 = performance.now();
        await verifyPassword("wrong", current);
        const t1 = performance.now();
        await check();
        const t2 = performance.now();
        ratios.push((t2 - t1) / (t1 - t0));
      }
      return ratios.sort((x, y) => x - y)[4] ?? 0;
    };
    for (const other of [
      () => verifyPassword("wrong", undefined),
      // The one that mattered most for U-004: a person whose hash is still
      // scrypt, against a new hash and against nobody.
      () => verifyPassword("wrong", legacy),
      () => verifyPassword("wrong", odd),
      () => verifyPassword("a stored password here", odd),
      () => verifyPassword("wrong", current.slice(0, -2)),
      () => verifyPasswordAllowing("wrong", previous, WITH_PREVIOUS),
    ]) {
      const ratio = await ratioTo(other);
      expect(ratio).toBeGreaterThan(0.6);
      expect(ratio).toBeLessThan(1.8);
    }
  }, 120_000);

  it("refuses to hash what isn't a password", async () => {
    await expect(hashPassword("x".repeat(MAX_PASSWORD_BYTES + 1))).rejects.toThrow(RangeError);
    // 512 two-byte characters are 1,024 bytes: allowed; one more is not.
    await expect(hashPassword("é".repeat(512))).resolves.toMatch(PHC);
    await expect(hashPassword("é".repeat(513))).rejects.toThrow(RangeError);
    await expect(hashPassword(42 as unknown as string)).rejects.toThrow(TypeError);
    await expect(hashPassword("")).rejects.toThrow(RangeError);
  });

  it("refuses work beyond the queue instead of growing without bound", async () => {
    const total = MAX_CONCURRENT_HASHES + MAX_QUEUED_HASHES + 5;
    const results = await Promise.allSettled(
      Array.from({ length: total }, () => hashPassword("queued password test")),
    );
    const busy = results.filter(
      (r) => r.status === "rejected" && r.reason instanceof PasswordWorkBusyError,
    );
    expect(busy).toHaveLength(5);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(total - 5);
    expect(argon2WorkersAlive()).toBeLessThanOrEqual(MAX_CONCURRENT_HASHES);
    // Afterwards the slots are free again.
    await expect(hashPassword("after the burst")).resolves.toMatch(PHC);
  }, 60_000);

  it("never answers busy after a wrong password: a full queue refuses before any work", async () => {
    await dummyPasswordHash();
    const stored = await hashPassword("the right one for this test");
    const total = MAX_CONCURRENT_HASHES + MAX_QUEUED_HASHES + 3;
    const before = passwordWorkCount();
    const results = await Promise.allSettled(
      Array.from({ length: total }, () => verifyPassword("a wrong guess here", stored)),
    );
    const busy = results.filter(
      (r) => r.status === "rejected" && r.reason instanceof PasswordWorkBusyError,
    );
    expect(busy).toHaveLength(3);
    // Every check that started finished with its padding: none was cut off.
    const done = results.filter((r) => r.status === "fulfilled");
    expect(done).toHaveLength(total - 3);
    expect(passwordWorkCount() - before).toBe(total - 3);
  }, 120_000);
});

describe("checkNewPassword", () => {
  it("counts characters, not bytes or UTF-16 units, for the minimum", () => {
    expect(codes(checkNewPassword("a".repeat(MIN_PASSWORD_LENGTH - 1)))).toEqual(["too_short"]);
    expect(codes(checkNewPassword("qzv7#kfw"))).toEqual([]);
    // Seven emoji are 14 UTF-16 units but 7 characters.
    expect(codes(checkNewPassword("\u{1F600}".repeat(7)))).toEqual(["too_short"]);
    expect(codes(checkNewPassword("\u{1F600}".repeat(8)))).toEqual([]);
  });

  it("allows up to 1,024 bytes, without composition rules", () => {
    expect(codes(checkNewPassword("lowercase only words here"))).toEqual([]);
    expect(codes(checkNewPassword("é".repeat(512)))).toEqual([]);
    expect(codes(checkNewPassword("é".repeat(513)))).toEqual(["too_long"]);
  });

  it("returns the password as given apart from NFC, and measures the NFC form", () => {
    const r = checkNewPassword("  spaces kept at both ends  ");
    expect(r).toEqual({ ok: true, value: "  spaces kept at both ends  " });
    expect(checkNewPassword("cafe\u0301 au lait at noon")).toEqual({
      ok: true,
      value: "caf\u00e9 au lait at noon",
    });
    // Eight code points decomposed, four once composed.
    expect(codes(checkNewPassword("e\u0301".repeat(4)))).toEqual(["too_short"]);
    expect(codes(checkNewPassword("broken \ud800 password"))).toEqual(["invalid_text"]);
  });

  it("refuses common passwords whatever their case", () => {
    expect(isCommonPassword("password1")).toBe(true);
    expect(codes(checkNewPassword("password1"))).toEqual(["common_password"]);
    expect(codes(checkNewPassword("PASSWORD1"))).toEqual(["common_password"]);
    expect(codes(checkNewPassword("qwertyuiop"))).toEqual(["common_password"]);
    const list = COMMON_PASSWORDS_TEXT.split("\n").filter((l) => l !== "");
    expect(list.length).toBeGreaterThan(2000);
    expect(list.every((l) => l.length >= MIN_PASSWORD_LENGTH && l === l.toLowerCase())).toBe(true);
  });

  it("refuses passwords that are mostly context words, and allows passphrases using one", () => {
    expect(codes(checkNewPassword("Dickinson2026"))).toEqual(["context_words"]);
    expect(codes(checkNewPassword("oculusoculus!"))).toEqual(["context_words"]);
    expect(codes(checkNewPassword("HistoricalSociety1"))).toEqual(["context_words"]);
    expect(codes(checkNewPassword("we walked along dickinson bayou at dusk"))).toEqual([]);
    const context = {
      email: "pat.example@example.org",
      displayName: "Pat Example",
      organizationName: "Riverbend Heritage Trust",
    };
    expect(codes(checkNewPassword("Riverbend!!42", context))).toEqual(["context_words"]);
    expect(codes(checkNewPassword("PatExample99", context))).toEqual(["context_words"]);
    expect(codes(checkNewPassword("heritage-trust-7", context))).toEqual(["context_words"]);
    expect(codes(checkNewPassword("Riverbend!!42"))).toEqual([]);
    expect(passwordContextWords(context)).toEqual(
      expect.arrayContaining(["oculus", "example", "riverbend", "heritage", "trust"]),
    );
    // Words under 4 letters are not context words ("pat", "org").
    expect(passwordContextWords(context)).not.toContain("pat");
    expect(passwordContextWords(context)).not.toContain("org");
  });

  it("finds context words the same way whether accents are composed or not", () => {
    const decomposed = { displayName: "Ame\u0301lie Example", email: "ame\u0301lie@example.org" };
    const composed = { displayName: "Am\u00e9lie Example" };
    expect(passwordContextWords(decomposed)).toContain("am\u00e9lie");
    expect(codes(checkNewPassword("Am\u00e9lie!!2026", decomposed))).toEqual(["context_words"]);
    expect(codes(checkNewPassword("Ame\u0301lie!!2026", composed))).toEqual(["context_words"]);
    // Without the mark the word would have split into "ame" and "lie".
    expect(passwordContextWords(decomposed)).not.toContain("ame");
  });

  it("refuses what isn't text, and never repeats the password in a message", () => {
    expect(codes(checkNewPassword(12345678))).toEqual(["not_text"]);
    expect(codes(checkNewPassword(undefined))).toEqual(["not_text"]);
    for (const p of ["short", "password1", "Dickinson2026", "é".repeat(600)]) {
      const r = checkNewPassword(p);
      expect(r.ok).toBe(false);
      if (!r.ok) for (const i of r.issues) expect(i.message).not.toContain(p);
    }
  });
});
