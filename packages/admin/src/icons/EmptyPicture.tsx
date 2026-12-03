/**
 * A small group of artifact icons above a "nothing here yet" message
 * (T-124). Decoration only: the message beside it says what is empty.
 */
import { ArtifactIcon } from "./ArtifactIcon";
import styles from "./EmptyPicture.module.css";

const SIZES = [56, 44, 36] as const;

export function EmptyPicture(props: { readonly icons: readonly string[] }) {
  return (
    <span className={styles.group} aria-hidden="true" data-testid="empty-picture">
      {props.icons.slice(0, 3).map((id, index) => (
        <ArtifactIcon key={id} id={id} size={SIZES[index] ?? 36} className={styles.icon} />
      ))}
    </span>
  );
}
