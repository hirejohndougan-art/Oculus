/**
 * What a design form's save starts from (S-1459a): the draft it was opened
 * with or last saved, or, with none, the live version it shows. Kept from
 * when the form was opened, never taken from what is read again behind it,
 * so a newer draft or publish of someone else's is refused as a conflict and
 * never written over unseen.
 */
import { useState } from "react";
import { api } from "../api";

/** A draft of a part of the design, or none: its version and the live version it was made from. */
type Draft = { readonly version: number; readonly basedOn: number } | null;

/** The draft's version, or the live one (undefined: not known, so not checked). */
export type DraftStart = { readonly draft: number } | { readonly live: number | undefined };

/** For a form that takes all it sends from what was read last. */
export function draftStartOf(
  draft: { readonly version: number } | null,
  live: number | undefined,
): DraftStart {
  return draft === null ? { live } : { draft: draft.version };
}

/** For a form that keeps what it was opened with: `saved` is told of each save of its own. */
export function useDraftStart(
  draft: Draft,
  live: number | undefined,
): { readonly start: DraftStart; readonly saved: (draft: NonNullable<Draft>) => void } {
  const [known, setKnown] = useState<{ readonly draft: Draft; readonly live: number | undefined }>({
    draft,
    live,
  });
  const start: DraftStart =
    known.draft === null
      ? { live: known.live }
      : // Published here since (a publish is refused when the draft isn't the one seen): what the
        // form holds is the live version after the one the draft was made from.
        draft === null
        ? { live: known.draft.basedOn + 1 }
        : { draft: known.draft.version };
  return {
    start,
    saved: (now) => {
      setKnown({ draft: { version: now.version, basedOn: now.basedOn }, live: undefined });
    },
  };
}

/** Saves a part of a site's design (`theme`, `menus`, `header-footer`, `field-display`) as its draft. */
export function saveDraftPart<T>(
  siteId: string,
  part: string,
  body: unknown,
  start: DraftStart,
): Promise<T> {
  const at = `/api/sites/${encodeURIComponent(siteId)}/design/${part}`;
  return api<T>(at, {
    method: "PUT",
    body,
    ...("draft" in start
      ? { ifMatch: start.draft }
      : { ifNoneMatch: true, liveVersion: start.live }),
  });
}
