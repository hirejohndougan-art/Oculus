/**
 * Counted pages' messages kept by index.php (S-1428, D-1172), read by the
 * background job. The front writes each unread to `~/.oculus-kept-hits`; here
 * each is asked what the route asks (`POST /site/insights/hit`): that the site
 * still counts, the visitor's answer to its notice, the page's signature, the
 * visitor's signed ID, and how many one address sent. A new visitor's message
 * never comes this way, since only Oculus gives them their cookie. Loaded only
 * by that job.
 */
import { rmSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { isOrganizationId, isSiteId } from "@oculus/core";
import type { Database } from "@oculus/db";
import { addInsights, readInsightSettings, type InsightSettings } from "@oculus/db/insights";
import { readHit } from "./public-insights.js";
import { takeNotes } from "./saved-visits.js";

/** The file index.php writes (`oculusKeepHit`), in the account's own folder; its key is beside it. */
export function keptHitsFile(env: Readonly<Record<string, string | undefined>>): string {
  const home = env.HOME?.trim() ?? "";
  return join(home.startsWith("/") ? home : homedir(), ".oculus-kept-hits");
}

/** As the route: at most this many of one address's for a site in ten minutes. */
const MOST_FROM_ONE = 300;
const WINDOW_SECONDS = 600;
/** The front keeps none once the job hasn't come for two hours; a day allows for a job long at work. */
const OLDEST_SECONDS = 24 * 60 * 60;

const text = (value: unknown): string => (typeof value === "string" ? value : "");

/** Counts what was kept so far and returns how many messages it believed. */
export async function countKeptHits(
  file: string,
  db: Database,
  key: Uint8Array,
  now: () => number = Date.now,
): Promise<number> {
  const notes = takeNotes(file);
  // What the addresses were hashed under goes with them.
  rmSync(`${file}.key`, { force: true });
  const settings = new Map<string, InsightSettings>();
  const sent = new Map<string, number>();
  let counted = 0;
  for (const line of notes.split("\n")) {
    if (line === "") continue;
    let note: Record<string, unknown> | null;
    try {
      note = JSON.parse(line) as typeof note;
    } catch {
      continue;
    }
    if (typeof note !== "object" || note === null) continue;
    const { t, organizationId, siteId, choice } = note;
    if (!isOrganizationId(organizationId) || !isSiteId(siteId)) continue;
    const age = typeof t === "number" && Number.isInteger(t) ? now() / 1000 - t : NaN;
    if (!(age >= -60 && age <= OLDEST_SECONDS)) continue;
    const site = `${organizationId} ${siteId}`;
    let on = settings.get(site);
    if (on === undefined) {
      on = await readInsightSettings(db, organizationId, siteId);
      settings.set(site, on);
    }
    const ask = on.notice === "ask";
    if (!on.counting || choice === "essential" || (ask && choice !== "all")) continue;
    const window = `${site} ${text(note.from)} ${String(Math.floor(Number(t) / WINDOW_SECONDS))}`;
    const before = sent.get(window) ?? 0;
    if (before >= MOST_FROM_ONE) continue;
    sent.set(window, before + 1);
    const { visit } = await readHit({
      body: note.body,
      key,
      site: { organizationId, siteId },
      ownHost: text(note.host),
      insights: { counting: true, heatmaps: on.heatmaps, ask, words: null, google: [] },
      cookie: text(note.visitor),
      now: Number(t) * 1000,
      mayBeNew: () => Promise.resolve(false),
    });
    if (visit === undefined) continue;
    await addInsights(db, visit);
    counted += 1;
  }
  return counted;
}
