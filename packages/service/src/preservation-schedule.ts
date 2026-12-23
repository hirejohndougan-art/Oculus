/**
 * The preservation settings page's schedule (S-597, D-784): how often every
 * stored file is checked again and how hard the background job works on
 * files still to do and on copies elsewhere, for system managers. One for
 * the install, whose job every organization shares. Loaded on first use.
 */
import { issue } from "@oculus/core";
import type { Queryable } from "@oculus/db";
import {
  MAX_FIXITY_DAYS,
  MIN_FIXITY_DAYS,
  isPace,
  readPreservationSchedule,
  writePreservationSchedule,
  type PreservationSchedule,
} from "@oculus/db/on-demand";
import { NOT_PERMITTED_MESSAGE, readAccess } from "./access.js";
import type { Runner } from "./admin.js";
import type { ServiceResult } from "./service.js";

export interface PreservationScheduleOperations {
  preservationSchedule(context: unknown): Promise<ServiceResult<PreservationSchedule>>;
  /** Saves it when `version` is the one saved now. System managers only. */
  savePreservationSchedule(
    context: unknown,
    input: {
      readonly fixityDays: unknown;
      readonly backfillPace: unknown;
      readonly copyPace: unknown;
      readonly version: unknown;
    },
  ): Promise<ServiceResult<PreservationSchedule>>;
}

export function preservationScheduleOperations(run: Runner): PreservationScheduleOperations {
  const managed = <T>(
    operation: string,
    context: unknown,
    work: (tx: Queryable, actor: string) => Promise<ServiceResult<T>>,
  ) =>
    run(operation, context, async (tx, who): Promise<ServiceResult<T>> => {
      const access = await readAccess(tx, who.organizationId, who.actor);
      if (!access.ok) return access;
      if (!access.value.systemManager) {
        return { ok: false, issues: [issue([], "not_permitted", NOT_PERMITTED_MESSAGE)] };
      }
      return work(tx, who.actor);
    });
  return {
    preservationSchedule(context) {
      return managed("preservationSchedule", context, async (tx) => ({
        ok: true,
        value: await readPreservationSchedule(tx),
      }));
    },

    savePreservationSchedule(context, input) {
      return managed("savePreservationSchedule", context, async (tx, actor) => {
        const { fixityDays, backfillPace, copyPace, version } = input;
        const issues: ReturnType<typeof issue>[] = [];
        if (
          typeof fixityDays !== "number" ||
          !Number.isInteger(fixityDays) ||
          fixityDays < MIN_FIXITY_DAYS ||
          fixityDays > MAX_FIXITY_DAYS
        ) {
          issues.push(
            issue(
              ["fixityDays"],
              "invalid",
              `The days are a whole number from ${String(MIN_FIXITY_DAYS)} to ${String(MAX_FIXITY_DAYS)}.`,
            ),
          );
        }
        for (const [name, pace] of [
          ["backfillPace", backfillPace],
          ["copyPace", copyPace],
        ] as const) {
          if (!isPace(pace)) {
            issues.push(issue([name], "invalid", "The pace is slow, normal or fast."));
          }
        }
        if (typeof version !== "number" || !Number.isInteger(version) || version < 0) {
          issues.push(issue(["version"], "invalid", "version is the version saved now."));
        }
        if (issues.length > 0 || !isPace(backfillPace) || !isPace(copyPace)) {
          return { ok: false, issues };
        }
        const saved = await writePreservationSchedule(
          tx,
          { fixityDays: fixityDays as number, backfillPace, copyPace },
          version as number,
          actor,
        );
        return saved === "conflict"
          ? {
              ok: false,
              issues: [
                issue(["version"], "conflict", "Someone else saved these settings meanwhile."),
              ],
            }
          : { ok: true, value: saved };
      });
    },
  };
}
