/**
 * Volunteer transcription for staff over HTTP (T-140d1; service:
 * transcriptions.ts, D-504, D-509), mounted by `staffApiRoutes` behind the
 * same session, CSRF, origin, size, type and per-session rules as every
 * staff route (D-079), and loaded on first use (staff-api.ts
 * `TRANSCRIPTION_ROUTES`). The service decides who may do what: a site the
 * person can't review on (or another organization's, or none) answers 404,
 * as a transcription that isn't there for them does. Volunteers send
 * through the public host only (T-140c), never here.
 *
 * - `GET /api/records/:id/transcription`: whether the record is open for
 *   transcription, its columns (T-140b), its pages done and waiting, and
 *   `canChange`.
 * - `PUT` there `{ open: true, columns? }` opens it on its home site (or
 *   changes its columns); `{ open: false }` closes it. The same reply.
 * - `GET /api/sites/:id/transcriptions?state=pending|approved|rejected&after=`:
 *   `{ transcriptions, next }`, newest first, 25 at a time (`after` is the
 *   `next` given, S-1755; a volunteer's email address only for the site's
 *   managers).
 * - `POST /api/transcriptions/:id/approve` `{ public, note? }`: its text
 *   becomes the page's text; `POST /api/transcriptions/:id/reject`
 *   `{ note? }`. Both answer `{ transcription }`.
 * - `GET /api/sites/:id/transcription-credits`: `{ credits }` (names and
 *   approved pages, no email addresses).
 * - `GET /api/records/:id/transcription-tables`: `{ tables }` (T-140b).
 * - `POST /api/sites/:id/transcriptions/erase-email` `{ email }`: erases a
 *   volunteer's email address from every page they sent on the site, at
 *   their request (S-507; the site's managers): `{ erased }`, how many.
 *
 * STAFF ONLY. Every value in a reply is data: nothing here is rendered as
 * markup.
 */
import type { RecordService } from "@oculus/service";
import { Refusal } from "./errors.js";
import type { RateBucket } from "./rate-limit.js";
import type { OculusReply, OculusRequest, OculusRoute } from "./routes.js";
import { objectBody, onlyKeys, refused, type ApiLogRecord, type Handler } from "./staff-api.js";

interface Shared {
  readonly service: RecordService;
  readonly log: (record: ApiLogRecord) => void;
  readonly signedIn: (
    bucket: RateBucket,
    unsafe: boolean,
    handler: Handler,
  ) => (request: OculusRequest, reply: OculusReply) => Promise<unknown>;
}

/** A refusal whose every issue is one of `missing` is 404 with nothing else. */
function notThere(
  result: { readonly ok: false; readonly issues: readonly { readonly code: string }[] },
  missing: readonly string[],
): void {
  if (result.issues.length > 0 && result.issues.every((i) => missing.includes(i.code))) {
    throw new Refusal(404, "not_found");
  }
}

const SITE = ["unknown_site"] as const;
const TRANSCRIPTION = ["unknown_transcription"] as const;

export function transcriptionApiRoutes(shared: Shared): OculusRoute[] {
  const { service, log, signedIn } = shared;
  const id = (request: OculusRequest) => request.params.id ?? "";
  return [
    {
      method: "GET",
      path: "/api/records/:id/transcription",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.transcriptionOpening(context, id(request));
        if (!result.ok) return refused(result, reply, log);
        return result.value;
      }),
    },
    {
      method: "PUT",
      path: "/api/records/:id/transcription",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["open", "columns"], reply);
        if (extra) return extra;
        const result = await service.setTranscriptionOpening(context, id(request), body);
        if (!result.ok) return refused(result, reply, log);
        return result.value;
      }),
    },
    {
      method: "GET",
      path: "/api/sites/:id/transcriptions",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const { after, state } = request.query;
        const result = await service.transcriptionQueue(context, id(request), {
          ...(state === undefined ? {} : { state }),
          ...(after === undefined ? {} : { after }),
        });
        if (!result.ok) {
          notThere(result, SITE);
          return refused(result, reply, log);
        }
        return result.value;
      }),
    },
    {
      method: "POST",
      path: "/api/transcriptions/:id/approve",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["public", "note"], reply);
        if (extra) return extra;
        const result = await service.approveTranscription(context, id(request), body);
        if (!result.ok) {
          notThere(result, TRANSCRIPTION);
          return refused(result, reply, log);
        }
        return { transcription: result.value };
      }),
    },
    {
      method: "POST",
      path: "/api/transcriptions/:id/reject",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["note"], reply);
        if (extra) return extra;
        const result = await service.rejectTranscription(context, id(request), body);
        if (!result.ok) {
          notThere(result, TRANSCRIPTION);
          return refused(result, reply, log);
        }
        return { transcription: result.value };
      }),
    },
    {
      method: "POST",
      path: "/api/sites/:id/transcriptions/erase-email",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["email"], reply);
        if (extra) return extra;
        const result = await service.eraseTranscriptionEmail(context, id(request), body);
        if (!result.ok) {
          notThere(result, SITE);
          return refused(result, reply, log);
        }
        return result.value;
      }),
    },
    {
      method: "GET",
      path: "/api/sites/:id/transcription-credits",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.transcriptionCredits(context, id(request));
        if (!result.ok) {
          notThere(result, SITE);
          return refused(result, reply, log);
        }
        return { credits: result.value };
      }),
    },
    {
      method: "GET",
      path: "/api/records/:id/transcription-tables",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.transcriptionTables(context, id(request));
        if (!result.ok) return refused(result, reply, log);
        return { tables: result.value };
      }),
    },
  ];
}
