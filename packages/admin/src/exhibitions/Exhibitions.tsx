/**
 * Exhibitions (T-154b, D-316): the organization's physical exhibitions,
 * newest first, the sidebar's link to them, and an object's exhibition
 * history on its record page. The server lists only exhibitions whose
 * every record the person may view; the screens ask, the server decides.
 *
 * STAFF ONLY.
 */
import { Link as AriaLink } from "react-aria-components";
import { problemText } from "../api";
import { Note, TextLink } from "../components/ui";
import ui from "../components/ui.module.css";
import { RecordPanel } from "../records/RecordPanel";
import styles from "../records/Records.module.css";
import {
  STATUS_LABELS,
  TYPE_LABELS,
  useExhibitions,
  useRecordExhibitions,
  type ExhibitionView,
} from "./queries";
import { t } from "../i18n";

/** The days an exhibition is open, in words. */
export function daysText(e: {
  readonly opensOn?: string | undefined;
  readonly closesOn?: string | undefined;
}): string {
  if (e.opensOn === undefined && e.closesOn === undefined)
    return t("admin.exhibitions.exhibitions.no_dates_yet");
  return t("admin.exhibitions.exhibitions.opens_on_to_closes_on", {
    opensOn: e.opensOn ?? "?",
    closesOn: e.closesOn ?? "?",
  });
}

function Row(props: { readonly view: ExhibitionView }) {
  const e = props.view.exhibition;
  return (
    <tr>
      <td>
        <TextLink href={`/exhibitions/${e.id}`}>{e.title}</TextLink>
        <span className={styles.meta}> · {e.number}</span>
      </td>
      <td>{TYPE_LABELS[e.type] ?? e.type}</td>
      <td>{STATUS_LABELS[e.status] ?? e.status}</td>
      <td>{daysText(e)}</td>
      <td>
        {t("admin.exhibitions.exhibitions.n_objects", { count: e.objects.length })}
        {props.view.overlaps.length > 0 ? (
          <>
            {" "}
            <span className={`${styles.pill} ${styles.amber}`}>
              {t("admin.exhibitions.exhibitions.also_shown_elsewhere")}
            </span>
          </>
        ) : null}
      </td>
    </tr>
  );
}

export function ExhibitionList() {
  const list = useExhibitions();
  return (
    <>
      <div className={styles.header}>
        <div>
          <h1 className={styles.pageTitle}>{t("admin.exhibitions.exhibitions.exhibitions")}</h1>
          <p className={styles.lead}>
            {t("admin.exhibitions.exhibitions.exhibitions_in_the_building_and")}
          </p>
        </div>
        <div className={styles.actions}>
          <AriaLink className={`${ui.button} ${ui.primary}`} href="/exhibitions/new">
            {"+ "}
            {t("admin.exhibitions.exhibitions.new_exhibition")}
          </AriaLink>
        </div>
      </div>
      {list.isPending ? (
        <p role="status">{t("admin.exhibitions.exhibitions.loading_exhibitions")}</p>
      ) : list.data === undefined ? (
        <Note tone="amber" alert>
          {t("admin.exhibitions.exhibitions.the_exhibitions_couldn_t_be_loaded", {
            problem: problemText(list.error),
          })}
        </Note>
      ) : list.data.exhibitions.length === 0 ? (
        <p>{t("admin.exhibitions.exhibitions.no_exhibitions_yet")}</p>
      ) : (
        <div className={styles.tableWrap}>
          <table className={`${styles.table} ${styles.cardTable}`}>
            <caption>{t("admin.exhibitions.exhibitions.exhibitions_newest_first")}</caption>
            <thead>
              <tr>
                <th scope="col">{t("admin.exhibitions.exhibitions.title")}</th>
                <th scope="col">{t("admin.exhibitions.exhibitions.type")}</th>
                <th scope="col">{t("admin.exhibitions.exhibitions.status")}</th>
                <th scope="col">{t("admin.exhibitions.exhibitions.dates")}</th>
                <th scope="col">{t("admin.exhibitions.exhibitions.objects")}</th>
              </tr>
            </thead>
            <tbody>
              {list.data.exhibitions.map((v) => (
                <Row key={v.exhibition.id} view={v} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

/** An object's exhibition history, for its record page. Says nothing when there is none. */
export function RecordExhibitions(props: { readonly recordId: string }) {
  const list = useRecordExhibitions(props.recordId);
  if (list.data === undefined || list.data.exhibitions.length === 0) return null;
  return (
    <RecordPanel
      titleId={`exhibitions-${props.recordId}`}
      title={t("admin.exhibitions.exhibitions.exhibition_history")}
      status={t("records.panel.count", { count: list.data.exhibitions.length })}
    >
      <ul>
        {list.data.exhibitions.map((v) => {
          const e = v.exhibition;
          const shown = e.objects.find((o) => o.recordId === props.recordId);
          const where = [shown?.section, shown?.case, shown?.position].filter(
            (x): x is string => x !== undefined,
          );
          return (
            <li key={e.id}>
              <TextLink href={`/exhibitions/${e.id}`}>{e.title}</TextLink> ({e.number}),{" "}
              {daysText({
                opensOn: shown?.onDisplayFrom ?? e.opensOn,
                closesOn: shown?.onDisplayUntil ?? e.closesOn,
              })}
              {e.venue === undefined ? null : `, ${e.venue}`}
              {where.length === 0 ? null : ` · ${where.join(", ")}`}
            </li>
          );
        })}
      </ul>
    </RecordPanel>
  );
}
