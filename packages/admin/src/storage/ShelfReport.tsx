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
import { feetText, shelfReport } from "./shelfReport";

export function ShelfReportScreen() {
  const storage = useStorage();
  const lines = storage.data === undefined ? [] : shelfReport(storage.data);
  return (
    <>
      <p>
        <TextLink href="/storage">Back to storage</TextLink>
      </p>
      <div className={styles.header}>
        <div>
          <h1 className={frame.pageTitle}>Shelf report</h1>
          <p className={frame.lead}>
            The boxes and other containers on each shelf, and the space their profiles take (inside
            measurements). Folders inside a box count with the box.
          </p>
        </div>
      </div>
      {storage.error === null ? null : (
        <Note tone="amber" alert>
          {storage.error instanceof ApiError && storage.error.status === 403
            ? STORAGE_NOT_PERMITTED
            : problemText(storage.error)}
        </Note>
      )}
      {storage.data === undefined ? (
        storage.error === null ? (
          <p role="status">Loading…</p>
        ) : null
      ) : lines.length === 0 ? (
        <p className={styles.empty}>No containers are on any shelf yet.</p>
      ) : (
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <caption className="visually-hidden">Containers on each shelf</caption>
            <thead>
              <tr>
                <th scope="col">Shelf or place</th>
                <th scope="col">Containers</th>
                <th scope="col">Without a profile</th>
                <th scope="col">Space taken (cubic feet)</th>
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
                    {l.withoutProfile > 0 ? " or more" : ""}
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
