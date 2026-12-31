/**
 * The ring that spreads from the bell (S-3400). Its own chunk, loaded when
 * there is something to say; Bell.tsx says when it runs.
 */
import styles from "./pulse.module.css";

export default function Pulse(props: { readonly urgent: boolean }) {
  return (
    <span
      className={styles.pulse}
      data-urgent={props.urgent}
      data-testid="bell-pulse"
      aria-hidden="true"
    />
  );
}
