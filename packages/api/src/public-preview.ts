/**
 * An exhibit before it is published, for whoever has its preview link
 * (T-207l, D-1080): the exhibit's own pages as their drafts have them, on
 * the site's public host, without signing in.
 *
 *   /preview/<secret>                          its main page
 *   /preview/<secret>/depot                    one of its pages
 *   /preview/<secret>/site/page-styles/… …     what only these pages load (paths.ts `underPreview`)
 *
 * The page is read by the link's hash (db's `readPreviewPage`) and drawn by
 * the same code as a live one, then gone through here: links to the
 * exhibit's own pages stay in the preview, a form can't be sent, search
 * engines are told to keep out, and a line at the top says what it is and
 * when it ends. No visit is counted (public-pages.ts). A link that is
 * unknown, ended or turned off gets one page, the same for all three.
 *
 * Loaded only when a preview's address is asked for (S-188's start-up budget).
 */
import { html, pageReply, previewReply, type PageReply, type SafeHtml } from "./pages.js";
import { previewSecret } from "./paths.js";
import { layout, type Look } from "./public-pages.js";
import { touchName } from "./public-touch.js";
import { pt } from "./public-words.js";

const NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*(?:\/[a-z0-9]+(?:-[a-z0-9]+)*){0,3}$/;

/** Which page a preview's address asks for ("": the main page); undefined for what can't be one. */
export function previewName(url: string): string | undefined {
  const secret = previewSecret(url);
  if (secret === undefined || url.length > 2048) return undefined;
  const path = url.split(/[?#]/, 1)[0] ?? "";
  const rest = path.slice(`/preview/${secret}`.length).replace(/\/$/, "").toLowerCase();
  return rest === "" ? "" : NAME.test(rest.slice(1)) ? rest.slice(1) : undefined;
}

/** Where the page of this name is, among the exhibit's pages, its main page first. */
export function previewAddress(
  parts: readonly { readonly address: string }[],
  name: string,
): string | undefined {
  const cover = parts[0]?.address;
  return cover === undefined
    ? undefined
    : parts.find((p) => touchName(cover, p.address) === name)?.address;
}

export interface PreviewView {
  readonly secret: string;
  /** The exhibit's pages the page may lead to, its main page first. */
  readonly parts: readonly { readonly address: string }[];
  readonly origin: string;
  /** When the link ends, ISO. */
  readonly endsAt: string;
  readonly language?: string;
}

const day = (iso: string, language?: string): string =>
  new Intl.DateTimeFormat(language ?? "en", { dateStyle: "long", timeZone: "UTC" }).format(
    new Date(iso),
  );

/** What a preview's page loads that only it may: asked for under the link. */
const OWN = /^\/site\/(?:page-styles|exhibit-styles|images)\//;

/** The page as whoever has the link sees it. */
export function previewPage(page: PageReply, view: PreviewView): PageReply {
  const root = `/preview/${view.secret}`;
  const cover = view.parts[0]?.address ?? "";
  const names = new Map(view.parts.map((p) => [p.address, touchName(cover, p.address)]));
  /** One address as the page has it, written as it was, or under the link. */
  const under = (written: string): string => {
    const own = written.startsWith(`${view.origin}/`) ? written.slice(view.origin.length) : written;
    if (OWN.test(own)) return `${root}${own}`;
    const [path = ""] = own.split(/[?#]/, 1);
    const name = names.get(path.length > 1 ? path.replace(/\/$/, "") : path);
    if (name === undefined) return written;
    return `${root}${name === "" ? "" : `/${name}`}${own.slice(path.length)}`;
  };
  const words = pt(view.language, "public.preview.note", {
    day: day(view.endsAt, view.language),
  });
  return previewReply(page, {
    // Every value in a page is escaped, so only its own markup matches these.
    redraw: (body) =>
      body
        .replace(
          /(\s(?:href|src|poster|data-[a-z-]+)=")([^"]*)"/g,
          (_, start: string, value: string) => `${start}${under(value)}"`,
        )
        .replace(
          /(\ssrcset=")([^"]*)"/g,
          (_, start: string, value: string) =>
            `${start}${value
              .split(/,\s+/)
              .map((one) => one.trim().split(/\s+/).map(under).join(" "))
              .join(", ")}"`,
        )
        .replace(/<form\b[^>]*\bmethod="post"[^>]*>[\s\S]*?<\/form>/g, (form) =>
          form.replace(/<button type="submit"/g, '<button type="submit" disabled'),
        ),
    head: html`<meta name="robots" content="noindex, nofollow, noarchive" />
      <link rel="stylesheet" href="/site/preview.css" />`,
    note: html`<aside
      class="preview-note"
      aria-label="${pt(view.language, "public.preview.label")}"
    >
      ${words}
    </aside>`,
  });
}

/** What every link that opens nothing gets. */
export function previewClosedPage(look: Look): PageReply {
  const { language } = look;
  const title = pt(language, "public.preview.closed");
  return pageReply(
    404,
    layout(look, {
      title,
      main: closedHtml(title, pt(language, "public.preview.closed_text")),
    }),
  );
}
const closedHtml = (title: string, text: string): SafeHtml =>
  html`<h1>${title}</h1>
    <div class="panel"><p>${text}</p></div>`;

/** The line at the top: one fixed pair of colors, 12:1 on any theme. */
export const PREVIEW_CSS =
  ".preview-note{margin:0;padding:.6rem 1rem;background:#fff3c4;color:#2b2100;border-bottom:2px solid #8a6500;text-align:center;font-size:1rem}@media print{.preview-note{display:none}}";
