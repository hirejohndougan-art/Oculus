export interface KeptElement {
  readonly id: string;
  /** Why it can't be removed, in the person's language. */
  readonly why: string;
}
export function lostKept(
  kept: readonly KeptElement[] | undefined,
  after: readonly object[],
  before?: readonly object[],
): KeptElement | undefined;
export function keptIn(
  kept: readonly KeptElement[] | undefined,
  el: object | null | undefined,
): KeptElement | undefined;
