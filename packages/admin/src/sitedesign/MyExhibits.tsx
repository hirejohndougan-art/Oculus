/**
 * What someone who may edit only some of a site's exhibits has in place of
 * its Design (T-207f): those exhibits, each opening its own workspace. The
 * server lists no others.
 */
import { problemText } from "../api";
import { Note, TextLink } from "../components/ui";
import { t } from "../i18n";
import records from "../records/Records.module.css";
import { ShowMore } from "./PageList";
import { usePartList } from "./pageLists";

export function MyExhibits(props: { readonly siteId: string; readonly siteName: string }) {
  const { siteId, siteName } = props;
  const list = usePartList(siteId, { kind: "exhibit" });
  return (
    <>
      <h1 className={records.pageTitle}>{t("my_exhibits.title")}</h1>
      <p className={records.lead}>{t("my_exhibits.lead", { site: siteName })}</p>
      {!list.loaded ? (
        list.error === null ? (
          <p role="status">{t("common.loading")}</p>
        ) : (
          <Note tone="amber" alert>
            {problemText(list.error)}
          </Note>
        )
      ) : (
        <section className={records.panel} aria-label={t("my_exhibits.title")}>
          <ul>
            {list.parts.map((e) => (
              <li key={e.id}>
                <TextLink href={`/sites/${siteId}/design/exhibits/${e.id}/overview`}>
                  {e.name}
                </TextLink>{" "}
                <span className={records.meta}>
                  {t(
                    `exhibit.state.${!e.live ? "new" : e.unpublished === true ? "changed" : "live"}`,
                  )}
                </span>
              </li>
            ))}
          </ul>
          <ShowMore list={list} />
        </section>
      )}
    </>
  );
}
