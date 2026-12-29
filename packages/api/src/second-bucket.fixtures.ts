// A stand-in S3 service for tests (S-542b): path-style, one bucket, every
// request's signature and every body's SHA-256 checked as S3 checks them.
// Every key and secret is an obvious fake.
import { createHash } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { base64ToHex, hexToBase64, signV4 } from "./second-bucket.js";

export const KEY_ID = "AKIDFAKEFORTESTS01";
export const SECRET = "fake-secret-for-tests-only-0123456789";
const sha = (b: Buffer | string) => createHash("sha256").update(b).digest("hex");

export /** A stand-in S3 service: path-style, one bucket, signatures and checksums checked. */
class FakeS3 {
  /** Called after each part arrives (tests move their clock). */
  onPart: (() => void) | undefined;
  readonly objects = new Map<string, { body: Buffer; sha256: string | undefined; at?: number }>();
  readonly uploads = new Map<string, { key: string; parts: Map<number, Buffer> }>();
  readonly seen: { method: string; path: string; headers: IncomingMessage["headers"] }[] = [];
  secret = SECRET;
  bucket = "copies";
  /** How the service writes a quote in its lists: Amazon's way, or `&#34;` (MinIO's). */
  quote = "&quot;";
  /** Answer nothing, ever (a stalled service). */
  hang = false;
  private server: Server | undefined;
  port = 0;

  async start(): Promise<void> {
    this.server = createServer((req, res) => {
      void this.handle(req, res);
    });
    await new Promise<void>((r) => this.server?.listen(0, "127.0.0.1", r));
    this.port = (this.server.address() as AddressInfo).port;
  }

  async stop(): Promise<void> {
    this.server?.closeAllConnections();
    await new Promise<void>((r) =>
      this.server?.close(() => {
        r();
      }),
    );
  }

  private async handle(req: IncomingMessage, res: ServerResponse): Promise<unknown> {
    const chunks: Buffer[] = [];
    for await (const c of req as AsyncIterable<Buffer>) chunks.push(c);
    const body = Buffer.concat(chunks);
    if (this.hang) return;
    const url = new URL(req.url ?? "/", "http://x");
    this.seen.push({ method: req.method ?? "", path: url.pathname, headers: req.headers });
    const error = (status: number, code: string): true => {
      res.writeHead(status, { "content-type": "application/xml" });
      res.end(`<Error><Code>${code}</Code><Message>no</Message></Error>`);
      return true;
    };
    // The signature, worked out again from what arrived.
    const auth = req.headers.authorization ?? "";
    const m =
      /Credential=([^/]+)\/(\d{8})\/([^/]+)\/s3\/aws4_request, SignedHeaders=([^,]+), Signature=/.exec(
        auth,
      );
    if (m?.[1] !== KEY_ID) return error(403, "InvalidAccessKeyId");
    const signed = (m[4] ?? "").split(";");
    const headers: Record<string, string> = {};
    for (const h of signed) headers[h] = String(req.headers[h] ?? "");
    const query: Record<string, string> = {};
    for (const [k, v] of url.searchParams) query[k] = v;
    const payloadHash = String(req.headers["x-amz-content-sha256"]);
    if (payloadHash !== "UNSIGNED-PAYLOAD" && payloadHash !== sha(body)) {
      return error(400, "XAmzContentSHA256Mismatch");
    }
    const expected = signV4({
      method: req.method ?? "",
      path: decodeURIComponent(url.pathname),
      query,
      headers,
      payloadHash,
      region: m[3] ?? "",
      service: "s3",
      keyId: KEY_ID,
      secret: this.secret,
      amzDate: String(req.headers["x-amz-date"]),
    });
    if (expected !== auth) return error(403, "SignatureDoesNotMatch");
    const [, bucket, ...rest] = decodeURIComponent(url.pathname).split("/");
    if (bucket !== this.bucket) return error(404, "NoSuchBucket");
    const key = rest.join("/");
    const checksum = req.headers["x-amz-checksum-sha256"];
    const sent = typeof checksum === "string" ? base64ToHex(checksum) : undefined;
    if (sent !== undefined && sent !== sha(body)) return error(400, "BadDigest");

    if (key === "" && req.method === "GET" && "uploads" in query) {
      const prefix = query.prefix ?? "";
      const list = [...this.uploads.entries()].filter(([, u]) => u.key.startsWith(prefix));
      res.writeHead(200, { "content-type": "application/xml" });
      res.end(
        `<ListMultipartUploadsResult>${list.map(([id, u]) => `<Upload><Key>${u.key}</Key><UploadId>${id}</UploadId></Upload>`).join("")}</ListMultipartUploadsResult>`,
      );
      return;
    }
    if (req.method === "GET" && query.uploadId !== undefined) {
      const up = this.uploads.get(query.uploadId);
      if (up === undefined) return error(404, "NoSuchUpload");
      const parts = [...up.parts.entries()].sort((a, b) => a[0] - b[0]);
      res.writeHead(200, { "content-type": "application/xml" });
      res.end(
        `<ListPartsResult>${parts.map(([n, b]) => `<Part><PartNumber>${String(n)}</PartNumber><ETag>${this.quote}${sha(b).slice(0, 32)}${this.quote}</ETag><Size>${String(b.length)}</Size><ChecksumSHA256>${hexToBase64(sha(b))}</ChecksumSHA256></Part>`).join("")}</ListPartsResult>`,
      );
      return;
    }
    if (req.method === "PUT" && typeof req.headers["x-amz-copy-source"] === "string") {
      const from = decodeURIComponent(req.headers["x-amz-copy-source"])
        .split("/")
        .slice(1)
        .join("/");
      const obj = this.objects.get(from);
      if (obj === undefined) return error(404, "NoSuchKey");
      this.objects.set(key, { body: obj.body, sha256: sha(obj.body) });
      res.writeHead(200, { "content-type": "application/xml" });
      res.end("<CopyObjectResult></CopyObjectResult>");
      return;
    }
    if (key === "" && req.method === "GET") {
      const prefix = query.prefix ?? "";
      const max = Number(query["max-keys"] ?? "1000");
      const keys = [...this.objects.keys()]
        .filter((k) => k.startsWith(prefix))
        .sort()
        .slice(0, max);
      res.writeHead(200, { "content-type": "application/xml" });
      res.end(
        `<ListBucketResult>${keys.map((k) => `<Contents><Key>${k}</Key></Contents>`).join("")}</ListBucketResult>`,
      );
      return;
    }
    if (req.method === "POST" && "uploads" in query) {
      const id = `up-${String(this.uploads.size + 1)}`;
      this.uploads.set(id, { key, parts: new Map() });
      res.writeHead(200);
      res.end(
        `<InitiateMultipartUploadResult><UploadId>${id}</UploadId></InitiateMultipartUploadResult>`,
      );
      return;
    }
    if (req.method === "PUT" && query.uploadId !== undefined) {
      const up = this.uploads.get(query.uploadId);
      if (up === undefined) return error(404, "NoSuchUpload");
      up.parts.set(Number(query.partNumber), body);
      this.onPart?.();
      res.writeHead(200, { etag: `"${sha(body).slice(0, 32)}"` });
      res.end();
      return;
    }
    if (req.method === "POST" && query.uploadId !== undefined) {
      const up = this.uploads.get(query.uploadId);
      if (up === undefined) return error(404, "NoSuchUpload");
      const numbers = [...body.toString("utf8").matchAll(/<PartNumber>(\d+)<\/PartNumber>/g)].map(
        (x) => Number(x[1]),
      );
      // Each part named by the ETag it was given, as S3 asks.
      const tags = [...body.toString("utf8").matchAll(/<ETag>([^<]*)<\/ETag>/g)].map((x) => x[1]);
      if (
        numbers.some((n, i) => tags[i] !== `&quot;${sha(up.parts.get(n) ?? "").slice(0, 32)}&quot;`)
      ) {
        return error(400, "InvalidPart");
      }
      const whole = Buffer.concat(numbers.map((n) => up.parts.get(n) ?? Buffer.alloc(0)));
      this.objects.set(key, { body: whole, sha256: undefined });
      this.uploads.delete(query.uploadId);
      res.writeHead(200);
      res.end("<CompleteMultipartUploadResult></CompleteMultipartUploadResult>");
      return;
    }
    if (req.method === "DELETE" && query.uploadId !== undefined) {
      this.uploads.delete(query.uploadId);
      res.writeHead(204);
      res.end();
      return;
    }
    if (req.method === "PUT") {
      this.objects.set(key, { body, sha256: sent, at: Date.now() });
      res.writeHead(200);
      res.end();
      return;
    }
    const obj = this.objects.get(key);
    if (req.method === "DELETE") {
      this.objects.delete(key);
      res.writeHead(204);
      res.end();
      return;
    }
    if (obj === undefined) return error(404, "NoSuchKey");
    const extra: Record<string, string> =
      obj.sha256 !== undefined && req.headers["x-amz-checksum-mode"] === "ENABLED"
        ? { "x-amz-checksum-sha256": hexToBase64(obj.sha256) }
        : {};
    if (req.method === "HEAD") {
      res.writeHead(200, {
        "content-length": String(obj.body.length),
        "last-modified": new Date(obj.at ?? 0).toUTCString(),
        etag: `"${sha(obj.body).slice(0, 32)}"`,
        ...extra,
      });
      res.end();
      return;
    }
    const range = /^bytes=(\d+)-$/.exec(req.headers.range ?? "");
    if (range !== null) {
      const start = Number(range[1]);
      res.writeHead(206, { "content-length": String(obj.body.length - start) });
      res.end(obj.body.subarray(start));
      return;
    }
    res.writeHead(200, { "content-length": String(obj.body.length), ...extra });
    res.end(obj.body);
  }
}
