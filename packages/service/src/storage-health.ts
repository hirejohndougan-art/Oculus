/**
 * The storage health screen (S-595, D-782): the counts over every stored
 * file and the files behind each, for the organization's system managers
 * (they name files on every site, as the Fixity report does). Loaded on
 * first use. STAFF ONLY.
 */
import { issue, type OrganizationId } from "@oculus/core";
import type { Database, Queryable } from "@oculus/db";
import {
  HEALTH_PAGE,
  isHealthList,
  readOffsiteSettings,
  readOffsiteState,
  storageHealth,
  storageHealthFiles,
  sweepFixityDue,
  type HealthFile,
  type StorageHealth,
} from "@oculus/db/on-demand";
import { NOT_PERMITTED_MESSAGE, readAccess } from "./access.js";
import type { Runner } from "./admin.js";
import type { ServiceResult } from "./service.js";

export interface StorageHealthReport extends StorageHealth {
  readonly offsite: { readonly enabled: boolean; readonly problem: string | null };
}

export interface HealthFilesPage {
  readonly files: readonly HealthFile[];
  /** What `after` takes for the next page, or null at the end. */
  readonly next: string | null;
}

export interface StorageHealthOperations {
  /** The counts. `second`: a second storage location is set on this server. */
  storageHealth(context: unknown, second: boolean): Promise<ServiceResult<StorageHealthReport>>;
  /** The files behind one count, a page at a time. */
  storageHealthFiles(
    context: unknown,
    second: boolean,
    input: { readonly list: unknown; readonly after?: unknown },
  ): Promise<ServiceResult<HealthFilesPage>>;
}

export function storageHealthOperations(db: Database, run: Runner): StorageHealthOperations {
  const managed = <T>(
    operation: string,
    context: unknown,
    work: (tx: Queryable, organizationId: OrganizationId) => Promise<ServiceResult<T>>,
  ) =>
    run(operation, context, async (tx, who): Promise<ServiceResult<T>> => {
      const access = await readAccess(tx, who.organizationId, who.actor);
      if (!access.ok) return access;
      if (!access.value.systemManager) {
        return { ok: false, issues: [issue([], "not_permitted", NOT_PERMITTED_MESSAGE)] };
      }
      return work(tx, who.organizationId);
    });
  return {
    async storageHealth(context, second) {
      const may = await managed("storageHealth", context, () =>
        Promise.resolve({ ok: true as const, value: null }),
      );
      if (!may.ok) return may;
      // Files attached and removed since the last run, so the numbers are of now.
      await sweepFixityDue(db, { budgetMs: 1_000 });
      return managed("storageHealth", context, async (tx, organizationId) => {
        const { enabled } = await readOffsiteSettings(tx, organizationId);
        const { problem } = await readOffsiteState(tx, organizationId);
        return {
          ok: true,
          value: Object.freeze({
            ...(await storageHealth(tx, organizationId, second)),
            offsite: Object.freeze({ enabled, problem }),
          }),
        };
      });
    },

    async storageHealthFiles(context, second, input) {
      return managed("storageHealthFiles", context, async (tx, organizationId) => {
        const { list, after } = input;
        if (!isHealthList(list)) {
          return {
            ok: false,
            issues: [issue(["list"], "invalid", "That isn't one of the lists.")],
          };
        }
        if (after !== undefined && !(typeof after === "string" && /^[0-9a-f]{64}$/.test(after))) {
          return {
            ok: false,
            issues: [issue(["after"], "invalid", "That isn't a page of this list.")],
          };
        }
        const found = await storageHealthFiles(tx, organizationId, second, list, after);
        const files = found.slice(0, HEALTH_PAGE);
        return {
          ok: true,
          value: Object.freeze({
            files: Object.freeze(files),
            next: found.length > HEALTH_PAGE ? (files.at(-1)?.sha256 ?? null) : null,
          }),
        };
      });
    },
  };
}
