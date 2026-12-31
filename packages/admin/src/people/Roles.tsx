/**
 * The roles (T-048): what each role lets people do (D-072), the built-in
 * ones first, then the organization's own (T-041a). This page reads only: its
 * own roles are made and changed under Settings, Custom roles (T-041g).
 */
import { CardTable } from "../components/CardTable";
import { problemText } from "../api";
import { Note } from "../components/ui";
import frame from "../frame/Frame.module.css";
import styles from "./People.module.css";
import { refused, useRoles } from "./shared";
import { PERMISSION_NAMES, ROLE_NAMES } from "./types";
import { t } from "../i18n";

export function Roles() {
  const roles = useRoles();
  if (roles.error !== null) {
    return (
      <>
        <h1 className={frame.pageTitle}>{t("admin.people.roles.roles")}</h1>
        <Note tone="amber">
          {refused(roles.error)
            ? t("admin.people.roles.only_system_managers_and_site")
            : problemText(roles.error)}
        </Note>
      </>
    );
  }
  if (roles.data === undefined) return <p role="status">{t("admin.people.roles.loading")}</p>;
  const permissions = Object.keys(PERMISSION_NAMES);
  return (
    <>
      <div>
        <h1 className={frame.pageTitle}>{t("admin.people.roles.roles")}</h1>
        <p className={frame.lead}>{t("admin.people.roles.what_each_role_lets_a")}</p>
      </div>
      <Note tone="blue">{t("admin.people.roles.these_are_oculus_s_built")}</Note>
      <div className={styles.scroll}>
        <CardTable className={styles.table}>
          <caption className={styles.muted}>
            {t("admin.people.roles.built_in_roles_and_what")}
          </caption>
          <thead>
            <tr>
              <th scope="col">{t("admin.people.roles.role")}</th>
              {permissions.map((p) => (
                <th key={p} scope="col">
                  {PERMISSION_NAMES[p]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {roles.data.map((r) => (
              <tr key={r.role}>
                <th scope="row">{ROLE_NAMES[r.role] ?? r.label}</th>
                {permissions.map((p) => (
                  <td key={p}>
                    {r.permissions.includes(p) ? (
                      t("admin.people.roles.yes")
                    ) : (
                      <span className={styles.muted}>{t("admin.people.roles.no")}</span>
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </CardTable>
      </div>
    </>
  );
}
