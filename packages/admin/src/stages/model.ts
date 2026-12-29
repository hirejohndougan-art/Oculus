/**
 * Working stages in the admin (T-193b; the routes are T-193a, D-470): the
 * shapes the staff API answers, its queries, and the plain helpers the
 * screens share (a set as edited in a form, and back; which stage a key
 * names; the checks a refused move failed, by field). The server decides
 * every move and every check: these only shape what is shown and sent.
 *
 * STAFF ONLY. Every value is data, shown as text.
 */
import { useQuery } from "@tanstack/react-query";
import { ApiError, api, problemText } from "../api";
import { t } from "../i18n";
import { issuesIn } from "../records/model";

export interface WorkStage {
  readonly key: string;
  readonly label: string;
  readonly movers: readonly string[];
  readonly requiredFields: readonly string[];
  readonly needsImage: boolean;
  readonly note?: string;
}

export interface StageSetDefinition {
  readonly label: string;
  readonly appliesTo: { readonly kind: string; readonly recordType?: string };
  readonly stages: readonly WorkStage[];
}

/** A stage set as listed, with how many records of the reader's sites wait in each stage. */
export interface StageSetView {
  readonly id: string;
  readonly version: number;
  readonly updatedAt: string;
  readonly definition: StageSetDefinition;
  readonly counts: Readonly<Record<string, number>>;
}

export interface StageEvent {
  readonly occurredAt: string;
  readonly setId: string;
  readonly from: string | null;
  readonly to: string | null;
  readonly actorId: string | null;
  readonly actorName: string | null;
  readonly note: string | null;
}

/** `GET /api/records/:id/stage`. */
export interface RecordStageView {
  readonly set: { readonly id: string; readonly definition: StageSetDefinition } | null;
  readonly stage: {
    readonly setId: string;
    readonly key: string;
    readonly enteredAt: string;
  } | null;
  readonly canMoveTo: readonly string[];
  readonly canLeave: boolean;
  readonly history: readonly StageEvent[];
}

export interface StageQueueEntry {
  readonly id: string;
  readonly kind: string;
  readonly title: string;
  readonly workflowState: string;
  readonly stageKey: string;
  readonly enteredAt: string;
}

export interface StageQueue {
  readonly records: readonly StageQueueEntry[];
  readonly next?: string;
}

export interface BatchStageResult {
  readonly moved: number;
  readonly refused: readonly {
    readonly id: string;
    readonly issues: readonly {
      path: readonly (string | number)[];
      code: string;
      message: string;
    }[];
  }[];
  readonly hidden: number;
  readonly next?: string;
}

export const stageSetsKey = ["stage-sets"] as const;
export const recordStageKey = (recordId: string) => ["record-stage", recordId] as const;
export const stageQueueKey = (setId: string, mine: boolean) =>
  ["stage-queue", setId, mine] as const;

/** The organization's stage sets, with counts for the sites the reader sees. */
export function useStageSets(siteId?: string) {
  return useQuery({
    queryKey: stageSetsKey,
    queryFn: async () =>
      (
        await api<{ sets: StageSetView[] }>(
          "/api/stage-sets",
          siteId === undefined ? {} : { site: siteId },
        )
      ).sets,
    retry: false,
  });
}

/** The record kinds a set may apply to, with the words shown for each. */
export const STAGE_KINDS = [
  "object",
  "archival_unit",
  "digital_asset",
  "agent",
  "place",
  "event",
] as const;

export function kindLabel(kind: string): string {
  return (STAGE_KINDS as readonly string[]).includes(kind) ? t(`stages.kind.${kind}`) : kind;
}

/** The label of a set's stage, or the key itself when the set no longer has it. */
export function stageLabel(definition: StageSetDefinition | undefined, key: string | null): string {
  if (key === null) return t("stages.none");
  return definition?.stages.find((s) => s.key === key)?.label ?? key;
}

/** One stage as the form holds it: lists as comma-separated text. */
export interface StageDraft {
  /** Whether the set has it already: its key is kept then (S-1987). */
  readonly kept?: boolean;
  readonly key: string;
  readonly label: string;
  readonly movers: string;
  readonly requiredFields: string;
  readonly needsImage: boolean;
  readonly note: string;
}

export interface StageSetDraft {
  readonly label: string;
  readonly kind: string;
  readonly recordType: string;
  readonly stages: readonly StageDraft[];
}

export const EMPTY_STAGE: StageDraft = {
  key: "",
  label: "",
  movers: "",
  requiredFields: "",
  needsImage: false,
  note: "",
};

export function draftOf(definition: StageSetDefinition | undefined): StageSetDraft {
  if (definition === undefined) {
    return { label: "", kind: "object", recordType: "", stages: [EMPTY_STAGE] };
  }
  return {
    label: definition.label,
    kind: definition.appliesTo.kind,
    recordType: definition.appliesTo.recordType ?? "",
    stages: definition.stages.map((s) => ({
      kept: true,
      key: s.key,
      label: s.label,
      movers: s.movers.join(", "),
      requiredFields: s.requiredFields.join(", "),
      needsImage: s.needsImage,
      note: s.note ?? "",
    })),
  };
}

function list(text: string): string[] {
  return text
    .split(",")
    .map((x) => x.trim())
    .filter((x) => x !== "");
}

/**
 * A key made from a stage's label, for a new stage whose key was left
 * blank: lowercase letters, digits and underscores, starting with a letter.
 */
export function keyFromLabel(label: string): string {
  const base = label
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^[^a-z]+/, "")
    .replace(/_+$/, "")
    .slice(0, 40)
    .replace(/_+$/, "");
  return base === "" ? "stage" : base;
}

/** What a save sends as the definition. The server checks it again. */
export function definitionOf(draft: StageSetDraft): StageSetDefinition {
  // Every key given, wherever it comes in the list: one made from a name is never one of them.
  const used = new Set(draft.stages.map((s) => s.key.trim()).filter((key) => key !== ""));
  const stages = draft.stages.map((s) => {
    let key = s.key.trim();
    if (key === "") {
      const base = keyFromLabel(s.label);
      key = base;
      for (let n = 2; used.has(key); n += 1) key = `${base.slice(0, 36)}_${String(n)}`;
    }
    used.add(key);
    const note = s.note.trim();
    return {
      key,
      label: s.label.trim(),
      movers: list(s.movers),
      requiredFields: list(s.requiredFields),
      needsImage: s.needsImage,
      ...(note === "" ? {} : { note }),
    };
  });
  const recordType = draft.recordType.trim();
  return {
    label: draft.label.trim(),
    appliesTo: { kind: draft.kind, ...(recordType === "" ? {} : { recordType }) },
    stages,
  };
}

/** A stage list with one stage moved up (-1) or down (+1); unchanged at either end. */
export function moveStage<T>(items: readonly T[], index: number, by: -1 | 1): readonly T[] {
  const to = index + by;
  if (index < 0 || index >= items.length || to < 0 || to >= items.length) return items;
  const out = [...items];
  const [item] = out.splice(index, 1);
  if (item !== undefined) out.splice(to, 0, item);
  return out;
}

/** The checks a refused move failed: the fields to fill, and whether an image is missing. */
export function failedChecks(error: unknown): {
  readonly fields: readonly string[];
  readonly image: boolean;
} {
  if (!(error instanceof ApiError)) return { fields: [], image: false };
  const issues = issuesIn(error.body);
  return {
    fields: issues
      .filter((i) => i.code === "missing_field" && typeof i.path[1] === "string")
      .map((i) => String(i.path[1])),
    image: issues.some((i) => i.code === "needs_image"),
  };
}

/** The words for a refusal: the server's messages, or the general ones. */
export function stageErrorText(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 403) return t("stages.refused");
    if (error.status === 409 || error.status === 412) return t("stages.changed");
    const words = issuesIn(error.body).map((i) => i.message);
    if (words.length > 0) return words.join(" ");
  }
  return problemText(error);
}

/** A new stage set's ID: a lowercase version 4 UUID, as the server asks. */
export function newStageSetId(): string {
  return crypto.randomUUID().toLowerCase();
}
