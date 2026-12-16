/**
 * Exhibitions (T-154b, D-316): the organization's physical exhibitions,
 * newest first, the sidebar's link to them, and an object's exhibition
 * history on its record page. The server lists only exhibitions whose
 * every record the person may view; the screens ask, the server decides.
 *
 * STAFF ONLY.
 */
import { NavLink } from "react-router";
import { Link as AriaLink } from "react-aria-components";
import { problemText } from "../api";
import { Note, TextLink } from "../components/ui";
import ui from "../components/ui.module.css";
import frame from "../frame/Frame.module.css";
import { NavIcon } from "../icons/NavIcon";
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
  if (e.opensOn === undefined && e.closesOn === undefined) return "No dates yet";
  return `${e.opensOn ?? "?"} to ${e.closesOn ?? "?"}`;
}

/** The sidebar's link, shown only when the server lists exhibitions for this person. */
export function ExhibitionNav() {
  const list = useExhibitions();
  if (list.data === undefined) return null;
  return (
    <div className={frame.navGroup}>
      <span className={frame.selectorLabel}>{t("admin.exhibitions.exhibitions.exhibitions")}</span>
      <ul className={frame.navList} aria-label={t("admin.exhibitions.exhibitions.exhibitions")}>
        <li>
          <NavLink className={frame.navLink} to="/exhibitions" end>
            <NavIcon id="picture-frame" />
            {t("admin.exhibitions.exhibitions.exhibitions")}
          </NavLink>
        </li>
      </ul>
    </div>
  );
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
        {e.objects.length === 1
          ? t("admin.exhibitions.exhibitions.1_object")
          : `${String(e.objects.length)} objects`}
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
            + New exhibition
          </AriaLink>
        </div>
      </div>
      {list.isPending ? (
        <p role="status">{t("admin.exhibitions.exhibitions.loading_exhibitions")}</p>
      ) : list.isError ? (
        <Note tone="amber" alert>
          The exhibitions couldn&apos;t be loaded. {problemText(list.error)}
        </Note>
      ) : list.data.exhibitions.length === 0 ? (
        <p>{t("admin.exhibitions.exhibitions.no_exhibitions_yet")}</p>
      ) : (
        <div className={styles.tableWrap}>
          <table className={styles.table}>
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
    <section aria-labelledby={`exhibitions-${props.recordId}`}>
      <h2 id={`exhibitions-${props.recordId}`}>
        {t("admin.exhibitions.exhibitions.exhibition_history")}
      </h2>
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
    </section>
  );
}
