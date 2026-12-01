/**
 * The tools Claude may use (T-107b, D-211): a fixed, tested list, each a
 * thin call of one service operation **with the context marked as
 * Claude's** (`assistant: true`), so the service cuts the person's access
 * down to their level in every check (D-210). No tool reads or writes the
 * database itself, opens a file, or reaches the network; none can change
 * the Claude settings or a level (the service refuses those for Claude).
 *
 * Every tool runs through the service's `run`, whose transaction carries
 * the mark (`oculus.assistant`); operations that open transactions of
 * their own outside it (the shared-items views) have no tool. A test
 * (assistant-tools.test.ts) keeps this list and each tool's kind in step.
 *
 * **Kinds** decide when the person is asked first (D-211):
 * - `read`: never asked;
 * - `change`: asked when the organization says "every change";
 * - `risky`: always asked (publishing, withdrawing, deleting, removing a
 *   file, site settings and public pages, people, System settings);
 * - `upload`: always asked, and run by the person's browser with the file
 *   they added to the conversation (the bytes never pass through Claude):
 *   the browser sends it to the ordinary upload route marked as Claude's
 *   (`X-Oculus-Assistant: 1`), so the same cap applies.
 *
 * A tool's `summary` is what the action log keeps: IDs, kinds and field
 * names, never field values (D-210).
 */
import { randomUUID } from "node:crypto";
import type { RecordId } from "@oculus/core";
import type { RecordService, ServiceContext, ServiceResult } from "@oculus/service";
import { bugReportLink } from "./problems.js";

export type ToolKind = "read" | "change" | "risky" | "upload";

/** What a tool gives back to Claude: a value, or a refusal's codes and messages. */
export type ToolOutcome =
  | { readonly ok: true; readonly value: unknown }
  | { readonly ok: false; readonly code: string; readonly issues: readonly unknown[] };

export interface AssistantTool {
  readonly name: string;
  readonly description: string;
  /** JSON Schema for the input, as the Messages API takes it. */
  readonly input_schema: Readonly<Record<string, unknown>>;
  readonly kind: ToolKind;
  /** What the action log keeps of an input: no values. */
  summary(input: Readonly<Record<string, unknown>>): Readonly<Record<string, unknown>>;
  /** Runs it, as Claude for the person. Not called for `upload` (the browser runs those). */
  run(
    service: RecordService,
    context: ServiceContext,
    input: Readonly<Record<string, unknown>>,
  ): Promise<ToolOutcome>;
}

/** The context a tool runs in: the person's, marked as Claude's. */
export function claudeContext(context: ServiceContext): ServiceContext {
  return { ...context, assistant: true };
}

function outcome<T>(result: ServiceResult<T>, shape?: (value: T) => unknown): ToolOutcome {
  if (result.ok)
    return { ok: true, value: shape === undefined ? result.value : shape(result.value) };
  return {
    ok: false,
    code: result.issues[0]?.code ?? "refused",
    issues: result.issues
      .slice(0, 20)
      .map((i) => ({ path: i.path, code: i.code, message: i.message })),
  };
}

const str = (input: Readonly<Record<string, unknown>>, key: string): string =>
  typeof input[key] === "string" ? input[key] : "";
const num = (input: Readonly<Record<string, unknown>>, key: string): number =>
  typeof input[key] === "number" ? input[key] : Number.NaN;
const recordIdOf = (input: Readonly<Record<string, unknown>>): RecordId =>
  str(input, "recordId") as RecordId;
const reasonOf = (input: Readonly<Record<string, unknown>>) =>
  typeof input.reason === "string" ? { reason: input.reason } : {};
/** The keys of a draft's fields (no values) for the log. */
const draftShape = (draft: unknown): Record<string, unknown> => {
  if (typeof draft !== "object" || draft === null) return {};
  const d = draft as Record<string, unknown>;
  return {
    ...(typeof d.kind === "string" ? { kind: d.kind } : {}),
    ...(typeof d.templateKey === "string" ? { templateKey: d.templateKey } : {}),
    ...(typeof d.fields === "object" && d.fields !== null
      ? { fields: Object.keys(d.fields).slice(0, 50) }
      : {}),
  };
};

const RECORD_ID = { type: "string", description: "A record's ID (a UUID)." };
const SITE_ID = { type: "string", description: "A site's ID (a UUID), from list_sites." };
const VERSION = {
  type: "integer",
  description:
    "The record's version as last read (read_record gives it). Changes are refused if someone changed it since.",
};
const REASON = { type: "string", description: "Why, for the change log (optional)." };
const DRAFT = {
  type: "object",
  description:
    "The whole record as Oculus stores it: kind (object, archival_unit, digital_asset, agent, place, event), title, templateKey, fields (keyed by the template's field keys), and for units level and parentId, for digital assets representsId. read_record and read_template show the shapes; check_record tries a draft without saving.",
};

const schema = (
  properties: Record<string, unknown>,
  required: readonly string[] = [],
): Readonly<Record<string, unknown>> => ({
  type: "object",
  properties,
  required: [...required],
  additionalProperties: false,
});

/** The tools, by name. */
export const ASSISTANT_TOOLS: readonly AssistantTool[] = Object.freeze([
  // -- Reading ---------------------------------------------------------------
  {
    name: "my_access",
    description:
      "What you (Claude) may do for this person right now: whether you act as a system manager, and on which sites with which permissions. Ask this first if unsure.",
    input_schema: schema({}),
    kind: "read",
    summary: () => ({}),
    run: async (service, context) => outcome(await service.myAccess(context)),
  },
  {
    name: "list_sites",
    description: "The sites you may work on, with their IDs and names.",
    input_schema: schema({}),
    kind: "read",
    summary: () => ({}),
    run: async (service, context) => outcome(await service.listMySites(context)),
  },
  {
    name: "search_records",
    description:
      "Searches the staff catalog (titles, descriptions, ID numbers) on the sites you may see. Returns record IDs, titles and kinds; read_record gives a whole record.",
    input_schema: schema(
      {
        query: { type: "string", description: "Words to search for." },
        limit: { type: "integer", minimum: 1, maximum: 50 },
      },
      ["query"],
    ),
    kind: "read",
    summary: () => ({}),
    run: async (service, context, input) =>
      outcome(
        await service.searchRecords(context, str(input, "query"), {
          limit: Number.isInteger(input.limit) ? input.limit : 20,
        }),
      ),
  },
  {
    name: "list_items",
    description:
      "Lists one site's records, last changed first, optionally filtered by state (draft, ready, published, withdrawn).",
    input_schema: schema(
      {
        siteId: SITE_ID,
        state: { type: "string", enum: ["draft", "ready", "published", "withdrawn"] },
        after: { type: "string", description: "The previous page's next marker." },
      },
      ["siteId"],
    ),
    kind: "read",
    summary: (input) => ({ siteId: str(input, "siteId") }),
    run: async (service, context, input) =>
      outcome(
        await service.listItems(
          { ...context, siteId: str(input, "siteId") as never },
          {
            limit: 50,
            ...(typeof input.state === "string" ? { state: input.state } : {}),
            ...(typeof input.after === "string" ? { after: input.after } : {}),
          },
        ),
      ),
  },
  {
    name: "read_record",
    description: "One record, whole, with its version (needed for any change to it).",
    input_schema: schema({ recordId: RECORD_ID }, ["recordId"]),
    kind: "read",
    summary: (input) => ({ recordId: str(input, "recordId") }),
    run: async (service, context, input) =>
      outcome(await service.readRecord(context, recordIdOf(input))),
  },
  {
    name: "record_history",
    description: "A record's past versions (who changed it and when).",
    input_schema: schema({ recordId: RECORD_ID }, ["recordId"]),
    kind: "read",
    summary: (input) => ({ recordId: str(input, "recordId") }),
    run: async (service, context, input) =>
      outcome(await service.listVersions(context, recordIdOf(input))),
  },
  {
    name: "list_templates",
    description: "The organization's templates: which fields each kind of record has.",
    input_schema: schema({}),
    kind: "read",
    summary: () => ({}),
    run: async (service, context) => outcome(await service.listTemplates(context)),
  },
  {
    name: "list_record_types",
    description: "The organization's record types.",
    input_schema: schema({}),
    kind: "read",
    summary: () => ({}),
    run: async (service, context) => outcome(await service.listRecordTypes(context)),
  },
  {
    name: "list_files",
    description: "The files attached to a digital asset record.",
    input_schema: schema({ recordId: RECORD_ID }, ["recordId"]),
    kind: "read",
    summary: (input) => ({ recordId: str(input, "recordId") }),
    run: async (service, context, input) =>
      outcome(await service.listFiles(context, recordIdOf(input))),
  },
  {
    name: "check_record",
    description:
      "Tries a draft against today's checks without saving anything, and lists what would be refused. Give recordId to check an edit of that record.",
    input_schema: schema({ draft: DRAFT, recordId: RECORD_ID, siteId: SITE_ID }, ["draft"]),
    kind: "read",
    summary: (input) => draftShape(input.draft),
    run: async (service, context, input) =>
      outcome(
        await service.checkRecord(
          {
            ...context,
            ...(typeof input.siteId === "string" ? { siteId: input.siteId as never } : {}),
          },
          input.draft,
          typeof input.recordId === "string" ? { recordId: input.recordId } : {},
        ),
      ),
  },
  {
    name: "review_queue",
    description: "Records sent for review where you may publish.",
    input_schema: schema({}),
    kind: "read",
    summary: () => ({}),
    run: async (service, context) => outcome(await service.reviewQueue(context)),
  },

  // -- Changing records ------------------------------------------------------
  {
    name: "create_record",
    description:
      "Makes a new record on a site, as a draft (it isn't public until published). Use check_record first if unsure of the fields.",
    input_schema: schema({ siteId: SITE_ID, draft: DRAFT }, ["siteId", "draft"]),
    kind: "change",
    summary: (input) => ({ siteId: str(input, "siteId"), ...draftShape(input.draft) }),
    run: async (service, context, input) =>
      outcome(
        await service.createRecord(
          { ...context, siteId: str(input, "siteId") as never },
          input.draft,
        ),
        (saved) => ({ recordId: saved.record.id, version: saved.version, record: saved.record }),
      ),
  },
  {
    name: "update_record",
    description:
      "Replaces a record's description with the draft given (the whole record: read it first and change only what you mean to). If the record is published and the approval step is on, the change waits for a reviewer.",
    input_schema: schema({ recordId: RECORD_ID, expectedVersion: VERSION, draft: DRAFT }, [
      "recordId",
      "expectedVersion",
      "draft",
    ]),
    kind: "change",
    summary: (input) => ({ recordId: str(input, "recordId"), ...draftShape(input.draft) }),
    run: async (service, context, input) =>
      outcome(
        await service.updateRecord(context, recordIdOf(input), input.draft, {
          expectedVersion: num(input, "expectedVersion"),
        }),
        (saved) => ({ recordId: saved.record.id, version: saved.version, changed: saved.changed }),
      ),
  },
  {
    name: "submit_for_review",
    description: "Sends a draft record for review.",
    input_schema: schema({ recordId: RECORD_ID, expectedVersion: VERSION, reason: REASON }, [
      "recordId",
      "expectedVersion",
    ]),
    kind: "change",
    summary: (input) => ({ recordId: str(input, "recordId") }),
    run: async (service, context, input) =>
      outcome(
        await service.submitForReview(context, recordIdOf(input), {
          expectedVersion: num(input, "expectedVersion"),
          ...reasonOf(input),
        }),
      ),
  },
  {
    name: "return_to_draft",
    description: "Returns a record in review to draft.",
    input_schema: schema({ recordId: RECORD_ID, expectedVersion: VERSION, reason: REASON }, [
      "recordId",
      "expectedVersion",
    ]),
    kind: "change",
    summary: (input) => ({ recordId: str(input, "recordId") }),
    run: async (service, context, input) =>
      outcome(
        await service.returnToDraft(context, recordIdOf(input), {
          expectedVersion: num(input, "expectedVersion"),
          ...reasonOf(input),
        }),
      ),
  },
  {
    name: "publish_record",
    description: "Publishes a record on the public sites, after Oculus's publish check.",
    input_schema: schema({ recordId: RECORD_ID, expectedVersion: VERSION, reason: REASON }, [
      "recordId",
      "expectedVersion",
    ]),
    kind: "risky",
    summary: (input) => ({ recordId: str(input, "recordId") }),
    run: async (service, context, input) =>
      outcome(
        await service.publish(context, recordIdOf(input), {
          expectedVersion: num(input, "expectedVersion"),
          ...reasonOf(input),
        }),
      ),
  },
  {
    name: "withdraw_record",
    description: "Takes a published record off the public sites.",
    input_schema: schema({ recordId: RECORD_ID, expectedVersion: VERSION, reason: REASON }, [
      "recordId",
      "expectedVersion",
    ]),
    kind: "risky",
    summary: (input) => ({ recordId: str(input, "recordId") }),
    run: async (service, context, input) =>
      outcome(
        await service.withdraw(context, recordIdOf(input), {
          expectedVersion: num(input, "expectedVersion"),
          ...reasonOf(input),
        }),
      ),
  },
  {
    name: "delete_record",
    description:
      "Deletes a record (its history stays, and it can be restored from it). A published record must be withdrawn first.",
    input_schema: schema({ recordId: RECORD_ID, expectedVersion: VERSION, reason: REASON }, [
      "recordId",
      "expectedVersion",
    ]),
    kind: "risky",
    summary: (input) => ({ recordId: str(input, "recordId") }),
    run: async (service, context, input) =>
      outcome(
        await service.deleteRecord(context, recordIdOf(input), {
          expectedVersion: num(input, "expectedVersion"),
          ...reasonOf(input),
        }),
      ),
  },
  {
    name: "restore_version",
    description: "Makes an old version of a record its current one (as a new version).",
    input_schema: schema(
      {
        recordId: RECORD_ID,
        version: { type: "integer", description: "The old version to restore." },
        expectedVersion: VERSION,
      },
      ["recordId", "version", "expectedVersion"],
    ),
    kind: "change",
    summary: (input) => ({ recordId: str(input, "recordId"), version: num(input, "version") }),
    run: async (service, context, input) =>
      outcome(
        await service.restoreVersion(context, recordIdOf(input), num(input, "version"), {
          expectedVersion: num(input, "expectedVersion"),
        }),
      ),
  },

  // -- Files -----------------------------------------------------------------
  {
    name: "upload_file",
    description:
      "Uploads a file the person added to this conversation (by its attachment name, like a1) to a digital asset record. Make the digital asset first with create_record (kind digital_asset, representsId the record it shows) if there isn't one. The person's browser sends the file when they confirm.",
    input_schema: schema(
      {
        attachment: {
          type: "string",
          description: "The attachment's name in the conversation, like a1.",
        },
        recordId: { ...RECORD_ID, description: "The digital asset record to attach it to." },
      },
      ["attachment", "recordId"],
    ),
    kind: "upload",
    summary: (input) => ({
      recordId: str(input, "recordId"),
      attachment: str(input, "attachment"),
    }),
    run: () => Promise.resolve({ ok: false, code: "runs_in_browser", issues: [] }),
  },
  {
    name: "remove_file",
    description: "Removes one file from a digital asset (list_files gives the file IDs).",
    input_schema: schema(
      { recordId: RECORD_ID, fileId: { type: "string" }, expectedVersion: VERSION },
      ["recordId", "fileId", "expectedVersion"],
    ),
    kind: "risky",
    summary: (input) => ({ recordId: str(input, "recordId"), fileId: str(input, "fileId") }),
    run: async (service, context, input) =>
      outcome(
        await service.removeFile(context, recordIdOf(input), str(input, "fileId"), {
          expectedVersion: num(input, "expectedVersion"),
        }),
      ),
  },

  // -- Problems Oculus found in itself (T-107d, D-212; system managers) -------
  {
    name: "list_problems",
    description:
      "Errors, failed requests and failed checks Oculus recorded about itself (system managers). Each has where it happened, the error's name and code, code locations and how often. state: open (default list leaves out ignored), diagnosed, fixed, ignored or all.",
    input_schema: schema({
      state: { type: "string", enum: ["open", "diagnosed", "fixed", "ignored", "all"] },
    }),
    kind: "read",
    summary: () => ({}),
    run: async (service, context, input) =>
      outcome(
        await service.listProblems(
          context,
          typeof input.state === "string" ? { state: input.state } : {},
        ),
      ),
  },
  {
    name: "read_problem",
    description:
      "One problem, with the GitHub issue text Oculus would send to its developers if it is a bug in Oculus's code (the person opens and sends it themselves).",
    input_schema: schema({ problemId: { type: "string" } }, ["problemId"]),
    kind: "read",
    summary: (input) => ({ problemId: str(input, "problemId") }),
    run: async (service, context, input) =>
      outcome(await service.readProblem(context, str(input, "problemId")), (problem) => ({
        problem,
        bugReport: bugReportLink(problem),
      })),
  },
  {
    name: "update_problem",
    description:
      "Sets a problem's state (open, diagnosed, fixed, ignored) and note: what the cause is and what was done. Use the version read_problem gives.",
    input_schema: schema(
      {
        problemId: { type: "string" },
        state: { type: "string", enum: ["open", "diagnosed", "fixed", "ignored"] },
        note: { type: "string" },
        expectedVersion: { type: "integer" },
      },
      ["problemId", "state", "expectedVersion"],
    ),
    kind: "change",
    summary: (input) => ({ problemId: str(input, "problemId"), state: str(input, "state") }),
    run: async (service, context, input) =>
      outcome(
        await service.changeProblem(
          context,
          str(input, "problemId"),
          {
            state: input.state,
            ...(typeof input.note === "string" ? { note: input.note } : {}),
          },
          { expectedVersion: num(input, "expectedVersion") },
        ),
      ),
  },

  // -- Sites (System settings: system managers' only, as for people) --------
  {
    name: "create_site",
    description: "Makes a new site in the organization (system managers only).",
    input_schema: schema({ name: { type: "string" } }, ["name"]),
    kind: "risky",
    summary: () => ({}),
    run: async (service, context, input) =>
      outcome(
        await service.createSite(context, {
          organizationId: context.organizationId,
          name: str(input, "name"),
        }),
      ),
  },
  {
    name: "rename_site",
    description: "Renames a site (system managers only).",
    input_schema: schema({ siteId: SITE_ID, name: { type: "string" } }, ["siteId", "name"]),
    kind: "risky",
    summary: (input) => ({ siteId: str(input, "siteId") }),
    run: async (service, context, input) =>
      outcome(
        await service.renameSite(context, {
          organizationId: context.organizationId,
          siteId: str(input, "siteId"),
          name: str(input, "name"),
        }),
      ),
  },
] satisfies AssistantTool[]);

export const TOOLS_BY_NAME: ReadonlyMap<string, AssistantTool> = new Map(
  ASSISTANT_TOOLS.map((t) => [t.name, t]),
);

/** Whether the person must press Confirm before this tool runs. */
export function needsConfirm(kind: ToolKind, mode: "every_change" | "risky_only"): boolean {
  if (kind === "read") return false;
  if (kind === "change") return mode === "every_change";
  return true;
}

/** The tool list as the Messages API takes it. */
export function toolDefinitions(tools: readonly AssistantTool[] = ASSISTANT_TOOLS): unknown[] {
  return tools.map((t) => ({
    name: t.name,
    description: t.description,
    input_schema: t.input_schema,
  }));
}

/** A new proposal's ID. */
export const proposalId = (): string => randomUUID();
