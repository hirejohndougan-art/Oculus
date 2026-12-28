/**
 * Handwriting read on another computer over HTTP (T-217, D-1475; service:
 * handwriting.ts), behind the same session, CSRF, origin, size and rate rules
 * as every staff route. Loaded on first use (staff-api.ts
 * `HANDWRITING_ROUTES`). STAFF ONLY; every value in a reply is data.
 *
 * - `GET /api/sites/:siteId/handwriting?state=`: the pages in one state.
 * - `POST …/handwriting` `{ recordId, languages? }`: its pictures wait.
 * - `GET …/handwriting/sets/:set`: a set of waiting pages for the other
 *   computer, as a ZIP: `pages.json` and their pictures, no more than a
 *   server with a short time limit can make in one go. The rest stay waiting.
 * - `GET …/handwriting/:pageId`, `DELETE …/:pageId`, `GET …/:pageId/picture`.
 * - `PUT …/:pageId/reading`: one page of the results file, kept as a draft.
 * - `PUT …/:pageId/lines` `{ lines, expectedVersion }`: corrections so far.
 * - `POST …/:pageId/approve` `{ lines, public, expectedVersion }`
 * - `POST …/:pageId/reject` `{ note?, expectedVersion }`
 *
 * A missing page or site, or one out of sight, answers 404.
 */
import { HANDWRITING_SET_FORMAT } from "@oculus/core/handwriting";
import type { RecordService, ServiceResult } from "@oculus/service";
import { Refusal } from "./errors.js";
import { fileReply } from "./file-replies.js";
import type { RateBucket } from "./rate-limit.js";
import type { OculusReply, OculusRequest, OculusRoute } from "./routes.js";
import { objectBody, refused, type ApiLogRecord, type Handler } from "./staff-api.js";
import { writeZip, type ZipInput } from "./update-zip.js";

interface Shared {
  readonly service: RecordService;
  readonly log: (record: ApiLogRecord) => void;
  readonly signedIn: (
    bucket: RateBucket,
    unsafe: boolean,
    handler: Handler,
  ) => (request: OculusRequest, reply: OculusReply) => Promise<unknown>;
}

/** How long a set goes on taking pictures in: a shared host ends a request that takes too long. */
export const HANDWRITING_SET_MS = 40_000;

const LIST = "/api/sites/:siteId/handwriting";
const ONE = `${LIST}/:pageId`;

export function handwritingApiRoutes(shared: Shared): OculusRoute[] {
  const { service, log, signedIn } = shared;
  const answered = <T>(result: ServiceResult<T>, reply: OculusReply): unknown => {
    if (result.ok) return result.value;
    if (result.issues.some((i) => i.code === "unknown_site" || i.code === "unknown_page")) {
      throw new Refusal(404, "not_found");
    }
    return refused(result, reply, log);
  };
  const ids = (request: OculusRequest): [string, string] => [
    request.params.siteId ?? "",
    request.params.pageId ?? "",
  ];
  return [
    {
      method: "GET",
      path: LIST,
      handler: signedIn("read", false, async (request, reply, { context }) =>
        answered(
          await service.siteHandwriting(context, ids(request)[0], request.query.state),
          reply,
        ),
      ),
    },
    {
      method: "POST",
      path: LIST,
      handler: signedIn("write", true, async (request, reply, { context }) =>
        answered(
          await service.addHandwritingPages(context, ids(request)[0], objectBody(request)),
          reply,
        ),
      ),
    },
    {
      method: "GET",
      path: `${LIST}/sets/:set`,
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const [siteId] = ids(request);
        const set = /^[1-9]\d{0,3}$/.test(request.params.set ?? "")
          ? Number(request.params.set)
          : 0;
        const pages = await service.handwritingSet(context, siteId, set);
        if (!pages.ok) return answered(pages, reply);
        const started = Date.now();
        const files: ZipInput[] = [];
        const listed: object[] = [];
        for (const page of pages.value) {
          // One at least, however slow this server is.
          if (listed.length > 0 && Date.now() - started > HANDWRITING_SET_MS) break;
          const picture = await service.handwritingPicture(context, siteId, page.id);
          // One that can't be shown (not scanned for viruses yet, damaged) is left waiting.
          if (!picture.ok) continue;
          const file = `pictures/${page.id}.jpg`;
          files.push({ name: file, data: picture.value.jpeg });
          listed.push({
            id: page.id,
            file,
            title: page.shownTitle ?? page.recordTitle,
            languages: page.languages,
          });
        }
        if (listed.length === 0) {
          reply.status(409);
          return { error: "nothing_to_send" };
        }
        const list = { format: HANDWRITING_SET_FORMAT, version: 1, pages: listed };
        const body = writeZip([
          { name: "pages.json", data: Buffer.from(`${JSON.stringify(list, null, 2)}\n`, "utf8") },
          ...files,
        ]);
        return fileReply({
          body,
          size: body.byteLength,
          mediaType: "application/zip",
          fileName: `handwriting-pages-${String(set)}.zip`,
          disposition: "attachment",
        });
      }),
    },
    {
      method: "GET",
      path: ONE,
      handler: signedIn("read", false, async (request, reply, { context }) =>
        answered(await service.handwritingPage(context, ...ids(request)), reply),
      ),
    },
    {
      method: "DELETE",
      path: ONE,
      handler: signedIn("write", true, async (request, reply, { context }) =>
        answered(await service.removeHandwritingPage(context, ...ids(request)), reply),
      ),
    },
    {
      method: "GET",
      path: `${ONE}/picture`,
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const picture = await service.handwritingPicture(context, ...ids(request));
        if (!picture.ok) return answered(picture, reply);
        const { jpeg } = picture.value;
        return fileReply({
          body: jpeg,
          size: jpeg.byteLength,
          mediaType: "image/jpeg",
          fileName: "page.jpg",
          disposition: "inline",
        });
      }),
    },
    {
      method: "PUT",
      path: `${ONE}/reading`,
      handler: signedIn("write", true, async (request, reply, { context }) =>
        answered(
          await service.takeHandwritingReading(context, ...ids(request), objectBody(request)),
          reply,
        ),
      ),
    },
    {
      method: "PUT",
      path: `${ONE}/lines`,
      handler: signedIn("write", true, async (request, reply, { context }) =>
        answered(
          await service.saveHandwritingLines(context, ...ids(request), objectBody(request)),
          reply,
        ),
      ),
    },
    {
      method: "POST",
      path: `${ONE}/approve`,
      handler: signedIn("write", true, async (request, reply, { context }) =>
        answered(
          await service.approveHandwriting(context, ...ids(request), objectBody(request)),
          reply,
        ),
      ),
    },
    {
      method: "POST",
      path: `${ONE}/reject`,
      handler: signedIn("write", true, async (request, reply, { context }) =>
        answered(
          await service.rejectHandwriting(context, ...ids(request), objectBody(request)),
          reply,
        ),
      ),
    },
  ];
}
