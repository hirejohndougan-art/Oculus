/**
 * The keys of a row of ARIA tabs (S-562, shared with the record editor's
 * tabs, S-620): the arrows, Home and End move the focus along the row (the
 * way the page reads in right-to-left languages too); Space opens the tab, as
 * Enter already does for a link.
 */
import type { KeyboardEvent } from "react";

export function tabRowKeys(event: KeyboardEvent<HTMLElement>): void {
  const tabs = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]'));
  const at = tabs.indexOf(event.target as HTMLElement);
  if (at < 0) return;
  const rtl = getComputedStyle(event.currentTarget).direction === "rtl";
  const forward = rtl ? "ArrowLeft" : "ArrowRight";
  const back = rtl ? "ArrowRight" : "ArrowLeft";
  let next: number | undefined;
  if (event.key === forward) next = (at + 1) % tabs.length;
  else if (event.key === back) next = (at - 1 + tabs.length) % tabs.length;
  else if (event.key === "Home") next = 0;
  else if (event.key === "End") next = tabs.length - 1;
  else if (event.key === " ") {
    event.preventDefault();
    tabs[at]?.click();
    return;
  }
  if (next === undefined) return;
  event.preventDefault();
  tabs[next]?.focus();
}
