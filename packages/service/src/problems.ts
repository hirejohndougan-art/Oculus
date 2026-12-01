/**
 * Problems Oculus finds in itself, through the service (T-107d, D-212).
 * Install-wide, so only system managers (`system.settings`) read and change
 * them; Claude reaches them only at the whole-system level for a system
 * manager (D-210's cap), and only to read them and set their state and
 * note. Recording happens outside the service (packages/api problems.ts),
 * as the server's own housekeeping.
 */
import { issue, permits } from "@oculus/core";
import {
  changeProblem,
  listProblems,
  PROBLEM_STATES,
  readProblem,
  type Problem,
  type ProblemState,
} from "@oculus/db";
import { notPermitted, readAccess } from "./access.js";
import { hasOnly, own, type Runner } from "./admin.js";
import type { ServiceContext, ServiceResult } from "./service.js";

export interface ProblemOperations {
  /** Problems, most recently seen first: `options.state` one state or `all`; default every state but ignored. */
  listProblems(
    context: ServiceContext,
    options?: unknown,
  ): Promise<ServiceResult<readonly Problem[]>>;
  readProblem(context: ServiceContext, problemId: unknown): Promise<ServiceResult<Problem>>;
  /** Sets `{ state, note }` at `options.expectedVersion`. */
  changeProblem(
    context: ServiceContext,
    problemId: unknown,
    change: unknown,
    options: unknown,
  ): Promise<ServiceResult<Problem>>;
}

const MAX_NOTE = 8000;

function refusal<T>(path: (string | number)[], code: string, message: string): ServiceResult<T> {
  return { ok: false, issues: [issue(path, code, message)] };
}

const isState = (v: unknown): v is ProblemState =>
  typeof v === "string" && (PROBLEM_STATES as readonly string[]).includes(v);

export function problemOperations(run: Runner): ProblemOperations {
  const manager = async (
    tx: Parameters<Parameters<Runner>[2]>[0],
    who: Parameters<Parameters<Runner>[2]>[1],
  ) => {
    const access = await readAccess(tx, who.organizationId, who.actor);
    if (!access.ok) return access;
    if (!permits(access.value, "system.settings", { on: "organization" })) return notPermitted();
    return { ok: true as const, value: access.userId };
  };
  const noProblem = <T>(): ServiceResult<T> =>
    refusal(["problemId"], "unknown_problem", "There is no such problem.");

  return {
    async listProblems(context, options = {}) {
      return run("listProblems", context, async (tx, who) => {
        const allowed = await manager(tx, who);
        if (!allowed.ok) return allowed;
        if (!hasOnly(options, ["state"])) {
          return refusal(["options"], "invalid_request", "The option is state only.");
        }
        const state = own(options, "state");
        if (state !== undefined && state !== "all" && !isState(state)) {
          return refusal(["options", "state"], "invalid_state", "Not a problem state.");
        }
        return {
          ok: true,
          value: await listProblems(tx, state === undefined ? {} : { state }),
        };
      });
    },

    async readProblem(context, problemId) {
      return run("readProblem", context, async (tx, who) => {
        const allowed = await manager(tx, who);
        if (!allowed.ok) return allowed;
        if (typeof problemId !== "string") return noProblem();
        const found = await readProblem(tx, problemId);
        return found === undefined ? noProblem() : { ok: true, value: found };
      });
    },

    async changeProblem(context, problemId, change, options) {
      return run("changeProblem", context, async (tx, who) => {
        const allowed = await manager(tx, who);
        if (!allowed.ok) return allowed;
        if (typeof problemId !== "string") return noProblem();
        if (!hasOnly(change, ["state", "note"])) {
          return refusal(["change"], "invalid_request", "A change is state and note.");
        }
        const state = own(change, "state");
        const note = own(change, "note");
        if (!isState(state)) {
          return refusal(
            ["change", "state"],
            "invalid_state",
            "open, diagnosed, fixed or ignored.",
          );
        }
        if (
          note !== null &&
          note !== undefined &&
          (typeof note !== "string" || note.length > MAX_NOTE)
        ) {
          return refusal(
            ["change", "note"],
            "invalid_note",
            `A note of at most ${String(MAX_NOTE)} characters.`,
          );
        }
        const expected = own(options, "expectedVersion");
        if (typeof expected !== "number" || !Number.isInteger(expected) || expected < 1) {
          return refusal(
            ["options", "expectedVersion"],
            "invalid_version",
            "Name the version you read.",
          );
        }
        const done = await changeProblem(
          tx,
          problemId,
          { state, note: typeof note === "string" && note.trim() !== "" ? note : null },
          expected,
          allowed.value,
        );
        if (!done.ok) {
          return done.code === "unknown_problem"
            ? noProblem()
            : refusal(
                ["options", "expectedVersion"],
                "version_conflict",
                "It happened again or someone changed it since. Read it again.",
              );
        }
        return done;
      });
    },
  };
}
