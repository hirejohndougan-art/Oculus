// S-542b1 (D-630): the S3-compatible bucket as the second location. The
// signing is checked against AWS's own published example; the client and
// the location's checks against a small stand-in for an S3 service on this
// machine that checks every request's signature and every body's SHA-256.
// Every key and secret is an obvious fake.
import { createHash } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { FakeS3, KEY_ID, SECRET } from "./second-bucket.fixtures.js";
import {
  BUCKET_MARKER,
  BUCKET_WORDS,
  BucketClient,
  BucketError,
  base64ToHex,
  bucketLocation,
  bucketSettings,
  hexToBase64,
  signV4,
  streamOf,
  type BucketSettings,
} from "./second-bucket.js";

const INSTALL = "11111111-2222-4333-8444-555555555555";
const OTHER_INSTALL = "99999999-2222-4333-8444-555555555555";
const ORG = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const sha = (b: Buffer | string) => createHash("sha256").update(b).digest("hex");

describe("SigV4 signing", () => {
  // AWS's documented example ("Create a signed request", IAM ListUsers).
  it("matches AWS's published example signature", () => {
    const auth = signV4({
      method: "GET",
      path: "/",
      query: { Action: "ListUsers", Version: "2010-05-08" },
      headers: {
        "content-type": "application/x-www-form-urlencoded; charset=utf-8",
        host: "iam.amazonaws.com",
        "x-amz-date": "20150830T123600Z",
      },
      payloadHash: sha(""),
      region: "us-east-1",
      service: "iam",
      keyId: "AKIDEXAMPLE",
      secret: "wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY",
      amzDate: "20150830T123600Z",
    });
    expect(auth).toBe(
      "AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE/20150830/us-east-1/iam/aws4_request, SignedHeaders=content-type;host;x-amz-date, Signature=5d672d79c15b13162d9279b0855cfba6789a8edb4c82c400e06b5924a6f2b5d7",
    );
  });

  it("converts checksums between hex and base64", () => {
    const hex = sha("x");
    expect(base64ToHex(hexToBase64(hex))).toBe(hex);
    expect(base64ToHex("abc-3")).toBeUndefined();
  });
});

describe("the bucket's settings", () => {
  const keys = {
    OCULUS_SECOND_COPY_BUCKET_KEY_ID: KEY_ID,
    OCULUS_SECOND_COPY_BUCKET_SECRET: SECRET,
  };
  it("reads a path-style address with a folder, and refuses a virtual-hosted one", () => {
    const a = bucketSettings({
      OCULUS_SECOND_COPY_BUCKET: "https://s3.us-west-2.amazonaws.com/archive-copies/oculus/main",
      OCULUS_SECOND_COPY_BUCKET_REGION: "us-west-2",
      ...keys,
    });
    expect(a).toMatchObject({
      state: "set",
      settings: { bucket: "archive-copies", prefix: "oculus/main/", region: "us-west-2" },
    });
    // The bucket in the host name: copies within the bucket couldn't name it, so refused.
    expect(
      bucketSettings({
        OCULUS_SECOND_COPY_BUCKET: "https://archive-copies.s3.amazonaws.com",
        ...keys,
      }),
    ).toEqual({ state: "problem", problem: "bucket_bad_address" });
    // A bad escape is a bad address, never a crash.
    expect(
      bucketSettings({ OCULUS_SECOND_COPY_BUCKET: "https://s3.example.com/bk1%E0%A4", ...keys }),
    ).toEqual({ state: "problem", problem: "bucket_bad_address" });
  });

  it("keeps the secret out of anything that prints the client", () => {
    const r = bucketSettings({ OCULUS_SECOND_COPY_BUCKET: "https://s3.example.org/bk1", ...keys });
    if (r.state !== "set") throw new Error("settings");
    const client = new BucketClient(r.settings);
    expect(JSON.stringify(client)).not.toContain(SECRET);
    expect(client.settings.secret).toBe(SECRET);
  });

  it("refuses what isn't a safe setting", () => {
    const p = (env: Record<string, string>) => bucketSettings({ ...keys, ...env });
    expect(p({})).toEqual({ state: "not_set" });
    expect(
      p({ OCULUS_SECOND_COPY_BUCKET: "https://s3.example.org/bk1", OCULUS_SECOND_COPY_DIR: "/x" }),
    ).toEqual({ state: "problem", problem: "bucket_both_set" });
    expect(p({ OCULUS_SECOND_COPY_BUCKET: "http://s3.example.org/bk1" })).toEqual({
      state: "problem",
      problem: "bucket_not_https",
    });
    expect(p({ OCULUS_SECOND_COPY_BUCKET: "https://u:p@s3.example.org/bk1" })).toEqual({
      state: "problem",
      problem: "bucket_bad_address",
    });
    expect(p({ OCULUS_SECOND_COPY_BUCKET: "https://s3.example.org/bk1/../x" })).toMatchObject({
      state: "problem",
    });
    expect(p({ OCULUS_SECOND_COPY_BUCKET: "https://s3.example.org/bk1?x=1" })).toMatchObject({
      problem: "bucket_bad_address",
    });
    expect(
      bucketSettings({ OCULUS_SECOND_COPY_BUCKET: "https://s3.example.org/bk1" }),
    ).toMatchObject({ problem: "bucket_no_keys" });
    expect(
      p({
        OCULUS_SECOND_COPY_BUCKET: "https://s3.example.org/bk1",
        OCULUS_SECOND_COPY_BUCKET_REGION: "Bad Region",
      }),
    ).toMatchObject({ problem: "bucket_bad_region" });
    // Plain HTTP only to this machine.
    expect(p({ OCULUS_SECOND_COPY_BUCKET: "http://127.0.0.1:9000/bk1" })).toMatchObject({
      state: "set",
    });
  });

  it("never names the secret in its words", () => {
    for (const words of Object.values(BUCKET_WORDS)) expect(words).not.toContain(SECRET);
  });
});

async function readAll(stream: NodeJS.ReadableStream): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const c of stream as AsyncIterable<Buffer>) chunks.push(c);
  return Buffer.concat(chunks);
}

describe("the bucket client and location, against a stand-in service", () => {
  const s3 = new FakeS3();
  let env: Record<string, string>;
  let settings: BucketSettings;

  beforeAll(async () => {
    await s3.start();
  });
  afterAll(async () => {
    await s3.stop();
  });
  beforeEach(() => {
    s3.objects.clear();
    s3.uploads.clear();
    s3.hang = false;
    s3.secret = SECRET;
    env = {
      OCULUS_SECOND_COPY_BUCKET: `http://127.0.0.1:${String(s3.port)}/copies/oculus`,
      OCULUS_SECOND_COPY_BUCKET_KEY_ID: KEY_ID,
      OCULUS_SECOND_COPY_BUCKET_SECRET: SECRET,
    };
    const r = bucketSettings(env);
    if (r.state !== "set") throw new Error("settings");
    settings = r.settings;
  });

  it("writes, heads, reads (whole and from an offset), lists and removes a content", async () => {
    const client = new BucketClient(settings);
    const body = Buffer.from("an invented scan's bytes");
    const digest = sha(body);
    const key = client.contentKey(ORG, digest);
    expect(key).toBe(`${ORG}/sha256/${digest.slice(0, 2)}/${digest}`);
    await client.put(key, streamOf(body), body.length, digest);
    expect(s3.objects.has(`oculus/${key}`)).toBe(true);
    expect(await client.head(key)).toMatchObject({ size: body.length, sha256: digest });
    expect(await readAll(await client.read(key))).toEqual(body);
    expect((await readAll(await client.read(key, { start: 3 }))).toString()).toBe(
      body.subarray(3).toString(),
    );
    expect(await client.list(10)).toEqual([key]);
    await client.remove(key);
    expect(await client.head(key)).toBeUndefined();
    await client.remove(key);
    // The secret never travels.
    for (const r of s3.seen) expect(JSON.stringify(r.headers)).not.toContain(SECRET);
  });

  it("is refused bytes that aren't the content (the service checks the SHA-256)", async () => {
    const client = new BucketClient(settings);
    const body = Buffer.from("real bytes");
    const err = await client
      .put(client.contentKey(ORG, sha("other")), streamOf(body), body.length, sha("other"))
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(BucketError);
    expect((err as BucketError).s3Code).toBe("BadDigest");
  });

  it("sends a large content in parts and joins them", async () => {
    const client = new BucketClient(settings);
    const a = Buffer.alloc(1000, 1);
    const b = Buffer.alloc(500, 2);
    const whole = Buffer.concat([a, b]);
    const key = client.contentKey(ORG, sha(whole));
    const id = await client.startUpload(key);
    const e1 = await client.sendPart(key, id, 1, streamOf(a), a.length, sha(a));
    const e2 = await client.sendPart(key, id, 2, streamOf(b), b.length, sha(b));
    await client.finishUpload(key, id, [
      { number: 1, etag: e1, sha256: sha(a) },
      { number: 2, etag: e2, sha256: sha(b) },
    ]);
    expect(s3.objects.get(`oculus/${key}`)?.body).toEqual(whole);
    // A given-up upload leaves nothing.
    const id2 = await client.startUpload(key);
    await client.abortUpload(key, id2);
    expect(s3.uploads.size).toBe(0);
  });

  it("marks an empty bucket as this install's only when claiming", async () => {
    expect(await bucketLocation(env, { installId: INSTALL })).toMatchObject({
      state: "ready",
      marked: false,
    });
    expect(s3.objects.size).toBe(0);
    expect(await bucketLocation(env, { installId: INSTALL, claim: true })).toMatchObject({
      state: "ready",
      marked: true,
    });
    expect(JSON.parse(s3.objects.get(`oculus/${BUCKET_MARKER}`)?.body.toString() ?? "")).toEqual({
      install: INSTALL,
    });
    expect(await bucketLocation(env, { installId: INSTALL })).toMatchObject({ marked: true });
  });

  it("refuses another install's bucket, one holding other files, and a lost mark", async () => {
    s3.objects.set(`oculus/${BUCKET_MARKER}`, {
      body: Buffer.from(JSON.stringify({ install: OTHER_INSTALL })),
      sha256: undefined,
    });
    expect(await bucketLocation(env, { installId: INSTALL })).toEqual({
      state: "problem",
      problem: "bucket_shared",
    });
    s3.objects.clear();
    s3.objects.set("oculus/someone-elses.txt", { body: Buffer.from("x"), sha256: undefined });
    expect(await bucketLocation(env, { installId: INSTALL, claim: true })).toEqual({
      state: "problem",
      problem: "bucket_not_ours",
    });
    s3.objects.clear();
    expect(await bucketLocation(env, { installId: INSTALL, hasCopies: true, claim: true })).toEqual(
      { state: "problem", problem: "bucket_lost" },
    );
    expect(s3.objects.size).toBe(0);
    // The empty object a storage console makes for a new folder isn't a file (S-1724).
    s3.objects.set("oculus/", { body: Buffer.alloc(0), sha256: undefined });
    expect(await bucketLocation(env, { installId: INSTALL })).toMatchObject({ state: "ready" });
    s3.objects.set("oculus/someone-elses.txt", { body: Buffer.from("x"), sha256: undefined });
    expect(await bucketLocation(env, { installId: INSTALL })).toEqual({
      state: "problem",
      problem: "bucket_not_ours",
    });
    s3.objects.clear();
    // Another folder of the same bucket is its own place.
    s3.objects.set("elsewhere/file", { body: Buffer.from("x"), sha256: undefined });
    expect(await bucketLocation(env, { installId: INSTALL })).toMatchObject({ state: "ready" });
  });

  it("says plainly when the keys are refused, the bucket is missing or doesn't answer", async () => {
    s3.secret = "a-different-fake-secret";
    expect(await bucketLocation(env, { installId: INSTALL })).toEqual({
      state: "problem",
      problem: "bucket_refused",
    });
    s3.secret = SECRET;
    expect(
      await bucketLocation(
        { ...env, OCULUS_SECOND_COPY_BUCKET: `http://127.0.0.1:${String(s3.port)}/nothere` },
        { installId: INSTALL },
      ),
    ).toEqual({ state: "problem", problem: "bucket_missing" });
    expect(
      await bucketLocation({ ...env, OCULUS_SECOND_COPY_BUCKET: "http://127.0.0.1:1/copies" }),
    ).toEqual({ state: "problem", problem: "bucket_unreachable" });
    s3.hang = true;
    expect(await bucketLocation(env, { installId: INSTALL, client: { stallMs: 200 } })).toEqual({
      state: "problem",
      problem: "bucket_stalled",
    });
  });
});
