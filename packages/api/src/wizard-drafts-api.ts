/**
 * Unfinished wizards over HTTP (T-179, D-385): `GET /api/wizard-drafts`
 * (`{ drafts }`: the person's own on the working site, without answers),
 * `GET /api/wizard-drafts/:id` (`{ draft }`, with its answers),
 * `PUT /api/wizard-drafts/:id` `{ wizard, label, contents, expectedVersion }`
 * (201 when new), `DELETE /api/wizard-drafts/:id?version=N`. A draft that
 * isn't the person's own on the working site answers 404. Loaded on first
 * use (staff-api.ts `WIZARD_DRAFT_ROUTES`).
 *
 * STAFF ONLY. Every value in a reply is data.
 */
import type { RecordService } from "@oculus/service";
import { Refusal } from "./errors.js";
import type { RateBucket } from "./rate-limit.js";
import type { OculusReply, OculusRequest, OculusRoute } from "./routes.js";
import {
  objectBody,
  onlyKeys,
  queryNumber,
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

/** A draft that isn't the person's own answers as a missing one: 404. */
function missing(result: {
  readonly ok: false;
  readonly issues: readonly { code: string }[];
}): void {
  if (result.issues.some((i) => i.code === "unknown_wizard_draft")) {
    throw new Refusal(404, "not_found");
  }
}

export function wizardDraftApiRoutes(shared: Shared): OculusRoute[] {
  const { service, log, signedIn } = shared;
  return [
    {
      method: "GET",
      path: "/api/wizard-drafts",
      handler: signedIn("read", false, async (_request, reply, { context }) => {
        const result = await service.listWizardDrafts(context);
        if (!result.ok) return refused(result, reply, log);
        return { drafts: result.value };
      }),
    },
    {
      method: "GET",
      path: "/api/wizard-drafts/:id",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.readWizardDraft(context, request.params.id ?? "");
        if (!result.ok) {
          missing(result);
          return refused(result, reply, log);
        }
        return { draft: result.value };
      }),
    },
    {
      method: "PUT",
      path: "/api/wizard-drafts/:id",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["wizard", "label", "contents", "expectedVersion"], reply);
        if (extra) return extra;
        const result = await service.saveWizardDraft(context, request.params.id ?? "", body);
        if (!result.ok) {
          missing(result);
          return refused(result, reply, log);
        }
        if (result.value.version === 1) reply.status(201);
        return { draft: result.value };
      }),
    },
    {
      method: "DELETE",
      path: "/api/wizard-drafts/:id",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const version = queryNumber(request, "version", 2 ** 31 - 2);
        const result = await service.deleteWizardDraft(context, request.params.id ?? "", version);
        if (!result.ok) {
          missing(result);
          return refused(result, reply, log);
        }
        reply.status(204);
        return undefined;
      }),
    },
  ];
}
