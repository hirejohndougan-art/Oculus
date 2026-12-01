// The public forms' seal, counts and answers (T-088h2, D-173), without a
// server: a seal fits one site's page, waits the minimum, runs out, and is
// spent once; counts slide; only `f.` fields become answers.
import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { FORM_LIMITS, FormCounter, SubmissionSeal, answersFromPost } from "./site-form-page.js";

const SITE = "3f2a1b0c-4d5e-4f60-8a71-92b3c4d5e6f7";
const PAGE = "6a2f4c1e-3b5d-4e7f-8a9b-0c1d2e3f4a5b";
const OTHER = "9e8d7c6b-5a4f-4e3d-9c2b-1a0f9e8d7c6b";
const T0 = 1_800_000_000_000;
const WAIT = FORM_LIMITS.minFillSeconds * 1000;

describe("the form's seal", () => {
  it("fits its own site's page, after the minimum, until it runs out", () => {
    const seal = new SubmissionSeal(randomBytes(32));
    const token = seal.seal(SITE, PAGE, T0);
    expect(seal.check(token, SITE, PAGE, T0 + WAIT - 1)).toBe("too_soon");
    expect(seal.check(token, SITE, PAGE, T0 + WAIT)).toBe("ok");
    expect(seal.check(token, SITE, OTHER, T0 + WAIT)).toBe("broken");
    expect(seal.check(token, OTHER, PAGE, T0 + WAIT)).toBe("broken");
    expect(seal.check(token, SITE, PAGE, T0 + FORM_LIMITS.maxFillHours * 3_600_000 + 1)).toBe(
      "expired",
    );
    expect(new SubmissionSeal().check(token, SITE, PAGE, T0 + WAIT)).toBe("broken");
  });

  it("is spent once, and refuses anything altered", () => {
    const seal = new SubmissionSeal(randomBytes(32));
    const token = seal.seal(SITE, PAGE, T0);
    expect(seal.spend(token, T0 + WAIT)).toBe(true);
    expect(seal.check(token, SITE, PAGE, T0 + WAIT)).toBe("spent");
    const fresh = seal.seal(SITE, PAGE, T0);
    expect(seal.check(fresh, SITE, PAGE, T0 + WAIT)).toBe("ok");
    // The time moved earlier, the nonce or the signature changed.
    const [opened = "", nonce = "", mac = ""] = fresh.split(".");
    for (const bad of [
      `${String(Number(opened) - 60_000).padStart(13, "0")}.${nonce}.${mac}`,
      `${opened}.${"0".repeat(32)}.${mac}`,
      `${opened}.${nonce}.${mac.slice(0, -1)}${mac.endsWith("A") ? "B" : "A"}`,
      undefined,
      42,
      "",
      `${fresh} `,
    ]) {
      expect(seal.check(bad, SITE, PAGE, T0 + WAIT)).toBe("broken");
    }
    expect(() => new SubmissionSeal(new Uint8Array(8))).toThrow();
    expect(() => seal.seal("nope", PAGE, T0)).toThrow();
  });
});

describe("the forms' counts", () => {
  it("allow up to the limit in the window, counting only what was taken", () => {
    let now = T0;
    const counts = new FormCounter(() => now);
    for (let i = 0; i < 3; i++) {
      expect(counts.allows("a", 3, 1000)).toBe(true);
      counts.count("a");
    }
    expect(counts.allows("a", 3, 1000)).toBe(false);
    expect(counts.allows("b", 3, 1000)).toBe(true);
    now += 1000;
    expect(counts.allows("a", 3, 1000)).toBe(true);
  });
});

describe("answers from a post", () => {
  it("are the f. fields, empty ones left out, odd names kept apart", () => {
    expect(
      answersFromPost({
        "f.name": "Invented",
        "f.phone": "  ",
        t: "seal",
        website: "",
        "f.Name": "x",
        "f.__proto__": "y",
      }),
    ).toEqual({ name: "Invented", "?Name": "x", "?__proto__": "y" });
  });
});
