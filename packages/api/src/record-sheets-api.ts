/**
 * Printing records over HTTP (S-557; service: record-sheets.ts), mounted by
 * `staffApiRoutes` behind the same session, CSRF, origin, size, type and
 * per-session rules as every staff route (D-079), and loaded on first use
 * (staff-api.ts `RECORD_SHEET_ROUTES`).
 *
 * - `POST /api/record-sheets` `{ layout, recordIds | setId, staffDetails? }`:
 *   a PDF. A POST because the list can be long; it changes nothing, and
 *   takes the export bucket's rate.
 *
 * A record or set the person can't see is `404`. Two prints are drawn at a
 * time on this server; another is `503 busy`. STAFF ONLY.
 */
import type { RecordService } from "@oculus/service";
import { Refusal } from "./errors.js";
import { fileReply } from "./file-replies.js";
import type { RateBucket } from "./rate-limit.js";
import type { OculusReply, OculusRequest, OculusRoute } from "./routes.js";
import { objectBody, refused, type ApiLogRecord, type Handler } from "./staff-api.js";

interface Shared {
  readonly service: RecordService;
  readonly log: (record: ApiLogRecord) => void;
  readonly signedIn: (
    bucket: RateBucket,
    unsafe: boolean,
    handler: Handler,
  ) => (request: OculusRequest, reply: OculusReply) => Promise<unknown>;
}

const MAX_PRINTS = 2;
let printing = 0;

export function recordSheetApiRoutes(shared: Shared): OculusRoute[] {
  const { service, log, signedIn } = shared;
  return [
    {
      method: "POST",
      path: "/api/record-sheets",
      handler: signedIn("ead", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        if (printing >= MAX_PRINTS) throw new Refusal(503, "busy");
        printing += 1;
        try {
          const made = await service.printRecords(context, { ...body });
          if (!made.ok) {
            if (made.issues.some((i) => i.code === "unknown_set")) {
              throw new Refusal(404, "not_found");
            }
            return refused(made, reply, log);
          }
          return fileReply({
            body: made.value.pdf,
            size: made.value.pdf.byteLength,
            mediaType: "application/pdf",
            fileName: "records.pdf",
            disposition: "attachment",
          });
        } finally {
          printing -= 1;
        }
      }),
    },
  ];
}
