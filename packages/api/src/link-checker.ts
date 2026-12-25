/**
 * The weekly check for broken links (T-209c, D-1101), a little at a time in
 * the background job: a batch of published pages read for their links, then a
 * few web addresses asked, one after another with a pause between, so it is
 * light on shared hosting and on the sites asked. Loaded only when it runs.
 *
 * Every address, and every step of a redirect, goes through the guarded
 * fetch (`publicAnswer`): never a private or internal address. One that is
 * refused there reads as no answer, exactly as a name that doesn't exist, so
 * the list tells nobody what is inside the server's network.
 *
 * An answer counts against a link only when it says the page isn't there
 * (404, 410), the site is failing (5xx), or nothing answers. A site that
 * refuses a program (401, 403, 429 and the like) is there, so its link is
 * taken as working. When this server itself seems to have no way out, nothing
 * is counted.
 */
import type { Database } from "@oculus/db";
import {
  claimDueLinks,
  recordLinkAnswer,
  sweepSiteLinks,
  type DueLink,
  type LinkProblem,
} from "@oculus/db/link-checks";
import { publicAnswer, type PublicAnswer } from "./public-fetch.js";

/** Addresses asked in one run. */
export const LINKS_A_RUN = 10;
/** The wait between two addresses. */
export const LINK_PAUSE_MS = 1_000;
/** How long one address has to answer. */
export const LINK_TIMEOUT_MS = 10_000;
/** The longest a run goes on starting new ones. */
export const LINK_RUN_MS = 25_000;
/** Batches of pages read in one run. */
export const LINK_SWEEPS_A_RUN = 5;
const MAX_REDIRECTS = 5;

/** What is wrong with a link, `ok`, or `unknown` when this server couldn't tell. */
export type LinkAnswer = "ok" | "unknown" | LinkProblem;
export type Ask = (address: string, signal: AbortSignal) => Promise<PublicAnswer>;

/** This server's own trouble, not the address's: no network, or a name server that didn't answer. */
const OWN_TROUBLE = new Set(["EAI_AGAIN", "ENETUNREACH", "ENETDOWN", "EMFILE", "ENFILE", "ENOMEM"]);
/** A certificate a visitor's browser warns of too. */
const BAD_CERTIFICATE = new Set(["CERT_HAS_EXPIRED", "ERR_TLS_CERT_ALTNAME_INVALID"]);
/** One a browser may well accept: it has more certificates to go by than this server. */
const UNSURE_CERTIFICATE = new Set([
  "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
  "UNABLE_TO_GET_ISSUER_CERT",
  "UNABLE_TO_GET_ISSUER_CERT_LOCALLY",
  "SELF_SIGNED_CERT_IN_CHAIN",
  "DEPTH_ZERO_SELF_SIGNED_CERT",
]);

/** Asks one address, following its redirects. */
export async function askLink(
  address: string,
  ask: Ask = publicAnswer,
  /** Ends it early, when the server is closing: then nothing is known of the link. */
  stopping?: AbortSignal,
  timeoutMs = LINK_TIMEOUT_MS,
): Promise<LinkAnswer> {
  const late = AbortSignal.timeout(timeoutMs);
  const signal = stopping === undefined ? late : AbortSignal.any([late, stopping]);
  let at = address;
  try {
    for (let step = 0; step <= MAX_REDIRECTS; step += 1) {
      // A port of its own is left alone: asking it would be knocking on a server's other doors.
      if (new URL(at).port !== "") return "ok";
      const { status, location } = await ask(at, signal);
      if (status >= 300 && status < 400 && location !== undefined) {
        at = new URL(location, at).href;
        continue;
      }
      if (status === 404 || status === 410) return "not_found";
      return status >= 500 && status < 600 ? "server_error" : "ok";
    }
    return "redirects";
  } catch (error) {
    if (stopping?.aborted === true) return "unknown";
    const code = (error as { code?: unknown } | null)?.code;
    if (typeof code === "string") {
      if (OWN_TROUBLE.has(code)) return "unknown";
      if (BAD_CERTIFICATE.has(code)) return "certificate";
      if (UNSURE_CERTIFICATE.has(code)) return "ok";
    }
    return "no_answer";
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

/** One run: some pages read, then some addresses asked. Says how many of each. */
export async function checkSomeLinks(options: {
  readonly db: Database;
  readonly signal: AbortSignal;
  readonly ask?: Ask;
  readonly pauseMs?: number;
  readonly limit?: number;
}): Promise<{ readonly read: number; readonly asked: number }> {
  const { db, signal } = options;
  let read = 0;
  while (read < LINK_SWEEPS_A_RUN && !signal.aborted && (await sweepSiteLinks(db))) read += 1;
  const started = Date.now();
  const answers: { readonly link: DueLink; readonly answer: LinkAnswer }[] = [];
  // Claimed one by one, so a run that is stopped leaves the rest for the next.
  for (let i = 0; i < (options.limit ?? LINKS_A_RUN); i += 1) {
    if (signal.aborted || Date.now() - started > LINK_RUN_MS) break;
    const [link] = await claimDueLinks(db, 1);
    if (link === undefined) break;
    if (i > 0) await pause(options.pauseMs ?? LINK_PAUSE_MS, signal);
    answers.push({ link, answer: await askLink(link.url, options.ask, signal) });
  }
  // Several different sites and not one answers: that is this server's own way out.
  const hosts = new Set(answers.map(({ link }) => new URL(link.url).host));
  const cutOff = hosts.size >= 3 && answers.every(({ answer }) => answer === "no_answer");
  for (const { link, answer } of answers) {
    await recordLinkAnswer(db, link, cutOff ? "unknown" : answer);
  }
  return { read, asked: answers.length };
}
