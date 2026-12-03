/**
 * One artifact icon (T-115) as a decorative image: `alt=""`, so a screen
 * reader passes over it and reads the label beside it instead. The picture
 * is a `data:` URL made from fixed markup in the repository; the admin's
 * policy allows `data:` images (admin-files.ts).
 */
import { artifactIconDataUrl } from "./artifact-icons";

export function ArtifactIcon(props: {
  readonly id: string;
  readonly size?: number;
  readonly className?: string;
}) {
  const size = props.size ?? 24;
  return (
    <img
      className={props.className}
      src={artifactIconDataUrl(props.id, size)}
      alt=""
      width={size}
      height={size}
      draggable={false}
    />
  );
}
