export interface KeptElement {
  readonly id: string;
  /** Why it can't be removed, in the person's language. */
  readonly why: string;
}
export function lostKept(
  kept: readonly KeptElement[] | undefined,
  elements: readonly object[],
): KeptElement | undefined;
