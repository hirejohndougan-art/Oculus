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
      <span className={frame.selectorLabel}>Exhibitions</span>
      <ul className={frame.navList} aria-label="Exhibitions">
        <li>
          <NavLink className={frame.navLink} to="/exhibitions" end>
            <NavIcon id="picture-frame" />
            Exhibitions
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
        {e.objects.length === 1 ? "1 object" : `${String(e.objects.length)} objects`}
        {props.view.overlaps.length > 0 ? (
          <>
            {" "}
            <span className={`${styles.pill} ${styles.amber}`}>Also shown elsewhere</span>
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
          <h1 className={styles.pageTitle}>Exhibitions</h1>
          <p className={styles.lead}>
            Exhibitions in the building and at other venues, with the objects shown, where each
            stood and when. Each object&apos;s record lists the exhibitions it was in.
          </p>
        </div>
        <div className={styles.actions}>
          <AriaLink className={`${ui.button} ${ui.primary}`} href="/exhibitions/new">
            + New exhibition
          </AriaLink>
        </div>
      </div>
      {list.isPending ? (
        <p role="status">Loading exhibitions…</p>
      ) : list.isError ? (
        <Note tone="amber" alert>
          The exhibitions couldn&apos;t be loaded. {problemText(list.error)}
        </Note>
      ) : list.data.exhibitions.length === 0 ? (
        <p>No exhibitions yet.</p>
      ) : (
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <caption>Exhibitions, newest first</caption>
            <thead>
              <tr>
                <th scope="col">Title</th>
                <th scope="col">Type</th>
                <th scope="col">Status</th>
                <th scope="col">Dates</th>
                <th scope="col">Objects</th>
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
      <h2 id={`exhibitions-${props.recordId}`}>Exhibition history</h2>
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
