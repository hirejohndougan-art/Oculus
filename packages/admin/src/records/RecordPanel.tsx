/**
 * One panel of a record's page (T-204d). On the record's tabs it is one line:
 * its name, where it stands ("Never checked") and a button that opens it in
 * place; elsewhere, and for a person who has every field open, it is the whole
 * panel, as before. What was typed in it stays when it is shut. A link to its
 * heading opens it.
 */
import { createContext, useContext, useState, type ReactNode } from "react";
import { Button } from "../components/ui";
import { t } from "../i18n";
import styles from "./Records.module.css";

/** Whether the panels inside are lines until opened. */
export const PanelLines = createContext(false);

export function RecordPanel(props: {
  readonly titleId: string;
  readonly title: string;
  /** Where it stands, in a few words. */
  readonly status?: string | undefined;
  /** The status is a warning people must not miss (a hazard, an open problem). */
  readonly warn?: boolean;
  /** Never shut: what is in it must be seen. */
  readonly alwaysOpen?: boolean;
  readonly children: ReactNode;
}) {
  const lines = useContext(PanelLines) && props.alwaysOpen !== true;
  const [open, setOpen] = useState(() => globalThis.location.hash === `#${props.titleId}`);
  const [opened, setOpened] = useState(open);
  if (!lines) {
    return (
      <section className={styles.panel} aria-labelledby={props.titleId}>
        <h2 id={props.titleId} className={styles.sectionTitle}>
          {props.title}
        </h2>
        {props.children}
      </section>
    );
  }
  return (
    <section
      className={`${styles.panel} ${styles.panelLine}`}
      data-open={open}
      aria-labelledby={props.titleId}
    >
      <div className={styles.panelHead}>
        <h2 id={props.titleId} className={styles.panelName}>
          {props.title}
        </h2>
        <span className={props.warn === true ? styles.panelWarning : styles.panelStatus}>
          {props.status}
        </span>
        <Button
          variant="link"
          expanded={open}
          aria-label={t(open ? "records.panel.close_one" : "records.panel.open_one", {
            title: props.title,
          })}
          onPress={() => {
            setOpen(!open);
            setOpened(true);
          }}
        >
          {open ? t("records.panel.close") : t("records.panel.open")}
        </Button>
      </div>
      {opened ? (
        <div className={styles.panelBody} hidden={!open}>
          {props.children}
        </div>
      ) : null}
    </section>
  );
}
