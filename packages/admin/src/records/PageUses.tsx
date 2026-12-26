/**
 * The pages and exhibits that use a record (T-207i), said before it is
 * unpublished or deleted: visitors no longer see it there from then on.
 */
import { api } from "../api";
import { TextLink } from "../components/ui";
import { t } from "../i18n";
import styles from "./Records.module.css";

export interface PageUse {
  readonly recordId: string;
  readonly siteId: string;
  readonly siteName: string;
  readonly kind: "page" | "global" | "exhibit";
  readonly id: string;
  readonly name: string;
  readonly live: boolean;
  readonly exhibit?: { readonly id: string; readonly name: string };
}

/** `GET /api/records/:id/page-uses`. */
export interface PageUses {
  readonly uses: readonly PageUse[];
  readonly unnamed: readonly { readonly recordId: string; readonly count: number }[];
}

export const isUsed = (found: PageUses): boolean => found.uses.length + found.unnamed.length > 0;

/**
 * Where the record is used, or undefined when nowhere. One that can't be
 * read stops nobody taking a record off the public: it is only advice.
 */
export async function readPageUses(
  recordId: string,
  siteId: string,
): Promise<PageUses | undefined> {
  try {
    const found = await api<PageUses>(`/api/records/${encodeURIComponent(recordId)}/page-uses`, {
      site: siteId,
    });
    return isUsed(found) ? found : undefined;
  } catch {
    return undefined;
  }
}

/** A use in words: the page, its exhibit, and whether visitors see it. */
export function placeText(use: PageUse): string {
  const where =
    use.kind === "exhibit"
      ? t("records.page_uses.exhibit", { name: use.name })
      : use.kind === "global"
        ? t("records.page_uses.block", { name: use.name })
        : use.exhibit === undefined
          ? t("records.page_uses.page", { name: use.name })
          : t("records.page_uses.exhibit_page", { name: use.name, exhibit: use.exhibit.name });
  return use.live ? where : t("records.page_uses.draft", { where });
}

export function PageUseList(props: {
  readonly found: PageUses;
  /** The site being worked on: another one's name is said. */
  readonly siteId: string;
}) {
  const { uses, unnamed } = props.found;
  const hidden = unnamed.reduce((sum, one) => sum + one.count, 0);
  return (
    <>
      <p>{t("records.page_uses.lead")}</p>
      <ul>
        {uses.map((use) => {
          const words = placeText(use);
          return (
            <li key={`${use.siteId} ${use.id}`}>
              {use.siteId === props.siteId
                ? words
                : t("records.page_uses.on_site", { where: words, site: use.siteName })}
            </li>
          );
        })}
      </ul>
      {hidden === 0 ? null : (
        <p className={styles.meta}>{t("records.page_uses.unnamed", { count: hidden })}</p>
      )}
      <p>{t("records.page_uses.told")}</p>
    </>
  );
}

/** Opens a page in Design: the page builder, or the exhibit's own workspace. */
export function PlaceLink(props: {
  readonly siteId: string;
  readonly exhibitId: string;
  readonly place: { readonly kind: "page" | "exhibit"; readonly id: string; readonly name: string };
}) {
  const { siteId, exhibitId, place } = props;
  return (
    <TextLink
      href={
        place.kind === "page"
          ? `/sites/${siteId}/design/pages/${place.id}/builder`
          : `/sites/${siteId}/design/exhibits/${exhibitId}/header`
      }
    >
      {place.kind === "page" ? place.name : t("exhibit.gone.header")}
    </TextLink>
  );
}
