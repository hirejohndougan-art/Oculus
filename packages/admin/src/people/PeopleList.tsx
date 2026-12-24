/** The people list (T-048): the members the person may see, with the roles they manage. */
import { useOutletContext } from "react-router";
import { problemText } from "../api";
import { Note, TextLink } from "../components/ui";
import type { FrameContext } from "../frame/Frame";
import frame from "../frame/Frame.module.css";
import records from "../records/Records.module.css";
import styles from "./People.module.css";
import { grantText, refused, siteNames, usePeople } from "./shared";
import { when } from "./types";
import { t } from "../i18n";

export function PeopleList() {
  const { me } = useOutletContext<FrameContext>();
  const people = usePeople();
  const sites = siteNames(me);
  if (people.error !== null) {
    return (
      <>
        <h1 className={frame.pageTitle}>{t("admin.people.people_list.people")}</h1>
        <Note tone="amber">
          {refused(people.error)
            ? t("admin.people.people_list.only_system_managers_and_site")
            : problemText(people.error)}
        </Note>
      </>
    );
  }
  if (people.data === undefined)
    return <p role="status">{t("admin.people.people_list.loading")}</p>;
  const { rights } = people.data;
  return (
    <>
      <div className={styles.header}>
        <div>
          <h1 className={frame.pageTitle}>{t("admin.people.people_list.people")}</h1>
          <p className={frame.lead}>
            {rights.systemManager
              ? t("admin.people.people_list.everyone_in_this_organization")
              : t("admin.people.people_list.people_who_work_on_the")}
          </p>
        </div>
        {rights.manageAccounts ? (
          <TextLink href="/people/invite">{t("admin.people.people_list.invite_someone")}</TextLink>
        ) : null}
      </div>
      {people.data.truncated ? (
        <Note tone="blue">{t("admin.people.people_list.only_the_first_2_000")}</Note>
      ) : null}
      <table className={`${styles.table} ${records.cardTable}`}>
        <caption className={styles.muted}>
          {t("admin.people.people_list.n_people", { count: people.data.people.length })}
        </caption>
        <thead>
          <tr>
            <th scope="col">{t("admin.people.people_list.name")}</th>
            <th scope="col">{t("admin.people.people_list.email")}</th>
            <th scope="col">{t("admin.people.people_list.roles")}</th>
            <th scope="col">{t("admin.people.people_list.last_signed_in")}</th>
          </tr>
        </thead>
        <tbody>
          {people.data.people.map((p) => (
            <tr key={p.userId}>
              <td>
                <TextLink href={`/people/${p.userId}`}>{p.displayName}</TextLink>
                {p.disabled ? (
                  <span className={`${styles.pill} ${styles.pillRed}`}>
                    {t("admin.people.people_list.disabled")}
                  </span>
                ) : null}
                {p.systemAdmin === true ? (
                  <span className={styles.pill}>
                    {t("admin.people.people_list.system_manager")}
                  </span>
                ) : null}
                {p.needsPassword === true ? (
                  <span className={styles.pill}>
                    {t("admin.people.people_list.needs_password")}
                  </span>
                ) : null}
              </td>
              <td>
                {p.nameOnly === true ? (
                  <span className={styles.muted}>{t("admin.people.people_list.not_shown")}</span>
                ) : (
                  p.email
                )}
              </td>
              <td>
                {p.roles.length === 0 ? (
                  <span className={styles.muted}>{t("admin.people.people_list.no_role")}</span>
                ) : (
                  p.roles.map((g) => (
                    <span key={g.id} className={styles.pill}>
                      {grantText(g, sites)}
                    </span>
                  ))
                )}
              </td>
              <td data-label={t("admin.people.people_list.last_signed_in")}>
                {p.nameOnly === true ? (
                  <span className={styles.muted}>{t("admin.people.people_list.not_shown")}</span>
                ) : (
                  when(p.lastSignInAt ?? null)
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
