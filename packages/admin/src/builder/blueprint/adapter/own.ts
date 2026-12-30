/**
 * Oculus's own widgets on the canvas (T-199e): recently added, forms, the
 * menu … need the site's records and menus, so the server draws them, with
 * the public page's own code. Asked for once per widget and setting, all of
 * a page's in one request; until then, and for a site with no public
 * address, the canvas says what goes there.
 */
import {
  ALL_WIDGETS,
  widgetNameOf,
  type PageElement,
  type WidgetElement,
} from "@oculus/core/blueprint";
import { api } from "../../../api";
import type { SiteThemeView } from "../../../sitedesign/types";
import { isPart, type EditedSite, type Target } from "./site";

interface Preview {
  readonly html: string | null;
  readonly css: string;
  /** The look it is made with; none for a site with no public address. */
  readonly look?: SiteThemeView["effective"];
  readonly baseSize?: number;
  readonly origin?: string;
  /** With `around`: the styles of a header and footer made in the page builder. */
  readonly aroundCss?: string;
}

const isOwn = (element: PageElement): element is WidgetElement =>
  element.elType === "widget" &&
  ALL_WIDGETS[widgetNameOf(element)]?.categories.includes("oculus") === true;

function ownIn(elements: readonly PageElement[], out: WidgetElement[] = []): WidgetElement[] {
  for (const element of elements) {
    if (isOwn(element)) out.push(element);
    if (element.elType !== "widget") ownIn(element.elements, out);
  }
  return out;
}

/**
 * The public page's pictures at the admin's addresses: the admin may be on
 * another host. `shownOnly`: for someone who may edit an exhibit and opens no
 * record (S-1260) nor manages the site (S-1311), each picture as visitors have it.
 */
export function adminPictures(root: Element, siteId: string, shownOnly = false): void {
  const site = encodeURIComponent(siteId);
  // A widget's own stylesheet (S-1320) is at the public site's address; its rules came with the look.
  for (const link of Array.from(root.querySelectorAll('link[rel="stylesheet"]'))) link.remove();
  // Nor its script: it is the visitors', and would run where two versions are compared (F41).
  for (const script of Array.from(root.querySelectorAll("script"))) script.remove();
  for (const img of Array.from(root.querySelectorAll("img"))) {
    const src = img.getAttribute("src") ?? "";
    const [, record, file, query = ""] =
      /^\/site\/images\/([\w-]+)\/([\w-]+)(?:\?(.*))?$/.exec(src) ?? [];
    const [, media] = /^\/site\/media\/([\w-]+)/.exec(src) ?? [];
    img.removeAttribute("srcset");
    if (record !== undefined && new URLSearchParams(query).has("from")) {
      // Another site's item, in an exhibit (T-207j): the person may have no part in that site.
      img.setAttribute("src", `/api/sites/${site}/other-sites/${record}/picture`);
    } else if (record !== undefined && shownOnly) {
      img.setAttribute("src", `/api/sites/${site}/shown-records/${record}/picture`);
    } else if (record !== undefined && file !== undefined) {
      img.setAttribute("src", `/api/records/${record}/files/${file}/thumbnail?size=medium`);
    } else if (media !== undefined) {
      img.setAttribute(
        "src",
        `/api/sites/${site}/${shownOnly ? `shown-images/${media}` : `media/${media}/content`}`,
      );
    } else if (src.startsWith("/site/logo")) {
      img.setAttribute(
        "src",
        `/api/sites/${site}/${shownOnly ? "shown-images/logo" : "logo/content"}`,
      );
    }
  }
}

/** What stands above and below a page on every page, drawn; nothing where it can't be had. */
export interface Around {
  readonly header?: string;
  readonly footer?: string;
  /** With a header or footer: the page it is seen with (S-3240). */
  readonly page?: string;
  readonly css?: string;
}

export class OwnWidgets {
  private readonly site: EditedSite;
  private readonly drawn = new Map<string, string>();

  constructor(site: EditedSite) {
    this.site = site;
  }

  private key(element: WidgetElement, part: string): string {
    return JSON.stringify([part, element.widgetType, element.settings]);
  }

  private async ask(
    part: string,
    elements: readonly object[],
    page?: string,
    inExhibit = false,
  ): Promise<Preview> {
    return api<Preview>(`/api/sites/${encodeURIComponent(this.site.siteId)}/builder-preview`, {
      body: {
        part,
        elements,
        // Which page it is: an exhibit's can list its pages (T-207e), and its editor may see it (T-207f).
        ...(page === undefined ? {} : { page }),
        ...(inExhibit ? { inExhibit } : {}),
        ...(part === "header" && this.site.exhibitId !== undefined
          ? { exhibit: this.site.exhibitId }
          : {}),
      },
    });
  }

  /** The public site's stylesheet and look, its draft theme's included; none when they can't be had. */
  async start(id: Target): Promise<Omit<Preview, "html">> {
    try {
      const header = id === "header" && this.site.exhibitId !== undefined;
      return await this.ask(header ? "header" : "page", [], isPart(id) ? undefined : id);
    } catch {
      return { css: "" };
    }
  }

  /**
   * The header and footer the page is shown between (S-2970), as the public
   * site draws them: an exhibit's own header as its draft has it. Without
   * scripts, and never clickable: the header and footer have builders of their own.
   */
  async around(id: Target, exhibitId?: string): Promise<Around> {
    const asked = { elements: [], around: true };
    try {
      const { html, css, aroundCss } = await api<Preview>(
        `/api/sites/${encodeURIComponent(this.site.siteId)}/builder-preview`,
        {
          body:
            exhibitId === undefined
              ? { ...asked, part: "page", ...(isPart(id) ? {} : { page: id }) }
              : { ...asked, part: "header", exhibit: exhibitId },
        },
      );
      if (html === null) return {};
      const page = new DOMParser().parseFromString(html, "text/html");
      const band = this.shown(page.querySelector(".home-banner")) ?? "";
      const header = this.shown(page.querySelector('header[role="banner"]'));
      const footer = this.shown(page.querySelector('footer[role="contentinfo"]'));
      return {
        ...(header === undefined ? {} : { header: band + header }),
        ...(footer === undefined ? {} : { footer }),
        css: css + (aroundCss ?? ""),
      };
    } catch {
      // The page alone, as before.
      return {};
    }
  }

  /**
   * A page as visitors would see it, to show with the header or footer being
   * changed (S-3240; John, 2026-12-29): only shown, like the two round a page.
   */
  async page(id: string): Promise<Around> {
    try {
      await this.site.load(id);
      const elements = this.site.copy(id)?.page.elements ?? [];
      const { html, css } = await this.ask("page", elements, id, this.site.inExhibit(id));
      const main =
        html === null
          ? null
          : new DOMParser().parseFromString(html, "text/html").querySelector("main");
      // The preview is drawn without the page's title.
      const title = main?.querySelector(":scope > h1");
      if (title) title.textContent = this.site.copy(id)?.title ?? "";
      const page = this.shown(main);
      return page === undefined ? {} : { page, css };
    } catch {
      // The header or footer alone, as before.
      return {};
    }
  }

  /** A part of a public page to look at: no scripts, and nothing in it can be used. */
  private shown(part: Element | null): string | undefined {
    if (part === null) return undefined;
    for (const script of Array.from(part.querySelectorAll("script"))) script.remove();
    // Only shown: its builder is where it is used and changed.
    for (const link of Array.from(part.querySelectorAll("a"))) link.removeAttribute("href");
    for (const field of Array.from(part.querySelectorAll("input,button,select,textarea")))
      field.setAttribute("disabled", "");
    adminPictures(part, this.site.siteId, this.site.exhibitOnly);
    return part.outerHTML;
  }

  async know(elements: readonly PageElement[], id: Target): Promise<void> {
    const part = id === "header" || id === "footer" ? id : "page";
    const wanted = new Map<string, WidgetElement>();
    for (const element of ownIn(elements)) {
      const key = this.key(element, part);
      if (!this.drawn.has(key) && !wanted.has(key)) wanted.set(key, element);
    }
    if (wanted.size === 0) return;
    // Its own short IDs: the same widget may be on the page twice.
    const asked = [...wanted].map(([key, element], i) => ({ key, id: `own${String(i)}`, element }));
    try {
      const { html } = await this.ask(
        part,
        [
          {
            id: "own",
            elType: "container",
            settings: {},
            elements: asked.map((one) => ({ ...one.element, id: one.id })),
          },
        ],
        part === "page" ? id : undefined,
        this.site.inExhibit(id),
      );
      const page = html === null ? undefined : new DOMParser().parseFromString(html, "text/html");
      for (const one of asked) {
        const inner = page?.querySelector(`.bpb-el-${one.id} > .bpb-widget__inner`);
        if (inner) adminPictures(inner, this.site.siteId, this.site.exhibitOnly);
        this.drawn.set(one.key, inner?.innerHTML ?? "");
      }
    } catch {
      // Shown as what goes there; asked again with the next change.
    }
  }

  /** The widget's markup, or undefined when there is none to show. */
  html(element: WidgetElement, id: Target): string | undefined {
    const part = id === "header" || id === "footer" ? id : "page";
    const html = this.drawn.get(this.key(element, part));
    return html === "" ? undefined : html;
  }
}
