/**
 * One artifact icon (T-124) as decoration: a span whose background is the
 * picture, hidden from screen readers (the label beside it names the
 * thing). Not an `<img>`, so the screens' checks that no image is ever made
 * from a record's text keep their meaning. The picture is a `data:` URL
 * made from fixed markup in the repository; the admin's policy allows
 * `data:` images (admin-files.ts), and the style is set through the CSSOM.
 */
import type { CSSProperties } from "react";
import { artifactIconDataUrl } from "./artifact-icons";
import styles from "./ArtifactIcon.module.css";

export function ArtifactIcon(props: {
  readonly id: string;
  readonly size?: number;
  readonly className?: string;
}) {
  const size = props.size ?? 24;
  const style: CSSProperties = {
    width: `${String(size)}px`,
    height: `${String(size)}px`,
    backgroundImage: `url("${artifactIconDataUrl(props.id, size)}")`,
  };
  return (
    <span
      className={props.className === undefined ? styles.icon : `${styles.icon} ${props.className}`}
      style={style}
      aria-hidden="true"
      data-artifact-icon={props.id}
    />
  );
}
