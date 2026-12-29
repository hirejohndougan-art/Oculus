/**
 * A record's file sent in pieces (S-3110). A shared host lets only so much
 * through in one request (PHP's `post_max_size`), so the admin cuts a large
 * file into pieces, sends them one after another and asks for them to be
 * joined; a dropped connection carries on from what arrived.
 *
 * - `POST /api/records/:id/files/pieces` `{ size }`, If-Match on the asset:
 *   the attach rule asked for the whole size before a byte is sent;
 *   `201 { uploadId, pieceBytes }`. `429 too_many_uploads` past 20 unfinished.
 * - `POST /api/file-pieces/:uploadId?at=<bytes>`, the piece as the body:
 *   `{ received }`; `409 piece_out_of_order` with `received` when an earlier
 *   one is missing.
 * - `GET /api/file-pieces/:uploadId`: `{ received, size, pieceBytes }`, to carry on.
 * - `POST /api/records/:id/files/pieces/:uploadId`, If-Match, the name and
 *   type in the headers of an ordinary upload and a body of one byte, which
 *   is read and ignored: the file joined, then attached by the same service
 *   call as any upload (its type sniffed, its scan queued); the same reply.
 *   `409 pieces_missing` with `received` when it isn't whole.
 * - `DELETE /api/file-pieces/:uploadId`: given up.
 *
 * Only the person who started an upload can reach it: anyone else, or one
 * finished, given up or left two days, is `404 not_found`. A piece belongs
 * to no record until the last step, so it needs no more than the sign-in.
 */
import type { RecordId, UserId } from "@oculus/core";
import type { FullSession } from "@oculus/db";
import type { FileStore, RecordService } from "@oculus/service";
import { Refusal } from "./errors.js";
import type { RateBucket } from "./rate-limit.js";
import type { OculusReply, OculusRequest, OculusRoute } from "./routes.js";
import {
  claimedType,
  fileRefusal,
  filePiecesRoutes,
  ifMatchVersion,
  objectBody,
  onlyKeys,
  queryText,
  refused,
  uploadName,
  type ApiLogRecord,
  type Handler,
} from "./staff-api.js";

interface Shared {
  readonly service: RecordService;
  readonly log: (record: ApiLogRecord) => void;
  readonly signedIn: (
    bucket: RateBucket,
    unsafe: boolean,
    handler: Handler,
  ) => (request: OculusRequest, reply: OculusReply) => Promise<unknown>;
  readonly files: FileStore | undefined;
  readonly pieceBytes: number;
}

export function filePiecesApiRoutes(shared: Shared): OculusRoute[] {
  const { service, log, signedIn, pieceBytes } = shared;
  const [begin, finish, status, piece, drop] = filePiecesRoutes(pieceBytes);
  const store = (): FileStore => {
    if (shared.files === undefined) throw new Refusal(503, "files_unavailable");
    return shared.files;
  };
  const recordId = (request: OculusRequest): RecordId => request.params.id as RecordId;
  const uploadId = (request: OculusRequest): string => request.params.uploadId ?? "";
  const person = (session: FullSession): UserId => session.userId;
  const wholeSize = (id: string): number => Number(id.slice(id.indexOf("-") + 1));
  const conflict = (reply: OculusReply, error: string, received: number) => {
    reply.status(409);
    return { error, received };
  };

  return [
    {
      ...begin,
      handler: signedIn("write", true, async (request, reply, { session, context }) => {
        const expectedVersion = ifMatchVersion(request);
        const body = objectBody(request);
        const extra = onlyKeys(body, ["size"], reply);
        if (extra) return extra;
        const { size } = body;
        if (typeof size !== "number" || !Number.isSafeInteger(size) || size < 0) {
          throw new Refusal(400, "bad_body");
        }
        if (size === 0) throw new Refusal(400, "empty_file");
        const check = await service.mayAttachFile(context, recordId(request), {
          expectedVersion,
          declaredBytes: size,
        });
        if (!check.ok) {
          const fixed = fileRefusal(check);
          if (fixed !== undefined) throw fixed;
          return refused(check, reply, log);
        }
        const begun = await store().beginPieces(
          context.organizationId,
          person(session),
          size,
          check.value.usedBytes,
        );
        if (!begun.ok) {
          if (begun.code === "disk_full") throw new Refusal(507, "disk_full");
          if (begun.code === "too_many_uploads") throw new Refusal(429, "too_many_uploads");
          throw new Refusal(
            413,
            begun.code === "quota_exceeded" ? "quota_exceeded" : "payload_too_large",
          );
        }
        reply.status(201);
        return { uploadId: begun.id, pieceBytes };
      }),
    },
    {
      ...finish,
      upload: { maxBytes: finish.upload.maxBytes },
      handler: signedIn("write", true, async (request, reply, { session, context }) => {
        const expectedVersion = ifMatchVersion(request);
        const upload = request.upload;
        if (upload === undefined) throw new Refusal(400, "bad_body");
        const name = uploadName(request);
        const claimed = claimedType(request, upload.contentType);
        const chunks = upload.chunks()[Symbol.asyncIterator]();
        while ((await chunks.next()).done !== true);
        const id = uploadId(request);
        const files = store();
        const received = await files.piecesReceived(context.organizationId, person(session), id);
        if (received === undefined) throw new Refusal(404, "not_found");
        const size = wholeSize(id);
        if (received !== size) return conflict(reply, "pieces_missing", received);
        const asset = recordId(request);
        // Asked again before it is joined, so a refusal keeps the pieces.
        const check = await service.mayAttachFile(context, asset, {
          expectedVersion,
          declaredBytes: size,
        });
        if (!check.ok) {
          const fixed = fileRefusal(check);
          if (fixed !== undefined) throw fixed;
          return refused(check, reply, log);
        }
        const file = await files.finishPieces(context.organizationId, person(session), id);
        if (file === undefined) throw new Refusal(404, "not_found");
        const result = await service.attachFile(context, asset, file, {
          expectedVersion,
          // Still live and this person's when the file is attached (S-060b).
          sessionId: session.sessionId,
          name,
          ...(claimed === undefined ? {} : { claimedType: claimed }),
        });
        if (!result.ok) {
          const fixed = fileRefusal(result);
          if (fixed !== undefined) throw fixed;
          return refused(result, reply, log);
        }
        reply.status(result.value.created ? 201 : 200);
        return {
          file: result.value.file,
          created: result.value.created,
          held: result.value.held,
        };
      }),
    },
    {
      ...status,
      handler: signedIn("read", false, async (request, _reply, { session, context }) => {
        const id = uploadId(request);
        const received = await store().piecesReceived(context.organizationId, person(session), id);
        if (received === undefined) throw new Refusal(404, "not_found");
        return { received, size: wholeSize(id), pieceBytes };
      }),
    },
    {
      ...piece,
      upload: { maxBytes: piece.upload.maxBytes },
      handler: signedIn("write", true, async (request, reply, { session, context }) => {
        const upload = request.upload;
        if (upload === undefined) throw new Refusal(400, "bad_body");
        const at = queryText(request, "at");
        if (at === undefined || !/^(0|[1-9][0-9]{0,15})$/.test(at)) {
          throw new Refusal(400, "bad_query");
        }
        if ((upload.declaredBytes ?? 0) > pieceBytes) throw new Refusal(413, "payload_too_large");
        const added = await store().addPiece(
          context.organizationId,
          person(session),
          uploadId(request),
          Number(at),
          upload.chunks(),
          { signal: request.signal },
        );
        if (added.ok) return { received: added.received };
        switch (added.code) {
          case "missing":
            throw new Refusal(404, "not_found");
          case "out_of_order":
            return conflict(reply, "piece_out_of_order", added.received);
          case "disk_full":
            throw new Refusal(507, "disk_full");
          default:
            throw new Refusal(413, "payload_too_large");
        }
      }),
    },
    {
      ...drop,
      handler: signedIn("write", true, async (request, _reply, { session, context }) => {
        await store().dropPieces(context.organizationId, person(session), uploadId(request));
        return {};
      }),
    },
  ];
}
