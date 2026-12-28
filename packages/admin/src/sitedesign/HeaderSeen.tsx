/**
 * The header and footer drawn small in the site's colors (S-2830, after
 * design/2026-12-27-mockups, "Header and footer"), as they would be with what
 * is typed. A footer made in the page builder is read as visitors would have
 * it (`builder-preview`), and its headings and lines are shown in columns.
 */
import { useQuery } from "@tanstack/react-query";
import { api } from "../api";
import { t } from "../i18n";
import styles from "./Results.module.css";
import type { BuiltPart, HeaderPicture, PageBlock, SiteMenus, SiteThemeView } from "./types";

/** One heading of the foot and the lines under it. */
export interface FootColumn {
  readonly heading?: string;
  readonly lines: readonly string[];
}

/** What a drawing of them needs that isn't being edited here. */
export interface SeenWith {
  readonly siteName: string;
  readonly look: SiteThemeView | null;
  readonly menus: SiteMenus | undefined;
}

/** Lines in order, a new column at each heading. */
function columnsOf(lines: readonly { readonly heading: boolean; readonly text: string }[]) {
  const out: { heading?: string; lines: string[] }[] = [];
  for (const { heading, text } of lines) {
    const said = text.replace(/\s+/g, " ").trim();
    if (said === "") continue;
    if (heading) out.push({ heading: said, lines: [] });
    else if (out.length === 0) out.push({ lines: [said] });
    else out.at(-1)?.lines.push(said);
  }
  return out;
}

/** A plain footer's columns, from its blocks. */
export const columnsOfBlocks = (blocks: readonly PageBlock[]): readonly FootColumn[] =>
  columnsOf(
    blocks.flatMap((b): { readonly heading: boolean; readonly text: string }[] =>
      b.type === "heading"
        ? [{ heading: true, text: b.text }]
        : b.type === "text"
          ? b.paragraphs.map((text) => ({ heading: false, text }))
          : b.type === "links"
            ? b.items.map((i) => ({ heading: false, text: i.label }))
            : [],
    ),
  );

/** A built footer's columns, from the page as visitors would have it. */
export function columnsOfPage(html: string): readonly FootColumn[] {
  const page = new DOMParser().parseFromString(html, "text/html");
  const foot = page.querySelector("footer");
  if (foot === null) return [];
  const own = "h1,h2,h3,h4,h5,h6,p,li,address,button,a";
  return columnsOf(
    [...foot.querySelectorAll(own)]
      // The innermost alone, or a line would be said again inside another.
      .filter((one) => one.querySelector("h1,h2,h3,h4,h5,h6,p,li,address") === null)
      .filter(
        (one) => one.tagName !== "A" || one.closest("p,li,address,h1,h2,h3,h4,h5,h6") === null,
      )
      .map((one) => ({ heading: /^H\d$/.test(one.tagName), text: one.textContent })),
  );
}

/** The top of a page: the notice, the picture and the menu. */
export function HeaderSeen(props: {
  readonly siteId: string;
  readonly picture: HeaderPicture | undefined;
  readonly notice: string;
  readonly with: SeenWith;
}) {
  const { picture, with: seen } = props;
  const colors = seen.look?.effective.colors;
  return (
    <div className={styles.top} aria-hidden="true">
      {props.notice.trim() === "" ? null : (
        <p style={{ background: colors?.accent, color: colors?.onAccent }}>{props.notice}</p>
      )}
      {picture?.kind === "image" && picture.mediaId !== undefined ? (
        <img
          src={`/api/sites/${encodeURIComponent(props.siteId)}/media/${picture.mediaId}/content`}
          alt=""
        />
      ) : (
        <b
          style={{
            background: picture?.kind === "color" ? picture.color : colors?.headerBackground,
            color: colors?.headerTitle,
          }}
        >
          {seen.siteName}
        </b>
      )}
      <div style={{ background: colors?.headerBackground, color: colors?.headerText }}>
        {(seen.menus?.main ?? []).map((item, n) => (
          <span key={n}>{item.label}</span>
        ))}
      </div>
    </div>
  );
}

/** The foot of every page: its columns, then the footer menu. */
export function FooterSeen(props: {
  readonly siteId: string;
  readonly part: BuiltPart;
  /** The blocks as typed, while it isn't built. */
  readonly blocks: readonly PageBlock[];
  readonly with: SeenWith;
}) {
  const { with: seen } = props;
  const built = props.part.blueprint;
  const drawn = useQuery({
    queryKey: ["site", props.siteId, "footer-seen", built],
    enabled: built !== undefined,
    staleTime: Infinity,
    queryFn: async () => {
      const reply = await api<{ html: string | null }>(
        `/api/sites/${encodeURIComponent(props.siteId)}/builder-preview`,
        { body: { part: "footer", elements: built?.elements ?? [] } },
      );
      return reply.html === null ? [] : columnsOfPage(reply.html);
    },
  });
  const colors = seen.look?.effective.colors;
  const menu = (seen.menus?.footer ?? []).map((item) => item.label);
  const columns: readonly FootColumn[] =
    built === undefined
      ? [...columnsOfBlocks(props.blocks), ...(menu.length === 0 ? [] : [{ lines: menu }])]
      : (drawn.data ?? []);
  return (
    <div
      className={styles.foot}
      aria-hidden="true"
      style={{ background: colors?.footerBackground, color: colors?.footerText }}
    >
      {columns.length === 0 ? <span>{t("look.foot_empty")}</span> : null}
      {columns.map((column, n) => (
        <div key={n}>
          {column.heading === undefined ? null : <b>{column.heading}</b>}
          {column.lines.map((line, i) => (
            <span key={i}>{line}</span>
          ))}
        </div>
      ))}
    </div>
  );
}
