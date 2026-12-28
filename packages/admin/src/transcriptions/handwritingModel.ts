/** What the handwriting screens share (T-217). */

/** Core's HANDWRITING_SET_PAGES: the pages of one set. */
export const SET_PAGES = 10;

export type State = "waiting" | "draft" | "approved" | "rejected";
export type Box = readonly [number, number, number, number];

export interface Errors {
  readonly characters: number;
  readonly wrongCharacters: number;
  readonly words: number;
  readonly wrongWords: number;
}

export interface Page {
  readonly id: string;
  readonly version: number;
  readonly state: State;
  readonly recordId: string;
  readonly recordTitle: string;
  readonly shownTitle: string | null;
  readonly fileName: string;
  readonly addedAt: string;
  readonly engine: string | null;
  readonly readAt: string | null;
  readonly reviewedAt: string | null;
  readonly note: string | null;
  readonly errors: Errors | null;
}

export interface Pages {
  readonly pages: readonly Page[];
  readonly counts: Readonly<Record<State, number>>;
  readonly engines: readonly (Errors & { readonly engine: string; readonly pages: number })[];
  readonly canPublish: boolean;
}

export interface Corrected {
  readonly from: number | null;
  readonly text: string;
}

export interface Draft extends Page {
  readonly width?: number;
  readonly height?: number;
  readonly lines?: readonly { readonly text: string; readonly box: Box; readonly sure?: number }[];
  readonly corrected?: readonly Corrected[] | null;
}

export interface PageView {
  readonly page: Draft;
  readonly current: { readonly text: string; readonly public: boolean } | null;
  readonly canPublish: boolean;
}

/** The item a page is of, or the record its picture is on. */
export const titleOf = (page: Page): string => page.shownTitle ?? page.recordTitle;

/** "8.3": how many of each hundred were wrong. */
export function ofHundred(wrong: number, all: number): string {
  return (all === 0 ? 0 : (100 * wrong) / all).toLocaleString(undefined, {
    maximumFractionDigits: 1,
  });
}

/** The part of the picture a line is on, with a little around it. */
export function stripOf(box: Box, width: number, height: number): Box {
  const [x, y, w, h] = box;
  const pad = Math.round(h * 0.35);
  const left = Math.max(0, x - pad);
  const top = Math.max(0, y - pad);
  return [left, top, Math.min(width, x + w + pad) - left, Math.min(height, y + h + pad) - top];
}
