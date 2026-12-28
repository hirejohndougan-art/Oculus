/**
 * A picture as the browser shows it (S-2810). The server sends each person a
 * few files at a time, so one it couldn't send yet is asked for again; the
 * archive's is its record's own, looked up once it is on the screen.
 */
import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Pictures } from "../builder/blueprint/adapter/pictures";
import { t } from "../i18n";
import { contentOf, usable, type Picture } from "./sources";
import styles from "./Browser.module.css";

/** How often a picture is asked for before it is said to be missing. */
const TRIES = 6;

function Tried(props: { readonly src: string; readonly alt: string }) {
  const [tried, setTried] = useState(0);
  const waiting = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(
    () => () => {
      clearTimeout(waiting.current);
    },
    [],
  );
  if (tried >= TRIES)
    return <span className={styles.noPicture}>{t("builder.pictures.no_image")}</span>;
  const again = tried === 0 ? "" : `${props.src.includes("?") ? "&" : "?"}try=${String(tried)}`;
  return (
    <img
      src={`${props.src}${again}`}
      alt={props.alt}
      loading="lazy"
      onError={() => {
        clearTimeout(waiting.current);
        waiting.current = setTimeout(
          () => {
            setTried(tried + 1);
          },
          300 * (tried + 1),
        );
      }}
    />
  );
}

export function PictureImage(props: {
  readonly siteId: string;
  readonly picture: Picture;
  /** "" where its name is beside it. */
  readonly alt: string;
}) {
  const { siteId, picture } = props;
  const { media, record } = picture;
  const own = useQuery({
    queryKey: ["site-media", siteId, "record-image", record?.id],
    enabled: record !== undefined,
    staleTime: 60_000,
    queryFn: async () => {
      const pictures = new Pictures(siteId, true);
      const value = { recordId: record?.id ?? "" };
      await pictures.know(value);
      return pictures.url(value);
    },
  });
  if (media !== undefined && !usable(media))
    return (
      <span className={styles.noPicture}>
        {media.scan === "infected"
          ? t("builder.pictures.infected")
          : t("builder.pictures.being_checked")}
      </span>
    );
  // Its version: another picture put in its place is another file.
  const src =
    media === undefined ? own.data : `${contentOf(siteId, media.id)}?v=${String(media.version)}`;
  if (src === undefined) return <span className={styles.noPicture} />;
  if (src === "") return <span className={styles.noPicture}>{t("builder.pictures.no_image")}</span>;
  return <Tried key={src} src={src} alt={props.alt} />;
}
