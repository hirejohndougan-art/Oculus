/**
 * Design › Broken links (T-209c): what the weekly check found on the site's
 * published pages, menus, header and footer. Each says which link, where it
 * is, with a way there, and what is wrong. A web address is listed once it
 * failed two checks. "Check again" asks for one at the next background run.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, problemText } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import { t } from "../i18n";
import { whenText } from "../records/model";
import records from "../records/Records.module.css";
import { standardName } from "./links";
import styles from "./SiteDesign.module.css";

interface BrokenLink {
  readonly problem: string;
  readonly kind: "url" | "record" | "page";
  readonly target: string;
  readonly label: string;
  readonly place: string;
  readonly name?: string;
  readonly address?: string;
  readonly since: string | null;
}
interface BrokenLinks {
  readonly links: readonly BrokenLink[];
  readonly more: boolean;
  readonly readAt: string | null;
  readonly checking: boolean;
}

/** Where a link is, in words, and the screen that changes it. */
function placeOf(siteId: string, link: BrokenLink): { readonly name: string; readonly to: string } {
  const design = `/sites/${siteId}/design`;
  const [kind = "", key = ""] = link.place.split("/");
  switch (kind) {
    case "page":
      return { name: link.name ?? link.address ?? "", to: `${design}/pages/${key}/builder` };
    case "global":
      return { name: t("broken_links.in_block", { name: link.name ?? "" }), to: `${design}/pages` };
    case "exhibit":
      return {
        name: t("broken_links.in_exhibit", { name: link.name ?? "" }),
        to: `${design}/exhibits/${key}/menus`,
      };
    case "menu":
      return {
        name: t(key === "footer" ? "broken_links.in_footer_menu" : "broken_links.in_menu"),
        to: `${design}/menus`,
      };
    case "arranged":
      return { name: standardName(key), to: `${design}/pages/${key}/parts` };
    default:
      return {
        name: t(kind === "header" ? "broken_links.in_header" : "broken_links.in_footer"),
        to: `${design}/headers-footers`,
      };
  }
}

export function BrokenLinksTab({ siteId }: { readonly siteId: string }) {
  const queries = useQueryClient();
  const key = ["site", siteId, "broken-links"];
  const path = `/api/sites/${encodeURIComponent(siteId)}/broken-links`;
  const found = useQuery({ queryKey: key, queryFn: () => api<BrokenLinks>(path) });
  const again = useMutation({
    mutationFn: () => api<BrokenLinks>(`${path}/check`, { method: "POST", body: {} }),
    onSuccess: (data) => {
      queries.setQueryData(key, data);
    },
  });
  if (found.data === undefined) {
    return found.error === null ? (
      <p role="status">{t("broken_links.loading")}</p>
    ) : (
      <Note tone="amber" alert>
        {problemText(found.error)}
      </Note>
    );
  }
  const { links, more, readAt, checking } = found.data;
  return (
    <section className={records.panel} aria-labelledby="broken-links-title">
      <h2 id="broken-links-title" className={records.sectionTitle}>
        {t("broken_links.title")}
      </h2>
      <p className={records.meta}>{t("broken_links.lead")}</p>
      <p role="status">
        {checking
          ? t("broken_links.checking")
          : readAt === null
            ? ""
            : t("broken_links.checked", { when: whenText(readAt) })}
      </p>
      {links.length === 0 ? (
        <p>{t(readAt === null ? "broken_links.not_yet" : "broken_links.none")}</p>
      ) : (
        <ul className={styles.menuList}>
          {links.map((link) => {
            const place = placeOf(siteId, link);
            return (
              <li key={`${link.place} ${link.kind} ${link.target}`} className={styles.pageRow}>
                <div className={styles.pageName}>
                  <strong>{link.label === "" ? t("broken_links.no_words") : link.label}</strong>
                  <div className={`${records.meta} ${styles.pageWhere}`}>
                    {link.kind === "url" ? link.target : t(`broken_links.to_${link.kind}`)}
                  </div>
                  <div>{t(`broken_links.problem.${link.problem}`)}</div>
                </div>
                <TextLink href={place.to}>
                  {t("broken_links.fix_in", { name: place.name })}
                </TextLink>
              </li>
            );
          })}
        </ul>
      )}
      {more ? <p>{t("broken_links.more")}</p> : null}
      {again.error === null ? null : (
        <Note tone="amber" alert>
          {problemText(again.error)}
        </Note>
      )}
      {again.isSuccess ? (
        <div aria-live="polite">
          <Note tone="green">{t("broken_links.asked")}</Note>
        </div>
      ) : null}
      <div className={records.actions}>
        <Button
          variant="secondary"
          isDisabled={again.isPending}
          onPress={() => {
            again.mutate();
          }}
        >
          {t("broken_links.again")}
        </Button>
      </div>
    </section>
  );
}
