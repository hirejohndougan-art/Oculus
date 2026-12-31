/**
 * A row of tabs that slides sideways on a phone (S-3650): the open tab is
 * brought to the middle of its row, and the row says on which sides there is
 * more, by fading there. `key` changes with the page
 * and the tabs. Only the row scrolls, never the page.
 */
import { useEffect, useRef, type RefObject } from "react";

export function useTabInSight<T extends HTMLElement>(key: string): RefObject<T | null> {
  const row = useRef<T>(null);
  useEffect(() => {
    const el = row.current;
    if (el === null) return;
    const more = () => {
      const past = Math.abs(el.scrollLeft);
      const left = el.scrollWidth - el.clientWidth - past;
      const start = past > 4 ? "transparent, #000 40px" : "#000";
      const end = left > 4 ? "#000 calc(100% - 40px), transparent" : "#000";
      el.style.maskImage =
        past > 4 || left > 4 ? `linear-gradient(to right, ${start}, ${end})` : "none";
    };
    const settle = () => {
      const tab = el.querySelector("[aria-current]");
      if (tab !== null) {
        const a = tab.getBoundingClientRect();
        const b = el.getBoundingClientRect();
        el.scrollLeft += (a.left + a.right - b.left - b.right) / 2;
      }
      more();
    };
    settle();
    // The letters' own widths, once their font is here; and a phone turned round.
    let gone = false;
    void (document as Partial<Document>).fonts?.ready.then(() => {
      if (!gone) settle();
    });
    el.addEventListener("scroll", more, { passive: true });
    window.addEventListener("resize", settle);
    return () => {
      gone = true;
      el.removeEventListener("scroll", more);
      window.removeEventListener("resize", settle);
    };
  }, [key]);
  return row;
}
