/**
 * One import of a kind at a time for an organization, across every server
 * using the database (S-602). Each import looks for what is here already
 * and makes the rest, so two at once could make a title or a record twice.
 *
 * An advisory lock held by a transaction that does nothing else, for as long
 * as the import runs: it goes by itself when the server stops, and works
 * through a connection pooler. It takes one connection of the pool. The
 * transaction is spoken to every minute, so the server's limit on idle ones
 * never ends it; if the connection is lost all the same, `lost` says so and
 * the import stops, since another server could then start one.
 */
import { sql, type Database } from "@oculus/db";

export type ImportKind = "omeka" | "newspaper";

export interface ImportHold {
  /** Aborted when the lock went before it was released. */
  readonly lost: AbortSignal;
  /** Lets the next import run. Never throws. */
  release(): Promise<void>;
}

/** Takes the lock, or answers undefined when an import of the kind holds it. */
export type HoldImport = (
  organizationId: string,
  kind: ImportKind,
) => Promise<ImportHold | undefined>;

/** The lock's own space of keys (S-602). */
const LOCK_SPACE = 602;
export const IMPORT_LOCK_PING_MS = 60_000;

export function importLock(db: Database, pingMs: number = IMPORT_LOCK_PING_MS): HoldImport {
  return (organizationId, kind) =>
    new Promise((resolve, reject) => {
      const lost = new AbortController();
      let end: () => void = () => undefined;
      const released = new Promise<"released">((done) => {
        end = () => {
          done("released");
        };
      });
      const held = db.transaction(async (tx) => {
        const [row] = await tx.rows<{ ok: boolean }>(sql`
          SELECT pg_try_advisory_xact_lock(${LOCK_SPACE}::integer,
                   hashtext(${kind}::text || ' ' || ${organizationId}::text)) AS ok`);
        if (row?.ok !== true) {
          resolve(undefined);
          return;
        }
        resolve({
          lost: lost.signal,
          release: async () => {
            end();
            await held.catch(() => undefined);
          },
        });
        for (;;) {
          let timer: NodeJS.Timeout | undefined;
          const next = await Promise.race([
            released,
            new Promise<"ping">((done) => {
              timer = setTimeout(() => {
                done("ping");
              }, pingMs);
              timer.unref();
            }),
          ]);
          clearTimeout(timer);
          if (next === "released") return;
          await tx.rows(sql`SELECT 1 AS here`);
        }
      });
      held.catch((error: unknown) => {
        // Before it was taken: the caller hears of it. After: the import stops.
        lost.abort();
        reject(error instanceof Error ? error : new Error("The import lock failed."));
      });
    });
}
