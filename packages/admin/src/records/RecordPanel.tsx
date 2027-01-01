/**
 * One panel of a record's page (T-204d). On the record's tabs it is one line:
 * its name, where it stands ("Never checked") and a button that opens it at the
 * side of the page (across it on a phone); elsewhere, and for a person who has
 * every field open, it is the whole panel, as before. What was typed in it
 * stays when it is shut. A link to its heading opens it.
 */
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { Button } from "../components/ui";
import { t } from "../i18n";
import styles from "./Records.module.css";
import own from "./RecordPanel.module.css";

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
  const opener = useRef<HTMLSpanElement>(null);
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
    <section className={`${styles.panel} ${own.panelLine}`} aria-labelledby={props.titleId}>
      <div className={own.panelHead}>
        <h2 id={props.titleId} className={own.panelName}>
          {props.title}
        </h2>
        <span className={props.warn === true ? own.panelWarning : own.panelStatus}>
          {props.status}
        </span>
        <span ref={opener}>
          <Button
            variant="link"
            expanded={open}
            aria-label={t("records.panel.open_one", { title: props.title })}
            onPress={() => {
              setOpen(true);
              setOpened(true);
            }}
          >
            {t("records.panel.open")}
          </Button>
        </span>
      </div>
      {opened ? (
        <SidePanel
          title={props.title}
          open={open}
          onClose={() => {
            // On a phone the button can take the focus only once the panel is gone.
            flushSync(() => {
              setOpen(false);
            });
            opener.current?.querySelector("button")?.focus();
          }}
        >
          {props.children}
        </SidePanel>
      ) : null}
    </section>
  );
}

/** What the Tab key stops at. */
const STOPS =
  "a[href], button:not([disabled]), input:not([disabled]):not([type=hidden]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]";

/** The panel itself, at the side: the page behind it waits until it is shut. */
function SidePanel(props: {
  readonly title: string;
  readonly open: boolean;
  readonly onClose: () => void;
  readonly children: ReactNode;
}) {
  const { open, onClose } = props;
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (open) box.current?.focus();
  }, [open]);
  return (
    <div className={own.sidePanelPlace} hidden={!open}>
      {/* A press beside it shuts it; the keyboard has Escape and its Close button. */}
      <div role="presentation" className={own.sidePanelBack} onClick={onClose} />
      <div
        ref={box}
        role="dialog"
        aria-modal="true"
        aria-label={props.title}
        tabIndex={-1}
        className={own.sidePanel}
        onKeyDown={(event) => {
          if (event.defaultPrevented) return;
          if (event.key === "Escape") {
            event.stopPropagation();
            onClose();
            return;
          }
          // A list or menu opened from it lives outside it and keeps its own keys.
          if (event.key !== "Tab" || !event.currentTarget.contains(event.target as Node)) return;
          const stops = [...event.currentTarget.querySelectorAll<HTMLElement>(STOPS)].filter(
            (el) => el.tabIndex >= 0 && el.closest("[hidden], [inert]") === null,
          );
          const end = event.shiftKey ? stops[0] : stops.at(-1);
          const at = document.activeElement;
          if (at !== end && !(event.shiftKey && at === event.currentTarget)) return;
          event.preventDefault();
          (event.shiftKey ? stops.at(-1) : stops[0])?.focus();
        }}
      >
        <div className={own.sidePanelHead}>
          <strong>{props.title}</strong>
          <Button
            variant="secondary"
            aria-label={t("records.panel.close_one", { title: props.title })}
            onPress={onClose}
          >
            {t("records.panel.close")}
          </Button>
        </div>
        {/* Panels inside this one are whole: a line would open over it. */}
        <PanelLines value={false}>
          <div className={own.panelBody}>{props.children}</div>
        </PanelLines>
      </div>
    </div>
  );
}
