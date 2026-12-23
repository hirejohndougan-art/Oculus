/**
 * Reports shared outside Oculus, over HTTP (T-176b2, D-681; service:
 * report-shares.ts), loaded on first use (staff-api.ts
 * `REPORT_SHARE_ROUTES`).
 *
 * For staff, behind the same session, CSRF, origin, size, type and
 * per-session rules as every staff route (D-079):
 * - `GET /api/report-shares?recordId=` or `?locationId=`: `{ reports,
 *   shares, mayShare }`, never a link's secret.
 * - `POST /api/report-shares` `{ kind, reportId, lifetimeDays?, note? }`:
 *   `201 { share, path }`; the path holds the secret and is told this once.
 * - `POST /api/report-shares/:id/revoke`: the link, revoked.
 * - `GET /api/report-replies?recordId=` or `?locationId=`: `{ replies }`;
 *   `GET .../:id/photos/:n` one's photograph, once scanned; `POST
 *   .../:id/accept` `{ condition?, photoTemplateKey? }`; `POST .../:id/dismiss`.
 *
 * For whoever has a link, signed in or not, on the admin's own host only (a
 * public site's host answers 404):
 * - `GET /shared-report/:token`: the report's page (shared-report-page.ts).
 * - `GET /shared-report/:token/report.pdf` and `/photos/:n`.
 * - `GET` and `POST /shared-report/:token/reply` (T-176c, D-682), when the
 *   link was made to take replies: a form post with up to four photographs.
 *   At most `REPLY_POSTS_PER_HOUR` posts an hour are read from one address,
 *   counted before a byte of the body is read.
 *
 * An unknown, expired or revoked link is one 404 page, whichever it is, for
 * the page, the PDF and the photographs alike. At most
 * `SHARED_REPORT_REQUESTS` requests a minute for each client address,
 * counted in the database so the limit holds in one-request mode too. The
 * server adds `X-Robots-Tag` to every reply under `/shared-report/`, and
 * never logs what follows it (server.ts).
 */
import type { RecordService, ServiceResult } from "@oculus/service";
import type { Queryable } from "@oculus/db";
import { Refusal } from "./errors.js";
import { fileReply } from "./file-replies.js";
import { multipartBoundary } from "./body.js";
import { readMultipart } from "./multipart-form.js";
import { clientKey } from "./public-api.js";
import { REPORT_REPLY_LIMITS } from "@oculus/core/report-shares";
import { databaseCounts, type RateBucket } from "./rate-limit.js";
import type { OculusReply, OculusRequest, OculusRoute } from "./routes.js";
import {
  SHARED_REPORT_STYLE,
  sharedReportClosedPage,
  sharedReportPage,
  sharedReportPaths,
  sharedReportReplyPage,
  sharedReportReplySentPage,
} from "./shared-report-page.js";
import { objectBody, onlyKeys, refused, type ApiLogRecord, type Handler } from "./staff-api.js";

/** Requests a minute from one client address: a page with 40 photographs, its PDF, and again. */
export const SHARED_REPORT_REQUESTS = 120;

/** Reply posts read an hour from one client address, whatever came of them. */
export const REPLY_POSTS_PER_HOUR = 10;

interface Shared {
  readonly service: RecordService;
  readonly db: Queryable;
  readonly log: (record: ApiLogRecord) => void;
  readonly signedIn: (
    bucket: RateBucket,
    unsafe: boolean,
    handler: Handler,
  ) => (request: OculusRequest, reply: OculusReply) => Promise<unknown>;
  /** The admin's origin: links open there only. Left out (tests, development), anywhere. */
  readonly origin?: string | undefined;
}

type ReaderParts = Pick<Shared, "service" | "db" | "origin">;

/** What every address under a link shares: its host and limits, and its reply form. */
function readerParts(shared: ReaderParts) {
  const { service } = shared;
  const counts = databaseCounts(shared.db);
  const home = shared.origin === undefined ? undefined : new URL(shared.origin);

  /** On the admin's host, within the address's limit; the link's secret. */
  async function opening(request: OculusRequest): Promise<string> {
    if (
      home !== undefined &&
      (`${request.protocol}:` !== home.protocol || request.host.toLowerCase() !== home.host)
    ) {
      throw new Refusal(404, "not_found");
    }
    const key = clientKey(request.ip);
    if (!(await counts.take("sharedReport", key, SHARED_REPORT_REQUESTS, 60_000))) {
      throw new Refusal(429, "rate_limited");
    }
    return request.params.token ?? "";
  }

  /** The reply form's page for an open link that takes replies, or undefined. */
  async function replying(token: string) {
    const may = await service.mayReplyToReport(token);
    if (may?.allowReply !== true) return undefined;
    const opened = await service.openSharedReport(token);
    if (opened === undefined) return undefined;
    return {
      input: {
        report: opened.report,
        token,
        expiresAt: new Date(opened.expiresAt),
        photos: may.photos,
      },
    };
  }

  return { counts, opening, replying };
}

/** The fields and photographs of a reply's post, read whole (within the route's limit). */
async function replyPost(request: OculusRequest) {
  const boundary = multipartBoundary(request.headers["content-type"]);
  if (request.upload === undefined || boundary === undefined) return undefined;
  const chunks: Buffer[] = [];
  for await (const chunk of request.upload.chunks()) chunks.push(Buffer.from(chunk));
  const read = readMultipart(Buffer.concat(chunks), boundary, {
    maxParts: 12,
    maxFieldBytes: 20_000,
    maxFiles: REPORT_REPLY_LIMITS.photos,
  });
  if (!read.ok) return undefined;
  // An empty file box is sent as a nameless, empty file.
  const photos = read.files.filter((f) => f.bytes.length > 0 || f.fileName !== "");
  return photos.every((f) => /^photo[1-4]$/.test(f.field))
    ? { fields: read.fields, photos }
    : undefined;
}

/**
 * `POST /shared-report/:token/reply` (T-176c): registered by staff-api.ts
 * itself, since a form route is never a lazily listed one.
 */
export async function postReportReply(
  shared: ReaderParts,
  request: OculusRequest,
): Promise<unknown> {
  const { service } = shared;
  const { counts, opening, replying } = readerParts(shared);
  const token = await opening(request);
  const at = await replying(token);
  if (at === undefined) return sharedReportClosedPage();
  const again = (problems: Record<string, string>, status: 422 | 429 = 422, typed = {}) =>
    sharedReportReplyPage(at.input, { ...typed, problems }, status);
  const key = clientKey(request.ip);
  // Before the body is read: a large one is held in memory (as T-196c2b's).
  if (!(await counts.take("reportReply", key, REPLY_POSTS_PER_HOUR, 3_600_000))) {
    return again({ "": "Too many have been sent from here. Try again in an hour." }, 429);
  }
  const post = await replyPost(request);
  if (post === undefined) {
    return again({ "": "What was sent couldn't be read. Please try again." });
  }
  const typed = {
    name: post.fields.name ?? "",
    recommendations: post.fields.recommendations ?? "",
  };
  const sent = await service.replyToReport(
    token,
    typed,
    post.photos.map((p) => ({ name: p.fileName, bytes: p.bytes })),
  );
  if (sent === undefined) return sharedReportClosedPage();
  if (sent.ok) return sharedReportReplySentPage(at.input);
  const problems: Record<string, string> = {};
  for (const i of sent.issues) {
    const field = String(i.path[0] ?? "");
    const own = ["name", "recommendations", "photos"].includes(field) ? field : "";
    // The service's own words for what was sent; nothing about the server.
    problems[own] ??= i.code === "internal_error" ? "Please try again." : i.message;
  }
  return again(problems, 422, typed);
}

export function reportShareApiRoutes(shared: Shared): OculusRoute[] {
  const { service, log, signedIn } = shared;

  function answer(result: ServiceResult<unknown>, reply: OculusReply): unknown {
    if (result.ok) return result.value;
    if (result.issues.some((i) => i.code === "unknown_report_share")) {
      throw new Refusal(404, "not_found");
    }
    return refused(result, reply, log);
  }

  const { opening, replying } = readerParts(shared);

  return [
    {
      method: "GET",
      path: "/api/report-replies",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const { recordId, locationId } = request.query;
        return answer(
          await service.reportReplies(context, {
            ...(recordId === undefined ? {} : { recordId }),
            ...(locationId === undefined ? {} : { locationId }),
          }),
          reply,
        );
      }),
    },
    {
      method: "GET",
      path: "/api/report-replies/:id/photos/:n",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const found = await service.reportReplyPhoto(
          context,
          request.params.id ?? "",
          Number(request.params.n ?? ""),
        );
        if (!found.ok) return answer(found, reply);
        return fileReply({
          body: found.value.open,
          size: found.value.size,
          mediaType: found.value.mediaType,
          fileName: "photograph",
          disposition: "inline",
        });
      }),
    },
    {
      method: "POST",
      path: "/api/report-replies/:id/accept",
      handler: signedIn("write", true, async (request, reply, { context }) =>
        answer(
          await service.acceptReportReply(context, request.params.id ?? "", {
            ...objectBody(request),
          }),
          reply,
        ),
      ),
    },
    {
      method: "POST",
      path: "/api/report-replies/:id/dismiss",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const extra = onlyKeys(objectBody(request), [], reply);
        if (extra) return extra;
        return answer(await service.dismissReportReply(context, request.params.id ?? ""), reply);
      }),
    },
    {
      method: "GET",
      path: "/shared-report/:token/reply",
      handler: async (request) => {
        const at = await replying(await opening(request));
        return at === undefined ? sharedReportClosedPage() : sharedReportReplyPage(at.input);
      },
    },
    {
      method: "GET",
      path: "/api/report-shares",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const { recordId, locationId } = request.query;
        return answer(
          await service.reportShares(context, {
            ...(recordId === undefined ? {} : { recordId }),
            ...(locationId === undefined ? {} : { locationId }),
          }),
          reply,
        );
      }),
    },
    {
      method: "POST",
      path: "/api/report-shares",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const made = await service.shareReport(context, { ...objectBody(request) });
        if (!made.ok) return answer(made, reply);
        reply.status(201);
        return { share: made.value.share, path: sharedReportPaths(made.value.token).page };
      }),
    },
    {
      method: "POST",
      path: "/api/report-shares/:id/revoke",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const extra = onlyKeys(objectBody(request), [], reply);
        if (extra) return extra;
        return answer(await service.revokeReportShare(context, request.params.id ?? ""), reply);
      }),
    },
    {
      // The page's look: fixed, and the same for every link.
      method: "GET",
      path: "/shared-report/style.css",
      handler: (_request, reply) => {
        reply.type("text/css; charset=utf-8");
        return Promise.resolve(SHARED_REPORT_STYLE);
      },
    },
    {
      method: "GET",
      path: "/shared-report/:token",
      handler: async (request) => {
        const token = await opening(request);
        const opened = await service.openSharedReport(token);
        if (opened === undefined) return sharedReportClosedPage();
        return sharedReportPage({
          report: opened.report,
          token,
          expiresAt: new Date(opened.expiresAt),
          allowReply: opened.allowReply,
        });
      },
    },
    {
      method: "GET",
      path: "/shared-report/:token/report.pdf",
      handler: async (request) => {
        const pdf = await service.sharedReportFile(await opening(request));
        if (pdf === undefined) return sharedReportClosedPage();
        return fileReply({
          body: pdf,
          size: pdf.byteLength,
          mediaType: "application/pdf",
          fileName: "report.pdf",
          disposition: "attachment",
        });
      },
    },
    {
      method: "GET",
      path: "/shared-report/:token/photos/:n",
      handler: async (request) => {
        const token = await opening(request);
        const n = request.params.n ?? "";
        // The place is read as the page wrote it; the service finds it in the same report.
        const jpeg = /^(0|[1-9][0-9]?)$/.test(n)
          ? await service.sharedReportPhoto(token, Number(n))
          : undefined;
        if (jpeg === undefined) return sharedReportClosedPage();
        return fileReply({
          body: jpeg,
          size: jpeg.byteLength,
          mediaType: "image/jpeg",
          fileName: "photograph.jpg",
          disposition: "inline",
        });
      },
    },
  ];
}
