/**
 * PastPerfect imports (S-554, D-720): who may run one, and the log of what
 * each made, by which it goes on after a pause and is undone.
 *
 * An import brings in donors' contact details, gifts and valuations, and
 * makes storage places, membership levels and a kind of ID number, so only a
 * **system manager** may run one, or see or undo one. The things themselves
 * are made by the ordinary operations (the API calls them), each with its
 * own checks: the log gives no right by itself.
 *
 * STAFF ONLY.
 */
import { isRecordId, issue, type RecordId, type SiteId, type UserId } from "@oculus/core";
import {
  agentsNamed,
  insertPastPerfectImport,
  insertPastPerfectStep,
  listPastPerfectImports,
  markPastPerfectUndone,
  pastPerfectSiteName,
  readPastPerfectImport,
  readPastPerfectSteps,
  setPastPerfectStepUndone,
  type AgentMatch,
  type PastPerfectStep,
  type StoredPastPerfectImport,
} from "@oculus/db/on-demand";
import { organizationDay } from "@oculus/db";
import { notPermitted, readAccess } from "./access.js";
import { own } from "./admin.js";
import type { SiteRunner } from "./authorities.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

export type { AgentMatch, PastPerfectStep };

export interface PastPerfectImportView extends Omit<StoredPastPerfectImport, "madeBy"> {
  /** Whether the person asking started it. */
  readonly mine: boolean;
}

export interface PastPerfectOperations {
  /** The working site's imports, newest first, and the organization's day today. */
  listPastPerfectImports(context: unknown): Promise<
    ServiceResult<{
      readonly imports: readonly PastPerfectImportView[];
      readonly today: string;
      /** The working site's name, for a template that asks for the repository. */
      readonly siteName: string;
    }>
  >;
  /** Begins an import of the files with this SHA-256, or goes on with it; its steps so far. */
  openPastPerfectImport(
    context: unknown,
    id: unknown,
    sha256: unknown,
  ): Promise<ServiceResult<readonly PastPerfectStep[]>>;
  /** Notes one thing made or matched. */
  notePastPerfectStep(
    context: unknown,
    id: unknown,
    step: Omit<PastPerfectStep, "undone">,
  ): Promise<ServiceResult<null>>;
  /** Begins an undo, or goes on with it: nothing more comes in under the import; its steps. */
  openPastPerfectUndo(
    context: unknown,
    id: unknown,
  ): Promise<ServiceResult<readonly PastPerfectStep[]>>;
  notePastPerfectUndone(
    context: unknown,
    id: unknown,
    key: string,
    undone: "undone" | "left",
  ): Promise<ServiceResult<null>>;
  /** Agents already here with one of these names or emails (`nameKey`). */
  pastPerfectAgents(
    context: unknown,
    names: readonly string[],
    emails: readonly string[],
  ): Promise<ServiceResult<readonly AgentMatch[]>>;
}

function refusal(path: (string | number)[], code: string, message: string): ServiceRefusal {
  return { ok: false, issues: [issue(path, code, message)] };
}
const NO_IMPORT = (): ServiceRefusal =>
  refusal(["id"], "unknown_import", "There is no such import on this site.");

type Who = Parameters<Parameters<SiteRunner>[2]>[1];
type Tx = Parameters<Parameters<SiteRunner>[2]>[0];

async function manager(
  tx: Tx,
  who: Who,
): Promise<{ readonly ok: true; readonly user: UserId; readonly site: SiteId } | ServiceRefusal> {
  const access = await readAccess(tx, who.organizationId, who.actor);
  if (!access.ok) return access;
  if (!access.value.systemManager) return notPermitted();
  if (who.siteId === null) {
    return refusal(["context", "siteId"], "site_required", "Choose a site to work in first.");
  }
  return { ok: true, user: access.userId, site: who.siteId };
}

export function pastPerfectOperations(run: SiteRunner): PastPerfectOperations {
  /** The import by its ID on the working site, for a system manager. */
  async function known(tx: Tx, who: Who, id: unknown) {
    const me = await manager(tx, who);
    if (!me.ok) return me;
    if (!isRecordId(id)) return NO_IMPORT();
    const at = { organizationId: who.organizationId, siteId: me.site };
    const found = await readPastPerfectImport(tx, at, id);
    return found === undefined ? NO_IMPORT() : { ok: true as const, at, id, found };
  }

  return {
    async listPastPerfectImports(context) {
      return run("listPastPerfectImports", context, async (tx, who) => {
        const me = await manager(tx, who);
        if (!me.ok) return me;
        const at = { organizationId: who.organizationId, siteId: me.site };
        const list = await listPastPerfectImports(tx, at);
        const today = await organizationDay(tx, who.organizationId);
        if (today === undefined) throw new Error("The organization's day can't be read.");
        return {
          ok: true,
          value: Object.freeze({
            imports: Object.freeze(
              list.map(({ madeBy, ...rest }) =>
                Object.freeze({ ...rest, mine: madeBy === me.user }),
              ),
            ),
            today,
            siteName: await pastPerfectSiteName(tx, at),
          }),
        };
      });
    },

    async openPastPerfectImport(context, id, sha256) {
      return run("openPastPerfectImport", context, async (tx, who) => {
        const me = await manager(tx, who);
        if (!me.ok) return me;
        if (!isRecordId(id) || typeof sha256 !== "string" || !/^[0-9a-f]{64}$/.test(sha256)) {
          return refusal([], "invalid_request", "An import is named by an ID and its files' hash.");
        }
        const at = { organizationId: who.organizationId, siteId: me.site };
        await insertPastPerfectImport(tx, at, { id, sha256, madeBy: me.user });
        const found = await readPastPerfectImport(tx, at, id);
        if (found === undefined) return NO_IMPORT();
        if (found.sha256 !== sha256) {
          return refusal(
            ["files"],
            "other_files",
            "These aren't the files this import was started with. Choose the same files again.",
          );
        }
        if (found.undoneAt !== null) {
          return refusal(
            ["id"],
            "import_undone",
            "This import was undone. Start again to bring the files in.",
          );
        }
        return { ok: true, value: await readPastPerfectSteps(tx, who.organizationId, id) };
      });
    },

    async notePastPerfectStep(context, id, step) {
      return run("notePastPerfectStep", context, async (tx, who): Promise<ServiceResult<null>> => {
        const it = await known(tx, who, id);
        if (!it.ok) return it;
        const target = own(step, "targetId");
        if (target !== null && !isRecordId(target)) {
          return refusal(["targetId"], "invalid_id", "An ID is a lowercase version 4 UUID.");
        }
        await insertPastPerfectStep(tx, who.organizationId, it.id, {
          key: step.key,
          thing: step.thing,
          targetId: target as RecordId | null,
          made: step.made,
        });
        return { ok: true, value: null };
      });
    },

    async openPastPerfectUndo(context, id) {
      return run("openPastPerfectUndo", context, async (tx, who) => {
        const it = await known(tx, who, id);
        if (!it.ok) return it;
        await markPastPerfectUndone(tx, it.at, it.id);
        return { ok: true, value: await readPastPerfectSteps(tx, who.organizationId, it.id) };
      });
    },

    async notePastPerfectUndone(context, id, key, undone) {
      return run(
        "notePastPerfectUndone",
        context,
        async (tx, who): Promise<ServiceResult<null>> => {
          const it = await known(tx, who, id);
          if (!it.ok) return it;
          await setPastPerfectStepUndone(tx, who.organizationId, it.id, key, undone);
          return { ok: true, value: null };
        },
      );
    },

    async pastPerfectAgents(context, names, emails) {
      return run("pastPerfectAgents", context, async (tx, who) => {
        const me = await manager(tx, who);
        if (!me.ok) return me;
        return { ok: true, value: await agentsNamed(tx, who.organizationId, names, emails) };
      });
    },
  };
}
