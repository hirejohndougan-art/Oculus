/**
 * `/sites/:siteId/inventories/missing` (S-3220): every item missing from the
 * site now, laid out to print and take along while looking: a small picture,
 * the title and ID number, where it should be, since when, and a box to tick.
 * In the order of the places, so it is walked shelf by shelf. Drawn from
 * `GET /api/missing-records?details=1` and printed from the browser: nothing
 * is kept. The server makes small pictures one at a time, so a few are asked
 * for at once and the page says when all have come.
 *
 * STAFF ONLY. Every title and note is shown as text.
 */
import { useState } from "react";
import { problemText } from "../api";
import print from "../accessions/Printouts.module.css";
import { Button, Note, TextLink } from "../components/ui";
import { t } from "../i18n";
import { localDayOf, localToday } from "../localDay";
import { Thumbnail } from "../records/FilesPanel";
import { fileUrl } from "../records/FileViewer";
import styles from "../records/Records.module.css";
import own from "./MissingPrintout.module.css";
import { MAX_PRINTED, useMissingDetails, type MissingDetail } from "./queries";

/** Pictures asked for at once. */
const AT_ONCE = 4;

/** By place, then title, as people read them; what has no place comes last. */
export function walkingOrder(items: readonly MissingDetail[]): readonly MissingDetail[] {
  const words = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
  return [...items].sort((a, b) => {
    if ((a.expectedLabel === null) !== (b.expectedLabel === null)) {
      return a.expectedLabel === null ? 1 : -1;
    }
    return (
      words.compare(a.expectedLabel ?? "", b.expectedLabel ?? "") ||
      words.compare(a.title ?? "", b.title ?? "")
    );
  });
}

export function MissingPrintout(props: { readonly siteId: string; readonly siteName: string }) {
  const { siteId } = props;
  const read = useMissingDetails(siteId);
  const [settled, setSettled] = useState<ReadonlySet<string>>(new Set());
  const items = walkingOrder((read.data ?? []).filter((m) => m.siteId === siteId));
  const pictured = items.filter((m) => m.picture !== null);
  const order = new Map(pictured.map((m, i) => [m.recordId, i]));
  const waiting = pictured.filter((m) => !settled.has(m.recordId)).length;

  return (
    <>
      <div className={`${styles.header} ${print.screenOnly}`}>
        <div>
          <h1 className={styles.pageTitle}>{t("inventory.print_missing")}</h1>
          <p className={styles.lead}>{t("inventory.print_missing_lead")}</p>
        </div>
        <TextLink href={`/sites/${siteId}/inventories`}>{t("inventory.back")}</TextLink>
      </div>
      {read.data === undefined ? (
        read.error === null ? (
          <p role="status">{t("common.loading")}</p>
        ) : (
          <Note tone="amber" alert>
            {problemText(read.error)}
          </Note>
        )
      ) : items.length === 0 ? (
        <p>{t("inventory.flagged_none")}</p>
      ) : (
        <>
          <div className={`${styles.actions} ${print.screenOnly}`}>
            <Button
              variant="primary"
              onPress={() => {
                window.print();
              }}
            >
              {t("inventory.print_list")}
            </Button>
            <span role="status" className={styles.meta}>
              {waiting === 0 ? "" : t("inventory.print_waiting", { count: waiting })}
            </span>
          </div>
          {read.data.length >= MAX_PRINTED ? (
            <Note tone="amber">{t("inventory.print_first", { count: MAX_PRINTED })}</Note>
          ) : null}
          <section className={print.sheet} aria-labelledby="missing-title">
            <h2 id="missing-title" className={print.sheetTitle}>
              {t("inventory.print_heading", { site: props.siteName })}
            </h2>
            <p className={print.sheetMeta}>
              {t("inventory.print_meta", { count: items.length, day: localToday() })}
            </p>
            <div className={print.scroll}>
              <table className={print.register} aria-labelledby="missing-title">
                <thead>
                  <tr>
                    <th scope="col">{t("inventory.print_picture")}</th>
                    <th scope="col">{t("inventory.print_item")}</th>
                    <th scope="col">{t("inventory.csv_expected")}</th>
                    <th scope="col">{t("inventory.print_since")}</th>
                    <th scope="col">{t("inventory.csv_outcome")}</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((m) => {
                    const at = order.get(m.recordId) ?? 0;
                    return (
                      <tr key={m.recordId}>
                        <td>
                          <span className={own.picture}>
                            {m.picture !== null && at < settled.size + AT_ONCE ? (
                              <Thumbnail
                                eager
                                url={`${fileUrl(m.picture.assetId, m.picture.fileId, "thumbnail")}?size=small`}
                                label={t("inventory.print_no_picture")}
                                onSettled={() => {
                                  setSettled((s) => new Set(s).add(m.recordId));
                                }}
                              />
                            ) : null}
                          </span>
                        </td>
                        <th scope="row">
                          <strong>{m.title}</strong>
                          {m.number === "" ? null : <div>{m.number}</div>}
                          {typeof m.note === "string" ? (
                            <div className={own.note}>{m.note}</div>
                          ) : null}
                        </th>
                        <td>{m.expectedLabel ?? t("inventory.no_place")}</td>
                        <td>{localDayOf(m.since)}</td>
                        <td>
                          <span className={own.box} aria-hidden="true" />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </>
  );
}

export default MissingPrintout;
