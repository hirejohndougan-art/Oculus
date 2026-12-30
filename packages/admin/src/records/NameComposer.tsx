/**
 * "Build the name from its parts" for a person, family or organization
 * (T-138b2, D-295): the parts DACS 10.1 and LCNAF use, the name as it will
 * read, and a button that puts it in the record's title. The parts aren't
 * stored; the title is the authorized form.
 */
import { useState } from "react";
import { Button } from "../components/ui";
import { TextInput } from "./controls";
import { EMPTY_NAME_PARTS, composeName, type NameParts } from "./nameParts";
import styles from "./Records.module.css";
import { t } from "../i18n";
import { tx } from "../tx";

export function NameComposer(props: {
  readonly agentType: string;
  readonly onUse: (name: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [parts, setParts] = useState<NameParts>(EMPTY_NAME_PARTS);
  const set = (key: keyof NameParts) => (value: string) => {
    setParts((p) => ({ ...p, [key]: value }));
  };
  if (!open) {
    return (
      <div className={styles.wide}>
        <Button
          variant="link"
          onPress={() => {
            setOpen(true);
          }}
        >
          {t("admin.records.name_composer.build_the_name_from_its")}
        </Button>
      </div>
    );
  }
  const type = props.agentType === "" ? "person" : props.agentType;
  const name = composeName(type, parts);
  const take = () => {
    props.onUse(name);
    setOpen(false);
  };
  return (
    <fieldset
      className={`${styles.fieldset} ${styles.wide}`}
      onKeyDown={(event) => {
        // Enter in a part takes the name; left alone, it saved the record
        // around this without it (S-1969).
        if (event.key !== "Enter" || !(event.target instanceof HTMLInputElement)) return;
        if (event.nativeEvent.isComposing) return;
        event.preventDefault();
        if (name !== "") take();
      }}
    >
      <legend className={styles.legend}>
        {t("admin.records.name_composer.the_authorized_form_of_the")}
      </legend>
      <p className={styles.meta}>{t("admin.records.name_composer.in_the_order_the_library")}</p>
      <div className={styles.parts}>
        <TextInput
          label={
            type === "person"
              ? t("admin.records.name_composer.surname_or_the_one_name")
              : t("admin.records.name_composer.name")
          }
          value={parts.name}
          onChange={set("name")}
          maxLength={300}
        />
        {type === "person" ? (
          <>
            <TextInput
              label={t("admin.records.name_composer.forenames")}
              value={parts.forenames}
              onChange={set("forenames")}
              maxLength={300}
            />
            <TextInput
              label={t("admin.records.name_composer.fuller_form_of_initials")}
              help={t("admin.records.name_composer.thomas_for_t")}
              value={parts.fullerForm}
              onChange={set("fullerForm")}
              maxLength={300}
            />
            <TextInput
              label={t("admin.records.name_composer.title_or_epithet")}
              help={t("admin.records.name_composer.jr_captain_king_of_england")}
              value={parts.title}
              onChange={set("title")}
              maxLength={300}
            />
          </>
        ) : null}
        {type === "organization" ? (
          <TextInput
            label={t("admin.records.name_composer.subordinate_units")}
            help={t("admin.records.name_composer.one_per_line_from_the")}
            value={parts.subordinate}
            onChange={set("subordinate")}
            multiline
          />
        ) : null}
        <TextInput
          label={t("admin.records.name_composer.dates")}
          help={t("admin.records.name_composer.1880_1950_1946_active_1890")}
          value={parts.dates}
          onChange={set("dates")}
          maxLength={300}
        />
        {type === "person" ? null : (
          <TextInput
            label={t("admin.records.name_composer.place")}
            value={parts.place}
            onChange={set("place")}
            maxLength={300}
          />
        )}
        {type === "family" ? (
          <TextInput
            label={t("admin.records.name_composer.prominent_member")}
            value={parts.prominentMember}
            onChange={set("prominentMember")}
            maxLength={300}
          />
        ) : null}
      </div>
      <p aria-live="polite">
        {name === "" ? (
          t("admin.records.name_composer.type_the_name_to_see")
        ) : (
          <>{tx("admin.records.name_composer.reads_name", { name: <strong>{name}</strong> })}</>
        )}
      </p>
      <div>
        <Button variant="secondary" isDisabled={name === ""} onPress={take}>
          {t("admin.records.name_composer.use_as_the_title")}
        </Button>{" "}
        <Button
          variant="link"
          onPress={() => {
            setOpen(false);
          }}
        >
          {t("admin.records.name_composer.close")}
        </Button>
      </div>
    </fieldset>
  );
}
