/**
 * A picture added to a page Oculus draws itself (S-1120): one of the site's
 * own images, chosen by looking at them, what it shows in words, a caption,
 * and whether it has a line of its own or sits beside the next element.
 * Media that failed its virus scan, or is still being checked, isn't offered.
 */
import { useId } from "react";
import { useQuery } from "@tanstack/react-query";
import { api, problemText } from "../api";
import { Note, TextLink } from "../components/ui";
import { t } from "../i18n";
import { Choice, TextInput } from "../records/controls";
import cards from "./HeaderPictureCard.module.css";
import styles from "./PartPicture.module.css";
import type { BlockRow } from "./PagesTab";
import type { SiteMedia } from "./types";
import { pictureWords } from "./pictureWords";

export type Side = "left" | "right";

const usable = (m: SiteMedia) => m.scan === "clean" || m.scan === "not_scanned";

const contentOf = (siteId: string, id: string) =>
  `/api/sites/${encodeURIComponent(siteId)}/media/${encodeURIComponent(id)}/content`;

/** The site's images that can be shown; the key is shared with the header's picture. */
function useImages(siteId: string) {
  return useQuery({
    queryKey: ["site-media", siteId, "picker"],
    queryFn: async () =>
      (await api<{ media: readonly SiteMedia[] }>(`/api/sites/${encodeURIComponent(siteId)}/media`))
        .media,
    select: (all) => all.filter(usable),
  });
}

export function PartPictureFields(props: {
  readonly siteId: string;
  readonly block: BlockRow;
  readonly beside: Side | undefined;
  readonly onChange: (block: BlockRow, beside: Side | undefined) => void;
}) {
  const { siteId, block, beside, onChange } = props;
  const group = useId();
  const media = useImages(siteId);
  const images = media.data;
  const wordsOf = (id: string) =>
    (images?.find((m) => m.id === id)?.description ?? "").slice(0, 250);
  const choose = (id: string) => {
    // Media's own words, unless someone wrote others here.
    const own = block.description.trim();
    const description = own === "" || own === wordsOf(block.recordId) ? wordsOf(id) : own;
    onChange({ ...block, recordId: id, description }, beside);
  };
  const isGone =
    images !== undefined && block.recordId !== "" && !images.some((m) => m.id === block.recordId);
  return (
    <>
      {isGone ? <Note tone="amber">{t("page_parts.picture.gone")}</Note> : null}
      {media.error !== null ? (
        <Note tone="amber" alert>
          {problemText(media.error)}
        </Note>
      ) : images === undefined ? (
        <p role="status">{t("page_parts.picture.loading")}</p>
      ) : images.length === 0 ? (
        <Note tone="blue">
          {t("page_parts.picture.none")}{" "}
          <TextLink href={`/sites/${siteId}/design/media`}>
            {t("page_parts.picture.open_media")}
          </TextLink>
        </Note>
      ) : (
        <fieldset className={`${cards.images} ${styles.choices}`}>
          <legend>{t("page_parts.picture.image")}</legend>
          {images.map((m) => (
            <label key={m.id} className={cards.image}>
              <input
                type="radio"
                name={group}
                checked={block.recordId === m.id}
                onChange={() => {
                  choose(m.id);
                }}
              />
              <img src={contentOf(siteId, m.id)} alt="" loading="lazy" />
              <span>{pictureWords(m)}</span>
            </label>
          ))}
        </fieldset>
      )}
      <TextInput
        label={t("page_parts.picture.description")}
        help={t("page_parts.picture.description_help")}
        value={block.description}
        maxLength={250}
        isRequired
        onChange={(description) => {
          onChange({ ...block, description }, beside);
        }}
      />
      <TextInput
        label={t("page_parts.picture.caption")}
        value={block.caption}
        maxLength={500}
        onChange={(caption) => {
          onChange({ ...block, caption }, beside);
        }}
      />
      <Choice
        label={t("page_parts.picture.side")}
        help={t("page_parts.picture.side_help")}
        value={beside ?? "own"}
        options={[
          { id: "own", label: t("page_parts.picture.side_own") },
          { id: "left", label: t("page_parts.picture.side_left") },
          { id: "right", label: t("page_parts.picture.side_right") },
        ]}
        onChange={(value) => {
          onChange(block, value === "left" || value === "right" ? value : undefined);
        }}
      />
    </>
  );
}

/** The picture in the page's outline, at the side it goes. */
export function PartPictureSketch(props: {
  readonly siteId: string;
  readonly block: BlockRow;
  readonly beside: Side | undefined;
}) {
  const { siteId, block, beside } = props;
  const images = useImages(siteId).data;
  const isThere = images?.some((m) => m.id === block.recordId) === true;
  return (
    <span className={styles.sketch} data-side={beside ?? "own"}>
      {isThere ? (
        <img src={contentOf(siteId, block.recordId)} alt="" />
      ) : (
        <span className={styles.empty} />
      )}
      <span>{block.description === "" ? t("page_parts.add.media") : block.description}</span>
    </span>
  );
}
