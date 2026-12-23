/**
 * The one other host the admin's pages may show pictures from (S-493b,
 * D-640): the map tile provider's in the System settings (D-179), for the
 * map a record's position is picked on. Read each time a page of the admin
 * is sent, so a changed provider holds from the next load; asked for once
 * at a time however many pages are waiting, and given up on after
 * `MAP_ORIGIN_TIME_LIMIT_MS`, so a busy database never holds the admin's
 * page back: it opens without the map's pictures.
 */
import { DEFAULT_MAP_TILES, tileOrigin, validateMapTiles } from "@oculus/core";
import { readPublicMapTiles, type Database } from "@oculus/db";

export const MAP_ORIGIN_TIME_LIMIT_MS = 1000;

/** The provider's origin, or undefined: no maps, a stored provider core refuses, or no answer. */
export function mapTileOriginReader(
  db: Database,
  timeLimitMs = MAP_ORIGIN_TIME_LIMIT_MS,
): () => Promise<string | undefined> {
  const read = async (): Promise<string | undefined> => {
    const stored = await readPublicMapTiles(db, { timeLimitMs });
    if (!stored.set) return tileOrigin(DEFAULT_MAP_TILES);
    const checked = validateMapTiles(stored.tiles);
    return checked.ok && checked.value !== null ? tileOrigin(checked.value) : undefined;
  };
  let reading: Promise<string | undefined> | undefined;
  return () => {
    reading ??= read()
      .catch(() => undefined)
      .finally(() => {
        reading = undefined;
      });
    const answer = reading;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        resolve(undefined);
      }, timeLimitMs);
      void answer.then((origin) => {
        clearTimeout(timer);
        resolve(origin);
      });
    });
  };
}
