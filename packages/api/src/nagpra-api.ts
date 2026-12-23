/**
 * The NAGPRA switch and mark over HTTP (T-171b1, D-602; service: nagpra.ts),
 * mounted by `staffApiRoutes` behind the same session, CSRF, origin, size,
 * type and per-session rules as every staff route (D-079), and loaded on
 * first use (staff-api.ts `NAGPRA_ROUTES`). The service decides who may do
 * what.
 *
 * - `GET /api/nagpra/settings`: `{ enabled, canChange }`.
 * - `PUT` there `{ enabled }`: system managers.
 * - `GET /api/records/:id/nagpra`: `{ recordId, mark, canChange }`
 *   (`nagpra.view`).
 * - `PUT` there `{ mark: { category, note?, handling? } }` or
 *   `{ mark: null }` (`nagpra.edit`, the tools on).
 * - `GET /api/records/:id/nagpra/history`: `{ changes }`, newest first.
 * - `GET /api/records/:id/nagpra/handling` (T-171b3): `{ recordId,
 *   handling }` for anyone who may see the record (D-503).
 * - `GET /api/records/:id/nagpra/consents` (T-171b2, D-603): `{ recordId,
 *   marked, today, consents, canChange }` (`nagpra.view`).
 * - `POST` there `{ consent: { parties, givenOn, uses, conditions?,
 *   endsOn? } }` (`nagpra.edit`, the tools on, a marked record): `201`.
 * - `POST /api/records/:id/nagpra/consents/:consentId/withdraw` `{ reason }`.
 * - Summaries and inventories (T-171c1, D-607; service: nagpra-documents.ts):
 *   `GET /api/nagpra/documents` (`{ today, documents, canCreateOn }`);
 *   `POST` there `{ siteId, kind, document, dueOn? }` (`201`);
 *   `GET`/`PUT /api/nagpra/documents/:id` (`PUT`: `{ expectedVersion,
 *   document, dueOn?, completedOn? }`); `…/history` (`{ changes }`);
 *   `PUT`/`DELETE …/items/:recordId` (`PUT`: `{ item, expectedVersion? }`);
 *   `POST …/extensions` `{ extension }` (`201`); `POST
 *   …/extensions/:extensionId/decide` `{ outcome, decidedOn, newDueOn? }`.
 * - Consultation (T-171d1, D-635): `PUT`/`DELETE …/parties/:recordId`
 *   (`PUT`: `{ kind }`); `POST …/consultations` `{ consultation }` (`201`);
 *   `PUT …/consultations/:consultationId` `{ expectedVersion, consultation }`.
 * - Consultation letters and files (T-171d2): `POST
 *   …/consultations/:consultationId/files` (an upload, the file's name in
 *   `X-File-Name`; `201`, or `200` when the consultation already keeps that
 *   content), `DELETE …/files/:fileId`, `GET …/files/:fileId/content` (an
 *   attachment) and `…/view` (plain images inline). `nagpra.edit` to add and
 *   take off, `nagpra.view` to read; only once scanned for viruses.
 * - Repatriation requests (T-171e, D-655; service: nagpra-requests.ts):
 *   `PUT …/:id/notice` `{ expectedVersion, notice }` (an inventory's notice of
 *   inventory completion); `POST …/requests` `{ request }` (`201`); `PUT
 *   …/requests/:requestId` `{ expectedVersion, request }`; `POST …/steps`
 *   `{ expectedVersion, step }` (`201`); `POST …/steps/:stepId/take-back`
 *   `{ expectedVersion, reason }`; `POST …/transfer` `{ expectedVersion,
 *   transfer }` (`201`), which makes an object exit. Each answers the whole
 *   summary or inventory.
 *
 * STAFF ONLY. Every value in a reply is data.
 */
import type { Readable } from "node:stream";
import type { FullSession } from "@oculus/db";
import type { FileStore, RecordService } from "@oculus/service";
import { Refusal } from "./errors.js";
import type { FileReply } from "./file-replies.js";
import type { RateBucket } from "./rate-limit.js";
import type { OculusReply, OculusRequest, OculusRoute } from "./routes.js";
import {
  claimedType,
  fileRefusal,
  objectBody,
  onlyKeys,
  refused,
  uploadName,
  type ApiLogRecord,
  type Handler,
} from "./staff-api.js";

/** A download kept to the session's limits (staff-api.ts `countedDownload`). */
export type CountedDownload = (
  request: OculusRequest,
  session: FullSession,
  lane: "download",
  work: (
    send: (file: {
      readonly open: () => Readable;
      readonly size: number;
      readonly mediaType: string;
      readonly fileName: string;
      readonly disposition: "inline" | "attachment";
    }) => FileReply,
  ) => Promise<unknown>,
) => Promise<unknown>;

/** The consultation file routes (T-171d2), listed with the upload limit of this server's files store. */
export function nagpraFileRoutes(uploadLimit: number) {
  const base = "/api/nagpra/documents/:id/consultations/:consultationId/files";
  return [
    { method: "POST", path: base, upload: { maxBytes: uploadLimit } },
    { method: "DELETE", path: `${base}/:fileId` },
    { method: "GET", path: `${base}/:fileId/content` },
    { method: "GET", path: `${base}/:fileId/view` },
  ] as const;
}

interface Shared {
  readonly service: RecordService;
  readonly log: (record: ApiLogRecord) => void;
  readonly signedIn: (
    bucket: RateBucket,
    unsafe: boolean,
    handler: Handler,
  ) => (request: OculusRequest, reply: OculusReply) => Promise<unknown>;
  /** For consultation files (T-171d2): this server's files store, its upload limit and downloads. */
  readonly files?: FileStore;
  readonly uploadLimit?: number;
  readonly countedDownload?: CountedDownload;
}

export function nagpraApiRoutes(shared: Shared): OculusRoute[] {
  const { service, log, signedIn } = shared;
  const id = (request: OculusRequest) => request.params.id ?? "";
  return [
    {
      method: "GET",
      path: "/api/nagpra/settings",
      handler: signedIn("read", false, async (_request, reply, { context }) => {
        const result = await service.nagpraSettings(context);
        if (!result.ok) return refused(result, reply, log);
        return result.value;
      }),
    },
    {
      method: "PUT",
      path: "/api/nagpra/settings",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["enabled"], reply);
        if (extra) return extra;
        const result = await service.setNagpraSettings(context, { enabled: body.enabled });
        if (!result.ok) return refused(result, reply, log);
        return result.value;
      }),
    },
    {
      method: "GET",
      path: "/api/records/:id/nagpra",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.nagpraMark(context, id(request));
        if (!result.ok) return refused(result, reply, log);
        return result.value;
      }),
    },
    {
      method: "PUT",
      path: "/api/records/:id/nagpra",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["mark"], reply);
        if (extra) return extra;
        const result = await service.setNagpraMark(context, id(request), { mark: body.mark });
        if (!result.ok) return refused(result, reply, log);
        return result.value;
      }),
    },
    {
      method: "GET",
      path: "/api/records/:id/nagpra/handling",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.nagpraHandling(context, id(request));
        if (!result.ok) return refused(result, reply, log);
        return result.value;
      }),
    },
    {
      method: "GET",
      path: "/api/records/:id/nagpra/consents",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.nagpraConsents(context, id(request));
        if (!result.ok) return refused(result, reply, log);
        return result.value;
      }),
    },
    {
      method: "POST",
      path: "/api/records/:id/nagpra/consents",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["consent"], reply);
        if (extra) return extra;
        const result = await service.recordNagpraConsent(context, id(request), {
          consent: body.consent,
        });
        if (!result.ok) return refused(result, reply, log);
        reply.status(201);
        return result.value;
      }),
    },
    {
      method: "POST",
      path: "/api/records/:id/nagpra/consents/:consentId/withdraw",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["reason"], reply);
        if (extra) return extra;
        const result = await service.withdrawNagpraConsent(
          context,
          id(request),
          request.params.consentId ?? "",
          { reason: body.reason },
        );
        if (!result.ok) return refused(result, reply, log);
        return result.value;
      }),
    },
    {
      method: "GET",
      path: "/api/nagpra/documents",
      handler: signedIn("read", false, async (_request, reply, { context }) => {
        const result = await service.listNagpraDocuments(context);
        if (!result.ok) return refused(result, reply, log);
        return result.value;
      }),
    },
    {
      method: "POST",
      path: "/api/nagpra/documents",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["siteId", "kind", "document", "dueOn"], reply);
        if (extra) return extra;
        const given: Record<string, unknown> = {
          siteId: body.siteId,
          kind: body.kind,
          document: body.document,
        };
        if ("dueOn" in body) given.dueOn = body.dueOn;
        const result = await service.createNagpraDocument(context, given);
        if (!result.ok) return refused(result, reply, log);
        reply.status(201);
        return result.value;
      }),
    },
    {
      method: "GET",
      path: "/api/nagpra/documents/:id",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.readNagpraDocument(context, id(request));
        if (!result.ok) return refused(result, reply, log);
        return result.value;
      }),
    },
    {
      method: "PUT",
      path: "/api/nagpra/documents/:id",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const keys = ["expectedVersion", "document", "dueOn", "completedOn"];
        const extra = onlyKeys(body, keys, reply);
        if (extra) return extra;
        const given: Record<string, unknown> = {};
        for (const key of keys) if (key in body) given[key] = body[key];
        const result = await service.updateNagpraDocument(context, id(request), given);
        if (!result.ok) return refused(result, reply, log);
        return result.value;
      }),
    },
    {
      method: "GET",
      path: "/api/nagpra/documents/:id/history",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.nagpraDocumentHistory(context, id(request));
        if (!result.ok) return refused(result, reply, log);
        return { changes: result.value };
      }),
    },
    {
      method: "PUT",
      path: "/api/nagpra/documents/:id/items/:recordId",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["item", "expectedVersion"], reply);
        if (extra) return extra;
        const given: Record<string, unknown> = { item: body.item };
        if ("expectedVersion" in body) given.expectedVersion = body.expectedVersion;
        const result = await service.saveNagpraDocumentItem(
          context,
          id(request),
          request.params.recordId ?? "",
          given,
        );
        if (!result.ok) return refused(result, reply, log);
        return result.value;
      }),
    },
    {
      method: "DELETE",
      path: "/api/nagpra/documents/:id/items/:recordId",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const result = await service.removeNagpraDocumentItem(
          context,
          id(request),
          request.params.recordId ?? "",
        );
        if (!result.ok) return refused(result, reply, log);
        return result.value;
      }),
    },
    {
      method: "POST",
      path: "/api/nagpra/documents/:id/extensions",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["extension"], reply);
        if (extra) return extra;
        const result = await service.requestNagpraExtension(context, id(request), {
          extension: body.extension,
        });
        if (!result.ok) return refused(result, reply, log);
        reply.status(201);
        return result.value;
      }),
    },
    {
      method: "POST",
      path: "/api/nagpra/documents/:id/extensions/:extensionId/decide",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const keys = ["outcome", "decidedOn", "newDueOn"];
        const extra = onlyKeys(body, keys, reply);
        if (extra) return extra;
        const given: Record<string, unknown> = {};
        for (const key of keys) if (key in body) given[key] = body[key];
        const result = await service.decideNagpraExtension(
          context,
          id(request),
          request.params.extensionId ?? "",
          given,
        );
        if (!result.ok) return refused(result, reply, log);
        return result.value;
      }),
    },
    {
      method: "PUT",
      path: "/api/nagpra/documents/:id/parties/:recordId",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["kind"], reply);
        if (extra) return extra;
        const result = await service.saveNagpraParty(
          context,
          id(request),
          request.params.recordId ?? "",
          { kind: body.kind },
        );
        if (!result.ok) return refused(result, reply, log);
        return result.value;
      }),
    },
    {
      method: "DELETE",
      path: "/api/nagpra/documents/:id/parties/:recordId",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const result = await service.removeNagpraParty(
          context,
          id(request),
          request.params.recordId ?? "",
        );
        if (!result.ok) return refused(result, reply, log);
        return result.value;
      }),
    },
    {
      method: "POST",
      path: "/api/nagpra/documents/:id/consultations",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["consultation"], reply);
        if (extra) return extra;
        const result = await service.recordNagpraConsultation(context, id(request), {
          consultation: body.consultation,
        });
        if (!result.ok) return refused(result, reply, log);
        reply.status(201);
        return result.value;
      }),
    },
    {
      method: "PUT",
      path: "/api/nagpra/documents/:id/consultations/:consultationId",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["expectedVersion", "consultation"], reply);
        if (extra) return extra;
        const result = await service.updateNagpraConsultation(
          context,
          id(request),
          request.params.consultationId ?? "",
          { expectedVersion: body.expectedVersion, consultation: body.consultation },
        );
        if (!result.ok) return refused(result, reply, log);
        return result.value;
      }),
    },
    ...requestRoutes(shared),
    ...consultationFileRoutes(shared),
    {
      method: "GET",
      path: "/api/records/:id/nagpra/history",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.nagpraHistory(context, id(request));
        if (!result.ok) return refused(result, reply, log);
        return { changes: result.value };
      }),
    },
  ];
}

/** An inventory's notice of inventory completion and the repatriation requests (T-171e). */
function requestRoutes(shared: Shared): OculusRoute[] {
  const { service, log, signedIn } = shared;
  type Work = (
    context: Parameters<Handler>[2]["context"],
    params: { readonly id: string; readonly requestId: string; readonly stepId: string },
    given: Record<string, unknown>,
  ) => ReturnType<RecordService["recordNagpraRequest"]>;
  const change = (keys: readonly string[], status: 200 | 201, work: Work) =>
    signedIn("write", true, async (request, reply, { context }) => {
      const body = objectBody(request);
      const extra = onlyKeys(body, [...keys], reply);
      if (extra) return extra;
      const given: Record<string, unknown> = {};
      for (const key of keys) if (key in body) given[key] = body[key];
      const { id = "", requestId = "", stepId = "" } = request.params;
      const result = await work(context, { id, requestId, stepId }, given);
      if (!result.ok) return refused(result, reply, log);
      reply.status(status);
      return result.value;
    });
  const base = "/api/nagpra/documents/:id";
  return [
    {
      method: "PUT",
      path: `${base}/notice`,
      handler: change(["expectedVersion", "notice"], 200, (context, p, given) =>
        service.setNagpraNotice(context, p.id, given),
      ),
    },
    {
      method: "POST",
      path: `${base}/requests`,
      handler: change(["request"], 201, (context, p, given) =>
        service.recordNagpraRequest(context, p.id, given),
      ),
    },
    {
      method: "PUT",
      path: `${base}/requests/:requestId`,
      handler: change(["expectedVersion", "request"], 200, (context, p, given) =>
        service.updateNagpraRequest(context, p.id, p.requestId, given),
      ),
    },
    {
      method: "POST",
      path: `${base}/requests/:requestId/steps`,
      handler: change(["expectedVersion", "step"], 201, (context, p, given) =>
        service.recordNagpraStep(context, p.id, p.requestId, given),
      ),
    },
    {
      method: "POST",
      path: `${base}/requests/:requestId/steps/:stepId/take-back`,
      handler: change(["expectedVersion", "reason"], 200, (context, p, given) =>
        service.takeBackNagpraStep(context, p.id, p.requestId, p.stepId, given),
      ),
    },
    {
      method: "POST",
      path: `${base}/requests/:requestId/transfer`,
      handler: change(["expectedVersion", "transfer"], 201, (context, p, given) =>
        service.recordNagpraTransfer(context, p.id, p.requestId, given),
      ),
    },
  ];
}

function consultationFileRoutes(shared: Shared): OculusRoute[] {
  const { service, log, signedIn, files, countedDownload } = shared;
  const [add, remove, content, view] = nagpraFileRoutes(shared.uploadLimit ?? 1);
  const ids = (request: OculusRequest): [string, string] => [
    request.params.id ?? "",
    request.params.consultationId ?? "",
  ];
  const read = (use: "download" | "view") =>
    signedIn("read", false, async (request, reply, { session, context }) => {
      if (countedDownload === undefined) throw new Refusal(503, "files_unavailable");
      return countedDownload(request, session, "download", async (send) => {
        const result = await service.nagpraConsultationFileContent(
          context,
          ...ids(request),
          request.params.fileId ?? "",
          use,
        );
        if (!result.ok) {
          const fixed = fileRefusal(result);
          if (fixed !== undefined) throw fixed;
          return refused(result, reply, log);
        }
        const { file, open } = result.value;
        return send({
          open,
          size: file.size,
          mediaType: file.mediaType,
          fileName: file.name,
          disposition: use === "view" ? "inline" : "attachment",
        });
      });
    });
  return [
    {
      ...add,
      upload: { maxBytes: add.upload.maxBytes },
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const upload = request.upload;
        if (upload === undefined) throw new Refusal(400, "bad_body");
        const name = uploadName(request);
        const claimed = claimedType(request, upload.contentType);
        if (files === undefined) throw new Refusal(503, "files_unavailable");
        const declared = upload.declaredBytes;
        if (declared === 0) throw new Refusal(400, "empty_file");
        const check = await service.mayAttachNagpraConsultationFile(context, ...ids(request), {
          ...(declared === undefined ? {} : { declaredBytes: declared }),
        });
        if (!check.ok) {
          const fixed = fileRefusal(check);
          if (fixed !== undefined) throw fixed;
          return refused(check, reply, log);
        }
        const cap = check.value.maxFileBytes;
        const received = await files.receive(context.organizationId, upload.chunks(), {
          signal: request.signal,
          usedBytes: check.value.usedBytes,
          maxBytes: cap,
        });
        if (!received.ok) {
          switch (received.code) {
            case "empty_file":
              throw new Refusal(400, "empty_file");
            case "quota_exceeded":
              throw new Refusal(413, "quota_exceeded");
            case "disk_full":
              throw new Refusal(507, "disk_full");
            default:
              throw cap < files.maxFileBytes
                ? new Refusal(413, "too_large_to_scan")
                : new Refusal(413, "payload_too_large");
          }
        }
        const result = await service.attachNagpraConsultationFile(
          context,
          ...ids(request),
          received.file,
          { name, ...(claimed === undefined ? {} : { claimedType: claimed }) },
        );
        if (!result.ok) {
          const fixed = fileRefusal(result);
          if (fixed !== undefined) throw fixed;
          return refused(result, reply, log);
        }
        reply.status(result.value.created ? 201 : 200);
        return { file: result.value.file, created: result.value.created };
      }),
    },
    {
      ...remove,
      handler: signedIn("write", true, async (request, reply, { context }) => {
        if (request.body !== undefined) throw new Refusal(400, "bad_body");
        const result = await service.removeNagpraConsultationFile(
          context,
          ...ids(request),
          request.params.fileId ?? "",
        );
        if (!result.ok && result.issues.some((i) => i.code === "unknown_file")) {
          throw new Refusal(404, "not_found");
        }
        if (!result.ok) return refused(result, reply, log);
        return result.value;
      }),
    },
    { ...content, handler: read("download") },
    { ...view, handler: read("view") },
  ];
}
