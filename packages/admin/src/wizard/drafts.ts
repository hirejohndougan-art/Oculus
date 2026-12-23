/**
 * Unfinished wizards on the server (T-179, D-385): a wizard's answers are
 * saved after every step through `PUT /api/wizard-drafts/:id`, listed by
 * `GET /api/wizard-drafts` and deleted when the wizard is finished or
 * thrown away. Saves are made one after another, each from the version the
 * last one gave, so two quick steps never conflict with each other.
 *
 * Nothing is kept in the browser's storage: a draft may hold staff-only
 * answers, and the server keeps it for its owner alone.
 */
import { api } from "../api";
import type { WizardPosition } from "./model";
import { t } from "../i18n";

export interface WizardDraftSummary {
  readonly id: string;
  readonly wizard: string;
  readonly label: string;
  readonly version: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface WizardDraftContents extends WizardPosition {
  readonly answers: Readonly<Record<string, unknown>>;
}

export interface WizardDraftView extends WizardDraftSummary {
  readonly contents: WizardDraftContents;
}

export function listWizardDrafts(siteId: string): Promise<{ drafts: WizardDraftSummary[] }> {
  return api<{ drafts: WizardDraftSummary[] }>("/api/wizard-drafts", { site: siteId });
}

export async function readWizardDraft(siteId: string, id: string): Promise<WizardDraftView> {
  const reply = await api<{ draft: WizardDraftView }>(
    `/api/wizard-drafts/${encodeURIComponent(id)}`,
    { site: siteId },
  );
  return reply.draft;
}

export function deleteWizardDraft(siteId: string, id: string, version: number): Promise<unknown> {
  return api(`/api/wizard-drafts/${encodeURIComponent(id)}?version=${String(version)}`, {
    method: "DELETE",
    site: siteId,
  });
}

/**
 * One wizard's draft on the server: `save` after each step (queued, so the
 * saves happen in order), `discard` when finished. `version` 0 means not
 * saved yet.
 */
export class WizardDraftKeeper {
  private chain: Promise<void> = Promise.resolve();
  private gone = false;

  constructor(
    readonly siteId: string,
    readonly wizard: string,
    readonly id: string,
    private version = 0,
  ) {}

  /** The version the server last gave (0: not saved yet). */
  get savedVersion(): number {
    return this.version;
  }

  /** Saves the answers after the saves already asked for; rejects if this one fails. */
  save(label: string, contents: WizardDraftContents): Promise<void> {
    const next = this.chain.then(async () => {
      if (this.gone) return;
      const reply = await api<{ draft: { version: number } }>(
        `/api/wizard-drafts/${encodeURIComponent(this.id)}`,
        {
          method: "PUT",
          site: this.siteId,
          body: {
            wizard: this.wizard,
            label: label.trim().slice(0, 200) || t("admin.wizard.drafts.untitled"),
            contents,
            expectedVersion: this.version,
          },
        },
      );
      this.version = reply.draft.version;
    });
    // A failed save doesn't stop the next one being tried.
    this.chain = next.catch(() => undefined);
    return next;
  }

  /** Deletes the draft once the saves asked for are done (nothing to do if never saved). */
  discard(): Promise<void> {
    const next = this.chain.then(async () => {
      this.gone = true;
      if (this.version === 0) return;
      await deleteWizardDraft(this.siteId, this.id, this.version);
      this.version = 0;
    });
    this.chain = next.catch(() => undefined);
    return next;
  }
}
