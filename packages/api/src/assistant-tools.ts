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
import type { PathSiteSettings } from "./path-sites.js";
import { createHash, randomUUID } from "node:crypto";
import { STANDARD_PRESETS, type RecordId } from "@oculus/core";
import { addPlaceFields, addStarterLinks, moveOmekaDetails } from "@oculus/service";
import type {
  DraftSaveOptions,
  RecordService,
  ServiceContext,
  ServiceResult,
} from "@oculus/service";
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
  /**
   * The kind of one call, when its input makes it riskier than `kind`
   * (T-132b: `update_record` with `hidden` changes what the public sees, so
   * it is asked first). Never less than `kind`; read through `callKind`.
   */
  kindOf?(input: Readonly<Record<string, unknown>>): ToolKind;
  /** The inputs that make a call riskier (`kindOf`), left out where such calls can't run. */
  readonly riskyInputs?: readonly string[];
  /**
   * For a risky tool: what the call would take with it, read as the person,
   * said when the connector asks first (S-929). It changes nothing.
   */
  ask?(
    service: RecordService,
    context: ServiceContext,
    input: Readonly<Record<string, unknown>>,
  ): Promise<ToolOutcome>;
  /** What the action log keeps of an input: no values. */
  summary(input: Readonly<Record<string, unknown>>): Readonly<Record<string, unknown>>;
  /**
   * For `upload` tools: what the target holds under the ID the browser
   * reported, read as Claude for the person, or `undefined` when it holds
   * no such thing (so a report can't claim an upload that didn't happen).
   */
  uploaded?(
    service: RecordService,
    context: ServiceContext,
    input: Readonly<Record<string, unknown>>,
    id: string,
  ): Promise<unknown>;
  /** Runs it, as Claude for the person. Not called for `upload` (the browser runs those). */
  run(
    service: RecordService,
    context: ServiceContext,
    input: Readonly<Record<string, unknown>>,
    setting?: ToolSetting,
  ): Promise<ToolOutcome>;
}

/** What a tool may need to know about the install (S-197, S-198). */
export interface ToolSetting {
  /** Public sites at a path on the admin's host (D-230): behind the PHP front only. */
  readonly pathSites?: PathSiteSettings;
  /** A site's public origin as "View public site" opens it, or null when it has none. */
  readonly publicOrigin?: (organizationId: string, siteId: string) => string | null;
  /**
   * How Oculus is served (`port`, `one-request`; S-424): how many records a
   * batch tool takes in one call (`batchLimitsFor`). Unknown is a shared host.
   */
  readonly servingMode?: string;
}

/**
 * A site's public address for Claude (S-198), or that it has none and what
 * to do: a missing address must never look like a broken site.
 */
export function addressFor(
  setting: ToolSetting | undefined,
  organizationId: string,
  siteId: string,
  publicPath?: string | null,
): { readonly publicAddress: string | null; readonly noAddress?: string } {
  if (publicPath !== undefined && publicPath !== null && setting?.pathSites !== undefined) {
    return { publicAddress: `${setting.pathSites.base}${publicPath}/` };
  }
  // Given no name where names are kept in Oculus: none, whatever this
  // request's server was built with a moment ago.
  const origin =
    publicPath === null && setting?.pathSites !== undefined
      ? null
      : (setting?.publicOrigin?.(organizationId, siteId) ?? null);
  if (origin !== null) return { publicAddress: origin.endsWith("/") ? origin : `${origin}/` };
  return {
    publicAddress: null,
    noAddress:
      setting?.pathSites !== undefined
        ? "This site has no public address yet, so visitors can't see it. A system manager gives it one with set_site_public_path (or under System settings › Sites in the admin)."
        : "This site has no public address yet, so visitors can't see it. On this install each public site needs a host of its own, listed in the server's OCULUS_PUBLIC_SITES setting by whoever runs the server.",
  };
}

/** The context a tool runs in: the person's, marked as Claude's. */
export function claudeContext(context: ServiceContext): ServiceContext {
  return { ...context, assistant: true };
}

const KIND_ORDER: readonly ToolKind[] = ["read", "change", "risky", "upload"];

/** The kind of one call of a tool: its own, or riskier when its input says so (`kindOf`). */
export function callKind(tool: AssistantTool, input: unknown): ToolKind {
  if (tool.kindOf === undefined) return tool.kind;
  const given =
    typeof input === "object" && input !== null && !Array.isArray(input)
      ? (input as Readonly<Record<string, unknown>>)
      : {};
  const asked = tool.kindOf(given);
  return KIND_ORDER.indexOf(asked) > KIND_ORDER.indexOf(tool.kind) ? asked : tool.kind;
}

export function outcome<T>(result: ServiceResult<T>, shape?: (value: T) => unknown): ToolOutcome {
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
/** Up to 25 records for a batch tool (S-423). */
const BATCH_RECORD_IDS = {
  type: "array",
  items: RECORD_ID,
  minItems: 1,
  maxItems: 200,
  description:
    "The records, each once: up to 25 a call on shared hosting, up to 200 where Oculus runs on a server of its own (a refusal says this install's limit).",
};
const CHECK = { type: "boolean", description: "true: only say what would happen." };
/** A batch's record IDs for the log (S-423): IDs only, the first 25 (with the count beside). */
const idsOf = (ids: unknown): readonly string[] =>
  Array.isArray(ids)
    ? ids
        .slice(0, 25)
        .filter((id): id is string => typeof id === "string")
        .map((id) => id.slice(0, 36))
    : [];
/** A batch's edits for the log: field keys and operations, never values. */
const editShape = (edits: unknown): Record<string, unknown> =>
  Array.isArray(edits)
    ? {
        edits: edits.slice(0, 10).map((e: unknown) => {
          const edit = typeof e === "object" && e !== null ? (e as Record<string, unknown>) : {};
          return {
            field: typeof edit.field === "string" ? edit.field.slice(0, 64) : "",
            op: typeof edit.op === "string" ? edit.op.slice(0, 16) : "",
          };
        }),
      }
    : {};
/** Each record's outcome of a batch tool, for Claude: IDs, outcomes and why. */
const batchOutcomes = (
  results: readonly { readonly id: string; readonly outcome: string }[],
): unknown => {
  // Past 25 records (a server of its own, S-424) each refusal is its codes
  // only, so a whole batch's outcomes fit in one answer, never cut short.
  const brief = results.length > 25;
  return results.map((r) => ({
    recordId: r.id,
    outcome: r.outcome,
    ...("issues" in r && Array.isArray(r.issues)
      ? brief
        ? {
            codes: (r.issues as readonly { code: string }[]).slice(0, 3).map((i) => i.code),
          }
        : {
            issues: (r.issues as readonly { path: unknown; code: string; message: string }[])
              .slice(0, 5)
              .map((i) => ({ path: i.path, code: i.code, message: i.message })),
          }
      : {}),
    ...("changeId" in r ? { changeId: r.changeId } : {}),
    ...("to" in r ? { version: r.to } : {}),
    ...("fields" in r ? { fields: r.fields } : {}),
  }));
};
/** The most places list_containers lists in one answer. */
const MAX_LISTED_LOCATIONS = 150;
/** A refusal the tool makes itself, shaped as the service's. */
const refused = (code: string, message: string): ToolOutcome => ({
  ok: false,
  code,
  issues: [{ path: [], code, message }],
});
/**
 * Publishes, asking about the design's accessibility warnings (S-1410). The
 * service publishes only once exactly the warnings it found are accepted,
 * each by name, and an answer lists only the first of them, so they are
 * named together here: `accepted` is the code the refusal gave, which stands
 * for all of them, and a warning more or fewer since makes it another.
 * (`confirm` can't carry them: over the connector it is the person's yes.)
 */
async function publishAccepting(
  publish: (
    confirm?: readonly { readonly code: string; readonly key: string }[],
  ) => Promise<ServiceResult<unknown>>,
  accepted: unknown,
): Promise<ToolOutcome> {
  const first = await publish();
  if (first.ok || !first.issues.every((i) => i.code === "needs_confirmation")) {
    return outcome(first);
  }
  const warnings = first.issues.map((i) => ({
    code: String(i.path[1] ?? ""),
    key: String(i.path[2] ?? ""),
  }));
  const seen = createHash("sha256").update(JSON.stringify(warnings)).digest("hex").slice(0, 32);
  if (accepted === seen) return outcome(await publish(warnings));
  const listed = outcome(first);
  return {
    ok: false,
    code: "needs_confirmation",
    issues: [
      {
        path: ["acceptWarnings"],
        code: "needs_confirmation",
        message: `Nothing was published: Oculus found ${String(warnings.length)} warnings (the first are listed here). Tell the person; if they accept them all, call again with acceptWarnings: "${seen}".`,
      },
      ...(listed.ok ? [] : listed.issues.slice(0, 19)),
    ],
  };
}
const ACCEPT_WARNINGS = {
  type: "string",
  description:
    "Only once the person accepted the warnings the last try gave: the code it gave with them.",
};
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
    "The whole record as Oculus stores it: kind (object, archival_unit, digital_asset, agent, place, event), title, templateKey, fields (keyed by the template's field keys), and by kind: for units level (fonds, series, collection, file, item) and parentId (the unit it is filed under); for objects parentId, the one collection (an archival unit, not an item) the item is filed in, kept on every update or the item is taken out; for digital assets mediaType and represents (a record ID); for agents agentType (person, organization or family); for places coordinates { lat, lng } (WGS 84, optional). A link to another record (a record_link field, such as creator_agent, place_link, related_items or parent_place) is { recordId, label } with the linked record's ID and title, one object per value in a list when the field repeats. read_record and list_templates show the shapes; check_record tries a draft without saving.",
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
    description:
      "The sites you may work on, with their IDs, names and public addresses (publicAddress, or null with noAddress saying what to do).",
    input_schema: schema({}),
    kind: "read",
    summary: () => ({}),
    run: async (service, context, _input, setting) =>
      outcome(await service.listMySites(context), (sites) =>
        sites.map((site) => ({
          ...site,
          ...addressFor(setting, site.organizationId, site.siteId),
        })),
      ),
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
    name: "list_presets",
    description:
      "The built-in templates an organization can add (persons, families and organizations; places; archival units; museum objects; digital assets), each with its fields, which record kinds it is for, and whether the organization already has a template of that key. install_preset adds one.",
    input_schema: schema({}),
    kind: "read",
    summary: () => ({}),
    run: async (service, context) => {
      // Who may read templates may read the presets (as GET /api/template-presets).
      const have = await service.listTemplates(context);
      if (!have.ok) return outcome(have);
      const keys = new Set(have.value.map((t) => t.key));
      return {
        ok: true,
        value: STANDARD_PRESETS.map((p) => ({
          key: p.key,
          label: p.label,
          description: p.description ?? "",
          appliesTo: p.appliesTo,
          installed: keys.has(p.key),
          fields: p.fields.map((f) => ({
            key: f.key,
            label: f.label,
            kind: f.kind,
            visibility: f.visibility,
            required: f.required,
            repeatable: f.repeatable,
            ...(f.recordKinds === undefined ? {} : { recordKinds: f.recordKinds }),
          })),
        })),
      };
    },
  },
  {
    name: "install_preset",
    description:
      "Adds one of list_presets' built-in templates to the organization as a new template, with its Dublin Core mapping, so records of its kind can be made (an agent template for persons and organizations, a place template for places). Only a new key: an existing template is never replaced. For system managers and those who may change templates.",
    input_schema: schema(
      {
        preset: {
          type: "string",
          description:
            "The preset's key from list_presets, such as isaar-cpf-agent or place-authority.",
        },
        key: {
          type: "string",
          description: "The new template's key; the preset's own key when left out.",
        },
        label: { type: "string", description: "The new template's label (optional)." },
      },
      ["preset"],
    ),
    kind: "risky",
    summary: (input) => ({ preset: str(input, "preset"), key: str(input, "key") }),
    run: async (service, context, input) =>
      outcome(
        await service.createTemplateFromPreset(context, {
          preset: input.preset,
          key: typeof input.key === "string" ? input.key : input.preset,
          ...(typeof input.label === "string" ? { label: input.label } : {}),
        }),
        (made) => ({ key: made.key, version: made.version, mappingVersion: made.mappingVersion }),
      ),
  },
  {
    name: "plan_omeka_details",
    description:
      "For records copied from Omeka S: which details left in their staff notes (identifier, type, format, language, publisher, place covered, time period, rights holder, LCSH subject addresses) move_omeka_details would move to public fields, which fields it would add to the template, and which lines stay in the notes and why. Writes nothing. System managers only.",
    input_schema: schema({
      templateKey: { type: "string", description: "The template's key; item when left out." },
    }),
    kind: "read",
    summary: (input) => ({ templateKey: str(input, "templateKey") }),
    run: async (service, context, input) =>
      outcome(
        await service.planOmekaDetails(
          context,
          typeof input.templateKey === "string" ? { templateKey: input.templateKey } : {},
        ),
      ),
  },
  {
    name: "plan_link_fields",
    description:
      "For a template set up before Oculus had them (the starter item template by default): which record-link fields add_link_fields would add (creator_agent to person, family and organization records, place_link to place records, related_items to other items; each public and repeatable, shown on the public site only while the linked record is published), which are there in another form and left alone, and which Dublin Core entries it would add. Writes nothing. For those who may change templates.",
    input_schema: schema({
      templateKey: { type: "string", description: "The template's key; item when left out." },
    }),
    kind: "read",
    summary: (input) => ({ templateKey: str(input, "templateKey") }),
    run: async (service, context, input) =>
      outcome(
        await service.planStarterLinks(
          context,
          typeof input.templateKey === "string" ? { templateKey: input.templateKey } : {},
        ),
      ),
  },
  {
    name: "plan_place_fields",
    description:
      "For a place template: which of the dates and certainty fields add_place_fields would add (opened, closed, standing, moved, move_notes, date_source, location_certainty), which it has already and which records still hold values under. Writes nothing. For those who may change templates.",
    input_schema: schema(
      { templateKey: { type: "string", description: "The place template's key, such as place." } },
      ["templateKey"],
    ),
    kind: "read",
    summary: (input) => ({ templateKey: str(input, "templateKey") }),
    run: async (service, context, input) =>
      outcome(await service.planPlaceFields(context, { templateKey: input.templateKey })),
  },
  {
    name: "list_place_links",
    description:
      "For reviewing the links from items to place records on one site: each item and unit with the places it links to (named: its own words name the place; area: a town, street or area) and the places its words name but it isn't linked to (missing). group says what to look at: unlinked (a named place has no link), unsure (linked to a spot its words don't name), ready, broad (only towns, streets or areas) or none. 100 at a time in ID order; pass next as after. Writes nothing; change links with update_record or update_records.",
    input_schema: schema(
      {
        siteId: SITE_ID,
        after: { type: "string", description: "The previous answer's next." },
      },
      ["siteId"],
    ),
    kind: "read",
    summary: (input) => ({ siteId: str(input, "siteId") }),
    run: async (service, context, input) =>
      outcome(
        await service.listPlaceLinks(context, {
          siteId: input.siteId,
          ...(typeof input.after === "string" ? { after: input.after } : {}),
        }),
      ),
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
      'Tries a draft against today\'s checks without saving anything, and lists what would be refused. Give recordId to check an edit of that record. Examples: a person, { "kind": "agent", "agentType": "person", "title": "Example, Jane, 1880-1950", "templateKey": "isaar-cpf-agent", "fields": { "dates_of_existence": "1880/1950" } } (the agent template needs dates of existence: "XXXX" when unknown); a place, { "kind": "place", "title": "Example Depot", "templateKey": "place-authority", "coordinates": { "lat": 29.46, "lng": -95.05 }, "fields": { "parent_place": { "recordId": "<a place\'s ID>", "label": "Example Town" } } }; an item linked to them, { "kind": "object", "title": "Photograph of the depot", "templateKey": "item", "fields": { "creator_agent": [{ "recordId": "<the person\'s ID>", "label": "Example, Jane, 1880-1950" }], "place_link": [{ "recordId": "<the place\'s ID>", "label": "Example Depot" }] } }; the same item filed in a collection, the draft with "parentId": "<an archival unit\'s ID, level fonds, series, collection or file>" (one collection per item; file_in_collection files many at once).',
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
      "Makes a new record on a site, as a draft (it isn't public until published). Use check_record first if unsure of the fields; its help has examples of a person, a place and an item linked to both. An agent needs agentType (person, organization or family) and an agent template (install_preset adds isaar-cpf-agent); a place needs a place template (place-authority). A link field holds { recordId, label }, and a link is shown on the public site only while the linked record is published too.",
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
      'Replaces a record\'s description with the draft given (the whole record: read it first and change only what you mean to, keeping agentType, coordinates and link fields as read). If the record is published and the approval step is on, the change waits for a reviewer. For a digital asset, hidden: true hides its files from the public (it may stay published: its title and description show, its files never do, and the public pages say "Available to view in person" instead); hidden: false shows them again, which only someone who may publish it can do. Give hidden alone (no draft or expectedVersion) to change only that. Giving hidden changes what the public sees, so ask the person first: called with hidden but without confirm it only says what it would do; call again with confirm: true once they agree.',
    input_schema: schema(
      {
        recordId: RECORD_ID,
        expectedVersion: VERSION,
        draft: DRAFT,
        hidden: {
          type: "boolean",
          description:
            "A digital asset only: true hides its files from the public, false shows them again.",
        },
      },
      ["recordId"],
    ),
    kind: "change",
    // Hiding or showing an asset's files changes public output (T-132b, D-403).
    kindOf: (input) => (input.hidden === undefined ? "change" : "risky"),
    riskyInputs: ["hidden"],
    summary: (input) => ({
      recordId: str(input, "recordId"),
      ...draftShape(input.draft),
      ...(typeof input.hidden === "boolean" ? { hidden: input.hidden } : {}),
    }),
    run: async (service, context, input) => {
      const hidden = input.hidden;
      if (hidden !== undefined && typeof hidden !== "boolean") {
        return {
          ok: false,
          code: "invalid_request",
          issues: [
            { path: ["hidden"], code: "invalid_request", message: "hidden is true or false." },
          ],
        };
      }
      if (input.draft !== undefined && typeof input.expectedVersion !== "number") {
        return {
          ok: false,
          code: "invalid_request",
          issues: [
            {
              path: ["expectedVersion"],
              code: "invalid_request",
              message: "A draft needs the expectedVersion read with the record.",
            },
          ],
        };
      }
      if (input.draft === undefined && hidden === undefined) {
        return {
          ok: false,
          code: "invalid_request",
          issues: [
            { path: ["draft"], code: "invalid_request", message: "Give a draft, hidden, or both." },
          ],
        };
      }
      let saved: { recordId: string; version: number; changed: unknown } | undefined;
      if (input.draft !== undefined) {
        const result = await service.updateRecord(context, recordIdOf(input), input.draft, {
          expectedVersion: num(input, "expectedVersion"),
        });
        if (!result.ok) return outcome(result);
        saved = {
          recordId: result.value.record.id,
          version: result.value.version,
          changed: result.value.changed,
        };
      }
      if (hidden === undefined) return { ok: true, value: saved };
      const set = await service.setAssetHidden(context, recordIdOf(input), { hidden });
      if (!set.ok) {
        const refused = outcome(set);
        // The draft was saved before hiding was refused: say both.
        return saved === undefined
          ? refused
          : {
              ok: false,
              code: "partly_refused",
              issues: [
                {
                  path: ["hidden"],
                  code: "partly_refused",
                  message: `The draft was saved (version ${String(saved.version)}), but hiding or showing its files was refused (${refused.ok ? "" : refused.code}).`,
                },
                ...(refused.ok ? [] : refused.issues),
              ].slice(0, 20),
            };
      }
      return {
        ok: true,
        value: {
          ...(saved ?? { recordId: set.value.recordId }),
          hidden: set.value.hidden,
          hiddenAt: set.value.hiddenAt,
        },
      };
    },
  },
  {
    name: "move_omeka_details",
    description:
      "Moves what plan_omeka_details showed: adds the missing public fields to the template and its Dublin Core mapping, then moves each record's named lines out of its staff notes into those fields. Every other line stays staff-only, and the rights are left alone. A published record whose organization reviews changes is sent for review instead of changed. Run plan_omeka_details first and pass its templateVersion and the records to move with their versions (leave out those waitingForReview, and check any whose notes don't mention Omeka).",
    input_schema: schema(
      {
        templateKey: { type: "string", description: "The template's key; item when left out." },
        expectedTemplateVersion: {
          type: "integer",
          description: "The templateVersion plan_omeka_details gave.",
        },
        records: {
          type: "array",
          description:
            "Up to 100 of the plan's records to move, each { recordId, version } exactly as plan_omeka_details gave them. A record changed since is not moved.",
          items: {
            type: "object",
            properties: { recordId: RECORD_ID, version: { type: "integer" } },
            required: ["recordId", "version"],
          },
        },
      },
      ["expectedTemplateVersion", "records"],
    ),
    kind: "risky",
    summary: (input) => ({
      templateKey: str(input, "templateKey"),
      records: Array.isArray(input.records) ? input.records.length : 0,
    }),
    run: async (service, context, input) =>
      outcome(
        await moveOmekaDetails(service, context, {
          ...(typeof input.templateKey === "string" ? { templateKey: input.templateKey } : {}),
          expectedTemplateVersion: num(input, "expectedTemplateVersion"),
          records: input.records,
        }),
      ),
  },
  {
    name: "add_link_fields",
    description:
      "Adds what plan_link_fields showed: the missing record-link fields (creator_agent, place_link, related_items) on the template, then their Dublin Core entries (creator, spatial, relation) where no record holds a value yet. Only adds: no field or value is removed or changed. Pass plan_link_fields' templateVersion.",
    input_schema: schema(
      {
        templateKey: { type: "string", description: "The template's key; item when left out." },
        templateVersion: {
          type: "integer",
          description: "The templateVersion plan_link_fields gave.",
        },
      },
      ["templateVersion"],
    ),
    kind: "risky",
    summary: (input) => ({ templateKey: str(input, "templateKey") }),
    run: async (service, context, input) =>
      outcome(
        await addStarterLinks(service, context, {
          ...(typeof input.templateKey === "string" ? { templateKey: input.templateKey } : {}),
          expectedTemplateVersion: input.templateVersion,
        }),
      ),
  },
  {
    name: "add_place_fields",
    description:
      "Adds the fields plan_place_fields showed to a place template: when the place opened, closed and moved, what became of it, where the dates come from, and how sure its map position is. Only adds: no field or value is removed or changed, and nothing new shows on public pages. Pass plan_place_fields' templateVersion.",
    input_schema: schema(
      {
        templateKey: { type: "string", description: "The place template's key, such as place." },
        templateVersion: {
          type: "integer",
          description: "The templateVersion plan_place_fields gave.",
        },
      },
      ["templateKey", "templateVersion"],
    ),
    kind: "risky",
    summary: (input) => ({ templateKey: str(input, "templateKey") }),
    run: async (service, context, input) =>
      outcome(
        await addPlaceFields(service, context, {
          templateKey: input.templateKey,
          expectedTemplateVersion: input.templateVersion,
        }),
      ),
  },
  // -- Boxes and folders (S-371c, D-372) -------------------------------------
  // The admin's storage operations, with their permission checks: reading
  // takes records.view, making a box takes records.edit, on a whole-catalog
  // grant on the place's own site (each site keeps its own storage, S-3540);
  // putting a record in one takes records.edit on its home site's catalog.
  {
    name: "list_containers",
    description:
      'Each site\'s own storage: the levels (such as Room, Shelf, Box, Folder) and the places, boxes and folders, each with its ID, the site it belongs to (siteId), path ("Archive room › Shelf A › Box 12"), level, the place it sits in (parentId) and, for a container, its type and number. Staff only. Lists at most 150 at a time (nextOffset for the rest); narrow with parentId (what is inside one place) or name before making a box, so as not to make one that exists. Use the IDs with create_container and put_in_container.',
    input_schema: schema({
      siteId: {
        type: "string",
        description: "Only this site's storage (optional; otherwise every site the person sees).",
      },
      containersOnly: {
        type: "boolean",
        description: "Only boxes, folders and other containers (default false: every place).",
      },
      parentId: {
        type: "string",
        description: "Only the places directly inside this one (optional).",
      },
      name: {
        type: "string",
        description:
          'Only places whose name contains this, ignoring case, such as "Box 12" (optional).',
      },
      offset: {
        type: "integer",
        minimum: 0,
        description: "Skip this many (the previous answer's nextOffset).",
      },
    }),
    kind: "read",
    summary: () => ({}),
    run: async (service, context, input) => {
      const read = await service.readStorage({
        ...context,
        ...(typeof input.siteId === "string" ? { siteId: input.siteId as never } : {}),
      });
      if (!read.ok) return outcome(read);
      const { levels, locations } = read.value;
      const byId = new Map(locations.map((l) => [l.location.id as string, l.location]));
      const path = (id: string): string => {
        const names: string[] = [];
        const seen = new Set<string>();
        for (let at = byId.get(id); at !== undefined && !seen.has(at.id);) {
          seen.add(at.id);
          names.unshift(at.name);
          at = at.parentId === undefined ? undefined : byId.get(at.parentId);
        }
        return names.join(" › ");
      };
      const named = typeof input.name === "string" ? input.name.trim().toLowerCase() : "";
      const listed = locations.filter(
        (l) =>
          (input.containersOnly !== true || l.location.container === true) &&
          (typeof input.parentId !== "string" || l.location.parentId === input.parentId) &&
          (named === "" || l.location.name.toLowerCase().includes(named)),
      );
      const offset =
        typeof input.offset === "number" && Number.isInteger(input.offset) && input.offset > 0
          ? input.offset
          : 0;
      const page = listed.slice(offset, offset + MAX_LISTED_LOCATIONS);
      const next = offset + page.length;
      return {
        ok: true,
        value: {
          levels: levels.levels,
          count: listed.length,
          // Before the list, so a cut answer still says there is more.
          ...(next < listed.length
            ? {
                nextOffset: next,
                more: `Listed ${String(offset + 1)} to ${String(next)} of ${String(listed.length)}; call again with offset ${String(next)}, or narrow with parentId or name.`,
              }
            : {}),
          locations: page.map(({ location: l, version }) => ({
            id: l.id,
            siteId: l.siteId,
            name: l.name,
            path: path(l.id),
            kind: l.kind,
            ...(l.level === undefined ? {} : { level: l.level, levelName: levels.levels[l.level] }),
            ...(l.parentId === undefined ? {} : { parentId: l.parentId }),
            container: l.container === true,
            ...(l.containerType === undefined ? {} : { containerType: l.containerType }),
            ...(l.indicator === undefined ? {} : { indicator: l.indicator }),
            ...(l.barcode === undefined ? {} : { barcode: l.barcode }),
            version,
          })),
        },
      };
    },
  },
  {
    name: "create_container",
    description:
      "Makes a box, folder or other container in one site's storage (its parent's site, or give siteId for one at the top), as the admin's Storage screen does: its name (unique among the places beside it, such as \"Box 12\"), its type (Box, Folder, Oversize folder, Map drawer, Shelf, or the organization's own), its number or letter, and the place or box it sits in (parentId, from list_containers; a folder's parent is its box). Its level is one below its parent's, or, at the top, the storage level named like its type; give level to choose another.",
    input_schema: schema(
      {
        name: { type: "string", description: 'The label, such as "Box 12" or "Folder 3".' },
        containerType: { type: "string", description: "Box, Folder, or another container type." },
        indicator: {
          type: "string",
          description: 'Its number or letter, such as "12" (optional).',
        },
        parentId: {
          type: "string",
          description: "The place or container it sits in, from list_containers (optional).",
        },
        level: {
          type: "integer",
          minimum: 0,
          description: "The storage level's index from list_containers' levels (optional).",
        },
        siteId: {
          type: "string",
          description:
            "The site whose storage it is, from list_sites (needed at the top when there are several).",
        },
        barcode: { type: "string", description: "Its barcode (optional)." },
        note: { type: "string", description: "A staff note (optional)." },
      },
      ["name", "containerType"],
    ),
    kind: "change",
    summary: (input) => ({ parentId: str(input, "parentId") }),
    run: async (service, context, input) => {
      let level: unknown = input.level;
      if (level === undefined) {
        const read = await service.readStorage(context);
        if (!read.ok) return outcome(read);
        const parent =
          typeof input.parentId === "string"
            ? read.value.locations.find((l) => l.location.id === input.parentId)?.location
            : undefined;
        if (typeof input.parentId === "string" && parent === undefined) {
          return refused("unknown_location", "There is no such place; list_containers gives IDs.");
        }
        if (parent !== undefined) {
          level = parent.level === undefined ? undefined : parent.level + 1;
        } else if (typeof input.containerType === "string") {
          const wanted = input.containerType.trim().toLowerCase();
          const at = read.value.levels.levels.findIndex((n) => n.trim().toLowerCase() === wanted);
          level = at < 0 ? undefined : at;
        }
        if (level === undefined) {
          return refused(
            "level_required",
            "Give level (an index into list_containers' levels): it can't be found from the parent or type.",
          );
        }
      }
      return outcome(
        await service.saveStorageLocation(
          context,
          null,
          {
            kind: "storage",
            name: input.name,
            level,
            container: true,
            containerType: input.containerType,
            ...(input.siteId === undefined ? {} : { siteId: input.siteId }),
            ...(input.parentId === undefined ? {} : { parentId: input.parentId }),
            ...(input.indicator === undefined ? {} : { indicator: input.indicator }),
            ...(input.barcode === undefined ? {} : { barcode: input.barcode }),
            ...(input.note === undefined ? {} : { note: input.note }),
          },
          { expectedVersion: 0 },
        ),
        (saved) => ({ id: saved.location.id, version: saved.version, location: saved.location }),
      );
    },
  },
  {
    name: "put_in_container",
    description:
      'Puts up to 25 records in a box or folder of their own site (records whose home site\'s catalog you may edit), as of a day: each becomes the record\'s normal place, kept in its storage history. A record already in it, or in a folder inside it, is left; one moved after that day or away on loan is refused. Give check: true to see what would happen without saving. Each record\'s outcome is listed ("moved", "unchanged" or "refused" with why).',
    input_schema: schema(
      {
        containerId: {
          type: "string",
          description: "The box or folder's ID, from list_containers.",
        },
        recordIds: {
          type: "array",
          items: RECORD_ID,
          minItems: 1,
          maxItems: 25,
          description: "The records to put in it.",
        },
        movedOn: { type: "string", description: "The day, YYYY-MM-DD." },
        position: {
          type: "string",
          description: 'Where in it, such as "Folder 3" (optional).',
        },
        note: { type: "string", description: "A note for the storage history (optional)." },
        check: { type: "boolean", description: "true: only say what would happen." },
      },
      ["containerId", "recordIds", "movedOn"],
    ),
    kind: "change",
    summary: (input) => ({
      containerId: str(input, "containerId"),
      records: Array.isArray(input.recordIds) ? input.recordIds.length : 0,
      recordIds: idsOf(input.recordIds),
    }),
    run: async (service, context, input) =>
      outcome(
        await service.containerBatchMove(context, {
          action: "into",
          containerId: input.containerId,
          recordIds: input.recordIds,
          movedOn: input.movedOn,
          ...(input.position === undefined ? {} : { position: input.position }),
          ...(input.note === undefined ? {} : { note: input.note }),
          ...(input.check === undefined ? {} : { check: input.check }),
        }),
      ),
  },
  {
    name: "file_in_collection",
    description:
      'Files up to 25 items (object records; 200 where Oculus runs on a server of its own) or archival units in one collection, or takes them out of it (action "take"). An item belongs to one collection at a time (an archival unit at level fonds, series, collection or file, never an item): filing it in another moves it there. Each record is read and saved at its current version through the ordinary record save, so the same checks, permissions and approval step apply as for update_record; a published item filed in a published collection is listed on that collection\'s public page. Give check: true to see what would happen without saving. Each record\'s outcome is listed ("saved", "proposed" when the approval step holds it, "unchanged", "would_save" with check, or "refused" with why). The same filing by update_record: read the item, add "parentId": "<the collection\'s ID>" to the draft, keep the rest as read.',
    input_schema: schema(
      {
        collectionId: {
          type: "string",
          description:
            "The collection's ID (an archival unit; list_items or search_records finds it).",
        },
        recordIds: {
          type: "array",
          items: RECORD_ID,
          minItems: 1,
          maxItems: 200,
          description:
            "The items (or units) to file: up to 25 a call on shared hosting, up to 200 where Oculus runs on a server of its own.",
        },
        action: {
          type: "string",
          enum: ["file", "take"],
          description: "file (the default) or take: out of this collection, filed in none.",
        },
        check: { type: "boolean", description: "true: only say what would happen." },
        reason: REASON,
      },
      ["collectionId", "recordIds"],
    ),
    kind: "change",
    summary: (input) => ({
      collectionId: str(input, "collectionId"),
      action: input.action === "take" ? "take" : "file",
      records: Array.isArray(input.recordIds) ? input.recordIds.length : 0,
      recordIds: idsOf(input.recordIds),
    }),
    run: async (service, context, input, setting) => {
      // Loaded on first use, so one-request mode's start-up loads no module more (D-273).
      const { batchLimitsFor, fileInCollection } = await import("./record-batch.js");
      return outcome(
        await fileInCollection(
          service,
          context,
          {
            collectionId: input.collectionId,
            recordIds: input.recordIds,
            ...(input.action === undefined ? {} : { action: input.action }),
            ...(input.check === undefined ? {} : { check: input.check }),
            ...(input.reason === undefined ? {} : { reason: input.reason }),
          },
          batchLimitsFor(setting?.servingMode),
        ),
        batchOutcomes,
      );
    },
  },
  {
    name: "update_records",
    description:
      'Changes the same fields of up to 25 records at once (200 where Oculus runs on a server of its own), without sending whole drafts: each edit is { field, op, value? } with op "set" (the field becomes value), "clear" (emptied), "add" (value added to a list field once, such as a subject term { "label": "Lighthouses", "uri": "<the term\'s URI>" } or a link { "recordId": "<ID>", "label": "<title>" }), "remove" (every value equal to it taken out of a list field: a link by its recordId, a term by its uri) or "replace" (every "find" in a text field becomes value, exactly as typed: { "field": "note", "op": "replace", "find": "old text", "value": "new text" }; each up to 1,000 characters; "find" is plain text, never a pattern; add "matchCase": false to find it in any case and "wholeWords": true to take it only as a whole word). Up to 10 edits a call, each field once; field keys are the template\'s (read_record and list_templates show them). Each record is read and saved at its current version through the ordinary record save, so the same checks, permissions and approval step apply as for update_record. Give check: true first to see what would happen without saving. Each record\'s outcome is listed ("saved", "proposed" when the approval step holds it, "unchanged", "would_save" with check and the fields it would change (a published record under the approval step is then proposed instead), "not_reached" when the call ran out of time first (send those again), or "refused" with why).',
    input_schema: schema(
      {
        recordIds: BATCH_RECORD_IDS,
        edits: {
          type: "array",
          minItems: 1,
          maxItems: 10,
          items: {
            type: "object",
            properties: {
              field: { type: "string", description: "A field key of the records' template." },
              op: { type: "string", enum: ["set", "clear", "add", "remove", "replace"] },
              value: { description: "The value (not for clear; the new text for replace)." },
              find: { type: "string", description: "replace only: the text to look for." },
              matchCase: {
                type: "boolean",
                description: "replace only: false finds the text in any case (default true).",
              },
              wholeWords: {
                type: "boolean",
                description: "replace only: true takes the text only as a whole word.",
              },
            },
            required: ["field", "op"],
          },
          description: "The edits, applied in order to each record.",
        },
        check: CHECK,
        reason: REASON,
      },
      ["recordIds", "edits"],
    ),
    kind: "change",
    summary: (input) => ({
      records: Array.isArray(input.recordIds) ? input.recordIds.length : 0,
      recordIds: idsOf(input.recordIds),
      ...editShape(input.edits),
    }),
    run: async (service, context, input, setting) => {
      // Loaded on first use, so one-request mode's start-up loads no module more (D-273).
      const { batchLimitsFor, editRecords } = await import("./record-batch.js");
      return outcome(
        await editRecords(
          service,
          context,
          {
            recordIds: input.recordIds,
            edits: input.edits,
            ...(input.check === undefined ? {} : { check: input.check }),
            ...(input.reason === undefined ? {} : { reason: input.reason }),
          },
          batchLimitsFor(setting?.servingMode),
        ),
        batchOutcomes,
      );
    },
  },
  {
    name: "change_subject",
    description:
      'Adds a subject (or any value of a list field) to up to 25 records (200 on a server of its own), or takes it out of them (action "remove"), as update_records\' add and remove do. A subject term is { "label": "Lighthouses", "uri": "<the term\'s URI>" }, or a link to an authority { "recordId": "<ID>", "label": "<title>" }; removing matches a link by its recordId and a term by its uri, whatever the label says. Each record is saved through the ordinary record save at its current version (the same checks, permissions and approval step as update_record). Give check: true first to see what would happen.',
    input_schema: schema(
      {
        recordIds: BATCH_RECORD_IDS,
        field: {
          type: "string",
          description: "The list field's key, such as the template's subjects field.",
        },
        value: {
          description: "The subject: a term { label, uri? } or a link { recordId, label }.",
        },
        action: {
          type: "string",
          enum: ["add", "remove"],
          description: "add (the default) or remove.",
        },
        check: CHECK,
        reason: REASON,
      },
      ["recordIds", "field", "value"],
    ),
    kind: "change",
    summary: (input) => ({
      records: Array.isArray(input.recordIds) ? input.recordIds.length : 0,
      recordIds: idsOf(input.recordIds),
      field: str(input, "field").slice(0, 64),
      action: input.action === "remove" ? "remove" : "add",
    }),
    run: async (service, context, input, setting) => {
      if (input.action !== undefined && input.action !== "add" && input.action !== "remove") {
        return refused("invalid_action", "The action is add or remove.");
      }
      const { batchLimitsFor, editRecords } = await import("./record-batch.js");
      return outcome(
        await editRecords(
          service,
          context,
          {
            recordIds: input.recordIds,
            edits: [
              {
                field: input.field,
                op: input.action === "remove" ? "remove" : "add",
                value: input.value,
              },
            ],
            ...(input.check === undefined ? {} : { check: input.check }),
            ...(input.reason === undefined ? {} : { reason: input.reason }),
          },
          batchLimitsFor(setting?.servingMode),
        ),
        batchOutcomes,
      );
    },
  },
  {
    name: "publish_records",
    description:
      'Publishes up to 25 records on the public sites at once (200 on a server of its own), or takes them off (action "withdraw"), each through the ordinary publish or withdraw at its current version: Oculus\'s publish check, the publish permission and the approval step apply as for publish_record, and a record an import marked staff-only is refused (publish it on its own). Give check: true first to see what each would do without changing anything (the check reads each record\'s state and the person\'s rights; the publish check and the approval step answer only when it runs). Each record\'s outcome is listed ("published", "withdrawn", "unchanged", "would_publish" or "would_withdraw" with check, "not_reached" when the call ran out of time first (send those again), or "refused" with why).',
    input_schema: schema(
      {
        recordIds: BATCH_RECORD_IDS,
        action: {
          type: "string",
          enum: ["publish", "withdraw"],
          description: "publish or withdraw.",
        },
        check: CHECK,
        reason: REASON,
      },
      ["recordIds", "action"],
    ),
    kind: "change",
    // Publishing and withdrawing change what the public sees: asked first,
    // as publish_record is. A check changes nothing.
    kindOf: (input) => (input.check === true ? "change" : "risky"),
    summary: (input) => ({
      records: Array.isArray(input.recordIds) ? input.recordIds.length : 0,
      recordIds: idsOf(input.recordIds),
      action: input.action === "withdraw" ? "withdraw" : "publish",
      ...(input.check === true ? { check: true } : {}),
    }),
    run: async (service, context, input, setting) => {
      const { batchLimitsFor, changeRecordStates } = await import("./record-batch.js");
      return outcome(
        await changeRecordStates(
          service,
          context,
          {
            recordIds: input.recordIds,
            action: input.action,
            ...(input.check === undefined ? {} : { check: input.check }),
            ...(input.reason === undefined ? {} : { reason: input.reason }),
          },
          batchLimitsFor(setting?.servingMode),
        ),
        batchOutcomes,
      );
    },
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
    name: "adjust_image",
    description:
      "Turns, flips, crops or tones a digital asset's pictures as Oculus shows them (S-437, D-430): the uploaded file is never changed, and reset: true puts a picture back as uploaded. Give fileId (one picture, from list_files) or all: true (every picture of the item), and one of: steps (rotate_right, rotate_left, rotate_180, flip_horizontal, flip_vertical, applied on top of each picture's adjustments; refused on a cropped picture), adjust (the whole recipe: turns 0 to 3 quarter turns clockwise, flip, angle -45 to 45 degrees clockwise to straighten (cut to the largest upright rectangle inside, S-437d), crop {x, y, width, height} in the turned and straightened picture's pixels, brightness and contrast -100 to 100, levels {black, white, gamma}, invert, greyscale) or reset: true. Without a change it only lists the pictures and their adjustments. A published item's pictures change on the public site at once.",
    input_schema: schema(
      {
        recordId: RECORD_ID,
        fileId: { type: "string", description: "One picture's file ID." },
        all: { type: "boolean", description: "true: every picture of the item." },
        steps: {
          type: "array",
          items: {
            type: "string",
            enum: ["rotate_right", "rotate_left", "rotate_180", "flip_horizontal", "flip_vertical"],
          },
        },
        adjust: { type: "object", description: "The whole recipe." },
        reset: { type: "boolean", description: "true: back as uploaded." },
      },
      ["recordId"],
    ),
    // Listing is a read. A change is asked first every time: a published
    // item's pictures change on the public site at once (D-430), and the
    // input alone can't say whether the item is published (D-434).
    kind: "read",
    kindOf: (input) =>
      ["fileId", "all", "adjust", "steps", "reset"].some((key) => input[key] !== undefined)
        ? "risky"
        : "read",
    riskyInputs: ["fileId", "all", "adjust", "steps", "reset"],
    summary: (input) => ({
      recordId: str(input, "recordId"),
      ...(typeof input.fileId === "string" ? { fileId: input.fileId } : {}),
      ...(input.all === true ? { all: true } : {}),
      ...(Array.isArray(input.steps) ? { steps: input.steps.length } : {}),
      ...(input.adjust !== undefined ? { adjust: true } : {}),
      ...(input.reset === true ? { reset: true } : {}),
    }),
    run: async (service, context, input) => {
      const change: Record<string, unknown> = {};
      for (const key of ["fileId", "all", "adjust", "steps", "reset"]) {
        if (input[key] !== undefined) change[key] = input[key];
      }
      if (Object.keys(change).length === 0) {
        return outcome(await service.imageAdjustments(context, recordIdOf(input)));
      }
      return outcome(await service.setImageAdjustments(context, recordIdOf(input), change));
    },
  },
  {
    name: "set_image_rights",
    description:
      "How large the public may see pictures, and whether a watermark is drawn on them (T-158, D-432): set on a site (siteId) or a record (recordId: an item, a collection or a digital asset); the nearest setting applies to a picture (its own, its item's, its collections', the site's), and the originals stay with staff. largestSide: the longer side in pixels, 200 to 30,000, or null for full size; watermark: { kind: name or logo, position: bottom_right, bottom_left, top_right, top_left or center, opacity: 10 to 100 } or null for none. Give either or both to change them (null for not set here; one left out stays as it is); without either it only reads what is set and what applies.",
    input_schema: schema(
      {
        siteId: SITE_ID,
        recordId: RECORD_ID,
        largestSide: { type: ["integer", "null"], description: "200 to 30,000, or null." },
        watermark: { type: ["object", "null"], description: "The watermark, or null." },
      },
      [],
    ),
    // Reading is a read; a change is asked first: the public sees it at once.
    kind: "read",
    kindOf: (input) =>
      input.largestSide !== undefined || input.watermark !== undefined ? "risky" : "read",
    riskyInputs: ["largestSide", "watermark"],
    summary: (input) => ({
      ...(typeof input.siteId === "string" ? { siteId: input.siteId } : {}),
      ...(typeof input.recordId === "string" ? { recordId: input.recordId } : {}),
      ...(input.largestSide !== undefined ? { largestSide: true } : {}),
      ...(input.watermark !== undefined ? { watermark: true } : {}),
    }),
    run: async (service, context, input) => {
      const target =
        input.siteId !== undefined && input.recordId === undefined
          ? { siteId: input.siteId }
          : input.recordId !== undefined && input.siteId === undefined
            ? { recordId: input.recordId }
            : { both: true };
      if (input.largestSide === undefined && input.watermark === undefined) {
        return outcome(await service.imageRights(context, target));
      }
      // Both are saved together, so one left out is kept as set, never cleared:
      // the public would get pictures without their watermark (S-1500).
      const now = await service.imageRights(context, target);
      if (!now.ok) return outcome(now);
      return outcome(
        await service.setImageRights(context, target, {
          largestSide: input.largestSide === undefined ? now.value.largestSide : input.largestSide,
          watermark: input.watermark === undefined ? now.value.watermark : input.watermark,
        }),
      );
    },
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
    description:
      "Takes a published record off the public sites. Asked without confirm, it says which pages and exhibits use the record (each leaves it out from then on): tell the person.",
    input_schema: schema({ recordId: RECORD_ID, expectedVersion: VERSION, reason: REASON }, [
      "recordId",
      "expectedVersion",
    ]),
    kind: "risky",
    summary: (input) => ({ recordId: str(input, "recordId") }),
    ask: async (service, context, input) =>
      outcome(await service.recordPageUses(context, [input.recordId])),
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
      "Deletes a record (its history stays, and it can be restored for some days). A published record must be withdrawn first. A record with scans or files needs an answer about them from the person, never assumed: files is delete (its scans and their files are deleted too, and come back if it is restored) or keep (its scan records stay in the catalog, no longer tied to it), with seen as the question gave it. Called without files, it deletes nothing and answers the question: how many scans and files, which ones, and seen. All or nothing: if one scan can't go, nothing changes and it says which and why.",
    input_schema: schema(
      {
        recordId: RECORD_ID,
        expectedVersion: VERSION,
        files: {
          type: "string",
          enum: ["delete", "keep"],
          description: "What the person answered about its scans and files. Leave out to be asked.",
        },
        seen: {
          type: "string",
          description: "The question's seen value, with files.",
        },
        reason: REASON,
      },
      ["recordId", "expectedVersion"],
    ),
    kind: "risky",
    summary: (input) => ({
      recordId: str(input, "recordId"),
      ...(input.files === undefined ? {} : { files: str(input, "files").slice(0, 10) }),
    }),
    ask: async (service, context, input) =>
      outcome(await service.askBeforeDeleting(context, recordIdOf(input))),
    run: async (service, context, input) => {
      if (input.files === undefined) {
        const asked = await service.askBeforeDeleting(context, recordIdOf(input));
        if (!asked.ok) return outcome(asked);
        if (asked.value.scanCount > 0 || asked.value.fileCount > 0) {
          return {
            ok: true,
            value: {
              notDone: true,
              next: `Nothing was deleted. Tell the person how many scans and files this record has and which, and ask whether to delete them too${asked.value.canKeep ? ", or keep them in the catalog, no longer tied to it" : " (they can't be kept without it)"}. Then call again with files and seen.`,
              question: asked.value,
            },
          };
        }
      }
      return outcome(
        await service.deleteRecord(context, recordIdOf(input), {
          expectedVersion: num(input, "expectedVersion"),
          ...(input.files === undefined ? {} : { files: input.files as "delete" | "keep" }),
          ...(input.seen === undefined ? {} : { seen: str(input, "seen") }),
          ...reasonOf(input),
        }),
      );
    },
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

  {
    name: "list_deleted_records",
    description:
      "The Deleted list: deleted records you may restore, newest deletion first, each with who deleted it, why, when, and the last moment it can be restored (days says how many days a deletion can be undone here). Pass next as before for the next page.",
    input_schema: schema({
      before: { type: "string", description: "The next value of the page before (optional)." },
      limit: { type: "integer", description: "1 to 200 (optional; 50 by default)." },
    }),
    kind: "read",
    summary: () => ({}),
    run: async (service, context, input) =>
      outcome(
        await service.listDeletedRecords(context, {
          ...(input.before === undefined ? {} : { before: input.before }),
          ...(input.limit === undefined ? {} : { limit: input.limit }),
        }),
      ),
  },
  {
    name: "restore_deleted_record",
    description:
      "Puts a record from the Deleted list (list_deleted_records) back as a draft, with its history and the links that still point at living records; links to records deleted since are dropped and listed (droppedLinks). The scans and files deleted with it come back too, still tied to it. It is never published by this: publishing it again is a separate step. Give check: true first to see what would happen without saving.",
    input_schema: schema({ recordId: RECORD_ID, reason: REASON, check: CHECK }, ["recordId"]),
    kind: "change",
    summary: (input) => ({
      recordId: str(input, "recordId"),
      ...(input.check === true ? { check: true } : {}),
    }),
    run: async (service, context, input) =>
      outcome(
        await service.restoreDeletedRecord(context, recordIdOf(input), {
          ...reasonOf(input),
          ...(input.check === undefined ? {} : { check: input.check }),
        }),
      ),
  },

  // -- Files -----------------------------------------------------------------
  {
    name: "upload_file",
    description:
      "Uploads a file the person added to this conversation (by its attachment name, like a1) to a digital asset record. Make the digital asset first with create_record (kind digital_asset, represents the ID of the record it shows) if there isn't one. The person's browser sends the file when they confirm.",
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
    uploaded: async (service, context, input, id) => {
      const listed = await service.listFiles(context, recordIdOf(input));
      return listed.ok ? listed.value.find((f) => f.id === id) : undefined;
    },
    run: () => Promise.resolve({ ok: false, code: "runs_in_browser", issues: [] }),
  },
  {
    name: "upload_site_media",
    description:
      "Adds an image the person added to this conversation (a1, a2…) to a site's media, for use on its pages, with a text description for people who can't see it. The person's browser sends it when they confirm.",
    input_schema: schema(
      {
        attachment: { type: "string" },
        siteId: SITE_ID,
        description: { type: "string", description: "What the image shows, for screen readers." },
      },
      ["attachment", "siteId", "description"],
    ),
    kind: "upload",
    summary: (input) => ({ siteId: str(input, "siteId"), attachment: str(input, "attachment") }),
    uploaded: async (service, context, input, id) => {
      const listed = await service.listSiteMedia(context, str(input, "siteId"));
      return listed.ok ? listed.value.find((m) => m.id === id) : undefined;
    },
    run: () => Promise.resolve({ ok: false, code: "runs_in_browser", issues: [] }),
  },
  {
    name: "set_site_logo",
    description:
      "Makes an image the person added to this conversation a site's logo, with a text description. The person's browser sends it when they confirm. The new logo shows on the public site at once.",
    input_schema: schema(
      { attachment: { type: "string" }, siteId: SITE_ID, description: { type: "string" } },
      ["attachment", "siteId", "description"],
    ),
    kind: "upload",
    summary: (input) => ({ siteId: str(input, "siteId"), attachment: str(input, "attachment") }),
    uploaded: async (service, context, input, id) => {
      const logo = await service.readSiteLogo(context, str(input, "siteId"));
      return logo.ok && logo.value?.id === id ? logo.value : undefined;
    },
    run: () => Promise.resolve({ ok: false, code: "runs_in_browser", issues: [] }),
  },
  {
    name: "install_theme",
    description:
      "Installs a new theme (system managers only): its key, name, colors and text styles as list_themes shows them. Sites can then choose it.",
    input_schema: schema({ theme: { type: "object" } }, ["theme"]),
    kind: "risky",
    summary: (input) => {
      const key =
        typeof input.theme === "object" && input.theme !== null
          ? (input.theme as Record<string, unknown>).key
          : undefined;
      return { key: typeof key === "string" ? key.slice(0, 64) : "" };
    },
    run: async (service, context, input) =>
      outcome(await service.installTheme(context, input.theme, { expectedRevision: 0 })),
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

  // -- Building the public sites (T-107e): the Design screen's operations ---
  // Design changes are saved as the site's draft (nobody outside sees them)
  // until publish_site_design, which always asks first. Search settings,
  // redirects and news posts are live at once, so they always ask too.
  {
    name: "list_themes",
    description: "The installed themes a site can use.",
    input_schema: schema({}),
    kind: "read",
    summary: () => ({}),
    run: async (service, context) => outcome(await service.listThemes(context)),
  },
  {
    name: "read_site_design",
    description:
      "A site's unpublished design draft (theme, menus, header and footer, field display), what differs from what is live. Of its pages, only how many are new, changed or still marked as drafts: read_site_pages with state 'changed' lists them.",
    input_schema: schema({ siteId: SITE_ID }, ["siteId"]),
    kind: "read",
    summary: (input) => ({ siteId: str(input, "siteId") }),
    run: async (service, context, input) =>
      outcome(await service.readSiteDesign(context, str(input, "siteId"))),
  },
  {
    name: "list_broken_links",
    description:
      "The links on a site's published pages, menus, header and footer that don't work, from the weekly check (T-209c): where each is (place, and the page's name and address), the words it is shown by, where it goes and what is wrong. A web address is listed once it failed twice; not_public is a link to a record or page visitors can't open, which they aren't shown.",
    input_schema: schema({ siteId: SITE_ID }, ["siteId"]),
    kind: "read",
    summary: (input) => ({ siteId: str(input, "siteId") }),
    run: async (service, context, input) =>
      outcome(await service.siteBrokenLinks(context, str(input, "siteId"))),
  },
  {
    name: "read_site_insights",
    description:
      "A site's visitors between two days (T-203): visitors, returning visitors, page views, clicks and forms, against the same number of days before; by day; and the pages, links, sources, campaigns and devices.",
    input_schema: schema(
      {
        siteId: SITE_ID,
        from: { type: "string", description: "The first day, YYYY-MM-DD." },
        to: { type: "string", description: "The last day, YYYY-MM-DD." },
      },
      ["siteId", "from", "to"],
    ),
    kind: "read",
    summary: (input) => ({ siteId: str(input, "siteId") }),
    run: async (service, context, input) =>
      outcome(
        await service.siteInsights(context, {
          siteId: str(input, "siteId"),
          from: str(input, "from"),
          to: str(input, "to"),
        }),
      ),
  },
  {
    name: "read_site_heatmap",
    description:
      "Where visitors click on one public page and how far down they get, on one kind of device: each spot is [part of the page, across 0-39, down 0-39, clicks]; scroll is how many views got 10%, 20% … 100% of the way down.",
    input_schema: schema(
      {
        siteId: SITE_ID,
        page: { type: "string", description: "The page's address on the site, such as /about." },
        device: { type: "string", enum: ["desktop", "tablet", "phone"] },
      },
      ["siteId", "page", "device"],
    ),
    kind: "read",
    summary: (input) => ({ siteId: str(input, "siteId") }),
    run: async (service, context, input) => {
      const read = await service.siteHeatmap(context, {
        siteId: str(input, "siteId"),
        page: str(input, "page"),
        device: str(input, "device"),
      });
      // The most clicked spots: a whole map is more than an answer holds.
      return outcome(
        read.ok
          ? { ok: true, value: { ...read.value, spots: read.value.spots.slice(0, 200) } }
          : read,
      );
    },
  },
  ...(
    [
      [
        "read_site_theme",
        "readSiteTheme",
        "A site's theme and its colors and text styles, as live, with the version.",
      ],
      ["read_site_menus", "readSiteMenus", "A site's menus, live and draft, with the version."],
      [
        "read_site_header_footer",
        "readSiteHeaderFooter",
        "A site's header and footer, with the version.",
      ],
      [
        "read_site_field_display",
        "readSiteFieldDisplay",
        "Which public fields the site's record pages hide.",
      ],
      [
        "read_site_search",
        "readSiteSearch",
        "A site's search-engine and sharing settings, with the version.",
      ],
      ["list_site_news", "listSiteNews", "A site's news posts."],
      [
        "list_site_redirects",
        "listSiteRedirects",
        "A site's redirects from old links (such as old Omeka addresses).",
      ],
    ] as const
  ).map(([name, operation, description]): AssistantTool => ({
    name,
    description,
    input_schema: schema({ siteId: SITE_ID }, ["siteId"]),
    kind: "read",
    summary: (input) => ({ siteId: str(input, "siteId") }),
    run: async (service, context, input) =>
      outcome(
        await (
          service[operation] as (c: unknown, s: unknown) => Promise<ServiceResult<unknown>>
        ).call(service, context, str(input, "siteId")),
      ),
  })),
  ...(
    [
      [
        "save_site_theme_draft",
        "saveSiteThemeDraft",
        "settings",
        "Saves a site's theme choice and colors as its draft (read_site_theme for the shape).",
      ],
      [
        "save_site_menus_draft",
        "saveSiteMenusDraft",
        "menus",
        "Saves a site's menus as its draft (read_site_menus for the shape). A link { type: 'standard', page } goes to a standard page by its key (browse, search, subjects, people, places, collections, about, contact, reading, privacy, terms, accessibility, news, events, books, newspapers, dictionary, lessons, deed, exhibits) and leaves the menu while that page is hidden or not published. more: [{ id, name, items }] holds the secondary menus, by the main menu's rules (id: 'm' and 7 to 15 small letters or digits, the same as long as the menu lives); a nav-menu element whose menu is that ID shows it in the header or on a page. Send back every menu you were given: one left out is removed.",
      ],
      [
        "save_site_header_footer_draft",
        "saveSiteHeaderFooterDraft",
        "document",
        "Saves a site's header and footer as its draft. The main menu always stays in the header (a built header's nav-menu widget): it can be moved and restyled, and a header sent without it gets it back beside the logo. header.picture is the band at the top: { kind: 'icons' (the falling icons, also when it is left out) | 'image' (mediaId, or recordId for a record's own picture while it is public, with description or decorative: true) | 'color' (color: accent, highlight, surface, border, headerBackground or footerBackground) | 'none', height and phoneHeight in pixels (40 to 480), width: 'screen' | 'page', place: 'above' | 'behind' | 'below' }. `pageParts` arranges the pages Oculus draws itself (home, browse, search, subjects, people, places, exhibits, news, events, books, newspapers, dictionary, lessons, deed, item, collection, entity, not_found, password, restricted): each a list of the page's own parts, { part, words, off }, and of headings, text, links and pictures added, { block }. A picture is one of the site's own images: { block: { type: 'media', mediaId, description, caption }, beside: 'left' | 'right' }, on that side of the next part, or on a line of its own without `beside`. List every part of the page: `off: true` leaves one out, and a part that always stays can only move. Left out, the pages stay as they are arranged; null puts them back as they were.",
      ],
      [
        "save_site_field_display_draft",
        "saveSiteFieldDisplayDraft",
        "document",
        "Saves which public fields the site's record pages hide, as its draft.",
      ],
    ] as const
  ).map(([name, operation, key, description]): AssistantTool => ({
    name,
    description: `${description} Nothing changes on the public site until publish_site_design.`,
    input_schema: schema(
      {
        siteId: SITE_ID,
        [key]: {
          type: "object",
          description: "The whole draft part, in the shape the matching read tool shows.",
        },
        expectedVersion: {
          type: "integer",
          description: "The draft's version as read (0 when there is no draft yet).",
        },
        startedFrom: {
          type: "integer",
          description:
            "With no draft yet, the live version you read and changed: refused if another was published since.",
        },
      },
      ["siteId", key, "expectedVersion"],
    ),
    kind: "change",
    summary: (input) => ({ siteId: str(input, "siteId") }),
    run: async (service, context, input) =>
      outcome(
        await (
          service[operation] as (
            c: unknown,
            s: unknown,
            d: unknown,
            o: DraftSaveOptions,
          ) => Promise<ServiceResult<unknown>>
        ).call(service, context, str(input, "siteId"), input[key], {
          expectedVersion: input.expectedVersion,
          ...(input.startedFrom === undefined ? {} : { startedFrom: input.startedFrom }),
        }),
      ),
  })),
  {
    name: "read_site_pages",
    description:
      "Lists a site's pages, global blocks and exhibits, 50 at a time (total says how many there are; pass offset for the next). Each comes with its name, address, whether it is live, drafted or still marked as a draft, its version and its exhibit, not what it holds: read_site_page gives one whole. find looks for words in names and addresses.",
    input_schema: schema(
      {
        siteId: SITE_ID,
        kind: { type: "string", enum: ["page", "global", "exhibit"] },
        find: { type: "string" },
        state: { type: "string", enum: ["all", "live", "draft", "unpublished", "changed"] },
        exhibit: { type: "string", description: "Only the pages of this exhibit, in its order." },
        sort: { type: "string", enum: ["order", "name", "address", "changed"] },
        offset: { type: "integer" },
        limit: { type: "integer", description: "At most 100." },
      },
      ["siteId"],
    ),
    kind: "read",
    summary: (input) => ({ siteId: str(input, "siteId") }),
    run: async (service, context, input) => {
      const asked: Record<string, unknown> = { ...input };
      delete asked.siteId;
      return outcome(await service.listSitePages(context, str(input, "siteId"), asked));
    },
  },
  {
    name: "read_site_page",
    description:
      "One of a site's pages, global blocks or exhibits whole, by its ID: its blocks or elements, as the draft has it, else as is live, with the version to pass when saving it (and what visitors see now, when that differs).",
    input_schema: schema({ siteId: SITE_ID, pageId: { type: "string" } }, ["siteId", "pageId"]),
    kind: "read",
    summary: (input) => ({ siteId: str(input, "siteId") }),
    run: async (service, context, input) =>
      outcome(await service.readSitePage(context, str(input, "siteId"), str(input, "pageId"))),
  },
  {
    name: "save_site_page_draft",
    description:
      "Saves one page, global block or exhibit of a site in its draft, whole (read_site_page first, change what you mean to), or takes one off with remove; the site's other pages stay as they are. hide and show list standard pages to hide from visitors or show again: exhibits, news, events, books, newspapers, dictionary, lessons, deed (hiding exhibits hides only the list of them). Standard pages (About, Contact, Collections, How to read our records and the legal pages) and the elements in a page's `locks` can be changed but not removed. A page with `draft: true` is left out when the design is published. A page with `lesson` ({ grades: { from, to } from 0 for kindergarten to 12, subject, time, goals, activities: [{ title, text }], records: record IDs }) is a lesson for teachers, on the site's Lessons page. An exhibit's pages (its coverPageId, the main page, and its pageIds) are put under the main page's address by themselves; the reply's `moved` says which. An exhibit has its own `header` { blocks, blueprint, picture, back } (back: the words of its link back to the main site), `menu` and `more` (secondary menus), shaped as read_site_header_footer and read_site_menus show the site's; left out for a new exhibit they start as the site's header with a menu of its pages, and `header: 'site'` starts them again. Its menu and the link back always stay in its header; its footer is the site's. `look` { colors, fonts } holds only what it changes of the site's colors and fonts, by the theme's names (not footerBackground or footerText); it needs a header of its own, and colors too low in contrast are refused as a theme's are. read_site_exhibit's siteLook shows the site's. `card` { photos: [{ recordId or mediaId, description, focus: top, middle or bottom }] (at most 6), name, text (at most 160 characters), button, style: top, side or label, tone: dark or light, colors: 'site' } is what people click to open the exhibit, each part left out for its title, summary and first picture; a page's exhibit-card element (settings { which: 'all' or 'chosen', exhibits: [{ exhibit: { link: { type: 'page', pageId: its main page } } }], seconds }) shows it, and fades several. Nothing changes on the public site until publish_site_design, or publish_site_exhibit for an exhibit and its pages.",
    input_schema: schema(
      {
        siteId: SITE_ID,
        kind: { type: "string", enum: ["page", "global", "exhibit"] },
        document: {
          type: "object",
          description: "The page, global block or exhibit whole, as read_site_page shows it.",
        },
        remove: { type: "string", description: "The ID of one to take off, in place of document." },
        expectedVersion: {
          type: "integer",
          description: "Its version as read (0 for a new one, with an ID of your making).",
        },
        hide: { type: "array", items: { type: "string" } },
        show: { type: "array", items: { type: "string" } },
      },
      ["siteId"],
    ),
    kind: "change",
    // Taking one off that was never published leaves nothing of it (S-1500).
    kindOf: (input) => (input.remove === undefined ? "change" : "risky"),
    riskyInputs: ["remove"],
    summary: (input) => ({ siteId: str(input, "siteId") }),
    run: async (service, context, input) => {
      const { document, remove, kind, hide, show } = input;
      const id =
        typeof document === "object" && document !== null
          ? (document as { readonly id?: unknown }).id
          : remove;
      const list = kind === "global" ? "globals" : kind === "exhibit" ? "exhibits" : "pages";
      return outcome(
        await service.saveSitePageChanges(context, str(input, "siteId"), {
          ...(document === undefined ? {} : { [list]: [document] }),
          ...(remove === undefined ? {} : { remove: [remove] }),
          ...(hide === undefined ? {} : { hide }),
          ...(show === undefined ? {} : { show }),
          versions: typeof id === "string" ? { [id]: input.expectedVersion } : {},
        }),
      );
    },
  },
  {
    name: "copy_site_page",
    description:
      "Copies one of a site's pages, or a whole exhibit with its header, menus and pages, as a draft: nobody but staff sees it until it is published. The copy has addresses of its own (the original's with -copy), and links among what was copied lead to the copies. A page's copy is marked as a draft (`draft: true`: save it without that before publishing); one in an exhibit is copied into it. Global blocks are shared, not copied.",
    input_schema: schema(
      {
        siteId: SITE_ID,
        pageId: { type: "string", description: "The page to copy, in place of exhibitId." },
        exhibitId: { type: "string", description: "The exhibit to copy, in place of pageId." },
        title: { type: "string", description: 'The copy\'s title; left out, "Copy of …".' },
      },
      ["siteId"],
    ),
    kind: "change",
    summary: (input) => ({ siteId: str(input, "siteId") }),
    run: async (service, context, input) => {
      const { pageId, exhibitId, title } = input;
      if ((pageId === undefined) === (exhibitId === undefined))
        return refused("invalid_request", "Give pageId or exhibitId, one of them.");
      const options = title === undefined ? {} : { title };
      const site = str(input, "siteId");
      return outcome(
        exhibitId === undefined
          ? await service.copySitePage(context, site, pageId, options)
          : await service.copySiteExhibit(context, site, exhibitId, options),
      );
    },
  },
  {
    name: "discard_site_design_draft",
    description:
      "Throws away a site's unpublished design draft (what is live stays). Pass draftTag, the draft's tag from read_site_design, so a draft someone changed since is not thrown away unseen.",
    input_schema: schema({ siteId: SITE_ID, draftTag: { type: "string" } }, ["siteId"]),
    // What was never published is gone for good, a whole exhibit at times (S-1500).
    kind: "risky",
    summary: (input) => ({ siteId: str(input, "siteId") }),
    run: async (service, context, input) =>
      outcome(
        await service.discardSiteDesignDraft(
          context,
          str(input, "siteId"),
          input.draftTag === undefined ? {} : { expectedDraft: input.draftTag },
        ),
      ),
  },
  {
    name: "publish_site_design",
    description:
      "Publishes a site's design draft: everyone sees it at once. Oculus's accessibility check runs first; serious problems stop it. Warnings stop it too until the person accepts them: the refusal lists them and gives a code to pass as acceptWarnings. Pass draftTag, the draft's tag from read_site_design, so a draft someone changed since is not published unseen.",
    input_schema: schema(
      { siteId: SITE_ID, acceptWarnings: ACCEPT_WARNINGS, draftTag: { type: "string" } },
      ["siteId"],
    ),
    kind: "risky",
    summary: (input) => ({ siteId: str(input, "siteId") }),
    run: async (service, context, input) =>
      publishAccepting(
        (confirm) =>
          service.publishSiteDesign(context, str(input, "siteId"), {
            ...(confirm === undefined ? {} : { confirm }),
            ...(input.draftTag === undefined ? {} : { expectedDraft: input.draftTag }),
          }),
        input.acceptWarnings,
      ),
  },
  {
    name: "read_site_exhibit",
    description:
      "One exhibit of a site whole, by its ID, with how its own draft stands: whether visitors see it, how many of its pages are still marked as drafts (waiting), what else changed, why it can't be published yet (waits), and its tag, which publishing it takes. Each exhibit is drafted and published apart from the site and the other exhibits.",
    input_schema: schema({ siteId: SITE_ID, exhibitId: { type: "string" } }, [
      "siteId",
      "exhibitId",
    ]),
    kind: "read",
    summary: (input) => ({ siteId: str(input, "siteId") }),
    run: async (service, context, input) =>
      outcome(
        await service.readSiteExhibit(context, str(input, "siteId"), str(input, "exhibitId")),
      ),
  },
  {
    name: "start_site_exhibit",
    description:
      "Starts an exhibit on a site, in the draft: a main page at /exhibits/<its name> with an introduction and the list of the exhibit's pages (both always stay on it), a first page under it, a plain header with no picture and a menu of its own. `layout` is how the first page starts: plain (the default), photo_essay, timeline, map_tour, one_object or cards (one photo and its story at a time), each with places to fill in, marked by [square brackets]. The reply is the exhibit as read_site_exhibit shows it; read and save its pages with read_site_page and save_site_page_draft. Visitors see nothing of it until publish_site_exhibit.",
    input_schema: schema(
      {
        siteId: SITE_ID,
        title: { type: "string" },
        layout: {
          type: "string",
          enum: ["plain", "photo_essay", "timeline", "map_tour", "one_object", "cards"],
        },
      },
      ["siteId", "title"],
    ),
    kind: "change",
    summary: (input) => ({ siteId: str(input, "siteId") }),
    run: async (service, context, input) =>
      outcome(
        await service.startSiteExhibit(
          context,
          str(input, "siteId"),
          str(input, "title"),
          input.layout,
        ),
      ),
  },
  {
    name: "send_site_exhibit_for_review",
    description:
      "Tells the site's managers an exhibit is ready to be looked at and published, with a note if there is something to say. For whoever may edit it; someone who was given only this exhibit can't publish it themselves. It can still be changed while it waits. The exhibit's `review` says where that stands, and holds the note of a manager who sent it back.",
    input_schema: schema(
      {
        siteId: SITE_ID,
        exhibitId: { type: "string" },
        note: { type: "string" },
        draftTag: { type: "string" },
      },
      ["siteId", "exhibitId"],
    ),
    kind: "change",
    summary: (input) => ({ siteId: str(input, "siteId") }),
    run: async (service, context, input) =>
      outcome(
        await service.sendSiteExhibitForReview(
          context,
          str(input, "siteId"),
          str(input, "exhibitId"),
          {
            ...(input.note === undefined ? {} : { note: input.note }),
            ...(input.draftTag === undefined ? {} : { expectedDraft: input.draftTag }),
          },
        ),
      ),
  },
  {
    name: "return_site_exhibit",
    description:
      "Sends an exhibit that waits for review back to whoever edits it, with a note saying what to change (site managers only). To accept it, use publish_site_exhibit.",
    input_schema: schema(
      { siteId: SITE_ID, exhibitId: { type: "string" }, note: { type: "string" } },
      ["siteId", "exhibitId", "note"],
    ),
    kind: "change",
    summary: (input) => ({ siteId: str(input, "siteId") }),
    run: async (service, context, input) =>
      outcome(
        await service.returnSiteExhibit(context, str(input, "siteId"), str(input, "exhibitId"), {
          note: input.note,
        }),
      ),
  },
  {
    name: "publish_site_exhibit",
    description:
      "Publishes one exhibit and its pages, and nothing else of the site: everyone sees it at once. The accessibility check runs as for publish_site_design. Warnings stop it too until the person accepts them: the refusal lists them and gives a code to pass as acceptWarnings. Pass draftTag, the exhibit's tag from read_site_exhibit, so a draft someone changed since is not published unseen.",
    input_schema: schema(
      {
        siteId: SITE_ID,
        exhibitId: { type: "string" },
        acceptWarnings: ACCEPT_WARNINGS,
        draftTag: { type: "string" },
      },
      ["siteId", "exhibitId"],
    ),
    kind: "risky",
    summary: (input) => ({ siteId: str(input, "siteId") }),
    run: async (service, context, input) =>
      publishAccepting(
        (confirm) =>
          service.publishSiteExhibit(context, str(input, "siteId"), str(input, "exhibitId"), {
            ...(confirm === undefined ? {} : { confirm }),
            ...(input.draftTag === undefined ? {} : { expectedDraft: input.draftTag }),
          }),
        input.acceptWarnings,
      ),
  },
  {
    name: "unpublish_site_exhibit",
    description:
      "Takes a published exhibit and its pages off the public site, keeping all of it as a draft (staff can also move one to Past exhibits in Oculus). Its addresses then answer as page not found, and links to it are left out.",
    input_schema: schema(
      { siteId: SITE_ID, exhibitId: { type: "string" }, draftTag: { type: "string" } },
      ["siteId", "exhibitId"],
    ),
    kind: "risky",
    summary: (input) => ({ siteId: str(input, "siteId") }),
    run: async (service, context, input) =>
      outcome(
        await service.unpublishSiteExhibit(
          context,
          str(input, "siteId"),
          str(input, "exhibitId"),
          input.draftTag === undefined ? {} : { expectedDraft: input.draftTag },
        ),
      ),
  },
  {
    name: "discard_site_exhibit_draft",
    description:
      "Throws away one exhibit's unpublished changes, its pages' with them. One that isn't on the site goes to the Trash whole, where staff can put it back for 30 days. Pass draftTag, the exhibit's tag from read_site_exhibit.",
    input_schema: schema(
      { siteId: SITE_ID, exhibitId: { type: "string" }, draftTag: { type: "string" } },
      ["siteId", "exhibitId"],
    ),
    // What was never published is gone for good, a whole exhibit at times (S-1500).
    kind: "risky",
    summary: (input) => ({ siteId: str(input, "siteId") }),
    run: async (service, context, input) =>
      outcome(
        await service.discardSiteExhibitDraft(
          context,
          str(input, "siteId"),
          str(input, "exhibitId"),
          input.draftTag === undefined ? {} : { expectedDraft: input.draftTag },
        ),
      ),
  },
  {
    name: "save_site_search",
    description: "Saves a site's search-engine and sharing settings (live at once).",
    input_schema: schema(
      { siteId: SITE_ID, settings: { type: "object" }, expectedVersion: { type: "integer" } },
      ["siteId", "settings", "expectedVersion"],
    ),
    kind: "risky",
    summary: (input) => ({ siteId: str(input, "siteId") }),
    run: async (service, context, input) =>
      outcome(
        await service.saveSiteSearch(context, str(input, "siteId"), input.settings, {
          expectedVersion: input.expectedVersion,
        }),
      ),
  },
  {
    name: "save_site_redirect",
    description:
      "Adds a redirect from an old link to a new address on the site (mode create), or changes where one goes (mode replace). Live at once.",
    input_schema: schema(
      {
        siteId: SITE_ID,
        from: { type: "string" },
        to: { type: "string" },
        mode: { type: "string", enum: ["create", "replace"] },
      },
      ["siteId", "from", "to", "mode"],
    ),
    kind: "risky",
    summary: (input) => ({ siteId: str(input, "siteId") }),
    run: async (service, context, input) =>
      outcome(
        await service.saveSiteRedirect(
          context,
          str(input, "siteId"),
          { from: input.from, to: input.to },
          { mode: input.mode === "replace" ? "replace" : "create" },
        ),
      ),
  },
  {
    name: "save_news_post",
    description:
      "Saves a site news post: a new one (postId omitted, expectedVersion 0) or the next version of one. Its state decides whether it is public; one dated ahead is public from that day on.",
    input_schema: schema(
      {
        siteId: SITE_ID,
        postId: { type: "string" },
        post: {
          type: "object",
          description: "The post's fields and its state, as list_site_news shows them.",
        },
        expectedVersion: { type: "integer" },
      },
      ["siteId", "post", "expectedVersion"],
    ),
    kind: "risky",
    summary: (input) => ({ siteId: str(input, "siteId"), postId: str(input, "postId") }),
    run: async (service, context, input) =>
      outcome(
        await service.saveNewsPost(
          context,
          str(input, "siteId"),
          typeof input.postId === "string" ? input.postId : null,
          input.post,
          { expectedVersion: input.expectedVersion },
        ),
      ),
  },

  // -- The people a site names in public (T-201, D-730) ------------------------
  {
    name: "list_site_people",
    description:
      "The people a site names in public (archivists, volunteers, staff, board), its groups, and each profile with the fields that show (`profile.show`) and whether it shows at all (`listed`).",
    input_schema: schema({ siteId: SITE_ID }, ["siteId"]),
    kind: "read",
    summary: (input) => ({ siteId: str(input, "siteId") }),
    run: async (service, context, input) =>
      outcome(await service.sitePersonnel(context, str(input, "siteId"))),
  },
  {
    name: "save_site_person",
    description:
      "Adds someone to a site's public people (profileId omitted, expectedVersion 0) or changes their profile. It gives no access. A listed person's name and group are public at once; every other field is public only when named in profile.show: turn one on only when the person asked for it.",
    input_schema: schema(
      {
        siteId: SITE_ID,
        profileId: { type: "string" },
        person: {
          type: "object",
          description:
            "{ type (a group's key), userId? (the account it belongs to), listed?, profile }, as list_site_people shows them.",
        },
        expectedVersion: { type: "integer" },
      },
      ["siteId", "person", "expectedVersion"],
    ),
    kind: "risky",
    summary: (input) => ({ siteId: str(input, "siteId"), profileId: str(input, "profileId") }),
    run: async (service, context, input) =>
      outcome(
        await service.savePersonnelProfile(
          context,
          str(input, "siteId"),
          typeof input.profileId === "string" ? input.profileId : null,
          input.person,
          { expectedVersion: input.expectedVersion },
        ),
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
    description:
      "Makes a new site in the organization (system managers only). publicPath is the name in its public address on shared hosting (<admin address>/<publicPath>/): lower-case letters, digits and single hyphens, at most 40; left out, one is made from the site's name; null for none. First ask the person which look it should have, from list_themes' choices; once it is made, save that with save_site_theme_draft and publish only the theme. Without one it has the usual gray and orange look.",
    input_schema: schema(
      {
        name: { type: "string" },
        publicPath: { type: ["string", "null"] },
      },
      ["name"],
    ),
    kind: "risky",
    summary: () => ({}),
    run: async (service, context, input, setting) =>
      outcome(
        await service.createSite(
          context,
          {
            organizationId: context.organizationId,
            name: str(input, "name"),
            ...(input.publicPath === undefined ? {} : { publicPath: input.publicPath }),
          },
          {
            fixed: setting?.pathSites?.fixed ?? [],
            starter: true,
            suggest: setting?.pathSites !== undefined,
          },
        ),
        // Where visitors find it, or that it has none and what to do (S-198).
        (site) => ({
          ...site,
          ...addressFor(setting, site.organizationId, site.id, site.publicPath),
        }),
      ),
  },
  {
    name: "set_site_public_path",
    description:
      "Gives a site its public address on shared hosting (<admin address>/<publicPath>/), or takes it away with null (system managers only). Old links to its former name are sent on to the new one.",
    input_schema: schema({ siteId: SITE_ID, publicPath: { type: ["string", "null"] } }, [
      "siteId",
      "publicPath",
    ]),
    kind: "risky",
    // No values in the log (D-210); whether the address is taken away is shown.
    summary: (input) => ({
      siteId: str(input, "siteId"),
      removesAddress: input.publicPath === null,
    }),
    run: async (service, context, input, setting) =>
      outcome(
        await service.setSitePublicPath(
          context,
          {
            organizationId: context.organizationId,
            siteId: str(input, "siteId"),
            // Left out is refused by the service, never read as "take it away".
            ...(input.publicPath === undefined ? {} : { publicPath: input.publicPath }),
          },
          { fixed: setting?.pathSites?.fixed ?? [] },
        ),
        (value) => ({
          ...value,
          ...addressFor(setting, value.organizationId, value.siteId, value.publicPath),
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
