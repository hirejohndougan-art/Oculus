/**
 * `SlowReads` between processes (S-1469): on a host that runs Oculus once for
 * each request, what a harvest's request learned of slow records is read from
 * the database before the next one, and what changed is written back. A
 * failure to do either costs the harvest nothing but the memory of it.
 */
import type { Queryable } from "@oculus/db";
import { readSlowRecords, writeSlowRecords } from "@oculus/db/on-demand";
import { SLOW_READ_MEMORY_MS, type SlowReads } from "./public-api.js";
import type { PublicSite } from "./public-sites.js";

/** Reads what is kept of the site's records into `slow`. */
export async function loadSlowReads(
  db: Queryable,
  slow: SlowReads,
  site: PublicSite,
): Promise<void> {
  slow.restore(site, await readSlowRecords(db, site.organizationId, site.siteId));
}

/** Writes what changed of the site's records since they were read. */
export async function saveSlowReads(
  db: Queryable,
  slow: SlowReads,
  site: PublicSite,
): Promise<void> {
  const { records, gone, now } = slow.changes(site);
  if (records.length === 0 && gone.length === 0) return;
  await writeSlowRecords(
    db,
    site.organizationId,
    site.siteId,
    records,
    gone,
    now,
    SLOW_READ_MEMORY_MS,
  );
}
