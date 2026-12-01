/**
 * Signed deed forms for staff over HTTP (T-067f2, D-157, on D-151 and
 * D-154), mounted by `staffApiRoutes` behind the same session, CSRF,
 * origin, size, type and per-session rules as every staff route (D-079).
 * The service decides who may do what (deed-submissions.ts there: Donor
 * relations and managers); a form of another organization, or none, is
 * the unknown path's `404 not_found`.
 *
 * - `GET /api/deed-submissions`: the organization's signed forms, newest first.
 * - `GET /api/deed-submissions/:id`: one form, its answers, its proof and
 *   `digestMatches` (false: the stored record no longer matches what was signed).
 * - `POST /api/deed-submissions/:id/review` `{ state: "reviewed", accessionId }`
 *   or `{ state: "rejected" }`: once (`409 already_reviewed` after). A
 *   `reviewed` form's PDF is filed on the accession, and the reply's
 *   `filing` says how that went (the review stands either way).
 * - `POST /api/deed-submissions/:id/file`: files the PDF again after a
 *   failed filing (`201` filed, `200` it was there already).
 * - `GET /api/deed-submissions/:id/pdf`: the fixed PDF of what was signed,
 *   always downloaded (`file-replies.ts`); `409 digest_mismatch` for a
 *   record that no longer matches.
 */
import type { RecordService, ServiceRefusal } from "@oculus/service";
import { Refusal } from "./errors.js";
import { fileReply } from "./file-replies.js";
import type { RateBucket } from "./rate-limit.js";
import type { OculusReply, OculusRequest, OculusRoute } from "./routes.js";
import {
  fileRefusal,
  objectBody,
  onlyKeys,
  refused,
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
}

/** Codes this module answers with a fixed status of its own. */
const CONFLICTS = new Set(["already_reviewed", "not_reviewed", "digest_mismatch"]);

export function deedSubmissionApiRoutes(shared: Shared): OculusRoute[] {
  const { service, log, signedIn } = shared;

  function refusedHere(result: ServiceRefusal, reply: OculusReply): unknown {
    const codes = result.issues.map((i) => i.code);
    if (codes.length > 0 && codes.every((c) => c === "unknown_deed_submission")) {
      throw new Refusal(404, "not_found");
    }
    if (codes.includes("not_permitted")) throw new Refusal(403, "not_permitted");
    const conflict = codes.find((c) => CONFLICTS.has(c));
    if (conflict !== undefined) throw new Refusal(409, conflict);
    const fixed = fileRefusal(result);
    if (fixed !== undefined) throw fixed;
    return refused(result, reply, log);
  }

  const id = (request: OculusRequest): string => request.params.id ?? "";

  return [
    {
      method: "GET",
      path: "/api/deed-submissions",
      handler: signedIn("read", false, async (_request, reply, { context }) => {
        const result = await service.listDeedSubmissions(context);
        return result.ok ? { submissions: result.value } : refusedHere(result, reply);
      }),
    },
    {
      method: "GET",
      path: "/api/deed-submissions/:id",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.readDeedSubmission(context, id(request));
        return result.ok ? { submission: result.value } : refusedHere(result, reply);
      }),
    },
    {
      method: "POST",
      path: "/api/deed-submissions/:id/review",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["state", "accessionId"], reply);
        if (extra) return extra;
        const result = await service.reviewDeedSubmission(context, id(request), body);
        return result.ok ? { submission: result.value } : refusedHere(result, reply);
      }),
    },
    {
      method: "POST",
      path: "/api/deed-submissions/:id/file",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        if (request.body !== undefined) {
          const extra = onlyKeys(objectBody(request), [], reply);
          if (extra) return extra;
        }
        const result = await service.fileSignedDeed(context, id(request));
        if (!result.ok) return refusedHere(result, reply);
        reply.status(result.value.created ? 201 : 200);
        return { filing: result.value };
      }),
    },
    {
      method: "GET",
      path: "/api/deed-submissions/:id/pdf",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.readSignedDeedPdf(context, id(request));
        if (!result.ok) return refusedHere(result, reply);
        return fileReply({
          body: result.value.pdf,
          size: result.value.pdf.byteLength,
          mediaType: "application/pdf",
          fileName: result.value.fileName,
        });
      }),
    },
  ];
}
