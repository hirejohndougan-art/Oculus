/**
 * One link of a stored document sent somewhere else, or taken off (S-2860):
 * `linksIn`'s counterpart, over the same shape wherever a link is kept.
 * Core checks what comes of it before anything is saved.
 */
import type { FoundLink } from "./link-checks.js";

type Target = Pick<FoundLink, "kind" | "target">;
/** Where it goes instead; null takes the link off. */
export type LinkTo =
  | { readonly type: "url"; readonly url: string }
  | { readonly type: "page"; readonly pageId: string };

const FIELD = { url: "url", record: "recordId", page: "pageId" } as const;
const GONE = Symbol("gone");
/** What is beside a link in the page builder's own wrapper of one, and says nothing alone. */
const SAYS = ["label", "text", "title", "name", "type", "widget", "widgetType", "elType"];

export function changeLink(
  document: unknown,
  { kind, target }: Target,
  to: LinkTo | null,
): { readonly document: unknown; readonly changed: number } {
  let changed = 0;
  const visit = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(visit).filter((v) => v !== GONE);
    if (typeof value !== "object" || value === null) return value;
    const node = value as Readonly<Record<string, unknown>>;
    if (node.type === kind && node[FIELD[kind]] === target) {
      changed += 1;
      return to ?? GONE;
    }
    const next = new Map<string, unknown>();
    let lost = false;
    for (const [key, held] of Object.entries(node)) {
      const now = visit(held);
      if (now === GONE) lost = true;
      else next.set(key, now);
    }
    // A list of links with none left goes too.
    const { type, items } = node;
    const left = next.get("items");
    if (type === "links" && Array.isArray(items) && Array.isArray(left)) {
      if (items.length > 0 && left.length === 0) return GONE;
    }
    if (!lost) return Object.fromEntries(next);
    // A menu's item with a drop-down stays as its heading; any other labelled link is its label.
    const children = next.get("children");
    if (typeof node.label === "string" && !(Array.isArray(children) && children.length > 0)) {
      return GONE;
    }
    // The words of a text stay; a wrapper with nothing else to say goes with its link.
    return SAYS.some((key) => typeof next.get(key) === "string") || next.has("children")
      ? Object.fromEntries(next)
      : GONE;
  };
  const out = visit(document);
  return { document: out === GONE ? undefined : out, changed };
}
