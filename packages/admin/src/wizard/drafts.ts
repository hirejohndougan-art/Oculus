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
import { ApiError, api } from "../api";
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

/** A value as text with its keys in order, so two copies of the same answers read the same. */
function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) =>
    typeof v === "object" && v !== null && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : v,
  );
}

/** Whether a save may have reached the server though its answer didn't come back. */
function unanswered(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 0 || error.status >= 500);
}

/**
 * One wizard's draft on the server: `save` after each step (queued, so the
 * saves happen in order), `discard` when finished. `version` 0 means not
 * saved yet.
 */
export class WizardDraftKeeper {
  private chain: Promise<void> = Promise.resolve();
  private gone = false;
  /** The answers of a save whose reply never came: they may be saved or not. */
  private unsure: string | undefined;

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
      await this.settle();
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
      ).catch((error: unknown) => {
        if (unanswered(error)) this.unsure = canonical(contents);
        throw error;
      });
      this.version = reply.draft.version;
    });
    // A failed save doesn't stop the next one being tried.
    this.chain = next.catch(() => undefined);
    return next;
  }

  /**
   * After a save whose reply was lost, asks which version the server has:
   * without it every later save would be refused as another tab's (S-2027).
   * Only a draft holding the very answers sent is taken as that save.
   */
  private async settle(): Promise<void> {
    if (this.unsure === undefined) return;
    const sent = this.unsure;
    try {
      const now = await readWizardDraft(this.siteId, this.id);
      if (now.wizard === this.wizard && canonical(now.contents) === sent) {
        this.version = now.version;
      }
    } catch (error) {
      // Never saved: still at the version it was. Anything else is asked again next time.
      if (!(error instanceof ApiError && error.status === 404)) throw error;
    }
    this.unsure = undefined;
  }

  /** Deletes the draft once the saves asked for are done (nothing to do if never saved). */
  discard(): Promise<void> {
    const next = this.chain.then(async () => {
      this.gone = true;
      await this.settle();
      if (this.version === 0) return;
      await deleteWizardDraft(this.siteId, this.id, this.version);
      this.version = 0;
    });
    this.chain = next.catch(() => undefined);
    return next;
  }
}
