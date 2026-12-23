/**
 * Reading a set for sync between installs over HTTP (T-162c2b1, D-361),
 * loaded on first use (one-request mode's start-up budget).
 *
 * Asked with a sync key in `X-Oculus-Sync-Key` only: no session, cookie or
 * CSRF token is read (another install's server asks, not a browser), and
 * only GET is answered here. The key is found by its hash; one unknown,
 * revoked or badly formed answers `401 unauthenticated` alike. The service
 * then acts as the key's maker within its set, and checks they still may.
 * Each key is braked on its own (the `read` bucket, by key).
 *
 * - `GET /api/sync/records?after=<id>`: `{ records, next }`, one page of
 *   the set's records in ID order: ID, version, content hash, deleted.
 * - `GET /api/sync/records/:id`: `{ id, version, hash, content }`.
 * - `GET /api/sync/contents?ids=<id>,<id>…` (up to 100, S-365): `{ records,
 *   deleted, unreadable }` in one read.
 * - `PUT /api/sync/records/:id` `{ copy: { content, version, create } }`
 *   (T-162c2b2, D-365): applies one copied version (a route for programs:
 *   no Origin, no cookies, `machine`). `{ id, applied, version, hash }`; a
 *   deletion of a published record is withdrawn here, as staff withdraw.
 *   A record of that ID already here (`create`) is `409 record_exists`; a
 *   version changed here meanwhile `409 version_conflict`. The reply also
 *   lists `missingFiles`: the copy's files this install lacks, which the
 *   pusher sends next (T-162c4a, D-490). A living copy of a set's record
 *   deleted here, planned over its tombstone, carries the restore there
 *   across while the deletion here can still be undone (`applied:
 *   "restored"`, S-583, D-590); past that it stays deleted.
 * - `GET /api/sync/records/:id/files/:sha256` (T-162c4a): the bytes of the
 *   set's record's file of that content, as a download; `404` when it has
 *   none (or it can't be read now: quarantined, its copy missing).
 * - `PUT /api/sync/records/:id/files/:sha256` (T-162c4a), the bytes as the
 *   body (`application/octet-stream`), the name in `X-Oculus-File-Name`
 *   (percent-encoded UTF-8): attached to the set's record by the ordinary
 *   attach, scanned as any upload; bytes of another SHA-256 are refused
 *   (`409 hash_differs`). `{ id, version, hash }`.
 */
import { createHash } from "node:crypto";
import type { OrganizationId } from "@oculus/core";
import type { Queryable } from "@oculus/db";
import { readSyncKeyByHash } from "@oculus/db/on-demand";
import type { FileStore, RecordService } from "@oculus/service";
import { Refusal } from "./errors.js";
import { fileReply } from "./file-replies.js";
import type { SessionRateLimiter } from "./rate-limit.js";
import { MAX_UPLOAD_BYTES, type OculusRequest, type OculusRoute } from "./routes.js";
import { refused, uploadName, type ApiLogRecord } from "./staff-api.js";
import { applySyncCopyHere, attachSyncFile } from "./sync-apply.js";

/** The header a sync key comes in. */
export const SYNC_KEY_HEADER = "x-oculus-sync-key";
const SECRET = /^os_[A-Za-z0-9_-]{43}$/;

interface Shared {
  readonly db: Queryable;
  readonly service: RecordService;
  readonly log: (record: ApiLogRecord) => void;
  readonly limiter: SessionRateLimiter;
  /** The files folder (T-162c4a); without one, files neither go nor come. */
  readonly files?: FileStore;
}

const SHA256 = /^[0-9a-f]{64}$/;

export function syncApiRoutes(shared: Shared): OculusRoute[] {
  const { db, service, log, limiter, files } = shared;

  /** The key's context and set, or 401. */
  async function keyed(request: OculusRequest): Promise<{
    context: { organizationId: OrganizationId; actor: string };
    setId: string;
    name: string;
  }> {
    const raw = request.headers[SYNC_KEY_HEADER];
    const secret = typeof raw === "string" ? raw : undefined;
    if (secret === undefined || !SECRET.test(secret)) throw new Refusal(401, "unauthenticated");
    const key = await readSyncKeyByHash(
      db,
      createHash("sha256").update(secret, "utf8").digest("hex"),
    );
    if (key === undefined) throw new Refusal(401, "unauthenticated");
    // A write (T-162c2b2) is a full checked save: the write bucket.
    const bucket = request.method === "GET" ? "read" : "write";
    if (!limiter.take(`sync:${key.id}`, bucket)) throw new Refusal(429, "rate_limited");
    return {
      context: {
        organizationId: key.organizationId as OrganizationId,
        actor: `user:${key.createdBy}`,
      },
      setId: key.setId,
      name: key.name,
    };
  }

  /** A key whose maker or set no longer allows it answers as a key that isn't one. */
  function denied(result: { readonly issues: readonly { code: string }[] }): void {
    if (result.issues.some((i) => i.code === "not_permitted")) {
      throw new Refusal(401, "unauthenticated");
    }
  }

  return [
    {
      method: "PUT",
      path: "/api/sync/records/:id",
      machine: true,
      handler: async (request, reply) => {
        const { context, setId, name } = await keyed(request);
        const body: unknown = request.body;
        const copy =
          typeof body === "object" && body !== null && !Array.isArray(body)
            ? (body as Record<string, unknown>).copy
            : undefined;
        if (
          typeof body !== "object" ||
          body === null ||
          Object.keys(body).some((k) => k !== "copy") ||
          copy === undefined
        ) {
          throw new Refusal(400, "bad_body");
        }
        const id = request.params.id ?? "";
        const result = await applySyncCopyHere(service, context, setId, name, id, copy);
        if (!result.ok) {
          denied(result);
          const codes = new Set(result.issues.map((i) => i.code));
          if (codes.has("unknown_record")) throw new Refusal(404, "not_found");
          if (codes.has("record_exists")) throw new Refusal(409, "record_exists");
          // A deleted record's ID is never used again here (D-063).
          if (codes.has("id_used_before")) throw new Refusal(409, "id_used_before");
          if (codes.has("version_conflict")) throw new Refusal(409, "version_conflict");
          return refused(result, reply, log);
        }
        // Held for this organization's reviewers (S-497, D-750). The same
        // word as before to an install that doesn't know `review` yet: it
        // counts a failed copy, as it always did.
        if (result.value.applied === "review") {
          reply.status(409);
          return { error: "review_required", review: result.value.review };
        }
        return result.value;
      },
    },
    {
      method: "GET",
      path: "/api/sync/records/:id/files/:sha256",
      handler: async (request, reply) => {
        const { context, setId } = await keyed(request);
        const sha256 = request.params.sha256 ?? "";
        if (!SHA256.test(sha256)) throw new Refusal(404, "not_found");
        const place = await service.syncFilePlace(context, setId, request.params.id ?? "", sha256);
        if (!place.ok) {
          denied(place);
          if (
            place.issues.some((i) => i.code === "unknown_record" || i.code === "deleted_record")
          ) {
            throw new Refusal(404, "not_found");
          }
          return refused(place, reply, log);
        }
        if (place.value.fileId === null) throw new Refusal(404, "not_found");
        const content = await service.fileContent(
          context,
          place.value.id,
          place.value.fileId,
          "download",
        );
        // Quarantined, its copy missing, or no files folder: not to be had now.
        if (!content.ok) throw new Refusal(404, "not_found");
        const { file, open } = content.value;
        return fileReply({
          body: open,
          size: file.size,
          mediaType: file.mediaType,
          fileName: file.name,
          disposition: "attachment",
        });
      },
    },
    {
      method: "PUT",
      path: "/api/sync/records/:id/files/:sha256",
      machine: true,
      upload: { maxBytes: MAX_UPLOAD_BYTES },
      handler: async (request, reply) => {
        const { context, setId } = await keyed(request);
        const upload = request.upload;
        if (upload === undefined) throw new Refusal(400, "bad_body");
        const sha256 = request.params.sha256 ?? "";
        if (!SHA256.test(sha256)) throw new Refusal(404, "not_found");
        const size = upload.declaredBytes;
        if (size === undefined) throw new Refusal(411, "length_required");
        if (size === 0) throw new Refusal(400, "empty_file");
        const name = uploadName(request);
        const id = request.params.id ?? "";
        const result = await attachSyncFile(
          service,
          files,
          context,
          setId,
          id,
          { sha256, size, name },
          upload.chunks(),
          request.signal,
        );
        if (!result.ok) {
          denied(result);
          const codes = new Set(result.issues.map((i) => i.code));
          if (codes.has("unknown_record") || codes.has("deleted_record")) {
            throw new Refusal(404, "not_found");
          }
          if (codes.has("hash_differs")) throw new Refusal(409, "hash_differs");
          if (codes.has("version_conflict")) throw new Refusal(409, "version_conflict");
          if (codes.has("files_unavailable")) throw new Refusal(503, "files_unavailable");
          for (const code of ["quota_exceeded", "file_too_large", "too_large_to_scan"]) {
            if (codes.has(code)) throw new Refusal(413, code);
          }
          if (codes.has("disk_full")) throw new Refusal(507, "disk_full");
          return refused(result, reply, log);
        }
        return { id, ...result.value };
      },
    },
    {
      method: "GET",
      path: "/api/sync/contents",
      handler: async (request, reply) => {
        const { context, setId } = await keyed(request);
        const raw = request.query.ids;
        const ids = typeof raw === "string" ? raw.split(",") : [];
        const result = await service.syncRecordContents(context, setId, ids);
        if (!result.ok) {
          denied(result);
          if (result.issues.some((i) => i.code === "unknown_record")) {
            throw new Refusal(404, "not_found");
          }
          return refused(result, reply, log);
        }
        return result.value;
      },
    },
    {
      method: "GET",
      path: "/api/sync/records",
      handler: async (request, reply) => {
        const { context, setId } = await keyed(request);
        const after = request.query.after;
        const result = await service.syncSetRecords(context, setId, {
          ...(after === undefined ? {} : { after }),
        });
        if (!result.ok) {
          denied(result);
          return refused(result, reply, log);
        }
        return result.value;
      },
    },
    {
      method: "GET",
      path: "/api/sync/records/:id",
      handler: async (request, reply) => {
        const { context, setId } = await keyed(request);
        const result = await service.syncRecordContent(context, setId, request.params.id ?? "");
        if (!result.ok) {
          denied(result);
          if (result.issues.some((i) => i.code === "unknown_record")) {
            throw new Refusal(404, "not_found");
          }
          return refused(result, reply, log);
        }
        return result.value;
      },
    },
  ];
}
