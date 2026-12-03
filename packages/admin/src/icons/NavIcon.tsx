/**
 * An artifact icon on a light round tile, for the dark sidebar (T-124): the
 * icons are drawn for light grounds. Decorative; the link's text is its name.
 */
import { ArtifactIcon } from "./ArtifactIcon";
import styles from "./NavIcon.module.css";

export function NavIcon(props: { readonly id: string }) {
  return (
    <span className={styles.tile} aria-hidden="true">
      <ArtifactIcon id={props.id} size={18} className={styles.image} />
    </span>
  );
}
