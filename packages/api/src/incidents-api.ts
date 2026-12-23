/**
 * Damage and loss over HTTP (S-628, D-673; service: incidents.ts), mounted by
 * `staffApiRoutes` behind the same session, CSRF, origin, size, type and
 * per-session rules as every staff route (D-079), and loaded on first use
 * (staff-api.ts `INCIDENT_ROUTES`). The service decides who may do what.
 *
 * - `GET /api/incidents`, optionally `?siteId=` or `?recordId=`:
 *   `{ incidents, mayAdd }`, the latest first.
 * - `POST /api/incidents` `{ siteId, incident }`: records one. `201`.
 * - `GET /api/incidents/:id`; `PUT` with `{ incident, expectedVersion }`.
 * - `POST /api/incidents/:id/reports` `{ report }`: a condition report of one
 *   of its objects, with pictures (digital asset records). `201`.
 * - `GET /api/incidents/:id/report.pdf`: the whole incident, its condition
 *   reports' pictures drawn from their thumbnails.
 * - `GET /api/incidents/:id/objects/:recordId/description`: what a
 *   description for the police starts from; `POST .../description.pdf`
 *   `{ fields, photos? }` prints it, with up to 10 of the object's pictures.
 *
 * A missing, unseen or other organization's incident is `404`. A picture
 * that can't be read, or that the person may not see, is left out of a PDF.
 * STAFF ONLY. Every value in a reply is data.
 */
import type { IncidentPictures, RecordService } from "@oculus/service";
import { Refusal } from "./errors.js";
import { fileReply } from "./file-replies.js";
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

/** The most pictures drawn in one PDF: each may have to be made. */
export const MAX_DRAWN = 10;

function missing(result: { readonly ok: false; readonly issues: readonly { code: string }[] }) {
  if (result.issues.some((i) => i.code === "unknown_incident" || i.code === "not_in_incident")) {
    throw new Refusal(404, "not_found");
  }
}

function part(body: Readonly<Record<string, unknown>>, key: string): Record<string, unknown> {
  const value = body[key];
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Refusal(400, "bad_body");
  }
  return value as Record<string, unknown>;
}

/**
 * The pictures of `assetIds` as this person may see them: each asset's first
 * image, as the thumbnail Oculus makes of it. One that can't be read is left
 * out; its title still stands in the PDF.
 */
export async function picturesOf(
  service: Pick<RecordService, "listFiles" | "fileThumbnail">,
  context: Parameters<RecordService["listFiles"]>[0],
  assetIds: readonly string[],
): Promise<IncidentPictures> {
  const out = new Map<string, { format: "jpeg"; bytes: Uint8Array }>();
  for (const id of [...new Set(assetIds)].slice(0, MAX_DRAWN)) {
    const files = await service.listFiles(context, id as never);
    if (!files.ok) continue;
    for (const file of files.value) {
      if (!file.mediaType.startsWith("image/")) continue;
      const made = await service.fileThumbnail(context, id as never, file.id, "medium");
      if (made.ok) {
        out.set(id, { format: "jpeg", bytes: made.value.jpeg });
        break;
      }
    }
  }
  return out;
}

const pdf = (body: Uint8Array, fileName: string) =>
  fileReply({
    body,
    size: body.byteLength,
    mediaType: "application/pdf",
    fileName,
    disposition: "attachment",
  });

export function incidentApiRoutes(shared: Shared): OculusRoute[] {
  const { service, log, signedIn } = shared;
  return [
    {
      method: "GET",
      path: "/api/incidents",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const { siteId, recordId } = request.query;
        const result = await service.listIncidents(context, {
          ...(siteId === undefined ? {} : { siteId }),
          ...(recordId === undefined ? {} : { recordId }),
        });
        return result.ok ? result.value : refused(result, reply, log);
      }),
    },
    {
      method: "POST",
      path: "/api/incidents",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["siteId", "incident"], reply);
        if (extra) return extra;
        const result = await service.addIncident(context, body.siteId, {
          ...part(body, "incident"),
        });
        if (!result.ok) return refused(result, reply, log);
        reply.status(201);
        return result.value;
      }),
    },
    {
      method: "GET",
      path: "/api/incidents/:id",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.readIncident(context, request.params.id ?? "");
        if (result.ok) return result.value;
        missing(result);
        return refused(result, reply, log);
      }),
    },
    {
      method: "PUT",
      path: "/api/incidents/:id",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["incident", "expectedVersion"], reply);
        if (extra) return extra;
        const result = await service.changeIncident(
          context,
          request.params.id ?? "",
          { ...part(body, "incident") },
          body.expectedVersion,
        );
        if (result.ok) return result.value;
        missing(result);
        return refused(result, reply, log);
      }),
    },
    {
      method: "POST",
      path: "/api/incidents/:id/reports",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["report"], reply);
        if (extra) return extra;
        const result = await service.addIncidentReport(context, request.params.id ?? "", {
          ...part(body, "report"),
        });
        if (!result.ok) {
          missing(result);
          return refused(result, reply, log);
        }
        reply.status(201);
        return result.value;
      }),
    },
    {
      method: "GET",
      path: "/api/incidents/:id/report.pdf",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const id = request.params.id ?? "";
        const read = await service.readIncident(context, id);
        if (!read.ok) {
          missing(read);
          return refused(read, reply, log);
        }
        const photos = read.value.reports.flatMap((r) => r.photos.map((p) => p.id));
        const result = await service.incidentPdf(
          context,
          id,
          await picturesOf(service, context, photos),
        );
        if (result.ok) return pdf(result.value, "incident-report.pdf");
        missing(result);
        return refused(result, reply, log);
      }),
    },
    {
      method: "GET",
      path: "/api/incidents/:id/objects/:recordId/description",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.objectDescription(
          context,
          request.params.id ?? "",
          request.params.recordId ?? "",
        );
        if (result.ok) return result.value;
        missing(result);
        return refused(result, reply, log);
      }),
    },
    {
      method: "POST",
      path: "/api/incidents/:id/objects/:recordId/description.pdf",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["fields", "photos"], reply);
        if (extra) return extra;
        const photos = body.photos ?? [];
        if (
          !Array.isArray(photos) ||
          photos.length > MAX_DRAWN ||
          !photos.every((p): p is string => typeof p === "string")
        ) {
          throw new Refusal(400, "bad_body");
        }
        // Only the object's own pictures: its scans, as the person sees them.
        const recordId = request.params.recordId ?? "";
        const scans = await service.listScansOf(context, recordId as never);
        const own = new Set<string>(scans.ok ? scans.value.scans.map((s) => s.id) : []);
        const result = await service.objectDescriptionPdf(
          context,
          request.params.id ?? "",
          recordId,
          { ...part(body, "fields") },
          await picturesOf(
            service,
            context,
            photos.filter((p) => own.has(p)),
          ),
        );
        if (result.ok) return pdf(result.value, "object-description.pdf");
        missing(result);
        return refused(result, reply, log);
      }),
    },
  ];
}
