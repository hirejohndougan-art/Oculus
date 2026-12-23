/**
 * The shelf report (T-133c3, D-290): each room, shelf or case with the
 * boxes on it and the space their profiles take. Staff-only, from the same
 * `GET /api/storage` the Storage screen reads.
 */
import { ApiError, problemText } from "../api";
import { Note, TextLink } from "../components/ui";
import frame from "../frame/Frame.module.css";
import styles from "../records/Records.module.css";
import { containerPath } from "./Container";
import { STORAGE_NOT_PERMITTED, useStorage } from "./queries";
import { feetText, shelfReport } from "./shelfSums";
import { t } from "../i18n";

export function ShelfReportScreen() {
  const storage = useStorage();
  const lines = storage.data === undefined ? [] : shelfReport(storage.data);
  return (
    <>
      <p>
        <TextLink href="/storage">{t("admin.storage.shelf_report.back_to_storage")}</TextLink>
      </p>
      <div className={styles.header}>
        <div>
          <h1 className={frame.pageTitle}>{t("admin.storage.shelf_report.shelf_report")}</h1>
          <p className={frame.lead}>
            {t("admin.storage.shelf_report.the_boxes_and_other_containers")}
          </p>
        </div>
      </div>
      {storage.error === null ? null : (
        <Note tone="amber" alert>
          {storage.error instanceof ApiError && storage.error.status === 403
            ? STORAGE_NOT_PERMITTED()
            : problemText(storage.error)}
        </Note>
      )}
      {storage.data === undefined ? (
        storage.error === null ? (
          <p role="status">{t("admin.storage.shelf_report.loading")}</p>
        ) : null
      ) : lines.length === 0 ? (
        <p className={styles.empty}>{t("admin.storage.shelf_report.no_containers_are_on_any")}</p>
      ) : (
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <caption className="visually-hidden">
              {t("admin.storage.shelf_report.containers_on_each_shelf")}
            </caption>
            <thead>
              <tr>
                <th scope="col">{t("admin.storage.shelf_report.shelf_or_place")}</th>
                <th scope="col">{t("admin.storage.shelf_report.containers")}</th>
                <th scope="col">{t("admin.storage.shelf_report.without_a_profile")}</th>
                <th scope="col">{t("admin.storage.shelf_report.space_taken_cubic_feet")}</th>
              </tr>
            </thead>
            <tbody>
              {lines.map((l) => (
                <tr key={l.location.id}>
                  <td>
                    <TextLink href={containerPath(l.location.id)}>{l.label}</TextLink>
                  </td>
                  <td>{l.containers}</td>
                  <td>{l.withoutProfile}</td>
                  <td>
                    {feetText(l.cubicFeet)}
                    {l.withoutProfile > 0 ? t("admin.storage.shelf_report.or_more") : ""}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
