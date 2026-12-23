/**
 * A searchable icon picker (T-124i): the 1,100 artifact icons by name,
 * narrowed by a category. The chosen icon's id goes to `onChange`; "" means
 * "no choice", where the name-based guess stays the icon. Only the first
 * `SHOWN` matches are drawn, so a broad search stays quick.
 */
import { useMemo, useState } from "react";
import { Button as AriaButton } from "react-aria-components";
import { Button } from "../components/ui";
import { Choice, TextInput } from "../records/controls";
import { ArtifactIcon } from "./ArtifactIcon";
import { ARTIFACT_ICONS, artifactIcon, isArtifactIconId } from "./artifact-icons";
import styles from "./IconPicker.module.css";
import { t } from "../i18n";

const SHOWN = 60;

export function IconPicker(props: {
  readonly label: string;
  /** The saved icon id, or "" for none. */
  readonly value: string;
  readonly onChange: (id: string) => void;
  readonly isDisabled?: boolean;
  /** What "no choice" does, in words (shown beside the icon). */
  readonly noneMeans?: string;
}) {
  const [words, setWords] = useState("");
  const [category, setCategory] = useState("");
  const categories = useMemo(
    () => [...new Set(ARTIFACT_ICONS.map((i) => i.category))].sort((a, b) => a.localeCompare(b)),
    [],
  );
  const shown = useMemo(() => {
    const q = words.trim().toLowerCase();
    return ARTIFACT_ICONS.filter(
      (i) =>
        (category === "" || i.category === category) &&
        (q === "" || i.name.toLowerCase().includes(q) || i.category.toLowerCase().includes(q)),
    );
  }, [words, category]);
  const has = props.value !== "" && isArtifactIconId(props.value);
  const disabled = props.isDisabled ?? false;
  return (
    <div className={styles.picker} role="group" aria-label={props.label}>
      <div className={styles.current}>
        {has ? <ArtifactIcon id={props.value} size={32} /> : null}
        <span>
          {has
            ? t("admin.icons.icon_picker.icon_props", { props: artifactIcon(props.value).name })
            : (props.noneMeans ?? t("admin.icons.icon_picker.no_icon_chosen_the_name"))}
        </span>
        {has ? (
          <Button
            variant="secondary"
            isDisabled={disabled}
            onPress={() => {
              props.onChange("");
            }}
          >
            {t("admin.icons.icon_picker.use_the_default")}
          </Button>
        ) : null}
      </div>
      <div className={styles.filters}>
        <TextInput
          label={t("admin.icons.icon_picker.search_icons")}
          value={words}
          onChange={setWords}
          isReadOnly={disabled}
          maxLength={60}
        />
        <Choice
          label={t("admin.icons.icon_picker.category")}
          value={category}
          options={[
            { id: "", label: t("admin.icons.icon_picker.all_categories") },
            ...categories.map((c) => ({ id: c, label: c })),
          ]}
          onChange={setCategory}
          isDisabled={disabled}
        />
      </div>
      {shown.length === 0 ? (
        <p>{t("admin.icons.icon_picker.no_icon_matches")}</p>
      ) : (
        <ul className={styles.grid} aria-label={t("admin.icons.icon_picker.icons")}>
          {shown.slice(0, SHOWN).map((icon) => (
            <li key={icon.id}>
              <AriaButton
                className={`${styles.choice} ${icon.id === props.value ? styles.chosen : ""}`}
                aria-pressed={icon.id === props.value}
                isDisabled={disabled}
                onPress={() => {
                  props.onChange(icon.id);
                }}
              >
                <ArtifactIcon id={icon.id} size={32} />
                <span>{icon.name}</span>
              </AriaButton>
            </li>
          ))}
        </ul>
      )}
      {shown.length > SHOWN ? (
        <p>
          {t("admin.icons.icon_picker.showing_shown_of_shown_number_search", {
            SHOWN,
            shown: shown.length,
          })}
        </p>
      ) : null}
    </div>
  );
}
