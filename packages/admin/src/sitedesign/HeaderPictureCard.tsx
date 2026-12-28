/**
 * The header's picture (T-206b), in Design › Headers and Footers: the
 * falling icons, one of the site's pictures, a plain color of the theme, or
 * nothing; how high and wide it is, and whether it is above, behind or
 * below the menu, with a small drawing of the two screens. Saved with the
 * header; the server checks it (core's `checkHeaderPicture`).
 */
import { useId } from "react";
import { useQuery } from "@tanstack/react-query";
import { CheckboxButton, CheckboxField } from "react-aria-components";
import { api, problemText } from "../api";
import { Note, TextLink } from "../components/ui";
import { t } from "../i18n";
import { Choice, TextInput } from "../records/controls";
import records from "../records/Records.module.css";
import settings from "../settings/Settings.module.css";
import { ChoosePicture } from "./ChoosePicture";
import styles from "./HeaderPictureCard.module.css";
import {
  COLOR_LABELS,
  type HeaderPicture,
  type SiteMedia,
  type SiteThemeUnreadable,
  type SiteThemeView,
} from "./types";
import { pictureWords } from "./pictureWords";

/** Core's HEADER_PICTURE_HEIGHTS and HEADER_PICTURE_COLORS (a test compares them). */
export const HEIGHTS = { min: 40, max: 480, usual: 160, phone: 96 } as const;
export const BAND_COLORS = [
  "accent",
  "highlight",
  "surface",
  "border",
  "headerBackground",
  "footerBackground",
] as const;

const KINDS = ["icons", "image", "color", "none"] as const;
const PLACES = ["above", "behind", "below"] as const;
const WIDTHS = ["screen", "page"] as const;

const KIND_NAMES = {
  icons: "admin.sitedesign.header_picture.kind_icons",
  image: "admin.sitedesign.header_picture.kind_image",
  color: "admin.sitedesign.header_picture.kind_color",
  none: "admin.sitedesign.header_picture.kind_none",
} as const;
const PLACE_NAMES = {
  above: "admin.sitedesign.header_picture.place_above",
  behind: "admin.sitedesign.header_picture.place_behind",
  below: "admin.sitedesign.header_picture.place_below",
} as const;
const WIDTH_NAMES = {
  screen: "admin.sitedesign.header_picture.width_screen",
  page: "admin.sitedesign.header_picture.width_page",
} as const;

const usable = (m: SiteMedia) => m.scan === "clean" || m.scan === "not_scanned";

type Look = Pick<HeaderPicture, "height" | "phoneHeight" | "width" | "place">;

/** The size and place, kept when another kind is chosen. */
const lookOf = ({ height, phoneHeight, width, place }: Look): Look => ({
  ...(height === undefined ? {} : { height }),
  ...(phoneHeight === undefined ? {} : { phoneHeight }),
  ...(width === undefined ? {} : { width }),
  ...(place === undefined ? {} : { place }),
});

export default function HeaderPictureCard(props: {
  readonly siteId: string;
  /** Undefined while the site has never chosen: the falling icons. */
  readonly picture: HeaderPicture | undefined;
  readonly onChange: (picture: HeaderPicture) => void;
  /** Whether it is the picture of every page: one for some pages doesn't say so. */
  readonly everywhere?: boolean;
}) {
  const { siteId, onChange } = props;
  // A header can have two of these (T-209a): each its own set of choices.
  const group = useId();
  const picture: HeaderPicture = props.picture ?? { kind: "icons" };
  const { kind } = picture;
  const media = useQuery({
    queryKey: ["site-media", siteId, "picker"],
    queryFn: async () =>
      (await api<{ media: readonly SiteMedia[] }>(`/api/sites/${encodeURIComponent(siteId)}/media`))
        .media,
    enabled: kind === "image",
  });
  const images = (media.data ?? []).filter(usable);
  const choose = (next: (typeof KINDS)[number]) => {
    if (next === kind) return;
    if (next === "none") onChange({ kind: "none" });
    else if (next === "color") onChange({ kind: "color", color: "accent", ...lookOf(picture) });
    else if (next === "image") onChange({ kind: "image", decorative: true, ...lookOf(picture) });
    else onChange({ kind: "icons", ...lookOf(picture) });
  };
  const chooseImage = (id: string) => {
    const said = (images.find((m) => m.id === id)?.description ?? "").slice(0, 250);
    onChange({
      kind: "image",
      mediaId: id,
      ...(said === "" ? { decorative: true } : { description: said }),
      ...lookOf(picture),
    });
  };
  return (
    <>
      {props.everywhere === false ? null : (
        <p className={records.meta}>{t("admin.sitedesign.header_picture.help")}</p>
      )}
      <div className={settings.row}>
        <Choice
          label={t("admin.sitedesign.header_picture.kind")}
          value={kind}
          options={KINDS.map((id) => ({ id, label: t(KIND_NAMES[id]) }))}
          onChange={(value) => {
            choose(KINDS.find((k) => k === value) ?? "icons");
          }}
        />
        {kind === "color" ? (
          <Choice
            label={t("admin.sitedesign.header_picture.color")}
            value={picture.color ?? "accent"}
            options={BAND_COLORS.map((id) => ({ id, label: COLOR_LABELS[id] }))}
            onChange={(color) => {
              onChange({ ...picture, color });
            }}
          />
        ) : null}
      </div>
      {kind !== "image" ? null : (
        <ChoosePicture
          siteId={siteId}
          label={t("admin.sitedesign.header_picture.from_archive")}
          help={t("admin.sitedesign.header_picture.from_archive_help")}
          photo={
            picture.recordId === undefined
              ? undefined
              : { recordId: picture.recordId, description: picture.description ?? "" }
          }
          onChange={(photo) => {
            const { recordId, mediaId, description = "" } = photo ?? {};
            onChange({
              kind: "image",
              ...(recordId === undefined ? {} : { recordId }),
              ...(mediaId === undefined ? {} : { mediaId }),
              ...(description === "" ? { decorative: true } : { description }),
              ...lookOf(picture),
            });
          }}
        />
      )}
      {kind !== "image" ? null : media.error !== null ? (
        <Note tone="amber" alert>
          {problemText(media.error)}
        </Note>
      ) : media.data !== undefined && images.length === 0 ? (
        <Note tone="blue">
          {t("admin.sitedesign.header_picture.no_images")}{" "}
          <TextLink href={`/sites/${siteId}/design/media`}>
            {t("admin.sitedesign.header_picture.open_media")}
          </TextLink>
        </Note>
      ) : (
        <fieldset className={styles.images}>
          <legend>{t("admin.sitedesign.header_picture.image")}</legend>
          {images.map((m) => (
            <label key={m.id} className={styles.image}>
              <input
                type="radio"
                name={group}
                checked={picture.mediaId === m.id}
                onChange={() => {
                  chooseImage(m.id);
                }}
              />
              <img
                src={`/api/sites/${encodeURIComponent(siteId)}/media/${m.id}/content`}
                alt=""
                loading="lazy"
              />
              <span>{pictureWords(m)}</span>
            </label>
          ))}
        </fieldset>
      )}
      {kind === "image" && picture.mediaId !== undefined ? (
        <>
          <CheckboxField
            isSelected={picture.decorative === true}
            onChange={(decorative) => {
              const said = images.find((m) => m.id === picture.mediaId)?.description ?? "";
              onChange({
                kind: "image",
                ...(picture.mediaId === undefined ? {} : { mediaId: picture.mediaId }),
                ...(decorative ? { decorative } : { description: said }),
                ...lookOf(picture),
              });
            }}
          >
            <CheckboxButton className={settings.check}>
              <span className={settings.box} aria-hidden="true" />
              {t("admin.sitedesign.header_picture.decorative")}
            </CheckboxButton>
          </CheckboxField>
          {picture.decorative === true ? null : (
            <TextInput
              label={t("admin.sitedesign.header_picture.description")}
              help={t("admin.sitedesign.header_picture.description_help")}
              value={picture.description ?? ""}
              maxLength={250}
              isRequired
              onChange={(description) => {
                onChange({ ...picture, description });
              }}
            />
          )}
        </>
      ) : null}
      {kind === "none" ? null : (
        <>
          <div className={settings.row}>
            <Height
              label={(n) => t("admin.sitedesign.header_picture.height", { n })}
              value={picture.height ?? HEIGHTS.usual}
              onChange={(height) => {
                onChange({ ...picture, height });
              }}
            />
            <Height
              label={(n) => t("admin.sitedesign.header_picture.phone_height", { n })}
              value={picture.phoneHeight ?? HEIGHTS.phone}
              onChange={(phoneHeight) => {
                onChange({ ...picture, phoneHeight });
              }}
            />
          </div>
          <div className={settings.row}>
            <Choice
              label={t("admin.sitedesign.header_picture.place")}
              value={picture.place ?? "above"}
              options={PLACES.map((id) => ({ id, label: t(PLACE_NAMES[id]) }))}
              onChange={(value) => {
                const place = PLACES.find((p) => p === value) ?? "above";
                // Behind the menu it needs room around it to be seen.
                const room = place === "behind" && (picture.height ?? HEIGHTS.usual) < 200;
                onChange({ ...picture, place, ...(room ? { height: 200 } : {}) });
              }}
            />
            <Choice
              label={t("admin.sitedesign.header_picture.width")}
              value={picture.width ?? "screen"}
              options={WIDTHS.map((id) => ({ id, label: t(WIDTH_NAMES[id]) }))}
              onChange={(value) => {
                onChange({ ...picture, width: value === "page" ? "page" : "screen" });
              }}
            />
          </div>
          <Drawing siteId={siteId} picture={picture} />
        </>
      )}
    </>
  );
}

function Height(props: {
  readonly label: (n: number) => string;
  readonly value: number;
  readonly onChange: (n: number) => void;
}) {
  const id = useId();
  return (
    <div className={styles.height}>
      <label htmlFor={id}>{props.label(props.value)}</label>
      <input
        id={id}
        type="range"
        min={HEIGHTS.min}
        max={HEIGHTS.max}
        step={4}
        value={props.value}
        onChange={(event) => {
          props.onChange(Number(event.target.value));
        }}
      />
    </div>
  );
}

/** A small drawing of the top of a page, a quarter of its size, on a computer and a phone. */
function Drawing(props: { readonly siteId: string; readonly picture: HeaderPicture }) {
  const { siteId, picture } = props;
  const theme = useQuery({
    queryKey: ["site", siteId, "theme"],
    queryFn: () =>
      api<{ settings: SiteThemeView | SiteThemeUnreadable | null }>(
        `/api/sites/${encodeURIComponent(siteId)}/theme`,
      ),
  });
  const look = theme.data?.settings;
  const colors =
    look === undefined || look === null || "unreadableTheme" in look
      ? undefined
      : (look.effective.colors as Readonly<Record<string, string>>);
  const place = picture.place ?? "above";
  const band = (height: number) => (
    <div
      className={styles.band}
      data-place={place}
      data-width={picture.width ?? "screen"}
      style={{
        height: `${String(height / 4)}px`,
        ...(picture.kind === "color" ? { background: colors?.[picture.color ?? "accent"] } : {}),
      }}
    >
      {picture.kind === "image" && picture.mediaId !== undefined ? (
        <img
          src={`/api/sites/${encodeURIComponent(siteId)}/media/${picture.mediaId}/content`}
          alt=""
        />
      ) : null}
      {picture.kind === "icons" ? <span className={styles.dots} /> : null}
    </div>
  );
  const screen = (name: string, className: string | undefined, height: number) => (
    <figure className={className}>
      <div className={styles.page} aria-hidden="true">
        {place === "below" ? null : band(height)}
        <div
          className={styles.bar}
          style={place === "behind" ? { minHeight: `${String(height / 4)}px` } : {}}
        >
          <span />
          <span />
        </div>
        {place === "below" ? band(height) : null}
      </div>
      <figcaption>{name}</figcaption>
    </figure>
  );
  return (
    <div
      className={styles.drawings}
      role="group"
      aria-label={t("admin.sitedesign.header_picture.preview")}
    >
      {screen(
        t("admin.sitedesign.header_picture.on_computer"),
        styles.computer,
        picture.height ?? HEIGHTS.usual,
      )}
      {screen(
        t("admin.sitedesign.header_picture.on_phone"),
        styles.phone,
        picture.phoneHeight ?? HEIGHTS.phone,
      )}
    </div>
  );
}
