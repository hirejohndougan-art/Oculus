/**
 * The sources of a page (S-2750; John, 2026-12-27: "it needs to
 * automatically add the sources when you add from the oculus archives"):
 * the entries someone typed, then one for each picture and record on the
 * page that brings its own. Those are worked out as the page is drawn, so an
 * entry comes with its picture, goes with it, and is never for something
 * visitors can't see.
 */
import { text } from "./css.js";
import { entries } from "./draw-content.js";
import {
  escapeText,
  linkAttributes,
  newTab,
  sourceHref,
  sourceHtml,
  type Draw,
  type DrawSite,
  type PageSource,
} from "./draw-parts.js";
import type { LinkValue, PageElement, PictureValue, Settings } from "./types.js";

export const PAGE_SOURCES_WIDGET = "page-sources";

/** The widgets that show one record, chosen by its name; a film strip shows several. */
const RECORD_WIDGETS: ReadonlySet<string> = new Set([
  "featured-record",
  "postcard",
  "recording",
  "file-download",
]);

/** The pictures anywhere in a value: only a picture names a record or a site picture and no type. */
function picturesIn(value: unknown, out: PictureValue[]): void {
  if (Array.isArray(value)) {
    for (const one of value) picturesIn(one, out);
  } else if (typeof value === "object" && value !== null) {
    const v = value as Settings;
    if (v.type === undefined && (typeof v.recordId === "string" || typeof v.mediaId === "string"))
      out.push(v as unknown as PictureValue);
    else for (const one of Object.values(v)) picturesIn(one, out);
  }
}

const recordOf = (value: unknown): string | undefined => {
  const link = (value as LinkValue | undefined)?.link;
  return link?.type === "record" ? link.recordId : undefined;
};

/** What the page's pictures and records bring to its list, in the page's order, each once; none without a list. */
export function pageSources(
  elements: readonly PageElement[],
  site: Pick<DrawSite, "link" | "picture" | "recordTitle">,
): readonly PageSource[] {
  const found = new Map<string, PageSource>();
  const lists: string[] = [];
  const add = (key: string, words: string, href: string | undefined) => {
    if (words.trim() === "" || found.has(key)) return;
    found.set(key, { words: words.trim(), ...(href === undefined ? {} : { href }) });
  };
  const record = (recordId: string | undefined, typed: string) => {
    if (recordId === undefined) return;
    // One that isn't public here has no address, and isn't named.
    const href = site.link({ type: "record", recordId });
    if (href !== undefined) add(recordId, typed || (site.recordTitle?.(recordId) ?? ""), href);
  };
  const visit = (list: readonly PageElement[]) => {
    for (const element of list) {
      const s = element.settings;
      if (s._draft === "yes") continue;
      const pictures: PictureValue[] = [];
      picturesIn(s, pictures);
      for (const chosen of pictures) {
        const picture = site.picture(chosen);
        if (picture === undefined) continue;
        add(
          chosen.recordId ?? chosen.mediaId,
          chosen.entry ?? picture.source?.entry ?? "",
          sourceHref(chosen, picture, site),
        );
      }
      if (element.elType !== "widget") visit(element.elements);
      else if (element.widgetType === PAGE_SOURCES_WIDGET) lists.push(element.id);
      else if (RECORD_WIDGETS.has(element.widgetType)) record(recordOf(s.record), text(s.entry));
      else if (element.widgetType === "filmstrip")
        for (const frame of entries(s.frames)) record(recordOf(frame.record), "");
    }
  };
  visit(elements);
  return lists.length > 0 ? [...found.values()] : [];
}

/** Whether a page's list has anything in it, typed or brought. */
export const hasSources = (settings: Settings, sources: readonly PageSource[]): boolean =>
  sources.length > 0 || entries(settings.entries).some((e) => text(e.text).trim() !== "");

export const SOURCE_DRAWS: Readonly<Record<string, Draw>> = {
  [PAGE_SOURCES_WIDGET](s, site) {
    const typed = entries(s.entries).flatMap((e) => {
      const words = text(e.text).trim();
      if (words === "") return [];
      const link = linkAttributes(e.link, site);
      const href = link?.href;
      return typeof href === "string"
        ? [`${sourceHtml({ words, href })}${newTab(link ?? {}, site)}`]
        : [escapeText(words)];
    });
    const all = [...typed, ...(site.sources ?? []).map(sourceHtml)];
    const heading = text(s.heading).trim();
    const title = heading ? `<h2 class="bpb-sources__title">${escapeText(heading)}</h2>` : "";
    if (all.length === 0)
      return site.editor
        ? `<div class="bpb-sources">${title}<div class="bpb-empty-widget">${escapeText(site.words.noSources ?? "")}</div></div>`
        : "";
    return `<div class="bpb-sources">${title}<ol class="bpb-sources__list">${all.map((one) => `<li>${one}</li>`).join("")}</ol></div>`;
  },
};
