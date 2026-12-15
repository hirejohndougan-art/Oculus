/**
 * TK and BC Labels and Notices on records through the service (T-173a;
 * core: `@oculus/core/cultural-labels`; storage: migration 0509). Loaded
 * on first use, never at start-up.
 *
 * **Who.**
 * - *Reading* a record's Labels takes being able to see the record.
 * - *Setting* them (the whole list, replaced) takes being able to edit or
 *   publish the record while it isn't published, as changing its rights
 *   statement does. On a published record the change is before the public
 *   at once, so it takes `records.publish` where the record is and passes
 *   the deployment's `mayChangePublicOutput` ("publish"), as publishing
 *   does.
 *
 * Labels inform; they hide nothing (a cultural protocol does, T-172). Every
 * change is logged with the list as it was made, who and when.
 */
import { isRecordId, issue, type OrganizationId, type RecordId, type UserId } from "@oculus/core";
import {
  culturalLabelKind,
  validateRecordLabels,
  type CulturalLabelFamily,
} from "@oculus/core/cultural-labels";
import { lockRecord, readRecordPlace, readWorkflowState, type Queryable } from "@oculus/db";
import {
  readRecordLabelHistory,
  readRecordLabels,
  writeRecordLabels,
  type StoredLabelChange,
} from "@oculus/db/on-demand";
import { RecordAccess, editPermissions, noSuchRecord, readAccess } from "./access.js";
import { hasOnly, own, type Runner } from "./admin.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

/** One Label or Notice on a record, with its name. */
export interface RecordLabelView {
  readonly code: string;
  readonly family: CulturalLabelFamily;
  readonly name: string;
  readonly abbreviation: string;
  readonly community: string;
  readonly text: string;
  readonly language: string | null;
  readonly projectId: string | null;
}

/** A record's Labels and Notices, and what the person may do. */
export interface RecordLabelsView {
  readonly recordId: RecordId;
  readonly labels: readonly RecordLabelView[];
  /** When the list was last set (UTC), or null when it has none. */
  readonly setAt: string | null;
  /** Whether the person may change them. */
  readonly canChange: boolean;
}

export interface CulturalLabelOperations {
  /** A record's TK and BC Labels and Notices. */
  recordLabels(context: unknown, recordId: unknown): Promise<ServiceResult<RecordLabelsView>>;
  /** Replaces a record's Labels and Notices: `{ labels: [...] }` (an empty list takes them all off). */
  setRecordLabels(
    context: unknown,
    recordId: unknown,
    request: unknown,
  ): Promise<ServiceResult<RecordLabelsView>>;
  /** The changes of a record's Labels, newest first (those who may change them). */
  recordLabelHistory(
    context: unknown,
    recordId: unknown,
  ): Promise<ServiceResult<readonly StoredLabelChange[]>>;
}

function refusal(path: (string | number)[], code: string, message: string): ServiceRefusal {
  return { ok: false, issues: [issue(path, code, message)] };
}

const NOT_PERMITTED = (): ServiceRefusal =>
  refusal([], "not_permitted", "You don't have permission to do this.");

type Hook = (
  tx: Queryable,
  request: {
    readonly organizationId: OrganizationId;
    readonly actor: string;
    readonly recordId: RecordId;
    readonly change: "publish";
  },
) => Promise<ServiceRefusal | undefined>;

export function culturalLabelOperations(
  run: Runner,
  mayChangePublicOutput?: Hook,
): CulturalLabelOperations {
  /** The record under its row lock, and whether the person may change its Labels. */
  async function recordFor(
    tx: Queryable,
    who: { organizationId: OrganizationId; actor: string },
    recordId: unknown,
    mode: "read" | "write",
  ): Promise<
    | { ok: true; recordId: RecordId; userId: UserId; published: boolean; changes: boolean }
    | ServiceRefusal
  > {
    if (!isRecordId(recordId)) {
      return refusal(["recordId"], "invalid_id", "A record ID is a lowercase version 4 UUID.");
    }
    const access = await readAccess(tx, who.organizationId, who.actor, { lock: true });
    if (!access.ok) return access;
    const checker = new RecordAccess(tx, who.organizationId, access.value, mode);
    await checker.settle();
    if (
      (await lockRecord(
        tx,
        who.organizationId,
        recordId,
        mode === "write" ? "no_key_update" : "share",
      )) === undefined
    ) {
      return noSuchRecord();
    }
    const place = await readRecordPlace(tx, who.organizationId, recordId);
    if (place === undefined) return noSuchRecord();
    const position = {
      kind: place.kind,
      id: recordId,
      parentId: place.parentId,
      represents: place.represents,
      siteId: place.siteId,
    };
    const seen = await checker.onRecord(position, []);
    if (seen) return seen;
    const publishes = (await checker.onRecord(position, ["records.publish"])) === undefined;
    const edits = (await checker.onRecord(position, [], editPermissions(place.kind))) === undefined;
    const published =
      (await readWorkflowState(tx, who.organizationId, recordId))?.state === "published";
    return {
      ok: true,
      recordId,
      userId: access.userId,
      published,
      changes: published ? publishes : publishes || edits,
    };
  }

  async function view(
    tx: Queryable,
    organizationId: OrganizationId,
    found: { recordId: RecordId; changes: boolean },
  ): Promise<RecordLabelsView> {
    const stored = await readRecordLabels(tx, organizationId, found.recordId);
    const labels: RecordLabelView[] = [];
    for (const label of stored.labels) {
      const kind = culturalLabelKind(label.code);
      if (kind === undefined) continue;
      labels.push(
        Object.freeze({
          code: kind.code,
          family: kind.family,
          name: kind.name,
          abbreviation: kind.abbreviation,
          community: label.community,
          text: label.text,
          language: label.language,
          projectId: label.projectId,
        }),
      );
    }
    return Object.freeze({
      recordId: found.recordId,
      labels: Object.freeze(labels),
      setAt: stored.setAt,
      canChange: found.changes,
    });
  }

  return {
    recordLabels(context, recordId) {
      return run("recordLabels", context, async (tx, who) => {
        const found = await recordFor(tx, who, recordId, "read");
        if (!found.ok) return found;
        return { ok: true, value: await view(tx, who.organizationId, found) };
      });
    },

    setRecordLabels(context, recordId, request) {
      return run("setRecordLabels", context, async (tx, who) => {
        if (!hasOnly(request, ["labels"]) || own(request, "labels") === undefined) {
          return refusal(
            ["request"],
            "invalid_request",
            "Give { labels: [...] }: the record's whole list of Labels and Notices.",
          );
        }
        const checked = validateRecordLabels(own(request, "labels"));
        if (!checked.ok) {
          return {
            ok: false,
            issues: checked.issues.map((i) => ({ ...i, path: ["labels", ...i.path] })),
          };
        }
        const found = await recordFor(tx, who, recordId, "write");
        if (!found.ok) return found;
        if (!found.changes) return NOT_PERMITTED();
        if (found.published) {
          const hook = await mayChangePublicOutput?.(tx, {
            organizationId: who.organizationId,
            actor: who.actor,
            recordId: found.recordId,
            change: "publish",
          });
          if (hook) return hook;
        }
        await writeRecordLabels(
          tx,
          who.organizationId,
          found.recordId,
          checked.value,
          found.userId,
        );
        return { ok: true, value: await view(tx, who.organizationId, found) };
      });
    },

    recordLabelHistory(context, recordId) {
      return run("recordLabelHistory", context, async (tx, who) => {
        const found = await recordFor(tx, who, recordId, "read");
        if (!found.ok) return found;
        if (!found.changes) return NOT_PERMITTED();
        return {
          ok: true,
          value: await readRecordLabelHistory(tx, who.organizationId, found.recordId),
        };
      });
    },
  };
}
