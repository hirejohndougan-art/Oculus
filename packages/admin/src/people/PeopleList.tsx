/**
 * People, Manage (T-048, S-3330): the members the person may see, with the
 * roles they manage, and the invitations not answered yet. The directory
 * everyone has is beside it.
 */
import { useState } from "react";
import { useOutletContext } from "react-router";
import { problemText } from "../api";
import { Note, TextLink } from "../components/ui";
import { PeopleViews } from "../colleagues/PeopleTabs";
import type { FrameContext } from "../frame/Frame";
import frame from "../frame/Frame.module.css";
import records from "../records/Records.module.css";
import styles from "./People.module.css";
import { Choice, TextInput } from "../records/controls";
import { Invitations } from "./Invitations";
import { grantText, refused, siteNames, usePeople, useRoleNames } from "./shared";
import { mayInvite, when } from "./types";
import { t } from "../i18n";
import colleagues from "../colleagues/colleagues.module.css";
import { AreaWizards } from "../wizard/AreaWizards";

export function PeopleList() {
  const { me } = useOutletContext<FrameContext>();
  const people = usePeople();
  const roleNames = useRoleNames();
  const sites = siteNames(me);
  const [find, setFind] = useState("");
  const [site, setSite] = useState("");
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
  const like = find.trim().toLocaleLowerCase();
  const shown = people.data.people.filter(
    (p) =>
      (site === "" || p.roles.some((g) => g.siteId === site || g.siteId === null)) &&
      `${p.displayName}\n${p.email ?? ""}\n${p.roles.map((g) => grantText(g, sites, roleNames)).join("\n")}`
        .toLocaleLowerCase()
        .includes(like),
  );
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
      </div>
      {rights.manageAccounts || rights.manageSites.length > 0 ? (
        <AreaWizards home="team" main={{ key: "add-team-member" }} noForm={!mayInvite(rights)} />
      ) : null}
      <PeopleViews view="manage" />
      <div className={colleagues.filters} role="search" aria-label={t("people.find_who")}>
        <TextInput label={t("people.find")} value={find} onChange={setFind} />
        {sites.size < 2 ? null : (
          <Choice
            label={t("colleagues.site")}
            value={site}
            options={[
              { id: "", label: t("colleagues.any_site") },
              ...[...sites].map(([id, name]) => ({ id, label: name })),
            ]}
            onChange={setSite}
          />
        )}
      </div>
      {people.data.truncated ? (
        <Note tone="blue">{t("admin.people.people_list.only_the_first_2_000")}</Note>
      ) : null}
      <table className={`${styles.table} ${records.cardTable}`}>
        <caption className={styles.muted}>
          {t("admin.people.people_list.n_people", { count: shown.length })}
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
          {shown.map((p) => (
            <tr key={p.userId}>
              <td>
                <TextLink href={`/directory/${p.userId}`}>{p.displayName}</TextLink>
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
                      {grantText(g, sites, roleNames)}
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
      {mayInvite(rights) ? <Invitations sites={sites} /> : null}
    </>
  );
}
