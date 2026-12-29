/**
 * The place and the day a spreadsheet's box and folder columns need (T-116),
 * with the boxes a check says would be made.
 */
import { Note } from "../components/ui";
import { t } from "../i18n";
import { Choice, TextInput } from "../records/controls";
import styles from "../records/Records.module.css";
import { boxPlaces, useStorage } from "../storage/queries";
import type { BoxesPlanned } from "./sheetApi";

/** Where the boxes a spreadsheet names are, and the day the records go in them. */
export function BoxPlace(props: {
  readonly placeId: string;
  readonly movedOn: string;
  readonly boxes: BoxesPlanned | undefined;
  readonly isDisabled?: boolean;
  readonly onPlace: (id: string) => void;
  readonly onDay: (day: string) => void;
}) {
  const storage = useStorage();
  const { boxes } = props;
  const places = storage.data === undefined ? [] : boxPlaces(storage.data);
  return (
    <fieldset className={styles.fieldset}>
      <legend className={styles.legend}>{t("admin.sheets.boxes.title")}</legend>
      <p className={styles.meta}>{t("admin.sheets.boxes.intro")}</p>
      {storage.data !== undefined && places.length === 0 ? (
        <Note tone="amber">{t("admin.sheets.boxes.no_places")}</Note>
      ) : (
        <Choice
          label={t("admin.sheets.boxes.place")}
          value={props.placeId}
          options={places}
          isDisabled={props.isDisabled === true}
          onChange={props.onPlace}
        />
      )}
      <TextInput
        label={t("admin.sheets.boxes.day")}
        value={props.movedOn}
        onChange={props.onDay}
        maxLength={10}
        isReadOnly={props.isDisabled === true}
        help={t("admin.storage.storage_panel.yyyy_mm_dd")}
      />
      {boxes === undefined ? null : boxes.placeNeeded ? (
        <p>{t("admin.sheets.boxes.needed")}</p>
      ) : boxes.made.length === 0 ? null : (
        <>
          <p>{t("admin.sheets.boxes.made")}</p>
          <ul aria-label={t("admin.sheets.boxes.made")}>
            {boxes.made.map((m) => (
              <li key={m}>{m}</li>
            ))}
          </ul>
        </>
      )}
    </fieldset>
  );
}
