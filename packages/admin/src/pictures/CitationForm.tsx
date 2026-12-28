/**
 * The questions about where a picture came from (S-2760), and what visitors
 * will see under it. The picture's description, for people who can't see it,
 * is asked beside the picture itself.
 */
import { useId } from "react";
import {
  CITATION_LIMITS,
  PICTURE_PERMISSIONS,
  withoutPart,
  type PictureCitation,
  type PicturePermission,
} from "@oculus/core/picture-citation";
import "../builder/words";
import { t } from "../i18n";
import { TextInput } from "../records/controls";
import { citedHere, mayShow } from "./sources";
import styles from "./Pictures.module.css";

/** What visitors will see under the picture, as they see it. */
export function UnderPicture(props: {
  readonly caption: string;
  readonly source: string | undefined;
}) {
  return (
    <div className={styles.under}>
      <p className={styles.underTitle}>{t("builder.bp.pick.under")}</p>
      {props.caption.trim() === "" && props.source === undefined ? (
        <p>{t("builder.bp.pick.under_nothing")}</p>
      ) : (
        <>
          {props.caption.trim() === "" ? null : <p>{props.caption}</p>}
          {props.source === undefined ? null : <p className={styles.small}>{props.source}</p>}
        </>
      )}
    </div>
  );
}

export function CitationForm(props: {
  readonly value: PictureCitation;
  readonly onChange: (next: PictureCitation) => void;
  /** Said under the heading: why Oculus is asking. */
  readonly why: string;
}) {
  const { value, onChange } = props;
  const permissionId = useId();
  const statusId = useId();
  const field = (key: keyof typeof CITATION_LIMITS, label: string) => (
    <TextInput
      label={label}
      value={value[key] ?? ""}
      maxLength={CITATION_LIMITS[key]}
      onChange={(words) => {
        onChange({ ...value, [key]: words });
      }}
    />
  );
  return (
    <div className={styles.questions}>
      <div>
        <h3 className={styles.heading}>{t("builder.bp.pick.citation")}</h3>
        <p className={styles.small}>{props.why}</p>
      </div>
      {field("title", t("builder.bp.pick.caption"))}
      <div className={styles.pair}>
        {field("creator", t("builder.bp.pick.creator"))}
        {field("date", t("builder.bp.pick.date"))}
      </div>
      <div className={styles.pair}>
        {field("holder", t("builder.bp.pick.holder"))}
        {field("url", t("builder.bp.pick.its_page"))}
      </div>
      {field("credit", t("builder.bp.pick.credit"))}
      <div className={styles.choice}>
        <label htmlFor={permissionId}>{t("builder.bp.pick.may_show")}</label>
        <select
          id={permissionId}
          value={value.permission ?? ""}
          aria-describedby={statusId}
          onChange={(event) => {
            const rest = withoutPart(value, "permission");
            const answer = event.target.value as PicturePermission | "";
            onChange(answer === "" ? rest : { ...rest, permission: answer });
          }}
        >
          {value.permission === undefined ? (
            <option value="">{t("builder.bp.pick.may_show.not_asked")}</option>
          ) : null}
          {PICTURE_PERMISSIONS.map((one) => (
            <option key={one} value={one}>
              {t(`builder.bp.pick.may_show.${one}`)}
            </option>
          ))}
        </select>
        <p id={statusId} role="status" className={mayShow(value) ? styles.good : styles.held}>
          {mayShow(value) ? t("builder.bp.pick.can_show") : t("builder.bp.pick.stays_off")}
        </p>
      </div>
      <UnderPicture caption={value.title ?? ""} source={citedHere(value)?.line} />
    </div>
  );
}
