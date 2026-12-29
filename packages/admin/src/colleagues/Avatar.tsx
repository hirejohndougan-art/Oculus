/** Someone's photo in a circle, or their initials: beside their name, so read by nobody. */
import { initials } from "../frame/initials";
import { directoryPath, type Colleague } from "./model";
import styles from "./colleagues.module.css";

const SIZES = { small: styles.small, medium: styles.medium, large: styles.large };

export function Avatar(props: {
  readonly person: Pick<Colleague, "userId" | "displayName" | "photo">;
  readonly size: keyof typeof SIZES;
  /** A picture chosen and not saved yet, and how close it is brought. */
  readonly picked?: { readonly source: string; readonly zoom: number } | undefined;
}) {
  const { person, picked } = props;
  const source =
    picked?.source ??
    (person.photo === null
      ? undefined
      : `${directoryPath(person.userId, "/photo")}?v=${encodeURIComponent(person.photo)}`);
  return (
    <span className={`${styles.avatar} ${SIZES[props.size]}`} aria-hidden="true">
      {source === undefined ? (
        initials(person.displayName)
      ) : (
        <img
          src={source}
          alt=""
          style={picked === undefined ? undefined : { transform: `scale(${String(picked.zoom)})` }}
        />
      )}
    </span>
  );
}
