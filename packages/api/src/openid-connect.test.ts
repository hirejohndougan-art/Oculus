// The ID token checks (T-156a, D-417): each accepted algorithm verifies with
// its own kind of key and nothing else; the audience, `azp`, `crit`, the
// clock's leeway and the email rule. Keys and addresses are invented.
import { generateKeyPairSync, sign, type KeyObject } from "node:crypto";
import { describe, expect, it } from "vitest";
import { discoverProvider, verifyIdToken, type Jwk } from "./openid-connect.js";

const ISSUER = "https://idp.example.org";
const NOW = 1_800_000_000;
const BASE = {
  iss: ISSUER,
  aud: "client",
  exp: NOW + 300,
  iat: NOW,
  nonce: "n",
  sub: "subject-1",
  email: "person@example.org",
  email_verified: true,
};
const EXPECTED = {
  issuer: ISSUER,
  clientId: "client",
  nonce: "n",
  trustUnverifiedEmail: false,
  now: NOW,
};

const b64 = (v: unknown) => Buffer.from(JSON.stringify(v)).toString("base64url");

function token(
  alg: string,
  key: KeyObject,
  claims: Record<string, unknown> = BASE,
  extra: Record<string, unknown> = {},
): string {
  const input = `${b64({ alg, kid: "k", ...extra })}.${b64(claims)}`;
  const hash = `sha${alg.slice(2)}`;
  const signature = alg.startsWith("PS")
    ? sign(hash, Buffer.from(input), { key, padding: 6, saltLength: Number(alg.slice(2)) / 8 })
    : alg.startsWith("ES")
      ? sign(hash, Buffer.from(input), { key, dsaEncoding: "ieee-p1363" })
      : sign(hash, Buffer.from(input), key);
  return `${input}.${signature.toString("base64url")}`;
}

const rsa = generateKeyPairSync("rsa", { modulusLength: 2048 });
const ec = generateKeyPairSync("ec", { namedCurve: "P-256" });
const jwk = (k: KeyObject): Jwk => ({ ...k.export({ format: "jwk" }), kid: "k" });

describe("verifyIdToken", () => {
  it("accepts RS256, PS256 and ES256 with the right key", () => {
    for (const [alg, pair] of [
      ["RS256", rsa],
      ["PS256", rsa],
      ["ES256", ec],
    ] as const) {
      const result = verifyIdToken(token(alg, pair.privateKey), [jwk(pair.publicKey)], EXPECTED);
      expect(result).toEqual({
        ok: true,
        value: { email: "person@example.org", subject: "subject-1" },
      });
    }
  });

  it("refuses a key of the wrong kind, an unknown header member it must understand, and HMAC", () => {
    expect(verifyIdToken(token("ES256", ec.privateKey), [jwk(rsa.publicKey)], EXPECTED)).toEqual({
      ok: false,
      reason: "token_key_unknown",
    });
    expect(
      verifyIdToken(
        token("RS256", rsa.privateKey, BASE, { crit: ["x"] }),
        [jwk(rsa.publicKey)],
        EXPECTED,
      ),
    ).toEqual({ ok: false, reason: "token_malformed" });
    expect(
      verifyIdToken(
        `${b64({ alg: "HS256", kid: "k" })}.${b64(BASE)}.AAAA`,
        [jwk(rsa.publicKey)],
        EXPECTED,
      ),
    ).toEqual({ ok: false, reason: "token_algorithm" });
    expect(
      verifyIdToken(
        `${b64({ alg: "toString", kid: "k" })}.${b64(BASE)}.AAAA`,
        [jwk(rsa.publicKey)],
        EXPECTED,
      ),
    ).toEqual({ ok: false, reason: "token_algorithm" });
  });

  it("checks azp with several audiences, the clock's minute of leeway, and the email rule", () => {
    const keys = [jwk(rsa.publicKey)];
    const check = (claims: Record<string, unknown>, trust = false) =>
      verifyIdToken(token("RS256", rsa.privateKey, { ...BASE, ...claims }), keys, {
        ...EXPECTED,
        trustUnverifiedEmail: trust,
      });
    expect(check({ aud: ["client", "other"] })).toEqual({ ok: false, reason: "token_audience" });
    expect(check({ aud: ["client", "other"], azp: "client" }).ok).toBe(true);
    expect(check({ azp: "other" })).toEqual({ ok: false, reason: "token_audience" });
    expect(check({ exp: NOW - 30 }).ok).toBe(true);
    expect(check({ exp: NOW - 90 })).toEqual({ ok: false, reason: "token_expired" });
    expect(check({ iat: NOW + 600 })).toEqual({ ok: false, reason: "token_expired" });
    expect(check({ email_verified: undefined })).toEqual({ ok: false, reason: "email_unverified" });
    expect(check({ email_verified: undefined }, true).ok).toBe(true);
    expect(check({ email: "not an address" })).toEqual({ ok: false, reason: "email_missing" });
  });
});

describe("verifyIdToken: the provider's own rules", () => {
  const keys = [jwk(rsa.publicKey)];
  it("takes from Entra ID only its own tenant and no guest, and from Google only the domains' accounts", () => {
    const tenant = "11111111-2222-3333-4444-555555555555";
    const entra = `https://login.microsoftonline.com/${tenant}/v2.0`;
    const asEntra = (claims: Record<string, unknown>) =>
      verifyIdToken(token("RS256", rsa.privateKey, { ...BASE, iss: entra, ...claims }), keys, {
        ...EXPECTED,
        issuer: entra,
        trustUnverifiedEmail: true,
      });
    expect(asEntra({ tid: tenant }).ok).toBe(true);
    expect(asEntra({ tid: "99999999-2222-3333-4444-555555555555" })).toEqual({
      ok: false,
      reason: "token_tenant",
    });
    expect(asEntra({ tid: tenant, idp: "https://sts.windows.net/another/" })).toEqual({
      ok: false,
      reason: "token_tenant",
    });
    const google = "https://accounts.google.com";
    const asGoogle = (claims: Record<string, unknown>) =>
      verifyIdToken(token("RS256", rsa.privateKey, { ...BASE, iss: google, ...claims }), keys, {
        ...EXPECTED,
        issuer: google,
        emailDomains: ["example.org"],
      });
    expect(asGoogle({ hd: "example.org" }).ok).toBe(true);
    expect(asGoogle({})).toEqual({ ok: false, reason: "token_tenant" });
    expect(asGoogle({ hd: "example.net" })).toEqual({ ok: false, reason: "token_tenant" });
  });

  it("needs a fresh iat and honours nbf", () => {
    const check = (claims: Record<string, unknown>) =>
      verifyIdToken(token("RS256", rsa.privateKey, { ...BASE, ...claims }), keys, EXPECTED);
    expect(check({ iat: undefined })).toEqual({ ok: false, reason: "token_expired" });
    expect(check({ iat: NOW - 3600 })).toEqual({ ok: false, reason: "token_expired" });
    expect(check({ nbf: NOW + 600 })).toEqual({ ok: false, reason: "token_expired" });
    expect(check({ nbf: NOW }).ok).toBe(true);
  });
});

describe("discoverProvider", () => {
  const answer =
    (doc: unknown): typeof fetch =>
    () =>
      Promise.resolve(new Response(JSON.stringify(doc), { status: 200 }));
  const good = {
    issuer: ISSUER,
    authorization_endpoint: `${ISSUER}/a`,
    token_endpoint: `${ISSUER}/t`,
    jwks_uri: `${ISSUER}/k`,
  };

  it("takes only the saved issuer and https endpoints, and the secret's method", async () => {
    expect((await discoverProvider(answer(good), ISSUER)).ok).toBe(true);
    expect(await discoverProvider(answer({ ...good, issuer: `${ISSUER}/` }), ISSUER)).toEqual({
      ok: false,
      reason: "discovery_mismatch",
    });
    expect(
      await discoverProvider(
        answer({ ...good, token_endpoint: "http://idp.example.org/t" }),
        ISSUER,
      ),
    ).toEqual({ ok: false, reason: "discovery_mismatch" });
    const post = await discoverProvider(
      answer({ ...good, token_endpoint_auth_methods_supported: ["client_secret_post"] }),
      ISSUER,
    );
    expect(post.ok && post.value.secretInForm).toBe(true);
    const failing: typeof fetch = () => Promise.reject(new Error("unreachable"));
    expect(await discoverProvider(failing, ISSUER)).toEqual({
      ok: false,
      reason: "discovery_failed",
    });
  });
});
