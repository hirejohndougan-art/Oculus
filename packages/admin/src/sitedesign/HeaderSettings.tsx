/**
 * What a header has besides its elements, in Design › Headers and Footers
 * and an exhibit's own header (T-206b, T-209a): its picture, another on the
 * home page (or the exhibit's main page) when that has one of its own, and
 * whether the menu stays in view as visitors scroll. The elements are the
 * same on every page, so the menu is in both headers.
 */
import { CheckboxButton, CheckboxField } from "react-aria-components";
import { t } from "../i18n";
import records from "../records/Records.module.css";
import settings from "../settings/Settings.module.css";
import HeaderPictureCard from "./HeaderPictureCard";
import styles from "./SiteDesign.module.css";
import type { BuiltPart } from "./types";

export type HeaderSettingsOf = Pick<BuiltPart, "picture" | "homePicture" | "sticky">;

export default function HeaderSettings(props: {
  readonly siteId: string;
  readonly value: HeaderSettingsOf;
  /** Whose home page: the site's, or an exhibit's main page. */
  readonly of: "site" | "exhibit";
  /** False for someone who may only edit the exhibit (T-207f): a site manager chooses its pictures. */
  readonly pictures?: boolean;
  readonly onChange: (value: HeaderSettingsOf) => void;
}) {
  const { siteId, value, of, onChange } = props;
  const { picture, homePicture, sticky } = value;
  const own = homePicture !== undefined;
  const check = (label: string, isSelected: boolean, change: (on: boolean) => void) => (
    <CheckboxField isSelected={isSelected} onChange={change}>
      <CheckboxButton className={settings.check}>
        <span className={settings.box} aria-hidden="true" />
        {label}
      </CheckboxButton>
    </CheckboxField>
  );
  return (
    <>
      {props.pictures === false ? (
        <fieldset className={styles.menu}>
          <legend className={records.sectionTitle}>
            {t("admin.sitedesign.header_picture.title")}
          </legend>
          <p>{t("exhibit.header.picture_only")}</p>
        </fieldset>
      ) : (
        <>
          <fieldset className={styles.menu}>
            <legend className={records.sectionTitle}>
              {t(own ? "header.home.elsewhere" : "admin.sitedesign.header_picture.title")}
            </legend>
            <HeaderPictureCard
              siteId={siteId}
              picture={picture}
              everywhere={!own}
              onChange={(next) => {
                onChange({ ...value, picture: next });
              }}
            />
            {check(t(`header.home.own_${of}`), own, (on) => {
              onChange({
                ...(picture === undefined ? {} : { picture }),
                // It starts as the picture there is, so nothing changes until someone changes it.
                ...(on ? { homePicture: picture ?? { kind: "icons" } } : {}),
                ...(sticky === undefined ? {} : { sticky }),
              });
            })}
            <p className={records.meta}>{t("header.home.help")}</p>
          </fieldset>
          {own ? (
            <fieldset className={styles.menu}>
              <legend className={records.sectionTitle}>{t(`header.home.picture_${of}`)}</legend>
              <HeaderPictureCard
                siteId={siteId}
                picture={homePicture}
                everywhere={false}
                onChange={(next) => {
                  onChange({ ...value, homePicture: next });
                }}
              />
            </fieldset>
          ) : null}
        </>
      )}
      <fieldset className={styles.menu}>
        <legend className={records.sectionTitle}>{t("header.stays.title")}</legend>
        {check(t("header.stays.menu"), sticky === true, (on) => {
          onChange({
            ...(picture === undefined ? {} : { picture }),
            ...(homePicture === undefined ? {} : { homePicture }),
            ...(on ? { sticky: true as const } : {}),
          });
        })}
        <p className={records.meta}>{t("header.stays.help")}</p>
      </fieldset>
    </>
  );
}
