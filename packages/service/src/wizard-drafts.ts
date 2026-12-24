/**
 * Unfinished wizards (T-179, D-385): a guided wizard's answers, saved after
 * every step and listed so its person can pick it up later.
 *
 * **Whose:** a draft is its owner's alone, on the working site; nobody else
 * lists, reads, changes or deletes it (a system manager neither: it may hold
 * staff-only answers about a donor). One that isn't the reader's answers as
 * a missing one. **Who keeps one:** a person who may do what some wizard does
 * on the working site: make or change records, log donations and deeds
 * (S-931b), or add people. Nothing here saves a record: the wizard saves it
 * through the ordinary routes at the end, which check it.
 *
 * STAFF ONLY.
 */
import {
  grantPermissions,
  isRecordId,
  issue,
  type Permission,
  type SiteId,
  type UserId,
} from "@oculus/core";
import {
  MAX_OWN_WIZARD_DRAFTS,
  isWizardKey,
  validateWizardDraftContents,
  wizardDraftLabel,
  type WizardDraftContents,
} from "@oculus/core/wizard-drafts";
import {
  countOwnWizardDrafts,
  deleteWizardDraft,
  insertWizardDraft,
  listWizardDrafts,
  readWizardDraft,
  updateWizardDraft,
  wizardDraftIdTaken,
  type StoredWizardDraft,
} from "@oculus/db/on-demand";
import { RecordAccess, notPermitted, readAccess } from "./access.js";
import { hasOnly, own } from "./admin.js";
import type { SiteRunner } from "./authorities.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

/** A draft as listed: what it is and when it was last saved, never its answers. */
export interface WizardDraftSummary {
  readonly id: string;
  readonly wizard: string;
  readonly label: string;
  readonly version: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

/** A draft as read: with its answers. */
export interface WizardDraftView extends WizardDraftSummary {
  readonly contents: WizardDraftContents;
}

export interface WizardDraftOperations {
  /** The person's own drafts on the working site, newest first. */
  listWizardDrafts(context: unknown): Promise<ServiceResult<readonly WizardDraftSummary[]>>;
  readWizardDraft(context: unknown, id: unknown): Promise<ServiceResult<WizardDraftView>>;
  /**
   * Saves a draft: `{ wizard, label, contents, expectedVersion }`, new
   * (`expectedVersion` 0) or the person's own on the working site.
   */
  saveWizardDraft(
    context: unknown,
    id: unknown,
    input: unknown,
  ): Promise<ServiceResult<WizardDraftView>>;
  deleteWizardDraft(
    context: unknown,
    id: unknown,
    expectedVersion: unknown,
  ): Promise<ServiceResult<null>>;
}

function refusal(path: (string | number)[], code: string, message: string): ServiceRefusal {
  return { ok: false, issues: [issue(path, code, message)] };
}

const MISSING = (): ServiceRefusal =>
  refusal(["id"], "unknown_wizard_draft", "There is no such unfinished wizard.");

const CONFLICT = (): ServiceRefusal =>
  refusal(
    ["expectedVersion"],
    "version_conflict",
    "This wizard was saved since, perhaps in another tab. Open it again from the list.",
  );

function summary(draft: StoredWizardDraft): WizardDraftSummary {
  return Object.freeze({
    id: draft.id,
    wizard: draft.wizard,
    label: draft.label,
    version: draft.version,
    createdAt: draft.createdAt,
    updatedAt: draft.updatedAt,
  });
}

function view(draft: StoredWizardDraft): WizardDraftView {
  const checked = validateWizardDraftContents(draft.contents);
  // A stored draft always passed this check; one that no longer does (a
  // later, stricter core) opens empty at its first step rather than failing.
  const contents: WizardDraftContents = checked.ok
    ? checked.value
    : Object.freeze({ step: "start", answers: Object.freeze({}), notSure: Object.freeze([]) });
  return Object.freeze({ ...summary(draft), contents });
}

type Who = Parameters<Parameters<SiteRunner>[2]>[1];
type Tx = Parameters<Parameters<SiteRunner>[2]>[0];

/** What a wizard does (S-931b): any of these on the site lets the person keep an unfinished one. */
const WIZARD_WORK: readonly Permission[] = [
  "records.create",
  "records.edit",
  "donors.edit",
  "site.people",
];

/**
 * The person and the working site, when they work there and (`creating`)
 * may do what some wizard does there (a scoped grant counts, as the site's
 * abilities say): make or change records, log donations, or add people; a
 * refusal otherwise.
 */
async function keeper(
  tx: Tx,
  who: Who,
  creating = false,
): Promise<{ ok: true; user: UserId; site: SiteId } | ServiceRefusal> {
  const access = await readAccess(tx, who.organizationId, who.actor);
  if (!access.ok) return access;
  const site = who.siteId;
  if (site === null) {
    return refusal(
      ["context", "siteId"],
      "site_required",
      "Unfinished wizards are kept per site: name the working site.",
    );
  }
  const checker = new RecordAccess(tx, who.organizationId, access.value, "read");
  if (!(await checker.worksOn(site))) {
    return refusal(["context", "siteId"], "unknown_site", "There is no such site.");
  }
  const mayCreate =
    access.value.systemManager ||
    access.value.grants.some(
      (g) =>
        (g.siteId === null || g.siteId === site) &&
        grantPermissions(g).some((p) => WIZARD_WORK.includes(p)),
    );
  // Saving needs a right some wizard uses; listing, reading and deleting
  // one's own drafts don't, so a person who lost it can still clear them.
  if (creating && !mayCreate) return notPermitted();
  return { ok: true, user: access.userId, site };
}

function versionOf(value: unknown): number | undefined {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value < 2 ** 31 - 1
    ? value
    : undefined;
}

export function wizardDraftOperations(run: SiteRunner): WizardDraftOperations {
  return {
    async listWizardDrafts(context) {
      return run("listWizardDrafts", context, async (tx, who) => {
        const k = await keeper(tx, who);
        if (!k.ok) return k;
        const list = await listWizardDrafts(tx, who.organizationId, k.user, k.site);
        return { ok: true, value: Object.freeze(list.map(summary)) };
      });
    },

    async readWizardDraft(context, id) {
      return run("readWizardDraft", context, async (tx, who) => {
        const k = await keeper(tx, who);
        if (!k.ok) return k;
        if (typeof id !== "string" || !isRecordId(id)) return MISSING();
        const draft = await readWizardDraft(tx, {
          organizationId: who.organizationId,
          ownerId: k.user,
          siteId: k.site,
          id,
        });
        if (draft === undefined) return MISSING();
        return { ok: true, value: view(draft) };
      });
    },

    async saveWizardDraft(context, id, input) {
      return run(
        "saveWizardDraft",
        context,
        async (tx, who): Promise<ServiceResult<WizardDraftView>> => {
          const k = await keeper(tx, who, true);
          if (!k.ok) return k;
          if (typeof id !== "string" || !isRecordId(id)) {
            return refusal(["id"], "invalid_id", "A draft's ID is a lowercase version 4 UUID.");
          }
          if (!hasOnly(input, ["wizard", "label", "contents", "expectedVersion"])) {
            return refusal(
              [],
              "invalid_wizard_draft",
              "A wizard draft is { wizard, label, contents, expectedVersion }.",
            );
          }
          const wizard = own(input, "wizard");
          if (!isWizardKey(wizard)) {
            return refusal(["wizard"], "invalid_wizard", "Name the wizard by its key.");
          }
          const label = wizardDraftLabel(own(input, "label"));
          if (label === undefined) {
            return refusal(
              ["label"],
              "invalid_label",
              "The label is one line of 1 to 200 characters.",
            );
          }
          const contents = validateWizardDraftContents(own(input, "contents"));
          if (!contents.ok) {
            return {
              ok: false,
              issues: contents.issues.map((i) => ({ ...i, path: ["contents", ...i.path] })),
            };
          }
          const expected = versionOf(own(input, "expectedVersion"));
          if (expected === undefined) {
            return refusal(
              ["expectedVersion"],
              "invalid_version",
              "Name the version you started from: 0 for a new draft.",
            );
          }
          const key = { organizationId: who.organizationId, ownerId: k.user, siteId: k.site, id };
          const existing = await readWizardDraft(tx, key, { lock: true });
          if (existing === undefined) {
            if (expected !== 0) return MISSING();
            // Someone else's draft (or one on another site) with this ID:
            // answered as a conflict, never naming whose it is.
            if (await wizardDraftIdTaken(tx, who.organizationId, id)) return CONFLICT();
            if (
              (await countOwnWizardDrafts(tx, who.organizationId, k.user, k.site)) >=
              MAX_OWN_WIZARD_DRAFTS
            ) {
              return refusal(
                ["id"],
                "too_many_wizard_drafts",
                `You keep ${String(MAX_OWN_WIZARD_DRAFTS)} unfinished wizards on this site already: finish or delete one first.`,
              );
            }
            const made = await insertWizardDraft(tx, {
              ...key,
              wizard,
              label,
              contents: contents.value,
            });
            if (made === undefined) return CONFLICT();
            return { ok: true, value: view(made) };
          }
          if (existing.wizard !== wizard) {
            return refusal(["wizard"], "wrong_wizard", "This draft belongs to another wizard.");
          }
          if (existing.version !== expected) return CONFLICT();
          const saved = await updateWizardDraft(tx, key, {
            label,
            contents: contents.value,
            version: expected,
          });
          if (saved === undefined) return CONFLICT();
          return { ok: true, value: view(saved) };
        },
      );
    },

    async deleteWizardDraft(context, id, expectedVersion) {
      return run("deleteWizardDraft", context, async (tx, who): Promise<ServiceResult<null>> => {
        const k = await keeper(tx, who);
        if (!k.ok) return k;
        if (typeof id !== "string" || !isRecordId(id)) return MISSING();
        const key = { organizationId: who.organizationId, ownerId: k.user, siteId: k.site, id };
        const existing = await readWizardDraft(tx, key, { lock: true });
        if (existing === undefined) return MISSING();
        if (existing.version !== expectedVersion) return CONFLICT();
        await deleteWizardDraft(tx, key);
        return { ok: true, value: null };
      });
    },
  };
}
