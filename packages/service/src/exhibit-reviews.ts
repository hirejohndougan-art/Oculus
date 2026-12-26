/**
 * An exhibit's review (T-207f, D-1061): someone who may edit it sends it, a
 * site manager publishes it or sends it back with a note. It can still be
 * changed while it waits, and says so (`changedSince`). Loaded on demand;
 * the caller has checked who asks.
 */
import { issue, textProblem, type OrganizationId, type SiteId, type UserId } from "@oculus/core";
import type { Queryable } from "@oculus/db";
import { writeExhibitReview } from "@oculus/db/on-demand";
import type { ServiceRefusal } from "./service.js";
import { readExhibit, type SiteExhibitView } from "./site-exhibits.js";

const refusal = (path: string, code: string, message: string): ServiceRefusal => ({
  ok: false,
  issues: [issue([path], code, message)],
});

/** The most characters of a note to whoever reviews, or edits, an exhibit. */
export const MAX_REVIEW_NOTE = 2000;

/** A note as typed: its words, undefined for none, or why it can't be kept. */
export function readReviewNote(
  value: unknown,
): { readonly ok: true; readonly note: string | undefined } | ServiceRefusal {
  if (value === undefined || value === null) return { ok: true, note: undefined };
  const words = typeof value === "string" ? value.trim() : undefined;
  if (words === "") return { ok: true, note: undefined };
  const problem =
    words === undefined
      ? "is text"
      : words.length > MAX_REVIEW_NOTE
        ? `is at most ${String(MAX_REVIEW_NOTE)} characters`
        : textProblem(words);
  return problem === undefined
    ? { ok: true, note: words }
    : refusal("note", "invalid_note", `The note ${problem}.`);
}

/** Says an exhibit is ready to be looked at, and gives it as it is then. */
export async function sendForReview(
  tx: Queryable,
  org: OrganizationId,
  site: SiteId,
  exhibit: SiteExhibitView,
  note: unknown,
  by: UserId,
): Promise<{ readonly ok: true; readonly value: SiteExhibitView } | ServiceRefusal> {
  const read = readReviewNote(note);
  if (!read.ok) return read;
  if (exhibit.nothing) {
    return refusal(
      "exhibitId",
      "nothing_to_publish",
      "This exhibit has no changes for a site manager to publish.",
    );
  }
  return reviewed(tx, org, site, exhibit, { state: "sent", by, note: read.note });
}

/** Sends one back to its editors, saying what to change. */
export async function sendBack(
  tx: Queryable,
  org: OrganizationId,
  site: SiteId,
  exhibit: SiteExhibitView,
  note: unknown,
  by: UserId,
): Promise<{ readonly ok: true; readonly value: SiteExhibitView } | ServiceRefusal> {
  const read = readReviewNote(note);
  if (!read.ok) return read;
  if (read.note === undefined) {
    return refusal("note", "required", "Say what should change before it is published.");
  }
  if (exhibit.review?.state !== "sent") {
    return refusal("exhibitId", "not_in_review", "This exhibit isn't waiting for review.");
  }
  return reviewed(tx, org, site, exhibit, { state: "returned", by, note: read.note });
}

async function reviewed(
  tx: Queryable,
  org: OrganizationId,
  site: SiteId,
  exhibit: SiteExhibitView,
  review: Omit<Parameters<typeof writeExhibitReview>[4], "tag">,
): Promise<{ readonly ok: true; readonly value: SiteExhibitView }> {
  await writeExhibitReview(tx, org, site, exhibit.id, { ...review, tag: exhibit.tag });
  const now = await readExhibit(tx, org, site, exhibit.id);
  if (now === undefined) throw new Error("An exhibit in review is gone.");
  return { ok: true, value: now };
}
