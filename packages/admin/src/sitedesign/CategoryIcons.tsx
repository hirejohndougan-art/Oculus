/**
 * Icons for a public site's browse categories (T-124i): one row for each
 * record type the site can hold, with the icon the public home page shows
 * for it. No choice leaves the name-based guess. One picker is open at a
 * time so the page stays light. The choices are saved with the site's
 * search settings (`categoryIcons`), which the server checks.
 */
import { useState } from "react";
import { Button } from "../components/ui";
import { t } from "../i18n";
import { ArtifactIcon } from "../icons/ArtifactIcon";
import { IconPicker } from "../icons/IconPicker";
import { artifactIcon, isArtifactIconId } from "../icons/artifact-icons";
import records from "../records/Records.module.css";
import { useRecordTypes } from "../records/queries";

export function CategoryIcons(props: {
  readonly siteId: string;
  readonly value: Readonly<Record<string, string>>;
  readonly onChange: (next: Readonly<Record<string, string>>) => void;
}) {
  const types = useRecordTypes(props.siteId);
  const [open, setOpen] = useState<string | null>(null);
  if (types.data === undefined || types.data.length === 0) return null;
  const set = (key: string, id: string) => {
    const kept = Object.entries(props.value).filter(([k]) => k !== key);
    props.onChange(Object.fromEntries(id === "" ? kept : [...kept, [key, id]]));
  };
  return (
    <fieldset className={records.fieldset}>
      <legend className={records.legend}>{t("category_icons.title")}</legend>
      <p className={records.meta}>{t("category_icons.help")}</p>
      <ul>
        {types.data.map((type) => {
          const chosen = props.value[type.key] ?? "";
          const has = chosen !== "" && isArtifactIconId(chosen);
          return (
            <li key={type.key}>
              <div>
                {has ? <ArtifactIcon id={chosen} size={24} /> : null} <strong>{type.label}</strong>
                {": "}
                {has ? artifactIcon(chosen).name : t("category_icons.default")}{" "}
                <Button
                  variant="secondary"
                  onPress={() => {
                    setOpen(open === type.key ? null : type.key);
                  }}
                >
                  {open === type.key
                    ? t("common.close")
                    : t("category_icons.change", { name: type.label })}
                </Button>
              </div>
              {open === type.key ? (
                <IconPicker
                  label={t("category_icons.picker", { name: type.label })}
                  value={chosen}
                  noneMeans={t("category_icons.default")}
                  onChange={(id) => {
                    set(type.key, id);
                  }}
                />
              ) : null}
            </li>
          );
        })}
      </ul>
    </fieldset>
  );
}
