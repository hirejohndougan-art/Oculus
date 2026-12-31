/**
 * The admin's own actions for the Claude connector (S-3410, D-1507): every
 * staff route the admin's screens call, offered to Claude through four tools
 * instead of one tool each, so a feature added to the admin reaches Claude
 * as soon as it is listed.
 *
 * **How a call runs.** The route's own handler is called in this process
 * with a request made here and the connector's context, never over HTTP and
 * never with a cookie. `staff-api.ts`'s `signedIn` takes such a request only
 * by the object itself (`claudeRequests`), which nothing sent over the
 * network can be, so the CSRF and session steps can't be skipped from
 * outside. The context is marked as Claude's, so the database cuts the
 * person's access to their Claude level in every check, as for the named
 * tools. The session the handler sees has **no recent sign-in and no system
 * manager's mark**: a step that asks for the password again is refused, and
 * stays with the person, but for imports and templates (`passwordWaived`).
 *
 * **What is offered** is the fixed list in staff-action-list.ts. A route
 * that is neither there nor in `NOT_OFFERED` fails a test, so each new one is
 * decided on, and one not listed is never run.
 */
import type { FullSession } from "@oculus/db";
import type { ServiceContext } from "@oculus/service";
import type { ToolKind, ToolOutcome } from "./assistant-tools.js";
import { Refusal } from "./errors.js";
import { isFileReply } from "./file-replies.js";
import { claudeRequests, claudeSessions } from "./staff-api.js";
import type {
  OculusReply,
  OculusRequest,
  OculusRoute,
  OculusUpload,
  RequestHeaderName,
} from "./routes.js";

/** One action of the list: what it does and what it takes, as far as the code says. */
export interface StaffAction {
  /** What it does, in the code's own words. */
  readonly about?: string;
  /** The body's fields. */
  readonly body?: readonly string[];
}

/**
 * Staff routes Claude is never offered, and why. Passwords, sign-ins, keys,
 * Claude's own settings and updates stay with people (D-210); the rest have
 * a tool of their own or serve only the admin's pages.
 */
export const NOT_OFFERED: readonly { readonly path: RegExp; readonly why: string }[] =
  Object.freeze([
    {
      path: /^\/(?:\.well-known|shared-report)\//,
      why: "not a staff route",
    },
    {
      path: /^\/api\/(?:assistant|connector|mcp|oauth|system\/assistant)(?:\/|$)/,
      why: "Claude's own settings, levels and connections",
    },
    {
      path: /^\/api\/session$/,
      why: "the person's own sign-in",
    },
    {
      path: /^\/api\/people\/:id\/(?!sign-in-accounts$)/,
      why: "people's accounts, roles and sign-ins",
    },
    {
      path: /^\/api\/(?:invitations\/:id|role-assignments|system-manager-re)/,
      why: "people's accounts, roles and sign-ins",
    },
    {
      path: /^\/api\/custom-roles\/:key(?:\/delete)?$/,
      why: "what each role may do",
    },
    {
      path: /^\/api\/system\/(?:sign-in-providers|visitor-providers)(?:\/|$)|^\/api\/sites\/:id\/visitor-providers\/:provider$/,
      why: "sign-in providers and their secrets",
    },
    {
      path: /^\/api\/(?:sync\/|system\/(?:api-keys|sync-keys|sync-links)(?:\/|$))/,
      why: "keys, and links to other installs",
    },
    {
      path: /^\/api\/system\/(?:update|backups)(?:\/|$)/,
      why: "updates and backups",
    },
    {
      path: /^\/api\/system\/files\//,
      why: "the files folder itself",
    },
    {
      path: /^\/api\/sites\/:id\/editor-pass$|^\/api\/working-site$|^\/api\/upload-limit$|^\/api\/problems\/report$/,
      why: "only for the admin's own pages",
    },
    {
      path: /^\/api\/(?:file-pieces\/|records\/:id\/files\/pieces)/,
      why: "files go through the upload tools",
    },
  ]);

/** Methods refused on a path whose other methods are offered. */
const READ_ONLY_PATHS = /^\/api\/(?:invitations|system\/setup)$/;

export const actionKey = (route: Pick<OculusRoute, "method" | "path">): string =>
  `${route.method} ${route.path}`;

/** Why a route isn't offered, or undefined when it is. */
export function notOffered(route: Pick<OculusRoute, "method" | "path">): string | undefined {
  const found = NOT_OFFERED.find((n) => n.path.test(route.path));
  if (found !== undefined) return found.why;
  if (route.method !== "GET" && READ_ONLY_PATHS.test(route.path)) {
    return "people's accounts, roles and sign-ins";
  }
  return undefined;
}

/**
 * Where making and changing is ordinary cataloging or office work: the
 * person is asked first only for the words in `ASKS_FIRST`. Everywhere else
 * (sites, themes, templates, System settings, imports, messages) every
 * change asks first.
 */
const ORDINARY =
  /^\/api\/(?:accessions|authorities|book-lookup|care-tasks|checkouts|collection-audits|collection-reviews|collection-uses|deaccessions|documentation-plans|documentation-projects|donors|exhibitions|exits|gift-campaigns|gift-funds|gifts|incidents|insurance-policies|intakes|inventories|loans|me\/profiles|membership-levels|memberships|missing-records|nomenclature|notifications|photo-tags|pledges|record-sheets|records|reports|reproduction-requests|researchers|rights-records|salvage-priority|sets|stage-sets|storage|treatments|volunteer-hours|wizard-drafts|batch-upload|profiles)(?:\/|$)/;

/**
 * Steps that ask a system manager for their password again, which Claude may
 * do all the same (John, 2026-12-30): running and undoing an import, and
 * templates. Each is `risky`: only for a connection with full access, itself
 * allowed after a recent sign-in, and only once the person has said yes. Not
 * the Omeka import's `read`, which takes a key; every other such step is
 * refused and stays the person's.
 */
const WITHOUT_PASSWORD =
  /^(?:POST \/api\/(?:book-imports|spreadsheet-imports(?:\/updates(?:\/:id\/undo)?)?|pastperfect-imports\/:id\/(?:run|undo)|newspaper-import\/run|omeka-import\/(?:upload|run)|template-presets\/:preset)|(?:POST|PUT) \/api\/templates\/:key(?:\/(?:dublin-core|omeka-details|starter-links))?)$/;

/** Whether an action that asks for the password again may run for Claude without it. */
export const passwordWaived = (route: Pick<OculusRoute, "method" | "path">): boolean =>
  WITHOUT_PASSWORD.test(actionKey(route)) && actionKind(route) === "risky";

/** Words of a path that make it an action to ask about first, wherever it is. */
const ASKS_FIRST =
  /\/(?:publish|unpublish|withdraw|approve|apply|undo|restore|restore-proposals|hidden|image-rights|cultural-labels|cultural-protocol|protocol|sites|shares|community-invitations|merge|merges|revoke|sign-in-picture|position|install|close|finish|main-picture|nagpra|valuations|returnable-files|batch-stage|transfer)(?:\/|$)/;

/** How careful an action is: reading, an ordinary change, or one to ask about first. */
export function actionKind(route: Pick<OculusRoute, "method" | "path">): ToolKind {
  if (route.method === "GET") return "read";
  if (route.method === "DELETE") return "risky";
  // A dry run or a check changes nothing.
  if (
    !route.path.startsWith("/api/system/") &&
    /\/(?:plan|preview|check|matches|match|columns|names)$/.test(route.path)
  ) {
    return "change";
  }
  return ORDINARY.test(route.path) && !ASKS_FIRST.test(route.path) ? "change" : "risky";
}

// ---------------------------------------------------------------- finding

const WORDS = /[a-z0-9]+/g;
const wordsOf = (text: string): string[] =>
  // "loans" finds "loan", and the other way round.
  (text.toLowerCase().match(WORDS) ?? []).map((w) => (w.length > 3 ? w.replace(/s$/, "") : w));

export interface FoundAction {
  readonly action: string;
  readonly kind: ToolKind;
  readonly takesFile?: true;
  readonly about?: string;
  readonly body?: readonly string[];
}

/** The most actions one search answers. */
export const MAX_FOUND = 25;

/** The offered actions holding the words asked for, best first. */
export function findActions(
  routes: ReadonlyMap<string, OculusRoute>,
  list: Readonly<Record<string, StaffAction>>,
  words: string,
): { readonly actions: readonly FoundAction[]; readonly more: number } {
  const asked = [...new Set(wordsOf(words))];
  const scored: { score: number; key: string; route: OculusRoute }[] = [];
  for (const [key, route] of routes) {
    const inPath = new Set(wordsOf(key));
    const about = new Set(wordsOf(list[key]?.about ?? ""));
    let score = 0;
    for (const word of asked) score += inPath.has(word) ? 3 : about.has(word) ? 1 : 0;
    if (score > 0) scored.push({ score, key, route });
  }
  scored.sort((a, b) => b.score - a.score || a.key.length - b.key.length);
  return {
    actions: scored.slice(0, MAX_FOUND).map(({ key, route }) => {
      const known = list[key];
      return {
        action: key,
        kind: actionKind(route),
        ...(route.upload === undefined ? {} : { takesFile: true as const }),
        ...(known?.about === undefined ? {} : { about: known.about }),
        ...(known?.body === undefined ? {} : { body: known.body }),
      };
    }),
    more: Math.max(0, scored.length - MAX_FOUND),
  };
}

// ---------------------------------------------------------------- running

/** A call of one action, checked. */
export interface ActionCall {
  readonly route: OculusRoute;
  readonly params: Readonly<Record<string, string>>;
  readonly query: Readonly<Record<string, string>>;
  readonly headers: Readonly<Partial<Record<RequestHeaderName, string>>>;
  readonly body: unknown;
}

const refused = (code: string, message: string): ToolOutcome => ({
  ok: false,
  code,
  issues: [{ path: [], code, message }],
});

/** A path parameter: an ID, a key or a number, never a slash or a dot path. */
const PARAM = /^(?!\.{1,2}$)[A-Za-z0-9._~-]{1,200}$/;
const plain = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Reads a tool's input into a call, or says what is wrong with it. */
export function readCall(
  routes: ReadonlyMap<string, OculusRoute>,
  input: Readonly<Record<string, unknown>>,
): ActionCall | ToolOutcome {
  const route = typeof input.action === "string" ? routes.get(input.action.trim()) : undefined;
  if (route === undefined) {
    return refused(
      "unknown_action",
      'There is no such action, or a person does it in Oculus themselves. Give it exactly as find_actions does, such as "GET /api/loans/:id".',
    );
  }
  const given = input.params ?? {};
  const asked = input.query ?? {};
  if (!plain(given) || !plain(asked)) {
    return refused("invalid_call", "params and query are objects.");
  }
  const params: Record<string, string> = {};
  for (const name of [...route.path.matchAll(/:([A-Za-z]+)/g)].map((m) => m[1] ?? "")) {
    const value = Object.hasOwn(given, name) ? given[name] : undefined;
    const text = typeof value === "number" ? String(value) : value;
    if (typeof text !== "string" || !PARAM.test(text)) {
      return refused("invalid_call", `params.${name} is missing, or isn't an ID, key or number.`);
    }
    params[name] = text;
  }
  const query: Record<string, string> = {};
  for (const [name, value] of Object.entries(asked)) {
    if (!["string", "number", "boolean"].includes(typeof value) || String(value).length > 2_000) {
      return refused(
        "invalid_call",
        `query.${name.slice(0, 40)} is text, a number, or true/false.`,
      );
    }
    query[name] = String(value);
  }
  const headers: Partial<Record<RequestHeaderName, string>> = {};
  if (input.siteId !== undefined) {
    if (typeof input.siteId !== "string") return refused("invalid_call", "siteId is a site's ID.");
    headers["x-oculus-site"] = input.siteId;
  }
  if (input.version !== undefined) {
    const version = input.version;
    // Nothing saved there yet is version 0, which the routes ask for as "none".
    if (version === 0) headers["if-none-match"] = "*";
    else if (typeof version === "number" && Number.isSafeInteger(version) && version > 0) {
      headers["if-match"] = `"v${String(version)}"`;
    } else if (typeof version === "string" && /^t-[A-Za-z0-9_-]{32}$/.test(version)) {
      headers["if-match"] = `"${version}"`;
    } else {
      return refused("invalid_call", "version is the one last read, or 0 for nothing saved yet.");
    }
  }
  return { route, params, query, headers, body: input.body };
}

export const isCall = (value: ActionCall | ToolOutcome): value is ActionCall => "route" in value;

/** A file sent with a call: its bytes as they come. */
export interface CallFile {
  readonly chunks: AsyncIterable<Uint8Array>;
  readonly name?: string;
  readonly contentType: string;
  readonly declaredBytes: number | undefined;
}

/** The largest text file answered whole; anything else is opened in Oculus. */
const MAX_TEXT_FILE = 50_000;
const TEXT_TYPE = /^(?:text\/|application\/(?:json|xml|[a-z0-9.+-]+\+(?:xml|json)))/;
/** How long one action may take. */
const ACTION_MS = 100_000;

/** At most `max` bytes of `chunks`, then the refusal a too large upload gets. */
async function* capped(chunks: AsyncIterable<Uint8Array>, max: number): AsyncIterable<Uint8Array> {
  let seen = 0;
  for await (const chunk of chunks) {
    seen += chunk.byteLength;
    if (seen > max) throw new Refusal(413, "payload_too_large");
    yield chunk;
  }
}

/** What a refusal's code means to a person, for the few Claude can't act on. */
const MEANINGS: Readonly<Record<string, string>> = {
  reauthentication_required:
    "This step needs the person's password again, so they do it themselves in Oculus.",
  unauthenticated: "The person does this themselves in Oculus.",
  precondition_required:
    "Give version: the version number last read (read it first), or 0 if nothing is saved there yet.",
  not_found: "There is nothing there, or this person's Claude level doesn't reach it.",
};

/** Runs a call as Claude for the person, and answers what its handler did. */
export async function runCall(
  call: ActionCall,
  context: ServiceContext,
  where: { readonly host: string; readonly protocol: string },
  file?: CallFile,
): Promise<ToolOutcome> {
  const { route } = call;
  const limit = route.upload?.maxBytes;
  if ((limit !== undefined) !== (file !== undefined)) {
    return limit === undefined
      ? refused("no_file_here", "This action takes no file.")
      : refused("file_needed", "This action takes a file: use make_action_upload_address.");
  }
  let sent = false;
  const upload: OculusUpload | undefined =
    file === undefined || limit === undefined
      ? undefined
      : Object.freeze({
          contentType: file.contentType,
          declaredBytes: file.declaredBytes,
          chunks: () => {
            if (sent) throw new Error("a body is read once");
            sent = true;
            return capped(file.chunks, limit);
          },
        });
  if (limit !== undefined && (file?.declaredBytes ?? 0) > limit) {
    return refused("file_too_large", "The file is larger than this action takes.");
  }
  const request: OculusRequest = Object.freeze({
    method: route.method,
    path: route.path.replace(/:([A-Za-z]+)/g, (_, name: string) => call.params[name] ?? ""),
    params: Object.freeze({ ...call.params }),
    query: Object.freeze({ ...call.query }),
    body: call.body,
    ip: "127.0.0.1",
    host: where.host,
    protocol: where.protocol,
    headers: Object.freeze({
      ...call.headers,
      ...(file === undefined ? {} : { "content-type": file.contentType }),
      ...(file?.name === undefined ? {} : { "x-oculus-file-name": encodeURIComponent(file.name) }),
    }),
    cookies: Object.freeze({}),
    signal: AbortSignal.timeout(ACTION_MS),
    ...(upload === undefined ? {} : { upload }),
  });
  let status = 200;
  let etag: string | undefined;
  const reply: OculusReply = {
    status(code) {
      status = code;
      return reply;
    },
    header(name, value) {
      if (name.toLowerCase() === "etag") etag = value;
      return reply;
    },
    type: () => reply,
    setCookie: () => reply,
    clearCookie: () => reply,
  };
  // But for imports and templates (`passwordWaived`), no password was entered for this and it carries no system manager's
  // mark: a handler that looks for either refuses, and the person does it.
  const session = Object.freeze({
    sessionId: context.sessionId ?? "",
    userId: context.actor.slice("user:".length),
    organizationId: context.organizationId,
    systemAdmin: false,
    recentlyAuthenticated: passwordWaived(route),
  }) as unknown as FullSession;
  claudeSessions.add(session);
  claudeRequests.set(request, { context, session });
  let value: unknown;
  try {
    value = await route.handler(request, reply);
  } catch (error) {
    if (!(error instanceof Refusal) || error.statusCode >= 500) throw error;
    return refused(error.code, MEANINGS[error.code] ?? `Oculus refused it (${error.code}).`);
  } finally {
    claudeRequests.delete(request);
  }
  if (isFileReply(value)) {
    value.ended?.();
    const type = value.headers["content-type"] ?? "";
    if (value.body instanceof Uint8Array && TEXT_TYPE.test(type)) {
      if (value.body.byteLength <= MAX_TEXT_FILE) {
        return {
          ok: true,
          value: { type, text: Buffer.from(value.body).toString("utf8") },
        };
      }
    }
    return {
      ok: true,
      value: {
        type,
        file: "This is a file, which can't be sent here. The person opens it in Oculus, on the same screen.",
      },
    };
  }
  if (status >= 400) {
    const said = plain(value) ? value : {};
    const code = typeof said.error === "string" ? said.error : "refused";
    return {
      ok: false,
      code,
      issues: Array.isArray(said.issues)
        ? (said.issues as unknown[]).slice(0, 20)
        : [{ path: [], code, message: MEANINGS[code] ?? `Oculus refused it (${code}).` }],
    };
  }
  const tag = /^"(?:v(\d+)|(t-[A-Za-z0-9_-]{32}))"$/.exec(etag ?? "");
  const version = tag?.[1] === undefined ? tag?.[2] : Number(tag[1]);
  return {
    ok: true,
    value: {
      ...(version === undefined ? {} : { version }),
      result: value ?? null,
    },
  };
}
