/**
 * Enter in a look-up inside the record's own form (S-1835): it looks up, and
 * never saves the record, as a form would by itself. A barcode reader ends
 * every number it reads with Enter.
 */
import type { KeyboardEvent } from "react";

export function onEnter(work: () => void): (event: KeyboardEvent) => void {
  return (event) => {
    if (event.key !== "Enter" || !(event.target instanceof HTMLInputElement)) return;
    // Enter that ends a word being composed is the keyboard's own.
    if (event.nativeEvent.isComposing) return;
    event.preventDefault();
    work();
  };
}
