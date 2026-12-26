/**
 * An exhibit's review as the admin asks for it (T-207f): sent to a site
 * manager by whoever may edit it, or back with a note. The server says
 * which of them a person may do.
 */
import { api } from "../api";

/** Where a review stands. */
export interface ExhibitReview {
  readonly state: "sent" | "returned";
  readonly by: string;
  readonly at: string;
  readonly note?: string;
  readonly changedSince: boolean;
}

const at = (siteId: string, exhibitId: string) =>
  `/api/sites/${encodeURIComponent(siteId)}/exhibits/${encodeURIComponent(exhibitId)}`;

/** Sends an exhibit for review as it is now (`tag`: as it was seen, when it was). */
export async function sendExhibit(
  siteId: string,
  exhibitId: string,
  { note, tag }: { readonly note?: string; readonly tag?: string },
): Promise<void> {
  const seen =
    tag ?? (await api<{ exhibit: { readonly tag: string } }>(at(siteId, exhibitId))).exhibit.tag;
  await api(`${at(siteId, exhibitId)}/review`, {
    body: note === undefined || note.trim() === "" ? {} : { note },
    ifMatchDraft: seen,
  });
}

/** Sends it back to whoever edits it, saying what to change. */
export function returnExhibit(
  siteId: string,
  exhibitId: string,
  note: string,
  tag: string,
): Promise<unknown> {
  return api(`${at(siteId, exhibitId)}/return`, { body: { note }, ifMatchDraft: tag });
}
