// Site password rules (T-019d1, site-passwords.ts): 15 characters at least,
// with and without the site's own words, the person's rules otherwise, and
// the two throttle keys. Every password here is invented.
import { describe, expect, it } from "vitest";
import {
  MIN_SITE_PASSWORD_LENGTH,
  SITE_THROTTLE,
  SITE_USER_THROTTLE,
  checkNewSitePassword,
  siteThrottleKey,
  siteThrottleUserKey,
  PUBLIC_ACCESS,
  SITE_PUBLIC_THROTTLE,
  VISITOR_THROTTLE,
  VISITOR_UNLOCK_SECONDS,
  hashVisitorToken,
  isPublicAccess,
  isVisitorToken,
  newVisitorToken,
  siteThrottlePublicKey,
  visitorThrottleKey,
  type SitePasswordContext,
} from "./site-passwords.js";
import { ACCOUNT_THROTTLE, throttleAttempt } from "./sign-in-throttle.js";

const SITE = "3f1c2a9e-8b7d-4c6e-9a1b-2d3e4f5a6b7c";
const USER = "0b5e3c1a-7d2f-4a6b-8c9d-1e2f3a4b5c6d";
const CONTEXT = {
  organizationName: "Invented Historical Society",
  siteName: "Invented Lantern Library",
};

function codes(input: unknown, context: SitePasswordContext = CONTEXT): string[] {
  const r = checkNewSitePassword(input, context);
  return r.ok ? [] : r.issues.map((i) => i.code);
}

describe("checkNewSitePassword", () => {
  it("accepts a long password and returns it unchanged in its NFC form", () => {
    const r = checkNewSitePassword("  harbor kettle orchard 1909 ", CONTEXT);
    expect(r).toEqual({ ok: true, value: "  harbor kettle orchard 1909 " });
    const composed = checkNewSitePassword("Amélie harbor kettle 19", CONTEXT);
    expect(composed).toEqual({ ok: true, value: "Amélie harbor kettle 19" });
  });

  it("needs at least 15 characters, counting characters rather than bytes", () => {
    expect(MIN_SITE_PASSWORD_LENGTH).toBe(15);
    expect(codes("short pw 19")).toEqual(["too_short"]); // 11, refused by the site rule
    expect(codes("seven7")).toEqual(["too_short"]); // under the person's 8 too: one issue
    expect(codes("kettle orchard1")).toEqual([]); // exactly 15
    expect(codes("kettle orchard")).toEqual(["too_short"]); // 14
    // Fifteen characters, more bytes: counted as characters.
    expect(codes("ééééé ééééé ééé")).toEqual([]);
    const message = checkNewSitePassword("short pw 19", CONTEXT);
    expect(message.ok ? "" : message.issues[0]?.message).toContain("15");
  });

  it("refuses one that is long only because of the site's or organization's words", () => {
    expect(codes("lantern library 2026")).toEqual(["context_words"]); // the site's words
    expect(codes("historical society 26")).toEqual(["context_words"]); // the organization's
    expect(codes("oculus archive museum")).toEqual(["context_words"]); // Oculus's own
    expect(codes("lantern harbor kettle orchard")).toEqual([]); // enough left over
  });

  it("keeps the person's rules: broken text, length cap, non-text", () => {
    // The bundled common list has nothing of 15 or more characters, so the
    // length rule already refuses every common password.
    expect(codes("password")).toEqual(["too_short"]);
    expect(codes("harbor kettle \ud800 orchard")).toEqual(["invalid_text"]);
    expect(codes("x".repeat(1025))).toEqual(["too_long"]);
    expect(codes(123456789012345)).toEqual(["not_text"]);
    expect(codes(undefined, {})).toEqual(["not_text"]);
  });

  it("never repeats the password in a message", () => {
    for (const pw of ["short pw 19", "lantern library 2026", "qwerty123"]) {
      const r = checkNewSitePassword(pw, CONTEXT);
      expect(r.ok).toBe(false);
      if (!r.ok) for (const i of r.issues) expect(i.message).not.toContain(pw);
    }
  });
});

describe("site throttle", () => {
  it("counts a person on a site like a sign-in account, and the whole site more loosely", () => {
    expect(SITE_USER_THROTTLE).toEqual(ACCOUNT_THROTTLE);
    expect(SITE_THROTTLE).toEqual({
      free: 30,
      baseSeconds: 1,
      maxSeconds: 300,
      resetAfterSeconds: 3600,
    });
    // The longest wait is 5 minutes, and an hour with no failure forgets.
    const now = 1_000_000_000;
    const far = throttleAttempt(SITE_THROTTLE, { failures: 1000, lastFailureAt: now }, now + 1000);
    expect(far).toEqual({ allowed: false, retryAfterSeconds: 299 });
    expect(
      throttleAttempt(SITE_THROTTLE, { failures: 1000, lastFailureAt: now }, now + 3_600_000),
    ).toMatchObject({ allowed: true, next: { failures: 1 } });
  });

  it("keys the counters by site, and by site and person, in lower case", () => {
    expect(siteThrottleKey(SITE.toUpperCase())).toBe(`site:${SITE}`);
    expect(siteThrottleUserKey(SITE, USER.toUpperCase())).toBe(`site-user:${SITE}:${USER}`);
    expect(() => siteThrottleKey("not-a-site")).toThrow(TypeError);
    expect(() => siteThrottleUserKey(SITE, "site:x")).toThrow(TypeError);
  });
});

describe("the public side (T-080f2)", () => {
  it("knows the three public access settings and nothing else", () => {
    expect(PUBLIC_ACCESS).toEqual(["open", "password", "restricted"]);
    expect(isPublicAccess("password")).toBe(true);
    expect(isPublicAccess("closed")).toBe(false);
    expect(isPublicAccess(undefined)).toBe(false);
  });

  it("keeps visitors' counters apart from staff's and from sign-in's", () => {
    expect(siteThrottlePublicKey(SITE)).toBe(`site-public:${SITE}`);
    expect(siteThrottlePublicKey(SITE)).not.toBe(siteThrottleKey(SITE));
    expect(visitorThrottleKey("192.0.2.7")).toBe("visitor:source:v4:192.0.2.7");
    expect(visitorThrottleKey("2001:db8::1")).toBe("visitor:source:v6:2001:db8:0:0::/64");
    expect(visitorThrottleKey(undefined)).toBe("visitor:source:other");
    expect(VISITOR_THROTTLE).toEqual(ACCOUNT_THROTTLE);
    expect(SITE_PUBLIC_THROTTLE).toEqual(SITE_THROTTLE);
    expect(VISITOR_UNLOCK_SECONDS).toBe(7 * 24 * 3600);
  });

  it("makes visitor tokens of 256 bits in one spelling, stored as their SHA-256", () => {
    const a = newVisitorToken();
    const b = newVisitorToken();
    expect(a).not.toBe(b);
    expect(isVisitorToken(a)).toBe(true);
    expect(isVisitorToken(a.slice(1))).toBe(false);
    expect(isVisitorToken(`${a}=`)).toBe(false);
    expect(isVisitorToken(42)).toBe(false);
    expect(hashVisitorToken(a)).toHaveLength(32);
    expect(Buffer.from(hashVisitorToken(a)).equals(Buffer.from(hashVisitorToken(b)))).toBe(false);
  });
});
