/**
 * Problems over HTTP (T-107d, D-212). System managers only, except the
 * admin's own error reports, which any signed-in person's browser sends.
 *
 * - `GET /api/system/problems?state=` — the list, most recently seen first
 *   (`state`: one of open, diagnosed, fixed, ignored, or `all`; default
 *   every state but ignored).
 * - `GET /api/system/problems/:id` — one, with `report`: the GitHub issue's
 *   title, text and prefilled link (`bugReportLink`) for the system manager
 *   to open, read and send themselves.
 * - `PUT /api/system/problems/:id` `{ state, note }` (`If-Match: "v<version>"`).
 * - `POST /api/system/problems/checks` — runs Oculus's checks on itself now
 *   (the database role, the files folder, virus scanning, the Claude key),
 *   records what fails, and answers every check's result.
 * - `GET /api/system/health` — the host check's saved results (T-111d,
 *   D-239): each feature's result (`ok`, `fallback`, `warning`, `stop`), the
 *   way in use, what was found and the fix, `checkedAt`, `version`, and
 *   `previous` (what it was and when it changed) for one that changed.
 * - `POST /api/system/health` — the host check now (T-111c, D-238), saved;
 *   answers as GET. System managers only, both; warnings and stops go to
 *   the Problems list.
 * - `GET /api/system/saved-pages` — the public pages the front keeps for the
 *   next visitors (S-1004): `savedPages` `{ on, serverOff, pages }`, or null
 *   where no front keeps any; `PUT` `{ on }` turns them on or off, and
 *   `POST /api/system/saved-pages/clear` takes every one away. Each answers
 *   as GET. System managers only.
 * - `POST /api/system/problems/:id/diagnose` — starts a conversation with
 *   Claude about the problem (409 when the person has no Claude); answers
 *   as a conversation turn.
 * - `POST /api/problems/report` `{ kind, place, name?, frames? }` — the
 *   admin's own error in this browser: `kind` js_error,
 *   unhandled_rejection or api_error; `place` the screen's route; `frames`
 *   code locations from the admin's own bundle. Everything is checked
 *   against fixed shapes and anything else dropped; `204`. Limited per
 *   session like any write.
 */
import type { RecordService } from "@oculus/service";
import { isUserId } from "@oculus/core";
import type { Agent } from "./assistant-agent.js";
import type { SavedHostCheck } from "@oculus/db";
import type { SavedPagesState } from "./static-cache.js";
import type { HostProbe } from "./host-check.js";
import { Refusal } from "./errors.js";
import { bugReportLink, framesOf, type ProblemRecorder } from "./problems.js";
import type { RateBucket } from "./rate-limit.js";
import type { OculusReply, OculusRequest, OculusRoute } from "./routes.js";
import {
  ifMatchVersion,
  objectBody,
  onlyKeys,
  refused,
  type ApiLogRecord,
  type Handler,
} from "./staff-api.js";

/** One of Oculus's checks on itself. */
export interface SelfCheck {
  readonly check: string;
  readonly ok: boolean;
  /** Plain words: what is wrong and how to fix it, or that it is fine. */
  readonly detail: string;
  /** A failure the install was built to live with: shown, but not put on the Problems list. */
  readonly accepted?: boolean;
}

export interface ProblemsApiOptions {
  /** The front's saved pages (S-1004); left out, there are none. */
  readonly savedPages?: {
    readonly state: () => SavedPagesState | undefined;
    /** Whether it was done. */
    readonly set: (on: boolean) => boolean;
  };
  readonly recorder?: ProblemRecorder;
  /** Oculus's checks on itself (admin-server.ts builds them from what it knows). */
  readonly checks?: () => Promise<readonly SelfCheck[]>;
  /** The Claude agent, for "Ask Claude". */
  readonly agent?: Agent;
  /**
   * The host check (T-111c): runs it now, saves it (T-111d) and puts its
   * warnings and stops on the Problems list.
   */
  readonly hostCheck?: () => Promise<readonly HostProbe[]>;
  /** The host check's saved results (T-111d). */
  readonly savedHostChecks?: () => Promise<readonly SavedHostCheck[]>;
}

interface Shared {
  readonly service: RecordService;
  readonly log: (record: ApiLogRecord) => void;
  readonly signedIn: (
    bucket: RateBucket,
    unsafe: boolean,
    handler: Handler,
  ) => (request: OculusRequest, reply: OculusReply) => Promise<unknown>;
}

const ADMIN_KINDS = new Set(["js_error", "unhandled_rejection", "api_error"]);
const SCREEN = /^\/[A-Za-z0-9_./:-]{0,150}$/;
const NAME = /^[A-Za-z0-9_.-]{1,80}$/;

/** Replaces IDs in an admin path with `:id`, so a problem names a screen, not a record. */
export function screenOf(path: string): string {
  return (path.split("?")[0] ?? "")
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, ":id")
    .replace(/\/\d+(?=\/|$)/g, "/:n");
}

export function problemsApiRoutes(options: ProblemsApiOptions, shared: Shared): OculusRoute[] {
  const { service, log, signedIn } = shared;
  const problemId = (request: OculusRequest): string => {
    const id = request.params.id ?? "";
    if (!isUserId(id)) throw new Refusal(404, "not_found");
    return id;
  };
  const notFound = (result: { ok: false; issues: readonly { code: string }[] }) =>
    result.issues.some((i) => i.code === "unknown_problem");
  return [
    {
      method: "GET",
      path: "/api/system/problems",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const state = typeof request.query.state === "string" ? request.query.state : undefined;
        const result = await service.listProblems(context, state === undefined ? {} : { state });
        if (!result.ok) return refused(result, reply, log);
        return { problems: result.value };
      }),
    },
    {
      method: "GET",
      path: "/api/system/problems/:id",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.readProblem(context, problemId(request));
        if (!result.ok) {
          if (notFound(result)) throw new Refusal(404, "not_found");
          return refused(result, reply, log);
        }
        reply.header("etag", `"v${String(result.value.version)}"`);
        return { problem: result.value, report: bugReportLink(result.value) };
      }),
    },
    {
      method: "PUT",
      path: "/api/system/problems/:id",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const id = problemId(request);
        const expectedVersion = ifMatchVersion(request);
        const body = objectBody(request);
        const extra = onlyKeys(body, ["state", "note"], reply);
        if (extra) return extra;
        const result = await service.changeProblem(context, id, body, { expectedVersion });
        if (!result.ok) {
          if (notFound(result)) throw new Refusal(404, "not_found");
          return refused(result, reply, log);
        }
        reply.header("etag", `"v${String(result.value.version)}"`);
        return { problem: result.value };
      }),
    },
    {
      method: "POST",
      path: "/api/system/problems/checks",
      handler: signedIn("write", true, async (_request, reply, { context }) => {
        // Only system managers run them: the same check as reading problems.
        const allowed = await service.listProblems(context, { state: "open" });
        if (!allowed.ok) return refused(allowed, reply, log);
        const results = options.checks === undefined ? [] : await options.checks();
        for (const r of results) {
          if (!r.ok && r.accepted !== true) {
            options.recorder?.report({ source: "check", place: r.check, errorName: "failed" });
          }
        }
        await options.recorder?.flush();
        return { checks: results };
      }),
    },
    {
      method: "POST",
      path: "/api/system/health",
      handler: signedIn("write", true, async (_request, reply, { context }) => {
        // System managers only: the same check as reading problems.
        const allowed = await service.listProblems(context, { state: "open" });
        if (!allowed.ok) return refused(allowed, reply, log);
        if (options.hostCheck !== undefined) await options.hostCheck();
        await options.recorder?.flush();
        return {
          checks: options.savedHostChecks === undefined ? [] : await options.savedHostChecks(),
        };
      }),
    },
    {
      method: "GET",
      path: "/api/system/health",
      handler: signedIn("read", false, async (_request, reply, { context }) => {
        const allowed = await service.listProblems(context, { state: "open" });
        if (!allowed.ok) return refused(allowed, reply, log);
        return {
          checks: options.savedHostChecks === undefined ? [] : await options.savedHostChecks(),
        };
      }),
    },
    {
      method: "GET",
      path: "/api/system/saved-pages",
      handler: signedIn("read", false, async (_request, reply, { context }) => {
        const allowed = await service.listProblems(context, { state: "open" });
        if (!allowed.ok) return refused(allowed, reply, log);
        return { savedPages: options.savedPages?.state() ?? null };
      }),
    },
    {
      method: "PUT",
      path: "/api/system/saved-pages",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const allowed = await service.listProblems(context, { state: "open" });
        if (!allowed.ok) return refused(allowed, reply, log);
        const body = objectBody(request);
        const extra = onlyKeys(body, ["on"], reply);
        if (extra) return extra;
        if (typeof body.on !== "boolean") throw new Refusal(400, "bad_request");
        if (options.savedPages?.set(body.on) !== true) throw new Refusal(503, "unavailable");
        return { savedPages: options.savedPages.state() ?? null };
      }),
    },
    {
      method: "POST",
      path: "/api/system/saved-pages/clear",
      handler: signedIn("write", true, async (_request, reply, { context }) => {
        const allowed = await service.listProblems(context, { state: "open" });
        if (!allowed.ok) return refused(allowed, reply, log);
        const now = options.savedPages?.state();
        if (now === undefined || options.savedPages?.set(now.on) !== true) {
          throw new Refusal(503, "unavailable");
        }
        return { savedPages: options.savedPages.state() ?? null };
      }),
    },
    {
      method: "POST",
      path: "/api/system/problems/:id/diagnose",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const id = problemId(request);
        const found = await service.readProblem(context, id);
        if (!found.ok) {
          if (notFound(found)) throw new Refusal(404, "not_found");
          return refused(found, reply, log);
        }
        if (options.agent === undefined) throw new Refusal(503, "assistant_unavailable");
        const mine = await service.myAssistant(context);
        if (!mine.ok) return refused(mine, reply, log);
        if (!mine.value.enabled || mine.value.level.reach !== "system") {
          reply.status(409);
          return { error: "assistant_off" };
        }
        const started = await service.startConversation(
          context,
          `Problem: ${found.value.place}`.slice(0, 200),
        );
        if (!started.ok) return refused(started, reply, log);
        const turn = await options.agent.send(
          context,
          started.value.id,
          `Please diagnose problem ${id}. Read it with read_problem, look at what it touches, explain the likely cause in plain words, and say whether it is something we can fix here (data or settings: propose the fix) or a bug in Oculus's code (then mark it diagnosed with a note, and tell me to use "Report to Oculus developers").`,
        );
        if (!turn.ok) return refused(turn, reply, log);
        reply.status(201);
        return turn.value;
      }),
    },
    {
      method: "POST",
      path: "/api/problems/report",
      handler: signedIn("write", true, (request, reply) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["kind", "place", "name", "frames"], reply);
        if (extra) return Promise.resolve(extra);
        const kind =
          typeof body.kind === "string" && ADMIN_KINDS.has(body.kind) ? body.kind : undefined;
        const place = typeof body.place === "string" ? screenOf(body.place) : "";
        if (kind !== undefined && SCREEN.test(place)) {
          options.recorder?.report({
            source: "admin",
            place: `${kind} ${place}`,
            ...(typeof body.name === "string" && NAME.test(body.name)
              ? { errorName: body.name }
              : {}),
            frames: Array.isArray(body.frames)
              ? framesOf(
                  (body.frames as unknown[])
                    .filter((f) => typeof f === "string")
                    .slice(0, 8)
                    .join("\n"),
                )
              : [],
          });
        }
        reply.status(204);
        return Promise.resolve(undefined);
      }),
    },
  ];
}
