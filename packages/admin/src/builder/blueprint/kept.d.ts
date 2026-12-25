export interface KeptElement {
  /** Left out for a header's main menu, whichever element it is. */
  readonly id?: string;
  readonly mainMenu?: true;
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
export function keptNow(
  kept: readonly KeptElement[] | undefined,
  elements: readonly object[],
): readonly { readonly id: string; readonly why: string }[];
