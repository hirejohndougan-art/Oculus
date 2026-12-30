/**
 * Messages between the people who sign in, over HTTP (S-3300, D-1501;
 * service: staff-messages.ts), mounted by `staffApiRoutes` behind the same
 * rules as every staff route (D-079), and loaded on first use.
 *
 * - `GET /api/staff-messages?find=`: `{ conversations, mail }`;
 *   `POST /api/staff-messages` `{ to, name?, body, records?, files? }`: `{ id }`.
 * - `GET /api/staff-messages/:id?before=`: `{ conversation, messages, more }`;
 *   `POST /api/staff-messages/:id` `{ body, records?, files? }`: `{ seq }`;
 *   `PUT /api/staff-messages/:id/read` `{ through }`.
 * - `PUT /api/staff-mail` `{ messages }`: whether they are emailed.
 * - `POST /api/staff-files` (its name in `X-Oculus-File-Name`): a file's bytes, at most 5 MB: `{ id }`;
 *   `GET /api/staff-files/:fileId`: always a download, never shown.
 */
import type { RecordService } from "@oculus/service";
import { Refusal } from "./errors.js";
import { fileReply } from "./file-replies.js";
import type { RateBucket } from "./rate-limit.js";
import type { OculusReply, OculusRequest, OculusRoute } from "./routes.js";
import {
  objectBody,
  onlyKeys,
  refused as refusedBy,
  uploadName,
  type ApiLogRecord,
  type Handler,
} from "./staff-api.js";

/** Core's `MAX_STAFF_FILE_BYTES`, kept here for the route table. */
const MAX_BYTES = 5 * 1024 * 1024;

interface Shared {
  readonly service: RecordService;
  readonly log: (record: ApiLogRecord) => void;
  readonly signedIn: (
    bucket: RateBucket,
    unsafe: boolean,
    handler: Handler,
  ) => (request: OculusRequest, reply: OculusReply) => Promise<unknown>;
}

/** Someone else's conversation or file and one that isn't there are one 404. */
const refused: typeof refusedBy = (result, reply, log) => {
  if (
    result.issues.some(
      (i) =>
        i.code === "unknown_conversation" || (i.code === "unknown_file" && i.path[0] === "fileId"),
    )
  ) {
    throw new Refusal(404, "not_found");
  }
  return refusedBy(result, reply, log);
};

const one = (value: string | readonly string[] | undefined): string | undefined =>
  typeof value === "string" ? value : value?.[0];

async function bytesOf(request: OculusRequest): Promise<Uint8Array> {
  const upload = request.upload;
  if (upload === undefined) throw new Refusal(400, "bad_body");
  const parts: Uint8Array[] = [];
  for await (const chunk of upload.chunks()) parts.push(chunk);
  const bytes = Buffer.concat(parts);
  if (bytes.byteLength === 0) throw new Refusal(400, "empty_file");
  return bytes;
}

export function staffMessagesApiRoutes(shared: Shared): OculusRoute[] {
  const { service, log, signedIn } = shared;
  return [
    {
      method: "GET",
      path: "/api/staff-messages",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.staffConversations(context, one(request.query.find));
        return result.ok ? result.value : refused(result, reply, log);
      }),
    },
    {
      method: "POST",
      path: "/api/staff-messages",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const result = await service.startStaffConversation(context, objectBody(request));
        if (!result.ok) return refused(result, reply, log);
        reply.status(201);
        return result.value;
      }),
    },
    {
      method: "GET",
      path: "/api/staff-messages/:id",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const before = one(request.query.before);
        const result = await service.staffConversation(
          context,
          request.params.id,
          before === undefined ? undefined : Number(before),
        );
        return result.ok ? result.value : refused(result, reply, log);
      }),
    },
    {
      method: "POST",
      path: "/api/staff-messages/:id",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const result = await service.sendStaffMessage(
          context,
          request.params.id,
          objectBody(request),
        );
        if (!result.ok) return refused(result, reply, log);
        reply.status(201);
        return result.value;
      }),
    },
    {
      method: "PUT",
      path: "/api/staff-messages/:id/read",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["through"], reply);
        if (extra) return extra;
        const result = await service.readStaffConversation(
          context,
          request.params.id,
          body.through,
        );
        return result.ok ? {} : refused(result, reply, log);
      }),
    },
    {
      method: "PUT",
      path: "/api/staff-mail",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const result = await service.chooseStaffMail(context, objectBody(request));
        return result.ok ? result.value : refused(result, reply, log);
      }),
    },
    {
      method: "POST",
      path: "/api/staff-files",
      upload: { maxBytes: MAX_BYTES },
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const result = await service.addStaffFile(context, {
          name: uploadName(request),
          bytes: await bytesOf(request),
        });
        if (!result.ok) return refused(result, reply, log);
        reply.status(201);
        return result.value;
      }),
    },
    {
      method: "GET",
      path: "/api/staff-files/:fileId",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.staffFile(context, request.params.fileId);
        if (!result.ok) return refused(result, reply, log);
        const { name, bytes } = result.value;
        return fileReply({
          body: bytes,
          size: bytes.byteLength,
          mediaType: "application/octet-stream",
          fileName: name,
        });
      }),
    },
  ];
}
