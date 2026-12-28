/**
 * Collecting partners' records by OAI-PMH (T-216, D-1470), a few pages at a
 * time in the background job, one partner a run, with a pause between
 * requests. Loaded only when it runs; with nothing due it is one short query.
 *
 * Only a partner a site's manager turned on is ever asked, and only through
 * the guarded fetch (`publicFetch`): https, no redirect followed, never a
 * private or internal address. What a partner sends is read as text, capped,
 * and kept apart from the site's records (partner-collections.ts in core and
 * db). A pass that isn't finished goes on at the next run from where it was.
 */
import type { Database } from "@oculus/db";
import {
  claimDuePartner,
  keepPartnerPage,
  leavePartner,
  partnerFailed,
  partnerTooLarge,
  startPartnerRun,
  type DuePartner,
  type PartnerProblem,
} from "@oculus/db/partner-collections";
import { MAX_PARTNER_RECORDS, readOaiReply, type OaiReply } from "@oculus/core/partner-collections";
import { publicFetch } from "./public-fetch.js";

/** Requests in one run, the partner's description of itself included. */
export const PARTNER_REQUESTS_A_RUN = 6;
/** The wait between two requests. */
export const PARTNER_PAUSE_MS = 1_000;
/** How long one request has. */
export const PARTNER_TIMEOUT_MS = 20_000;
/** The longest a run goes on starting new ones. */
export const PARTNER_RUN_MS = 25_000;
/** The largest reply read. */
export const MAX_PARTNER_REPLY_BYTES = 8 * 1024 * 1024;
/** The longest a partner that says it is busy is left alone, and the shortest. */
const WAIT_SECONDS = { least: 60, most: 86_400 } as const;

type Asked =
  | { readonly ok: true; readonly reply: OaiReply }
  | { readonly ok: false; readonly problem: PartnerProblem; readonly waitSeconds?: number }
  /** The server is closing: nothing is known of the partner. */
  | { readonly ok: false; readonly problem: "stopped" };

/** How long the partner asks to be left alone, in seconds (a number or a date). */
export function waitAsked(header: string | null, now = Date.now()): number {
  const seconds = /^\d{1,9}$/.test(header ?? "")
    ? Number(header)
    : (Date.parse(header ?? "") - now) / 1000;
  return Number.isFinite(seconds)
    ? Math.min(WAIT_SECONDS.most, Math.max(WAIT_SECONDS.least, Math.ceil(seconds)))
    : 3600;
}

/** A reply's body, or undefined once it is larger than a reply should be. */
async function bodyOf(response: Response): Promise<Uint8Array | undefined> {
  if (response.body === null) return new Uint8Array();
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const part of response.body as AsyncIterable<Uint8Array>) {
    size += part.byteLength;
    if (size > MAX_PARTNER_REPLY_BYTES) return undefined;
    parts.push(part);
  }
  return Buffer.concat(parts);
}

async function ask(
  due: DuePartner,
  query: Readonly<Record<string, string>>,
  fetcher: typeof fetch,
  stopping: AbortSignal,
  timeoutMs: number,
): Promise<Asked> {
  const url = new URL(due.baseUrl);
  for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value);
  try {
    const response = await fetcher(url.href, {
      headers: { accept: "text/xml, application/xml", "user-agent": "Oculus partner collections" },
      signal: AbortSignal.any([stopping, AbortSignal.timeout(timeoutMs)]),
      redirect: "error",
    });
    const { status } = response;
    if (status !== 200) {
      await response.body?.cancel().catch(() => undefined);
      if (status === 503 || status === 429) {
        const waitSeconds = waitAsked(response.headers.get("retry-after"));
        return { ok: false, problem: "busy", waitSeconds };
      }
      if (status === 404 || status === 410) return { ok: false, problem: "not_found" };
      return { ok: false, problem: status >= 500 ? "server_error" : "refused" };
    }
    const body = await bodyOf(response);
    if (body === undefined) return { ok: false, problem: "not_oai" };
    return { ok: true, reply: readOaiReply(body, [due.homeUrl, due.baseUrl]) };
  } catch {
    // A refused address reads as no answer too, so nobody learns what is inside this network.
    return { ok: false, problem: stopping.aborted ? "stopped" : "no_answer" };
  }
}

const pause = (ms: number, signal: AbortSignal): Promise<void> =>
  new Promise((resolve) => {
    if (signal.aborted) {
      resolve();
      return;
    }
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener("abort", done);
  });

/** One run: some pages of the partner that has waited longest. Says how many requests were made. */
export async function collectFromPartners(options: {
  readonly db: Database;
  readonly signal: AbortSignal;
  readonly fetcher?: typeof fetch;
  readonly pauseMs?: number;
  readonly timeoutMs?: number;
}): Promise<{ readonly asked: number }> {
  const { db, signal } = options;
  if (signal.aborted) return { asked: 0 };
  const due = await claimDuePartner(db);
  if (due === undefined) return { asked: 0 };
  const started = Date.now();
  let asked = 0;
  const next = async (query: Readonly<Record<string, string>>): Promise<Asked> => {
    if (asked > 0) await pause(options.pauseMs ?? PARTNER_PAUSE_MS, signal);
    asked += 1;
    return ask(
      due,
      query,
      options.fetcher ?? publicFetch,
      signal,
      options.timeoutMs ?? PARTNER_TIMEOUT_MS,
    );
  };
  /** Puts the partner down after a reply that is no use. */
  const giveUp = async (answer: Asked, again = false): Promise<{ readonly asked: number }> => {
    if (answer.ok) {
      const refused = answer.reply.kind === "error";
      await partnerFailed(db, due, refused ? "refused" : "not_oai", { again });
    } else if (answer.problem === "stopped") {
      await leavePartner(db, due);
    } else {
      const { problem, waitSeconds } = answer;
      await partnerFailed(db, due, problem, waitSeconds === undefined ? {} : { waitSeconds });
    }
    return { asked };
  };

  let run = due.run;
  let from: string | null = null;
  // One whose first page never came begins again, with what to ask for worked out afresh.
  if (run === null || run.token === null) {
    const answer = await next({ verb: "Identify" });
    if (!answer.ok || answer.reply.kind !== "identify") return giveUp(answer);
    const { remembersDeleted, seconds } = answer.reply;
    // One that forgets what it removed is asked for everything each time, to see what is gone.
    const full = due.collectedUntil === null || due.wholeDue || !remembersDeleted;
    if (!full && due.collectedUntil !== null) {
      from = seconds ? due.collectedUntil : due.collectedUntil.slice(0, 10);
    }
    const id = await startPartnerRun(db, due, full);
    if (id === undefined) return { asked };
    run = { id, full, token: null };
  }

  let { token } = run;
  while (asked < PARTNER_REQUESTS_A_RUN && Date.now() - started < PARTNER_RUN_MS) {
    const answer = await next(
      token === null
        ? {
            verb: "ListRecords",
            metadataPrefix: "oai_dc",
            ...(due.set === null ? {} : { set: due.set }),
            ...(from === null ? {} : { from }),
          }
        : { verb: "ListRecords", resumptionToken: token },
    );
    if (!answer.ok) return giveUp(answer);
    let { reply } = answer;
    if (reply.kind === "error" && reply.code === "noRecordsMatch" && token === null) {
      // Nothing (new) there: a page with nothing on it, and the last.
      reply = { kind: "records", records: [], deleted: [] };
    }
    // An old token is no longer good: the pass begins again.
    if (reply.kind !== "records") return giveUp(answer, true);
    if (reply.token !== undefined && reply.token === token) {
      await partnerFailed(db, due, "not_oai", { again: true });
      return { asked };
    }
    if ((reply.size ?? 0) > MAX_PARTNER_RECORDS) {
      await partnerTooLarge(db, due);
      return { asked };
    }
    const kept = await keepPartnerPage(db, due, run, reply);
    if (kept !== "more") return { asked };
    token = reply.token ?? null;
  }
  await leavePartner(db, due);
  return { asked };
}
