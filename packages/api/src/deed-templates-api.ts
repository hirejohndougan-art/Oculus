/**
 * Deed of gift templates over HTTP (T-069d, D-145, on D-139), mounted by
 * `staffApiRoutes` behind the same session, CSRF, origin, size, type and
 * per-session rules as every staff route (D-079). The service decides who
 * may do what (deed-templates.ts there); a template of another
 * organization, or none, is the unknown path's `404 not_found`.
 *
 * - `GET /api/deed-templates`: the organization's templates.
 * - `GET /api/deed-templates/starters`: the starters that ship with Oculus.
 * - `GET /api/deed-templates/starters/:key`: one, with its wording (S-475).
 * - `POST /api/deed-templates` `{ template }` or `{ copyOf: { starter } |
 *   { templateId } }`: a new draft (`201`).
 * - `GET /api/deed-templates/:id` (`?version=N` for an older one): the
 *   template, its approval problems, and `ETag: "v<current version>"`.
 * - `PUT /api/deed-templates/:id` `{ template }` with `If-Match`: the next
 *   version (its language can't change).
 * - `POST /api/deed-templates/:id/translations` `{ language }`: a new draft
 *   in the template's family, in that language (`201`; T-069f).
 * - `POST /api/deed-templates/:id/approve` and `/retire` with `If-Match`:
 *   system managers and Donor relations, signed in within the last 10
 *   minutes (`403 reauthentication_required` otherwise; DEED_TEMPLATES.md
 *   §1). A template with problems answers `422` with them.
 * - `GET` and `PUT /api/sites/:id/deed-templates` `{ templateIds }`: the
 *   templates a site offers (its managers).
 * - `GET /api/deed-templates/:id/pdf` (`?accessionId=` to fill it from an
 *   accession the person may see): the approved version as a printable
 *   paper form (T-073c3b, D-214; service paper-deed.ts), always downloaded
 *   (`file-replies.ts`). `409 not_approved` for a template not approved;
 *   an accession out of sight is `404` like a missing template.
 * - `GET /api/deed-templates/:id/pdf/check` (the same `?accessionId=`):
 *   whether that file is faithful (S-123): `{ pages, replaced,
 *   unprintable, font }`, the characters the font can't print and so
 *   printed as "?" (each once, at most 20). Only counts and characters of
 *   what the paper form shows the donor; never the file or staff-only
 *   content. The screen warns from it before the download.
 *
 * A retired template answers changes with `409` (`retired`).
 */
import type { RecordService, ServiceRefusal } from "@oculus/service";
import { Refusal } from "./errors.js";
import { deedFormWords } from "./deed-form-words.js";
import { fileReply } from "./file-replies.js";
import type { RateBucket } from "./rate-limit.js";
import type { OculusReply, OculusRequest, OculusRoute } from "./routes.js";
import {
  ifMatchVersion,
  objectBody,
  onlyKeys,
  queryText,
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

const MISSING = new Set([
  "unknown_deed_template",
  "unknown_version",
  "unknown_accession",
  "unknown_starter",
]);

/**
 * The paper form's countersignature heading in the template's language
 * (S-152, S-128): T-089's approved wording only, never a draft (a paper
 * form goes to a real donor), so English until the language is approved.
 */
function paperHeading(language: string): string {
  return deedFormWords(language).acceptedForOrganization;
}

export function deedTemplateApiRoutes(shared: Shared): OculusRoute[] {
  const { service, log, signedIn } = shared;

  /** The service's refusal as the reply, with this module's fixed codes first. */
  function refusedHere(result: ServiceRefusal, reply: OculusReply): unknown {
    const codes = result.issues.map((i) => i.code);
    if (codes.length > 0 && codes.every((c) => MISSING.has(c))) {
      throw new Refusal(404, "not_found");
    }
    if (codes.includes("reauthentication_required")) {
      throw new Refusal(403, "reauthentication_required");
    }
    if (codes.includes("not_approved")) throw new Refusal(409, "not_approved");
    if (codes.includes("retired")) {
      reply.status(409);
      return { error: "retired", issues: result.issues };
    }
    return refused(result, reply, log);
  }

  /** The template view with its current version as the ETag. */
  function viewReply(
    result: Awaited<ReturnType<RecordService["readDeedTemplate"]>>,
    reply: OculusReply,
  ): unknown {
    if (!result.ok) return refusedHere(result, reply);
    reply.header("etag", `"v${String(result.value.version)}"`);
    return { template: result.value };
  }

  function statusRoute(
    path: string,
    change: "approveDeedTemplate" | "retireDeedTemplate",
  ): OculusRoute {
    return {
      method: "POST",
      path,
      handler: signedIn("write", true, async (request, reply, { session, context }) => {
        const expectedVersion = ifMatchVersion(request);
        if (request.body !== undefined) {
          const extra = onlyKeys(objectBody(request), [], reply);
          if (extra) return extra;
        }
        const result = await service[change](context, request.params.id ?? "", {
          expectedVersion,
          // The session says whether the password and code were entered recently.
          recentlySignedIn: session.recentlyAuthenticated,
        });
        return viewReply(result, reply);
      }),
    };
  }

  return [
    {
      method: "GET",
      path: "/api/deed-templates",
      handler: signedIn("read", false, async (_request, reply, { context }) => {
        const result = await service.listDeedTemplates(context);
        return result.ok ? { templates: result.value } : refusedHere(result, reply);
      }),
    },
    {
      method: "GET",
      path: "/api/deed-templates/starters",
      handler: signedIn("read", false, async (_request, reply, { context }) => {
        const result = await service.listStarterDeedTemplates(context);
        return result.ok ? { starters: result.value } : refusedHere(result, reply);
      }),
    },
    {
      // One starter with its wording, for the deed form wizard's preview (S-475).
      method: "GET",
      path: "/api/deed-templates/starters/:key",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.readStarterDeedTemplate(context, request.params.key ?? "");
        return result.ok ? { starter: result.value } : refusedHere(result, reply);
      }),
    },
    {
      method: "POST",
      path: "/api/deed-templates",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const result = await service.createDeedTemplate(context, body);
        if (!result.ok) return refusedHere(result, reply);
        reply.status(201);
        reply.header("etag", `"v${String(result.value.version)}"`);
        return { template: result.value };
      }),
    },
    {
      method: "GET",
      path: "/api/deed-templates/:id",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const asked = queryText(request, "version");
        let version: number | undefined;
        if (asked !== undefined) {
          if (!/^[1-9][0-9]{0,9}$/.test(asked)) throw new Refusal(400, "bad_query");
          version = Number(asked);
        }
        const result = await service.readDeedTemplate(
          context,
          request.params.id ?? "",
          version === undefined ? {} : { version },
        );
        return viewReply(result, reply);
      }),
    },
    {
      method: "PUT",
      path: "/api/deed-templates/:id",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const expectedVersion = ifMatchVersion(request);
        const body = objectBody(request);
        const extra = onlyKeys(body, ["template"], reply);
        if (extra) return extra;
        const result = await service.saveDeedTemplate(
          context,
          request.params.id ?? "",
          body.template,
          {
            expectedVersion,
          },
        );
        return viewReply(result, reply);
      }),
    },
    {
      method: "POST",
      path: "/api/deed-templates/:id/translations",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["language"], reply);
        if (extra) return extra;
        const result = await service.createDeedTranslation(context, request.params.id ?? "", body);
        if (!result.ok) return refusedHere(result, reply);
        reply.status(201);
        reply.header("etag", `"v${String(result.value.version)}"`);
        return { template: result.value };
      }),
    },
    {
      method: "GET",
      path: "/api/deed-templates/:id/pdf",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const accessionId = queryText(request, "accessionId");
        const result = await service.paperDeedForm(context, request.params.id ?? "", {
          ...(accessionId === undefined ? {} : { accessionId }),
          acceptedForOrganization: paperHeading,
        });
        if (!result.ok) return refusedHere(result, reply);
        return fileReply({
          body: result.value.pdf,
          size: result.value.pdf.byteLength,
          mediaType: "application/pdf",
          fileName: result.value.fileName,
        });
      }),
    },
    {
      method: "GET",
      path: "/api/deed-templates/:id/pdf/check",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const accessionId = queryText(request, "accessionId");
        const result = await service.paperDeedForm(context, request.params.id ?? "", {
          ...(accessionId === undefined ? {} : { accessionId }),
          acceptedForOrganization: paperHeading,
        });
        if (!result.ok) return refusedHere(result, reply);
        const { pages, replaced, unprintable, font } = result.value;
        return { pages, replaced, unprintable, font };
      }),
    },
    statusRoute("/api/deed-templates/:id/approve", "approveDeedTemplate"),
    statusRoute("/api/deed-templates/:id/retire", "retireDeedTemplate"),
    {
      method: "GET",
      path: "/api/sites/:id/deed-templates",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.readSiteDeedTemplates(context, request.params.id ?? "");
        return result.ok ? { templateIds: result.value } : refusedHere(result, reply);
      }),
    },
    {
      method: "PUT",
      path: "/api/sites/:id/deed-templates",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["templateIds"], reply);
        if (extra) return extra;
        const result = await service.setSiteDeedTemplates(context, request.params.id ?? "", body);
        return result.ok ? { templateIds: result.value } : refusedHere(result, reply);
      }),
    },
  ];
}
