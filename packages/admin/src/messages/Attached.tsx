/** The items and files beside a message or a ticket's words (S-3300). */
import { Link } from "react-router";
import { t } from "../i18n";
import { useRecordTitles } from "../loans/queries";
import { recordPath } from "../records/model";
import { sizeText, type Message } from "./model";
import styles from "./messages.module.css";

export function Attached(props: Pick<Message, "records" | "files">) {
  const { records, files } = props;
  // Asked as this person: an item they may not open has no title for them.
  const titles = useRecordTitles(records.map((r) => r.recordId));
  if (records.length + files.length === 0) return null;
  return (
    <ul className={styles.beside}>
      {records.map((r) => {
        const title = titles.get(r.recordId);
        const to = r.siteId === null ? undefined : recordPath(r.siteId, r.recordId);
        return (
          <li key={r.recordId}>
            {title === undefined ? (
              t("common.loading")
            ) : title === null || to === undefined ? (
              t("messages.item_closed")
            ) : (
              <Link to={to}>{title}</Link>
            )}
          </li>
        );
      })}
      {files.map((f) => (
        <li key={f.id}>
          <a href={`/api/staff-files/${f.id}`} download>
            {t("messages.file", { name: f.name, size: sizeText(f.size) })}
          </a>
        </li>
      ))}
    </ul>
  );
}
