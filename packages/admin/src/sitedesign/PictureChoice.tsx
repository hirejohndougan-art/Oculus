/**
 * One of the site's own pictures, or none, for a news post (S-2850) or the
 * site's shared links (S-2860): small
 * pictures to choose from, by their descriptions. More are added in Pictures.
 */
import { useId } from "react";
import { useQuery } from "@tanstack/react-query";
import { api, problemText } from "../api";
import { Note, TextLink } from "../components/ui";
import { t } from "../i18n";
import records from "../records/Records.module.css";
import styles from "./HeaderPictureCard.module.css";
import { siteMediaKey } from "./MediaTab";
import type { SiteMedia } from "./types";
import { pictureWords } from "./pictureWords";

export const mediaAddress = (siteId: string, id: string) =>
  `/api/sites/${encodeURIComponent(siteId)}/media/${encodeURIComponent(id)}/content`;

export function PictureChoice(props: {
  readonly siteId: string;
  /** What it is for; a news post's when left out. */
  readonly label?: string;
  readonly value: string | undefined;
  readonly errors: readonly string[];
  readonly onChange: (mediaId: string | undefined) => void;
}) {
  const { siteId, value, errors, onChange } = props;
  const group = useId();
  const media = useQuery({
    queryKey: siteMediaKey(siteId),
    queryFn: async () =>
      (await api<{ media: SiteMedia[] }>(`/api/sites/${encodeURIComponent(siteId)}/media`)).media,
  });
  const images = (media.data ?? []).filter((m) => m.scan === "clean" || m.scan === "not_scanned");
  return (
    <fieldset className={styles.images}>
      <legend>{props.label ?? t("news.picture")}</legend>
      {media.error === null ? null : <Note tone="amber">{problemText(media.error)}</Note>}
      <label className={styles.image}>
        <input
          type="radio"
          name={group}
          checked={value === undefined}
          onChange={() => {
            onChange(undefined);
          }}
        />
        <span>{t("news.no_picture")}</span>
      </label>
      {images.map((m) => (
        <label key={m.id} className={styles.image}>
          <input
            type="radio"
            name={group}
            checked={value === m.id}
            onChange={() => {
              onChange(m.id);
            }}
          />
          <img src={mediaAddress(siteId, m.id)} alt="" loading="lazy" />
          <span>{pictureWords(m)}</span>
        </label>
      ))}
      <p className={records.meta}>
        <TextLink href={`/sites/${siteId}/design/media`}>{t("news.add_picture")}</TextLink>
      </p>
      {errors.length === 0 ? null : <Note tone="amber">{errors.join(" ")}</Note>}
    </fieldset>
  );
}
