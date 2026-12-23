// What is wrong with a screen on a phone (T-093's check), shared by the
// tests that open screens at phone width.
import type { Page } from "@playwright/test";

/**
 * What is wrong with the screen as it is: the page wider than the phone
 * (naming the widest parts that stick out), and titles or labels in lists
 * and tables broken inside a word (`word-break: break-all` or
 * `overflow-wrap: anywhere`).
 */
export async function measure(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const problems: string[] = [];
    const width = document.documentElement.clientWidth;
    const scroll = document.documentElement.scrollWidth;
    if (scroll > width + 1) {
      const wide: string[] = [];
      for (const element of Array.from(document.querySelectorAll<HTMLElement>("body *"))) {
        const box = element.getBoundingClientRect();
        if (box.width === 0 || box.right <= width + 1) continue;
        // Only the outermost part that sticks out, not each of its children.
        const parent = element.parentElement;
        if (
          parent !== null &&
          parent !== document.body &&
          parent.getBoundingClientRect().right > width + 1
        )
          continue;
        let hidden = false;
        for (let up = element.parentElement; up !== null; up = up.parentElement) {
          const style = getComputedStyle(up);
          if (style.overflowX !== "visible" && up.getBoundingClientRect().right <= width + 1) {
            hidden = true;
            break;
          }
        }
        if (hidden) continue;
        const name =
          element.tagName.toLowerCase() +
          (element.className && typeof element.className === "string"
            ? `.${element.className.split(" ")[0] ?? ""}`
            : "");
        wide.push(`${name} to ${String(Math.round(box.right))} px`);
        if (wide.length >= 4) break;
      }
      // Nothing outermost found (the part is inside a box that clips it but
      // still lets the page scroll): name the deepest parts that stick out.
      if (wide.length === 0) {
        const deep = Array.from(document.querySelectorAll<HTMLElement>("body *")).filter(
          (element) =>
            element.children.length === 0 &&
            element.getBoundingClientRect().width > 0 &&
            element.getBoundingClientRect().right > width + 1,
        );
        for (const element of deep.slice(0, 4)) {
          wide.push(
            `${element.tagName.toLowerCase()} “${element.textContent.trim().slice(0, 20)}” to ${String(Math.round(element.getBoundingClientRect().right))} px`,
          );
        }
      }
      problems.push(
        `the page is ${String(scroll)} px wide on a ${String(width)} px screen: ${wide.join("; ")}`,
      );
    }
    for (const element of Array.from(
      document.querySelectorAll<HTMLElement>(
        "main th, main td, main h1, main h2, main h3, main a, main dt, main dd, main label, main li",
      ),
    )) {
      const style = getComputedStyle(element);
      if (style.wordBreak === "break-all" || style.overflowWrap === "anywhere") {
        problems.push(`“${element.textContent.slice(0, 30)}” may break inside a word`);
        break;
      }
    }
    // Controls shorter than a fingertip (44 px, WCAG 2.5.5's size).
    const small: string[] = [];
    for (const element of Array.from(
      document.querySelectorAll<HTMLElement>(
        "main button, main select, main input:not([type=hidden]):not([type=checkbox]):not([type=radio])",
      ),
    )) {
      const box = element.getBoundingClientRect();
      if (box.width === 0 || box.height === 0) continue;
      // React Aria's hidden native select (for autofill) is no tap target.
      if (element.closest('[aria-hidden="true"]') !== null) continue;
      if (box.height < 43.5) {
        small.push(
          `${element.tagName.toLowerCase()} “${(element.textContent || (element.getAttribute("aria-label") ?? "")).trim().slice(0, 20)}” ${String(Math.round(box.height))} px`,
        );
      }
    }
    if (small.length > 0) problems.push(`small controls: ${small.slice(0, 5).join("; ")}`);
    return problems;
  });
}
