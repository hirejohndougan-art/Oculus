/**
 * One post or event as Design lists it (S-2850): its picture, what it is and
 * when, whether visitors see it, Edit, and the rest under More.
 */
import { useState, type ReactNode } from "react";
import { Button } from "../components/ui";
import { t } from "../i18n";
import records from "../records/Records.module.css";
import styles from "./News.module.css";

/** Visitors see it now; will on its day; or don't until it is published. */
export type Showing = "live" | "waiting" | "draft";

const PILLS: Readonly<Record<Showing, string>> = {
  live: records.green,
  waiting: records.blue,
  draft: records.amber,
};

export function NewsCard(props: {
  /** What a screen reader calls it: "Post: …". */
  readonly label: string;
  readonly title: string;
  readonly image?: string | undefined;
  /** Whether a place is kept for a picture where it has none. */
  readonly pictured?: boolean;
  readonly when: string;
  readonly words?: ReactNode;
  readonly showing: Showing;
  readonly onEdit: () => void;
  /** Makes it public, or a draft again. */
  readonly onShow: (published: boolean) => void;
  readonly onDelete: () => void;
  readonly busy: boolean;
  /** One is being written: another isn't opened over it. */
  readonly editing: boolean;
}) {
  const { title, showing, busy } = props;
  const [open, setOpen] = useState(false);
  const [asking, setAsking] = useState(false);
  return (
    <li>
      <div className={styles.card} role="group" aria-label={props.label}>
        {props.pictured === true ? (
          props.image === undefined ? (
            <span className={styles.noPicture} aria-hidden="true" />
          ) : (
            <img className={styles.picture} src={props.image} alt="" loading="lazy" />
          )
        ) : null}
        <div className={styles.words}>
          <strong>{title}</strong>
          <div className={styles.when}>{props.when}</div>
          {props.words}
        </div>
        <span className={`${records.pill} ${PILLS[showing]}`}>{t(`news.showing.${showing}`)}</span>
        <div className={styles.buttons}>
          <Button
            variant="secondary"
            aria-label={t("news.edit_name", { name: title })}
            isDisabled={props.editing}
            onPress={props.onEdit}
          >
            {t("admin.sitedesign.news_events_tabs.edit")}
          </Button>
          <Button
            variant="secondary"
            aria-label={t("page_list.more_name", { name: title })}
            expanded={open}
            onPress={() => {
              setOpen(!open);
              setAsking(false);
            }}
          >
            {t("page_list.more")}
          </Button>
        </div>
        {open ? (
          <div className={styles.more}>
            <Button
              variant="secondary"
              isDisabled={busy}
              onPress={() => {
                props.onShow(showing === "draft");
              }}
            >
              {t(showing === "draft" ? "news.publish" : "news.to_draft")}
            </Button>
            {/* Delete, then confirm: two presses, so a slip doesn't lose one. */}
            {asking ? (
              <>
                <Button variant="secondary" isDisabled={busy} onPress={props.onDelete}>
                  {t("admin.sitedesign.news_events_tabs.delete_props_for_good", { props: title })}
                </Button>
                <Button
                  variant="secondary"
                  autoFocus
                  onPress={() => {
                    setAsking(false);
                  }}
                >
                  {t("admin.sitedesign.news_events_tabs.keep_it")}
                </Button>
              </>
            ) : (
              <Button
                variant="secondary"
                onPress={() => {
                  setAsking(true);
                }}
              >
                {t("admin.sitedesign.news_events_tabs.delete")}
              </Button>
            )}
          </div>
        ) : null}
      </div>
    </li>
  );
}
